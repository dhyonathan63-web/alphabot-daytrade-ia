import { useMemo } from 'react';
import { reviewPaperTrades } from './engine/paperAuditor';
const STATUS = {
  insufficient:'Ainda não há dados suficientes.',
  invalid:'Histórico incompatível. Nenhum resultado foi validado.',
  loss:'Resultado líquido negativo na amostra de teste.',
  'cost-sensitive':'O ganho some quando os custos aumentam.',
  'below-target':'Não atingiu a meta de 70% de operações vencedoras.',
  uncertain:'Atingiu 70% nesta amostra, mas ainda não de forma conclusiva.',
  'no-edge':'O classificador não superou a referência simples.',
  'demo-only':'Passou pelos filtros desta simulação. Continue apenas em teste.',
};
const money=v=>v.toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})+' USDT';
const percent=v=>(v*100).toFixed(1).replace('.',',')+'%';
export function PaperAuditPanel({journal,symbol,timeframe}){
  const d=useMemo(()=>reviewPaperTrades(journal,symbol,timeframe),[journal,symbol,timeframe]);
  return <section aria-label="IA Auditora" className="bg-slate-950 border border-indigo-500/40 rounded-2xl p-4 space-y-2">
    <h4 className="text-base font-bold text-indigo-200">IA Auditora · Meta de 70%</h4>
    <p className="text-slate-300">{symbol} · {timeframe} · Somente operações fechadas no simulador</p>
    <p role="status" className="text-sm font-semibold text-white">{STATUS[d.status]}</p>
    {d.testCount===0 ? <p className="text-slate-300">{d.count} de {d.min} operações válidas para começar.</p> :
    <dl className="grid grid-cols-2 md:grid-cols-4 gap-3 text-slate-300">
      <div><dt>Treino / teste posterior</dt><dd className="font-bold">{d.trainCount} / {d.testCount}</dd></div>
      <div><dt>Operações vencedoras</dt><dd className="font-bold">{percent(d.winRate)}</dd></div>
      <div><dt>Limite inferior aproximado¹</dt><dd className="font-bold">{percent(d.lower)}</dd></div>
      <div><dt>Saldo líquido do teste</dt><dd className="font-bold">{money(d.net)}</dd></div>
      <div><dt>Com custo extra de 0,05%</dt><dd className="font-bold">{money(d.stressed)}</dd></div>
      <div><dt>Maior queda do saldo</dt><dd className="font-bold">{money(d.drawdown)}</dd></div>
      <div><dt>Erro da IA / referência (menor é melhor)</dt><dd className="font-bold">{d.brier.toFixed(3)} / {d.baseline.toFixed(3)}</dd></div>
      <div><dt>Referência: não operar</dt><dd className="font-bold">0,00 USDT</dd></div>
    </dl>}
    {!!d.ignored&&<p className="text-amber-300">{d.ignored} registros incompletos foram excluídos.</p>}
    <p className="text-slate-400">A análise fica neste navegador. A auditora não envia ordens, não altera a estratégia nem habilita dinheiro real.</p>
    {d.testCount>0&&<p className="text-slate-400">¹ Estimativa de 95%. Operações próximas podem ser correlacionadas; confirme com dados de dias e condições diferentes.</p>}
  </section>;
}
