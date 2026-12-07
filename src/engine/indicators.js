/**
 * Technical indicators, Market Regime (ADX/ATR), and continuous feature vector for IA v2.0.
 */

export function calcEMASeries(values, period) {
  if (!values || values.length === 0) return [];
  const k = 2 / (period + 1);
  const ema = [values[0]];
  for (let i = 1; i < values.length; i++) {
    ema.push(values[i] * k + ema[i - 1] * (1 - k));
  }
  return ema;
}

export function calcRSI(closes, period = 14) {
  if (!closes || closes.length < period + 1) return 50;
  let gains = 0;
  let losses = 0;
  const start = closes.length - period;
  for (let i = start; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses += Math.abs(diff);
  }
  const avgGain = gains / period;
  const avgLoss = losses / period;
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

export function calcMACD(closes) {
  if (!closes || closes.length < 26) {
    return { macd: 0, signal: 0, histogram: 0 };
  }
  const ema12 = calcEMASeries(closes, 12);
  const ema26 = calcEMASeries(closes, 26);
  const macdLine = ema12.map((v, i) => v - ema26[i]);
  const signalLine = calcEMASeries(macdLine, 9);
  const lastIdx = macdLine.length - 1;
  const macd = macdLine[lastIdx];
  const signal = signalLine[lastIdx];
  return {
    macd,
    signal,
    histogram: macd - signal,
  };
}

export function calcBollinger(closes, period = 20, mult = 2) {
  if (!closes || closes.length < period) {
    const last = closes[closes.length - 1] || 0;
    return { upper: last, middle: last, lower: last, percentB: 0.5 };
  }
  const slice = closes.slice(-period);
  const mean = slice.reduce((a, b) => a + b, 0) / period;
  const variance = slice.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / period;
  const std = Math.sqrt(variance);
  const upper = mean + mult * std;
  const lower = mean - mult * std;
  const last = closes[closes.length - 1];
  const percentB = upper === lower ? 0.5 : (last - lower) / (upper - lower);
  return { upper, middle: mean, lower, percentB };
}

export function calcVolumeRatio(volumes, period = 20) {
  if (!volumes || volumes.length < 2) return 1;
  const slice = volumes.slice(-period - 1, -1);
  if (slice.length === 0) return 1;
  const avg = slice.reduce((a, b) => a + b, 0) / slice.length;
  const current = volumes[volumes.length - 1];
  return avg > 0 ? current / avg : 1;
}

/**
 * Average True Range (ATR) for volatility-aware dynamic Stop Loss & Take Profit.
 */
export function calcATR(candles, period = 14) {
  if (!candles || candles.length < period + 1) return 0;
  let sumTR = 0;
  const start = candles.length - period;
  for (let i = start; i < candles.length; i++) {
    const cur = candles[i];
    const prevClose = candles[i - 1].close;
    const tr = Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prevClose),
      Math.abs(cur.low - prevClose)
    );
    sumTR += tr;
  }
  return sumTR / period;
}

/**
 * Average Directional Index (ADX) to distinguish Trending vs Sideways/Choppy regimes.
 */
export function calcADX(candles, period = 14) {
  if (!candles || candles.length < period + 2) {
    return { adx: 20, plusDI: 20, minusDI: 20 };
  }
  let trSum = 0;
  let plusDM = 0;
  let minusDM = 0;
  const start = candles.length - period;

  for (let i = start; i < candles.length; i++) {
    const cur = candles[i];
    const prev = candles[i - 1];
    const upMove = cur.high - prev.high;
    const downMove = prev.low - cur.low;
    const tr = Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prev.close),
      Math.abs(cur.low - prev.close)
    );
    trSum += tr;
    if (upMove > downMove && upMove > 0) plusDM += upMove;
    if (downMove > upMove && downMove > 0) minusDM += downMove;
  }

  if (trSum === 0) return { adx: 15, plusDI: 0, minusDI: 0 };
  const plusDI = (plusDM / trSum) * 100;
  const minusDI = (minusDM / trSum) * 100;
  const diSum = plusDI + minusDI;
  const dx = diSum > 0 ? (Math.abs(plusDI - minusDI) / diSum) * 100 : 0;

  return { adx: dx, plusDI, minusDI };
}

/**
 * Volume Weighted Average Price (VWAP) over recent session candles.
 */
export function calcVWAP(candles, period = 60) {
  if (!candles || candles.length === 0) return 0;
  const slice = candles.slice(-period);
  let pvSum = 0;
  let volSum = 0;
  for (const c of slice) {
    const typical = (c.high + c.low + c.close) / 3;
    pvSum += typical * c.volume;
    volSum += c.volume;
  }
  return volSum > 0 ? pvSum / volSum : slice[slice.length - 1].close;
}

/**
 * Extracts normalized signals [-1, 1], regime (ADX/ATR), continuous 8-feature vector, and discrete stateKey.
 */
export function extractMarketFeatures(candles, extraContext = {}) {
  if (!candles || candles.length < 26) {
    return null;
  }

  const { macroTrend = 0, orderBookImbalance = 0 } = extraContext;

  const closes = candles.map((c) => c.close);
  const volumes = candles.map((c) => c.volume);
  const lastPrice = closes[closes.length - 1];

  const ema9Arr = calcEMASeries(closes, 9);
  const ema21Arr = calcEMASeries(closes, 21);
  const ema9 = ema9Arr[ema9Arr.length - 1];
  const ema21 = ema21Arr[ema21Arr.length - 1];

  const rsi = calcRSI(closes, 14);
  const macdObj = calcMACD(closes);
  const bb = calcBollinger(closes, 20, 2);
  const volRatio = calcVolumeRatio(volumes, 20);
  const atr = calcATR(candles, 14);
  const atrPct = lastPrice > 0 ? atr / lastPrice : 0;
  const adxObj = calcADX(candles, 14);
  const vwap = calcVWAP(candles, 60);
  const vwapDiffPct = vwap > 0 ? (lastPrice - vwap) / vwap : 0;
  const vwapSignal = Math.max(-1, Math.min(1, vwapDiffPct * 200));

  // Normalized signals in [-1, 1]
  const emaDiffPct = ema21 > 0 ? (ema9 - ema21) / ema21 : 0;
  const emaSignal = Math.max(-1, Math.min(1, emaDiffPct * 250));
  const rsiSignal = Math.max(-1, Math.min(1, (50 - rsi) / 25));
  const macdNorm = lastPrice > 0 ? (macdObj.histogram / lastPrice) * 1500 : 0;
  const macdSignal = Math.max(-1, Math.min(1, macdNorm));
  const bbSignal = Math.max(-1, Math.min(1, (0.5 - bb.percentB) * 2));

  const trendDir = emaSignal + macdSignal >= 0 ? 1 : -1;
  const volStrength = Math.max(0, Math.min(1, (volRatio - 0.8) / 1.5));
  const volSignal = volStrength * trendDir;

  // Regime classification
  const adxNorm = Math.max(-1, Math.min(1, (adxObj.adx - 20) / 30));
  const regime = adxObj.adx >= 22 ? 'TRENDING' : 'SIDEWAYS';

  // Continuous 8-dim feature vector for MLP Neural Network
  const featureVector = [
    Number(emaSignal.toFixed(4)),
    Number(rsiSignal.toFixed(4)),
    Number(macdSignal.toFixed(4)),
    Number(bbSignal.toFixed(4)),
    Number(volSignal.toFixed(4)),
    Number(adxNorm.toFixed(4)),
    Number(Math.max(-1, Math.min(1, macroTrend)).toFixed(4)),
    Number(Math.max(-1, Math.min(1, orderBookImbalance)).toFixed(4)),
  ];

  // Discretized state for Q-Learning
  const trendBucket = emaDiffPct > 0.0004 ? 'UP' : emaDiffPct < -0.0004 ? 'DOWN' : 'FLAT';
  const rsiBucket = rsi < 35 ? 'OVERSOLD' : rsi > 65 ? 'OVERBOUGHT' : 'NEUTRAL';
  const momBucket = macdObj.histogram > 0 ? 'POS' : 'NEG';
  const regimeBucket = regime === 'TRENDING' ? 'TREND' : 'CHOP';

  const stateKey = `${trendBucket}_${rsiBucket}_${momBucket}_${regimeBucket}`;

  return {
    price: lastPrice,
    ema9,
    ema21,
    rsi,
    macd: macdObj.macd,
    macdSignalLine: macdObj.signal,
    macdHistogram: macdObj.histogram,
    bbUpper: bb.upper,
    bbMiddle: bb.middle,
    bbLower: bb.lower,
    percentB: bb.percentB,
    volRatio,
    atr,
    atrPct,
    adx: adxObj.adx,
    vwap,
    vwapSignal,
    regime,
    macroTrend,
    orderBookImbalance,
    featureVector,
    stateKey,
    signals: {
      ema: emaSignal,
      rsi: rsiSignal,
      macd: macdSignal,
      bollinger: bbSignal,
      volume: volSignal,
      macro: Math.max(-1, Math.min(1, macroTrend)),
      orderbook: Math.max(-1, Math.min(1, orderBookImbalance)),
      vwap: vwapSignal,
    },
  };
}
