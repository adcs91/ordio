/**
 * Browser shim for the public Ordio demo.
 *
 * This page runs the same triage rules as src/triage.mjs against the synthetic
 * fixture store in src/demo.mjs. Nothing here contacts a server, and no real
 * store or customer data can be reached from this page.
 */
import { classifyMessage, triageOrder } from './triage.js';
import { examples, orders } from './fixtures.js';

const ORDER_NAME = /^#?[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;
const BUYER_EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const MODE = 'demo';

function normalizeOrderNumber(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  return ORDER_NAME.test(name) ? name.replace(/^#/, '') : null;
}

function normalizeBuyerEmail(value) {
  const email = typeof value === 'string' ? value.trim() : '';
  return email.length <= 254 && BUYER_EMAIL.test(email) ? email.toLowerCase() : null;
}

function lookupDemoOrder(orderNumber, buyerEmail) {
  const matching = orders.filter(order => normalizeOrderNumber(order?.orderNumber) === orderNumber);
  if (matching.length !== 1 || normalizeBuyerEmail(matching[0].buyerEmail) !== buyerEmail) return null;
  const { fulfillmentStatus, updatedAt, packages, unshipped } = matching[0];
  return { orderNumber: matching[0].orderNumber, fulfillmentStatus, updatedAt, packages, unshipped };
}

const respond = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
});

function runTriage({ message, orderNumber, buyerEmail }) {
  const intent = classifyMessage(message);
  const number = normalizeOrderNumber(orderNumber);
  const email = normalizeBuyerEmail(buyerEmail);
  const order = intent === 'tracking' && number && email ? lookupDemoOrder(number, email) : null;
  return triageOrder({ intent, order, mode: MODE });
}

const nativeFetch = globalThis.fetch.bind(globalThis);

globalThis.fetch = async (input, init = {}) => {
  const raw = typeof input === 'string' ? input : input?.url ?? '';
  const path = new URL(raw, document.baseURI).pathname;
  if (path === '/api/session') return respond(200, { mode: MODE });
  if (path === '/api/examples') {
    return respond(200, {
      examples: examples.map(({ label, message, orderNumber, buyerEmail }) => ({ label, message, orderNumber, buyerEmail })),
    });
  }
  if (path === '/api/triage') {
    let payload = {};
    try {
      payload = JSON.parse(init?.body ?? '{}');
    } catch {
      return respond(400, { error: 'Invalid request.' });
    }
    try {
      return respond(200, runTriage(payload));
    } catch {
      return respond(500, { error: 'Ordio could not process this request.' });
    }
  }
  return nativeFetch(input, init);
};
