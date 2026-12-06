import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { actor, auditRows, id, orderPath, quoteInput, seed, segment, singlePosting, tripPath, until } from './audit-support.mjs'
import { observe } from './audit-events.mjs'

test('YS-27 独享三端接口联验 · 审核绑车、上线、报价下单、接驾送达、支付退款', async () => {
  const s = seed('YS-27')
  const a = actor('GATEWAY', 'ADMIN'), p = actor('GATEWAY', s.passengerRole), d = actor('GATEWAY', s.driverRole)
  const snapshot = async () => ({ balanceCents: (await p.get('/api/ride/wallet')).balanceCents,
    rows: await p.list('/api/ride/wallet/entries') })
  const before = await snapshot()
  const review = await a.send('PUT', '/api/fleet/admin/drivers/' + segment(s.driverId) + '/audit',
    { applicationId: s.applicationId, decision: 'APPROVED' })
  assert.equal(review.status, 'APPROVED')
  await a.send('PUT', '/dev-api/driver-car/bind', { driverId: s.driverId, vehicleId: s.vehicleId })
  assert.equal((await d.send('PUT', '/api/fleet/drivers/me/availability', { online: true })).online, true)
  const input = quoteInput(s.cityId)
  await d.send('PUT', '/api/fleet/drivers/me/location', { point: input.pickup, recordedAt: new Date().toISOString() }, 204)
  const { options } = await p.send('POST', '/api/ride/quotes', input)
  const quote = options.find(q => q.mode === 'SOLO')
  assert.ok(quote?.estimatedFareCents > 0 && before.balanceCents >= quote.estimatedFareCents)
  const created = await p.send('POST', '/api/ride/orders', { quoteId: id(quote.quoteId) }, 201, randomUUID())
  const path = orderPath(created.orderId)
  const adminDetail = '/api/ride/admin/orders/' + segment(created.orderId)
  const offers = await until(() => d.list('/api/ride/driver/offers'), rows => rows.some(o => o.orderId === created.orderId), '司机没有收到本单')
  const offer = offers.find(o => o.orderId === created.orderId)
  const accepted = await d.send('POST', path + '/acceptance', { offerId: id(offer.offerId) }, 200, randomUUID())
  const trip = tripPath(accepted.tripId)
  async function checkAll(expected) {
    for (const order of [await p.get(path), await d.get(path), (await a.get(adminDetail)).order]) {
      assert.equal(order.orderId, created.orderId)
      assert.equal(order.driverId, s.driverId)
      assert.equal(order.tripId, accepted.tripId)
      assert.equal(order.status, expected)
    }
  }
  await checkAll('ACCEPTED')
  const { stops } = await d.get(trip)
  for (const [type, action, expected] of [['PICKUP', 'ARRIVE', 'DRIVER_ARRIVED'],
    ['PICKUP', 'PICK_UP', 'IN_PROGRESS'], ['DROPOFF', 'DROP_OFF', 'AWAITING_PAYMENT']]) {
    const stop = stops.find(x => x.orderId === created.orderId && x.type === type)
    await d.send('PUT', trip + '/stops/' + stop.sequence + '/confirmation',
      { action, point: stop.point, recordedAt: new Date().toISOString() }, 200, randomUUID())
    await checkAll(expected)
  }
  const fare = (await p.get(path)).fareCents
  assert.ok(Number.isSafeInteger(fare) && fare > 0)
  const key = randomUUID()
  const payment = await p.send('POST', path + '/payment', undefined, 200, key)
  assert.equal(payment.orderId, created.orderId)
  assert.deepEqual(await p.send('POST', path + '/payment', undefined, 200, key), payment)
  await checkAll('COMPLETED')
  const paid = await snapshot()
  singlePosting(before, paid, -fare, id(payment.operationId))
  const refund = await a.send('POST', adminDetail + '/refunds', { reason: '独享全链路验收' }, 201, randomUUID())
  assert.equal(refund.orderId, created.orderId)
  singlePosting(paid, await snapshot(), fare, id(refund.operationId))
  const targetId = s.auditTarget === 'ORDER' ? created.orderId : refund.operationId
  const filter = { targetId, action: s.refundAction }
  const logs = () => auditRows(a, filter).then(rows => rows.filter(r => r.result === 'SUCCESS' && r.targetId === targetId))
  await until(logs, rows => rows.length > 0, '管理员未查到本次退款的成功审计')
  await observe(async () => assert.equal((await logs()).length, 1))
})
