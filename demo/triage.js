/**
 * Ordio triage rules.
 *
 * Pure, deterministic functions: no network, no model calls, no storage.
 * Intent detection is deliberately conservative. Anything that mixes a
 * tracking question with a refund, address change, damage claim, or other
 * exception goes to a human before a draft is produced.
 */

export const PACKAGE_STATUSES = Object.freeze([
  'label_created',
  'in_transit',
  'out_for_delivery',
  'delivered',
  'exception',
  'stalled',
  'unknown',
]);

const STATUS_SET = new Set(PACKAGE_STATUSES);

const DRAFT_STATUS_TEXT = Object.freeze({
  label_created: 'A shipping label has been created. Carrier pickup has not been confirmed.',
  in_transit: 'The shipment is in transit.',
  out_for_delivery: 'The shipment is out for delivery.',
  delivered: 'The tracking record shows the shipment as delivered.',
});

const HANDOFF_OPENERS = Object.freeze({
  customer_exception:
    'Customer request needs a human decision. Review it in the helpdesk before replying. Do not promise a refund, replacement, cancellation, or address change.',
  outside_tracking_scope: 'This request is outside order tracking. Reply from the helpdesk.',
  shipment_exception:
    'Shipment exception. Check the carrier record and decide the next step before replying. Do not promise a replacement or refund.',
  status_unavailable:
    'Carrier status is unavailable or unknown in this snapshot. Check the carrier site or the store admin before replying.',
  missing_fulfillment:
    'Fulfillment data is missing for this order. Check the order in the store admin before replying.',
});

// Delivered-but-not-received, non-receipt, damage, and delay language.
const EXCEPTION_RULES = [
  /\b(refunds?|refunded|refunding|returns?|returned|returning|exchanges?|swap|swaps|swapped|replacement|replace|reship|re-ship|money back|chargeback|charge back)\b/,
  /\b(resend|re-send)\b[^.!?\n]{0,25}\b(order|package|parcel|item|items)\b/,
  /\b(send|sent|sending|ship|shipped|shipping|return|returning)\b[^.!?\n]{0,15}\bback\b/,
  /\b(cancel|cancelled|canceled|cancelling|canceling|cancellation)\b/,
  /\b(change|update|edit|modify|correct|fix|wrong|incorrect|different|another|old|new)\b[^.!?\n]{0,40}\baddress\b/,
  /\baddress\b[^.!?\n]{0,40}\b(change|update|edit|modify|correct|fix|wrong|incorrect|different|another|old|new)\b/,
  /\b(ship|send|deliver)\b[^.!?\n]{0,30}\b(different|another|new)\b[^.!?\n]{0,20}\baddress\b/,
  // Delivered (or signed for) together with a non-receipt claim, in either order.
  /\b(delivered|signed for|signed)\b[\s\S]{0,160}?\b(not received|never received|didn'?t receive|did not receive|don'?t have|do not have|haven'?t received|have not received|hasn'?t arrived|has not arrived|never arrived|not arrived|nothing|no package|no parcel|missing|not here|isn'?t here|never got|didn'?t get|did not get|no delivery)\b/,
  /\b(not received|never received|didn'?t receive|did not receive|don'?t have (it|my order|my package|my parcel)|do not have (it|my order|my package|my parcel)|haven'?t received|have not received|nothing|no package|no parcel|never got|didn'?t get|did not get|no delivery)\b[\s\S]{0,160}?\b(delivered|signed for|signed)\b/,
  // Explicit non-receipt or missing-parcel claims.
  /\b(not received|never received|didn'?t receive|did not receive|don'?t have (it|my order|my package|my parcel)|do not have (it|my order|my package|my parcel)|haven'?t received|have not received|haven'?t got (it|my order|my package|my parcel)|have not got (it|my order|my package|my parcel)|hasn'?t arrived|has not arrived|never arrived|not arrived|never got|didn'?t get|did not get|no delivery|never came|didn'?t come|did not come|hasn'?t come|has not come|hasn'?t shown up|has not shown up|never showed up|didn'?t show up|did not show up|package is missing|order is missing|missing package|missing order|not here yet|still not here|still no (package|order|parcel|delivery)|no (package|order|parcel) yet|nothing (has )?arrived|still have nothing|i (still )?have nothing|we (still )?have nothing|i'?m missing|i am missing|we'?re missing|we are missing)\b/,
  // Damaged, wrong, empty, or missing contents.
  /\b(damaged|broken|defective|faulty|cracked|wrong item|wrong product|wrong order|wrong size|wrong color|wrong colou?r|not what i ordered|missing item|missing part|missing piece|empty box|empty package|empty parcel|box (was|is) empty|package (was|is) empty|stolen|theft)\b/,
  /\b(wrong (house|home|door|building|apartment)|no one (is |was )?home|nobody (is |was )?home|not at home|no one home|nobody home)\b/,
  // A delivery deadline we cannot promise.
  /\b(need|needed|must have|have to have)\b[^.!?\n]{0,30}\b(by|before)\b[^.!?\n]{0,20}\b(today|tomorrow|tonight|monday|tuesday|wednesday|thursday|friday|saturday|sunday|next week|this week|\d{1,2}(st|nd|rd|th)?)\b/,
  // Lost, stuck, or stale tracking.
  /\b(lost|lost in transit|stuck|stalled|not moving|no movement|no update|no updates|not updating|isn'?t updating|is not updating|hasn'?t moved|has not moved|stopped updating|stopped moving|tracking (stopped|hasn'?t updated|has not updated)|no tracking (update|updates|information|number)|still waiting|still hasn'?t arrived|still has not arrived|late|delayed|delay|behind schedule)\b/,
  // Long delays: weeks or months, or at least seven days.
  /\b(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(weeks?|months?)\s+ago\b/,
  /\b(7|8|9|[1-9]\d+)\s+days?\s+ago\b/,
  /\b(seven|eight|nine|ten|eleven|twelve)\s+days?\s+ago\b/,
  /\b(for|over|more than|almost|about|nearly)\s+(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(weeks?|months?)\b/,
  /\b(for|over|more than|almost|about|nearly)\s+(7|8|9|[1-9]\d+|seven|eight|nine|ten|eleven|twelve)\s+days?\b/,
  /\b(waiting|waited|wait|been)\b[^.!?\n]{0,20}\b(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(weeks?|months?)\b/,
  /\b(waiting|waited|wait|been)\b[^.!?\n]{0,20}\b(7|8|9|[1-9]\d+|seven|eight|nine|ten|eleven|twelve)\s+days?\b/,
  // A requested delivery time we cannot commit to.
  /\b(deliver|delivered|delivery)\b[^.!?\n]{0,30}\b(tomorrow|today|tonight|this (morning|afternoon|evening|weekend)|before \d|after \d|by \d|at \d|time window|specific time)\b/,
  // A request for a person, or escalation language.
  /\b(human|real person|representative|supervisor|speak to someone|talk to someone|speak with someone|talk to a person|speak to a person)\b/,
  /\b(complaint|complain|lawyer|attorney|legal action|lawsuit|sue|consumer protection|dispute|chargeback|social media|trustpilot|unacceptable|terrible|worst|scam|fraud|signed (for )?by|someone else|neighbou?r)\b/,
  // Order changes other than a plain status question.
  /\b(change|modify|edit|add|remove)\b[^.!?\n]{0,30}\b(order|item|items|quantity|product)\b/,
];

// Missing notices are tracking queries when the missing object is only a notice.
const MISSING_SHIPPING_NOTICE = /\b(?:(?:haven'?t|have not|never|not) received|(?:didn'?t|did not) receive) (?:a |an |any |the )?(?:shipping (?:confirmations?|notifications?)|tracking updates?)(?=\s*(?:[.!?;]|$)|\s+(?:yet|for|since)\b)/g;

// Ordinary "where is it" and "when will it arrive" language.
const TRACKING_RULES = [
  /\bwhere(?:'s| is| are)\s+(my|our|the)?\s*(order|package|parcel|shipment|delivery|items?|stuff)\b/,
  /\bwhere\s+(my|the)\s+(order|package|parcel|shipment|delivery)\b/,
  /\btrack(ing)?\b/,
  /\b(order|package|parcel|shipment|delivery)\s+(status|update|updates|information|info)\b/,
  /\bstatus\s+of\s+(my|our|the)?\s*(order|package|parcel|shipment|delivery)\b/,
  /\bwhen\s+(will|should|does|did|can|could|would|is|are)\b[^.!?\n]{0,40}\b(arrive|arriving|ship|shipped|deliver|delivered|dispatch|dispatched|get here|be here|get (it|my order|my package|my parcel|my shipment|my delivery)|receive (it|my order|my package|my parcel|my shipment|my delivery|delivery)|expect (it|my order|my package|my parcel|my shipment|my delivery|delivery))\b/,
  /\b(what|which) (day|date)\b[^.!?\n]{0,40}\b(arrive|arrives|ship|ships|deliver|delivers|delivered)\b/,
  /\b(has|have|did|when did)\s+(my|our|the)\s+(order|package|parcel|shipment)\s+(ship|shipped|left|leave|arrive|arrived)\b/,
  /\b(has|have|did|does|is|was)\s+(my|our|the|this|it)\s+(order|package|parcel|shipment)?\s*(been\s+)?(ship|shipped|left|leave|arrive|arrived|deliver|delivered|dispatch|dispatched)\b/,
  /\b(shipped|ship)\s+yet\b/,
  /\bhow soon\b[^.!?\n]{0,40}\b(arrive|arrives|arriving|ship|ships|shipped|deliver|delivers|delivered|get here|gets here|be here)\b/,
  /\bhow long\b[^.!?\n]{0,30}\b(until|before|till)\b[^.!?\n]{0,30}\b(arrive|arrives|arriving|ship|ships|shipped|deliver|delivers|delivered|receive|receives|get here|gets here|be here)\b/,
  /\bestimated delivery\b|\bdelivery (date|estimate|window)\b|\beta\b|\barrival date\b/,
  /\bany\s+(update|news)\b[^.!?\n]{0,30}\b(order|package|parcel|shipment|delivery|tracking)\b/,
  /\b(can|could)\s+you\s+(check|look up|track|see|confirm)\b[^.!?\n]{0,40}\b(order|package|parcel|shipment|delivery|tracking)\b/,
  /\b(update|news)\s+(on|about|for)\s+(my|our|the)?\s*(order|package|parcel|shipment|delivery)\b/,
  /\b(what'?s|what is)\s+(happening|going on)\s+(with|to)\s+(my|our|the)\s+(order|package|parcel|shipment|delivery)\b/,
  /\b(in transit|out for delivery|label created|awaiting shipment|not shipped|hasn'?t shipped|has not shipped|still hasn'?t shipped|still has not shipped)\b/,
  /\b(delivered|signed for|shipped|dispatched)\b/,
];

/**
 * Classify a customer message for the order-triage workflow.
 * Returns 'exception', 'tracking', or 'other'. Exception and multi-intent
 * messages win so that no draft is produced for a request needing a human.
 */
export function classifyMessage(message) {
  if (typeof message !== 'string') return 'other';
  const text = normalize(message).replace(MISSING_SHIPPING_NOTICE, 'tracking');
  if (!text) return 'other';
  if (EXCEPTION_RULES.some((rule) => rule.test(text))) return 'exception';
  if (TRACKING_RULES.some((rule) => rule.test(text))) return 'tracking';
  return 'other';
}

/**
 * Turn a verified order snapshot into a customer draft or an internal handoff.
 * `order` must already have passed ownership verification. A null/undefined
 * order means verification or lookup failed, so no order facts are included.
 *
 * @param {{intent?: string, order?: object|null, mode?: string}} input
 * @returns {{route: 'draft'|'handoff', reason: string, text: string, mode: 'demo'|'shopify'}}
 */
export function triageOrder(input) {
  const { intent, order, mode } =
    input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const resultMode = mode === 'shopify' ? 'shopify' : 'demo';

  if (order === null || order === undefined) {
    if (intent === 'exception') {
      return result('handoff', 'customer_exception', HANDOFF_OPENERS.customer_exception, resultMode);
    }
    if (intent === 'other') {
      return result('handoff', 'outside_tracking_scope', HANDOFF_OPENERS.outside_tracking_scope, resultMode);
    }
    return result(
      'handoff',
      'order_unavailable',
      'Order ownership could not be verified or the order lookup failed. Confirm the order number and buyer email in the helpdesk before sharing any order details.',
      resultMode,
    );
  }

  const clean = readOrder(order);
  if (!clean) {
    return result(
      'handoff',
      'invalid_order',
      'Order data could not be read safely. Retry the lookup or check the order in the store admin before replying.',
      resultMode,
    );
  }

  if (intent === 'exception') {
    return handoff(clean, 'customer_exception', resultMode);
  }

  if (intent !== 'tracking') {
    return handoff(clean, 'outside_tracking_scope', resultMode);
  }

  if (clean.packages.some((pkg) => pkg.status === 'exception' || pkg.status === 'stalled')) {
    return handoff(clean, 'shipment_exception', resultMode);
  }

  if (clean.packages.some((pkg) => pkg.status === null || pkg.status === 'unknown')) {
    return handoff(clean, 'status_unavailable', resultMode);
  }

  if (!clean.packages.length && clean.unshipped === 0) {
    return handoff(clean, 'missing_fulfillment', resultMode);
  }

  const reason = clean.packages.length ? 'tracking_update' : 'awaiting_shipment';
  return result('draft', reason, buildDraft(clean), resultMode);
}

function normalize(value) {
  return (
    ' ' +
    value
      .toLowerCase()
      .replace(/[‘’ʼ`]/g, "'")
      .replace(/[‐-―]/g, '-')
      .replace(/\s+/g, ' ')
      .trim() +
    ' '
  );
}

function result(route, reason, text, mode) {
  return { route, reason, text, mode };
}

function handoff(order, reason, mode) {
  return result('handoff', reason, `${HANDOFF_OPENERS[reason]}\n\n${formatFacts(order)}`, mode);
}

function buildDraft(order) {
  const lines = [
    `Hi, here is the available shipping update for order ${order.orderNumber}:`,
    '',
  ];

  for (const [index, pkg] of order.packages.entries()) {
    const prefix = order.packages.length > 1 ? `Package ${index + 1}: ` : '';
    const track = pkg.trackingUrl ? `\nTrack: ${pkg.trackingUrl}` : '';
    lines.push(prefix + DRAFT_STATUS_TEXT[pkg.status] + track);
  }

  if (order.unshipped > 0) {
    lines.push(
      order.packages.length
        ? 'The remaining items are awaiting shipment.'
        : 'Your order is awaiting shipment.',
    );
  }

  return lines.join('\n');
}

function formatFacts(order) {
  const lines = [`Order ${order.orderNumber}`];
  if (order.fulfillmentStatus) lines.push(`Fulfillment: ${order.fulfillmentStatus}`);
  lines.push(`Data updated: ${order.updatedAt}`);

  if (order.packages.length) {
    for (const [index, pkg] of order.packages.entries()) {
      const status = pkg.status === null ? 'status unavailable' : pkg.status.replaceAll('_', ' ');
      const track = pkg.trackingUrl ? ` - ${pkg.trackingUrl}` : '';
      lines.push(`Package ${index + 1}: ${status}${track}`);
    }
  } else {
    lines.push('Packages: none reported');
  }

  lines.push(`Items awaiting shipment: ${order.unshipped}`);
  return lines.join('\n');
}

/**
 * Validate and narrow a canonical order. Returns null when any fact we would
 * repeat is malformed, so callers never echo unreadable order data.
 */
function readOrder(order) {
  if (typeof order !== 'object' || Array.isArray(order)) return null;

  const orderNumber = stringField(order.orderNumber, 64);
  if (!orderNumber) return null;

  const updatedAt = stringField(order.updatedAt, 64);
  if (!updatedAt || !/^\d{4}-\d{2}-\d{2}T/.test(updatedAt) || !Number.isFinite(Date.parse(updatedAt))) {
    return null;
  }

  if (!Number.isSafeInteger(order.unshipped) || order.unshipped < 0) return null;
  if (!Array.isArray(order.packages)) return null;

  const packages = [];
  for (const item of order.packages) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    if (item.status !== null && !STATUS_SET.has(item.status)) return null;

    let trackingUrl = null;
    if (item.trackingUrl !== undefined && item.trackingUrl !== null) {
      if (!isTrackingUrl(item.trackingUrl)) return null;
      trackingUrl = item.trackingUrl;
    }

    packages.push({ status: item.status, trackingUrl });
  }

  return {
    orderNumber,
    fulfillmentStatus: stringField(order.fulfillmentStatus, 80) || '',
    updatedAt,
    packages,
    unshipped: order.unshipped,
  };
}

function stringField(value, maxLength) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLength || /[\u0000-\u001F\u007F]/.test(trimmed)) return '';
  return trimmed;
}

function isTrackingUrl(value) {
  if (typeof value !== 'string' || value.length > 2048 || /[\s\u0000-\u001F\u007F]/.test(value)) {
    return false;
  }
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}
