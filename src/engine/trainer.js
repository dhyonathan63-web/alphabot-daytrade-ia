import { extractMarketFeatures, calcEMASeries } from './indicators.js';
import { decideAction, learnFromTrade, saveBrain } from './rlAgent.js';

function computeMetrics(trades, equityCurve, initialBalance) {
  let grossProfit = 0;
  let grossLoss = 0;
  let wins = 0;

  for (const t of trades) {
    if (t.pnlUsd > 0) {
      grossProfit += t.pnlUsd;
      wins++;
    } else {
      grossLoss += Math.abs(t.pnlUsd);
    }
  }

  let peak = initialBalance;
  let maxDrawdownPct = 0;
  for (const pt of equityCurve) {
    if (pt.equity > peak) peak = pt.equity;
    const dd = peak > 0 ? ((peak - pt.equity) / peak) * 100 : 0;
    if (dd > maxDrawdownPct) maxDrawdownPct = dd;
  }

  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? 9.99 : 0;
  const winRate = trades.length > 0 ? (wins / trades.length) * 100 : 0;
  const finalBalance = equityCurve.length > 0 ? equityCurve[equityCurve.length - 1].equity : initialBalance;
  const netPnlPct = ((finalBalance - initialBalance) / initialBalance) * 100;

  return {
    tradesCount: trades.length,
    wins,
    losses: trades.length - wins,
    winRate: Number(winRate.toFixed(1)),
    profitFactor: Number(profitFactor.toFixed(2)),
    maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
    finalBalance: Number(finalBalance.toFixed(2)),
    netPnlPct: Number(netPnlPct.toFixed(2)),
  };
}

export function simulateSlice(initialBrain, candles, config, shouldLearn = true) {
  const {
    stopLossPct = 0.0015,
    takeProfitPct = 0.0025,
    useDynamicATR = true,
    regimeFilter = true,
    feePerSide = 0.0005,
    extraRoundTrip = 0,
    minBuyScore = 0,
    initialBalance = 1000,
    positionSizePct = 0.25,
  } = config;

  let brain = { ...initialBrain };
  let balance = initialBalance;
  let openPos = null;
  const trades = [];
  const equityCurve = [{ step: 0, equity: initialBalance }];

  const allCloses = candles.map((c) => c.close);
  const macroEmaFast = calcEMASeries(allCloses, 35);
  const macroEmaSlow = calcEMASeries(allCloses, 80);

  for (let i = 35; i < candles.length; i++) {
    const windowCandles = candles.slice(Math.max(0, i - 60), i + 1);
    const currentCandle = candles[i];
    const price = currentCandle.close;

    const macroDiff = macroEmaSlow[i] > 0 ? (macroEmaFast[i] - macroEmaSlow[i]) / macroEmaSlow[i] : 0;
    const macroTrend = Math.max(-1, Math.min(1, macroDiff * 200));

    const range = currentCandle.high - currentCandle.low;
    const orderBookImbalance = range > 0 ? Math.max(-1, Math.min(1, (currentCandle.close - currentCandle.open) / range)) : 0;

    const features = extractMarketFeatures(windowCandles, { macroTrend, orderBookImbalance });
    if (!features) continue;

    if (openPos) {
      const rawPnlPct =
        openPos.side === 'LONG'
          ? (price - openPos.entryPrice) / openPos.entryPrice
          : (openPos.entryPrice - price) / openPos.entryPrice;

      let exitReason = null;
      if (rawPnlPct <= -openPos.slPct) exitReason = 'Stop Loss';
      else if (rawPnlPct >= openPos.tpPct) exitReason = 'Take Profit';
      else {
        const decision = decideAction(brain, features, openPos, { allowExploration: false, regimeFilter });
        if (decision.action === 'CLOSE') exitReason = 'Reversão IA';
      }

      if (exitReason) {
        const netPnlPct = rawPnlPct - feePerSide * 2 - extraRoundTrip;
        const pnlUsd = openPos.notional * netPnlPct;
        balance += pnlUsd;

        const closedTrade = {
          id: `${shouldLearn ? 'train' : 'blind'}-${i}`,
          side: openPos.side,
          entryPrice: openPos.entryPrice,
          exitPrice: price,
          notional: openPos.notional,
          pnlUsd: Number(pnlUsd.toFixed(2)),
          pnlPct: netPnlPct,
          entryStateKey: openPos.entryStateKey,
          entryVector: openPos.entryVector,
          entrySignals: openPos.entrySignals,
          exitReason,
          time: currentCandle.timeLabel,
        };

        trades.push(closedTrade);
        if (shouldLearn) {
          brain = learnFromTrade(brain, closedTrade, features);
        }
        equityCurve.push({ step: trades.length, equity: Number(balance.toFixed(2)) });
        openPos = null;
        continue;
      }
    }

    if (!openPos) {
      // Fee-safety check: skip if volatility is too tiny to cover 2x round-trip fees
      if (useDynamicATR && features.atrPct > 0 && features.atrPct < feePerSide * 2) {
        continue;
      }

      const decision = decideAction(brain, features, null, {
        allowExploration: shouldLearn,
        regimeFilter,
      });

      if (decision.action === 'BUY' && decision.weightedScore >= minBuyScore) {
        const dynSL = useDynamicATR && features.atrPct > 0
          ? Math.max(0.0014, Math.min(0.015, features.atrPct * 1.3))
          : stopLossPct;
        const dynTP = useDynamicATR && features.atrPct > 0
          ? Math.max(0.0028, Math.min(0.03, features.atrPct * 2.5))
          : takeProfitPct;

        const notional = Math.max(10, balance * positionSizePct * (decision.sizeMultiplier || 1));
        openPos = {
          side: 'LONG',
          entryPrice: price,
          notional,
          slPct: dynSL,
          tpPct: dynTP,
          entryStateKey: features.stateKey,
          entryVector: features.featureVector,
          entrySignals: { ...features.signals },
          entryTime: currentCandle.timeLabel,
        };
      }
    }
  }

  const metrics = computeMetrics(trades, equityCurve, initialBalance);
  return { brain, trades, equityCurve, metrics };
}

/**
 * Walk-Forward 70/30 Blind Validation Trainer:
 * - Trains on first 70% of candles (learning enabled).
 * - Tests blindly on last 30% of candles (learning & exploration disabled).
 * - Reports Profit Factor, Max Drawdown, Win Rate, and Out-of-Sample PnL.
 */
export function trainOnHistoricalCandles(initialBrain, candles, config) {
  const splitIdx = Math.max(80, Math.floor(candles.length * 0.7));
  const trainCandles = candles.slice(0, splitIdx);
  const blindCandles = candles.slice(Math.max(0, splitIdx - 35)); // include 35-candle warmup

  const trainRun = simulateSlice(initialBrain, trainCandles, config, true);
  const blindRun = simulateSlice(trainRun.brain, blindCandles, config, false);

  saveBrain(trainRun.brain);

  return {
    brain: trainRun.brain,
    finalBalance: blindRun.metrics.finalBalance,
    tradesCount: trainRun.metrics.tradesCount + blindRun.metrics.tradesCount,
    trainMetrics: trainRun.metrics,
    blindMetrics: blindRun.metrics,
    trades: [...blindRun.trades.slice(-15), ...trainRun.trades.slice(-15)].reverse(),
    equityCurve: blindRun.equityCurve.length > 1 ? blindRun.equityCurve : trainRun.equityCurve,
  };
}
