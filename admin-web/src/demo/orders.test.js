import assert from 'node:assert/strict'
import test from 'node:test'
import { createOrdersDemo } from './orders.js'

const base = '/api/ride/admin'

function setup() {
  const auditRows = []
  const attempts = new Map()
  const fail = (status, code, message) => {
    throw Object.assign(new Error(message), { status, code })
  }
  const handle = createOrdersDemo({
    fail,
    page: (items, { cursor = 0, limit = 20 }) => {
      const start = Number(cursor)
      const end = start + limit
      return { items: items.slice(start, end), ...(end < items.length ? { nextCursor: String(end) } : {}) }
    },
    audit: (...entry) => auditRows.push(entry),
    idempotent: (scope, key, body, operation) => {
      if (!key) fail(400, 'INVALID_REQUEST', '缺少幂等键')
      const id = JSON.stringify([scope, key])
      const previous = attempts.get(id)
      if (previous) {
        if (previous.input !== JSON.stringify(body)) fail(409, 'IDEMPOTENCY_CONFLICT', '参数冲突')
        return previous.result
      }
      const result = operation()
      attempts.set(id, { input: JSON.stringify(body), result })
      return result
    },
  })
  return { handle, auditRows }
}

test('RT4 filters and paginates orders and opens linked pooling orders', () => {
  const { handle } = setup()
  const filters = { mode: 'POOL', status: 'COMPLETED', tripId: 'TRIP-201', limit: 1 }
  const first = handle('GET', base + '/orders', filters)
  const second = handle('GET', base + '/orders', { ...filters, cursor: first.nextCursor })
  assert.deepEqual(first.items.map(({ orderId }) => orderId), ['ORD-1002'])
  assert.deepEqual(second.items.map(({ orderId }) => orderId), ['ORD-1003'])
  assert.equal(second.nextCursor, undefined)
  const detail = handle('GET', base + '/orders/ORD-1002')
  assert.equal(detail.trip.tripId, 'TRIP-201')
  assert.deepEqual(detail.relatedOrderIds, ['ORD-1003'])
  assert.deepEqual(detail.trip.stops.map(({ type }) => type), ['PICKUP', 'PICKUP', 'DROPOFF', 'DROPOFF'])
  assert.equal(detail.order.dropoffPlace.name, '科技路下车点')
  assert.deepEqual(detail.trip.stops[2].place, detail.order.dropoffPlace)
  const hangzhou = handle('GET', base + '/orders', { cityId: '330100' })
  assert.deepEqual(hangzhou.items.map(({ orderId }) => orderId), ['ORD-1012'])
  assert.deepEqual(handle('GET', base + '/orders', { cityId: '330100', mode: 'POOL' }).items, [])
  const legacy = handle('GET', base + '/orders/ORD-1011').order
  assert.equal(legacy.pickupPlace, undefined)
  assert.ok(Number.isFinite(legacy.pickup.latitude))
  const end = handle('GET', base + '/orders', { to: detail.order.updatedAt })
  assert.ok(end.items.every(({ updatedAt }) => updatedAt < detail.order.updatedAt))
})

test('WA1 only grants positive integer cents and audits one result per request key', () => {
  const { handle, auditRows } = setup()
  const input = { accountId: 'ACC-101', amountCents: 2550, reason: '联调发额' }
  const first = handle('POST', base + '/grants', {}, input, 'grant-a')
  assert.equal(first.amountCents, 2550)
  assert.equal(first.type, 'GRANT')
  assert.deepEqual(handle('POST', base + '/grants', {}, input, 'grant-a'), first)
  assert.throws(() => handle('POST', base + '/grants', {}, { ...input, amountCents: 3000 }, 'grant-a'),
    { status: 409, code: 'IDEMPOTENCY_CONFLICT' })
  assert.throws(() => handle('POST', base + '/grants', {}, { ...input, amountCents: 25.5 }, 'grant-b'),
    { status: 400, code: 'INVALID_REQUEST' })
  assert.deepEqual(auditRows, [['WALLET_GRANT', 'ACCOUNT', 'ACC-101']])
})

test('WP3 refunds a paid order in full, refreshes the read model and rejects another refund', () => {
  const { handle, auditRows } = setup()
  const refund = base + '/orders/ORD-1001/refunds'
  const input = { reason: '重复扣费' }
  const receipt = handle('POST', refund, {}, input, 'refund-a')
  assert.equal(receipt.orderId, 'ORD-1001')
  assert.equal(receipt.amountCents, 2860)
  assert.equal(receipt.type, 'REFUND')
  assert.equal(handle('GET', base + '/orders/ORD-1001').order.refundedAt, receipt.createdAt)
  assert.deepEqual(handle('POST', refund, {}, input, 'refund-a'), receipt)
  assert.throws(() => handle('POST', refund, {}, input, 'refund-b'),
    { status: 409, code: 'REFUND_NOT_ALLOWED' })
  assert.throws(() => handle('POST', base + '/orders/ORD-1004/refunds', {}, input, 'refund-c'),
    { status: 409, code: 'REFUND_NOT_ALLOWED' })
  assert.deepEqual(auditRows, [['ORDER_REFUND', 'ORDER', 'ORD-1001']])
})

test('order settlement splits each paid pooling order and reverses only the refunded order', () => {
  const { handle } = setup()
  const orders = base + '/orders'
  const detail = (id) => handle('GET', orders + '/' + id).order
  const first = detail('ORD-1002')
  const sibling = detail('ORD-1003').settlement
  assert.equal(first.settlement.driverNetCents, 1548)
  assert.equal(first.settlement.platformNetCents, 172)
  assert.equal(first.settlement.driverNetCents + first.settlement.platformNetCents, first.fareCents)
  assert.equal(sibling.driverNetCents, 1971)
  assert.equal(detail('ORD-1004').settlement, undefined)

  const refund = handle('POST', orders + '/ORD-1002/refunds', {}, { reason: '演示退款' }, 'refund-pool')
  assert.equal(refund.amountCents, 1720)
  assert.deepEqual(detail('ORD-1002').settlement, { ...first.settlement, driverNetCents: 0, platformNetCents: 0 })
  assert.deepEqual(detail('ORD-1003').settlement, sibling)
  const list = handle('GET', orders, { tripId: 'TRIP-201' })
  assert.equal(list.items.find((order) => order.orderId === 'ORD-1002').settlement.platformNetCents, 0)
})
