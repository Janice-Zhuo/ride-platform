import assert from 'node:assert/strict'
import test from 'node:test'
import { createOperationsDemo } from './operations.js'

const cityPath = '/api/operations/cities'
const adminPath = '/api/operations/admin'

function setup() {
  const auditRecords = []
  const saved = new Map()
  function fail(status, code) {
    throw Object.assign(new Error(code), { status, code })
  }
  const request = createOperationsDemo({
    auditRecords,
    page(items) { return { items } },
    fail,
    audit(action, targetType, targetId) {
      auditRecords.unshift({ actorId: 'demo-admin', action, targetType, targetId,
        result: 'SUCCESS', occurredAt: new Date().toISOString() })
    },
    idempotent(scope, key, body, operation) {
      const id = scope + ':' + key
      const previous = saved.get(id)
      if (previous) {
        if (previous.body !== JSON.stringify(body)) fail(409, 'IDEMPOTENCY_CONFLICT')
        return previous.result
      }
      const result = operation()
      saved.set(id, { body: JSON.stringify(body), result })
      return result
    },
  })
  return request
}

test('opening a city changes both status filters and preserves pricing when the service is closed', () => {
  const request = setup()
  const city = request('GET', cityPath, { enabled: 'false' }).items[0]
  const path = `${adminPath}/cities/${city.cityId}`
  assert.deepEqual(request('PUT', path, {}, { name: city.name, enabled: true }),
    { ...city, enabled: true })
  assert.ok(request('GET', cityPath, { enabled: 'true' }).items.some((item) => item.cityId === city.cityId))

  const price = { baseFareCents: 800, perKmCents: 250, perMinuteCents: 30, minimumFareCents: 1000, poolDiscountBps: 8500 }
  const rulePath = `${path}/pricing/ECONOMY`
  assert.throws(() => request('PUT', rulePath, {}, { ...price, poolDiscountBps: 10001 }), { status: 400 })
  assert.throws(() => request('PUT', rulePath, {}, { ...price, perKmCents: -1 }), { status: 400 })
  assert.equal(request('PUT', rulePath, {}, price).version, 1)
  assert.equal(request('PUT', rulePath, {}, { ...price, perMinuteCents: 45 }).version, 2)
  request('PUT', path, {}, { name: city.name, enabled: false })
  assert.equal(request('GET', `${path}/pricing`).rules[0].perMinuteCents, 45)
})

test('guide edits preserve draft-only behavior and publish/offline state is reflected in filters', () => {
  const request = setup()
  const path = `${adminPath}/guides`
  const guide = request('POST', path, {}, { title: '演示指南', bodyMarkdown: '## 初稿' })
  assert.equal(guide.status, 'DRAFT')
  assert.equal(request('PUT', `${path}/${guide.guideId}`, {}, {
    cityId: '610100', title: '演示指南', bodyMarkdown: '## 已完成',
  }).bodyMarkdown, '## 已完成')
  const statusPath = `${path}/${guide.guideId}/status`
  assert.equal(request('PUT', statusPath, {}, { status: 'PUBLISHED' }).status, 'PUBLISHED')
  assert.throws(() => request('PUT', `${path}/${guide.guideId}`, {}, { title: '修改', bodyMarkdown: '正文' }),
    { status: 409, code: 'GUIDE_NOT_DRAFT' })
  request('PUT', statusPath, {}, { status: 'OFFLINE' })
  assert.equal(request('GET', path, { status: 'OFFLINE', cityId: '610100' }).items[0].guideId, guide.guideId)
})

test('incident resolution persists, replays by key, and appears in scoped audit results', () => {
  const request = setup()
  const path = `${adminPath}/incidents`
  const incident = request('GET', path, { status: 'OPEN' }).items[0]
  const resolution = `${path}/${incident.incidentId}/resolutions`
  assert.throws(() => request('POST', resolution, {}, { decision: 'RESOLVED', note: ' ' }, 'bad'), { status: 400 })
  const body = { decision: 'RESOLVED', note: '核对支付记录' }
  const result = request('POST', resolution, {}, body, 'first')
  assert.deepEqual(request('POST', resolution, {}, body, 'first'), result)
  assert.throws(() => request('POST', resolution, {}, body, 'second'),
    { status: 409, code: 'INCIDENT_ALREADY_RESOLVED' })
  assert.ok(request('GET', path, { status: 'RESOLVED' }).items.some((item) => item.incidentId === incident.incidentId))
  const audit = request('GET', `${adminPath}/audit-logs`, { action: 'INCIDENT_RESOLVE', targetId: incident.incidentId })
  assert.equal(audit.items.length, 1)
  assert.equal(audit.items[0].actorId, 'demo-admin')
  assert.equal(request('GET', `${adminPath}/audit-logs`, { from: '2099-01-01T00:00:00Z' }).items.length, 0)
})
