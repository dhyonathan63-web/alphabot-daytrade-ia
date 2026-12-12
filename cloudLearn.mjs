import {readFile,writeFile} from 'node:fs/promises';
import {trainDirection,advanceMemory} from './direction.js';

async function learn(host,file){
const path='memory/'+file;
const previous=JSON.parse(await readFile(path,'utf8').catch(e=>{if(e.code==='ENOENT' && file==='public.json') return 'null'; throw e;}));
const interval=900000;
const end=Math.floor(Date.now()/interval)*interval-1;
if(previous && previous.end>=end) return previous;
const url='https://'+host+'/api/v3/klines?symbol=BTCUSDT&interval=15m&limit=1000&endTime='+end;
const response=await fetch(url,{signal:AbortSignal.timeout(20000),redirect:'error'});
if(!response.ok) throw Error('Binance Testnet HTTP '+response.status);
const {prices}=trainDirection(await response.json(),end);
const state=advanceMemory(previous,prices,end);
state.updated=Date.now();
if(state.updated>=end+interval) throw Error('Vela expirada');
await writeFile(path,JSON.stringify(state)+'\n');
console.log('BTCUSDT',state.samples,state.total,state.hits);
return state;
}
const status={};
for(const [name,host,file] of [
  ['testnet','testnet.binance.vision','btc.json'],
  ['market','data-api.binance.vision','public.json']
]){
  try{
    const {updated,samples,hits,total,recent,end,next}=await learn(host,file);
    status[name]={updated,samples,hits,total,recent,end,next};
  }catch(error){
    console.error('::warning::'+name+' '+error.message);
    status[name]={error:error.message.match(/HTTP [0-9]+/)?.[0] || 'Sem dados válidos'};
  }
}
await writeFile('memory/status.json',JSON.stringify(status)+'\n');
