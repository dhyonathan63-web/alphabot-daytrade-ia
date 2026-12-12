import http from 'node:http';
import fs from 'node:fs';

export function mobileSnapshot({ connected, emergencyStopped, ledger, heartbeat, worker, training }) {
  const closed = ledger?.closed ?? [];
  const recent = closed.slice(-40);
  const wins = rows => rows.filter(row => row.pnlUsd > 0).length;
  const rate = rows => rows.length ? wins(rows) / rows.length : null;
  const current = recent.slice(-20);
  const previous = recent.slice(-40, -20);
  const position = ledger?.position;
  return {
    time: Date.now(), connected, emergencyStopped, training,
    robot: heartbeat && Date.now() - heartbeat.at < 30000 ? heartbeat : null,
    worker: worker && {
      heartbeat: worker.heartbeat, error: Boolean(worker.error),
      windows: worker.windows?.map(({trades, wins, net}) => ({trades, wins, net}))
    },
    position: position && { symbol: position.symbol, qty: position.brokerQty, price: position.entryPrice },
    pending: ledger?.pending ? ledger.pending.status || 'Em reconciliação' : null,
    learned: Object.values(ledger?.candidate ?? {}).reduce((sum, item) => sum + item.count, 0),
    states: Object.keys(ledger?.candidate ?? {}).length,
    total: closed.length, rate: rate(closed),
    net: closed.reduce((sum, item) => sum + item.pnlUsd, 0),
    change: previous.length === 20 ? rate(current) - rate(previous) : null,
    trades: recent.map(({symbol, timeRaw, pnlUsd}) => ({symbol, timeRaw, pnlUsd})),
  };
}

export function startMonitor(snapshot, port) {
  const html = fs.readFileSync(new URL('./monitor.html', import.meta.url));
  const server = http.createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'");
    if (req.method !== 'GET') return res.writeHead(405).end();
    if (req.url === '/') return res.writeHead(200, {'Content-Type':'text/html; charset=utf-8'}).end(html);
    if (req.url !== '/status') return res.writeHead(404).end();
    try {
      const data = JSON.stringify(snapshot());
      res.writeHead(200, {'Content-Type':'application/json'}).end(data);
    } catch {
      res.writeHead(503).end();
    }
  });
  server.on('error', err => console.error('Monitor indisponível', err.code));
  return server.listen(port, '0.0.0.0');
}
