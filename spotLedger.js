import fs from 'node:fs';
import { createSpotLedger } from './spotCore.js';

export const TESTNET = 'https://testnet.binance.vision';

export function createLedger(file, request) {
  const saved = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  return createSpotLedger(saved, next => {
    fs.writeFileSync(file + '.tmp', JSON.stringify(next), { mode: 0o600, flush: true });
    fs.renameSync(file + '.tmp', file);
  }, request);
}
