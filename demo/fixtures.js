/**
 * Synthetic demo store for Ordio.
 *
 * No real customer data. Every email uses the reserved .test domain and every
 * tracking link points at a placeholder host, so the demo can never contact a
 * carrier or a real store. Orders here are the only source of order facts in
 * demo mode; anything not in this file is treated as unverified.
 */

export const orders = Object.freeze([
  {
    orderNumber: '#1001',
    buyerEmail: 'demo.buyer@example.test',
    fulfillmentStatus: 'FULFILLED',
    updatedAt: '2026-12-04T18:20:00.000Z',
    packages: [{ status: 'in_transit', trackingUrl: 'https://track.example.test/1001' }],
    unshipped: 0,
  },
  {
    orderNumber: '#1002',
    buyerEmail: 'two.boxes@example.test',
    fulfillmentStatus: 'PARTIALLY_FULFILLED',
    updatedAt: '2026-12-04T09:05:00.000Z',
    packages: [
      { status: 'delivered', trackingUrl: 'https://track.example.test/1002-a' },
      { status: 'out_for_delivery', trackingUrl: 'https://track.example.test/1002-b' },
    ],
    unshipped: 0,
  },
  {
    orderNumber: '#1003',
    buyerEmail: 'label.only@example.test',
    fulfillmentStatus: 'PARTIALLY_FULFILLED',
    updatedAt: '2026-12-03T22:40:00.000Z',
    packages: [{ status: 'label_created', trackingUrl: 'https://track.example.test/1003' }],
    unshipped: 1,
  },
  {
    orderNumber: '#1004',
    buyerEmail: 'stalled.parcel@example.test',
    fulfillmentStatus: 'FULFILLED',
    updatedAt: '2026-11-28T12:00:00.000Z',
    packages: [
      { status: 'in_transit', trackingUrl: 'https://track.example.test/1004-a' },
      { status: 'stalled', trackingUrl: 'https://track.example.test/1004-b' },
    ],
    unshipped: 0,
  },
  {
    orderNumber: '#1005',
    buyerEmail: 'not.shipped@example.test',
    fulfillmentStatus: 'UNFULFILLED',
    updatedAt: '2026-12-04T20:15:00.000Z',
    packages: [],
    unshipped: 2,
  },
]);

export const examples = Object.freeze([
  {
    label: 'In transit',
    message: 'Hi, where is my order? It was shipped last week and I still have no idea where it is.',
    orderNumber: '#1001',
    buyerEmail: 'demo.buyer@example.test',
  },
  {
    label: 'Two packages',
    message: 'Could you check the tracking on my order? I only got one box.',
    orderNumber: '#1002',
    buyerEmail: 'two.boxes@example.test',
  },
  {
    label: 'Label created only',
    message: 'Has my order shipped yet?',
    orderNumber: '#1003',
    buyerEmail: 'label.only@example.test',
  },
  {
    label: 'Stalled package',
    message: 'Any updates on my order?',
    orderNumber: '#1004',
    buyerEmail: 'stalled.parcel@example.test',
  },
  {
    label: 'Not shipped yet',
    message: 'When will my order ship?',
    orderNumber: '#1005',
    buyerEmail: 'not.shipped@example.test',
  },
  {
    label: 'Email does not match',
    message: 'Where is my order?',
    orderNumber: '#1001',
    buyerEmail: 'someone.else@example.test',
  },
  {
    label: 'Refund request',
    message: 'My package arrived broken, I want a refund.',
    orderNumber: '#1001',
    buyerEmail: 'demo.buyer@example.test',
  },
]);
