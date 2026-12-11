// Read-only snapshot. Pause trading and training and stop the local server first.
// Usage: node colab/export-memory.mjs <absolute-data-dir> <new-backup-dir>
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const [sourceArg, destArg] = process.argv.slice(2);
if (!sourceArg || !destArg) throw new Error('Informe a pasta data original e uma nova pasta de backup.');
const source = fs.realpathSync(sourceArg);
const dest = path.resolve(destArg);
const relative = path.relative(source, dest);
if (!relative || (!relative.startsWith('..'+path.sep) && relative !== '..' && !path.isAbsolute(relative))) {
  throw new Error('O backup deve ficar fora da pasta data.');
}
const names = ['brain.json','experiences.jsonl','trades.jsonl','memory_rules.json','champion_dna.json','evolution_history.jsonl'];
if (!fs.existsSync(path.join(source,'brain.json'))) throw new Error('brain.json ausente; confira a pasta original.');
const hash = file => {
  const h = crypto.createHash('sha256');
  const fd = fs.openSync(file,'r');
  try { const b = Buffer.alloc(1024*1024); let n; while ((n=fs.readSync(fd,b,0,b.length,null))>0) h.update(b.subarray(0,n)); }
  finally { fs.closeSync(fd); }
  return h.digest('hex');
};
const brain = JSON.parse(fs.readFileSync(path.join(source,'brain.json'),'utf8'));
if (!brain.neuralNet?.w1 || !brain.neuralNet?.w2) throw new Error('Cérebro incompatível: rede neural não encontrada.');
fs.mkdirSync(dest,{recursive:false});
const entries = [];
try {
  for (const name of names) {
    const a=path.join(source,name), b=path.join(dest,name);
    if (!fs.existsSync(a)) continue;
    const stat=fs.lstatSync(a);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Arquivo não regular: '+name);
    const before=hash(a);
    fs.copyFileSync(a,b,fs.constants.COPYFILE_EXCL);
    const copied=hash(b);
    if (before!==copied || hash(a)!==before) throw new Error('Arquivo mudou durante a cópia: '+name);
    entries.push({name,bytes:fs.statSync(b).size,sha256:copied});
  }
  for (const e of entries) if (hash(path.join(source,e.name))!==e.sha256) throw new Error('Origem mudou: '+e.name);
  fs.writeFileSync(path.join(dest,'manifest.json'),JSON.stringify({version:1,createdAt:new Date().toISOString(),files:entries,missing:names.filter(n=>!entries.some(e=>e.name===n))},null,2),{flag:'wx'});
  console.log('BACKUP VERIFICADO:',dest,entries.map(e=>e.name).join(', '));
} catch (e) {
  console.error('BACKUP INCOMPLETO: não use esta pasta. Origem não alterada.');
  throw e;
}
