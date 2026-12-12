import {readFile,writeFile} from 'node:fs/promises';
import {trainDirection,advanceMemory} from './direction.js';

const path='memory/btc.json';
const previous=JSON.parse(await readFile(path,'utf8'));
const interval=900000;
const end=Math.floor(Date.now()/interval)*interval-1;
if(previous && previous.end>=end) process.exit(0);
const url='https://testnet.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=15m&limit=1000&endTime='+end;
const response=await fetch(url,{signal:AbortSignal.timeout(20000),redirect:'error'});
if(!response.ok) throw Error('Binance Testnet HTTP '+response.status);
const {prices}=trainDirection(await response.json(),end);
const state=advanceMemory(previous,prices,end);
state.updated=Date.now();
if(state.updated>=end+interval) throw Error('Vela expirada');
await writeFile(path,JSON.stringify(state)+'\n');
console.log('BTCUSDT',state.samples,state.total,state.hits);
