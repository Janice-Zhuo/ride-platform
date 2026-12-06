import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { config, request, json, get, list, id, orders, pickup, dropoff, orderPath, tripPath, orderIds, wallet, singlePosting } from './audit-support.mjs'

test('YS-03 生成订单并呼叫司机 · RD1 报价归属和同键重试', async () => {
  const owner = config('PASSENGER_TOKEN')
  const other = config('OTHER_PASSENGER_TOKEN')
  const quoteRequest = {
    cityId: config('ENABLED_CITY_ID'), pickup, dropoff, vehicleType: 'ECONOMY', modes: ['SOLO'], seatCount: 2,
  }
  const { options } = await json(await request(owner, 'POST', '/api/ride/quotes', quoteRequest), 200)
  const quote = options.find(option => option.mode === 'SOLO')
  assert.ok(quote, '应返回独享报价')
  assert.equal(quote.vehicleType, 'ECONOMY')
  assert.equal(quote.seatCount, 2)
  const body = { quoteId: id(quote.quoteId) }
  const before = orderIds(await list(owner, orders))
  const otherBefore = orderIds(await list(other, orders))
  assert.equal((await request(other, 'POST', orders, body, randomUUID())).status, 403)
  assert.deepEqual(orderIds(await list(other, orders)), otherBefore)
  const key = randomUUID()
  const created = await json(await request(owner, 'POST', orders, body, key), 201)
  const replay = await json(await request(owner, 'POST', orders, body, key), 201)
  assert.equal(replay.orderId, id(created.orderId))
  const detail = await get(owner, orderPath(created.orderId))
  assert.deepEqual(detail.pickup, pickup)
  assert.deepEqual(detail.dropoff, dropoff)
  assert.equal(detail.mode, 'SOLO')
  assert.equal(detail.seatCount, 2)
  assert.deepEqual(orderIds(await list(owner, orders)), [...before, created.orderId].sort())
})

test('YS-04 司机接单 · RD3/RD4 竞争同一订单', async () => {
  const passenger = config('PASSENGER_TOKEN')
  const orderId = config('RACE_ORDER_ID')
  const path = orderPath(orderId)
  const drivers = [
    { token: config('DRIVER_TOKEN'), driverId: config('DRIVER_A_ID'), offerId: config('RACE_OFFER_A_ID') },
    { token: config('OTHER_DRIVER_TOKEN'), driverId: config('DRIVER_B_ID'), offerId: config('RACE_OFFER_B_ID') },
  ]
  assert.notEqual(drivers[0].driverId, drivers[1].driverId)
  assert.notEqual(drivers[0].offerId, drivers[1].offerId)
  const expired = config('RACE_EXPIRED_OFFER_A_ID')
  assert.equal((await get(passenger, path)).status, 'MATCHING')
  for (const driver of drivers) {
    const visible = await list(driver.token, '/api/ride/driver/offers')
    const competing = visible.filter(offer => offer.orderId === orderId)
    assert.deepEqual(competing.map(offer => offer.offerId), [driver.offerId])
    assert.ok(!visible.some(offer => offer.offerId === expired))
  }
  const responses = await Promise.all(drivers.map(driver =>
    request(driver.token, 'POST', path + '/acceptance', { offerId: driver.offerId }, randomUUID())))
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 409])
  const winner = responses.findIndex(r => r.status === 200)
  assert.equal((await json(responses[1 - winner], 409)).code, 'OFFER_NOT_AVAILABLE')
  const accepted = await json(responses[winner], 200)
  const order = await get(passenger, path)
  assert.equal(accepted.orderId, orderId)
  assert.equal(accepted.driverId, drivers[winner].driverId)
  assert.equal(order.driverId, drivers[winner].driverId)
  assert.equal(order.status, 'ACCEPTED')
  const trip = await get(passenger, tripPath(order.tripId))
  assert.equal(trip.driverId, order.driverId)
  assert.ok(trip.stops.some(stop => stop.orderId === orderId))
})

test('YS-06 变更订单状态 · RT3 接驾、上车重放、送达', async () => {
  const owner = config('PASSENGER_TOKEN')
  const driver = config('DRIVER_TOKEN')
  const other = config('OTHER_DRIVER_TOKEN')
  const path = orderPath(config('ACCEPTED_SOLO_ORDER_ID'))
  const order = await get(owner, path)
  assert.equal(order.status, 'ACCEPTED')
  assert.equal(order.mode, 'SOLO')
  const trip = tripPath(order.tripId)
  const before = await get(driver, trip)
  const stops = before.stops.filter(s => s.orderId === order.orderId)
  const start = stops.find(s => s.type === 'PICKUP')
  const end = stops.find(s => s.type === 'DROPOFF')
  assert.ok(start && end && start.sequence < end.sequence)
  const confirm = (who, stop, body, key) =>
    request(who, 'PUT', trip + '/stops/' + stop.sequence + '/confirmation', body, key)
  const input = (stop, action) => ({ action, point: stop.point, recordedAt: new Date().toISOString() })
  assert.equal((await confirm(other, start, input(start, 'ARRIVE'), randomUUID())).status, 403)
  assert.deepEqual(await get(driver, trip), before)
  assert.equal((await get(owner, path)).status, 'ACCEPTED')
  for (const [stop, action, orderState, stopState] of [
    [start, 'ARRIVE', 'DRIVER_ARRIVED', 'ARRIVED'],
    [start, 'PICK_UP', 'IN_PROGRESS', 'COMPLETED'],
    [end, 'DROP_OFF', 'AWAITING_PAYMENT', 'COMPLETED'],
  ]) {
    const key = randomUUID()
    const body = input(stop, action)
    await json(await confirm(driver, stop, body, key), 200)
    assert.equal((await get(owner, path)).status, orderState)
    const saved = await get(driver, trip)
    assert.equal(saved.stops.find(s => s.sequence === stop.sequence)?.status, stopState)
    if (action === 'PICK_UP') {
      await json(await confirm(driver, stop, body, key), 200)
      assert.deepEqual(await get(driver, trip), saved)
      assert.equal((await get(owner, path)).status, orderState)
    }
  }
})

test('YS-16 发起订单支付 · WP2 不同键并发只扣一次', async () => {
  const token = config('FUNDED_PASSENGER_TOKEN')
  const orderId = config('RACE_PAYABLE_ORDER_ID')
  const path = orderPath(orderId)
  const order = await get(token, path)
  assert.equal(order.status, 'AWAITING_PAYMENT')
  assert.equal(order.fareCents, 800)
  const before = await wallet(token)
  assert.equal(before.balanceCents, 2000)
  const pay = () => request(token, 'POST', path + '/payment', undefined, randomUUID())
  const responses = await Promise.all([pay(), pay()])
  const successes = responses.filter(r => r.status === 200)
  assert.ok(successes.length >= 1, '至少一笔支付成功')
  assert.ok(responses.every(r => r.status === 200 || r.status === 409))
  const operations = await Promise.all(successes.map(r => json(r, 200)))
  const operationId = id(operations[0].operationId)
  for (const op of operations) {
    assert.equal(op.operationId, operationId)
    assert.equal(op.orderId, orderId)
    assert.equal(op.type, 'PAYMENT')
  }
  assert.equal((await get(token, path)).status, 'COMPLETED')
  singlePosting(before, await wallet(token), -800, operationId)
})

test('YS-17 订单退款 · WP3 重放和再次退款只冲正一次', async () => {
  const admin = config('ADMIN_TOKEN')
  const token = config('REFUND_PASSENGER_TOKEN')
  const orderId = config('REFUND_PAID_ORDER_ID')
  const paymentId = config('REFUND_PAYMENT_OPERATION_ID')
  const path = '/api/ride/admin/orders/' + encodeURIComponent(orderId) + '/refunds'
  const order = await get(token, orderPath(orderId))
  assert.equal(order.status, 'COMPLETED')
  assert.equal(order.fareCents, 800)
  const before = await wallet(token)
  assert.equal(before.balanceCents, 1200)
  assert.ok(before.rows.some(row => row.operationId === paymentId && row.amountCents === -800))
  const body = { reason: '隔离订单全额退款验收' }
  const refund = key => request(admin, 'POST', path, body, key)
  const key = randomUUID()
  const first = await json(await refund(key), 201)
  assert.equal(first.type, 'REFUND')
  assert.equal(first.orderId, orderId)
  const refundId = id(first.operationId)
  assert.notEqual(refundId, paymentId)
  assert.deepEqual(await json(await refund(key), 201), first)
  assert.equal((await json(await refund(randomUUID()), 409)).code, 'REFUND_NOT_ALLOWED')
  singlePosting(before, await wallet(token), 800, refundId)
})
