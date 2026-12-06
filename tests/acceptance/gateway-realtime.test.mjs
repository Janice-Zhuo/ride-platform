import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { actor, client, config, error, id, json, orderPath, seed, segment, singlePosting, tripPath, until, wallet } from './audit-support.mjs'
import { startGatewayProbe } from './gateway-probe.mjs'
import { envelope, observe, publish } from './audit-events.mjs'

test('YS-22 网关透传与旧路径 · 本地网关 JAR 对记录型下游', async t => {
  const probe = await startGatewayProbe()
  t.after(probe.close)
  const token = 'Bearer acceptance-probe'
  async function forward(method, path, body, expected) {
    const rid = randomUUID(), key = randomUUID()
    const headers = { Authorization: token, 'X-Request-Id': rid, 'Idempotency-Key': key }
    if (body) headers['content-type'] = 'application/json'
    const r = await fetch(new URL(path, probe.url), { method, headers, body: JSON.stringify(body),
      redirect: 'error', signal: AbortSignal.timeout(8000) })
    assert.equal(r.status, expected, method + ' ' + path)
    const seen = probe.seen.get(rid)
    if (expected === 404) { assert.equal(seen, undefined); return }
    assert.ok(seen, '未找到携带原请求 ID 的下游请求')
    assert.equal(seen.method, method)
    assert.equal(seen.path, path)
    assert.equal(seen.headers.authorization, token)
    assert.equal(seen.headers['idempotency-key'], key)
    if (body) assert.deepEqual(seen.body, body)
    if (expected === 204) assert.equal(await r.text(), '')
    else assert.deepEqual(await json(r, expected), body ?? {})
  }
  await t.test('查询参数、认证、幂等键与请求 ID', () => forward('GET', '/api/ride/orders?limit=1&status=COMPLETED', undefined, 200))
  await t.test('未登记旧路径', () => forward('GET', '/dev-api/unregistered-acceptance-path', undefined, 404))
  await t.test('内网路由不转发', () => forward('POST', '/internal/fleet/dispatch-candidates/search', {}, 404))
  const pair = { driverId: 'probe-driver', vehicleId: 'probe-car' }
  await t.test('绑定司机车辆', () => forward('PUT', '/dev-api/driver-car/bind', pair, 200))
  await t.test('解绑司机车辆', () => forward('PUT', '/dev-api/driver-car/unbind', pair, 204))
})

test('YS-22 发起订单支付 · 经网关重试及依赖故障', async () => {
  const s = seed('YS-22'), p = actor('GATEWAY', s.role)
  const token = config(s.role + '_TOKEN')
  const unavailable = client('GATEWAY_UNAVAILABLE', token)
  const timeout = client('GATEWAY_TIMEOUT', token)
  const path = orderPath(s.orderId)
  const order = await p.get(path)
  assert.equal(order.status, 'AWAITING_PAYMENT')
  const before = await wallet(token)
  const key = randomUUID()
  const first = await p.send('POST', path + '/payment', undefined, 200, key)
  assert.deepEqual(await p.send('POST', path + '/payment', undefined, 200, key), first)
  singlePosting(before, await wallet(token), -order.fareCents, id(first.operationId))
  await error(unavailable.call('GET', path), 503, 'SERVICE_UNAVAILABLE')
  await error(timeout.call('GET', path), 504, 'UPSTREAM_TIMEOUT')
})

async function subscribe(token, cursor) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)
  let response
  try {
    const headers = { Authorization: 'Bearer ' + token, Accept: 'text/event-stream' }
    if (cursor) headers['Last-Event-ID'] = cursor
    response = await fetch(new URL('/api/realtime/events', config('GATEWAY_URL')), { headers, signal: controller.signal })
    assert.equal(response.status, 200)
    assert.match(response.headers.get('content-type') || '', /^text\/event-stream\b/i)
  } catch (err) { controller.abort(); throw err }
  finally { clearTimeout(timer) }
  const events = []
  let stopped
  const pump = (async () => {
    let buffer = ''
    let frame = { data: [] }
    for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
      buffer += chunk
      let nl
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).replace(/\r$/, '')
        buffer = buffer.slice(nl + 1)
        if (line === '') {
          if (frame.data.length) {
            const raw = frame.data.join('\n')
            events.push({ id: frame.id, event: frame.event, data: raw ? JSON.parse(raw) : null })
          }
          frame = { data: [] }
        } else {
          const colon = line.indexOf(':')
          const field = colon < 0 ? line : line.slice(0, colon)
          const value = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '')
          if (field === 'data') frame.data.push(value)
          if (field === 'id' || field === 'event') frame[field] = value
        }
      }
    }
    stopped = new Error('SSE 连接提前结束')
  })().catch(err => { stopped = err })
  return {
    events,
    alive() { if (stopped) throw stopped },
    wait(match) {
      return until(() => {
        const found = events.find(match)
        if (!found && stopped) throw stopped
        return found
      }, Boolean, '未收到目标 SSE 事件')
    },
    async close() { controller.abort(); await pump },
  }
}

test('YS-23 建立服务器事件推送 · RE1–RE4 账号隔离、去重、游标恢复和离线定位', async t => {
  const s = seed('YS-23')
  const a = config(s.roleA + '_TOKEN'), b = config(s.roleB + '_TOKEN')
  const activePath = '/internal/ride/drivers/' + segment(s.driverId) + '/active-trips'
  await error(client('RIDE').call('GET', activePath), 401)
  const active = await actor('RIDE', 'SERVICE').get(activePath)
  assert.deepEqual(active.items.map(x => [x.tripId, x.orderId, x.passengerId]), [[s.tripId, s.orderId, s.passengerId]])
  const sa = await subscribe(a)
  t.after(() => sa.close())
  const sb = await subscribe(b)
  t.after(() => sb.close())
  const message = status => envelope(s.orderEventType, {
    orderId: s.orderId, tripId: s.tripId, status, recipientAccountIds: [s.passengerId],
  })
  const related = f => f.data?.orderId === s.orderId
  const initial = message('ACCEPTED'), missed = message('DRIVER_ARRIVED')
  const send = msgs => publish('ride.order.events.v1', s.orderId, msgs)
  await send([initial])
  const seen = await sa.wait(f => related(f) && f.data.status === 'ACCEPTED')
  await sa.close()
  await send([missed, missed])
  const replay = await subscribe(a, id(seen.id))
  t.after(() => replay.close())
  const matches = f => related(f) && f.data.status === 'DRIVER_ARRIVED'
  const received = await replay.wait(matches)
  assert.ok(!Object.hasOwn(received.data, 'recipientAccountIds'))
  await observe(async () => {
    replay.alive(); sb.alive()
    assert.equal(replay.events.filter(matches).length, 1)
    assert.ok(!sb.events.some(related))
  })
  const expired = await subscribe(a, s.expiredCursor)
  t.after(() => expired.close())
  await expired.wait(f => f.event === 'RESYNC_REQUIRED' || f.data?.code === 'RESYNC_REQUIRED')
  const app = client('GATEWAY', a)
  assert.equal((await app.get(orderPath(s.orderId))).tripId, s.tripId)
  assert.equal((await app.get(tripPath(s.tripId))).tripId, s.tripId)
  await actor('FLEET', s.driverRole).send('PUT', '/api/fleet/drivers/me/availability', { online: false })
  const recordedAt = new Date().toISOString()
  const location = envelope(s.locationEventType, { driverId: s.driverId, point: s.point, recordedAt })
  await publish('fleet.driver-location.v1', s.driverId, [location])
  await observe(async () => {
    replay.alive(); sb.alive()
    for (const stream of [replay, sb]) assert.ok(!stream.events.some(f => f.data?.recordedAt === recordedAt))
  })
})
