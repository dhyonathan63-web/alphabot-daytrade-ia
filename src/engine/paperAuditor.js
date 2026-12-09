// Independent, read-only audit of the paper-trading journal.
// Fit on the earlier block only; score the frozen model on later outcomes.
const MIN_TRAIN = 40;
const MIN_TEST = 30;
const STRESS = 0.0005; // Additional 5 bps per round trip.
const clamp = x => Math.max(-4, Math.min(4, x));
const sigmoid = x => 1/(1+Math.exp(-Math.max(-30,Math.min(30,x))));
const asFeatures = row => [1, row.side === 'LONG' ? 1 : -1, ...row.entryVector.map(clamp)];
const mean = arr => arr.reduce((sum,x)=>sum+x,0)/arr.length;
const target = t => Number(t.pnlUsd>0);
function fit(rows){
  const x=rows.map(asFeatures), y=rows.map(target), w=x[0].map(()=>0);
  for(let n=0;n<120;n++){
    const g=w.map(()=>0);
    for(let i=0;i<x.length;i++){
      const err=sigmoid(w.reduce((s,v,k)=>s+v*x[i][k],0))-y[i];
      for(let k=0;k<g.length;k++)g[k]+=err*x[i][k];
    }
    for(let k=0;k<w.length;k++)w[k]-=.12*(g[k]/x.length+(k?.08*w[k]:0));
  }
  return w;
}
function lower95(wins,n){
  const z=1.96,p=wins/n,z2=z*z,d=1+z2/n;
  return (p+z2/(2*n)-z*Math.sqrt((p*(1-p)+z2/(4*n))/n))/d;
}
export function reviewPaperTrades(journal=[],symbol,timeframe){
  const input=journal.filter(r=>r.symbol===symbol&&r.timeframe===timeframe).slice(-1000);
  const usable=input.filter(r=>Number.isFinite(r.pnlUsd)&&Number.isFinite(r.notional)&&r.notional>0&&
    ['LONG','SHORT'].includes(r.side)&&Number.isSafeInteger(r.closedAt)&&Array.isArray(r.entryVector)&&
    r.entryVector.length>0&&r.entryVector.length<=32&&r.entryVector.every(Number.isFinite));
  const base={count:usable.length,ignored:input.length-usable.length,min:MIN_TRAIN+MIN_TEST,
    status:'insufficient',trainCount:0,testCount:0};
  if(usable.length<base.min)return base;
  if(usable.some((r,i)=>r.entryVector.length!==usable[0].entryVector.length||
     (i>0&&r.closedAt<usable[i-1].closedAt))){
    return {...base,status:'invalid'};
  }
  let split=Math.min(usable.length-MIN_TEST,Math.max(MIN_TRAIN,Math.floor(usable.length*.60)));
  // Equal close times must stay on the same side of the boundary.
  while (split>MIN_TRAIN && usable[split-1].closedAt===usable[split].closedAt) split--;
  if(usable[split-1].closedAt>=usable[split].closedAt)return {...base,status:'invalid'};
  const tr=usable.slice(0,split), ts=usable.slice(split);
  const w=fit(tr), prior=mean(tr.map(target));
  const predictions=ts.map(t=>sigmoid(w.reduce((s,v,k)=>s+v*asFeatures(t)[k],0)));
  const score=fn=>mean(ts.map((t,i)=>(fn(i)-target(t))**2));
  let equity=0, peak=0, drawdown=0, stressed=0, grossGain=0, grossLoss=0;
  for(const t of ts){
    equity+=t.pnlUsd; peak=Math.max(peak,equity); drawdown=Math.max(drawdown,peak-equity);
    stressed+=t.pnlUsd-t.notional*STRESS;
    grossGain+=Math.max(t.pnlUsd,0); grossLoss+=Math.max(-t.pnlUsd,0);
  }
  const brier=score(i=>predictions[i]), baseline=score(()=>prior);
  // A good classification score alone does not imply profitable trading.
  const wins=ts.reduce((n,t)=>n+target(t),0), winRate=wins/ts.length;
  const lower=lower95(wins,ts.length);
  const status=equity<=0?'loss':stressed<=0?'cost-sensitive':winRate<.70?'below-target':
    lower<.70?'uncertain':brier>=baseline?'no-edge':'demo-only';
  return {...base,status,trainCount:tr.length,testCount:ts.length,net:equity,stressed,drawdown,
    winRate,lower,profitFactor:grossLoss>0?grossGain/grossLoss:null,
    brier,baseline,trainUntil:tr.at(-1).closedAt,testFrom:ts[0].closedAt,
    testUntil:ts.at(-1).closedAt};
}

const KEY='alphabot-paper-audit-v1';
export function loadAuditJournal(){
  try { const data=JSON.parse(globalThis.localStorage.getItem(KEY)||'[]');
    return Array.isArray(data)?data.filter(x=>x&&typeof x==='object').slice(-3000):[];
  } catch { return []; }
}
export function persistAuditJournal(data){
  try { globalThis.localStorage.setItem(KEY,JSON.stringify(data.slice(-3000))); }
  catch { /* audit remains available for the current session */ }
}
