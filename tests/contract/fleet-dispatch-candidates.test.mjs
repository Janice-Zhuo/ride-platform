import assert from 'node:assert/strict'
import { test } from 'node:test'

test('ride-service → fleet-service 派单候选契约', async (t) => {
  const { CONTRACT_FLEET_URL, CONTRACT_SERVICE_TOKEN } = process.env
  assert.ok(CONTRACT_FLEET_URL?.trim(), '缺少 CONTRACT_FLEET_URL')
  assert.ok(CONTRACT_SERVICE_TOKEN?.trim(), '缺少 CONTRACT_SERVICE_TOKEN')

  const url = new URL('/internal/fleet/dispatch-candidates/search', CONTRACT_FLEET_URL)
  const query = {
    cityId: '610100',
    pickup: { latitude: 34.25, longitude: 108.95 },
    radiusMeters: 1000,
    limit: 10,
  }

  async function search(body, authorized = true) {
    const headers = { 'content-type': 'application/json' }
    if (authorized) headers.authorization = `Bearer ${CONTRACT_SERVICE_TOKEN}`
    return fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    })
  }

  async function expectJson(response, status) {
    assert.equal(response.status, status)
    assert.match(response.headers.get('content-type') ?? '', /^application\/json(?:\s*;|$)/i)
    return response.json()
  }

  await t.test('仅返回符合条件的司机，距离升序，ID 按字符串传输', async () => {
    const { candidates } = await expectJson(await search(query), 200)
    assert.deepEqual(candidates.map(({ driverId, vehicleId }) => [driverId, vehicleId]), [
      ['101', '501'], ['102', '502'],
    ])
    const [near, far] = candidates
    assert.ok(Number.isFinite(near.distanceMeters) && Number.isFinite(far.distanceMeters))
    assert.ok(near.distanceMeters >= 0 && near.distanceMeters < far.distanceMeters)
    assert.ok(far.distanceMeters <= query.radiusMeters)
  })

  await t.test('limit 截取按距离排序后的结果', async () => {
    const { candidates } = await expectJson(await search({ ...query, limit: 1 }), 200)
    assert.deepEqual(candidates.map(({ driverId }) => driverId), ['101'])
  })

  await t.test('半径内没有候选时返回空数组', async () => {
    const { candidates } = await expectJson(await search({ ...query, radiusMeters: 10 }), 200)
    assert.deepEqual(candidates, [])
  })

  const invalidRequests = [
    ['缺少城市 ID', { ...query, cityId: undefined }],
    ['城市 ID 不是字符串', { ...query, cityId: 610100 }],
    ['纬度越界', { ...query, pickup: { ...query.pickup, latitude: 91 } }],
    ['经度越界', { ...query, pickup: { ...query.pickup, longitude: -181 } }],
    ['半径为零', { ...query, radiusMeters: 0 }],
    ['半径不是整数', { ...query, radiusMeters: 1.5 }],
    ['结果上限为零', { ...query, limit: 0 }],
  ]

  for (const [scenario, body] of invalidRequests) {
    await t.test(`${scenario}返回 400 和 INVALID_REQUEST`, async () => {
      const error = await expectJson(await search(body), 400)
      assert.equal(error.code, 'INVALID_REQUEST')
    })
  }

  await t.test('缺少服务间凭证返回 401', async () => {
    assert.equal((await search(query, false)).status, 401)
  })
})
