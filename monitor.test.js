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
