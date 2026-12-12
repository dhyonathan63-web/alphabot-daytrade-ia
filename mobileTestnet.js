import {trainDirection,advanceMemory} from './direction.js';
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
          log(method==='POST'?'Solicitando ordem · '+params.side+' '+params.symbol:'Conferindo execução na Testnet');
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

function log(message){
  const line=document.createElement('p');
  line.textContent=new Date().toLocaleTimeString('pt-BR')+'  ·  '+message;
  const feed=el('feed');
  feed.prepend(line);
  if(feed.children.length>40) feed.lastChild.remove();
}
for(const id of ['signal','status','last']){
  let previous='';
  new MutationObserver(()=>{
    const value=el(id).textContent;
    if(value && value!==previous && !value.startsWith('Conta verificada ·') ) log(value);
    previous=value;
  }).observe(el(id),{childList:true});
}
let promptInstall;
if('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(()=>log('Instalação indisponível neste navegador'));
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();promptInstall=e;});
el('install').onclick=()=>{
  if(promptInstall){
    promptInstall.prompt();
    promptInstall=null;
  } else el('help').hidden=!el('help').hidden;
};
if(matchMedia('(display-mode: standalone)').matches) el('install').hidden=true;
window.addEventListener('appinstalled',()=>{el('install').hidden=true;});

function plot(prices){
  const data=prices.slice(-96);
  const min=Math.min(...data),max=Math.max(...data);
  const canvas=el('chart');
  canvas.hidden=false;
  const ctx=canvas.getContext('2d');
  ctx.clearRect(0,0,800,260);
  ctx.beginPath();
  data.forEach((price,i)=>ctx.lineTo(i*800/95,max===min?130:244-228*(price-min)/(max-min)));
  ctx.lineWidth=4;
  ctx.strokeStyle='#55e4cb';
  ctx.stroke();
  ctx.lineTo(800,260);
  ctx.lineTo(0,260);
  const fill=ctx.createLinearGradient(0,0,0,260);
  fill.addColorStop(0,'#55e4cb66');
  fill.addColorStop(1,'#55e4cb00');
  ctx.fillStyle=fill;
  ctx.fill();
  const delta=(prices.at(-1)/prices.at(-97)-1)*100;
  el('quote').textContent=fmt(prices.at(-1));
  el('change').textContent=delta.toFixed(2)+'% · 24h';
  el('change').className=delta<0?'loss':'good';
  el('range').textContent='Fechamentos 24h · '+fmt(min)+' a '+fmt(max)+' USDT';
}

let refreshTimer;
async function refresh(){
  if(el('retry').disabled || document.hidden) return;
  clearTimeout(refreshTimer);
  el('retry').disabled=true;
  let client,delay=60000;
  log('Consultando BTCUSDT · dados públicos da Testnet');
  try{
    client=await openTestnet(null,null,()=>{});
    const endTime=Math.floor(client.now()/interval)*interval-1;
    const rows=await client.call('klines',{symbol:'BTCUSDT',interval:'15m',limit:1000,endTime});
    const {prices,samples,hits,total}=trainDirection(rows,endTime);
    plot(prices);
    el('stamp').textContent='Último fechamento · '+new Date(endTime+1).toLocaleString('pt-BR');
    el('samples').textContent=samples;
    el('counts').textContent=hits+' / '+(total-hits);
    el('score').textContent=total?(100*hits/total).toFixed(1)+'%':'Sem previsões';
    await updateMemory(prices,endTime,client.now);
    el('training').textContent=prices.length+' velas · '+total+' previsões avaliadas · '+(prices.length-4-samples-total)+' abstenções';
    log('Treino concluído · '+samples+' exemplos · '+hits+' acertos em '+total+' previsões');
    delay=Math.max(5000,endTime+interval+3000-client.now());
  }catch{
    el('stamp').textContent='Sem atualização · dados indisponíveis ou desatualizados';
    el('training').textContent='Treino pausado · nova tentativa em 1 minuto';
    log('Sem série válida da Testnet · nenhuma atualização');
  }finally{
    client?.close();
    el('retry').disabled=false;
    refreshTimer=setTimeout(refresh,delay);
  }
}
el('retry').onclick=refresh;
document.addEventListener('visibilitychange',()=>{if(!document.hidden) refresh();});
refresh();

function showMemory(state){
  if(!state) return;
  const rate=list=>(100*list.reduce((a,b)=>a+b,0)/list.length).toFixed(1)+'%';
  const trend=state.recent.length===100 ?
    'Últimas 50 · '+rate(state.recent.slice(50))+' | 50 anteriores · '+rate(state.recent.slice(0,50)) :
    'Comparação em dois grupos de 50 · '+state.total+'/100';
  el('memory').textContent=state.samples+' exemplos acumulados · '+state.hits+' acertos · '+
    (state.total-state.hits)+' erros · '+state.missed+' sem confirmação';
  el('trend').textContent=trend;
  el('savedAt').textContent='Última vela salva · '+new Date(state.end+1).toLocaleString('pt-BR');
}
function readMemory(){
  return JSON.parse(localStorage.getItem('alphabot_direction_btc_15m_v1'));
}
async function updateMemory(prices,end,now){
  el('forecast').textContent='—';
  try{
    await navigator.locks.request('alphabot_direction_btc_15m_v1',()=>{
      if(now()>=end+interval) { log("Vela já fechada · aguardando atualização"); return; }
      const old=readMemory();
      const state=advanceMemory(old,prices,end);
      if(state!==old){
        localStorage.setItem('alphabot_direction_btc_15m_v1',JSON.stringify(state));
        if(old && state.total>old.total) log(state.hits>old.hits?'Previsão anterior correta':'Previsão anterior incorreta');
        log('Memória atualizada · '+(state.samples-(old?.samples??0))+' exemplos novos');
      }
      showMemory(state);
      if(state.end===end) el('forecast').textContent=state.next===null?'Indefinida':state.next?'Alta':'Sem alta';
    });
  }catch{
    log('Memória indisponível · confira o armazenamento do navegador');
  }
}
try{showMemory(readMemory());}catch{log('Memória local indisponível');}

async function cloudStatus(){
  if(document.hidden) return;
  try{
    const response=await fetch('https://raw.githubusercontent.com/dhyonathan63-web/alphabot-daytrade-ia/ab-learning/status.json',{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(12000)});
    if(!response.ok) throw Error();
    const {testnet,market}=await response.json();
    const state=testnet.updated?testnet:market;
    if(!state.updated) throw Error();
    const source=testnet.updated?'Testnet':'Mercado público Binance · Testnet indisponível';
    const stale=Date.now()-state.end>3600000;
    el('cloud').textContent=source+' · '+new Date(state.updated).toLocaleString('pt-BR')+
      ' · '+state.samples+' exemplos · '+state.hits+' acertos em '+state.total+' previsões'+(stale?' · Dados atrasados':'');
    const sum=a=>a.reduce((x,y)=>x+y,0);
    el('idea').textContent=stale?'Verificar atrasos na coleta antes de avaliar o modelo.':
      state.total<100?'Próximo passo • reunir 100 previsões confirmadas para comparar dois períodos de 50.':
      sum(state.recent.slice(50))<sum(state.recent.slice(0,50))?
      'O acerto caiu nas últimas 50 previsões. Vale investigar os erros em períodos de alta volatilidade.':
      'Próximo teste • comparar o modelo com a estratégia de repetir a direção da última vela.';
  }catch{
    el('cloud').textContent='Sem atualização confirmada na nuvem.';
    el('idea').textContent='Verificar a coleta antes de avaliar o desempenho.';
  }
}
cloudStatus();
setInterval(cloudStatus,300000);
document.addEventListener('visibilitychange',cloudStatus);
