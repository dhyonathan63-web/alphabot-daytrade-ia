import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLedger, TESTNET } from './spotLedger.js';

const buy = {symbol:'BTCUSDT', type:'MARKET', side:'BUY', quoteOrderQty:'100'};
const sell = {symbol:'BTCUSDT', type:'MARKET', side:'SELL', quantity:'1'};
function fixture() {
  const file = join(mkdtempSync(join(tmpdir(), 'spot-')), 'ledger.json');
  const mock = { count:0, price:100, status:'FILLED', fee:'USDT' };
  async function request(method, url, params) {
    if (method === 'POST') {
      mock.count++;
      mock.order = {symbol:params.symbol, orderId:mock.count, clientOrderId:params.newClientOrderId,
        side:params.side, executedQty:params.quantity || '1', cummulativeQuoteQty:mock.price * +(params.quantity || 1)};
      if (mock.timeout) throw Error('timeout');
    }
    if (method === 'GET' && params.origClientOrderId && mock.entry) return mock.entry;
    if (method === 'POST' && params.side === 'BUY' && mock.status === 'FILLED') mock.entry = mock.order;
    if (url.endsWith('myTrades')) {
      const rows = [1,2].map(id => ({...mock.order, id, time:Date.now(), isBuyer:mock.order.side === 'BUY',
        qty:mock.order.executedQty/2, quoteQty:mock.order.cummulativeQuoteQty/2, price:mock.price,
        commission:'0.05', commissionAsset:mock.fee}));
      return [...rows, rows[0]];
    }
    if (mock.status === 'FILLED' && mock.order.side === 'BUY') mock.entry = mock.order;
    return {...mock.order,status:mock.status};
  }
  return { mock, restart: () => createLedger(file, request) };
}

test('Spot Testnet, sem venda a descoberto ou fechamento de outra decisão', async () => {
  assert.equal(TESTNET,'https://testnet.binance.vision');
  const {mock,restart} = fixture();
  const ledger = restart();
  await assert.rejects(ledger.run(sell));
  await ledger.run(buy);
  await assert.rejects(ledger.run(sell, {decisionId:'outro'}));
  assert.equal(mock.count,1);
});

for (const price of [90,110]) {
  test('aprende uma vez, com parciais e comissões, saída a ' + price, async () => {
    const {mock,restart} = fixture();
    const ledger = restart();
    mock.status = 'PARTIALLY_FILLED';
    await assert.rejects(ledger.run(buy), /fills/);
    assert.equal(ledger.snapshot().position,null);
    mock.status = 'FILLED';
    const {position} = await restart().run();
    mock.price = price;
    const partial = await restart().run({...sell,quantity:'.4'}, position);
    assert.equal(partial.trade,null);
    const result = await restart().run({...sell,quantity:'.6'}, position);
    assert.ok(Math.abs(result.trade.pnlUsd - (price - 100.3)) < 1e-8);
    await restart().run();
    const state = restart().snapshot();
    assert.equal(state.closed.length,1);
    assert.equal(state.journal[0].fills.length,2);
    assert.equal(Object.values(state.candidate)[0].wins,Number(price>100));
  });
}

test('timeout, reinício e possível reset bloqueiam reenvio', async () => {
  const {mock,restart} = fixture();
  mock.timeout = true;
  await assert.rejects(restart().run(buy));
  await assert.rejects(restart().run(buy));
  mock.order.clientOrderId = 'outra';
  await assert.rejects(restart().run(), /divergente/);
  assert.equal(mock.count,1);
});

test('taxa desconhecida não gera aprendizado', async () => {
  const {mock,restart} = fixture();
  mock.fee = 'BNB';
  await assert.rejects(restart().run(buy), /conversão/);
  assert.ok(restart().snapshot().pending);
});

test('rejeição definitiva libera a fila sem abrir posição', async () => {
  const ledger = createLedger(join(mkdtempSync(join(tmpdir(), 'reject-')), 'ledger.json'), async () => {
    throw Object.assign(Error('rejeitada'), {rejected:true});
  });
  await assert.rejects(ledger.run(buy));
  assert.equal(ledger.snapshot().pending,null);
  assert.equal(ledger.snapshot().position,null);
});

test('ponte HTTP recusa LIVE e confirma entrada e saída só na Testnet', async t => {
  const {spawn} = await import('node:child_process');
  const {once} = await import('node:events');
  const {writeFileSync} = await import('node:fs');
  const {pathToFileURL} = await import('node:url');
  const cwd = mkdtempSync(join(tmpdir(), 'bridge-'));
  const preload = join(cwd,'exchange.mjs');
  writeFileSync(preload, `
    const orders = new Map();
    globalThis.fetch = async (url, options) => {
      const {origin,pathname,searchParams:p} = new URL(url);
      if (origin !== 'https://testnet.binance.vision') throw Error('host proibido');
      if (pathname.endsWith('/account')) return Response.json({balances:[{asset:'BTC',free:'1',locked:'0'}]});
      if (pathname.endsWith('/exchangeInfo')) return Response.json({symbols:[{filters:[{filterType:'LOT_SIZE',stepSize:'0.00001'}]}]});
      if (pathname.endsWith('/order') && options.method === 'POST') {
        const orderId = orders.size+1;
        const side = p.get('side');
        const order = {orderId, side, symbol:p.get('symbol'), clientOrderId:p.get('newClientOrderId'),
          status:'FILLED', executedQty:1, cummulativeQuoteQty:side==='BUY'?100:110};
        orders.set(orderId,order);
        return Response.json(order);
      }
      if (pathname.endsWith('/order')) return Response.json(orders.get(1));
      if (pathname.endsWith('/myTrades')) {
        const o = orders.get(+p.get('orderId'));
        return Response.json([{...o,id:o.orderId,time:Date.now(),isBuyer:o.side==='BUY',qty:1,
          price:o.cummulativeQuoteQty,quoteQty:o.cummulativeQuoteQty,commission:0.1,commissionAsset:'USDT'}]);
      }
      throw Error('rota inesperada');
    };
  `);
  const child = spawn(process.execPath,['--import',pathToFileURL(preload).href,join(import.meta.dirname,'server.js')],
    {cwd,env:{ALPHABOT_PORT:'0'},stdio:['ignore','pipe','inherit']});
  t.after(() => child.kill());
  const [message] = await once(child.stdout,'data',{signal:AbortSignal.timeout(5000)});
  const port = message.toString().match(/localhost:(\d+)/)[1];
  async function call(route,body) {
    const res = await fetch('http://127.0.0.1:'+port+'/api/broker/'+route,body && {
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    return res.json();
  }
  assert.equal((await call('connect',{environment:'LIVE',confirmLivePhrase:'CONFIRMAR CONTA REAL'})).ok,false);
  assert.equal((await call('connect',{environment:'TESTNET',apiKey:'mock',apiSecret:'mock'})).ok,true);
  const opened = await call('order',buy);
  assert.ok(opened.ok,opened.error);
  const result = await call('order',{...sell,isClosing:true,price:110,context:{decisionId:opened.position.decisionId}});
  assert.ok(result.ok,result.error);
  assert.ok(Math.abs(result.trade.pnlUsd-9.8)<1e-8);
  assert.equal((await call('orders')).orders.length,1);
});

test('taxa em ativo base e saldo menor que o lote mantêm custo residual', async () => {
  const {mock,restart} = fixture();
  mock.fee = 'BTC';
  const {position} = await restart().run(buy);
  assert.equal(position.brokerQty,.9);
  mock.fee = 'USDT';
  const result = await restart().run({...sell,quantity:'.89'}, {...position,stepSize:.02});
  const residual = restart().snapshot().residuals[0];
  assert.ok(Math.abs(residual.qty - .01) < 1e-10);
  assert.ok(Math.abs(residual.cost + result.trade.notional - 100) < 1e-10);
});

test('histórico de treino fica isolado e o checkpoint impede aprendizado duplicado', async () => {
  const {trainOnHistoricalCandles} = await import('./src/engine/trainer.js');
  const {createInitialBrain} = await import('./src/engine/rlAgent.js');
  const brain = createInitialBrain();
  const before = structuredClone(brain);
  const rows = Array.from({length:500}, (_,time) => {
    const open = 100 + 3*Math.sin(time/9) + 1.2*Math.cos(time/4);
    return {time,open,high:open+1,low:open-1,close:open+.48*Math.cos(time/3),volume:100+time%15};
  });
  const config = {shadow:true,regimeFilter:false};
  const trained = trainOnHistoricalCandles(brain,rows,config);
  assert.deepEqual(brain,before);
  assert.ok(trained.trainMetrics.tradesCount > 0);
  const repeated = trainOnHistoricalCandles(trained.brain,rows,{...config,learnAfter:349});
  assert.equal(repeated.trainMetrics.tradesCount,0);
  assert.equal(repeated.brain.totalTrades,trained.brain.totalTrades);
});
