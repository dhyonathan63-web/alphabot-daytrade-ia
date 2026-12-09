import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createInitialBrain} from './src/engine/rlAgent.js';
import {simulateSlice} from './src/engine/trainer.js';
const input=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
const candles=input.filter(k=>k[6]<Date.now()).map(k=>({time:k[0],timeLabel:new Date(k[0]).toISOString(),open:+k[1],high:+k[2],low:+k[3],close:+k[4],volume:+k[5]}));
assert(candles.length>=975 && candles.every((c,i)=>!i||c.time-candles[i-1].time===300000));
const rows=[];
for(const cut of [340,545,750]){
  let state=735;
  Math.random=()=>((state=(Math.imul(1664525,state)+1013904223)>>>0)/2**32);
  const training=simulateSlice(createInitialBrain(),candles.slice(0,cut),{},true);
  const sample=candles.slice(cut-35,cut+200);
  const evaluate=(minBuyScore,extraRoundTrip)=>{
    const out=simulateSlice(training.brain,sample,{minBuyScore,extraRoundTrip},false);
    assert(out.trades.every(x=>x.side==='LONG'));
    return out.metrics;
  };
  rows.push({testFrom:candles[cut].timeLabel,testTo:sample.at(-1).timeLabel,
    baseline:evaluate(0,0),candidate:evaluate(.18,0),candidateStress:evaluate(.18,.0005)});
}
console.log(JSON.stringify({symbol:'BTCUSDT',interval:'5m',candles:candles.length,mode:'paper-only',rows},null,2));
