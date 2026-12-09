import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createInitialBrain} from './src/engine/rlAgent.js';
import {simulateSlice} from './src/engine/trainer.js';
const candles=fs.readFileSync(process.argv[2],'utf8').trim().split(/\r?\n/).map(line=>{
  const [time,open,high,low,close,volume]=line.split(',').map(Number);
  const ms=Math.trunc(time>1e14?time/1000:time);
  return {time:ms,timeLabel:new Date(ms).toISOString(),open,high,low,close,volume};
});
assert.equal(candles.length,30*288);
assert(candles.every((c,i)=>!i||c.time-candles[i-1].time===300000));
const report=[];
for(const cut of [2,9,16,23].map(n=>n*288)){
  let state=735;
  Math.random=()=>((state=(Math.imul(1664525,state)+1013904223)>>>0)/2**32);
  const training=simulateSlice(createInitialBrain(),candles.slice(cut-576,cut),{},true);
  const sample=candles.slice(cut-35,cut+2016);
  const evalWith=(minBuyScore,extraRoundTrip)=>simulateSlice(training.brain,sample,{minBuyScore,extraRoundTrip},false).metrics;
  report.push({from:candles[cut].timeLabel,to:sample.at(-1).timeLabel,
    baseline:evalWith(0,0),stressed:evalWith(0,.0005),
    selective:evalWith(.18,0),noTrade:{tradesCount:0,finalBalance:1000,maxDrawdownPct:0}});
}
console.log(JSON.stringify({set:'BTCUSDT 5m',data:'Binance Public Data',candles:candles.length,report},null,2));
