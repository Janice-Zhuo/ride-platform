import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

// Point CONTRACT_RIDE_URL at an isolated ride service. Amounts are integer cents.
export function config(name) {
  const value = process.env['CONTRACT_' + name]?.trim()
  assert.ok(value, '缺少测试配置 CONTRACT_' + name)
  return value
}

export async function request(token, method, path, body, key, base = 'RIDE_URL', extraHeaders = {}) {
  const headers = { ...extraHeaders }
  if (token) headers.authorization = 'Bearer ' + token
  if (body !== undefined) headers['content-type'] = 'application/json'
  if (key) headers['Idempotency-Key'] = key
  return fetch(new URL(path, config(base)), {
    method, headers, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(8000),
  })
}

export async function json(response, expected) {
  assert.equal(response.status, expected, response.url)
  assert.match(response.headers.get('content-type') ?? '', /^application\/json(?:\s*;|$)/i)
  return response.json()
}

export async function get(token, path, base = 'RIDE_URL') {
  return json(await request(token, 'GET', path, undefined, undefined, base), 200)
}

export async function list(token, path, base = 'RIDE_URL', filters = {}, field = null) {
  const result = []
  const cursors = new Set()
  let cursor
  do {
    const query = new URLSearchParams({ ...filters, limit: '100' })
    if (cursor) query.set('cursor', cursor)
    const payload = await get(token, path + '?' + query, base)
    const page = field ? payload[field] : payload
    assert.ok(Array.isArray(page.items), path + ' 应返回 items 数组')
    result.push(...page.items)
    cursor = page.nextCursor
    assert.ok(!cursor || !cursors.has(cursor), '分页游标重复')
    cursors.add(cursor)
  } while (cursor)
  return result
}

export function id(value) {
  assert.ok(typeof value === 'string' && value.trim(), '应返回非空字符串 ID')
  return value
}

export const orders = '/api/ride/orders'
export const entries = '/api/ride/wallet/entries'
export const pickup = { latitude: 34.25, longitude: 108.95 }
export const dropoff = { latitude: 34.27, longitude: 108.98 }
export const orderPath = orderId => orders + '/' + encodeURIComponent(id(orderId))
export const tripPath = tripId => '/api/ride/trips/' + encodeURIComponent(id(tripId))
export const orderIds = rows => rows.map(row => id(row.orderId)).sort()

export async function wallet(token) {
  const { balanceCents } = await get(token, '/api/ride/wallet')
  assert.ok(Number.isSafeInteger(balanceCents))
  const rows = await list(token, entries)
  return { balanceCents, rows }
}

export function singlePosting(before, after, amount, operationId) {
  assert.equal(after.balanceCents, before.balanceCents + amount)
  const byId = new Map(after.rows.map(row => [id(row.entryId), row]))
  assert.equal(byId.size, after.rows.length)
  for (const row of before.rows) {
    assert.deepEqual(byId.get(row.entryId), row)
    byId.delete(row.entryId)
  }
  assert.equal(byId.size, 1, '仅应新增一条流水')
  const [posting] = byId.values()
  assert.equal(posting.operationId, operationId)
  assert.equal(posting.amountCents, amount)
}

export function seed(number) {
  const data = JSON.parse(readFileSync(config('AUDIT_FIXTURES'), 'utf8').replace(/^\uFEFF/, ''))
  assert.ok(data[number], '种子文件缺少 ' + number)
  return data[number]
}

export function client(service, token) {
  const base = service + '_URL'
  const call = (method, path, body, key, headers) => request(token, method, path, body, key, base, headers)
  return {
    call,
    get: path => get(token, path, base),
    list: (path, filters, field) => list(token, path, base, filters, field),
    async send(method, path, body, status = 200, key) {
      const response = await call(method, path, body, key)
      if (status !== 204) return json(response, status)
      assert.equal(response.status, 204, response.url)
      assert.equal(await response.text(), '')
    },
  }
}

export const actor = (service, role) => client(service, config(role + '_TOKEN'))
export const segment = value => encodeURIComponent(id(value))

export async function error(response, status, code) {
  const result = await response
  assert.equal(result.status, status, result.url)
  if (code) assert.equal((await json(result, status)).code, code)
}

export async function until(read, matches, message) {
  const deadline = Date.now() + Number(process.env.CONTRACT_EVENT_WAIT_MS || 10000)
  assert.ok(Number.isFinite(deadline) && deadline > Date.now(), '等待时限必须为正数毫秒')
  do {
    const value = await read()
    if (matches(value)) return value
    await delay(100)
  } while (Date.now() < deadline)
  assert.fail(message)
}

// Only for in-process commands and observations that have no public HTTP route.
// The adapter supplied by the service's test environment must call the actual component.
export async function controls(...names) {
  const module = await import(pathToFileURL(resolve(config('AUDIT_ADAPTER'))).href)
  for (const name of names) assert.equal(typeof module[name], 'function', '缺少夹具方法 ' + name)
  return module
}

export function quoteInput(cityId, modes = ['SOLO'], seatCount = 1) {
  return { cityId, pickup, dropoff, vehicleType: 'ECONOMY', modes, seatCount }
}

export async function auditRows(admin, filters) {
  return admin.list('/api/operations/admin/audit-logs', filters)
}
