const seedAccounts = [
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
]

const demoCode = '246810'
const seedPassword = 'RideDemo123!'
const registrationEmail = 'register@demo.test'

function normalizeEmail(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : ''
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : ''
}

async function passwordDigest(password, salt) {
  const input = new TextEncoder().encode(JSON.stringify([salt, password]))
  const digest = await crypto.subtle.digest('SHA-256', input)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function createIdentityDemo(fail) {
  const accounts = new Map(seedAccounts)
  const passwords = new Map()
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

  function requireRegistrationEligibility(email) {
    if (accounts.has(email)) fail(409, 'ACCOUNT_EXISTS', '该邮箱已注册，请直接登录。')
    if (email !== registrationEmail) fail(403, 'REGISTRATION_NOT_ALLOWED', '该邮箱未获得演示管理员注册资格。')
  }

  function issueChallenge({ email: input, purpose } = {}) {
    const email = normalizeEmail(input)
    if (!email || !['LOGIN', 'REGISTER'].includes(purpose)) fail(400, 'INVALID_REQUEST', '请填写有效的邮箱。')
    if (purpose === 'REGISTER') requireRegistrationEligibility(email)
    const now = Date.now()
    const requestKey = JSON.stringify([email, purpose])
    if ((recent.get(requestKey) ?? 0) > now) fail(429, 'RATE_LIMITED', '请稍后重新获取验证码。')
    const challengeId = crypto.randomUUID()
    const expiresAt = new Date(now + 5 * 60 * 1000).toISOString()
    challenges.set(challengeId, { email, purpose, expiresAt, used: false })
    recent.set(requestKey, now + 15000)
    return { challengeId, expiresAt, retryAfterSeconds: 15 }
  }

  function requireChallenge({ challengeId, code }, email, purpose) {
    const challenge = challenges.get(challengeId)
    if (!challenge || challenge.email !== email || challenge.purpose !== purpose || code !== demoCode) {
      fail(400, 'CODE_INVALID', '验证码或邮箱有误。')
    }
    if (Date.parse(challenge.expiresAt) <= Date.now()) fail(410, 'CODE_EXPIRED', '验证码已过期。')
    if (challenge.used) fail(409, 'CODE_USED', '验证码已使用，请重新获取。')
    return challenge
  }

  async function register(body = {}) {
    const email = normalizeEmail(body.email)
    requireChallenge(body, email, 'REGISTER')
    requireRegistrationEligibility(email)
    const { password } = body
    if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
      fail(400, 'INVALID_REQUEST', '密码长度须为 8 至 128 个字符。')
    }
    const salt = crypto.randomUUID()
    const digest = await passwordDigest(password, salt)
    const challenge = requireChallenge(body, email, 'REGISTER')
    requireRegistrationEligibility(email)
    const account = {
      accountId: crypto.randomUUID(),
      displayName: '演示管理员',
      roles: ['ADMIN'],
      permissions: ['admin:fleet', 'admin:orders', 'admin:operations'],
    }
    challenge.used = true
    accounts.set(email, account)
    passwords.set(email, { salt, digest })
    return { ...account, email }
  }

  async function openSession(body = {}) {
    const email = normalizeEmail(body.email)
    const account = accounts.get(email)
    let challenge
    if (body.password === undefined) {
      challenge = requireChallenge(body, email, 'LOGIN')
    } else {
      if (body.challengeId !== undefined || body.code !== undefined) {
        fail(400, 'INVALID_REQUEST', '请选择一种登录方式。')
      }
      const { password } = body
      if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
        fail(401, 'INVALID_CREDENTIALS', '邮箱或密码错误。')
      }
      const credential = passwords.get(email)
      const correct = credential
        ? (await passwordDigest(password, credential.salt)) === credential.digest
        : account?.roles.includes('ADMIN') && password === seedPassword
      if (!correct) fail(401, 'INVALID_CREDENTIALS', '邮箱或密码错误。')
    }
    if (body.role !== 'ADMIN' || !account?.roles.includes('ADMIN')) {
      fail(403, 'ROLE_UNAVAILABLE', '该演示账号没有管理员角色。')
    }
    if (challenge) challenge.used = true
    const expiration = Date.now() + 60 * 60 * 1000
    return {
      accessToken: ['demo', email, expiration, crypto.randomUUID()].join('|'),
      expiresAt: new Date(expiration).toISOString(),
      activeRole: 'ADMIN',
      profile: { ...account, email },
    }
  }

  async function handle(method, path, body, token) {
    if (method === 'POST' && path === '/api/identity/email-codes') return issueChallenge(body)
    if (method === 'POST' && path === '/api/identity/admin/registrations') return register(body)
    if (method === 'POST' && path === '/api/identity/sessions') return openSession(body)
    if (method === 'GET' && path === '/api/identity/me') return principal(token)
    if (method === 'DELETE' && path === '/api/identity/sessions/current') {
      principal(token)
      revoked.add(token)
      return null
    }
  }

  return { handle, principal }
}
