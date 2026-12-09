/**
 * IA v2.0 Hybrid Engine:
 * - MLP Neural Network (8 -> 12 -> 3) with Backpropagation & Experience Replay
 * - Q-Table tabular memory
 * - Adaptive Indicator Weights (EMA, RSI, MACD, Bollinger, Volume, Macro 15m, Order Book)
 * - Market Regime Filter (ADX) & Anti-Tilt Loss Streak Protection
 */
import { createNeuralNet, forwardMLP, recordAndReplay } from './neuralNet.js';

const BRAIN_STORAGE_KEY = 'alphabot_rl_brain_v2';

export const DEFAULT_WEIGHTS = {
  ema: 0.22,
  rsi: 0.16,
  macd: 0.18,
  bollinger: 0.10,
  volume: 0.06,
  macro: 0.16,
  orderbook: 0.12,
};

export function createInitialBrain() {
  return {
    version: 2,
    qTable: {},
    weights: { ...DEFAULT_WEIGHTS },
    neuralNet: createNeuralNet(),
    epsilon: 0.22,
    learningRate: 0.18,
    discountFactor: 0.88,
    totalTrades: 0,
    wins: 0,
    losses: 0,
    lossStreak: 0,
    bestWinStreak: 0,
    currentWinStreak: 0,
    totalNetPnlPct: 0,
    generation: 1,
    lessonsLearned: [],
  };
}

export function loadBrain() {
  try {
    const raw = localStorage.getItem(BRAIN_STORAGE_KEY);
    if (!raw) return createInitialBrain();
    const parsed = JSON.parse(raw);
    const fresh = createInitialBrain();
    return {
      ...fresh,
      ...parsed,
      weights: { ...DEFAULT_WEIGHTS, ...(parsed.weights || {}) },
      neuralNet: parsed.neuralNet && parsed.neuralNet.w1 ? parsed.neuralNet : fresh.neuralNet,
    };
  } catch {
    return createInitialBrain();
  }
}

export function saveBrain(brain) {
  try {
    localStorage.setItem(BRAIN_STORAGE_KEY, JSON.stringify(brain));
  } catch {
    // ignore storage quota errors
  }
}

export function resetBrainStorage() {
  const fresh = createInitialBrain();
  saveBrain(fresh);
  return fresh;
}

export function exportBrainJSON(brain) {
  return JSON.stringify(brain, null, 2);
}

export function importBrainJSON(jsonText) {
  const parsed = JSON.parse(jsonText);
  if (!parsed || !parsed.weights || !parsed.qTable) {
    throw new Error('Arquivo de cérebro inválido.');
  }
  const merged = {
    ...createInitialBrain(),
    ...parsed,
    weights: { ...DEFAULT_WEIGHTS, ...parsed.weights },
    neuralNet: parsed.neuralNet && parsed.neuralNet.w1 ? parsed.neuralNet : createNeuralNet(),
  };
  saveBrain(merged);
  return merged;
}

function normalizeWeights(weights) {
  const keys = Object.keys(DEFAULT_WEIGHTS);
  const clamped = {};
  let sum = 0;
  for (const k of keys) {
    clamped[k] = Math.max(0.03, Math.min(0.45, weights[k] ?? DEFAULT_WEIGHTS[k]));
    sum += clamped[k];
  }
  for (const k of keys) {
    clamped[k] = Number((clamped[k] / sum).toFixed(4));
  }
  return clamped;
}

/**
 * Ensemble decision combining MLP Neural Net + Q-Table + Weighted Signals + Regime Filter + Anti-Tilt.
 */
export function decideAction(brain, features, openPosition = null, options = {}) {
  const { allowExploration = true, regimeFilter = true } = options;

  if (!features) {
    return {
      action: 'HOLD',
      confidence: 0,
      sizeMultiplier: 1,
      reason: 'Aguardando velas suficientes...',
      stateKey: 'INIT',
      weightedScore: 0,
      mlpScores: { BUY: 0, SELL: 0, HOLD: 0 },
    };
  }

  const { signals, stateKey, featureVector, regime, adx } = features;
  const w = brain.weights;

  // 1. Weighted Technical + Macro + Order Book score in [-1, 1]
  const weightedScore =
    (signals.ema || 0) * w.ema +
    (signals.rsi || 0) * w.rsi +
    (signals.macd || 0) * w.macd +
    (signals.bollinger || 0) * w.bollinger +
    (signals.volume || 0) * w.volume +
    (signals.macro || 0) * w.macro +
    (signals.orderbook || 0) * w.orderbook;

  // 2. Q-Table lookup
  const qEntry = brain.qTable[stateKey] || { BUY: 0, SELL: 0, HOLD: 0 };

  // 3. MLP Neural Network forward pass
  const mlpOut = brain.neuralNet ? forwardMLP(brain.neuralNet, featureVector).output : [0, 0, 0];
  const mlpScores = { BUY: mlpOut[0], SELL: mlpOut[1], HOLD: mlpOut[2] };

  // 4. Ensemble score (MLP + Q-Table + Weighted Signals)
  const buyScore = mlpScores.BUY * 0.45 + qEntry.BUY * 0.35 + Math.max(0, weightedScore) * 1.4;
  const sellScore = mlpScores.SELL * 0.45 + qEntry.SELL * 0.35 + Math.max(0, -weightedScore) * 1.4;
  const holdScore = mlpScores.HOLD * 0.45 + qEntry.HOLD * 0.35 + (1 - Math.abs(weightedScore)) * 0.32;

  // Anti-Tilt: require stronger conviction after consecutive losses
  const antiTiltActive = (brain.lossStreak || 0) >= 3;
  const minThreshold = antiTiltActive ? 0.14 : 0.06;

  let action = 'HOLD';
  let isExploration = false;
  let blockedByRegime = false;

  if (openPosition) {
    if (openPosition.side === 'LONG' && (weightedScore < -0.15 || mlpScores.SELL > mlpScores.BUY + 0.35)) {
      action = 'CLOSE';
    } else if (openPosition.side === 'SHORT' && (weightedScore > 0.15 || mlpScores.BUY > mlpScores.SELL + 0.35)) {
      action = 'CLOSE';
    } else {
      action = 'HOLD';
    }
  } else {
    // Market Regime Filter: skip weak signals when ADX shows choppy sideways market
    if (regimeFilter && regime === 'SIDEWAYS' && Math.abs(weightedScore) < 0.24) {
      action = 'HOLD';
      blockedByRegime = true;
    } else if (allowExploration && Math.random() < brain.epsilon) {
      isExploration = true;
      const choices = ['BUY', 'SELL', 'HOLD'];
      action = choices[Math.floor(Math.random() * choices.length)];
    } else {
      if (buyScore > sellScore && buyScore > holdScore && weightedScore > minThreshold) {
        action = 'BUY';
      } else if (sellScore > buyScore && sellScore > holdScore && weightedScore < -minThreshold) {
        action = 'SELL';
      } else {
        action = 'HOLD';
      }
    }
  }

  const maxScore = Math.max(buyScore, sellScore, holdScore, 0.01);
  const rawConf = Math.min(99, Math.max(15, Math.round(Math.abs(weightedScore) * 75 + maxScore * 20)));

  // Adaptive position sizing multiplier based on confidence & anti-tilt
  let sizeMultiplier = rawConf >= 75 ? 1.2 : rawConf >= 50 ? 1.0 : 0.75;
  if (antiTiltActive) sizeMultiplier = Math.min(sizeMultiplier, 0.5);

  const stateLabel = stateKey.replace(/_/g, ' · ');
  const reason = blockedByRegime
    ? `Filtro ADX (${adx.toFixed(1)}): mercado lateralizado — evitando ruído e taxas.`
    : isExploration
      ? `Exploração (ε=${(brain.epsilon * 100).toFixed(0)}%): testando ${action} em [${stateLabel}]`
      : action === 'BUY'
        ? `MLP+Q COMPRA (Sinal +${(weightedScore * 100).toFixed(0)}% | MLP=${mlpScores.BUY.toFixed(2)} | ADX=${adx.toFixed(0)})${antiTiltActive ? ' [Anti-Tilt 50%]' : ''}`
        : action === 'SELL'
          ? `MLP+Q VENDA (Sinal ${(weightedScore * 100).toFixed(0)}% | MLP=${mlpScores.SELL.toFixed(2)} | ADX=${adx.toFixed(0)})${antiTiltActive ? ' [Anti-Tilt 50%]' : ''}`
          : action === 'CLOSE'
            ? `Reversão Neural detectada (${(weightedScore * 100).toFixed(0)}%) — encerrando posição`
            : `Aguardando confluência (${(weightedScore * 100).toFixed(0)}%) | [${stateLabel}]`;

  return {
    action,
    confidence: rawConf,
    sizeMultiplier,
    antiTiltActive,
    weightedScore,
    stateKey,
    qValues: qEntry,
    mlpScores,
    isExploration,
    blockedByRegime,
    reason,
  };
}

/**
 * Updates Q-Table, runs MLP Backpropagation + Experience Replay, and adapts indicator weights.
 */
export function learnFromTrade(brain, closedTrade, nextFeatures) {
  const { entryStateKey, entryVector, side, pnlPct, entrySignals, exitReason } = closedTrade;
  const entryAction = side === 'LONG' ? 'BUY' : 'SELL';
  const actionIdx = side === 'LONG' ? 0 : 1;
  const nextStateKey = nextFeatures ? nextFeatures.stateKey : entryStateKey;
  const nextVector = nextFeatures ? nextFeatures.featureVector : null;

  // Risk-averse reward: profit gets +200x, loss gets -225x
  const reward = pnlPct >= 0 ? pnlPct * 200 : pnlPct * 225;

  // 1. Q-Table Bellman TD update
  const qTable = { ...brain.qTable };
  const currentQ = { ...(qTable[entryStateKey] || { BUY: 0, SELL: 0, HOLD: 0 }) };
  const nextQ = qTable[nextStateKey] || { BUY: 0, SELL: 0, HOLD: 0 };
  const maxNextQ = Math.max(nextQ.BUY, nextQ.SELL, nextQ.HOLD);

  const oldQ = currentQ[entryAction];
  const updatedQ = oldQ + brain.learningRate * (reward + brain.discountFactor * maxNextQ - oldQ);
  currentQ[entryAction] = Number(updatedQ.toFixed(4));
  qTable[entryStateKey] = currentQ;

  // 2. MLP Neural Network Backpropagation + Experience Replay
  const updatedNet = recordAndReplay(
    brain.neuralNet || createNeuralNet(),
    entryVector
      ? {
          input: entryVector,
          actionIdx,
          reward: Math.max(-2.5, Math.min(2.5, reward)),
          nextInput: nextVector,
        }
      : null,
    brain.discountFactor,
    0.025
  );

  // 3. Adaptive Indicator Weights
  const dir = side === 'LONG' ? 1 : -1;
  const newWeights = { ...brain.weights };
  const weightDeltas = {};

  if (entrySignals) {
    for (const key of Object.keys(DEFAULT_WEIGHTS)) {
      const sig = entrySignals[key] || 0;
      const aligned = sig * dir;
      if (aligned > 0.05) {
        const delta = (pnlPct >= 0 ? 1 : -1) * brain.learningRate * 0.07 * Math.min(1, aligned);
        newWeights[key] = (newWeights[key] ?? DEFAULT_WEIGHTS[key]) + delta;
        weightDeltas[key] = delta;
      }
    }
  }

  const normalizedWeights = normalizeWeights(newWeights);
  const isWin = pnlPct > 0;
  const totalTrades = brain.totalTrades + 1;
  const wins = brain.wins + (isWin ? 1 : 0);
  const losses = brain.losses + (isWin ? 0 : 1);
  const lossStreak = isWin ? 0 : (brain.lossStreak || 0) + 1;
  const currentWinStreak = isWin ? (brain.currentWinStreak || 0) + 1 : 0;
  const bestWinStreak = Math.max(brain.bestWinStreak || 0, currentWinStreak);
  const nextEpsilon = Math.max(0.04, Number((brain.epsilon * 0.985).toFixed(4)));

  let topIndicator = 'ema';
  let maxAbsDelta = -1;
  for (const [k, d] of Object.entries(weightDeltas)) {
    if (Math.abs(d) > maxAbsDelta) {
      maxAbsDelta = Math.abs(d);
      topIndicator = k;
    }
  }

  const outcomeLabel = isWin ? `GAIN +${(pnlPct * 100).toFixed(2)}%` : `LOSS ${(pnlPct * 100).toFixed(2)}%`;
  const lesson = `${side} (${exitReason}) → ${outcomeLabel} | MLP Loss=${updatedNet.lastLoss.toFixed(3)} (Replay=${updatedNet.replayBuffer.length}) | Peso ${topIndicator.toUpperCase()}→${(normalizedWeights[topIndicator] * 100).toFixed(1)}%`;

  const lessonsLearned = [
    {
      id: Date.now() + Math.random(),
      time: new Date().toLocaleTimeString('pt-BR'),
      stateKey: entryStateKey,
      outcome: isWin ? 'WIN' : 'LOSS',
      text: lesson,
    },
    ...(brain.lessonsLearned || []).slice(0, 39),
  ];

  const updatedBrain = {
    ...brain,
    qTable,
    weights: normalizedWeights,
    neuralNet: updatedNet,
    epsilon: nextEpsilon,
    totalTrades,
    wins,
    losses,
    lossStreak,
    currentWinStreak,
    bestWinStreak,
    totalNetPnlPct: brain.totalNetPnlPct + pnlPct,
    generation: brain.generation + 1,
    lessonsLearned,
  };

  saveBrain(updatedBrain);
  return updatedBrain;
}
