import fs from 'node:fs';
import path from 'node:path';
import { createInitialBrain } from './src/engine/rlAgent.js';
import { trainOnHistoricalCandles } from './src/engine/trainer.js';

const interval = 15 * 60 * 1000;

export async function trainClosedWindow(directory, request = fetch, now = Date.now()) {
  const file = path.join(directory, 'btc-15m-shadow.json');
  const previous = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  const end = Math.floor(now / interval) * interval;
  if (previous && previous.end >= end) return previous.summary;

  const response = await request('https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=15m&limit=500&endTime=' + (end-1),
    {signal: AbortSignal.timeout(12000), redirect:'error'});
  if (!response.ok) throw Error('Binance HTTP ' + response.status);
  const rows = await response.json();
  if (!Array.isArray(rows) || rows.length !== 500) throw Error('Histórico incompleto');
  const candles = rows.map(([time, o, h, l, c, v, closeTime], i) => {
    const [open,high,low,close,volume] = [o,h,l,c,v].map(Number);
    if (time !== end - (500-i)*interval || closeTime !== time+interval-1 ||
        ![open,high,low,close,volume].every(Number.isFinite) || low <= 0 || volume < 0 ||
        low > Math.min(open,close) || high < Math.max(open,close)) throw Error('Velas inconsistentes');
    return {time, open, high, low, close, volume, timeLabel:new Date(time).toISOString()};
  });
  const result = trainOnHistoricalCandles(previous?.brain ?? createInitialBrain(), candles,
    {shadow:true, learnAfter:previous?.trainedThrough});
  const summary = {end, examples:result.brain.totalTrades, states:Object.keys(result.brain.qTable).length,
    cycles:(previous?.summary.cycles ?? 0)+1, validation:result.blindMetrics};
  const checkpoint = {end, summary, trainedThrough:candles[349].time, brain:result.brain};
  fs.mkdirSync(directory, {recursive:true});
  fs.writeFileSync(file+'.tmp', JSON.stringify(checkpoint), {flush:true, mode:0o600});
  fs.renameSync(file+'.tmp',file);
  return summary;
}

export function startTraining(directory) {
  let status = {message:'Consultando velas fechadas'};
  async function cycle() {
    try {
      const summary = await trainClosedWindow(directory);
      status = {summary, message:'Aguardando a próxima vela'};
    } catch (error) {
      status = {...status, message:error instanceof TypeError ? 'Sem acesso às cotações da Binance' :
        error.message.startsWith('Binance HTTP') ? error.message : 'Verifique o histórico e o arquivo de treino'};
    }
    status.checked = Date.now();
    setTimeout(cycle, 60000).unref();
  }
  cycle();
  return () => status;
}
