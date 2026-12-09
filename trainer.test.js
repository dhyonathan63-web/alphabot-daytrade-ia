import test from 'node:test';
import assert from 'node:assert/strict';
import {createInitialBrain} from './src/engine/rlAgent.js';
import {simulateSlice,trainOnHistoricalCandles} from './src/engine/trainer.js';
function candles(seed,n=500){
  let price=50000;
  const u=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/2**32);
  return Array.from({length:n},(_,i)=>{
    const open=price;
    price*=1+0.00032*Math.sin(i/31)+(u()-.5)*.009;
    return {time:i*300000,timeLabel:String(i),open,close:price,
      high:Math.max(open,price)*(1+.002*u()),low:Math.min(open,price)*(1-.002*u()),volume:1+10*u()};
  });
}
function seeded(fn){
  const original=Math.random;let seed=735;
  Math.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/2**32);
  try{return fn();}finally{Math.random=original;}
}
test('o mesmo lote não aumenta aprendizado; cursor separado por par',()=>seeded(()=>{
  const config={historyKey:'BTCUSDT:5m'};
  const rows=candles(27,510);
  const first=trainOnHistoricalCandles(createInitialBrain(),rows.slice(0,500),config);
  assert(first.tradesCount>0);
  const repeat=trainOnHistoricalCandles(first.brain,rows.slice(0,500),config);
  assert.deepEqual([repeat.newBars,repeat.tradesCount],[0,0]);
  assert.equal(repeat.brain,first.brain);
  const next=trainOnHistoricalCandles(first.brain,rows.slice(10),config);
  assert.equal(next.newBars,10);
  const other=trainOnHistoricalCandles(next.brain,rows,{historyKey:'ETHUSDT:5m'});
  assert(other.newBars>10);
}));
test('posição aberta no fim entra no saldo e na queda, sem virar acerto confirmado',()=>seeded(()=>{
  const r=simulateSlice(createInitialBrain(),candles(111),{},false);
  const closedBalance=1000+r.trades.reduce((acc,t)=>acc+t.pnlUsd,0);
  assert.ok(closedBalance>1000,r.metrics);
  assert.ok(r.metrics.terminalMark.pnlUsd<0,r.metrics);
  assert.ok(r.metrics.finalBalance<1000,r.metrics);
  assert.ok(Math.abs(closedBalance+r.metrics.terminalMark.pnlUsd-r.metrics.finalBalance)<.03);
  assert.equal(r.metrics.tradesCount,r.trades.length);
  assert.ok(r.metrics.maxDrawdownPct>0);
}));
test('ignora vela não fechada e duplicação de timestamp',()=>seeded(()=>{
  const source=candles(27);
  const rows=[...source,source.at(-1),{...source.at(-1),time:source.at(-1).time+300000,isClosed:false}];
  const config={historyKey:'BTCUSDT:5m'};
  const clean=seeded(()=>trainOnHistoricalCandles(createInitialBrain(),source,config));
  const mixed=seeded(()=>trainOnHistoricalCandles(createInitialBrain(),rows,config));
  const compare = r => ({...r,brain:{...r.brain,lessonsLearned:r.brain.lessonsLearned.map(({id,time,...rest})=>rest)}});
  assert.deepEqual(compare(mixed),compare(clean));
}));
