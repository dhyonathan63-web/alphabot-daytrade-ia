"""Observe um candidato congelado do Drive privado. Sem credenciais ou ordens."""
import argparse
import datetime as dt
import hashlib
import json
import math
from pathlib import Path
import sqlite3
import statistics
import time
import urllib.request

STEP = 900_000
FEATURES = ['ret', 'body', 'range', 'vol_rel', 'trend', 'volatility', 'hour_sin', 'hour_cos']


def sequence(rows, protocol):
    if protocol['features'] != FEATURES or protocol['seq'] != 32:
        raise ValueError('Protocolo incompatível')
    rows = rows[-52:]
    if len(rows) != 52 or any(b[0] - a[0] != STEP for a, b in zip(rows, rows[1:])):
        raise ValueError('Janela incompleta')
    closes = [float(r[4]) for r in rows]
    returns = [b / a - 1 for a, b in zip(closes, closes[1:])]
    result = []
    for i in range(20, 52):
        ts, op, high, low, close, volume = map(float, rows[i][:6])
        angle = 2 * math.pi * (ts // 3600000 % 24) / 24
        avg = statistics.mean(float(r[5]) for r in rows[i-19:i+1])
        raw = [returns[i-1], close/op-1, (high-low)/close, volume/avg-1,
               close/closes[i-20]-1, statistics.stdev(returns[i-20:i]), math.sin(angle), math.cos(angle)]
        scaled = [(x-m)/s for x, m, s in zip(raw, protocol['scaler_mean'], protocol['scaler_std'], strict=True)]
        if not all(map(math.isfinite, scaled)):
            raise ValueError('Feature inválida')
        result.append([max(-12, min(12, x)) for x in scaled])
    return result


def load_candidate(folder, local):
    import torch
    manifest = json.loads((folder/'candidate.json').read_text(encoding='utf8'))
    name = manifest['artifact']
    if manifest['protocol'].get('entry_delay') != 2 or manifest['status'] != 'SHADOW_ONLY' or Path(name).name != name or not name.endswith('.pt'):
        raise ValueError('Manifesto incompatível')
    data = (folder/name).read_bytes()
    digest = hashlib.sha256(data).hexdigest()
    if digest != manifest['sha256']:
        raise ValueError('SHA256 incorreto')
    target = local/(digest+'.pt')
    if not target.exists():
        tmp = target.with_suffix('.tmp')
        tmp.write_bytes(data)
        tmp.replace(target)
    if hashlib.sha256(target.read_bytes()).hexdigest() != digest:
        raise ValueError('Cache corrompido')
    model = torch.jit.load(str(target), map_location='cpu').eval()
    with torch.inference_mode():
        probe = manifest['probe']
        actual = model(torch.tensor([probe['x']], dtype=torch.float32)).item()
        if not math.isclose(actual, probe['logit'], abs_tol=1e-5, rel_tol=1e-4):
            raise ValueError('Inferência local divergente')
    return manifest, model


def report(records, frozen):
    # Two fixed 30-day windows. One position at a time across all pairs.
    windows = []
    for index in range(2):
        start = frozen + index * 30 * 86400000
        end = start + 30 * 86400000
        equity = peak = 1.
        wins = trades = signals = 0
        gains = losses = dd = 0.
        available = start
        for entry, probability, net in records:
            if entry < start or entry + 4*STEP >= end or net is None:
                continue
            signals += 1
            if probability < 0 or entry < available:
                continue
            available = entry + 4*STEP
            trades += 1
            wins += int(net > 0)
            change = equity * .1 * net
            gains += max(0, change)
            losses += max(0, -change)
            equity += change
            peak = max(peak, equity)
            dd = max(dd, 1-equity/peak)
        windows.append(dict(trades=trades, signals=signals, wins=wins, coverage=trades/max(signals,1),
                            pf=gains/losses if losses else None, drawdown=dd, net=equity-1,
                            passed=trades >= 200 and wins > .70*trades and gains >= 1.5*losses
                            and equity > 1 and dd <= .1))
    return dict(windows=windows, passed=sum(w['trades'] for w in windows) >= 1000
                and all(w['passed'] for w in windows) and time.time()*1000 >= end)


def observe(db, manifest, model):
    import torch
    key = hashlib.sha256(json.dumps(manifest, sort_keys=True).encode()).hexdigest()
    frozen = int(dt.datetime.fromisoformat(manifest['frozen_at']).timestamp()*1000)
    protocol = manifest['protocol']
    for symbol in ('BTCUSDT','ETHUSDT','SOLUSDT','BNBUSDT','XRPUSDT'):
        url = f'https://api.binance.com/api/v3/klines?symbol={symbol}&interval=15m&limit=1000'
        with urllib.request.urlopen(url, timeout=10) as response:
            rows = json.load(response)
        now = int(time.time()*1000)
        closed = [row for row in rows if row[6] < now]
        opens = {r[0]:float(r[1]) for r in closed}
        # Entry at the next future open, never the open already observed.
        entry = closed[-1][0] + 2*STEP
        with db:
            pending = db.execute('SELECT entry FROM predictions WHERE model=? AND symbol=? AND net IS NULL',
                                 (key,symbol)).fetchall()
            for (ts,) in pending:
                if ts in opens and ts+4*STEP in opens:
                    fee, slip = protocol['fee'], protocol['slippage']
                    net = opens[ts+4*STEP]*(1-slip)*(1-fee)/(opens[ts]*(1+slip)*(1+fee))-1
                    db.execute('UPDATE predictions SET net=? WHERE model=? AND symbol=? AND entry=?',
                               (net,key,symbol,ts))
            if now >= frozen and now < entry and not db.execute(
                    'SELECT 1 FROM predictions WHERE model=? AND symbol=? AND entry=?',(key,symbol,entry)).fetchone():
                with torch.inference_mode():
                    score = torch.sigmoid(model(torch.tensor([sequence(closed, protocol)], dtype=torch.float32))).item()
                saved = int(time.time()*1000)
                if saved < entry and math.isfinite(score):
                    db.execute('INSERT INTO predictions VALUES(?,?,?,?,?,NULL)',(key,symbol,entry,saved,score))
    rows = db.execute('SELECT entry,score,net FROM predictions WHERE model=? ORDER BY entry,score DESC,symbol',
                      (key,)).fetchall()
    return report([(e,p-manifest['threshold'],n) for e,p,n in rows], frozen)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('folder', type=Path)
    parser.add_argument('--once', action='store_true')
    args = parser.parse_args()
    local = Path(__file__).resolve().parents[1]/'data'/'shadow_v6'
    local.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(local/'research.sqlite')
    db.execute('CREATE TABLE IF NOT EXISTS predictions(model TEXT,symbol TEXT,entry INTEGER,saved INTEGER,score REAL,net REAL,PRIMARY KEY(model,symbol,entry))')
    while True:
        try:
            manifest, model = load_candidate(args.folder, local)
            status = dict(model=manifest['model'], sha256=manifest['sha256'], **observe(db,manifest,model))
        except Exception as error:
            status = dict(error=str(error))
        status['heartbeat'] = dt.datetime.now(dt.timezone.utc).isoformat()
        tmp = local/'status.tmp'
        tmp.write_text(json.dumps(status, allow_nan=False), encoding='utf8')
        tmp.replace(local/'status.json')
        if args.once:
            if 'error' in status:
                raise SystemExit(status['error'])
            return
        time.sleep(120)


if __name__ == '__main__':
    main()
