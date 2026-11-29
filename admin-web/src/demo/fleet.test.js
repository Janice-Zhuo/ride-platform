import assert from 'node:assert/strict'
import test from 'node:test'
import { createFleetDemo } from './fleet.js'

function setup() {
  const records = []
  const run = createFleetDemo({
    page(items, query) {
      const offset = Number(query.cursor || 0)
      const limit = Number(query.limit || 20)
      const nextCursor = offset + limit
      return { items: items.slice(offset, nextCursor), nextCursor: nextCursor < items.length ? String(nextCursor) : undefined }
    },
    fail(status, code) {
      throw Object.assign(new Error(code), { status, code })
    },
    audit(...args) {
      records.push(args)
    },
  })
  return { run, records }
}

test('driver rejection requires a reason and can only be applied to the current pending application', () => {
  const { run, records } = setup()
  const application = run('GET', '/api/fleet/admin/drivers', { status: 'PENDING', limit: 1 }).items[0]
  const path = `/api/fleet/admin/drivers/${application.driverId}/audit`
  const body = { applicationId: application.applicationId, decision: 'REJECTED' }
  assert.throws(() => run('PUT', path, {}, body), { status: 400, code: 'INVALID_REQUEST' })
  assert.throws(() => run('PUT', path, {}, { ...body, applicationId: 'old', reason: '证件不清晰' }),
    { status: 409, code: 'APPLICATION_NOT_PENDING' })
  assert.equal(run('PUT', path, {}, { ...body, reason: '证件不清晰' }).reason, '证件不清晰')
  assert.throws(() => run('PUT', path, {}, { ...body, reason: '重复审核' }),
    { status: 409, code: 'APPLICATION_NOT_PENDING' })
  assert.equal(records.length, 1)
})

test('vehicle editing preserves the binding and rejects duplicate plates', () => {
  const { run } = setup()
  const changes = { plateNo: '陕A·DE299', vehicleType: 'COMFORT', seatCount: 6, enabled: false }
  const edited = run('PUT', '/api/fleet/admin/vehicles/501', {}, changes)
  assert.deepEqual(edited, { ...changes, vehicleId: '501', driverId: '102' })
  assert.throws(() => run('POST', '/api/fleet/admin/vehicles', {}, changes), { status: 409, code: 'PLATE_EXISTS' })
})

test('vehicle binding is idempotent and a conflicting request preserves the original driver', () => {
  const { run, records } = setup()
  const bind = '/dev-api/driver-car/bind'
  const unbind = '/dev-api/driver-car/unbind'
  const pair = { driverId: '106', vehicleId: '502' }
  const otherPair = { ...pair, driverId: '101' }
  assert.deepEqual(run('PUT', bind, {}, pair), pair)
  assert.deepEqual(run('PUT', bind, {}, pair), pair)
  assert.throws(() => run('PUT', bind, {}, otherPair), { status: 409, code: 'VEHICLE_ALREADY_BOUND' })
  assert.throws(() => run('PUT', unbind, {}, otherPair), { status: 409, code: 'VEHICLE_BINDING_MISMATCH' })
  const filter = { unboundOnly: true, plateNo: 'DE202' }
  assert.deepEqual(run('GET', '/api/fleet/admin/vehicles', filter).items, [])
  assert.equal(run('PUT', unbind, {}, pair), null)
  assert.equal(run('GET', '/api/fleet/admin/vehicles', filter).items[0].vehicleId, '502')
  assert.deepEqual(records.map(item => item[0]), ['VEHICLE_BIND', 'VEHICLE_UNBIND'])
})
