import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { once } from 'node:events';
import { createBrokerServer } from './server.js';

test('isola Testnet, autentica, valida sem execução e descarta segredos', async t => {
  const good = {environment:'TESTNET',apiKey:'FixtureKeyNotARealKey',apiSecret:'FixtureSecretNotARealKey'};
  const calls=[];
  const server=createBrokerServer({upstream: async (url, init) => {
    calls.push([url,init]);
    assert.equal(url.origin,'https://testnet.binance.vision');
    assert.equal(init.redirect,'error');
    assert.ok(['/api/v3/account','/api/v3/order/test'].includes(url.pathname));
    const sig=url.searchParams.get('signature');
    const query=new URLSearchParams(url.searchParams); query.delete('signature');
    assert.equal(sig,crypto.createHmac('sha256',good.apiSecret).update(query.toString()).digest('hex'));
    if(init.headers['X-MBX-APIKEY']!==good.apiKey) return Response.json({code:-2015},{status:401});
    return Response.json(url.pathname.endsWith('/test')?{}:{
      canTrade:true,balances:[{asset:'USDT',free:'1000',locked:'0'}], private:'ignore'
    });
  }}).listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  const post=(path,value,headers={})=>fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(value)});
  assert.equal((await post('/api/broker/connect',{...good,environment:'LIVE'})).status,400);
  assert.equal((await post('/api/broker/connect',good,{Origin:'https://other.example'})).status,403);
  assert.equal((await post('/api/broker/order-test',{symbol:'BTCUSDT'})).status,409);
  assert.equal(calls.length,0);
  assert.equal((await post('/api/broker/connect',{...good,apiKey:'WrongFixtureAPIKey'})).status,401);
  assert.equal((await (await fetch(base+'/api/broker/status')).json()).connected,false);
  const account=await (await post('/api/broker/connect',good)).json();
  assert.deepEqual(account,{ok:true,environment:'TESTNET',canTrade:true,balances:[{asset:'USDT',free:1000,locked:0}]});
  assert.equal((await post('/api/broker/order',{symbol:'BTCUSDT'})).status,404);
  assert.equal((await post('/api/broker/order-test',{symbol:'INVALID'})).status,400);
  const order=await (await post('/api/broker/order-test',{symbol:'BTCUSDT'})).json();
  assert.deepEqual(order,{ok:true,environment:'TESTNET',symbol:'BTCUSDT',executed:false});
  assert.equal(calls.at(-1)[0].searchParams.get('quoteOrderQty'),'20');
  assert.equal(calls.at(-1)[1].method,'POST');
  assert.equal((await post('/api/broker/disconnect',{})).status,200);
  assert.equal((await fetch(base+'/api/broker/account')).status,409);
  assert.equal(calls.length,3);
});
