import http from 'node:http';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

const BASE = 'https://testnet.binance.vision';
const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const PAIRS = new Set(['BTCUSDT','ETHUSDT','SOLUSDT','BNBUSDT','XRPUSDT']);
class ApiError extends Error {
  constructor(status,message){super(message);this.status=status;}
}

export function createBrokerServer({ upstream = fetch } = {}) {
  let session = null, connecting = false;
  async function signed(credentials, method, path, params = {}) {
    const url = new URL(path, BASE);
    const query = new URLSearchParams({...params, recvWindow:'5000', timestamp:String(Date.now())});
    query.set('signature', crypto.createHmac('sha256', credentials.secret).update(query.toString()).digest('hex'));
    url.search = query.toString();
    let response;
    try {
      response = await upstream(url, {method, headers:{'X-MBX-APIKEY':credentials.key}, signal:AbortSignal.timeout(8000), redirect:'error'});
    } catch {
      throw new ApiError(502,'Não foi possível alcançar a Binance Spot Testnet.');
    }
    if (!response.ok) {
      const data = await response.json().catch(()=>null);
      if (data?.code === -1021) throw new ApiError(502,'Sincronize o relógio do computador e tente de novo.');
      if (data?.code === -2015 || data?.code === -2014 || response.status === 401) {
        throw new ApiError(401,'A Testnet recusou a chave. Confira se ela foi gerada no ambiente de teste.');
      }
      throw new ApiError(502,'A Testnet recusou a solicitação ('+response.status+'). Confira as permissões e os limites do par.');
    }
    return response.json();
  }
  function send(res, status, data) {
    res.writeHead(status, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
    res.end(JSON.stringify(data));
  }
  async function body(req){
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||'')) throw new ApiError(415,'Envie JSON.');
    let raw='';
    for await(const chunk of req){
      raw+=chunk;
      if(raw.length>2048) throw new ApiError(413,'Solicitação muito grande.');
    }
    try {
      const value=JSON.parse(raw);
      if(!value || Array.isArray(value) || typeof value!=='object') throw new Error();
      return value;
    } catch { throw new ApiError(400,'Solicitação inválida.'); }
  }
  function accountSummary(data){
    if (!Array.isArray(data.balances)) throw new ApiError(502,'Resposta de saldo inválida da Testnet.');
    return {
      ok:true,environment:'TESTNET',canTrade:data.canTrade===true,
      balances:data.balances.map(({asset,free,locked})=>({asset,free:Number(free),locked:Number(locked)}))
        .filter(x=>Number.isFinite(x.free)&&Number.isFinite(x.locked)&&(x.free>0||x.locked>0)),
    };
  }
  return http.createServer(async(req,res)=>{
    try{
      if (!LOCAL.test('http://'+req.headers.host) ||
          (req.headers.origin && !LOCAL.test(req.headers.origin)) ||
          req.headers['sec-fetch-site']==='cross-site') {
        throw new ApiError(403,'Ponte exclusiva para uso local.');
      }
      const route=req.method+' '+req.url;
      if(route==='GET /api/broker/status')
        return send(res,200,{ok:true,environment:'TESTNET',connected:!!session});
      if(route==='POST /api/broker/connect') {
        const data=await body(req);
        if(data.environment!=='TESTNET') throw new ApiError(400,'Só a Binance Spot Testnet é permitida.');
        if(session||connecting) throw new ApiError(409,'Já existe uma sessão. Desconecte primeiro.');
        const candidate={key:String(data.apiKey||'').trim(),secret:String(data.apiSecret||'').trim()};
        if(!/^[A-Za-z0-9]{16,128}$/.test(candidate.key)||!/^[A-Za-z0-9]{16,128}$/.test(candidate.secret))
          throw new ApiError(400,'Informe as duas chaves HMAC da Testnet.');
        connecting=true;
        try {
          const result=accountSummary(await signed(candidate,'GET','/api/v3/account'));
          session=candidate;
          return send(res,200,result);
        } finally { connecting=false; }
      }
      if(route==='POST /api/broker/disconnect'){
        await body(req);
        if(connecting) throw new ApiError(409,'Uma conexão está em andamento.');
        session=null;
        return send(res,200,{ok:true,connected:false});
      }
      if(route==='GET /api/broker/account'){
        if(!session) throw new ApiError(409,'Conecte a conta de teste primeiro.');
        return send(res,200,accountSummary(await signed(session,'GET','/api/v3/account')));
      }
      if(route==='POST /api/broker/order-test'){
        const {symbol}=await body(req);
        if(!session) throw new ApiError(409,'Conecte a conta de teste primeiro.');
        if(!PAIRS.has(symbol)) throw new ApiError(400,'Par não disponível neste painel de testes.');
        await signed(session,'POST','/api/v3/order/test',{symbol,side:'BUY',type:'MARKET',quoteOrderQty:'20'});
        return send(res,200,{ok:true,environment:'TESTNET',symbol,executed:false});
      }
      return send(res,404,{ok:false,error:'Rota não encontrada.'});
    }catch(err){
      return send(res,err.status||502,{ok:false,error:err.status?err.message:'Falha ao consultar a Binance Spot Testnet.'});
    }
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  createBrokerServer().listen(3001,'127.0.0.1',()=>console.log('AlphaBot Spot Testnet em http://127.0.0.1:3001'));
}
