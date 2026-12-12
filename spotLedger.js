import fs from 'node:fs';
import { randomUUID } from 'node:crypto';

export const TESTNET = 'https://testnet.binance.vision';
const terminal = new Set(['FILLED', 'CANCELED', 'EXPIRED', 'EXPIRED_IN_MATCH', 'REJECTED']);

export function createLedger(file, request) {
  let state = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) :
    { journal: [], closed: [], candidate: {}, position: null, pending: null, residuals: [] };
  let busy = false;

  function commit(next) {
    fs.writeFileSync(file + '.tmp', JSON.stringify(next), { mode: 0o600, flush: true });
    fs.renameSync(file + '.tmp', file);
    state = next;
  }

  async function settle(order) {
    const next = structuredClone(state);
    const intent = next.pending;
    const { symbol, side, newClientOrderId } = intent.params;
    if (order.clientOrderId !== newClientOrderId || order.symbol !== symbol || order.side !== side ||
        !Number.isSafeInteger(order.orderId)) throw Error('Identidade da ordem divergente');
    if (intent.orderId != null && intent.orderId !== order.orderId) throw Error('Possível reset Testnet');
    intent.orderId = order.orderId;
    intent.status = order.status;
    commit(structuredClone(next));
    const fills = new Map();
    if (Number(order.executedQty) > 0) {
      const rows = await request('GET', '/api/v3/myTrades', { symbol, orderId: order.orderId, limit: 1000 });
      for (const f of rows) {
        if (f.symbol !== symbol || f.orderId !== order.orderId || f.isBuyer !== (side === 'BUY') ||
            !Number.isSafeInteger(f.id) || !Number.isFinite(f.time) || !(+f.qty > 0 && +f.price > 0 && +f.quoteQty > 0) ||
            !Number.isFinite(+f.commission) || +f.commission < 0) throw Error('Fill inválido');
        const previous = fills.get(f.id);
        if (previous && (previous.qty !== f.qty || previous.quoteQty !== f.quoteQty ||
            previous.commission !== f.commission || previous.commissionAsset !== f.commissionAsset))
          throw Error('Fill duplicado divergente');
        fills.set(f.id, { ...f, utc: new Date(f.time).toISOString() });
      }
    }
    for (const previous of intent.fills || []) {
      const current = fills.get(previous.id);
      if (!current || current.qty !== previous.qty || current.quoteQty !== previous.quoteQty ||
          current.commission !== previous.commission || current.commissionAsset !== previous.commissionAsset)
        throw Error('Histórico de fills divergente');
    }
    intent.fills = [...fills.values()];
    commit(structuredClone(next));
    let qty = 0, quote = 0, baseFee = 0, quoteFee = 0;
    for (const f of fills.values()) {
      qty += +f.qty;
      quote += +f.quoteQty;
      if (f.commissionAsset === 'USDT') quoteFee += +f.commission;
      else if (f.commissionAsset === symbol.slice(0, -4)) baseFee += +f.commission;
      else if (+f.commission) throw Error('Comissão externa aguarda conversão verificada');
    }
    if (!terminal.has(order.status) || !(Math.abs(qty - Number(order.executedQty)) < 1e-10) ||
        !(Math.abs(quote - Number(order.cummulativeQuoteQty)) < 1e-7)) throw Error('Aguardando fills completos');
    next.pending = null;
    next.journal.push(intent);
    let trade = null;
    if (qty && side === 'BUY') {
      next.position = { ...intent.context, symbol, side: 'LONG', brokerOrderId: order.orderId,
        decisionId: newClientOrderId, entryPrice: quote / qty, brokerQty: qty - baseFee,
        initialQty: qty - baseFee, notional: quote + quoteFee, proceeds: 0 };
    } else if (qty) {
      const pos = next.position;
      pos.brokerQty -= qty + baseFee;
      if (pos.brokerQty < -1e-10) throw Error('Saída excede a posição');
      pos.proceeds += quote - quoteFee;
      pos.partialTaken = true;
      const step = Number(intent.context.stepSize || 0);
      if (pos.brokerQty < 1e-10 || (pos.brokerQty < step && pos.initialQty)) {
        if (pos.brokerQty >= 1e-10) {
          const cost = pos.notional * pos.brokerQty / pos.initialQty;
          next.residuals ??= [];
          next.residuals.push({symbol, decisionId:pos.decisionId, qty:pos.brokerQty, cost});
          pos.notional -= cost;
        }
        const timeRaw = Math.max(...intent.fills.map(f => f.time));
        const pnlUsd = pos.proceeds - pos.notional;
        trade = { ...pos, orderId: order.orderId, side, quote: pos.proceeds, avgPrice: quote / qty,
          timeRaw, time: new Date(timeRaw).toISOString(), pnlUsd, pnlPct: 100 * pnlUsd / pos.notional,
          outcome: pnlUsd > 0 ? 'SUCESSO' : pnlUsd < 0 ? 'PERDEU' : 'NEUTRO', isClosedPair: true };
        trade.hypothesis = pnlUsd < 0 ? 'Comparar este sinal com e sem filtro de tendência em dados futuros' :
          'Verificar repetição do resultado após custos em dados futuros';
        next.closed.push(trade);
        const key = JSON.stringify([symbol, pos.entryStateKey]);
        const stats = next.candidate[key] ??= { count: 0, wins: 0, losses: 0, meanReturn: 0 };
        stats.count++;
        stats.wins += Number(pnlUsd > 0);
        stats.losses += Number(pnlUsd < 0);
        stats.meanReturn += (trade.pnlPct - stats.meanReturn) / stats.count;
        next.position = null;
      }
    }
    commit(next);
    return { ok: qty > 0, status: order.status, orderId: order.orderId, position: next.position, trade,
      executedQty: qty, avgPrice: qty ? quote / qty : 0, error: qty ? undefined : 'Ordem sem execução' };
  }

  async function run(params, context = {}, origin = 'AlphaBot') {
    if (busy) throw Error('Reconciliação em andamento');
    busy = true;
    try {
      if (!params) {
        if (!state.pending) return;
        const { symbol, newClientOrderId } = state.pending.params;
        return await settle(await request('GET', '/api/v3/order', { symbol, origClientOrderId: newClientOrderId }));
      }
      if (state.pending) throw Error('Resolva a ordem pendente antes de operar');
      const pos = state.position;
      if (!/^[A-Z0-9]+USDT$/.test(params.symbol) || params.type !== 'MARKET' ||
          (params.side === 'BUY' ? pos || !(+params.quoteOrderQty > 0) :
            params.side !== 'SELL' || !pos || pos.symbol !== params.symbol ||
            context.decisionId !== pos.decisionId || !(+params.quantity > 0 && +params.quantity <= pos.brokerQty + 1e-10)))
        throw Error('Operação Spot incompatível com a posição confirmada');
      if (params.side === 'SELL') {
        const entry = await request('GET', '/api/v3/order', {symbol:pos.symbol, origClientOrderId:pos.decisionId});
        if (entry.orderId !== pos.brokerOrderId || entry.clientOrderId !== pos.decisionId ||
            entry.symbol !== pos.symbol || entry.side !== 'BUY') throw Error('Entrada ausente ou reset Testnet');
      }
      const pending = { params: { ...params, newClientOrderId: randomUUID() }, context, origin, utc: new Date().toISOString() };
      commit({ ...state, pending });
      let order;
      try {
        order = await request('POST', '/api/v3/order', pending.params);
      } catch (err) {
        if (err.rejected) commit({ ...state, pending: null, journal: [...state.journal, { ...pending, status: 'REJECTED' }] });
        throw err;
      }
      return await settle(order);
    } finally {
      busy = false;
    }
  }
  return { run, snapshot: () => structuredClone(state) };
}
