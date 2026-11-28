import assert from 'node:assert/strict'
import { test } from 'node:test'

const bindPath = '/dev-api/driver-car/bind'
const unbindPath = '/dev-api/driver-car/unbind'

test('管理端车辆绑定 HTTP 契约', async (t) => {
  const required = [
    'CONTRACT_BASE_URL',
    'CONTRACT_ADMIN_TOKEN',
    'CONTRACT_DRIVER_A_ID',
    'CONTRACT_DRIVER_B_ID',
    'CONTRACT_VEHICLE_ID',
  ]
  for (const name of required) {
    assert.ok(process.env[name]?.trim(), `缺少测试配置 ${name}`)
  }
  const baseUrl = new URL(process.env.CONTRACT_BASE_URL)
  const token = process.env.CONTRACT_ADMIN_TOKEN
  const driverA = { driverId: process.env.CONTRACT_DRIVER_A_ID, vehicleId: process.env.CONTRACT_VEHICLE_ID }
  const driverB = { driverId: process.env.CONTRACT_DRIVER_B_ID, vehicleId: process.env.CONTRACT_VEHICLE_ID }
  assert.notEqual(driverA.driverId, driverB.driverId, '需要两个不同的测试司机')

  async function put(path, body, authToken) {
    const headers = { 'content-type': 'application/json' }
    if (authToken) headers.authorization = `Bearer ${authToken}`
    return fetch(new URL(path, baseUrl), {
      method: 'PUT',
      headers,
      body: JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    })
  }

  async function expectJson(response, status) {
    assert.equal(response.status, status, `${response.url} 的 HTTP 状态码`)
    assert.match(response.headers.get('content-type') ?? '', /^application\/json(?:\s*;|$)/i)
    return response.json()
  }

  async function expectPair(pair) {
    const data = await expectJson(await put(bindPath, pair, token), 200)
    assert.equal(data.driverId, pair.driverId)
    assert.equal(data.vehicleId, pair.vehicleId)
  }

  async function expectUnbound(pair) {
    const result = await put(unbindPath, pair, token)
    assert.equal(result.status, 204)
    assert.equal(await result.text(), '')
  }

  await t.test('缺少令牌返回 401', async () => {
    assert.equal((await put(bindPath, driverA)).status, 401)
  })

  await t.test('缺少 vehicleId 返回约定的参数错误', async () => {
    const error = await expectJson(await put(bindPath, { driverId: driverA.driverId }, token), 400)
    assert.equal(error.code, 'INVALID_REQUEST')
  })

  await t.test('重复绑定同一对 ID、拒绝换绑和误解绑、正确解绑后允许换绑', async () => {
    await expectPair(driverA)
    await expectPair(driverA)

    const conflict = await expectJson(await put(bindPath, driverB, token), 409)
    assert.equal(conflict.code, 'VEHICLE_ALREADY_BOUND')
    const mismatch = await expectJson(await put(unbindPath, driverB, token), 409)
    assert.equal(mismatch.code, 'VEHICLE_BINDING_MISMATCH')
    await expectUnbound(driverA)
    const missing = await expectJson(await put(unbindPath, driverA, token), 404)
    assert.equal(missing.code, 'BINDING_NOT_FOUND')

    await expectPair(driverB)
    await expectUnbound(driverB)
  })
})
