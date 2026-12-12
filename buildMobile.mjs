import { simulateDemo } from './mobileSimulation.js';
import { rolldown } from 'rolldown';
import { readFile, writeFile } from 'node:fs/promises';
const bundle = await rolldown({input:'mobileLab.js'});
const {output} = await bundle.generate({format:'iife'});
await bundle.close();
const styles=(await readFile('monitor.html','utf8')).split('<style>')[1].split('</style>')[0];
const {prices, brain, metrics} = simulateDemo();
const low = Math.min(...prices);
const scale = Math.max(...prices) - low || 1;
const points = prices.map((price,index) =>
  [index*6, 150 - (price-low)*140/scale].join(',')).join(' ');
const html = `<!doctype html><html lang="pt-BR"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#091222">
<title>AlphaBot · Laboratório móvel</title><style>${styles}
button:disabled{opacity:.55}button{font-size:14px;font-weight:650}
#refresh{background:#55e4cb;color:#092135}canvas{height:auto}
</style><main>
<header><div>Alpha<span>Bot</span> · Mobile</div><small>SIMULAÇÃO</small></header>
<div id="preview">
<section class="hero"><small>PRÉVIA ESTÁTICA · DADOS ARTIFICIAIS</small>
<h1>BTC / USDT</h1>
<svg viewBox="0 0 570 160" width="100%" aria-label="Últimos 96 preços artificiais"><polyline points="${points}" fill="none" stroke="#57e4c6" stroke-width="4"/></svg>
<p>Simulação calculada com 500 velas artificiais. O treino está parado nesta prévia.</p></section>
<section><h2>Resultado da demonstração</h2>
<div class="grid"><div><small>Operações de treino</small><b>${brain.totalTrades}</b></div>
<div><small>Estados aprendidos</small><b>${Object.keys(brain.qTable).length}</b></div></div>
<p>Teste com 150 velas · ${metrics.tradesCount} operações encerradas</p></section>
<section><h2>Como ativar no Android</h2>
<p>Toque na seta de download no alto da tela. Em Meus Arquivos → Downloads, abra o HTML com o Chrome ou Samsung Internet.</p>
<p>Quando aparecerem os botões Atualizar e Demonstração, o aplicativo estará ativo.</p></section>
</div><div id="interactive" hidden>
<section class="hero"><small id="source">BTC/USDT · 15 minutos</small><h1 id="price">BTC / USDT</h1>
<canvas id="chart" width="640" height="200" aria-label="Últimas 96 velas"></canvas>
<small id="date">Aguardando histórico</small>
<p id="status" role="status">Abra o arquivo em um navegador com JavaScript.</p>
<div class="row"><button id="refresh">Atualizar</button><button id="demo">Demonstração</button></div></section>
<section><h2>Aprendizado local</h2><div class="grid"><div><small>Operações de treino</small><b id="examples">—</b></div><div><small>Estados aprendidos</small><b id="states">—</b></div></div><p id="storage"></p></section>
<section><h2>Teste histórico · 150 velas</h2><div class="grid"><div><small>Acerto</small><b id="rate">—</b></div><div><small>Retorno simulado</small><b id="result">—</b></div></div>
<p id="count"></p><p>Saldo inicial de 1.000 USDT fictícios. Este teste histórico não comprova desempenho futuro.</p></section>
<section><h2>Fechamentos simulados</h2><div id="trades">Aguardando simulação</div></section>
<footer><small>Treino no aparelho enquanto a página estiver ativa. Consulta a cada minuto e aprende com novas velas fechadas. Sem envio de ordens ou conexão à conta.</small></footer>
</div></main><script>${output[0].code.replaceAll('</script','<\\/script')}</script></html>`;
await writeFile(process.argv[2] || 'dist/AlphaBot-Mobile.html',html);
