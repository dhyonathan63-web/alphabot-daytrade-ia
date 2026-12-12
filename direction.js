export function trainDirection(rows,end) {
  const prices=rows.map((row,i)=>{
    const close=end-(rows.length-1-i)*900000;
    if(row[6]!==close || row[0]!==close-899999 || !Number.isFinite(+row[4]) || +row[4]<=0)
      throw Error('Série de preços inválida');
    return +row[4];
  });
  if(prices.length<100) throw Error('Histórico insuficiente');
  const up=i=>Number(prices[i]>prices[i-1]);
  const pattern=i=>4*up(i-3)+2*up(i-2)+up(i-1);
  const model=Array.from({length:8},()=>[0,0]);
  const split=4+Math.floor((prices.length-4)*.8);
  for(let i=4;i<split;i++) model[pattern(i)][up(i)]++;
  function predict(i){
    const [down,rise]=model[pattern(i)];
    return rise===down ? null : Number(rise>down);
  }
  let hits=0,total=0;
  for(let i=split;i<prices.length;i++){
    const guess=predict(i);
    if(guess===null) continue;
    total++;
    hits+=Number(guess===up(i));
  }
  return {prices,hits,total,samples:split-4,next:predict(prices.length)};
}
