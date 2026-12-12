import { createInitialBrain } from './src/engine/rlAgent.js';
import { trainOnHistoricalCandles } from './src/engine/trainer.js';

const step = 900000;
export function train(candles, end, previous, regimeFilter = true) {
  const result=trainOnHistoricalCandles(previous?.brain ?? createInitialBrain(),candles,{
    shadow:true,regimeFilter,learnAfter:previous?.trainedThrough,initialBalance:1000,
  });
  return {brain:result.brain,metrics:result.blindMetrics,prices:candles.slice(-96).map(c=>c.close),
    trades:result.trades.filter(t=>t.id.startsWith('blind-')).slice(0,6),
    end,trainedThrough:candles[349].time};
}

export function simulateDemo() {
  const candles=Array.from({length:500},(_,i)=>{
    const open=60000+1800*Math.sin(i/9)+720*Math.cos(i/4);
    const close=open+288*Math.cos(i/3);
    return {time:i*step,timeLabel:'Vela '+(i+1),open,close,high:Math.max(open,close)+210,
      low:Math.min(open,close)-210,volume:100+65*(1+Math.sin(i/8))};
  });
  return train(candles,500*step,null,false);
}
