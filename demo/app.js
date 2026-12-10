const LIMITS = Object.freeze({ message: 4000, orderNumber: 64, buyerEmail: 254 });
const CONTROL_CHARS = /[\u0000-\u001F\u007F]/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const REQUEST_TIMEOUT_MS = 15000;
const REASON_LABELS = Object.freeze({
  tracking_update: 'Tracking update', awaiting_shipment: 'Awaiting shipment',
  customer_exception: 'Customer exception', outside_tracking_scope: 'Outside order tracking',
  order_unavailable: 'Order not verified', invalid_order: 'Order data unavailable',
  shipment_exception: 'Shipment exception', status_unavailable: 'Carrier status unavailable',
  missing_fulfillment: 'Fulfillment data missing',
});
const STATUS_MESSAGES = {
  401: 'Your session is not authorized. Reload the page after signing in.',
  403: 'Your session is not authorized. Reload the page after signing in.',
  404: 'The Ordio service was not found. Check that the server is up to date.',
  413: 'This case is too large for the server. Shorten the message and try again.',
  429: 'Too many requests. Wait a moment and try again.',
};
const EXCEPTION_REASONS = new Set(['customer_exception', 'shipment_exception']);
const TIME_FORMAT = new Intl.DateTimeFormat('en', {
  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
});
const byId = (id) => document.getElementById(id);

const dom = {
  form: byId('case-form'), fields: byId('case-fields'), message: byId('message'),
  messageError: byId('message-error'), orderNumber: byId('order-number'),
  orderError: byId('order-error'), buyerEmail: byId('buyer-email'), emailError: byId('email-error'),
  submit: byId('submit'), clearCase: byId('clear-case'), status: byId('status'),
  banner: byId('banner'), bannerText: byId('banner-text'), retry: byId('retry'),
  modeChip: byId('mode-chip'), modeNote: byId('mode-note'),
  examples: byId('examples'), exampleList: byId('example-list'), examplesNote: byId('examples-note'),
  result: byId('result'), resultEmpty: byId('result-empty'), emptyText: byId('empty-text'),
  resultBadge: byId('result-badge'), resultReason: byId('result-reason'),
  resultMode: byId('result-mode'), resultTime: byId('result-time'),
  resultText: byId('result-text'), resultNote: byId('result-note'), resultTitle: byId('result-title'),
  copy: byId('copy'), copyStatus: byId('copy-status'),
};
const FIELDS = [
  { input: dom.message, error: dom.messageError },
  { input: dom.orderNumber, error: dom.orderError },
  { input: dom.buyerEmail, error: dom.emailError },
];
for (const field of FIELDS) {
  field.baseDescribedBy = field.input.getAttribute('aria-describedby') || '';
  field.errorId = field.error.id;
  field.input.setAttribute('aria-invalid', 'false');
}
const state = { mode: null, busy: false, lastText: '', copyTimer: null };

function setStatus(message) { dom.status.textContent = message; }

function showBanner(message, { retry = false } = {}) {
  dom.bannerText.textContent = message;
  dom.retry.hidden = !retry;
  dom.banner.hidden = false;
  dom.banner.focus();
}

function hideBanner() {
  dom.banner.hidden = true; dom.bannerText.textContent = '';
}

function setFormEnabled(enabled) {
  dom.fields.disabled = dom.submit.disabled = dom.clearCase.disabled = !enabled;
}

function setMode(mode) {
  state.mode = mode;
  dom.modeChip.dataset.state = 'ready';
  if (mode === 'shopify') {
    dom.modeChip.textContent = 'Shopify · read-only';
    dom.modeNote.textContent = 'Connected store: read-only Shopify lookup.';
    dom.examples.hidden = true;
  } else {
    dom.modeChip.textContent = 'Demo · synthetic data';
    dom.modeNote.textContent = 'Demo mode: synthetic order data only.';
    dom.examples.hidden = false;
  }
}

async function request(url, options = {}) {
  return fetch(url, {
    credentials: 'same-origin', cache: 'no-store', ...options,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
}

async function readServerError(response) {
  try {
    if (!(response.headers.get('content-type') || '').includes('application/json')) return null;
    const data = await response.json();
    const message = data && typeof data.error === 'string' ? data.error.trim() : '';
    return message && message.length <= 240 && !CONTROL_CHARS.test(message) ? message : null;
  } catch {
    return null;
  }
}

function messageForStatus(status, serverMessage) {
  if (status === 400 || status === 422) {
    return serverMessage || 'Check the message, order number, and buyer email, then try again.';
  }
  if (status >= 500) return 'Ordio could not complete the lookup. Try again, or hand the case to a colleague.';
  return STATUS_MESSAGES[status] || serverMessage || 'The request could not be completed. Try again.';
}

function connectionFailed(message) {
  state.mode = null;
  dom.modeChip.textContent = 'Not connected';
  dom.modeChip.dataset.state = 'error';
  dom.modeNote.textContent = 'The workbench is not connected.';
  dom.examples.hidden = true;
  dom.exampleList.replaceChildren();
  setFormEnabled(false);
  showBanner(message, { retry: true });
}

async function connect() {
  hideBanner();
  setFormEnabled(false);
  dom.modeChip.textContent = 'Connecting…';
  delete dom.modeChip.dataset.state;
  dom.modeNote.textContent = '';
  dom.examples.hidden = true;
  dom.exampleList.replaceChildren();
  let response;
  try {
    response = await request('/api/session', { headers: { Accept: 'application/json' } });
  } catch (error) {
    connectionFailed(error && (error.name === 'TimeoutError' || error.name === 'AbortError')
      ? 'The connection timed out. Check the server and retry.'
      : 'Ordio is not reachable. Check that the server is running, then retry.');
    return;
  }
  if (!response.ok) {
    connectionFailed(response.status >= 500
      ? 'Ordio could not start the session. Retry in a moment.'
      : messageForStatus(response.status, await readServerError(response)));
    return;
  }
  let data;
  try { data = await response.json(); } catch {
    connectionFailed('Ordio returned an unexpected session. Reload the page or retry.');
    return;
  }
  if (!data || (data.mode !== 'demo' && data.mode !== 'shopify')) {
    connectionFailed('Ordio returned an unexpected session. Reload the page or retry.');
    return;
  }
  setMode(data.mode);
  setFormEnabled(true);
  setStatus('Ordio is ready.');
  if (data.mode === 'demo') void loadExamples();
}

function isExample(example) {
  if (!example || typeof example !== 'object') return false;
  const fields = [
    ['label', 80], ['message', LIMITS.message],
    ['orderNumber', LIMITS.orderNumber], ['buyerEmail', LIMITS.buyerEmail],
  ];
  return fields.every(([key, max]) =>
    typeof example[key] === 'string' && example[key].trim() && example[key].length <= max);
}

async function loadExamples() {
  dom.examplesNote.textContent = '';
  let data = null;
  try {
    const response = await request('/api/examples', { headers: { Accept: 'application/json' } });
    if (response.status === 401 || response.status === 403) {
      dom.examplesNote.textContent = STATUS_MESSAGES[401];
      return;
    }
    if (response.ok) data = await response.json();
  } catch { data = null; }
  const list = Array.isArray(data && data.examples) ? data.examples.filter(isExample).slice(0, 12) : [];
  if (!list.length) {
    dom.examplesNote.textContent = 'Demo cases are unavailable. Paste a case manually.';
    return;
  }
  for (const example of list) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'example';
    button.textContent = example.label.trim();
    button.addEventListener('click', () => useExample(example));
    dom.exampleList.append(button);
  }
}

function useExample(example) {
  if (state.busy) return;
  dom.message.value = example.message;
  dom.orderNumber.value = example.orderNumber;
  dom.buyerEmail.value = example.buyerEmail;
  clearFieldErrors();
  hideBanner();
  setStatus('Demo case loaded. Generating response.');
  dom.form.requestSubmit();
}

function applyFieldError(field, message) {
  field.error.textContent = message;
  field.input.setAttribute('aria-invalid', message ? 'true' : 'false');
  const ids = [field.baseDescribedBy, message ? field.errorId : ''].filter(Boolean).join(' ');
  if (ids) field.input.setAttribute('aria-describedby', ids);
  else field.input.removeAttribute('aria-describedby');
}

function clearFieldErrors() { for (const field of FIELDS) applyFieldError(field, ''); }

for (const field of FIELDS) {
  field.input.addEventListener('input', () => {
    if (field.error.textContent) applyFieldError(field, '');
  });
}

function validate(values) {
  clearFieldErrors();
  let firstInvalid = null;
  const fail = (field, message) => {
    applyFieldError(field, message);
    if (!firstInvalid) firstInvalid = field.input;
  };
  if (!values.message) fail(FIELDS[0], 'Enter the customer message.');
  else if (values.message.length > LIMITS.message) fail(FIELDS[0], 'Keep the message under 4,000 characters.');
  if (!values.orderNumber) fail(FIELDS[1], 'Enter the order number you verified.');
  else if (values.orderNumber.length > LIMITS.orderNumber) fail(FIELDS[1], 'Order numbers must be 64 characters or fewer.');
  else if (CONTROL_CHARS.test(values.orderNumber)) fail(FIELDS[1], 'Remove line breaks from the order number.');
  if (!values.buyerEmail) fail(FIELDS[2], 'Enter the buyer email you verified.');
  else if (values.buyerEmail.length > LIMITS.buyerEmail) fail(FIELDS[2], 'Email addresses must be 254 characters or fewer.');
  else if (!EMAIL_PATTERN.test(values.buyerEmail)) fail(FIELDS[2], 'Enter a valid email address.');
  if (firstInvalid) { firstInvalid.focus(); setStatus('Check the highlighted fields.'); return false; }
  return true;
}

function readTriage(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  if (data.route !== 'draft' && data.route !== 'handoff') return null;
  if (typeof data.text !== 'string' || !data.text.trim()) return null;
  if (data.reason !== undefined && typeof data.reason !== 'string') return null;
  if (data.mode !== undefined && data.mode !== 'demo' && data.mode !== 'shopify') return null;
  const mode = data.mode === 'shopify' || data.mode === 'demo'
    ? data.mode
    : state.mode === 'shopify' ? 'shopify' : 'demo';
  return {
    route: data.route, reason: typeof data.reason === 'string' ? data.reason : '',
    text: data.text, mode,
  };
}

function render(data) {
  const draft = data.route === 'draft';
  dom.resultEmpty.hidden = true;
  dom.result.hidden = false;
  dom.result.dataset.route = data.route;
  dom.resultBadge.hidden = false;
  dom.resultBadge.dataset.route = data.route;
  dom.resultBadge.textContent = draft ? 'Draft reply'
    : EXCEPTION_REASONS.has(data.reason) ? 'Exception handoff' : 'Handoff note';
  dom.resultReason.textContent = Object.hasOwn(REASON_LABELS, data.reason)
    ? REASON_LABELS[data.reason] : 'Needs review';
  dom.resultMode.textContent = data.mode === 'shopify' ? 'Shopify · read-only' : 'Demo data';
  dom.resultTime.textContent = 'Generated ' + TIME_FORMAT.format(new Date());
  dom.resultText.textContent = data.text;
  dom.resultNote.textContent = draft
    ? 'Customer-facing draft. Review it before sending from your helpdesk.'
    : 'Internal note. Do not send as-is; review the case and reply from your helpdesk.';
  dom.copy.hidden = dom.copy.disabled = false;
  dom.copy.textContent = draft ? 'Copy draft' : 'Copy handoff note';
  dom.copyStatus.textContent = '';
  state.lastText = data.text;
}

function showFailure(message) {
  dom.result.hidden = true;
  dom.resultBadge.hidden = true;
  dom.resultEmpty.hidden = false;
  dom.emptyText.textContent = 'No response yet. Fix the issue and try again.';
  showBanner(message);
}

async function runTriage(values) {
  state.busy = true;
  dom.submit.disabled = true;
  dom.clearCase.disabled = true;
  dom.submit.textContent = 'Checking order…';
  dom.form.setAttribute('aria-busy', 'true');
  dom.result.hidden = true; dom.resultBadge.hidden = true;
  dom.resultEmpty.hidden = false;
  dom.emptyText.textContent = 'Checking the order and preparing a response…';
  dom.copyStatus.textContent = '';
  setStatus('Checking the order and preparing a response.');

  try {
    const response = await request('/api/triage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(values),
    });
    if (!response.ok) {
      showFailure(messageForStatus(response.status, await readServerError(response)));
      return;
    }
    if (!(response.headers.get('content-type') || '').includes('application/json')) {
      showFailure('Ordio returned an unexpected response. Reload the page and try again.');
      return;
    }
    let data;
    try { data = await response.json(); } catch {
      showFailure('Ordio returned an unreadable response. Try again.');
      return;
    }
    const clean = readTriage(data);
    if (!clean) {
      showFailure('Ordio returned an unexpected response. Try again.');
      return;
    }
    render(clean);
    setStatus(clean.route === 'draft' ? 'Draft reply ready for review.' : 'Handoff note ready for review.');
    dom.resultTitle.focus();
  } catch (error) {
    showFailure(error && (error.name === 'TimeoutError' || error.name === 'AbortError')
      ? 'The lookup timed out. Try again.'
      : 'Ordio is not reachable. Check the server and try again.');
  } finally {
    state.busy = false; dom.clearCase.disabled = false;
    dom.submit.disabled = false;
    dom.submit.textContent = 'Generate response';
    dom.form.removeAttribute('aria-busy');
  }
}

function selectResultText() {
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.selectNodeContents(dom.resultText);
  selection.removeAllRanges();
  selection.addRange(range);
}

function setCopyFeedback(message) {
  dom.copyStatus.textContent = message; clearTimeout(state.copyTimer);
  state.copyTimer = setTimeout(() => { dom.copyStatus.textContent = ''; }, 2500);
}

dom.form.addEventListener('submit', (event) => {
  event.preventDefault();
  if (state.busy) return;
  if (!state.mode) {
    showBanner('Ordio is not connected. Retry the connection first.', { retry: true });
    return;
  }
  const values = {
    message: dom.message.value.trim(),
    orderNumber: dom.orderNumber.value.trim(),
    buyerEmail: dom.buyerEmail.value.trim(),
  };
  if (!validate(values)) return;
  hideBanner();
  void runTriage(values);
});

dom.clearCase.addEventListener('click', () => {
  if (state.busy) return;
  dom.form.reset();
  clearFieldErrors();
  hideBanner();
  dom.result.hidden = true;
  dom.resultBadge.hidden = true;
  dom.resultEmpty.hidden = false;
  dom.emptyText.textContent = 'Paste a customer message to start.';
  dom.copyStatus.textContent = '';
  state.lastText = '';
  dom.message.focus();
  setStatus('Case cleared.');
});

dom.copy.addEventListener('click', async () => {
  if (!state.lastText) return;
  try {
    await navigator.clipboard.writeText(state.lastText);
    setCopyFeedback('Copied');
    setStatus('Copied to the clipboard.');
  } catch {
    selectResultText();
    setCopyFeedback('Select and copy');
    setStatus('Copy failed. The note is selected; press Control C or Command C.');
  }
});

dom.retry.addEventListener('click', () => { void connect(); });

setFormEnabled(false);
clearFieldErrors();
void connect();
