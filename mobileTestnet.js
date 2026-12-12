import { createSpotLedger } from './spotCore.js';
import { openTestnet } from './testnetSocket.js';
import { createInitialBrain, decideAction } from './src/engine/rlAgent.js';
import { extractMarketFeatures, calcEMASeries } from './src/engine/indicators.js';

const el = id => document.getElementById(id);
const fmt = value => Number(value).toLocaleString('pt-BR',{maximumFractionDigits:8});
const interval = 900000;
const brain = createInitialBrain();
let session;
let active = false;
let generation = 0;
let running = false;
let lastCandle = 0;

function pause() {
  active = false;
  generation++;
  el('auto').textContent = 'Ativar automático';
}

function disconnect() {
  pause();
  const previous = session;
  session = null;
  previous?.close();
  for (const id of ['balance','price','position','last','examples','states','net','wins','trades','signal']) {
    el(id).textContent = '';
  }
  el('connect').hidden = false;
  el('controls').hidden = true;
  el('status').textContent = 'Desconectado · reconecte para consultar ordens e saldos.';
}

function display(ledger) {
  const {closed, position, pending, candidate, journal} = ledger.snapshot();
  el('position').textContent = position ? position.symbol+' · '+fmt(position.brokerQty)+' a '+fmt(position.entryPrice)+' USDT' : 'Sem posição do app nesta conta';
  el('sell').disabled = !position || !!pending || running;
  el('symbol').disabled = !!position || !!pending || running || active;
  if (position || pending) el('symbol').value = position?.symbol ?? pending.params.symbol;
  el('last').textContent = pending ? 'Aguardando confirmação · '+pending.params.newClientOrderId :
    journal.length ? journal.at(-1).status+' · '+(journal.at(-1).orderId ?? 'Sem execução') : 'Nenhuma ordem enviada neste navegador';
  el('examples').textContent = closed.length;
  el('states').textContent = Object.keys(candidate).length;
  el('net').textContent = fmt(closed.reduce((sum,t)=>sum+t.pnlUsd,0))+' USDT';
  el('wins').textContent = closed.length ? fmt(closed.filter(t=>t.pnlUsd>0).length*100/closed.length)+'%' : '—';
  el('trades').replaceChildren();
  for(const trade of closed.slice(-10).reverse()){
    const line = document.createElement('p');
    line.textContent = new Date(trade.timeRaw).toLocaleString('pt-BR')+' · '+trade.symbol+' · '+fmt(trade.pnlUsd)+' USDT';
    el('trades').append(line);
  }
}

async function signal(call,symbol,now) {
  const endTime = Math.floor(now/interval)*interval-1;
  const rows = await call('klines',{symbol,interval:'15m',limit:180,endTime});
  if(rows.length!==180) throw Error('Histórico incompleto');
  const candles = rows.map(([time,o,h,l,c,v,closeTime],i)=>{
    if(closeTime!==endTime-(179-i)*interval || time!==closeTime-interval+1 ||
      ![o,h,l,c,v].every(n=>Number.isFinite(+n) && +n>=0) || +l<=0) throw Error('Histórico inconsistente');
    return {time,open:+o,high:+h,low:+l,close:+c,volume:+v};
  });
  const prices=candles.map(c=>c.close);
  const slow=calcEMASeries(prices,80).at(-1);
  const macroTrend=Math.max(-1,Math.min(1,(calcEMASeries(prices,35).at(-1)/slow-1)*200));
  const features=extractMarketFeatures(candles,{macroTrend});
  if(!features) throw Error('Indicadores indisponíveis');
  const decision=decideAction(brain,features,null,{allowExploration:false,regimeFilter:true});
  return {decision,features,endTime};
}

async function cycle(manual=false) {
  if(!session || running || document.hidden) return;
  running=true;
  const current=session;
  el('auto').disabled=!active;
  const epoch=generation;
  const valid=()=>session===current && generation===epoch;
  const {call,identity,now}=current;
  const storage='alphabot_spot_v1_'+identity;
  try {
    await navigator.locks.request(storage,{ifAvailable:true},async lock=>{
      if(!lock) throw Error('Outra aba está consultando a conta');
      const saved=JSON.parse(localStorage.getItem(storage));
      const ledger=createSpotLedger(saved, value=>localStorage.setItem(storage,JSON.stringify(value)),
        (method,path,params)=>{
          if(method==='POST') return call('order.place',{...params,newOrderRespType:'RESULT'},true,
            ()=>valid() && (manual || active) && !document.hidden);
          return call(path.endsWith('myTrades')?'myTrades':'order.status',params,true);
        });
      if(!valid()) return;
      current.ledger=ledger;
      display(ledger);
      const recovered=await ledger.run();
      if(!valid()) return;
      display(ledger);
      const {position,closed,journal}=ledger.snapshot();
      const symbol=position?.symbol ?? el('symbol').value;
      const [account,ticker]=await Promise.all([call('account.status',{},true),call('ticker.price',{symbol})]);
      if(!valid()) return;
      const free=asset=>Number(account.balances.find(b=>b.asset===asset)?.free ?? 0);
      const price=Number(ticker.price);
      if(!account.canTrade || ticker.symbol!==symbol || !(price>0 && Number.isFinite(price))) throw Error('Confira permissões e preços da Testnet');
      el('balance').textContent=fmt(free('USDT'))+' USDT';
      el('price').textContent=symbol+' · '+fmt(price)+' USDT';
      el('status').textContent='Conta verificada · '+new Date(now()).toLocaleTimeString('pt-BR');
      if(recovered || (!active && !manual)) return;
      let result;
      if(position){
        const change=price/position.entryPrice-1;
        if(!manual && change>-.009 && change<.0155) return;
        const info=await call('exchangeInfo',{symbol});
        const step=Number(info.symbols[0].filters.find(f=>f.filterType==='LOT_SIZE')?.stepSize);
        const qty=Math.floor(position.brokerQty/step+1e-9)*step;
        if(!(step>0 && qty>0 && qty<=free(symbol.slice(0,-4))+1e-10)) throw Error('Saldo ou lote incompatível com a posição');
        if(!valid()) return;
        result=await ledger.run({symbol,side:'SELL',type:'MARKET',quantity:qty.toFixed(8)},
          {decisionId:position.decisionId,stepSize:step},'Mobile');
      } else {
        if(manual) return;
        const day=new Date(now()).toISOString().slice(0,10);
        const pnl=closed.filter(t=>t.time.startsWith(day)).reduce((sum,t)=>sum+t.pnlUsd,0);
        if(pnl<=-2 || free('USDT')<20) throw Error('Limite diário ou saldo insuficiente');
        const candle=Math.floor(now()/interval)*interval-1;
        if(lastCandle===candle || journal.some(t=>t.context?.candle===candle)) return;
        const {decision,features,endTime}=await signal(call,symbol,now());
        if(!valid() || !active) return;
        lastCandle=endTime;
        el('signal').textContent=decision.action==='BUY'?'Sinal de compra':'Aguardando compra · '+decision.reason;
        if(decision.action!=='BUY') return;
        result=await ledger.run({symbol,side:'BUY',type:'MARKET',quoteOrderQty:'20.00'},
          {candle:endTime,entryStateKey:features.stateKey,entryVector:features.featureVector},'Mobile');
      }
      if(!result.ok) throw Error(result.error);
    });
  } catch(error) {
    if(valid()){
      pause();
      el('status').textContent='Automático pausado · '+error.message;
    }
  } finally {
    running=false;
    el('auto').disabled=false;
    if(session===current && current.ledger) display(current.ledger);
  }
}

el('connect').onsubmit=async event=>{
  event.preventDefault();
  if(!navigator.locks || !crypto.subtle) {
    el('status').textContent='Abra no Chrome atualizado via HTTPS.';
    return;
  }
  el('submit').disabled=true;
  el('status').textContent='Verificando a conta na Binance Spot Testnet…';
  try {
    let client;
    const connection=openTestnet(el('key').value.trim(),el('secret').value.trim(),()=>{
      if(client && session===client) disconnect();
    });
    event.target.reset();
    client=await connection;
    session=client;
    el('connect').hidden=true;
    el('controls').hidden=false;
    el('signal').textContent='Automático pausado';
    await cycle();
  } catch(error) {
    el('status').textContent=error.message;
  } finally {
    el('submit').disabled=false;
  }
};
el('disconnect').onclick=disconnect;
el('symbol').onchange=()=>{lastCandle=0;cycle();};
el('auto').onclick=()=>{
  if(active) {
    pause();
    el('signal').textContent='Automático pausado';
  } else if(!running && session){
    active=true;
    lastCandle=0;
    el('auto').textContent='Pausar automático';
    el('signal').textContent='Monitorando o mercado';
    cycle();
  }
};
el('sell').onclick=()=>{pause();cycle(true);};
document.addEventListener('visibilitychange',()=>{
  if(document.hidden) {
    pause();
    el('signal').textContent='Automático pausado ao sair da tela';
  } else cycle();
});
setInterval(()=>{if(!document.hidden) cycle();},10000);
