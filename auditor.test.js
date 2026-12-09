import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewPaperTrades } from './src/engine/paperAuditor.js';

const trade=(i,profit,vector=i%2?[1,0]:[-1,0])=>({symbol:'BTCUSDT',timeframe:'5m',closedAt:i*1000,side:'LONG',pnlUsd:profit,notional:100,entryVector:vector});
const review=rows=>reviewPaperTrades(rows,'BTCUSDT','5m');
test('treinos misturados, inválidos ou de outro par não atingem a amostra mínima',()=>{
  const foreign=Array.from({length:150},(_,i)=>({...trade(i,1),symbol:'ETHUSDT'}));
  const invalid=Array.from({length:150},(_,i)=>trade(i,1,[NaN]));
  assert.deepEqual([review([...foreign,...invalid]).status,review([...foreign,...invalid]).ignored],['insufficient',150]);
});
test('separa por tempo e não altera dados do robô',()=>{
  const rows=Array.from({length:100},(_,i)=>trade(i,i%2?1:-.2));
  const snapshot=JSON.stringify(rows), r=review(rows);
  assert.equal(JSON.stringify(rows),snapshot);
  assert.equal(r.trainCount,60);assert.equal(r.testCount,40);
  assert.ok(r.trainUntil<r.testFrom);
  assert.ok(r.brier<r.baseline);
  assert.equal(r.status,'below-target');
  assert.equal(review(rows.toReversed()).status,'invalid');
});
test('75% de acertos não mascara perda líquida',()=>{
  const r=review(Array.from({length:100},(_,i)=>trade(i,i%4===0?-20:1)));
  assert.equal(r.winRate,.75);
  assert.ok(r.net<0);
  assert.equal(r.status,'loss');
});
test('taxa alta com lucro pequeno pode desaparecer após custos',()=>{
  const r=review(Array.from({length:100},(_,i)=>trade(i,.01)));
  assert.ok(r.stressed<0);
  assert.equal(r.status,'cost-sensitive');
});
