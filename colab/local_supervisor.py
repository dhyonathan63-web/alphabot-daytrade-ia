"""Loopback-only read-only dashboard; optionally starts a local research worker."""
import argparse, json, sys, subprocess, threading
from pathlib import Path
from urllib.parse import urlsplit
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
HERE=Path(__file__).resolve().parent
p=argparse.ArgumentParser()
p.add_argument('--root',type=Path,required=True)
p.add_argument('--dashboard-only',action='store_true')
args=p.parse_args()
root=args.root.resolve()
root.mkdir(parents=True,exist_ok=True)
class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        route = urlsplit(self.path).path
        if route=='/status':
            result={}
            for worker in ('local','colab'):
                path=root/'arena_v4'/worker/'latest.json'
                try: result[worker]=json.loads(path.read_text(encoding='utf8'))
                except (OSError,ValueError): result[worker]=None
            data=json.dumps(result,ensure_ascii=False).encode('utf8')
            mime='application/json; charset=utf-8'
        elif route in ('/','/arena-colab.html'):
            data=(HERE/'arena_v4.html').read_bytes(); mime='text/html; charset=utf-8'
        else:
            self.send_error(404); return
        self.send_response(200)
        self.send_header('Content-Type',mime)
        self.send_header('Cache-Control','no-store')
        origin=self.headers.get('Origin')
        if origin in ('http://localhost:5174','http://127.0.0.1:5174','http://localhost:5175','http://127.0.0.1:5175'):
            self.send_header('Access-Control-Allow-Origin',origin)
            self.send_header('Vary','Origin')
        self.send_header('Content-Length',str(len(data)))
        self.end_headers(); self.wfile.write(data)
    def log_message(self,*args): pass
# Bind before spawning worker, so duplicate dashboard sessions do not spawn duplicate workers.
server=ThreadingHTTPServer(('127.0.0.1',5175),Handler)
proc=None
try:
    if not args.dashboard_only:
        log=(root/'arena_v4'); log.mkdir(exist_ok=True)
        with (log/'local_worker.log').open('ab') as f:
            proc=subprocess.Popen([sys.executable,'-u',str(HERE/'arena_v4.py'),'--root',str(root),'--worker','local','--watch'],
                stdout=f,stderr=subprocess.STDOUT)
    print('Painel: http://127.0.0.1:5175/ | Dados:',root,flush=True)
    server.serve_forever()
except KeyboardInterrupt: pass
finally:
    server.server_close()
    if proc and proc.poll() is None:
        proc.terminate()
        try: proc.wait(timeout=10)
        except subprocess.TimeoutExpired: proc.kill()
