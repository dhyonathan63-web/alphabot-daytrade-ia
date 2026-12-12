const encoder = new TextEncoder();
const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,'0')).join('');

export async function openTestnet(apiKey, secret, disconnected) {
  const publicOnly = apiKey === null && secret === null;
  const key = publicOnly ? null : await crypto.subtle.importKey('raw', encoder.encode(secret),
    {name:'HMAC', hash:'SHA-256'}, false, ['sign']);
  secret = '';
  const socket = new WebSocket('wss://ws-api.testnet.binance.vision/ws-api/v3');
  const pending = new Map();
  let offset = 0;
  await new Promise((resolve,reject) => {
    const timer = setTimeout(() => { socket.close(); reject(Error('Tempo esgotado ao conectar à Testnet')); }, 12000);
    socket.onopen = () => { clearTimeout(timer); resolve(); };
    socket.onerror = () => { clearTimeout(timer); reject(Error('WebSocket da Testnet indisponível')); };
  });
  socket.onclose = () => {
    for (const item of pending.values()) item.reject(Error('Conexão interrompida'));
    pending.clear();
    disconnected();
  };
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    const item = pending.get(message.id);
    if (!item) return;
    if (message.status === 200) item.resolve(message.result);
    else {
      const code = message.error?.code;
      const error = Error('Binance Testnet · '+code+' · '+(message.error?.msg || 'Solicitação recusada'));
      error.rejected = [-2010,-1013,-1021,-1022,-2015,-1100,-1111,-1102].includes(code);
      item.reject(error);
    }
  };
  async function call(method, args = {}, signed = false, allowed = () => true) {
    const id = crypto.randomUUID();
    const params = {...args};
    if (signed) {
      Object.assign(params,{apiKey, timestamp:Date.now()+offset, recvWindow:10000});
      const payload = Object.keys(params).sort().map(name => name+'='+params[name]).join('&');
      params.signature = hex(await crypto.subtle.sign('HMAC', key, encoder.encode(payload)));
    }
    if (!allowed()) throw Object.assign(Error('Envio cancelado'),{rejected:true});
    if (socket.readyState !== 1) throw Error('Reconecte a Testnet');
    let timer;
    try {
      return await new Promise((resolve,reject) => {
        pending.set(id,{resolve,reject});
        timer = setTimeout(()=>reject(Error('Sem resposta da Testnet')),12000);
        socket.send(JSON.stringify({id,method,params}));
      });
    } finally {
      clearTimeout(timer);
      pending.delete(id);
    }
  }
  try {
    const before = Date.now();
    const {serverTime} = await call('time');
    offset = Math.round(serverTime - (before + Date.now())/2);
    if (publicOnly) return {call, close:()=>socket.close(), now:()=>Date.now()+offset};
    const account = await call('account.status',{},true);
    if (!account.canTrade || !account.uid) throw Error('Conta sem permissão de negociação Spot');
    const identity = hex(await crypto.subtle.digest('SHA-256', encoder.encode('testnet:'+account.uid)));
    return {call, identity, close:()=>socket.close(), now:()=>Date.now()+offset};
  } catch(error) {
    socket.close();
    throw error;
  }
}
