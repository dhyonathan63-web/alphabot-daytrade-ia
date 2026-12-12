import {rolldown} from 'rolldown';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
const bundle=await rolldown({input:'mobileTestnet.js'});
const {output}=await bundle.generate({format:'iife'});
await bundle.close();
const css=(await readFile('monitor.html','utf8')).split('<style>')[1].split('</style>')[0];
const html=`<!doctype html><html lang="pt-BR"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src wss://ws-api.testnet.binance.vision; form-action 'none'; base-uri 'none'">
<title>AlphaBot · Binance Spot Testnet</title>
<style>${css}
input,select,button{width:100%;font:inherit;padding:14px;border-radius:12px;margin:6px 0;background:#091222;border:1px solid #3e526c;color:white}
button{background:#284059;font-weight:650}button:disabled{opacity:.55}
#auto,#submit{background:#55e4cb;color:#092135}a{color:#66e7d6}label{display:block;margin-top:14px}
#status{color:#ffce85}h1{font-size:26px}h2{margin-top:12px}
</style>
<main><header><div>Alpha<span>Bot</span> · Spot</div><small>TESTNET</small></header>
<section class="hero"><h1>Binance Spot Testnet</h1>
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
