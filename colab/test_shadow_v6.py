import ast
import hashlib
import json
import tempfile
import unittest
from pathlib import Path

import numpy as np
import pandas as pd
import torch

from shadow_v6 import FEATURES, STEP, sequence, load_candidate, report


class Validation(unittest.TestCase):
    def test_colab_parity(self):
        torch.set_num_threads(1)
        notebook = json.loads(Path(__file__).with_name('AlphaBot_Temporal_V6.ipynb').read_text())
        scope = dict(pd=pd, np=np, torch=torch, SEQ=32)
        for cell in notebook['cells']:
            if cell['cell_type'] == 'code':
                tree = ast.parse(''.join(cell['source']))
                for item in tree.body:
                    if getattr(item, 'name', '') in ('features', 'LSTM', 'Transformer'):
                        exec(compile(ast.Module([item], type_ignores=[]), 'V6', 'exec'), scope)
        rows = [[i*STEP, 100+i, 102+i, 98+i, 101+i, 50+i] for i in range(52)]
        frame = pd.DataFrame(rows, columns=['time','open','high','low','close','volume'])
        frame.index = pd.to_datetime(frame.time, unit='ms', utc=True)
        expected = scope['features'](frame)[FEATURES].tail(32).to_numpy()
        protocol = dict(entry_delay=2, seq=32, features=FEATURES, scaler_mean=[0]*8, scaler_std=[1]*8)
        x = sequence(rows, protocol)
        np.testing.assert_allclose(x, expected, atol=1e-7)
        with self.assertRaises(ValueError):
            sequence(rows[:-1], protocol)
        for name in ['LSTM', 'Transformer']:
            with tempfile.TemporaryDirectory() as root, torch.no_grad():
                folder = Path(root)
                artifact = folder/'test.pt'
                net = scope[name]().eval()
                sample = torch.tensor([x], dtype=torch.float32)
                traced = torch.jit.trace(net, torch.zeros(2,32,8), check_trace=False)
                traced.save(str(artifact))
                manifest = dict(artifact=artifact.name, status='SHADOW_ONLY', protocol=protocol,
                                sha256=hashlib.sha256(artifact.read_bytes()).hexdigest(),
                                probe=dict(x=x, logit=net(sample).item()))
                (folder/'candidate.json').write_text(json.dumps(manifest))
                load_candidate(folder,folder)
                artifact.write_bytes(b'invalid')
                with self.assertRaises(ValueError):
                    load_candidate(folder,folder)

    def test_independent_windows(self):
        signals = [(i*4*STEP, .2, .01 if i%5 else -.01) for i in range(1440)]
        self.assertTrue(report(signals,0)['passed'])
        self.assertFalse(report(signals[:900],0)['passed'])
        self.assertFalse(report(signals[:1]*2000,0)['passed'])
        self.assertFalse(report([(t,p,-.001) for t,p,_ in signals],0)['passed'])


if __name__ == '__main__':
    unittest.main()
