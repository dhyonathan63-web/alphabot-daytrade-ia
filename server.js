import http from 'node:http';
import crypto from 'node:crypto';

const PORT = 3001;

// In-memory broker session config (never written to disk)
let brokerConfig = {
  environment: 'TESTNET', // 'TESTNET' | 'LIVE'
  apiKey: '',
  apiSecret: '',
  connected: false,
};

function getBaseUrl(env) {
  return env === 'LIVE' ? 'https://api.binance.com' : 'https://testnet.binance.vision';
}

function signQuery(queryString, secret) {
  return crypto.createHmac('sha256', secret).update(queryString).digest('hex');
}

async function binanceSignedRequest(method, path, params = {}) {
  if (!brokerConfig.apiKey || !brokerConfig.apiSecret) {
    throw new Error('API Key e API Secret não configuradas.');
  }
  const baseUrl = getBaseUrl(brokerConfig.environment);
  const timestamp = Date.now();
  const query = new URLSearchParams({
    ...params,
    recvWindow: '10000',
    timestamp: String(timestamp),
  }).toString();

  const signature = signQuery(query, brokerConfig.apiSecret);
  const url = `${baseUrl}${path}?${query}&signature=${signature}`;

  const res = await fetch(url, {
    method,
    headers: {
      'X-MBX-APIKEY': brokerConfig.apiKey,
      'Content-Type': 'application/json',
    },
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.msg || `Erro Binance (${res.status})`);
  }
  return data;
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    return sendJson(res, 204, {});
  }

  try {
    // 1. Health & status
    if (req.method === 'GET' && req.url === '/api/broker/status') {
      return sendJson(res, 200, {
        ok: true,
        environment: brokerConfig.environment,
        connected: brokerConfig.connected,
        hasKeys: Boolean(brokerConfig.apiKey && brokerConfig.apiSecret),
      });
    }

    // 2. Connect & verify broker account
    if (req.method === 'POST' && req.url === '/api/broker/connect') {
      const body = await readBody(req);
      brokerConfig = {
        environment: body.environment === 'LIVE' ? 'LIVE' : 'TESTNET',
        apiKey: String(body.apiKey || '').trim(),
        apiSecret: String(body.apiSecret || '').trim(),
        connected: false,
      };

      const account = await binanceSignedRequest('GET', '/api/v3/account');
      brokerConfig.connected = true;

      const balances = (account.balances || [])
        .filter((b) => parseFloat(b.free) > 0 || parseFloat(b.locked) > 0)
        .map((b) => ({
          asset: b.asset,
          free: parseFloat(b.free),
          locked: parseFloat(b.locked),
        }));

      return sendJson(res, 200, {
        ok: true,
        environment: brokerConfig.environment,
        canTrade: account.canTrade,
        balances,
      });
    }

    // 3. Disconnect
    if (req.method === 'POST' && req.url === '/api/broker/disconnect') {
      brokerConfig = { environment: 'TESTNET', apiKey: '', apiSecret: '', connected: false };
      return sendJson(res, 200, { ok: true, connected: false });
    }

    // 4. Refresh account balances
    if (req.method === 'GET' && req.url === '/api/broker/account') {
      const account = await binanceSignedRequest('GET', '/api/v3/account');
      const balances = (account.balances || [])
        .filter((b) => parseFloat(b.free) > 0 || parseFloat(b.locked) > 0)
        .map((b) => ({
          asset: b.asset,
          free: parseFloat(b.free),
          locked: parseFloat(b.locked),
        }));
      return sendJson(res, 200, { ok: true, balances });
    }

    // 5. Place real MARKET order on Binance Testnet / Live
    if (req.method === 'POST' && req.url === '/api/broker/order') {
      const body = await readBody(req);
      const { symbol, side, quoteOrderQty, quantity } = body;
      if (!symbol || !side) {
        return sendJson(res, 400, { ok: false, error: 'symbol e side são obrigatórios.' });
      }

      const params = {
        symbol: String(symbol).toUpperCase(),
        side: String(side).toUpperCase(), // 'BUY' | 'SELL'
        type: 'MARKET',
      };

      if (quoteOrderQty) {
        params.quoteOrderQty = Number(quoteOrderQty).toFixed(2);
      } else if (quantity) {
        params.quantity = String(quantity);
      } else {
        return sendJson(res, 400, { ok: false, error: 'Informe quoteOrderQty ou quantity.' });
      }

      const order = await binanceSignedRequest('POST', '/api/v3/order', params);

      const executedQty = parseFloat(order.executedQty || '0');
      const cummulativeQuoteQty = parseFloat(order.cummulativeQuoteQty || '0');
      const avgPrice = executedQty > 0 ? cummulativeQuoteQty / executedQty : 0;

      return sendJson(res, 200, {
        ok: true,
        orderId: order.orderId,
        symbol: order.symbol,
        side: order.side,
        status: order.status,
        executedQty,
        cummulativeQuoteQty,
        avgPrice,
        transactTime: order.transactTime,
      });
    }

    return sendJson(res, 404, { ok: false, error: 'Rota não encontrada.' });
  } catch (err) {
    return sendJson(res, 500, { ok: false, error: err.message || 'Erro interno no servidor.' });
  }
});

server.listen(PORT, () => {
  console.log(`AlphaBot Broker Bridge rodando em http://localhost:${PORT}`);
});
