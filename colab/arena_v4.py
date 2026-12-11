"""AlphaBot V4 research supervisor. No broker, orders, keys or production brain writes."""
from pathlib import Path
import argparse, hashlib, json, zipfile, datetime as dt, time, os, traceback, uuid
import numpy as np
import pandas as pd
import requests, joblib
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.linear_model import LogisticRegression
from sklearn.ensemble import HistGradientBoostingClassifier, ExtraTreesClassifier
from sklearn.neural_network import MLPClassifier
from sklearn.metrics import log_loss
from threadpoolctl import threadpool_limits

SYMBOLS=['BTCUSDT','ETHUSDT','SOLUSDT','BNBUSDT','XRPUSDT']
FEE,SLIPPAGE=0.0005,0.0002
HORIZON=4
TARGET=.70
MIN_TOTAL=1000
MIN_WINDOW=200
MIN_PF=1.5
MAX_DD=.10
EXPOSURE=.10
SEED=42
CACHE=None
def sha(path):
    h=hashlib.sha256()
    with open(path,'rb') as f:
        for chunk in iter(lambda:f.read(1024*1024),b''): h.update(chunk)
    return h.hexdigest()
def write_json(path,obj):
    tmp=path.with_suffix('.tmp')
    tmp.write_text(json.dumps(obj,ensure_ascii=False,indent=2,allow_nan=False),encoding='utf8')
    os.replace(tmp,path)
def now(): return dt.datetime.now(dt.timezone.utc).isoformat()
# Fonte oficial: https://github.com/binance/binance-public-data
# Cache persistente e verificação do checksum oficial de cada arquivo.
session=requests.Session()
base='https://data.binance.vision/data/spot/monthly/klines'
def fetch_month(symbol, month):
    name=f'{symbol}-15m-{month}.zip'
    path=CACHE/name
    url=f'{base}/{symbol}/15m/{name}'
    checksum_path=CACHE/(name+'.CHECKSUM')
    if not checksum_path.exists():
        r=session.get(url+'.CHECKSUM',timeout=60); r.raise_for_status()
        tmp=checksum_path.with_name(checksum_path.name+'.'+uuid.uuid4().hex+'.tmp'); tmp.write_text(r.text); tmp.replace(checksum_path)
    expected=checksum_path.read_text().split()[0].lower()
    if not path.exists() or sha(path)!=expected:
        r=session.get(url,timeout=90); r.raise_for_status()
        assert hashlib.sha256(r.content).hexdigest()==expected, name
        tmp=path.with_name(path.name+'.'+uuid.uuid4().hex+'.tmp'); tmp.write_bytes(r.content); tmp.replace(path)
    assert sha(path)==expected, name
    with zipfile.ZipFile(path) as z:
        csvs=[n for n in z.namelist() if n.endswith('.csv')]
        assert len(csvs)==1
        with z.open(csvs[0]) as f:
            df=pd.read_csv(f,header=None,usecols=[0,1,2,3,4,5],
                           names=['ts','open','high','low','close','volume'])
    for col in df.columns: df[col]=pd.to_numeric(df[col],errors='raise')
    # Spot timestamps since 2025 are microseconds.
    ms=np.where(df.ts>=10**15,df.ts//1000,df.ts).astype('int64')
    df['time']=pd.to_datetime(ms,unit='ms',utc=True)
    df=df.drop(columns='ts').set_index('time').sort_index()
    assert not df.index.duplicated().any()
    assert (df[['open','high','low','close']]>0).all().all()
    assert (df.volume>=0).all()
    assert (df.high>=df[['open','close','low']].max(axis=1)).all()
    assert (df.low<=df[['open','close','high']].min(axis=1)).all()
    return df

# Features conhecidas após fechamento de t; execução apenas na abertura de t+1.
# Entrada t+1, saída t+5, mantendo 4 velas. Não usa livro de ofertas futuro.
BASE_FEATURES=['ret1','ret4','ret16','ema_gap','range','volatility','volume_rel','rsi']
def prepare(df,symbol):
    c=df.close
    delta=c.diff()
    gain=delta.clip(lower=0).rolling(14).mean()
    loss=(-delta.clip(upper=0)).rolling(14).mean()
    f=pd.DataFrame(index=df.index)
    f['ret1']=c.pct_change(fill_method=None)
    f['ret4']=c.pct_change(4,fill_method=None)
    f['ret16']=c.pct_change(16,fill_method=None)
    # Rolling finite window avoids gaps influencing EWM silently.
    f['ema_gap']=c.rolling(9).mean()/c.rolling(21).mean()-1
    f['range']=(df.high-df.low)/c
    f['volatility']=f.ret1.rolling(20).std()
    f['volume_rel']=df.volume/df.volume.rolling(20).mean()-1
    f['rsi']=(gain/(gain+loss)).where((gain+loss)>0,0.5)
    f['trend96']=c/c.shift(96)-1
    f['vol96']=f.ret1.rolling(96).std()
    f['vol_ratio']=f.volatility/f.vol96.replace(0,np.nan)
    f['distance_high']=c/df.high.rolling(96).max()-1
    f['distance_low']=c/df.low.rolling(96).min()-1
    f['volume96']=df.volume/df.volume.rolling(96).mean()-1
    f['hour_sin']=np.sin(2*np.pi*df.index.hour/24)
    f['hour_cos']=np.cos(2*np.pi*df.index.hour/24)
    f['entry']=df.open.shift(-1)
    f['exit']=df.open.shift(-(HORIZON+1))
    f['end']=df.index+pd.Timedelta(minutes=15*(HORIZON+1))
    f['net']=f.exit*(1-SLIPPAGE)*(1-FEE)/(f.entry*(1+SLIPPAGE)*(1+FEE))-1
    f['symbol']=symbol
    # Exclude gaps throughout the lookback and holding interval.
    valid=df.notna().all(axis=1)
    keep=valid.rolling(97).sum().eq(97)
    for j in range(1,HORIZON+2): keep &= valid.shift(-j,fill_value=False)
    f=f.loc[keep].replace([np.inf,-np.inf],np.nan).dropna()
    f['y']=(f.net>0).astype(int)
    return f

FEATURES=BASE_FEATURES+['trend96','vol96','vol_ratio','distance_high','distance_low','volume96','hour_sin','hour_cos']

def load_data(last_month,progress=None):
    months=pd.period_range('2024-01',last_month,freq='M')
    end=(pd.Period(last_month,freq='M')+1).start_time.tz_localize('UTC')
    idx=pd.date_range(pd.Timestamp('2024-01-01',tz='UTC'),end,freq='15min',inclusive='left')
    all_frames=[]
    done=0; total=len(SYMBOLS)*len(months)
    for sym in SYMBOLS:
        frames=[]
        for m in months:
            if progress: progress(f'{done}/{total} arquivos verificados | {sym} {m} | {100*done/total:.1f}%')
            frames.append(fetch_month(sym,str(m)))
            done+=1
            if progress: progress(f'{done}/{total} arquivos verificados | {sym} {m} | {100*done/total:.1f}%')
        frame=pd.concat(frames).sort_index()
        if frame.index.duplicated().any() or not frame.index.isin(idx).all():
            raise ValueError('Unexpected candle timestamps: '+sym)
        all_frames.append(prepare(frame.reindex(idx),sym))
        print(sym,len(frame),'candles',flush=True)
    if progress: progress(f'{done}/{total} arquivos verificados | preparando indicadores e janelas')
    dataset=pd.concat(all_frames).sort_index(kind='stable')
    # Last two completed six-ish month blocks are development, never independent test.
    split2=end-pd.DateOffset(months=5)
    split1=split2-pd.DateOffset(months=6)
    train=dataset[(dataset.index<split1)&(dataset.end<split1)]
    dev1=dataset[(dataset.index>=split1)&(dataset.index<split2)&(dataset.end<split2)]
    dev2=dataset[(dataset.index>=split2)&(dataset.end<end)]
    assert min(map(len,(train,dev1,dev2)))>1000
    assert train.end.max()<dev1.index.min() and dev1.end.max()<dev2.index.min()
    h=hashlib.sha256()
    for f in (train,dev1,dev2):
        h.update(pd.util.hash_pandas_object(f[FEATURES+['y','net','symbol','end']],index=True).values.tobytes())
    return train,[dev1,dev2],dict(train_end=str(split1),dev1_end=str(split2),dev2_end=str(end),dataset=h.hexdigest())

def simulate(ts,ends,r,p,threshold):
    chosen=[]; until=-2**63
    for i in np.flatnonzero(p>=threshold):
        if ts[i]<until: continue
        chosen.append(r[i]); until=ends[i]
    r=np.asarray(chosen,dtype=float)
    eq=np.r_[1.,np.cumprod(1+EXPOSURE*r)]
    return dict(trades=len(r),wins=int((r>0).sum()),gross_gain=float(r[r>0].sum()),
        gross_loss=float(-r[r<0].sum()),net=float(eq[-1]-1),drawdown=float(np.max(1-eq/np.maximum.accumulate(eq))))
def summarize(rows):
    n=sum(r['trades'] for r in rows); w=sum(r['wins'] for r in rows)
    gp=sum(r['gross_gain'] for r in rows); gl=sum(r['gross_loss'] for r in rows)
    return dict(trades=n,wins=w,losses=n-w,win_rate=w/n if n else 0.,pf=gp/gl if gl>0 else None,
        net=float(np.mean([r['net'] for r in rows])),drawdown=max(r['drawdown'] for r in rows))
def evaluate(dev,predictions):
    blocks=[]
    for df,p in zip(dev,predictions):
        z=df[['symbol','net','end']].copy(); z['p']=p
        blocks.append([(sym,g.index.as_unit('ns').asi8,pd.DatetimeIndex(g.end).as_unit('ns').asi8,g.net.to_numpy(),g.p.to_numpy())
                       for sym,g in z.groupby('symbol',sort=True)])
    results=[]
    for th in (.45,.50,.55,.60,.65,.70,.75,.80,.85):
        assets=[]; windows=[]
        for i,group in enumerate(blocks,1):
            rows=[dict(symbol=sym,**simulate(ts,e,r,p,th)) for sym,ts,e,r,p in group]
            assets.extend(dict(window=i,**r) for r in rows)
            windows.append(dict(window=i,**summarize(rows)))
        n=sum(w['trades'] for w in windows); wins=sum(w['wins'] for w in windows)
        wr=min(w['win_rate'] for w in windows)
        pf=min(w['pf'] if w['pf'] is not None else 0. for w in windows)
        dd=max(w['drawdown'] for w in windows); ret=min(w['net'] for w in windows)
        coverage=min(n/MIN_TOTAL,1)*min(min(w['trades'] for w in windows)/MIN_WINDOW,1)
        gate=n>=MIN_TOTAL and all(w['trades']>=MIN_WINDOW and w['win_rate']>=TARGET and
            w['pf'] is not None and w['pf']>=MIN_PF and w['net']>0 and w['drawdown']<=MAX_DD for w in windows)
        score=coverage*(wr+.1*min(pf,3)+min(max(ret,-.25),.25)-dd)-.5*(1-coverage)
        results.append(dict(threshold=th,trades=n,wins=wins,losses=n-wins,win_rate=wins/n if n else 0.,
            worst_win_rate=wr,pf=pf,drawdown=dd,net=float(np.mean([w['net'] for w in windows])),
            score=float(score),gate=bool(gate),windows=windows,assets=assets))
    return max(results,key=lambda x:(x['gate'],x['score']))

# Predeclared finite search, no randomized indefinite retries on unchanged data.
QUEUE=[
 ('logistic',{'C':.1}),('hist',{'max_leaf_nodes':15,'max_iter':120}),
 ('mlp',{'hidden_layer_sizes':(32,16),'alpha':.001}),
 ('xgboost',{'max_depth':3,'n_estimators':200}),
 ('lightgbm',{'num_leaves':15,'n_estimators':200}),
 ('extra_trees',{'max_depth':10,'min_samples_leaf':100}),
 ('logistic',{'C':1.}),('hist',{'max_leaf_nodes':31,'max_iter':180}),
 ('mlp',{'hidden_layer_sizes':(64,32),'alpha':.01}),
 ('xgboost',{'max_depth':5,'n_estimators':250}),
 ('lightgbm',{'num_leaves':31,'n_estimators':250}),
 ('extra_trees',{'max_depth':16,'min_samples_leaf':200}),
 ('hist',{'max_leaf_nodes':7,'max_iter':200}),
 ('mlp',{'hidden_layer_sizes':(32,32,16),'alpha':.005}),
 ('xgboost',{'max_depth':2,'n_estimators':300}),
 ('lightgbm',{'num_leaves':7,'n_estimators':300}),
]
LOCAL_QUEUE=[
 ('logistic',{'C':.03}),('hist',{'max_leaf_nodes':11,'max_iter':150}),
 ('mlp',{'hidden_layer_sizes':(48,16),'alpha':.003}),
 ('xgboost',{'max_depth':4,'n_estimators':180}),
 ('lightgbm',{'num_leaves':21,'n_estimators':180}),
 ('extra_trees',{'max_depth':12,'min_samples_leaf':150}),
 ('logistic',{'C':3.}),('hist',{'max_leaf_nodes':23,'max_iter':220}),
 ('mlp',{'hidden_layer_sizes':(24,12),'alpha':.02}),
 ('extra_trees',{'max_depth':8,'min_samples_leaf':80}),
]
def make_model(family,p,gpu):
    if family=='logistic': return make_pipeline(StandardScaler(),LogisticRegression(max_iter=300,**p))
    if family=='hist': return HistGradientBoostingClassifier(random_state=SEED,**p)
    if family=='mlp': return make_pipeline(StandardScaler(),MLPClassifier(max_iter=35,early_stopping=False,random_state=SEED,**p))
    if family=='extra_trees': return ExtraTreesClassifier(n_estimators=120,n_jobs=2,random_state=SEED,**p)
    if family=='xgboost':
        from xgboost import XGBClassifier
        return XGBClassifier(tree_method='hist',device='cuda' if gpu else 'cpu',learning_rate=.04,n_jobs=2,random_state=SEED,**p)
    if family=='lightgbm':
        from lightgbm import LGBMClassifier
        return LGBMClassifier(learning_rate=.04,n_jobs=2,verbosity=-1,random_state=SEED,**p)
    raise ValueError(family)

def run(root,worker='local',last_month='2026-11',gpu=False,callback=None):
    global CACHE
    queue=LOCAL_QUEUE if worker=='local' else QUEUE
    root=Path(root); CACHE=root/'public_klines'; CACHE.mkdir(parents=True,exist_ok=True)
    out=root/'arena_v4'/worker/last_month; out.mkdir(parents=True,exist_ok=True)
    latest=root/'arena_v4'/worker/'latest.json'
    def publish(s,status,detail=''):
        s['status']=status; s['detail']=detail; s['updated_at']=now()
        write_json(out/'status.json',s); write_json(latest,s)
        if callback: callback(s)
        else: print(status,detail,flush=True)
    state=dict(version=4,worker=worker,month=last_month,generation=0,total=len(queue),
        history=[],best=None,mode='RESEARCH_ONLY',target=TARGET)
    if (out/'status.json').exists():
        state=json.loads((out/'status.json').read_text(encoding='utf8'))
        if state['status'] in ('META_DESENVOLVIMENTO','FILA_CONCLUIDA','FILA_SEM_MODELOS'):
            publish(state,state['status'],'Resultado preservado; aguarda novos dados ou validação independente.')
            return state
    publish(state,'CARREGANDO_DADOS')
    try:
        train,dev,split=load_data(last_month,lambda detail:publish(state,'CARREGANDO_DADOS',detail))
    except Exception as e:
        publish(state,'ERRO_DADOS',type(e).__name__+': '+str(e)[:500])
        raise
    protocol=dict(**split,features=FEATURES,queue=json.loads(json.dumps(queue)),fee=FEE,slippage=SLIPPAGE,
        exposure=EXPOSURE,target=TARGET,min_total=MIN_TOTAL,min_window=MIN_WINDOW,min_pf=MIN_PF,max_dd=MAX_DD,
        seed=SEED,script_sha=sha(Path(__file__)))
    if 'protocol' in state and state['protocol']!=protocol: raise RuntimeError('Protocolo alterado; use nova pasta de pesquisa.')
    state['protocol']=protocol
    state['samples']=[len(train),*[len(d) for d in dev]]
    # Existing V3 champion is preserved and compared only with its original 8 features.
    if not state.get('baseline_attempted'):
        state['baseline_attempted']=True
        try:
            import torch
            source=root/'arena_continua_v3'/'champion_research.pt'
            scaler=joblib.load(root/'runs'/'20261211T210115_206424Z'/'scaler.joblib')
            ck=torch.load(source,map_location='cpu',weights_only=True)
            net=torch.nn.Sequential(torch.nn.Linear(8,32),torch.nn.ReLU(),torch.nn.Linear(32,16),torch.nn.ReLU(),torch.nn.Linear(16,1))
            net.load_state_dict(ck['model']); net.eval()
            with torch.no_grad():
                probs=[torch.sigmoid(net(torch.tensor(scaler.transform(d[BASE_FEATURES]).astype(np.float32))).squeeze(-1)).numpy() for d in dev]
            b=evaluate(dev,probs)
            state['baseline_v3']=dict(**b,source_generation=ck.get('generation'))
        except Exception as e:
            state['baseline_note']=type(e).__name__+': '+str(e)[:300]
        publish(state,'BASELINE_CONFERIDA')
    for i,(family,p) in enumerate(queue,1):
        if i<=state['generation']: continue
        if (root/'arena_v4'/worker/'STOP').exists():
            publish(state,'PAUSADO_MANUALMENTE','Remova o arquivo STOP para retomar.')
            return state
        publish(state,'TREINANDO',f'{i}/{len(queue)} — {family}')
        try:
            with threadpool_limits(limits=2):
                model=make_model(family,p,gpu)
                model.fit(train[FEATURES],train.y)
                predictions=[model.predict_proba(d[FEATURES])[:,1] for d in dev]
            a=evaluate(dev,predictions)
            candidate=dict(generation=i,model=family,params=p,**a)
            best=state.get('best')
            improved=best is None or (a['gate'],a['score'])>(best['gate'],best['score'])
            if improved:
                name=f'candidate_{i:03d}.joblib'; tmp=out/(name+'.tmp')
                joblib.dump(model,tmp); os.replace(tmp,out/name)
                state['best']=dict(**candidate,artifact=name)
            state['history'].append(dict(**candidate,improved=improved))
        except Exception as e:
            state['history'].append(dict(generation=i,model=family,error=type(e).__name__+': '+str(e)[:300]))
        state['generation']=i
        publish(state,'CHECKPOINT_SALVO',family)
        if state.get('best') and state['best']['gate']:
            publish(state,'META_DESENVOLVIMENTO','Congelar; validar em mercado posterior, sem dinheiro real.')
            return state
    publish(state,'FILA_CONCLUIDA' if state.get('best') else 'FILA_SEM_MODELOS','Sem meta comprovada; aguarda novos dados. Não repetir a mesma busca.')
    return state

def self_test():
    ts=np.array([0,1,2,3]); e=np.array([2,3,4,5]); r=np.array([.1,-.2,-.1,.3])
    a=simulate(ts,e,r,np.ones(4),.5)
    assert a['trades']==2 and a['wins']==1 and abs(a['net']-((1+.1*EXPOSURE)*(1-.1*EXPOSURE)-1))<1e-9
    end=pd.Period('2026-11',freq='M').end_time.normalize().tz_localize('UTC')+pd.Timedelta(days=1)
    idx=pd.date_range(pd.Timestamp('2024-01-01',tz='UTC'),end,freq='15min',inclusive='left')
    assert len(idx)==102240 and str(idx.tz)=='UTC'
    stamps=pd.DatetimeIndex(idx[:3]).as_unit('ns').asi8
    assert stamps[1]-stamps[0]==900_000_000_000
    assert pd.DatetimeIndex(idx[:3]+pd.Timedelta(minutes=75)).as_unit('ns').asi8[0]-stamps[0]==4_500_000_000_000
    print('SELF_TEST_OK | UTC e unidades de tempo verificadas')
def main():
    p=argparse.ArgumentParser()
    p.add_argument('--root',type=Path); p.add_argument('--worker',choices=['local','colab'],default='local')
    p.add_argument('--month',default='2026-11'); p.add_argument('--gpu',action='store_true')
    p.add_argument('--watch',action='store_true'); p.add_argument('--self-test',action='store_true')
    args=p.parse_args()
    if args.self_test: self_test(); return
    if args.root is None: p.error('--root obrigatório')
    while True:
        # Use the previous completed month with a 7-day publication buffer.
        month=str((pd.Timestamp.now(tz='UTC')-pd.Timedelta(days=7)).tz_localize(None).to_period('M')-1) if args.watch else args.month
        try:
            s=run(args.root,args.worker,month,args.gpu)
            if s['status']=='META_DESENVOLVIMENTO': break
        except Exception:
            traceback.print_exc()
            if not args.watch: raise
            print('Falha registrada; nova tentativa em 60 segundos.',flush=True)
            time.sleep(60)
            continue
        if not args.watch: break
        print('Aguardando dados novos; próxima verificação em 1 hora.',flush=True)
        time.sleep(3600)
if __name__=='__main__': main()
