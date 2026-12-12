import test from 'node:test';
import assert from 'node:assert/strict';
import { mobileSnapshot, startMonitor } from './monitor.js';
import { once } from 'node:events';

test('monitor limita o histórico, omite dados privados e descarta sinal antigo', () => {
  const closed = Array.from({length:41}, (_,i) => ({
    symbol:'BTCUSDT', pnlUsd:i>20 ? 1 : -1, entryVector:['privado'], timeRaw:i,
  }));
  const view = mobileSnapshot({connected:true, heartbeat:{at:Date.now()-31000},
    ledger:{closed, candidate:{privado:{count:41}}, journal:['privado']}});
  assert.equal(view.robot,null);
  assert.equal(view.change,1);
  assert.equal(view.net,-1);
  assert.equal(view.trades.length,40);
  assert.equal(view.learned,41);
  assert.ok(!JSON.stringify(view).includes('privado'));
});

test('monitor permite somente leitura das duas rotas', async t => {
  const server = startMonitor(() => ({connected:false}),0);
  t.after(() => server.close());
  await once(server,'listening');
  const url = 'http://127.0.0.1:' + server.address().port;
  assert.deepEqual(await (await fetch(url+'/status')).json(),{connected:false});
  assert.equal((await fetch(url+'/api/broker/account')).status,404);
  assert.equal((await fetch(url+'/api/broker/order',{method:'POST'})).status,405);
});

test('treino usa velas fechadas e retoma do disco sem reaprender a mesma janela', async () => {
  const {trainClosedWindow} = await import('./backgroundTraining.js');
  const {mkdtempSync, readFileSync} = await import('node:fs');
  const {tmpdir} = await import('node:os');
  const {join} = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(),'alphabot-'));
  const step = 900000;
  const rows = Array.from({length:500},(_,i) => {
    const open = 100+4*Math.sin(i/8);
    return [i*step,open,open+1,open-1,open+.4*Math.cos(i/5),100+i%8,(i+1)*step-1];
  });
  const request = async () => Response.json(rows);
  const first = await trainClosedWindow(dir,request,500*step);
  assert.equal(first.cycles,1);
  const same = await trainClosedWindow(dir,()=>assert.fail('janela repetida'),500*step+123);
  assert.deepEqual(same,first);
  const file = join(dir,'btc-15m-shadow.json');
  const saved = readFileSync(file,'utf8');
  await assert.rejects(trainClosedWindow(dir,request,501*step),/inconsistentes/);
  assert.equal(readFileSync(file,'utf8'),saved);
  rows.shift();
  rows.push([500*step,100,101,99,100,50,501*step-1]);
  const next = await trainClosedWindow(dir,request,501*step);
  assert.equal(next.cycles,2);
  assert.ok(next.examples-first.examples <= 1);
});
