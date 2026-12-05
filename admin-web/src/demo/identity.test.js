import { strict as assert } from 'node:assert'
import test from 'node:test'
import { ApiError } from '../api/http.js'
import { canAccess } from '../auth/session.js'
import { createIdentityDemo } from './identity.js'

function identity() {
  return createIdentityDemo((status, code, message) => { throw new ApiError(status, code, message) })
}

test('admin login grants only the account permissions and its session can be revoked', async () => {
  const { handle, principal } = identity()
  const email = 'fleet@demo.test'
  const { challengeId } = await handle('POST', '/api/identity/email-codes', { email, purpose: 'LOGIN' })
  const body = { email, challengeId, code: '246810', role: 'ADMIN' }
  const session = await handle('POST', '/api/identity/sessions', body)
  assert.ok(canAccess(session, 'admin:fleet'))
  assert.equal(canAccess(session, 'admin:orders'), false)
  assert.deepEqual(principal(session.accessToken), session.profile)
  await assert.rejects(handle('POST', '/api/identity/sessions', body), { code: 'CODE_USED' })
  assert.equal(await handle('DELETE', '/api/identity/sessions/current', undefined, session.accessToken), null)
  assert.throws(() => principal(session.accessToken), { status: 401 })
})

test('invalid codes and passenger accounts cannot enter the admin shell', async () => {
  const { handle } = identity()
  const email = 'passenger@demo.test'
  const { challengeId } = await handle('POST', '/api/identity/email-codes', { email, purpose: 'LOGIN' })
  const body = { email, challengeId, role: 'ADMIN' }
  await assert.rejects(handle('POST', '/api/identity/sessions', { ...body, code: '000000' }), { code: 'CODE_INVALID' })
  await assert.rejects(handle('POST', '/api/identity/sessions', { ...body, code: '246810' }), { status: 403 })
  assert.equal(canAccess(null, 'admin:fleet'), false)
})

test('password login accepts a demo admin account and rejects the wrong password', async () => {
  const { handle } = identity()
  const body = { email: ' Admin@demo.test ', password: 'RideDemo123!', role: 'ADMIN' }
  await assert.rejects(handle('POST', '/api/identity/sessions', { ...body, password: 'incorrect-password' }),
    { status: 401, code: 'INVALID_CREDENTIALS' })
  const session = await handle('POST', '/api/identity/sessions', body)
  assert.equal(session.profile.email, 'admin@demo.test')
  assert.ok(canAccess(session, 'admin:operations'))
  await assert.rejects(handle('POST', '/api/identity/sessions', { ...body, email: 'passenger@demo.test' }), { status: 401 })
})

test('registration requires an eligible email and validates a purpose-scoped one-time challenge', async () => {
  const { handle } = identity()
  const email = 'register@demo.test'
  const codes = '/api/identity/email-codes'
  const registrations = '/api/identity/admin/registrations'
  await assert.rejects(handle('POST', codes, { email: 'outsider@example.test', purpose: 'REGISTER' }),
    { status: 403, code: 'REGISTRATION_NOT_ALLOWED' })
  await assert.rejects(handle('POST', codes, { email: 'admin@demo.test', purpose: 'REGISTER' }),
    { status: 409, code: 'ACCOUNT_EXISTS' })
  const login = await handle('POST', codes, { email, purpose: 'LOGIN' })
  const registration = await handle('POST', codes, { email, purpose: 'REGISTER' })
  const body = { email, challengeId: registration.challengeId, code: '246810', password: 'LocalTest123!' }
  await assert.rejects(handle('POST', registrations, { ...body, challengeId: login.challengeId }), { code: 'CODE_INVALID' })
  await assert.rejects(handle('POST', registrations, { ...body, password: 'short' }), { code: 'INVALID_REQUEST' })
  await assert.rejects(handle('POST', registrations, { ...body, password: 'x'.repeat(129) }), { code: 'INVALID_REQUEST' })
  await assert.rejects(handle('POST', '/api/identity/sessions', {
    email, challengeId: registration.challengeId, code: '246810', role: 'ADMIN',
  }), { code: 'CODE_INVALID' })
  const profile = await handle('POST', registrations, { ...body, roles: ['PASSENGER'], permissions: ['unexpected'] })
  assert.equal(profile.email, email)
  assert.deepEqual(profile.roles, ['ADMIN'])
  assert.ok(!profile.permissions.includes('unexpected'))
  assert.equal('password' in profile, false)
  await assert.rejects(handle('POST', registrations, body), { code: 'CODE_USED' })
  await assert.rejects(handle('POST', codes, { email, purpose: 'REGISTER' }), { code: 'ACCOUNT_EXISTS' })
  const session = await handle('POST', '/api/identity/sessions', { email, password: body.password, role: 'ADMIN' })
  assert.deepEqual(session.profile, profile)
  await assert.rejects(handle('POST', '/api/identity/sessions', { email, password: 'RideDemo123!', role: 'ADMIN' }),
    { status: 401, code: 'INVALID_CREDENTIALS' })
})

test('two concurrent requests cannot reuse the same registration code', async () => {
  const { handle } = identity()
  const email = 'register@demo.test'
  const { challengeId } = await handle('POST', '/api/identity/email-codes', { email, purpose: 'REGISTER' })
  const body = { email, challengeId, code: '246810', password: 'LocalTest123!' }
  const results = await Promise.allSettled([
    handle('POST', '/api/identity/admin/registrations', body),
    handle('POST', '/api/identity/admin/registrations', body),
  ])
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1)
  assert.equal(results.find((result) => result.status === 'rejected').reason.code, 'CODE_USED')
})
