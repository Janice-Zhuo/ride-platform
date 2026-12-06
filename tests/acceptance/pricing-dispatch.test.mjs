import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { actor, controls, error, id, orderPath, quoteInput, seed, segment, until } from './audit-support.mjs'

test('YS-01 获取城市列表、修改开城价格规则 · OP1–OP5/MQ2', async () => {
  const s = seed('YS-01')
  const ops = actor('OPERATIONS', 'ADMIN')
  const app = actor('OPERATIONS', 'PASSENGER')
  const rules = actor('OPERATIONS', 'SERVICE')
  const ride = actor('RIDE', 'PASSENGER')
  const city = '/api/operations/admin/cities/' + segment(s.cityId)
  const rule = city + '/pricing/ECONOMY'
  const internal = '/internal/operations/cities/' + segment(s.cityId) + '/pricing/ECONOMY'
  const cities = () => app.list('/api/operations/cities')
  const initialCity = (await cities()).find(row => row.cityId === s.cityId)
  assert.equal(initialCity?.enabled, true)
  const original = await rules.get(internal)
  const fields = ['baseFareCents', 'perKmCents', 'perMinuteCents', 'minimumFareCents', 'poolDiscountBps']
  const prices = Object.fromEntries(fields.map(k => [k, original[k]]))
  const toggle = enabled => ops.send('PUT', city, { name: initialCity.name, enabled })
  const quote = quoteInput(s.cityId)
  try {
    await toggle(false)
    assert.ok(!(await cities()).some(row => row.cityId === s.cityId))
    await error(rules.call('GET', internal), 409, 'CITY_DISABLED')
    const denied = await ride.call('POST', '/api/ride/quotes', quote)
    assert.ok([400, 403, 409, 422].includes(denied.status), '已关城时应拒绝报价')
    await toggle(true)
    assert.ok((await cities()).some(row => row.cityId === s.cityId))
    const update = { ...prices, perKmCents: s.newPerKmCents }
    assert.notEqual(update.perKmCents, prices.perKmCents)
    const saved = await ops.send('PUT', rule, update)
    assert.ok(Number.isInteger(saved.version) && saved.version > original.version)
    const current = () => ops.get(city + '/pricing').then(r => r.rules.find(x => x.vehicleType === 'ECONOMY'))
    assert.deepEqual(await current(), saved)
    assert.deepEqual(await rules.get(internal), saved)
    const { options } = await ride.send('POST', '/api/ride/quotes', quote)
    const solo = options.find(q => q.mode === 'SOLO')
    assert.equal(solo.pricingVersion, saved.version)
    assert.equal(solo.estimatedFareCents, s.expectedSoloCents)
    for (const bad of [{ baseFareCents: -1 }, { poolDiscountBps: 10001 }]) {
      await error(ops.call('PUT', rule, { ...update, ...bad }), 400)
      assert.deepEqual(await current(), saved)
    }
  } finally {
    await toggle(true)
    const now = await rules.get(internal)
    if (fields.some(k => now[k] !== prices[k])) await ops.send('PUT', rule, prices)
  }
})

test('YS-02 获取距离、预估价格和时间 · MQ1/MQ2 固定路线与超时', async () => {
  const s = seed('YS-02')
  const ride = actor('RIDE', 'PASSENGER')
  async function search(place) {
    const results = await ride.list('/api/ride/places', { cityId: s.cityId, keyword: place.keyword })
    const match = results.find(row => row.placeId === place.placeId)
    assert.deepEqual(match?.point, place.point)
    return match.point
  }
  const input = { ...quoteInput(s.cityId, ['SOLO', 'POOL'], 2),
    pickup: await search(s.origin), dropoff: await search(s.destination) }
  const { options } = await ride.send('POST', '/api/ride/quotes', input)
  assert.deepEqual(options.map(q => q.mode).sort(), ['POOL', 'SOLO'])
  for (const q of options) {
    assert.equal(q.seatCount, 2)
    assert.equal(q.vehicleType, 'ECONOMY')
    assert.equal(q.route.distanceMeters, s.distanceMeters)
    assert.equal(q.route.durationSeconds, s.durationSeconds)
    assert.equal(q.pricingVersion, s.pricingVersion)
    assert.equal(q.estimatedFareCents, s.fareCents[q.mode])
  }
  await error(ride.call('POST', '/api/ride/quotes', { ...input, dropoff: s.timeoutPoint }), 504, 'MAP_TIMEOUT')
})

test('YS-02 PlanRoute 将三个停靠点按原顺序提交给地图', async () => {
  const s = seed('YS-02')
  const map = await controls('PlanRoute', 'capturedWaypoints')
  const input = { cityId: s.cityId, waypoints: [s.origin.point, s.via, s.destination.point] }
  const runId = randomUUID()
  await map.PlanRoute(input, runId)
  assert.deepEqual(await map.capturedWaypoints(runId), input.waypoints)
})

test('YS-05 生成订单并呼叫司机 · RD3–RD6 拒单、任务重试和截止时间', async () => {
  const s = seed('YS-05')
  const ctl = await controls('StartDispatch', 'ExpireOffer', 'advanceClock', 'dispatchFailureReason')
  const drivers = [actor('RIDE', 'DRIVER'), actor('RIDE', 'OTHER_DRIVER')]
  const passenger = actor('RIDE', 'PASSENGER')
  const path = orderPath(s.orderId)
  const tasks = { orderId: s.orderId, deadlineAt: s.deadlineAt }
  const offers = async driver => (await driver.list('/api/ride/driver/offers')).filter(o => o.orderId === s.orderId)
  assert.equal((await passenger.get(path)).status, 'MATCHING')
  await ctl.StartDispatch(tasks)
  await ctl.StartDispatch(tasks)
  const [first] = await until(() => offers(drivers[0]), rows => rows.length > 0, '首位司机未收到派单')
  assert.equal((await offers(drivers[0])).length, 1)
  await drivers[0].send('PUT', path + '/rejection', { offerId: id(first.offerId) }, 204, randomUUID())
  const next = await until(() => offers(drivers[1]), rows => rows.length > 0, '拒单后未转派')
  assert.equal(next.length, 1)
  const expire = { offerId: id(next[0].offerId), expectedExpiresAt: next[0].expiresAt }
  await ctl.advanceClock(s.afterDeadline)
  await ctl.ExpireOffer(expire)
  await ctl.ExpireOffer(expire)
  const failed = await until(() => passenger.get(path), o => o.status === 'MATCH_FAILED', '截止后订单未结束匹配')
  assert.ok(!failed.driverId)
  assert.equal(await ctl.dispatchFailureReason(s.orderId), 'MATCH_TIMEOUT')
  await error(drivers[1].call('POST', path + '/acceptance', { offerId: expire.offerId }, randomUUID()), 409, 'OFFER_NOT_AVAILABLE')
})
