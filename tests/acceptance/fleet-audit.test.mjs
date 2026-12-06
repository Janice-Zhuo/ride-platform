import assert from 'node:assert/strict'
import { test } from 'node:test'
import { actor, auditRows, error, id, json, seed, segment, until } from './audit-support.mjs'
import { envelope, observe, publish } from './audit-events.mjs'

const vehicles = '/api/fleet/admin/vehicles'
const availability = '/api/fleet/drivers/me/availability'
const binding = '/dev-api/driver-car/bind'

test('YS-19 上传驾驶证、审核司机、绑定车辆、设置出车状态 · FR/FV/FA', async () => {
  const s = seed('YS-19')
  const d = actor('FLEET', s.role), a = actor('FLEET', 'ADMIN')
  const ops = actor('OPERATIONS', 'ADMIN')
  const applications = '/api/fleet/drivers/applications'
  const review = '/api/fleet/admin/drivers/' + segment(s.driverId) + '/audit'
  const audit = (applicationId, decision) => ({
    applicationId, decision, ...(decision === 'REJECTED' ? { reason: '测试证件图片需重传' } : {}),
  })
  const logs = () => auditRows(ops, s.auditFilter)
  const original = (await logs()).filter(r => r.result === 'SUCCESS').length
  await error(d.call('GET', '/api/fleet/drivers/me/application'), 404)
  await error(d.call('PUT', availability, { online: true }), 409, 'DRIVER_NOT_ELIGIBLE')
  const first = await d.send('POST', applications, s.application, 201)
  assert.equal(first.status, 'PENDING')
  await error(d.call('POST', applications, s.application), 409, 'APPLICATION_PENDING')
  assert.ok((await a.list('/api/fleet/admin/drivers', { status: 'PENDING' })).some(r => r.applicationId === first.applicationId))
  const rejected = await a.send('PUT', review, audit(id(first.applicationId), 'REJECTED'))
  assert.equal(rejected.status, 'REJECTED')
  const next = await d.send('POST', applications, s.application, 201)
  assert.notEqual(next.applicationId, first.applicationId)
  await error(a.call('PUT', review, audit(first.applicationId, 'APPROVED')), 409, 'APPLICATION_NOT_PENDING')
  assert.equal((await d.get('/api/fleet/drivers/me/application')).applicationId, next.applicationId)
  assert.equal((await a.send('PUT', review, audit(id(next.applicationId), 'APPROVED'))).status, 'APPROVED')
  await error(d.call('PUT', availability, { online: true }), 409, 'DRIVER_NOT_ELIGIBLE')
  await a.send('PUT', binding, { driverId: s.driverId, vehicleId: s.vehicleId })
  await d.send('PUT', availability, { online: true })
  assert.equal((await d.get(availability)).online, true)
  await until(logs, rows => rows.filter(r => r.result === 'SUCCESS').length >= original + 2, '缺少两次审核审计')
})

test('YS-20 新增/修改车辆、获取未绑定列表、绑定/解绑 · FV1–FV4', async () => {
  const s = seed('YS-20'), a = actor('FLEET', 'ADMIN')
  const input = { plateNo: s.plateNo, vehicleType: 'ECONOMY', seatCount: 3, enabled: true }
  const newCar = await a.send('POST', vehicles, input, 201)
  const vehicleId = id(newCar.vehicleId)
  await a.send('PUT', vehicles + '/' + segment(vehicleId), { ...input, seatCount: 4 })
  const find = unboundOnly => a.list(vehicles, { plateNo: s.plateNo, unboundOnly: String(unboundOnly) })
  const [changed] = await find(true)
  assert.equal(changed?.vehicleId, vehicleId)
  assert.equal(changed.seatCount, 4)
  await error(a.call('POST', vehicles, input), 409, 'PLATE_EXISTS')
  assert.equal(s.drivers.length, 2)
  assert.notEqual(...s.drivers)
  const results = await Promise.all(s.drivers.map(driverId => a.call('PUT', binding, { driverId, vehicleId })))
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409])
  const win = results.findIndex(r => r.status === 200)
  assert.equal((await json(results[win], 200)).driverId, s.drivers[win])
  await error(results[1 - win], 409, 'VEHICLE_ALREADY_BOUND')
  assert.deepEqual(await find(true), [])
  assert.equal((await find(false))[0].driverId, s.drivers[win])
  await a.send('PUT', '/dev-api/driver-car/unbind', { driverId: s.drivers[win], vehicleId }, 204)
  assert.ok((await find(true)).some(v => v.vehicleId === vehicleId))
})

test('YS-21 上报位置、获取接单状态 · FA1–FA5 旧位置与乱序忙闲事件', async () => {
  const s = seed('YS-21')
  const d = actor('FLEET', s.role), svc = actor('FLEET', 'SERVICE')
  const location = '/api/fleet/drivers/me/location'
  const search = async () => (await svc.send('POST', '/internal/fleet/dispatch-candidates/search', s.query)).candidates
  const locate = (point, time) => d.send('PUT', location, { point, recordedAt: time }, 204)
  const available = rows => rows.some(r => r.driverId === s.driverId)
  const event = (busy, occupancyVersion) => publish('ride.driver-occupancy.v1', s.driverId,
    [envelope(s.eventType, { driverId: s.driverId, busy, occupancyVersion })])
  await d.send('PUT', availability, { online: true })
  const now = Date.now()
  await locate(s.query.pickup, new Date(now).toISOString())
  await locate(s.oldPoint, new Date(now - 10000).toISOString())
  const candidates = await until(search, available, '司机未进入候选')
  const own = candidates.find(r => r.driverId === s.driverId)
  assert.ok(own.distanceMeters >= 0 && own.distanceMeters <= 1)
  const equal = candidates.filter(r => s.equidistant.includes(r.driverId))
  assert.deepEqual(equal.map(x => x.driverId), [...s.equidistant].sort())
  assert.equal(equal.length, 2)
  assert.equal(equal[0].distanceMeters, equal[1].distanceMeters)
  await event(true, s.baseVersion + 2)
  await until(search, rows => !available(rows), '忙碌司机仍在候选')
  await event(false, s.baseVersion + 1)
  await observe(async () => assert.ok(!available(await search()), '旧版本恢复了司机'))
  await event(false, s.baseVersion + 3)
  await until(search, available, '新版空闲事件未生效')
  await d.send('PUT', availability, { online: false })
  await until(search, rows => !available(rows), '下线后仍在候选')
  await error(d.call('PUT', location, { point: s.query.pickup, recordedAt: new Date().toISOString() }), 409, 'DRIVER_OFFLINE')
})
