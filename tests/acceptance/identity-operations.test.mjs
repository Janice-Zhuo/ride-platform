import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { actor, auditRows, client, error, id, seed, segment, until } from './audit-support.mjs'
import { envelope, observe, publish } from './audit-events.mjs'

test('YS-24 获取验证码、检查验证码并注册/登录、修改个人基本信息 · ID1–ID6', async () => {
  const s = seed('YS-24')
  const publicApi = client('IDENTITY')
  const challenge = await publicApi.send('POST', '/api/identity/email-codes', { email: s.email, purpose: 'LOGIN' }, 202)
  const challengeId = id(challenge.challengeId)
  assert.ok(Date.parse(challenge.expiresAt) > Date.now())
  assert.ok(Number.isInteger(challenge.retryAfterSeconds) && challenge.retryAfterSeconds >= 0)
  // The isolated mailbox is reset before this run. Its filename is keyed by this unique test email.
  const captured = await until(async () => {
    try { return (await readFile(s.mailboxFile, 'utf8')).trim().split(/\r?\n/).filter(Boolean).map(l => JSON.parse(l)) }
    catch (err) { if (err.code === 'ENOENT') return []; throw err }
  }, rows => rows.some(m => m.email === s.email && Date.parse(m.expiresAt) === Date.parse(challenge.expiresAt)), '未捕获本次登录验证码')
  const { code } = captured.find(m => m.email === s.email && Date.parse(m.expiresAt) === Date.parse(challenge.expiresAt))
  assert.ok(typeof code === 'string' && /^0\d+$/.test(code), '测试邮箱应收到带前导零的验证码')
  const input = { email: s.email, challengeId, role: 'PASSENGER', code }
  await error(publicApi.call('POST', '/api/identity/sessions', { ...input, code: '1' + code.slice(1) }), 400, 'CODE_INVALID')
  const session = await publicApi.send('POST', '/api/identity/sessions', input)
  assert.equal(session.activeRole, 'PASSENGER')
  const p = client('IDENTITY', id(session.accessToken))
  const me = await p.get('/api/identity/me')
  assert.equal(me.email, s.email)
  assert.ok(me.roles.includes('PASSENGER'))
  const displayName = '验收' + randomUUID().slice(0, 6)
  await p.send('PATCH', '/api/identity/me', { displayName })
  assert.equal((await p.get('/api/identity/me')).displayName, displayName)
  await p.send('DELETE', '/api/identity/sessions/current', undefined, 204)
  await error(p.call('GET', '/api/identity/me'), 401)
})

test('YS-25 新增/修改用户指南、修改状态、获取指南 · OG1–OG4', async () => {
  const s = seed('YS-25')
  const a = actor('OPERATIONS', 'ADMIN')
  const adminPath = '/api/operations/admin/guides', publicPath = '/api/operations/guides'
  const original = { cityId: s.city, title: '隔离指南', bodyMarkdown: '初稿' }
  const draft = await a.send('POST', adminPath, original, 201)
  const guideId = id(draft.guideId)
  const detail = '/' + segment(guideId)
  const edit = { ...original, title: '修改后的标题', bodyMarkdown: '发布正文' }
  await a.send('PUT', adminPath + detail, edit)
  for (const status of ['DRAFT', 'PUBLISHED', 'OFFLINE']) {
    if (status !== 'DRAFT') await a.send('PUT', adminPath + detail + '/status', { status })
    assert.ok((await a.list(adminPath, { cityId: s.city, status })).some(g => g.guideId === guideId && g.status === status))
    for (const [role, cityId] of [['PASSENGER', s.city], ['OTHER_PASSENGER', s.otherCity]]) {
      const p = actor('OPERATIONS', role)
      const visible = cityId === s.city && status === 'PUBLISHED'
      const found = (await p.list(publicPath, { cityId })).find(g => g.guideId === guideId)
      assert.equal(Boolean(found), visible)
      const path = publicPath + detail + '?' + new URLSearchParams({ cityId })
      if (visible) {
        assert.equal(found.title, edit.title)
        assert.equal((await p.get(path)).bodyMarkdown, edit.bodyMarkdown)
      } else {
        const response = await p.call('GET', path)
        assert.ok([403, 404].includes(response.status), '草稿、外地或下架指南不应可读')
      }
    }
  }
})

test('YS-26 审核/退款审计去重、异常处置 · AU1–AU4', async () => {
  const s = seed('YS-26'), a = actor('OPERATIONS', 'ADMIN')
  const data = { ...s.event.data, occurredAt: new Date().toISOString() }
  const message = envelope(s.event.type, data)
  const filter = { actorId: data.actorId, targetId: data.targetId, action: data.action }
  const logs = () => auditRows(a, filter)
  assert.deepEqual(await logs(), [], '使用没有历史记录的专用审计目标')
  await publish('ops.audit.events.v1', data.targetType + ':' + data.targetId, [message, message])
  const result = await until(logs, rows => rows.length > 0, '未观察到审计日志')
  for (const [key, value] of Object.entries(data)) assert.equal(result[0][key], value)
  await observe(async () => assert.equal((await logs()).length, 1))
  assert.doesNotMatch(JSON.stringify(result), /"(?:accessToken|password|licenseNumber|identityNumber|authorization)"\s*:/i)
  await error(actor('OPERATIONS', 'PASSENGER').call('GET', '/api/operations/admin/audit-logs'), 403)
  const incidents = '/api/operations/admin/incidents'
  const visible = async status => (await a.list(incidents, { status })).some(i => i.incidentId === s.incidentId)
  assert.ok(await visible('OPEN'))
  const audit = () => auditRows(a, s.resolutionAuditFilter).then(rows => rows.filter(r => r.result === 'SUCCESS'))
  const n = (await audit()).length
  const path = incidents + '/' + segment(s.incidentId) + '/resolutions'
  const input = { decision: 'RESOLVED', note: '验收处置' }
  const resolved = await a.send('POST', path, input, 201, randomUUID())
  assert.equal(resolved.incidentId, s.incidentId)
  assert.equal(resolved.decision, 'RESOLVED')
  await error(a.call('POST', path, input, randomUUID()), 409)
  assert.ok(await visible('RESOLVED'))
  assert.ok(!await visible('OPEN'))
  await until(audit, rows => rows.length === n + 1, '应新增一条成功处置审计')
  await observe(async () => assert.equal((await audit()).length, n + 1))
})
