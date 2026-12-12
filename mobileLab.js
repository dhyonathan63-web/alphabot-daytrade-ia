import { createInitialBrain } from './src/engine/rlAgent.js';
import { trainOnHistoricalCandles } from './src/engine/trainer.js';

const get = id => document.getElementById(id);
const format = value => value.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
const key = 'alphabot_mobile_btc_v1';
const step = 900000;
let checkpoint;
let busy = false;
try {
  checkpoint = JSON.parse(localStorage.getItem(key));
} catch {
  get('storage').textContent = 'Memória disponível apenas nesta sessão.';
}

function show(data, demo = false) {
  const {brain, metrics, prices, trades} = data;
  get('source').textContent = demo ? 'Demonstração · preços artificiais' : 'BTC/USDT · Binance · histórico público de 15 min';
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

function train(candles, end, previous, regimeFilter = true) {
  const result=trainOnHistoricalCandles(previous?.brain ?? createInitialBrain(),candles,{
    shadow:true,regimeFilter,learnAfter:previous?.trainedThrough,initialBalance:1000,
  });
  return {brain:result.brain,metrics:result.blindMetrics,prices:candles.slice(-96).map(c=>c.close),
    trades:result.trades.filter(t=>t.id.startsWith('blind-')).slice(0,6),
    end,trainedThrough:candles[349].time};
}

function demo() {
  const candles=Array.from({length:500},(_,i)=>{
    const open=60000+1800*Math.sin(i/9)+720*Math.cos(i/4);
    const close=open+288*Math.cos(i/3);
    return {time:i*step,timeLabel:'Vela '+(i+1),open,close,high:Math.max(open,close)+210,
      low:Math.min(open,close)-210,volume:100+65*(1+Math.sin(i/8))};
  });
  show(train(candles,500*step,null,false),true);
  get('status').textContent='Demonstração concluída com 500 velas artificiais.';
}

async function update(){
  if(busy) return;
  busy=true;
  get('refresh').disabled=get('demo').disabled=true;
  get('status').textContent='Consultando a Binance…';
  try{
    const end=Math.floor(Date.now()/step)*step;
    const response=await fetch('https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=15m&limit=500&endTime='+(end-1),
      {signal:AbortSignal.timeout(9000),credentials:'omit'});
    if(!response.ok) throw Error();
    const rows=await response.json();
    if(rows.length!==500) throw Error();
    const candles=rows.map(([time,o,h,l,c,v,closeTime],i)=>{
      const [open,high,low,close,volume]=[o,h,l,c,v].map(Number);
      if(time!==end-(500-i)*step || closeTime!==time+step-1 ||
        ![open,high,low,close,volume].every(Number.isFinite) || low<=0 || volume<0 ||
        low>Math.min(open,close) || high<Math.max(open,close)) throw Error();
      return {time,open,high,low,close,volume,timeLabel:new Date(time+step).toLocaleTimeString('pt-BR')};
    });
    if(!checkpoint || end>checkpoint.end){
      checkpoint=train(candles,end,checkpoint);
      try{
        localStorage.setItem(key,JSON.stringify(checkpoint));
        get('storage').textContent='Progresso salvo neste navegador.';
      }catch{
        get('storage').textContent='Progresso disponível apenas nesta sessão.';
      }
    }
    show(checkpoint);
    get('status').textContent='Histórico verificado · '+new Date().toLocaleTimeString('pt-BR');
  }catch{
    if(checkpoint) show(checkpoint);
    get('status').textContent='Sem atualização da Binance. '+(checkpoint?'Exibindo o último treino salvo.':'Toque em Demonstração para testar sem internet.');
  }finally{
    busy=false;
    get('refresh').disabled=get('demo').disabled=false;
  }
}
get('refresh').onclick=update;
get('demo').onclick=demo;
if(checkpoint) show(checkpoint);
update();
setInterval(()=>{if(!document.hidden) update()},60000);
