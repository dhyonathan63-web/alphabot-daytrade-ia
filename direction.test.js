import test from 'node:test';
import assert from 'node:assert/strict';
import {trainDirection,advanceMemory} from './direction.js';

const rows=Array.from({length:1000},(_,i)=>[i*900000,0,0,0,i+1,0,(i+1)*900000-1]);
const end=rows.at(-1)[6];
test('separa as últimas 200 previsões do ajuste',()=>{
  const result=trainDirection(rows,end);
  assert.equal(result.samples,796);
  assert.equal(result.total,200);
  assert.equal(result.hits,200);
  const changed=structuredClone(rows);
  changed[800][4]=1;
  assert.equal(trainDirection(changed,end).hits,196);
});
test('recusa lacuna e preço inválido',()=>{
  assert.throws(()=>trainDirection(rows.slice(0,-1),end));
  const changed=structuredClone(rows);
  changed[50][4]=NaN;
  assert.throws(()=>trainDirection(changed,end));
});

test('memória acumula uma vez e registra erro antes de aprender',()=>{
  const prices=rows.map(row=>row[4]);
  const a=advanceMemory(null,prices,end);
  assert.equal(a.next,1);
  assert.equal(advanceMemory(a,prices,end),a);
  const b=advanceMemory(a,[...prices.slice(1),999],end+900000);
  assert.deepEqual([b.samples,b.total,b.hits],[997,1,0]);
  const c=advanceMemory(a,prices.map(p=>p+5),end+5*900000);
  assert.deepEqual([c.samples,c.total,c.hits],[1001,1,1]);
  assert.equal(advanceMemory(c,prices,end),c);
  const d=advanceMemory(a,prices,end+1100*900000);
  assert.deepEqual([d.missed,d.total],[1,0]);
});
