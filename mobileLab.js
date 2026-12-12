import {train, simulateDemo} from './mobileSimulation.js';
const get = id => document.getElementById(id);
const format = value => value.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
let asset = 'BTC';
const storageKey = () => 'alphabot_mobile_' + asset.toLowerCase() + '_v1';
const step = 900000;
let checkpoint;
let busy = false;
function restore() {
  checkpoint = null;
  get('storage').textContent = '';
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey()));
    if(saved?.brain?.qTable && saved.metrics && saved.prices?.length && Array.isArray(saved.trades)) checkpoint = saved;
  } catch {
    get('storage').textContent = 'Memória disponível apenas nesta sessão.';
  }
}

function show(data, demo = false) {
  const {brain, metrics, prices, trades} = data;
  get('source').textContent = demo ? 'Demonstração · preços artificiais' : asset + '/USDT · Binance · 15 min';
  get('price').textContent = format(prices.at(-1)) + ' USDT';
  get('date').textContent = demo ? 'Simulação sem filtro de regime · memória separada' :
    'Último fechamento · ' + new Date(data.end).toLocaleString('pt-BR');
  get('examples').textContent = brain.totalTrades;
  get('states').textContent = Object.keys(brain.qTable).length;
  get('rate').textContent = metrics.tradesCount ? format(metrics.winRate)+'%' : '—';
  get('result').textContent = format(metrics.netPnlPct)+'%';
  get('count').textContent = metrics.wins+' acertos em '+metrics.tradesCount+' operações simuladas';
  const canvas = get('chart');
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0,0,640,200);
  const min = Math.min(...prices);
  const range = Math.max(...prices)-min || 1;
  ctx.beginPath();
  prices.forEach((price,i)=>ctx.lineTo(i*640/(prices.length-1),185-(price-min)*170/range));
  ctx.lineWidth=4;
  ctx.strokeStyle='#57e4c6';
  ctx.stroke();
  ctx.lineTo(640,200);
  ctx.lineTo(0,200);
  const fill=ctx.createLinearGradient(0,0,0,200);
  fill.addColorStop(0,'#38dbc74d');
  fill.addColorStop(1,'#38dbc700');
  ctx.fillStyle=fill;
  ctx.fill();
  get('trades').replaceChildren();
  for(const trade of trades){
    const row=document.createElement('div');
    row.className='row';
    const label=document.createElement('span');
    label.textContent=trade.time+' · '+(trade.side==='LONG'?'Alta':'Baixa');
    const amount=document.createElement('b');
    amount.className=trade.pnlUsd<0?'loss':'good';
    amount.textContent=format(trade.pnlUsd)+' USDT';
    row.append(label,amount);
    get('trades').append(row);
  }
  if(!trades.length) get('trades').textContent='Sem fechamentos nesta janela.';
}

function demo() {
  show(simulateDemo(),true);
  get('status').textContent='Demonstração concluída com 500 velas artificiais.';
}

const endpoints = ['https://api.binance.com', 'https://data-api.binance.vision'];
async function marketData(path, parse) {
  for (const host of endpoints) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);
    try {
      const response = await fetch(host + '/api/v3/' + path, {
        signal:controller.signal, credentials:'omit', cache:'no-store'
      });
      if ([418, 429].includes(response.status)) break;
      if (response.ok) return parse(await response.json());
    } catch {
      // A resposta precisa passar pela validação antes de ser usada.
    } finally {
      clearTimeout(timeout);
    }
  }
  throw Error('Mercado indisponível');
}

let quoteRequest = 0;
let loadingQuote = false;
async function quote(force = false) {
  if (loadingQuote && !force) return;
  loadingQuote = true;
  const request = ++quoteRequest;
  const pair = asset + 'USDT';
  if (force) get('ticker').textContent = 'Consultando ' + asset + '/USDT…';
  try {
    const price = await marketData('ticker/price?symbol=' + pair, data => {
      const value = Number(data.price);
      if (data.symbol !== pair || !Number.isFinite(value) || value <= 0) throw Error();
      return value;
    });
    if (request === quoteRequest) {
      get('ticker').textContent = asset + '/USDT · ' + format(price) + ' USDT · ' + new Date().toLocaleTimeString('pt-BR');
    }
  } catch {
    if (request === quoteRequest) get('ticker').textContent = asset + '/USDT · Cotação indisponível';
  } finally {
    if (request === quoteRequest) loadingQuote = false;
  }
}

function closedCandles(rows, end) {
    if(rows.length!==500) throw Error();
    return rows.map(([time,o,h,l,c,v,closeTime],i)=>{
      const [open,high,low,close,volume]=[o,h,l,c,v].map(Number);
      if(time!==end-(500-i)*step || closeTime!==time+step-1 ||
        ![open,high,low,close,volume].every(Number.isFinite) || low<=0 || volume<0 ||
        low>Math.min(open,close) || high<Math.max(open,close)) throw Error();
      return {time,open,high,low,close,volume,timeLabel:new Date(time+step).toLocaleTimeString('pt-BR')};
    });
}

async function update(){
  if(busy) return;
  busy=true;
  for(const button of get('assets').children) button.disabled=true;
  get('refresh').disabled=get('demo').disabled=true;
  get('status').textContent='Consultando a Binance…';
  try{
    const end=Math.floor(Date.now()/step)*step;
    const path = 'klines?symbol=' + asset + 'USDT&interval=15m&limit=500&endTime=' + (end-1);
    const candles = await marketData(path, rows => closedCandles(rows, end));
    if(!checkpoint || end>checkpoint.end){
      checkpoint=train(candles,end,checkpoint);
      try{
        localStorage.setItem(storageKey(),JSON.stringify(checkpoint));
        get('storage').textContent='Progresso salvo neste navegador.';
      }catch{
        get('storage').textContent='Progresso disponível apenas nesta sessão.';
      }
    }
    show(checkpoint);
    get('status').textContent='Histórico verificado · '+new Date().toLocaleTimeString('pt-BR');
  }catch{
    if(checkpoint) show(checkpoint);
    get('status').textContent='Sem atualização da Binance. '+(checkpoint?'Exibindo o último treino salvo.':'Exibindo uma simulação com dados artificiais.');
  }finally{
    busy=false;
    for(const button of get('assets').children) button.disabled=false;
    get('refresh').disabled=get('demo').disabled=false;
  }
}
for(const button of get('assets').children){
  button.onclick=()=>{
    if(busy) return;
    asset=button.textContent;
    quote(true);
    for(const item of get('assets').children) item.setAttribute('aria-pressed',String(item===button));
    restore();
    if(checkpoint) show(checkpoint);
    else demo();
    update();
  };
}
if(document.querySelector('link[rel="manifest"]') && 'serviceWorker' in navigator){
  navigator.serviceWorker.register('./sw.js').catch(()=>{});
  window.addEventListener('beforeinstallprompt', event=>{
    event.preventDefault();
    get('install').hidden=false;
    get('install').onclick=async ()=>{
      await event.prompt();
      get('install').hidden=true;
    };
  });
}
restore();
get('refresh').onclick=()=>{ quote(true); update(); };
get('demo').onclick=demo;
if(checkpoint) show(checkpoint);
else demo();
get('preview').hidden=true;
get('interactive').hidden=false;
quote(true);
setInterval(()=>{if(!document.hidden) quote()},10000);
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden){ quote(true); update(); }
});
update();
setInterval(()=>{if(!document.hidden) update()},60000);
