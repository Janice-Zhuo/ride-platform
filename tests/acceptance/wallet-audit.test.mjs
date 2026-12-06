import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { actor, auditRows, config, error, id, orderPath, seed, singlePosting, until, wallet } from './audit-support.mjs'
import { observe } from './audit-events.mjs'

const grantPath = '/api/ride/admin/grants'
const targetWallet = s => wallet(config(s.role + '_TOKEN'))
const grantInput = (s, amountCents) => ({ accountId: s.accountId, amountCents, reason: '隔离钱包验收' })

test('YS-13 发放余额 · WA1 同键重试只入账和审计一次', async () => {
  const s = seed('YS-13')
  const admin = actor('RIDE', 'ADMIN'), ops = actor('OPERATIONS', 'ADMIN')
  const history = () => auditRows(ops, s.auditFilter).then(rows => rows.filter(r => r.result === 'SUCCESS'))
  const oldLogs = await history()
  const before = await targetWallet(s)
  assert.equal(before.balanceCents, 1000)
  const key = randomUUID(), input = grantInput(s, 300)
  const first = await admin.send('POST', grantPath, input, 201, key)
  assert.equal(first.accountId, s.accountId)
  assert.deepEqual(await admin.send('POST', grantPath, input, 201, key), first)
  await error(admin.call('POST', grantPath, grantInput(s, 301), key), 409, 'IDEMPOTENCY_CONFLICT')
  singlePosting(before, await targetWallet(s), 300, id(first.operationId))
  const logs = await until(history, rows => rows.length > oldLogs.length, '未收到成功发额审计')
  assert.equal(logs.length, oldLogs.length + 1)
  await observe(async () => assert.equal((await history()).length, oldLogs.length + 1))
})

test('YS-14 发放余额 · WA1 无权限、零和负金额均不入账', async () => {
  const s = seed('YS-14')
  const before = await targetWallet(s)
  for (const [role, amount, status] of [['DRIVER', 300, 403], ['LIMITED_ADMIN', 300, 403], ['ADMIN', 0, 400], ['ADMIN', -1, 400]]) {
    await error(actor('RIDE', role).call('POST', grantPath, grantInput(s, amount), randomUUID()), status)
    assert.deepEqual(await targetWallet(s), before)
  }
})

test('YS-15 发起订单支付 · WP2 余额不足后补足重试', async () => {
  const s = seed('YS-15')
  const p = actor('RIDE', s.role), admin = actor('RIDE', 'ADMIN')
  const path = orderPath(s.orderId)
  const before = await targetWallet(s)
  assert.equal(before.balanceCents, 500)
  const order = await p.get(path)
  assert.equal(order.status, 'AWAITING_PAYMENT')
  assert.equal(order.fareCents, 800)
  await error(p.call('POST', path + '/payment', undefined, randomUUID()), 409, 'INSUFFICIENT_BALANCE')
  assert.deepEqual(await targetWallet(s), before)
  assert.equal((await p.get(path)).status, 'AWAITING_PAYMENT')
  const grant = await admin.send('POST', grantPath, grantInput(s, 500), 201, randomUUID())
  const funded = await targetWallet(s)
  singlePosting(before, funded, 500, id(grant.operationId))
  const paid = await p.send('POST', path + '/payment', undefined, 200, randomUUID())
  singlePosting(funded, await targetWallet(s), -800, id(paid.operationId))
  assert.equal((await p.get(path)).status, 'COMPLETED')
})

test('YS-17 订单退款 · 乘客无退款权限、司机冲正与成功审计', async () => {
  const s = seed('YS-17')
  const p = actor('RIDE', s.role), d = actor('RIDE', s.driverRole)
  const admin = actor('RIDE', 'ADMIN'), ops = actor('OPERATIONS', 'ADMIN')
  const path = '/api/ride/admin/orders/' + encodeURIComponent(s.orderId) + '/refunds'
  const income = () => d.get('/api/ride/driver/earnings?' + new URLSearchParams(s.range))
  const readRows = () => d.list('/api/ride/driver/earnings', s.range, 'entries')
  const logs = () => auditRows(ops, s.auditFilter).then(rows => rows.filter(r => r.result === 'SUCCESS'))
  const before = await targetWallet(s)
  const total = (await income()).totalCents
  const ids = new Set((await readRows()).map(x => x.entryId))
  const originalCount = (await logs()).length
  const input = { reason: '退款跨服务验收' }
  await error(p.call('POST', path, input, randomUUID()), 403)
  assert.deepEqual(await targetWallet(s), before)
  const key = randomUUID()
  const refund = await admin.send('POST', path, input, 201, key)
  assert.equal(refund.orderId, s.orderId)
  assert.deepEqual(await admin.send('POST', path, input, 201, key), refund)
  await error(admin.call('POST', path, input, randomUUID()), 409, 'REFUND_NOT_ALLOWED')
  singlePosting(before, await targetWallet(s), 800, id(refund.operationId))
  const added = await until(async () => (await readRows()).filter(r => !ids.has(r.entryId)), rows => rows.length > 0, '未收到司机收入冲正')
  assert.equal(added.length, 1)
  assert.equal(added[0].amountCents, s.incomeAdjustmentCents)
  assert.equal((await income()).totalCents, total + s.incomeAdjustmentCents)
  const after = await until(logs, rows => rows.length > originalCount, '未收到退款审计')
  assert.equal(after.length, originalCount + 1)
  await observe(async () => assert.equal((await logs()).length, originalCount + 1))
})

test('YS-18 获取钱包数据、获取今日流水统计 · WP1/WP4 归属及区间边界', async () => {
  const s = seed('YS-18')
  const ids = rows => rows.map(r => id(r.entryId)).sort()
  assert.equal(s.passengers.length, 2)
  assert.equal(s.drivers.length, 2)
  for (const p of s.passengers) {
    const w = await targetWallet(p)
    assert.equal(w.balanceCents, p.balanceCents)
    assert.deepEqual(ids(w.rows), [...p.entryIds].sort())
  }
  for (const d of s.drivers) {
    const api = actor('RIDE', d.role)
    for (const range of s.ranges) {
      const filters = { from: range.from, to: range.to }
      const rows = await api.list('/api/ride/driver/earnings', filters, 'entries')
      const expected = d.entries.filter(r => Date.parse(r.createdAt) >= Date.parse(range.from)
        && Date.parse(r.createdAt) < Date.parse(range.to))
      assert.deepEqual(ids(rows), ids(expected))
      const total = expected.reduce((n, r) => n + r.amountCents, 0)
      const summary = await api.get('/api/ride/driver/earnings?' + new URLSearchParams(filters))
      assert.equal(summary.totalCents, total)
      assert.equal(rows.reduce((n, r) => n + r.amountCents, 0), total)
    }
  }
})
