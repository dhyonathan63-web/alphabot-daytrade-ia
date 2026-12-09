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
    fromTime = -Infinity,
    initialBalance = 1000,
    positionSizePct = 0.25,
  } = config;

  let brain = { ...initialBrain };
  let balance = initialBalance;
  let openPos = null;
  const trades = [];
  const equityCurve = [{ step: 0, equity: initialBalance }];
  const roundTrip = feePerSide * 2 + extraRoundTrip;
  const mark = (pos, price) => pos.notional * (price / pos.entryPrice - 1 - roundTrip);
  const snapshot = price => equityCurve.push({step:equityCurve.length,
    equity:balance + (openPos ? mark(openPos, price) : 0)});
  let terminalMark = null;

  const allCloses = candles.map((c) => c.close);
  const macroEmaFast = calcEMASeries(allCloses, 35);
  const macroEmaSlow = calcEMASeries(allCloses, 80);

  for (let i = 35; i < candles.length; i++) {
    const windowCandles = candles.slice(Math.max(0, i - 60), i + 1);
    const currentCandle = candles[i];
    if (currentCandle.time < fromTime) continue;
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
        openPos = null;
        snapshot(price);
        continue;
      }
    }

    if (!openPos && i < candles.length - 1) {
      // Fee-safety check: skip if volatility is too tiny to cover 2x round-trip fees
      if (useDynamicATR && features.atrPct > 0 && features.atrPct < feePerSide * 2) {
        snapshot(price);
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
    snapshot(price);
  }

  if (openPos) {
    const candle = candles.at(-1);
    terminalMark = { pnlUsd: Number(mark(openPos,candle.close).toFixed(2)), time:candle.timeLabel };
  }
  const metrics = computeMetrics(trades, equityCurve, initialBalance);
  return { brain, trades, equityCurve, metrics: {...metrics, terminalMark} };
}

/**
 * Walk-Forward 70/30 Blind Validation Trainer:
 * - Trains on first 70% of candles (learning enabled).
 * - Tests blindly on last 30% of candles (learning & exploration disabled).
 * - Reports Profit Factor, Max Drawdown, Win Rate, and Out-of-Sample PnL.
 */
export function trainOnHistoricalCandles(initialBrain, candles, config) {
  const key = config.historyKey;
  if (!/^[A-Z0-9]{1,16}:(1m|5m|15m)$/.test(key || '')) throw new Error('Histórico sem par e intervalo válidos.');
  const closed = candles.filter(c=>c.isClosed!==false && Number.isSafeInteger(c.time))
    .toSorted((a,b)=>a.time-b.time).filter((c,i,a)=>!i || c.time!==a[i-1].time);
  const splitIdx = Math.max(80, Math.floor(closed.length * 0.7));
  const cursor=initialBrain.historyCursor?.[key] ?? -Infinity;
  const trainCandles = closed.slice(0, splitIdx);
  const eligible=trainCandles.slice(35).filter(c=>c.time>cursor);
  if (closed.length <= splitIdx || !eligible.length)
    return {brain:initialBrain, newBars:0, tradesCount:0,trades:[]};
  const preview = closed.slice(Math.max(0,splitIdx-35));
  const trained=simulateSlice(initialBrain,trainCandles,{...config,fromTime:eligible[0].time},true);
  const brain={...trained.brain,historyCursor:{...initialBrain.historyCursor,[key]:eligible.at(-1).time}};
  const checked=simulateSlice(brain,preview,config,false);
  saveBrain(brain);
  return {brain,newBars:eligible.length,finalBalance:checked.metrics.finalBalance,
    tradesCount:trained.trades.length,trainMetrics:trained.metrics,blindMetrics:checked.metrics,
    trades:trained.trades.slice(-15).reverse(),equityCurve:checked.equityCurve};
}
