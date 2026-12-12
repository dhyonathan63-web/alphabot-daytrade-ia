import {rolldown} from 'rolldown';
import {copyFile,mkdir,readFile,writeFile} from 'node:fs/promises';
const bundle=await rolldown({input:'mobileTestnet.js'});
const {output}=await bundle.generate({format:'iife'});
await bundle.close();
const css=(await readFile('monitor.html','utf8')).split('<style>')[1].split('</style>')[0];
const html=`<!doctype html><html lang="pt-BR"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; manifest-src 'self'; worker-src 'self'; img-src 'self'; connect-src 'self' https://raw.githubusercontent.com/dhyonathan63-web/alphabot-daytrade-ia/ab-learning/status.json wss://ws-api.testnet.binance.vision; form-action 'none'; base-uri 'none'">
<meta name="theme-color" content="#091222">
<link rel="manifest" href="./manifest.webmanifest"><link rel="apple-touch-icon" href="./icon-192.png">
<title>AlphaBot · Binance Spot Testnet</title>
<style>${css}
input,select,button{width:100%;font:inherit;padding:14px;border-radius:12px;margin:6px 0;background:#091222;border:1px solid #3e526c;color:white}
button{background:#284059;font-weight:650}button:disabled{opacity:.55}
#auto,#submit{background:#55e4cb;color:#092135}a{color:#66e7d6}label{display:block;margin-top:14px}
#status{color:#ffce85}h1{font-size:26px}h2{margin-top:12px}
body{background:radial-gradient(ellipse at top left,#103349,transparent 540px),#080f1e}
section{box-shadow:0 12px 32px #03081040}b{overflow-wrap:anywhere}
#install,#retry{width:auto;font-size:14px;padding:9px 14px;border-radius:24px}
nav{display:flex;justify-content:space-between;margin:16px 0;font-size:14px}
nav a{text-decoration:none}header small,.tag{color:#63ebd3;letter-spacing:1px;font-size:11px}
.grid>div{background:#08152699;padding:10px;border-radius:13px;min-width:0}
.grid b{font-size:17px}#feed{max-height:235px;overflow:auto}
#feed p{padding:9px 0;border-top:1px solid #29405a;margin:0}
#quote{font-size:31px;letter-spacing:-1px}#chart{height:132px;margin:12px 0}
input,select{font-size:16px}section{scroll-margin-top:14px}
</style>
<main><header><div>Alpha<span>Bot</span></div><small>ARENA PRO V6</small><button id="install">↓ Instalar</button></header>
<p hidden id="help">No Chrome para Android, abra ⋮ e escolha “Adicionar à tela inicial” ou “Instalar aplicativo”. No Safari, toque em Compartilhar e depois em “Adicionar à Tela de Início”.</p>
<nav><a href="#market">Mercado</a><a href="#lab">Treino</a><a href="#account">Conta</a><a href="#events">Atividade</a></nav>
<section><h2>Treino na nuvem · BTC / USDT</h2><p id="cloud">Consultando última execução…</p><p id="idea"></p><p>Agendado a cada 15 minutos, sujeito a atrasos. Memória separada do celular. Apenas análise, sem ordens.</p></section>
<section class="hero" id="market">
<div class="row"><strong>BTC / USDT</strong><small class="tag">TESTNET · 15 MIN</small></div>
<div class="row"><b id="quote">—</b><b id="change"></b></div>
<canvas id="chart" width="800" height="260" hidden aria-label="Fechamentos das últimas 24 horas"></canvas>
<p id="stamp">Buscando velas fechadas…</p>
<div class="row"><small id="range"></small><button id="retry">Atualizar</button></div></section>
<section id="lab"><h2>Treino de direção · BTC</h2>
<p id="training" role="status">Aguardando dados da Testnet</p>
<div class="grid"><div><small>Exemplos</small><b id="samples">—</b></div><div><small>Acerto no teste</small><b id="score">—</b></div>
<div><small>Acertos / erros</small><b id="counts">—</b></div><div><small>Próxima vela</small><b id="forecast">—</b></div></div>
<p>O modelo aprende padrões de três variações e prevê alta ou ausência de alta. Os 20% finais ficam fora do treino de cada rodada. A previsão não envia ordens. A meta de 70% nas operações exige validação própria.</p></section>
<section><h2>Evolução contínua · BTC</h2><p class="good" id="memory">Aguardando primeira atualização</p><p id="trend"></p><p id="savedAt"></p><p>A próxima previsão usa a memória acumulada neste navegador. Só contamos previsões salvas antes do fechamento. O teste histórico acima é separado. Deixe o app visível para acompanhar cada vela de 15 minutos.</p></section>
<section id="events"><h2>Atividade da sessão</h2><div id="feed"></div></section>
<section class="hero"><h1 id="account">Binance Spot Testnet</h1>
<p id="status" role="status">Desconectado · somente saldo de teste</p>
<noscript>Abra esta página no Chrome com JavaScript ativado.</noscript>
<form id="connect" autocomplete="off">
<label>Chave de API da Testnet<input id="key" type="password" required autocomplete="off"></label>
<label>Segredo HMAC da Testnet<input id="secret" type="password" required autocomplete="off"></label>
<button id="submit">Conectar e verificar saldo</button>
<p>Use somente chaves HMAC da <a href="https://testnet.binance.vision/" target="_blank" rel="noopener noreferrer">Binance Spot Testnet</a>. As chaves ficam na memória da sessão. O histórico fica neste navegador.</p>
</form></section>
<div id="controls" hidden>
<section><small>Saldo disponível na Testnet</small><h1 id="balance">—</h1>
<select id="symbol" aria-label="Par"><option>BTCUSDT</option><option>ETHUSDT</option><option>SOLUSDT</option></select>
<p id="price"></p><p id="signal"></p>
<p>Uma posição por vez · 20 USDT fictícios por compra · saída a −0,9% ou +1,55% · bloqueio de novas entradas após perda líquida diária de 2 USDT neste app (UTC).</p>
<p>O robô verifica o preço a cada 10 segundos e analisa velas de 15 minutos. Sair da tela pausa o automático, inclusive as saídas. A posição pode permanecer aberta.</p>
<button id="auto">Ativar automático</button>
<button id="disconnect">Desconectar</button></section>
<section><h2>Posição e ordens</h2><p id="position"></p><p id="last"></p>
<button id="sell" disabled>Encerrar posição na Testnet</button></section>
<section><h2>Aprendizado confirmado</h2>
<div class="grid"><div><small>Fechamentos</small><b id="examples">—</b></div><div><small>Estados estudados</small><b id="states">—</b></div>
<div><small>Taxa de acerto</small><b id="wins">—</b></div><div><small>Resultado líquido</small><b id="net">—</b></div></div>
<p>Somente ciclos confirmados neste navegador. O candidato aprende em separado da estratégia ativa.</p><div id="trades"></div></section></div>
</main><script>${output[0].code.replaceAll('</script','<\\/script')}</script></html>`;
await mkdir('dist/testnet',{recursive:true});
await writeFile('dist/testnet/index.html',html);
await mkdir('dist/mobile',{recursive:true});
await writeFile('dist/mobile/index.html',`<!doctype html><html lang="pt-BR">
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="refresh" content="0;url=../testnet/">
<title>AlphaBot Testnet</title><a href="../testnet/">Abrir Binance Spot Testnet</a></html>`);

for(const file of ['icon-192.png','icon-512.png','sw.js']) await copyFile('mobile-web/'+file,'dist/testnet/'+file);
const manifest=JSON.parse(await readFile('mobile-web/manifest.webmanifest','utf8'));
manifest.name='AlphaBot · Arena Pro V6 Testnet';
await writeFile('dist/testnet/manifest.webmanifest',JSON.stringify(manifest));
