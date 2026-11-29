import { strict as assert } from 'node:assert'
import test from 'node:test'
import { ApiError } from '../api/http.js'
import { canAccess } from '../auth/session.js'
import { createIdentityDemo } from './identity.js'

function identity() {
  return createIdentityDemo((status, code, message) => { throw new ApiError(status, code, message) })
}

test('admin login grants only the account permissions and its session can be revoked', () => {
  const { handle, principal } = identity()
  const email = 'fleet@demo.test'
  const { challengeId } = handle('POST', '/api/identity/email-codes', { email, purpose: 'LOGIN' })
  const body = { email, challengeId, code: '246810', role: 'ADMIN' }
  const session = handle('POST', '/api/identity/sessions', body)
  assert.ok(canAccess(session, 'admin:fleet'))
  assert.equal(canAccess(session, 'admin:orders'), false)
  assert.deepEqual(principal(session.accessToken), session.profile)
  assert.throws(() => handle('POST', '/api/identity/sessions', body), { code: 'CODE_USED' })
  assert.equal(handle('DELETE', '/api/identity/sessions/current', undefined, session.accessToken), null)
  assert.throws(() => principal(session.accessToken), { status: 401 })
})

test('invalid codes and passenger accounts cannot enter the admin shell', () => {
  const { handle } = identity()
  const email = 'passenger@demo.test'
  const { challengeId } = handle('POST', '/api/identity/email-codes', { email, purpose: 'LOGIN' })
  const body = { email, challengeId, role: 'ADMIN' }
  assert.throws(() => handle('POST', '/api/identity/sessions', { ...body, code: '000000' }), { code: 'CODE_INVALID' })
  assert.throws(() => handle('POST', '/api/identity/sessions', { ...body, code: '246810' }), { status: 403 })
  assert.equal(canAccess(null, 'admin:fleet'), false)
})
