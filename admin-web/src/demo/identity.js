const accounts = new Map([
  ['admin@demo.test', {
    accountId: 'ADMIN-01', displayName: '运营管理员', roles: ['ADMIN'],
    permissions: ['admin:fleet', 'admin:orders', 'admin:operations'],
  }],
  ['fleet@demo.test', {
    accountId: 'ADMIN-02', displayName: '车队管理员', roles: ['ADMIN'], permissions: ['admin:fleet'],
  }],
  ['passenger@demo.test', {
    accountId: 'ACC-101', displayName: '演示乘客', roles: ['PASSENGER'], permissions: [],
  }],
])

export function createIdentityDemo(fail) {
  const challenges = new Map()
  const recent = new Map()
  const revoked = new Set()

  function principal(token) {
    const [prefix, email, expiration, nonce] = String(token || '').split('|')
    const account = accounts.get(email)
    if (prefix !== 'demo' || !nonce || !account || !(Number(expiration) > Date.now()) || revoked.has(token)) {
      fail(401, 'UNAUTHENTICATED', '登录已失效，请重新登录。')
    }
    return { ...account, email }
  }

  function handle(method, path, body, token) {
    if (method === 'POST' && path === '/api/identity/email-codes') {
      const email = body?.email?.trim().toLowerCase()
      if (!email || body?.purpose !== 'LOGIN') fail(400, 'INVALID_REQUEST', '请填写有效的邮箱。')
      const now = Date.now()
      if ((recent.get(email) ?? 0) > now) fail(429, 'RATE_LIMITED', '请稍后重新获取验证码。')
      const challengeId = crypto.randomUUID()
      const expiresAt = new Date(now + 5 * 60 * 1000).toISOString()
      challenges.set(challengeId, { email, expiresAt, used: false })
      recent.set(email, now + 15000)
      return { challengeId, expiresAt, retryAfterSeconds: 15 }
    }
    if (method === 'POST' && path === '/api/identity/sessions') {
      const challenge = challenges.get(body?.challengeId)
      const email = body?.email?.trim().toLowerCase()
      if (!challenge || challenge.email !== email || body.code !== '246810') {
        fail(400, 'CODE_INVALID', '验证码或邮箱有误。')
      }
      if (Date.parse(challenge.expiresAt) <= Date.now()) fail(410, 'CODE_EXPIRED', '验证码已过期。')
      if (challenge.used) fail(409, 'CODE_USED', '验证码已使用，请重新获取。')
      const account = accounts.get(email)
      if (body.role !== 'ADMIN' || !account?.roles.includes('ADMIN')) {
        fail(403, 'ROLE_UNAVAILABLE', '该演示账号没有管理员角色。')
      }
      challenge.used = true
      const expiration = Date.now() + 60 * 60 * 1000
      return {
        accessToken: ['demo', email, expiration, crypto.randomUUID()].join('|'),
        expiresAt: new Date(expiration).toISOString(),
        activeRole: 'ADMIN',
        profile: { ...account, email },
      }
    }
    if (method === 'GET' && path === '/api/identity/me') return principal(token)
    if (method === 'DELETE' && path === '/api/identity/sessions/current') {
      principal(token)
      revoked.add(token)
      return null
    }
  }

  return { handle, principal }
}
