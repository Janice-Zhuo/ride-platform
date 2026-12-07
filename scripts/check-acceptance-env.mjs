import assert from 'node:assert/strict'
import { access, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const required = name => {
  const value = process.env['CONTRACT_' + name]?.trim()
  assert.ok(value, '缺少 CONTRACT_' + name)
  return value
}
const failures = []
async function check(name, run) {
  try { await run(); console.log('PASS ' + name) }
  catch (error) { failures.push(name); console.error('FAIL ' + name + ' — ' + error.message) }
}
await check('真实业务种子', async () => {
  const data = JSON.parse((await readFile(required('AUDIT_FIXTURES'), 'utf8')).replace(/^\uFEFF/, ''))
  for (const scenario of ['01', '02', '05', '07', '08', '09', '10', '11', '12', '13', '14', '15', '17', '18', '19', '20', '21', '22', '23', '24', '25', '26', '27']) {
    assert.ok(data['YS-' + scenario], '缺少 YS-' + scenario)
  }
  assert.ok(['PER_PERSON', 'PER_ACCOUNT'].includes(data['YS-12'].approvedRule), 'YS-12 需要已评审的分摊规则')
  await access(data['YS-24'].mailboxFile)
})
await check('真实组件及测试时钟适配器', async () => {
  const adapter = await import(pathToFileURL(resolve(required('AUDIT_ADAPTER'))).href)
  for (const name of ['PlanRoute', 'capturedWaypoints', 'StartDispatch', 'ExpireOffer', 'advanceClock',
    'dispatchFailureReason', 'FindPoolMatch', 'poolSnapshot', 'poolReply', 'expireInvitation',
    'AttachPoolOrder', 'completeSharedTrip']) assert.equal(typeof adapter[name], 'function', name)
})
await check('故障网关地址', () => {
  for (const name of ['GATEWAY_UNAVAILABLE_URL', 'GATEWAY_TIMEOUT_URL']) {
    const url = new URL(required(name))
    assert.ok(['http:', 'https:'].includes(url.protocol), name)
  }
})
await check('独立账号与专用订单配置', () => {
  for (const name of ['PASSENGER_TOKEN', 'OTHER_PASSENGER_TOKEN', 'DRIVER_TOKEN', 'OTHER_DRIVER_TOKEN',
    'ADMIN_TOKEN', 'SERVICE_TOKEN', 'RACE_ORDER_ID', 'RACE_OFFER_A_ID', 'RACE_OFFER_B_ID',
    'RACE_EXPIRED_OFFER_A_ID', 'ACCEPTED_SOLO_ORDER_ID', 'RACE_PAYABLE_ORDER_ID',
    'REFUND_PASSENGER_TOKEN', 'REFUND_PAID_ORDER_ID', 'REFUND_PAYMENT_OPERATION_ID']) required(name)
})
process.exitCode = failures.length ? 1 : 0
