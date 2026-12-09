import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  Activity, Brain, Play, Pause, RotateCcw, TrendingUp, TrendingDown,
  ShieldAlert, Zap, Cpu, BarChart3, History, BookOpen, Database,
  CheckCircle2, XCircle, Radio, Sliders, ArrowUpRight, ArrowDownRight, Sparkles,
  Link2, KeyRound, Wallet, RefreshCw, ExternalLink, Download, Upload,
  MessageSquare, Send, ShieldCheck
} from 'lucide-react';
import {
  ResponsiveContainer, ComposedChart, Area, Line, XAxis, YAxis,
  Tooltip, CartesianGrid, AreaChart, ReferenceLine
} from 'recharts';

import {
  SUPPORTED_PAIRS, TIMEFRAMES, fetchHistoricalCandles,
  fetchOrderBookImbalance, fetchMacroTrend, subscribeLiveKline
} from './engine/marketFeed';
import { extractMarketFeatures, calcEMASeries } from './engine/indicators';
import {
  loadBrain, saveBrain, resetBrainStorage, exportBrainJSON,
  importBrainJSON, decideAction, learnFromTrade
} from './engine/rlAgent';
import { trainOnHistoricalCandles } from './engine/trainer';
import {
  analyzePerformanceLocally, askMetaLlamaSupervisor,
  buildWhatsAppReportUrl, sendTelegramAlert
} from './engine/aiCoach';

import { PaperAuditPanel } from './PaperAuditPanel';
import { loadAuditJournal, persistAuditJournal } from './engine/paperAuditor';

const FEE_PER_SIDE = 0.0005; // 0.05% per side (0.10% round-trip)

export default function App() {
  // Market & Feed state
  const [symbol, setSymbol] = useState('BTCUSDT');
  const [timeframe, setTimeframe] = useState('1m');
  const [candles, setCandles] = useState([]);
  const [wsStatus, setWsStatus] = useState('CONNECTING');
  const [loadingMarket, setLoadingMarket] = useState(true);

  // Autonomous Bot & Paper Trading state
  const [botRunning, setBotRunning] = useState(true);
  const [initialBalance, setInitialBalance] = useState(1000);
  const [balance, setBalance] = useState(1000);
  const [openPosition, setOpenPosition] = useState(null);
  const [trades, setTrades] = useState([]);
  const [auditJournal, setAuditJournal] = useState(loadAuditJournal);
  useEffect(() => { persistAuditJournal(auditJournal); }, [auditJournal]);
  const [equityHistory, setEquityHistory] = useState([{ label: 'Início', equity: 1000 }]);

  // Risk Management & IA v2.0 config
  const [speedMode, setSpeedMode] = useState('CANDLE');       // 'TURBO' (3s ticks) | 'CANDLE'
  const [stopLossPct, setStopLossPct] = useState(0.15);      // 0.15%
  const [takeProfitPct, setTakeProfitPct] = useState(0.25);  // 0.25%
  const [useDynamicATR, setUseDynamicATR] = useState(true);
  const [regimeFilter, setRegimeFilter] = useState(true);
  const [trailingStop, setTrailingStop] = useState(true);
  const [positionSizePct, setPositionSizePct] = useState(25); // 25% of equity
  const [dailyMaxLossPct, setDailyMaxLossPct] = useState(5.0);
  const [circuitBreakerTripped, setCircuitBreakerTripped] = useState(false);
  const lastTradeAtRef = useRef(0);

  // IA v2.0 Extra Market Context (Macro 15m + Order Book)
  const [macroTrend, setMacroTrend] = useState(0);
  const [orderBook, setOrderBook] = useState({ imbalance: 0, buyPressurePct: 50 });
  const fileInputRef = useRef(null);

  // AI Brain state
  const [brain, setBrain] = useState(() => loadBrain());
  const [lastDecision, setLastDecision] = useState({
    action: 'HOLD',
    confidence: 0,
    weightedScore: 0,
    stateKey: 'INIT',
    reason: 'Inicializando leitura de mercado...',
  });
  const [isTraining, setIsTraining] = useState(false);
  const [continuousTrain, setContinuousTrain] = useState(false);
  const [continuousStatus, setContinuousStatus] = useState('');
  const [trainingSummary, setTrainingSummary] = useState(null);

  // Broker (Binance Testnet / Live) state
  const [showBrokerPanel, setShowBrokerPanel] = useState(false);
  const brokerEnv = 'TESTNET';
  const [brokerKey, setBrokerKey] = useState('');
  const [brokerSecret, setBrokerSecret] = useState('');
  const [brokerConnected, setBrokerConnected] = useState(false);
  const [brokerBalances, setBrokerBalances] = useState([]);
  const [brokerLoading, setBrokerLoading] = useState(false);
  const [brokerError, setBrokerError] = useState('');
  const [brokerTest, setBrokerTest] = useState('');

  // Supervisor IA (Meta Llama 3.3 + WhatsApp + Telegram) & Walk-Forward state
  const [blindMetrics, setBlindMetrics] = useState(null);
  const [groqApiKey, setGroqApiKey] = useState('');
  const [metaCoachReply, setMetaCoachReply] = useState('');
  const [metaCoachLoading, setMetaCoachLoading] = useState(false);
  const [metaCoachError, setMetaCoachError] = useState('');
  const [tgToken, setTgToken] = useState('');
  const [tgChatId, setTgChatId] = useState('');
  const [tgStatus, setTgStatus] = useState('');

  // UI Tabs
  const [bottomTab, setBottomTab] = useState('trades'); // 'trades' | 'lessons' | 'qtable' | 'supervisor'

  // Refs for WebSocket callback access without stale closures
  const stateRef = useRef({
    botRunning,
    speedMode,
    balance,
    initialBalance,
    openPosition,
    brain,
    stopLossPct,
    takeProfitPct,
    useDynamicATR,
    regimeFilter,
    trailingStop,
    positionSizePct,
    dailyMaxLossPct,
    circuitBreakerTripped,
    macroTrend,
    orderBookImbalance: orderBook.imbalance,
  });

  useEffect(() => {
    stateRef.current = {
      botRunning,
      speedMode,
      balance,
      initialBalance,
      openPosition,
      brain,
      stopLossPct,
      takeProfitPct,
      useDynamicATR,
      regimeFilter,
      trailingStop,
      positionSizePct,
      dailyMaxLossPct,
      circuitBreakerTripped,
      macroTrend,
      orderBookImbalance: orderBook.imbalance,
    };
  }, [
    botRunning, speedMode, balance, initialBalance, openPosition, brain,
    stopLossPct, takeProfitPct, useDynamicATR, regimeFilter, trailingStop, positionSizePct,
    dailyMaxLossPct, circuitBreakerTripped,
    macroTrend, orderBook.imbalance,
  ]);

  // Close an open position and trigger AI learning
  const closeCurrentPosition = useCallback((exitPrice, exitReason, currentFeatures, candleTimeLabel) => {
    const s = stateRef.current;
    const pos = s.openPosition;
    if (!pos || pos.symbol !== symbol || pos.timeframe !== timeframe) return;
    stateRef.current = { ...s, openPosition: null };

    const rawPnlPct =
      pos.side === 'LONG'
        ? (exitPrice - pos.entryPrice) / pos.entryPrice
        : (pos.entryPrice - exitPrice) / pos.entryPrice;

    const netPnlPct = rawPnlPct - FEE_PER_SIDE * 2;
    const pnlUsd = pos.notional * netPnlPct;
    const newBalance = Number((s.balance + pnlUsd).toFixed(2));

    const closedTrade = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      symbol,
      side: pos.side,
      entryPrice: pos.entryPrice,
      exitPrice,
      notional: pos.notional,
      pnlUsd: Number(pnlUsd.toFixed(2)),
      pnlPct: netPnlPct,
      entryStateKey: pos.entryStateKey,
      entryVector: pos.entryVector,
      entrySignals: pos.entrySignals,
      exitReason,
      entryTime: pos.entryTime,
      time: candleTimeLabel || new Date().toLocaleTimeString('pt-BR'),
    };

    const updatedBrain = learnFromTrade(s.brain, closedTrade, currentFeatures);

    setBalance(newBalance);
    setOpenPosition(null);
    setBrain(updatedBrain);
    setTrades((prev) => [closedTrade, ...prev].slice(0, 100));
    if (pos.side === 'LONG') {
      const observation = {symbol, timeframe, closedAt:Date.now(), side:closedTrade.side,
        pnlUsd:closedTrade.pnlUsd, notional:closedTrade.notional, entryVector:closedTrade.entryVector};
      setAuditJournal(prev => [...prev.slice(-2999), observation]);
    }
    setEquityHistory((prev) => [
      ...prev.slice(-59),
      { label: closedTrade.time, equity: newBalance },
    ]);

    // Check Daily Circuit Breaker
    const drawdownPct = ((s.initialBalance - newBalance) / s.initialBalance) * 100;
    if (drawdownPct >= s.dailyMaxLossPct) {
      setCircuitBreakerTripped(true);
      setBotRunning(false);
    }
  }, [symbol, timeframe]);

  // Evaluate AI decision & risk rules on latest candles
  const evaluateMarketTick = useCallback((updatedCandles, isCandleClosed = false) => {
    const s = stateRef.current;
    const features = extractMarketFeatures(updatedCandles, {
      macroTrend: s.macroTrend,
      orderBookImbalance: s.orderBookImbalance,
    });
    if (!features) return;

    const currentPrice = features.price;
    const lastCandle = updatedCandles[updatedCandles.length - 1];

    // 1. Always check Stop Loss / Take Profit / Trailing Stop on every tick if position is open
    if (s.openPosition) {
      const pos = s.openPosition;
      if (pos.symbol !== symbol || pos.timeframe !== timeframe) return;
      const rawPnlPct =
        pos.side === 'LONG'
          ? (currentPrice - pos.entryPrice) / pos.entryPrice
          : (pos.entryPrice - currentPrice) / pos.entryPrice;

      // Update peak PnL for Trailing Stop
      const bestPnlPct = Math.max(pos.bestPnlPct || 0, rawPnlPct);
      if (bestPnlPct > (pos.bestPnlPct || 0)) {
        setOpenPosition((prev) => (prev ? { ...prev, bestPnlPct } : null));
      }

      const sl = pos.slPct || (s.stopLossPct / 100);
      const tp = pos.tpPct || (s.takeProfitPct / 100);

      if (rawPnlPct <= -sl) {
        closeCurrentPosition(currentPrice, 'Stop Loss', features, lastCandle.timeLabel);
        return;
      }
      if (rawPnlPct >= tp) {
        closeCurrentPosition(currentPrice, 'Take Profit', features, lastCandle.timeLabel);
        return;
      }
      if (s.trailingStop && bestPnlPct >= tp * 0.5 && rawPnlPct <= bestPnlPct - sl * 0.6) {
        closeCurrentPosition(currentPrice, 'Trailing Stop', features, lastCandle.timeLabel);
        return;
      }
    }

    // 2. Ask IA v2.0 (MLP + Q-Table + Regime Filter) for decision
    const decision = decideAction(s.brain, features, s.openPosition, {
      allowExploration: true,
      regimeFilter: s.regimeFilter,
    });
    setLastDecision(decision);

    if (!s.botRunning || s.circuitBreakerTripped) return;

    // 3. Execute entry/exit on candle close OR fast tick mode (with 4s cooldown)
    const now = Date.now();
    const isTurbo = s.speedMode === 'TURBO';
    if (s.openPosition && decision.action === 'CLOSE' && (isCandleClosed || (isTurbo && now - lastTradeAtRef.current > 4000))) {
      lastTradeAtRef.current = now;
      closeCurrentPosition(currentPrice, 'Reversão IA', features, lastCandle.timeLabel);
      return;
    }

    if (!s.openPosition && decision.action === 'BUY') {
      const canEnterTurbo = isTurbo && now - lastTradeAtRef.current > 4000 && decision.confidence >= 25;
      if (isCandleClosed || canEnterTurbo || decision.confidence >= 55) {
        lastTradeAtRef.current = now;
        const slPct = s.useDynamicATR && features.atrPct > 0
          ? Math.max(0.0014, Math.min(0.015, features.atrPct * 1.3))
          : s.stopLossPct / 100;
        const tpPct = s.useDynamicATR && features.atrPct > 0
          ? Math.max(0.0028, Math.min(0.03, features.atrPct * 2.5))
          : s.takeProfitPct / 100;

        const notional = Number(
          Math.max(12, ((s.balance * s.positionSizePct) / 100) * (decision.sizeMultiplier || 1)).toFixed(2)
        );
        const newPos = {
          symbol, timeframe,
          side: 'LONG',
          entryPrice: currentPrice,
          notional,
          slPct,
          tpPct,
          bestPnlPct: 0,
          entryStateKey: features.stateKey,
          entryVector: features.featureVector,
          entrySignals: { ...features.signals },
          entryTime: lastCandle.timeLabel,
        };
        stateRef.current = { ...s, openPosition: newPos };
        setOpenPosition(newPos);


      }
    }
  }, [closeCurrentPosition, symbol, timeframe]);

  // Load historical candles & subscribe to live Binance WebSocket when pair/timeframe changes
  useEffect(() => {
    let isMounted = true;
    let unsubscribe = () => {};

    async function initFeed() {
      setLoadingMarket(true);
      setWsStatus('CONNECTING');
      try {
        const hist = await fetchHistoricalCandles(symbol, timeframe, 180);
        if (!isMounted) return;
        setCandles(hist);
        setLoadingMarket(false);

        // Auto-pretrain on first launch if brain has 0 trades so it starts smart immediately
        if (stateRef.current.brain.totalTrades === 0 && hist.length >= 60) {
          const pre = trainOnHistoricalCandles(stateRef.current.brain, hist, {
            historyKey: symbol + ':' + timeframe,
            stopLossPct: stateRef.current.stopLossPct / 100,
            takeProfitPct: stateRef.current.takeProfitPct / 100,
            feePerSide: FEE_PER_SIDE,
            initialBalance: stateRef.current.initialBalance,
            positionSizePct: stateRef.current.positionSizePct / 100,
          });
          stateRef.current = {...stateRef.current,brain:pre.brain};
          setBrain(pre.brain);
          if (pre.trades && pre.trades.length > 0) {
            const tagged = pre.trades.map((t) => ({ ...t, symbol, source: 'TREINO' }));
            setTrades((prev) => [...tagged, ...prev].slice(0, 100));
          }
        }

        const initialFeatures = extractMarketFeatures(hist, {
          macroTrend: stateRef.current.macroTrend,
          orderBookImbalance: stateRef.current.orderBookImbalance,
        });
        if (initialFeatures) {
          setLastDecision(
            decideAction(stateRef.current.brain, initialFeatures, stateRef.current.openPosition, {
              allowExploration: false,
              regimeFilter: stateRef.current.regimeFilter,
            })
          );
        }

        unsubscribe = subscribeLiveKline(
          symbol,
          timeframe,
          (liveCandle) => {
            if (!isMounted) return;
            setCandles((prev) => {
              if (prev.length === 0) return [liveCandle];
              const last = prev[prev.length - 1];
              let next;
              if (last.time === liveCandle.time) {
                next = [...prev.slice(0, -1), liveCandle];
              } else {
                next = [...prev.slice(-179), liveCandle];
              }
              evaluateMarketTick(next, liveCandle.isClosed);
              return next;
            });
          },
          (status) => {
            if (isMounted) setWsStatus(status);
          }
        );
      } catch (err) {
        console.error('Market feed error:', err);
        if (isMounted) {
          setWsStatus('ERROR');
          setLoadingMarket(false);
        }
      }
    }

    initFeed();
    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, [symbol, timeframe, evaluateMarketTick]);

  // Poll Order Book Imbalance (5s) & Multi-Timeframe 15m Macro Trend (30s)
  useEffect(() => {
    let active = true;
    const pollBook = async () => {
      try {
        const ob = await fetchOrderBookImbalance(symbol);
        if (active) setOrderBook(ob);
      } catch {
        // ignore transient network errors
      }
    };
    const pollMacro = async () => {
      try {
        const mt = await fetchMacroTrend(symbol, timeframe === '15m' ? '1h' : '15m');
        if (active) setMacroTrend(mt);
      } catch {
        // ignore
      }
    };

    pollBook();
    pollMacro();
    const tBook = setInterval(pollBook, 5000);
    const tMacro = setInterval(pollMacro, 30000);
    return () => {
      active = false;
      clearInterval(tBook);
      clearInterval(tMacro);
    };
  }, [symbol, timeframe]);

  // Export / Import Trained Brain JSON
  const handleExportBrain = () => {
    const json = exportBrainJSON(brain);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `AlphaBot_Brain_Gen${brain.generation}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportBrain = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const loaded = importBrainJSON(String(reader.result));
        setBrain(loaded);
        alert(`Cérebro importado com sucesso! Geração #${loaded.generation} (${loaded.totalTrades} operações).`);
      } catch (err) {
        alert('Falha ao importar cérebro: ' + err.message);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // Fast Historical Backtest Training (500 real candles from Binance)
  const handleFastTrain = async () => {
    setIsTraining(true);
    setTrainingSummary(null);
    try {
      const hist500 = await fetchHistoricalCandles(symbol, timeframe, 500);
      const result = trainOnHistoricalCandles(stateRef.current.brain, hist500, {
        historyKey: symbol + ':' + timeframe,
        stopLossPct: stopLossPct / 100,
        takeProfitPct: takeProfitPct / 100,
        useDynamicATR,
        regimeFilter,
        feePerSide: FEE_PER_SIDE,
        initialBalance,
        positionSizePct: positionSizePct / 100,
      });
      if (!result.newBars) {
        setTrainingSummary({noNewBars:true});
        return;
      }
      stateRef.current = {...stateRef.current,brain:result.brain};
      setBrain(result.brain);
      if (result.blindMetrics) setBlindMetrics(result.blindMetrics);
      if (result.trades && result.trades.length > 0) {
        const tagged = result.trades.map((t) => ({
          ...t,
          id: `${Date.now()}-${t.id}`,
          symbol,
          source: 'TREINO',
        }));
        setTrades((prev) => [...tagged, ...prev].slice(0, 120));
      }
      setTrainingSummary({
        trades: result.tradesCount,
        finalBalance: result.finalBalance,
        pnlPct: ((result.finalBalance - initialBalance) / initialBalance) * 100,
        statesCount: Object.keys(result.brain.qTable).length,
      });
    } catch (err) {
      alert('Erro ao buscar histórico para treino: ' + err.message);
    } finally {
      setIsTraining(false);
    }
  };

  // Continuous Multi-Pair Auto-Learning Loop
  useEffect(() => {
    if (!continuousTrain) {
      setContinuousStatus('');
      return;
    }

    let cancelled = false;
    let cycleIdx = 0;
    const combos = [
      { sym: 'BTCUSDT', tf: '1m' },
      { sym: 'ETHUSDT', tf: '1m' },
      { sym: 'SOLUSDT', tf: '5m' },
      { sym: 'BNBUSDT', tf: '5m' },
      { sym: 'XRPUSDT', tf: '15m' },
      { sym: 'BTCUSDT', tf: '5m' },
      { sym: 'ETHUSDT', tf: '15m' },
      { sym: 'SOLUSDT', tf: '1m' },
    ];

    async function runCycle() {
      if (cancelled) return;
      const target = combos[cycleIdx % combos.length];
      cycleIdx++;
      setContinuousStatus(`Treinando em ${target.sym} (${target.tf}) — 500 velas reais...`);
      try {
        const hist = await fetchHistoricalCandles(target.sym, target.tf, 500);
        if (cancelled) return;
        const s = stateRef.current;
        const res = trainOnHistoricalCandles(s.brain, hist, {
          historyKey: target.sym + ':' + target.tf,
          stopLossPct: s.stopLossPct / 100,
          takeProfitPct: s.takeProfitPct / 100,
          useDynamicATR: s.useDynamicATR,
          regimeFilter: s.regimeFilter,
          feePerSide: FEE_PER_SIDE,
          initialBalance: s.initialBalance,
          positionSizePct: s.positionSizePct / 100,
        });
        if (!res.newBars) {
          setContinuousStatus(target.sym + ' ' + target.tf + ': sem velas novas para treino.');
          return;
        }
        stateRef.current = {...stateRef.current,brain:res.brain};
        setBrain(res.brain);
        if (res.blindMetrics) setBlindMetrics(res.blindMetrics);
        if (res.trades && res.trades.length > 0) {
          const tagged = res.trades.slice(0, 10).map((t) => ({
            ...t,
            id: `${Date.now()}-${target.sym}-${t.id}`,
            symbol: target.sym,
            source: 'TREINO',
          }));
          setTrades((prev) => [...tagged, ...prev].slice(0, 120));
        }
        setContinuousStatus(
          `Ciclo ${cycleIdx} (${target.sym} ${target.tf}): ${res.newBars} velas novas · +${res.tradesCount} operações aprendidas | Geração #${res.brain.generation}`
        );
      } catch {
        setContinuousStatus(`Aguardando próximo ciclo (${target.sym})...`);
      }
    }

    runCycle();
    const timer = setInterval(runCycle, 4500);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [continuousTrain]);

  // Local bridge: paper trading and exchange authentication are separate.
  const brokerRequest = async (route, body) => {
    const res = await fetch('/api/broker/' + route, body === undefined ? {} : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    if (!(res.headers.get('content-type') || '').includes('application/json')) {
      throw new Error('Inicie o servidor local com npm run dev:broker.');
    }
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || 'Não foi possível consultar a Testnet.');
    return data;
  };

  useEffect(() => {
    if (!showBrokerPanel) return;
    let alive = true;
    fetch('/api/broker/status').then(res => res.json()).then(async data => {
      if (!data.connected) return;
      const res = await fetch('/api/broker/account');
      const account = await res.json();
      if (alive && account.ok) {
        setBrokerConnected(true);
        setBrokerBalances(account.balances || []);
      }
    }).catch(() => {});
    return () => { alive = false; };
  }, [showBrokerPanel]);

  const runBrokerAction = async (fn) => {
    setBrokerLoading(true);
    setBrokerError('');
    setBrokerTest('');
    try { await fn(); }
    catch (err) { setBrokerError(err.message || 'Erro ao conectar à Testnet.'); }
    finally { setBrokerLoading(false); }
  };

  const handleConnectBroker = (e) => {
    e.preventDefault();
    return runBrokerAction(async () => {
      try {
        const data = await brokerRequest('connect', {environment:brokerEnv, apiKey:brokerKey, apiSecret:brokerSecret});
        setBrokerConnected(true);
        setBrokerBalances(data.balances || []);
      } finally {
        setBrokerKey('');
        setBrokerSecret('');
      }
    });
  };

  const handleDisconnectBroker = () => runBrokerAction(async () => {
    await brokerRequest('disconnect', {});
    setBrokerConnected(false);
    setBrokerBalances([]);
  });

  const handleTestOrder = () => runBrokerAction(async () => {
    const data = await brokerRequest('order-test', {symbol});
    if (data.executed !== false) throw new Error('Resposta inesperada da Testnet.');
    setBrokerTest('Compra de teste aceita para ' + data.symbol + '. Nenhuma ordem executada, nenhum saldo alterado.');
  });

  const handleResetBrain = () => {
    const fresh = resetBrainStorage();
    setBrain(fresh);
    setTrainingSummary(null);
  };

  const handleResetAccount = () => {
    setBalance(initialBalance);
    setOpenPosition(null);
    setTrades([]);
    setAuditJournal([]);
    setEquityHistory([{ label: 'Início', equity: initialBalance }]);
    setCircuitBreakerTripped(false);
  };

  // Derived chart data (last 70 candles + EMA9 + EMA21)
  const chartData = useMemo(() => {
    if (candles.length === 0) return [];
    const closes = candles.map((c) => c.close);
    const ema9 = calcEMASeries(closes, 9);
    const ema21 = calcEMASeries(closes, 21);
    return candles.slice(-70).map((c, idx) => {
      const realIdx = candles.length - Math.min(70, candles.length) + idx;
      return {
        time: c.timeLabel,
        price: c.close,
        ema9: Number(ema9[realIdx]?.toFixed(4)),
        ema21: Number(ema21[realIdx]?.toFixed(4)),
      };
    });
  }, [candles]);

  const currentPrice = candles.length > 0 ? candles[candles.length - 1].close : 0;
  const currentFeatures = useMemo(
    () => extractMarketFeatures(candles, { macroTrend, orderBookImbalance: orderBook.imbalance }),
    [candles, macroTrend, orderBook.imbalance]
  );

  // Live unrealized PnL if position open
  const unrealizedPnl = useMemo(() => {
    if (!openPosition || !currentPrice) return { usd: 0, pct: 0 };
    const rawPct =
      openPosition.side === 'LONG'
        ? (currentPrice - openPosition.entryPrice) / openPosition.entryPrice
        : (openPosition.entryPrice - currentPrice) / openPosition.entryPrice;
    const netPct = rawPct - FEE_PER_SIDE * 2;
    return {
      usd: openPosition.notional * netPct,
      pct: netPct * 100,
    };
  }, [openPosition, currentPrice]);

  const liveEquity = balance + unrealizedPnl.usd;
  const dayPnlUsd = liveEquity - initialBalance;
  const dayPnlPct = (dayPnlUsd / (initialBalance || 1)) * 100;
  const winRate = brain.totalTrades > 0 ? (brain.wins / brain.totalTrades) * 100 : 0;
  const qStatesCount = Object.keys(brain.qTable).length;

  const localAudit = useMemo(
    () =>
      analyzePerformanceLocally({
        brain,
        trades,
        blindMetrics,
        config: { regimeFilter, useDynamicATR, stopLossPct, takeProfitPct },
      }),
    [brain, trades, blindMetrics, regimeFilter, useDynamicATR, stopLossPct, takeProfitPct]
  );

  const handleApplyCoachSettings = () => {
    const rec = localAudit.recommendedSettings;
    if (rec.regimeFilter !== undefined) setRegimeFilter(rec.regimeFilter);
    if (rec.useDynamicATR !== undefined) setUseDynamicATR(rec.useDynamicATR);
    if (rec.stopLossPct !== undefined) setStopLossPct(rec.stopLossPct);
    if (rec.takeProfitPct !== undefined) setTakeProfitPct(rec.takeProfitPct);
  };

  const handleAskMetaLlama = async () => {
    setMetaCoachLoading(true);
    setMetaCoachError('');
    try {
      const reply = await askMetaLlamaSupervisor(groqApiKey, {
        symbol,
        timeframe,
        brain,
        audit: localAudit,
        blindMetrics,
        recentTrades: trades,
      });
      setMetaCoachReply(reply);
    } catch (err) {
      setMetaCoachError(err.message || 'Erro ao consultar Meta Llama 3.3.');
    } finally {
      setMetaCoachLoading(false);
    }
  };

  const handleSendTelegram = async () => {
    setTgStatus('Enviando...');
    try {
      const msg = `*AlphaBot IA (${symbol} ${timeframe})*\nGeração #${brain.generation} | Win Rate: ${localAudit.winRate}%\nProfit Factor: ${localAudit.profitFactor} | Queda no replay: ${localAudit.maxDrawdownPct}%\nCritérios do treino demo: ${localAudit.readinessScore}%`;
      await sendTelegramAlert(tgToken, tgChatId, msg);
      setTgStatus('Alerta enviado para seu Telegram!');
    } catch (err) {
      setTgStatus('Erro: ' + err.message);
    }
  };

  const formatUSD = (v) =>
    Number(v || 0).toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const formatPrice = (v) => {
    const num = Number(v || 0);
    if (num >= 100) return num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return num.toLocaleString('en-US', { minimumFractionDigits: 4, maximumFractionDigits: 4 });
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-3 md:p-6 font-sans">
      <div className="max-w-7xl mx-auto space-y-5">

        {/* TOP HEADER */}
        <header className="bg-slate-900/90 border border-slate-800 rounded-3xl p-4 md:p-5 shadow-xl flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`inline-flex items-center gap-1.5 text-[11px] font-bold uppercase px-2.5 py-0.5 rounded-full border ${
                wsStatus === 'CONNECTED'
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                  : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
              }`}>
                <Radio className={`w-3 h-3 ${wsStatus === 'CONNECTED' ? 'animate-pulse' : ''}`} />
                {wsStatus === 'CONNECTED' ? 'Mercado Ao Vivo (Binance)' : wsStatus}
              </span>
              <span className="text-[11px] font-bold uppercase px-2.5 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                Paper Trading (Simulado)
              </span>
              <span className="text-[11px] font-bold uppercase px-2.5 py-0.5 rounded-full bg-purple-500/15 text-purple-300 border border-purple-500/30">
                IA v2.0: Rede Neural MLP + Replay + Q-Table
              </span>
            </div>
            <h1 className="text-2xl md:text-3xl font-black tracking-tight text-white flex items-center gap-2">
              <Brain className="w-7 h-7 text-emerald-400" />
              AlphaBot <span className="text-emerald-400">DayTrade IA</span>
            </h1>
          </div>

          {/* Controls */}
          <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
            <select
              value={symbol}
              disabled={!!openPosition}
              onChange={(e) => setSymbol(e.target.value)}
              disabled={!!openPosition}
              className="bg-slate-950 border border-slate-700 text-white text-xs font-bold px-3 py-2.5 rounded-2xl focus:outline-none focus:border-emerald-500 disabled:opacity-50"
            >
              {SUPPORTED_PAIRS.map((p) => (
                <option key={p.symbol} value={p.symbol}>{p.label}</option>
              ))}
            </select>

            <select
              value={timeframe}
              disabled={!!openPosition}
              onChange={(e) => setTimeframe(e.target.value)}
              className="bg-slate-950 border border-slate-700 text-white text-xs font-semibold px-3 py-2.5 rounded-2xl focus:outline-none focus:border-emerald-500"
            >
              {TIMEFRAMES.map((tf) => (
                <option key={tf.id} value={tf.id}>{tf.label}</option>
              ))}
            </select>

            <select
              value={speedMode}
              onChange={(e) => setSpeedMode(e.target.value)}
              className="bg-slate-950 border border-amber-500/40 text-amber-300 text-xs font-bold px-3 py-2.5 rounded-2xl focus:outline-none focus:border-amber-400"
              title="Velocidade de operação do robô"
            >
              <option value="TURBO">⚡ Scalping Rápido (Ticks)</option>
              <option value="CANDLE">🕒 Normal (Por Vela)</option>
            </select>

            <button
              onClick={() => {
                if (circuitBreakerTripped) setCircuitBreakerTripped(false);
                setBotRunning(!botRunning);
              }}
              className={`px-4 py-2.5 rounded-2xl text-xs font-bold flex items-center gap-2 transition shadow-md ${
                botRunning
                  ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                  : 'bg-rose-500/20 border border-rose-500 text-rose-300 hover:bg-rose-500/30'
              }`}
            >
              {botRunning ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              {botRunning ? 'Robô Ativo (Pausar)' : 'Iniciar Robô Autônomo'}
            </button>

            <button
              onClick={handleFastTrain}
              disabled={isTraining}
              className="px-3.5 py-2.5 rounded-2xl text-xs font-bold bg-indigo-600 hover:bg-indigo-500 text-white flex items-center gap-1.5 transition disabled:opacity-50"
              title="Simula 500 velas reais de histórico para acelerar o aprendizado da IA"
            >
              <Zap className={`w-4 h-4 ${isTraining ? 'animate-spin' : ''}`} />
              {isTraining ? 'Treinando...' : 'Treinar 500 Velas'}
            </button>

            <button
              onClick={() => setContinuousTrain(!continuousTrain)}
              className={`px-3.5 py-2.5 rounded-2xl text-xs font-bold flex items-center gap-1.5 transition border ${
                continuousTrain
                  ? 'bg-purple-600 border-purple-400 text-white shadow-lg shadow-purple-500/30'
                  : 'bg-slate-800 border-slate-700 text-purple-300 hover:bg-slate-700'
              }`}
              title="Mantém o robô treinando continuamente em vários pares e tempos gráficos"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${continuousTrain ? 'animate-spin' : ''}`} />
              {continuousTrain ? 'Treino Contínuo: ON' : 'Treino Contínuo'}
            </button>

            <button
              onClick={() => setShowBrokerPanel(!showBrokerPanel)}
              className={`px-3.5 py-2.5 rounded-2xl text-xs font-bold flex items-center gap-1.5 transition border ${
                brokerConnected
                  ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                  : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
              }`}
              title="Conectar à Binance Spot Testnet"
            >
              <Link2 className="w-3.5 h-3.5" />
              {brokerConnected ? `Corretora: ${brokerEnv}` : 'Conectar Corretora'}
            </button>

            <button
              onClick={handleResetAccount}
              className="p-2.5 rounded-2xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition"
              title="Reiniciar Banca Simulada"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* CONTINUOUS TRAINING STATUS BANNER */}
        {continuousTrain && (
          <div className="bg-purple-950/50 border border-purple-500/40 text-purple-200 px-4 py-2.5 rounded-2xl flex items-center justify-between text-xs">
            <div className="flex items-center gap-2">
              <RefreshCw className="w-4 h-4 text-purple-400 animate-spin" />
              <span><strong>Auto-Evolução Contínua Ativa:</strong> {continuousStatus}</span>
            </div>
            <button onClick={() => setContinuousTrain(false)} className="px-2.5 py-1 bg-purple-600/40 hover:bg-purple-600 rounded-lg font-bold">
              Pausar Treino
            </button>
          </div>
        )}

        {/* BINANCE SPOT TESTNET */}
        {showBrokerPanel && (
          <div className="bg-slate-900 border border-amber-500/40 rounded-3xl p-5 shadow-xl space-y-4">
            <div className="flex flex-wrap justify-between items-start gap-3">
              <div>
                <h3 className="font-bold text-white text-base flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-amber-400" />
                  Binance Spot Testnet
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  Conecte apenas chaves HMAC da <strong>Binance Spot Testnet</strong>. Consulte o saldo fictício e valide uma ordem sem executá-la. O robô continua simulando separadamente.{' '}
                  <a
                    href="https://testnet.binance.vision/"
                    target="_blank"
                    rel="noreferrer"
                    className="text-amber-400 hover:underline inline-flex items-center gap-1 font-semibold"
                  >
                    Gerar chaves grátis na Binance Testnet <ExternalLink className="w-3 h-3" />
                  </a>
                </p>
              </div>
              {brokerConnected && (
                <button
                  onClick={handleDisconnectBroker}
                  disabled={brokerLoading}
                  className="px-3 py-1.5 rounded-xl bg-rose-500/20 border border-rose-500/40 text-rose-300 text-xs font-bold"
                >
                  Desconectar Corretora
                </button>
              )}
            </div>

            {!brokerConnected ? (
              <form onSubmit={handleConnectBroker} className="grid md:grid-cols-4 gap-3 items-end">
                <div className="text-xs font-bold text-amber-300">Binance Spot Testnet • somente teste</div>
                <div>
                  <label className="text-[10px] uppercase font-bold text-slate-400 block mb-1">API Key</label>
                  <input
                    type="password"
                    autoComplete="off"
                    aria-label="API Key da Testnet"
                    required
                    value={brokerKey}
                    onChange={(e) => setBrokerKey(e.target.value)}
                    placeholder="Cole sua API Key"
                    className="w-full bg-slate-950 border border-slate-700 text-white text-xs px-3 py-2.5 rounded-xl focus:outline-none focus:border-amber-400"
                  />
                </div>
                <div>
                  <label className="text-[10px] uppercase font-bold text-slate-400 block mb-1">API Secret</label>
                  <input
                    type="password"
                    required
                    autoComplete="off"
                    aria-label="API Secret da Testnet"
                    value={brokerSecret}
                    onChange={(e) => setBrokerSecret(e.target.value)}
                    placeholder="Cole sua Secret Key"
                    className="w-full bg-slate-950 border border-slate-700 text-white text-xs px-3 py-2.5 rounded-xl focus:outline-none focus:border-amber-400"
                  />
                </div>
                <button
                  type="submit"
                  disabled={brokerLoading}
                  className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs transition disabled:opacity-50"
                >
                  {brokerLoading ? 'Conectando...' : 'Conectar & Verificar Saldo'}
                </button>
              </form>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-950 p-3.5 rounded-2xl border border-slate-800">
                  <div className="flex items-center gap-2 text-xs">
                    <Wallet className="w-4 h-4 text-emerald-400" />
                    <span className="text-slate-300 font-semibold">Saldos na Corretora ({brokerEnv}):</span>
                    <div className="flex flex-wrap gap-2">
                      {brokerBalances.slice(0, 6).map((b) => (
                        <span key={b.asset} className="px-2 py-0.5 rounded-lg bg-slate-900 border border-slate-700 font-mono text-emerald-300">
                          {b.free.toFixed(4)} {b.asset}
                        </span>
                      ))}
                    </div>
                  </div>
                  <button type="button" disabled={brokerLoading} onClick={handleTestOrder}
                    className="rounded-lg border border-amber-500/40 px-3 py-2 text-xs font-bold text-amber-300 disabled:opacity-50">
                    Validar compra de teste • {symbol}
                  </button>
                </div>
              </div>
            )}

            {brokerTest && <p role="status" className="text-xs text-emerald-300">{brokerTest}</p>}
            {brokerError && (
              <div className="p-3 rounded-xl bg-rose-950/50 border border-rose-500/40 text-rose-300 text-xs">
                Erro: {brokerError}
              </div>
            )}
          </div>
        )}

        {/* CIRCUIT BREAKER OR TRAINING BANNER */}
        {circuitBreakerTripped && (
          <div className="bg-rose-950/60 border border-rose-500/60 text-rose-200 px-4 py-3 rounded-2xl flex items-center justify-between text-xs">
            <div className="flex items-center gap-2 font-semibold">
              <ShieldAlert className="w-5 h-5 text-rose-400" />
              Proteção Ativada (Circuit Breaker): o robô foi pausado porque atingiu o limite máximo de perda diária ({dailyMaxLossPct}%).
            </div>
            <button onClick={handleResetAccount} className="px-3 py-1 bg-rose-500 text-white rounded-xl font-bold">
              Resetar Banca
            </button>
          </div>
        )}

        {trainingSummary && (
          <div className="bg-indigo-950/50 border border-indigo-500/40 text-indigo-200 px-4 py-2.5 rounded-2xl flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-indigo-400" />
              <span>
                {trainingSummary.noNewBars ? <strong>Sem velas fechadas novas para o treino deste par e intervalo.</strong> :
                  <><strong>Treino histórico concluído.</strong> {trainingSummary.trades} operações aprendidas &middot; Saldo estimado do replay: <strong>{formatUSD(trainingSummary.finalBalance)}</strong> ({trainingSummary.pnlPct >= 0 ? '+' : ''}{trainingSummary.pnlPct.toFixed(2)}%) &middot; Memória: <strong>{trainingSummary.statesCount} estados</strong>.</>}
              </span>
            </div>
            <button onClick={() => setTrainingSummary(null)} className="text-slate-400 hover:text-white">&times;</button>
          </div>
        )}

        {/* KPI STRIP */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Equity */}
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 shadow-lg">
            <span className="text-[11px] uppercase font-bold text-slate-400">Banca Simulada (Equity)</span>
            <div className="text-2xl font-black text-white mt-1">{formatUSD(liveEquity)}</div>
            <div className={`text-xs font-bold mt-1 flex items-center gap-1 ${dayPnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
              {dayPnlUsd >= 0 ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
              {dayPnlUsd >= 0 ? '+' : ''}{formatUSD(dayPnlUsd)} ({dayPnlPct >= 0 ? '+' : ''}{dayPnlPct.toFixed(2)}%)
            </div>
          </div>

          {/* Active Position */}
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 shadow-lg">
            <div className="flex justify-between items-center">
              <span className="text-[11px] uppercase font-bold text-slate-400">Posição Aberta</span>
              {openPosition && (
                <button
                  onClick={() => closeCurrentPosition(currentPrice, 'Manual', currentFeatures)}
                  className="text-[10px] px-2 py-0.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold"
                >
                  Fechar Agora
                </button>
              )}
            </div>
            {openPosition ? (
              <>
                <div className="flex items-center gap-2 mt-1">
                  <span className={`text-xs font-black px-2 py-0.5 rounded-md ${
                    openPosition.side === 'LONG' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                  }`}>
                    {openPosition.side === 'LONG' ? 'COMPRA' : 'VENDA'}
                  </span>
                  <span className="text-sm font-bold text-white">@ ${formatPrice(openPosition.entryPrice)}</span>
                </div>
                <div className={`text-xs font-bold mt-1.5 ${unrealizedPnl.usd >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  PnL Aberto: {unrealizedPnl.usd >= 0 ? '+' : ''}{formatUSD(unrealizedPnl.usd)} ({unrealizedPnl.pct >= 0 ? '+' : ''}{unrealizedPnl.pct.toFixed(2)}%)
                </div>
              </>
            ) : (
              <>
                <div className="text-lg font-bold text-slate-400 mt-1">Sem Posição</div>
                <div className="text-xs text-slate-500 mt-1">Aguardando gatilho da IA...</div>
              </>
            )}
          </div>

          {/* Win Rate */}
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 shadow-lg">
            <span className="text-[11px] uppercase font-bold text-slate-400">Taxa de Acerto (IA)</span>
            <div className="text-2xl font-black text-white mt-1">{winRate.toFixed(1)}%</div>
            <div className="text-xs text-slate-400 mt-1">
              <span className="text-emerald-400 font-bold">{brain.wins} Gains</span> &middot;{' '}
              <span className="text-rose-400 font-bold">{brain.losses} Losses</span> ({brain.totalTrades} total)
            </div>
          </div>

          {/* AI Evolution */}
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 shadow-lg">
            <span className="text-[11px] uppercase font-bold text-slate-400">Rede Neural MLP + Q-Table</span>
            <div className="text-2xl font-black text-indigo-400 mt-1">Geração #{brain.generation}</div>
            <div className="text-[11px] text-slate-400 mt-1">
              {qStatesCount} estados &middot; Replay: <strong className="text-purple-300">{brain.neuralNet?.replayBuffer?.length || 0}/400</strong> &middot; Loss: {(brain.neuralNet?.lastLoss || 0).toFixed(3)}
            </div>
          </div>
        </div>

        {/* MAIN WORKSPACE: CHART + BRAIN & RISK */}
        <div className="grid lg:grid-cols-3 gap-5">
          {/* LEFT 2 COLS: LIVE CHART & AI THOUGHT */}
          <div className="lg:col-span-2 space-y-5">
            {/* Live Price Chart */}
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 shadow-xl">
              <div className="flex flex-wrap justify-between items-center gap-2 mb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <Activity className="w-4 h-4 text-emerald-400" />
                    <h2 className="font-bold text-white text-base">{symbol} ({timeframe}) — Tempo Real</h2>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Preço atual: <strong className="text-white font-mono">${formatPrice(currentPrice)}</strong>
                    {currentFeatures && (
                      <>
                        {' '}&middot; RSI(14): <strong className={currentFeatures.rsi < 35 ? 'text-emerald-400' : currentFeatures.rsi > 65 ? 'text-rose-400' : 'text-slate-200'}>{currentFeatures.rsi.toFixed(1)}</strong>
                        {' '}&middot; Vol: <strong className="text-slate-200">{currentFeatures.volRatio.toFixed(2)}x</strong>
                      </>
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-3 text-[11px]">
                  <span className="flex items-center gap-1 text-emerald-400"><span className="w-2.5 h-0.5 bg-emerald-400 inline-block"></span> Preço</span>
                  <span className="flex items-center gap-1 text-amber-400"><span className="w-2.5 h-0.5 bg-amber-400 inline-block"></span> EMA 9</span>
                  <span className="flex items-center gap-1 text-indigo-400"><span className="w-2.5 h-0.5 bg-indigo-400 inline-block"></span> EMA 21</span>
                </div>
              </div>

              {/* IA v2.0 MARKET INTELLIGENCE STRIP */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-4 text-xs">
                <div className="bg-slate-950 border border-slate-800 rounded-2xl p-2.5">
                  <span className="text-[10px] uppercase text-slate-400 block">Regime (ADX)</span>
                  <span className={`font-bold ${currentFeatures?.regime === 'TRENDING' ? 'text-emerald-400' : 'text-amber-400'}`}>
                    {currentFeatures ? `${currentFeatures.regime === 'TRENDING' ? 'Tendência' : 'Lateral'} (${currentFeatures.adx.toFixed(1)})` : '--'}
                  </span>
                </div>
                <div className="bg-slate-950 border border-slate-800 rounded-2xl p-2.5">
                  <span className="text-[10px] uppercase text-slate-400 block">Volatilidade (ATR)</span>
                  <span className="font-bold text-sky-400 font-mono">
                    {currentFeatures ? `${(currentFeatures.atrPct * 100).toFixed(3)}%` : '--'}
                  </span>
                </div>
                <div className="bg-slate-950 border border-slate-800 rounded-2xl p-2.5">
                  <span className="text-[10px] uppercase text-slate-400 block">Macro ({timeframe === '15m' ? '1h' : '15m'})</span>
                  <span className={`font-bold ${macroTrend > 0.08 ? 'text-emerald-400' : macroTrend < -0.08 ? 'text-rose-400' : 'text-slate-300'}`}>
                    {macroTrend > 0.08 ? `Alta (+${(macroTrend * 100).toFixed(0)}%)` : macroTrend < -0.08 ? `Baixa (${(macroTrend * 100).toFixed(0)}%)` : 'Neutro'}
                  </span>
                </div>
                <div className="bg-slate-950 border border-slate-800 rounded-2xl p-2.5">
                  <span className="text-[10px] uppercase text-slate-400 block">Book de Ofertas</span>
                  <div className="flex items-center justify-between text-[11px] font-bold">
                    <span className="text-emerald-400">{orderBook.buyPressurePct.toFixed(0)}% C</span>
                    <span className="text-rose-400">{(100 - orderBook.buyPressurePct).toFixed(0)}% V</span>
                  </div>
                  <div className="w-full h-1.5 bg-rose-500/40 rounded-full overflow-hidden mt-1">
                    <div className="h-full bg-emerald-400 transition-all duration-500" style={{ width: `${orderBook.buyPressurePct}%` }} />
                  </div>
                </div>
              </div>

              <div className="h-72 w-full">
                {loadingMarket ? (
                  <div className="h-full flex items-center justify-center text-xs text-slate-400">
                    Conectando ao feed em tempo real da Binance...
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={chartData}>
                      <defs>
                        <linearGradient id="priceFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#10b981" stopOpacity={0.25} />
                          <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                      <XAxis dataKey="time" stroke="#64748b" tick={{ fontSize: 10 }} minTickGap={25} />
                      <YAxis
                        domain={['auto', 'auto']}
                        stroke="#64748b"
                        tick={{ fontSize: 10 }}
                        tickFormatter={(v) => `$${formatPrice(v)}`}
                        width={70}
                      />
                      <Tooltip
                        contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '12px', fontSize: '12px' }}
                        formatter={(val, name) => [`$${formatPrice(val)}`, name]}
                      />
                      {openPosition && (
                        <ReferenceLine
                          y={openPosition.entryPrice}
                          stroke={openPosition.side === 'LONG' ? '#10b981' : '#f43f5e'}
                          strokeDasharray="4 4"
                          label={{ value: `Entrada ${openPosition.side}`, fill: '#e2e8f0', fontSize: 10 }}
                        />
                      )}
                      <Area type="monotone" dataKey="price" name="Preço" stroke="#10b981" strokeWidth={2} fill="url(#priceFill)" isAnimationActive={false} />
                      <Line type="monotone" dataKey="ema9" name="EMA 9" stroke="#f59e0b" strokeWidth={1.5} dot={false} isAnimationActive={false} />
                      <Line type="monotone" dataKey="ema21" name="EMA 21" stroke="#6366f1" strokeWidth={1.5} dot={false} isAnimationActive={false} />
                    </ComposedChart>
                  </ResponsiveContainer>
                )}
              </div>

              {/* AI LIVE THOUGHT BAR */}
              <div className="mt-4 p-3.5 rounded-2xl bg-slate-950 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <Cpu className="w-5 h-5 text-indigo-400 shrink-0" />
                  <div>
                    <div className="text-[10px] uppercase font-bold text-slate-400">Pensamento Atual da IA</div>
                    <div className="text-xs text-slate-200 font-medium">{lastDecision.reason}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className={`px-2.5 py-1 rounded-xl text-xs font-black ${
                    lastDecision.action === 'BUY' ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40' :
                    lastDecision.action === 'SELL' ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40' :
                    'bg-slate-800 text-slate-300'
                  }`}>
                    {lastDecision.action === 'BUY' ? 'COMPRA' : lastDecision.action === 'SELL' ? 'VENDA' : lastDecision.action === 'CLOSE' ? 'FECHAR' : 'AGUARDANDO'}
                  </span>
                  <span className="text-xs font-mono text-slate-400">Conf: {lastDecision.confidence}%</span>
                </div>
              </div>
            </div>

            {/* Equity Curve */}
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 shadow-xl">
              <div className="flex justify-between items-center mb-3">
                <h3 className="font-bold text-white text-sm flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-emerald-400" /> Curva de Patrimônio (Paper Trading)
                </h3>
                <span className="text-xs text-slate-400">{trades.length} operações fechadas nesta sessão</span>
              </div>
              <div className="h-40 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={equityHistory}>
                    <defs>
                      <linearGradient id="eqGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#6366f1" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#6366f1" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey="label" stroke="#64748b" tick={{ fontSize: 10 }} />
                    <YAxis domain={['auto', 'auto']} stroke="#64748b" tick={{ fontSize: 10 }} tickFormatter={(v) => `$${v}`} width={55} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '12px', fontSize: '12px' }}
                      formatter={(v) => [formatUSD(v), 'Patrimônio']}
                    />
                    <Area type="monotone" dataKey="equity" stroke="#818cf8" strokeWidth={2} fill="url(#eqGrad)" isAnimationActive={false} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* RIGHT COL: AI BRAIN WEIGHTS + RISK MANAGEMENT */}
          <div className="space-y-5">
            {/* Adaptive Weights */}
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 shadow-xl space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-white text-sm flex items-center gap-2">
                  <Brain className="w-4 h-4 text-indigo-400" /> Pesos Neurais (7 Fatores)
                </h3>
                <div className="flex items-center gap-2">
                  <button
                    onClick={handleExportBrain}
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
                    title="Exportar Cérebro Treinado (JSON)"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
                    title="Importar Cérebro (JSON)"
                  >
                    <Upload className="w-3.5 h-3.5" />
                  </button>
                  <input ref={fileInputRef} type="file" accept=".json" onChange={handleImportBrain} className="hidden" />
                  <button
                    onClick={handleResetBrain}
                    className="text-[11px] text-slate-400 hover:text-rose-400 transition ml-1"
                    title="Zerar aprendizado da IA"
                  >
                    Zerar
                  </button>
                </div>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Rede Neural MLP (8→12→3) + Experience Replay ajustam estes pesos após cada operação.
              </p>

              <div className="space-y-2.5">
                {[
                  { key: 'ema', label: 'EMA 9/21 (Tendência)', color: 'bg-amber-400' },
                  { key: 'rsi', label: 'RSI 14 (Sobrecompra/Venda)', color: 'bg-emerald-400' },
                  { key: 'macd', label: 'MACD (Momentum)', color: 'bg-indigo-400' },
                  { key: 'bollinger', label: 'Bollinger (Volatilidade)', color: 'bg-sky-400' },
                  { key: 'volume', label: 'Volume Relativo', color: 'bg-purple-400' },
                  { key: 'macro', label: 'Tendência Macro (15m)', color: 'bg-teal-400' },
                  { key: 'orderbook', label: 'Fluxo Book de Ofertas', color: 'bg-pink-400' },
                ].map((ind) => {
                  const pct = (brain.weights[ind.key] || 0) * 100;
                  const liveSig = currentFeatures ? currentFeatures.signals[ind.key] : 0;
                  return (
                    <div key={ind.key} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-slate-300 font-medium">{ind.label}</span>
                        <span className="font-mono text-white font-bold">
                          {pct.toFixed(1)}%
                          <span className={`ml-1.5 text-[10px] ${liveSig >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                            ({liveSig >= 0 ? '+' : ''}{(liveSig * 100).toFixed(0)}%)
                          </span>
                        </span>
                      </div>
                      <div className="w-full h-2 bg-slate-950 rounded-full overflow-hidden border border-slate-800">
                        <div className={`h-full ${ind.color} transition-all duration-500`} style={{ width: `${Math.min(100, pct * 1.8)}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Risk Management */}
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 shadow-xl space-y-4">
              <h3 className="font-bold text-white text-sm flex items-center gap-2">
                <Sliders className="w-4 h-4 text-emerald-400" /> Gestão de Risco Automática
              </h3>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="bg-slate-950 border border-slate-800 rounded-2xl p-2.5">
                  <span className="text-[10px] text-slate-400 uppercase block">Stop Loss (%)</span>
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    max="10"
                    value={stopLossPct}
                    onChange={(e) => setStopLossPct(Math.max(0.1, Number(e.target.value)))}
                    className="bg-transparent text-rose-400 font-bold text-sm w-full focus:outline-none mt-0.5"
                  />
                </div>
                <div className="bg-slate-950 border border-slate-800 rounded-2xl p-2.5">
                  <span className="text-[10px] text-slate-400 uppercase block">Take Profit (%)</span>
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    max="20"
                    value={takeProfitPct}
                    onChange={(e) => setTakeProfitPct(Math.max(0.1, Number(e.target.value)))}
                    className="bg-transparent text-emerald-400 font-bold text-sm w-full focus:outline-none mt-0.5"
                  />
                </div>
                <div className="bg-slate-950 border border-slate-800 rounded-2xl p-2.5">
                  <span className="text-[10px] text-slate-400 uppercase block">Mão / Ordem (%)</span>
                  <input
                    type="number"
                    step="5"
                    min="5"
                    max="100"
                    value={positionSizePct}
                    onChange={(e) => setPositionSizePct(Math.min(100, Math.max(5, Number(e.target.value))))}
                    className="bg-transparent text-white font-bold text-sm w-full focus:outline-none mt-0.5"
                  />
                </div>
                <div className="bg-slate-950 border border-slate-800 rounded-2xl p-2.5">
                  <span className="text-[10px] text-slate-400 uppercase block">Limite Perda/Dia (%)</span>
                  <input
                    type="number"
                    step="0.5"
                    min="1"
                    max="50"
                    value={dailyMaxLossPct}
                    onChange={(e) => setDailyMaxLossPct(Math.max(1, Number(e.target.value)))}
                    className="bg-transparent text-amber-400 font-bold text-sm w-full focus:outline-none mt-0.5"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label className="flex items-center justify-between p-2.5 bg-slate-950 border border-slate-800 rounded-2xl cursor-pointer text-xs">
                  <span className="text-slate-300 font-medium">Stop/Alvo Dinâmico (ATR 1:2)</span>
                  <input
                    type="checkbox"
                    checked={useDynamicATR}
                    onChange={(e) => setUseDynamicATR(e.target.checked)}
                    className="accent-sky-500 w-4 h-4"
                  />
                </label>
                <label className="flex items-center justify-between p-2.5 bg-slate-950 border border-slate-800 rounded-2xl cursor-pointer text-xs">
                  <span className="text-slate-300 font-medium">Filtro ADX (Evita Lateralidade)</span>
                  <input
                    type="checkbox"
                    checked={regimeFilter}
                    onChange={(e) => setRegimeFilter(e.target.checked)}
                    className="accent-indigo-500 w-4 h-4"
                  />
                </label>
                <label className="flex items-center justify-between p-2.5 bg-slate-950 border border-slate-800 rounded-2xl cursor-pointer text-xs">
                  <span className="text-slate-300 font-medium">Trailing Stop Dinâmico</span>
                  <input
                    type="checkbox"
                    checked={trailingStop}
                    onChange={(e) => setTrailingStop(e.target.checked)}
                    className="accent-emerald-500 w-4 h-4"
                  />
                </label>
              </div>
            </div>
          </div>
        </div>

        {/* BOTTOM TABS: TRADES, LESSONS LEARNED, Q-TABLE MEMORY */}
        <div className="bg-slate-900 border border-slate-800 rounded-3xl shadow-xl overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 p-4 border-b border-slate-800">
            {[
              { id: 'trades', label: `Operações (${trades.length + (openPosition ? 1 : 0)})`, icon: History },
              { id: 'supervisor', label: `Supervisor IA & Meta (${localAudit.readinessScore}%)`, icon: ShieldCheck },
              { id: 'lessons', label: `Diário de Aprendizado (${brain.lessonsLearned?.length || 0})`, icon: BookOpen },
              { id: 'qtable', label: `Memória Q-Table (${qStatesCount} estados)`, icon: Database },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  onClick={() => setBottomTab(t.id)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
                    bottomTab === t.id
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {t.label}
                </button>
              );
            })}
          </div>

          <div className="overflow-x-auto max-h-80 overflow-y-auto">
            {bottomTab === 'trades' && (
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-950 text-slate-400 uppercase sticky top-0">
                  <tr>
                    <th className="p-3 pl-5">Hora</th>
                    <th className="p-3">Ativo / Lado</th>
                    <th className="p-3 text-right">Entrada</th>
                    <th className="p-3 text-right">Saída</th>
                    <th className="p-3 text-center">Motivo</th>
                    <th className="p-3 text-right pr-5">Resultado (Líquido)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {openPosition && (
                    <tr className="bg-emerald-950/30 border-l-2 border-emerald-400">
                      <td className="p-3 pl-5 text-emerald-300 font-mono font-bold">{openPosition.entryTime || 'AGORA'}</td>
                      <td className="p-3">
                        <span className="font-bold text-white mr-1.5">{symbol}</span>
                        <span className={`px-1.5 py-0.5 rounded font-bold text-[10px] mr-1.5 ${
                          openPosition.side === 'LONG' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                        }`}>
                          {openPosition.side}
                        </span>
                        <span className="px-1.5 py-0.5 rounded font-bold text-[10px] bg-amber-500/20 text-amber-300 animate-pulse">
                          AO VIVO
                        </span>
                      </td>
                      <td className="p-3 text-right font-mono">${formatPrice(openPosition.entryPrice)}</td>
                      <td className="p-3 text-right font-mono text-slate-300">${formatPrice(currentPrice)}</td>
                      <td className="p-3 text-center text-amber-300 font-semibold">Em Aberto</td>
                      <td className={`p-3 text-right pr-5 font-bold ${unrealizedPnl.usd >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {unrealizedPnl.usd >= 0 ? '+' : ''}{formatUSD(unrealizedPnl.usd)} ({unrealizedPnl.pct >= 0 ? '+' : ''}{unrealizedPnl.pct.toFixed(2)}%)
                      </td>
                    </tr>
                  )}
                  {trades.length === 0 && !openPosition ? (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-slate-500">
                        Nenhuma operação encerrada ainda. O robô está analisando o mercado ao vivo — ou clique em <strong>"Treinar 500 Velas"</strong> / <strong>"Treino Contínuo"</strong>!
                      </td>
                    </tr>
                  ) : (
                    trades.map((tr) => (
                      <tr key={tr.id} className="hover:bg-slate-850/50">
                        <td className="p-3 pl-5 text-slate-400 font-mono">{tr.time}</td>
                        <td className="p-3">
                          <span className="font-bold text-white mr-1.5">{tr.symbol}</span>
                          <span className={`px-1.5 py-0.5 rounded font-bold text-[10px] mr-1.5 ${
                            tr.side === 'LONG' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                          }`}>
                            {tr.side}
                          </span>
                          <span className={`px-1.5 py-0.5 rounded font-bold text-[10px] ${
                            tr.source === 'TREINO'
                              ? 'bg-indigo-500/20 text-indigo-300'
                              : 'bg-emerald-500/15 text-emerald-300'
                          }`}>
                            {tr.source === 'TREINO' ? 'TREINO' : 'AO VIVO'}
                          </span>
                        </td>
                        <td className="p-3 text-right font-mono">${formatPrice(tr.entryPrice)}</td>
                        <td className="p-3 text-right font-mono">${formatPrice(tr.exitPrice)}</td>
                        <td className="p-3 text-center text-slate-300">{tr.exitReason}</td>
                        <td className={`p-3 text-right pr-5 font-bold ${tr.pnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {tr.pnlUsd >= 0 ? '+' : ''}{formatUSD(tr.pnlUsd)} ({tr.pnlPct >= 0 ? '+' : ''}{(tr.pnlPct * 100).toFixed(2)}%)
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}

            {bottomTab === 'supervisor' && (
              <div className="p-5 space-y-5 text-xs">
                <PaperAuditPanel journal={auditJournal} symbol={symbol} timeframe={timeframe} />
                {/* Historical diagnostics are not evidence of production readiness. */}
                <div className="grid md:grid-cols-2 gap-4">
                  <div className="bg-slate-950 border border-slate-800 rounded-2xl p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="font-bold text-white text-sm flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-emerald-400" />
                        Indicadores do treino (modo demo)
                      </h4>
                      <span className={`px-2.5 py-0.5 rounded-full font-black ${
                        localAudit.readinessScore >= 75 ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'
                      }`}>
                        {localAudit.readinessScore}% dos critérios do treino
                      </span>
                    </div>
                    <div className="space-y-2">
                      {localAudit.checks.map((c, idx) => (
                        <div key={idx} className="flex items-center justify-between bg-slate-900/70 px-3 py-2 rounded-xl border border-slate-800/80">
                          <div className="flex items-center gap-2">
                            {c.passed ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                            ) : (
                              <XCircle className="w-4 h-4 text-slate-500 shrink-0" />
                            )}
                            <span className={c.passed ? 'text-slate-200' : 'text-slate-400'}>{c.label}</span>
                          </div>
                          <span className="font-mono font-bold text-white">{c.value}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Quantitative Coach + WhatsApp Meta AI Export */}
                  <div className="bg-slate-950 border border-slate-800 rounded-2xl p-4 flex flex-col justify-between space-y-3">
                    <div className="space-y-2">
                      <h4 className="font-bold text-white text-sm flex items-center gap-2">
                        <Sparkles className="w-4 h-4 text-indigo-400" />
                        Diagnóstico Automático do Supervisor
                      </h4>
                      <ul className="space-y-1.5 text-slate-300 list-disc pl-4">
                        {localAudit.tips.map((tip, i) => (
                          <li key={i}>{tip}</li>
                        ))}
                      </ul>
                    </div>

                    <div className="flex flex-wrap gap-2 pt-2">
                      {localAudit.hasRecommendations && (
                        <button
                          onClick={handleApplyCoachSettings}
                          className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold transition"
                        >
                          Aplicar Ajustes Recomendados
                        </button>
                      )}
                      <a
                        href={buildWhatsAppReportUrl({ symbol, timeframe, brain, audit: localAudit, blindMetrics })}
                        target="_blank"
                        rel="noreferrer"
                        className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-1.5 transition"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        Enviar Relatório p/ Meta AI (WhatsApp)
                      </a>
                    </div>
                  </div>
                </div>

                {/* Meta Llama 3.3 Live Supervisor (Groq) + Telegram Mobile Push */}
                <div className="grid md:grid-cols-2 gap-4">
                  <div className="bg-slate-950 border border-purple-500/30 rounded-2xl p-4 space-y-3">
                    <div>
                      <h4 className="font-bold text-white text-sm flex items-center gap-2">
                        <Brain className="w-4 h-4 text-purple-400" />
                        Auditoria ao Vivo com IA Meta (Llama 3.3 70B)
                      </h4>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Use uma chave gratuita da{' '}
                        <a href="https://console.groq.com/keys" target="_blank" rel="noreferrer" className="text-purple-400 hover:underline">
                          Groq (Meta Llama 3.3)
                        </a>{' '}
                        para a IA da Meta vigiar e sugerir melhorias diretamente aqui.
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="password"
                        value={groqApiKey}
                        onChange={(e) => setGroqApiKey(e.target.value)}
                        placeholder="Cole sua Groq API Key (gsk_...)"
                        className="flex-1 bg-slate-900 border border-slate-700 text-white px-3 py-2 rounded-xl focus:outline-none focus:border-purple-400"
                      />
                      <button
                        onClick={handleAskMetaLlama}
                        disabled={metaCoachLoading}
                        className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-bold transition disabled:opacity-50"
                      >
                        {metaCoachLoading ? 'Analisando...' : 'Consultar Meta IA'}
                      </button>
                    </div>
                    {metaCoachError && <div className="text-rose-400 text-[11px]">{metaCoachError}</div>}
                    {metaCoachReply && (
                      <div className="p-3 bg-slate-900 border border-slate-800 rounded-xl text-slate-200 whitespace-pre-wrap leading-relaxed max-h-44 overflow-y-auto">
                        {metaCoachReply}
                      </div>
                    )}
                  </div>

                  {/* Telegram Push Alerts */}
                  <div className="bg-slate-950 border border-sky-500/30 rounded-2xl p-4 space-y-3">
                    <div>
                      <h4 className="font-bold text-white text-sm flex items-center gap-2">
                        <Send className="w-4 h-4 text-sky-400" />
                        Alertas no Celular (Telegram Bot)
                      </h4>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Receba o resumo de desempenho e alertas do robô direto no seu celular.
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="password"
                        value={tgToken}
                        onChange={(e) => setTgToken(e.target.value)}
                        placeholder="Bot Token (@BotFather)"
                        className="bg-slate-900 border border-slate-700 text-white px-3 py-2 rounded-xl focus:outline-none focus:border-sky-400"
                      />
                      <input
                        type="text"
                        value={tgChatId}
                        onChange={(e) => setTgChatId(e.target.value)}
                        placeholder="Seu Chat ID"
                        className="bg-slate-900 border border-slate-700 text-white px-3 py-2 rounded-xl focus:outline-none focus:border-sky-400"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <button
                        onClick={handleSendTelegram}
                        className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-bold transition"
                      >
                        Enviar Resumo p/ Meu Celular
                      </button>
                      {tgStatus && <span className="text-[11px] text-sky-300">{tgStatus}</span>}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {bottomTab === 'lessons' && (
              <div className="divide-y divide-slate-800/70">
                {(!brain.lessonsLearned || brain.lessonsLearned.length === 0) ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    Nenhuma lição registrada ainda. Cada operação encerrada gera um aprendizado na Q-Table e nos pesos dos indicadores.
                  </div>
                ) : (
                  brain.lessonsLearned.map((l) => (
                    <div key={l.id} className="p-3.5 px-5 flex items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-2.5">
                        {l.outcome === 'WIN' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                        ) : (
                          <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                        )}
                        <span className="text-slate-200">{l.text}</span>
                      </div>
                      <span className="text-slate-500 font-mono shrink-0">{l.time}</span>
                    </div>
                  ))
                )}
              </div>
            )}

            {bottomTab === 'qtable' && (
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-950 text-slate-400 uppercase sticky top-0">
                  <tr>
                    <th className="p-3 pl-5">Estado de Mercado</th>
                    <th className="p-3 text-right">Q(BUY)</th>
                    <th className="p-3 text-right">Q(SELL)</th>
                    <th className="p-3 text-right pr-5">Q(HOLD)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {qStatesCount === 0 ? (
                    <tr>
                      <td colSpan={4} className="p-6 text-center text-slate-500">
                        Q-Table vazia. Clique em "Treinar IA (500 Velas)" ou aguarde operações ao vivo.
                      </td>
                    </tr>
                  ) : (
                    Object.entries(brain.qTable).map(([state, vals]) => (
                      <tr key={state} className="hover:bg-slate-850/50">
                        <td className="p-3 pl-5 font-mono text-indigo-300">{state}</td>
                        <td className={`p-3 text-right font-mono font-bold ${vals.BUY >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {vals.BUY.toFixed(3)}
                        </td>
                        <td className={`p-3 text-right font-mono font-bold ${vals.SELL >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {vals.SELL.toFixed(3)}
                        </td>
                        <td className="p-3 text-right pr-5 font-mono text-slate-400">
                          {vals.HOLD.toFixed(3)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}
          </div>
        </div>

      </div>
    </div>
  );
}
