import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { actor, config, controls, error, id, orderPath, quoteInput, seed, singlePosting, tripPath, wallet } from './audit-support.mjs'

test('YS-07 获取订单详情 · RD2 上车前后取消边界', async () => {
  const s = seed('YS-07')
  const p = actor('RIDE', 'PASSENGER')
  for (const [orderId, initial] of [[s.arrived, 'DRIVER_ARRIVED'], [s.onboard, 'IN_PROGRESS']]) {
    const path = orderPath(orderId)
    const order = await p.get(path)
    assert.equal(order.mode, 'SOLO')
    assert.equal(order.status, initial)
    const trip = tripPath(order.tripId)
    const before = await p.get(trip)
    const response = p.call('PUT', path + '/cancellation', { reason: '验收取消' }, randomUUID())
    if (initial === 'DRIVER_ARRIVED') {
      assert.equal((await response).status, 200)
      assert.equal((await p.get(path)).status, 'CANCELLED')
    } else {
      await error(response, 409, 'CANCEL_NOT_ALLOWED')
      assert.equal((await p.get(path)).status, initial)
      assert.deepEqual(await p.get(trip), before)
    }
  }
})

test('YS-08 获取历史订单、订单详情 · RT1/RT2/RT4 拼车数据按角色可见', async () => {
  const s = seed('YS-08')
  const ids = [s.orderA, s.orderB].sort()
  const path = tripPath(s.tripId)
  for (const [role, mine, other] of [['PASSENGER', s.orderA, s.orderB], ['OTHER_PASSENGER', s.orderB, s.orderA]]) {
    const p = actor('RIDE', role)
    const own = (await p.list('/api/ride/orders')).map(o => o.orderId)
    assert.ok(own.includes(mine) && !own.includes(other))
    await error(p.call('GET', orderPath(other)), 403)
    const trip = await p.get(path)
    assert.equal(trip.tripId, s.tripId)
    assert.deepEqual([...new Set(trip.stops.map(x => x.orderId))], [mine])
  }
  const driverTrip = await actor('RIDE', 'DRIVER').get(path)
  assert.deepEqual([...new Set(driverTrip.stops.map(x => x.orderId))].sort(), ids)
  await error(actor('RIDE', 'OTHER_DRIVER').call('GET', path), 403)
  const admin = actor('RIDE', 'ADMIN')
  const adminPath = '/api/ride/admin/orders'
  assert.deepEqual((await admin.list(adminPath, { tripId: s.tripId })).map(o => o.orderId).sort(), ids)
  const result = await admin.get(adminPath + '/' + encodeURIComponent(s.orderA))
  assert.equal(result.order.orderId, s.orderA)
  assert.equal(result.trip.tripId, s.tripId)
  assert.ok(result.relatedOrderIds.includes(s.orderB))
})

test('YS-09 拼车匹配 · CP1 候选、全员确认、拒绝与超时', async () => {
  const s = seed('YS-09')
  const ctl = await controls('FindPoolMatch', 'poolSnapshot', 'poolReply', 'expireInvitation')
  const driver = actor('RIDE', 'DRIVER')
  // Every branch has separate orders/trips. poolSnapshot observes the real version,
  // ordered stops and available seats per segment, without mutating them.
  for (const variant of ['accept', 'capacity', 'reject', 'expire']) {
    const data = s[variant]
    const prior = await ctl.poolSnapshot(data.expectedTripId)
    const { match } = await ctl.FindPoolMatch(data.query)
    assert.equal(match?.tripId, data.expectedTripId, variant)
    if (variant === 'capacity') {
      assert.notEqual(match.tripId, s.shortTripId)
      continue
    }
    assert.deepEqual(await ctl.poolSnapshot(match.tripId), prior)
    if (variant === 'expire') await ctl.expireInvitation(data.query.orderId)
    else {
      await ctl.poolReply(data.query.orderId, 'PASSENGER', variant === 'reject' ? 'REJECT' : 'ACCEPT')
      assert.deepEqual(await ctl.poolSnapshot(match.tripId), prior)
      if (variant === 'accept') await ctl.poolReply(data.query.orderId, 'DRIVER', 'ACCEPT')
    }
    const after = await ctl.poolSnapshot(match.tripId)
    const order = await actor('RIDE', data.role).get(orderPath(data.query.orderId))
    if (variant !== 'accept') {
      assert.deepEqual(after, prior)
      assert.notEqual(order.tripId, match.tripId)
    } else {
      assert.equal(order.tripId, match.tripId)
      assert.deepEqual(after.seatsBySegment, data.expectedSeats)
      const trip = await driver.get(tripPath(match.tripId))
      assert.deepEqual(trip.stops.map(x => [x.orderId, x.type]), data.expectedStops)
    }
  }
})

test('YS-10 拼车加入行程 · CP2 AttachPoolOrder 同一版本最后一座', async () => {
  const s = seed('YS-10')
  const ctl = await controls('AttachPoolOrder', 'poolSnapshot')
  const prior = await ctl.poolSnapshot(s.tripId)
  assert.equal(prior.seatsBySegment[s.sharedSegment], 1)
  assert.equal(s.candidates.length, 2)
  assert.notEqual(s.candidates[0].orderId, s.candidates[1].orderId)
  const results = await Promise.allSettled(s.candidates.map(c => ctl.AttachPoolOrder({
    tripId: s.tripId, tripVersion: prior.version, orderId: c.orderId, stops: c.stops,
  })))
  const wins = results.filter(r => r.status === 'fulfilled').length
  assert.equal(wins, 1, '两笔已确认、版本有效的请求只有一笔取得余座')
  const after = await ctl.poolSnapshot(s.tripId)
  assert.equal(after.seatsBySegment[s.sharedSegment], 0)
  assert.ok(Object.values(after.seatsBySegment).every(n => Number.isInteger(n) && n >= 0))
  const trip = await actor('RIDE', 'DRIVER').get(tripPath(s.tripId))
  for (const [i, r] of results.entries()) {
    const c = s.candidates[i]
    const order = await actor('RIDE', c.role).get(orderPath(c.orderId))
    const attached = r.status === 'fulfilled'
    if (!attached) assert.equal(r.reason.code, 'POOL_MATCH_STALE')
    assert.equal(order.tripId === s.tripId, attached)
    assert.deepEqual(trip.stops.filter(x => x.orderId === c.orderId).map(x => x.type), attached ? ['PICKUP', 'DROPOFF'] : [])
  }
})

test('YS-11 取消一笔拼车后另一单独立送达支付 · RD2/RT3/WP2', async () => {
  const s = seed('YS-11')
  const a = actor('RIDE', s.roleA), b = actor('RIDE', s.roleB), d = actor('RIDE', 'DRIVER')
  const pathA = orderPath(s.orderA), pathB = orderPath(s.orderB)
  const aOrder = await a.get(pathA), bOrder = await b.get(pathB)
  assert.equal(aOrder.mode, 'POOL')
  assert.ok(['ACCEPTED', 'DRIVER_ARRIVED'].includes(aOrder.status))
  assert.equal(bOrder.status, 'IN_PROGRESS')
  assert.equal(aOrder.tripId, id(bOrder.tripId))
  const aToken = config(s.roleA + '_TOKEN'), bToken = config(s.roleB + '_TOKEN')
  const wa = await wallet(aToken), wb = await wallet(bToken)
  const trip = tripPath(bOrder.tripId)
  assert.ok((await d.get(trip)).stops.some(x => x.orderId === s.orderA && x.status !== 'COMPLETED'))
  await a.send('PUT', pathA + '/cancellation', {}, 200, randomUUID())
  assert.equal((await a.get(pathA)).status, 'CANCELLED')
  const left = await b.get(pathB)
  assert.equal(left.tripId, bOrder.tripId)
  assert.equal(left.status, 'IN_PROGRESS')
  const { stops } = await d.get(trip)
  assert.ok(!stops.some(x => x.orderId === s.orderA && x.status !== 'COMPLETED'))
  const end = stops.find(x => x.orderId === s.orderB && x.type === 'DROPOFF')
  await d.send('PUT', trip + '/stops/' + end.sequence + '/confirmation',
    { action: 'DROP_OFF', point: end.point, recordedAt: new Date().toISOString() }, 200, randomUUID())
  assert.equal((await b.get(pathB)).status, 'AWAITING_PAYMENT')
  const paid = await b.send('POST', pathB + '/payment', undefined, 200, randomUUID())
  assert.equal((await b.get(pathB)).status, 'COMPLETED')
  singlePosting(wb, await wallet(bToken), -bOrder.fareCents, id(paid.operationId))
  assert.deepEqual(await wallet(aToken), wa)
})

test('YS-12 预估价格与发起订单支付 · 两账号分摊与实扣一致', async () => {
  const s = seed('YS-12')
  assert.ok(['PER_PERSON', 'PER_ACCOUNT'].includes(s.approvedRule), '须在种子中指定已评审的唯一分摊口径')
  const amounts = s.approvedRule === 'PER_PERSON' ? [2200, 1100] : [1650, 1650]
  const ctl = await controls('completeSharedTrip')
  const orders = []
  for (const [i, role] of [s.roleA, s.roleB].entries()) {
    const p = actor('RIDE', role)
    const { options } = await p.send('POST', '/api/ride/quotes', quoteInput(s.cityId, ['POOL'], 2 - i))
    const quote = options.find(q => q.mode === 'POOL')
    assert.equal(quote?.estimatedFareCents, amounts[i])
    const order = await p.send('POST', '/api/ride/orders', { quoteId: id(quote.quoteId) }, 201, randomUUID())
    orders.push({ p, token: config(role + '_TOKEN'), path: orderPath(order.orderId), id: order.orderId })
  }
  await ctl.completeSharedTrip(orders.map(x => x.id))
  let tripId
  for (const [i, row] of orders.entries()) {
    const order = await row.p.get(row.path)
    if (i === 0) tripId = id(order.tripId)
    assert.equal(order.tripId, tripId)
    assert.equal(order.status, 'AWAITING_PAYMENT')
    assert.equal(order.fareCents, amounts[i])
    const before = await wallet(row.token)
    const paid = await row.p.send('POST', row.path + '/payment', undefined, 200, randomUUID())
    singlePosting(before, await wallet(row.token), -amounts[i], id(paid.operationId))
    assert.equal((await row.p.get(row.path)).status, 'COMPLETED')
  }
})
