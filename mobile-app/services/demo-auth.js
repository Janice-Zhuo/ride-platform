import { resetDemoRide } from './demo-ride.js'

const sessionKey = 'changan-ride.demo-session'
const challengeLifetime = 5 * 60 * 1000
const resendDelay = 60 * 1000
const sessionLifetime = 24 * 60 * 60 * 1000

export const demoEmail = 'demo@example.com'

export function normalizeEmail(email) {
  return email.trim().toLowerCase()
}

export function isValidEmail(email) {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

// Local preview only. This service does not send email or grant backend access.
export function createDemoChallenge(email) {
  const now = Date.now()
  return { email, code: '246810', expiresAt: now + challengeLifetime, retryAt: now + resendDelay }
}

function accountFor(email) {
  return {
    email,
    rideKey: 'account:' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2),
    displayName: email === demoEmail ? '示例用户' : '新用户',
    contact: '',
    avatar: 'blue',
    driverApproved: email === demoEmail,
  }
}

function readStore() {
  const saved = uni.getStorageSync(sessionKey)
  if (Array.isArray(saved?.accounts)) return saved
  if (typeof saved?.email === 'string') {
    return {
      accounts: [accountFor(saved.email)],
      session: { email: saved.email, expiresAt: saved.expiresAt, activeRole: 'passenger' },
    }
  }
  return { accounts: [], session: null }
}

function writeStore(store) {
  uni.setStorageSync(sessionKey, store)
}

function activeAccount(store) {
  const session = store.session
  if (!session?.email || !(session.expiresAt > Date.now())) return null
  return store.accounts.find((account) => account.email === session.email) ?? null
}

function requireAccount(store) {
  const account = activeAccount(store)
  if (!account) throw new Error('登录已过期，请重新登录')
  return account
}

export function getDemoSession() {
  try {
    const store = readStore()
    const profile = activeAccount(store)
    return profile ? { ...store.session, profile } : null
  } catch {
    return null
  }
}

export function saveDemoSession(email) {
  const store = readStore()
  if (!store.accounts.some((account) => account.email === email)) {
    store.accounts.push(accountFor(email))
  }
  store.session = { email, expiresAt: Date.now() + sessionLifetime, activeRole: 'passenger' }
  writeStore(store)
  resetDemoRide()
}

export function clearDemoSession() {
  const store = readStore()
  store.session = null
  writeStore(store)
  resetDemoRide()
}

export function saveDemoProfile(draft) {
  const store = readStore()
  const account = requireAccount(store)
  const displayName = draft.displayName.trim()
  if (!displayName || displayName.length > 20) throw new Error('请输入 1–20 个字符的昵称')
  account.displayName = displayName
  account.contact = draft.contact.trim().slice(0, 30)
  account.avatar = draft.avatar
  writeStore(store)
}

export function rebindDemoEmail(email, challenge, code) {
  const store = readStore()
  const account = requireAccount(store)
  if (!isValidEmail(email)) throw new Error('请输入有效的新邮箱')
  if (email === account.email) throw new Error('新邮箱和当前邮箱相同')
  if (email === demoEmail || store.accounts.some((item) => item.email === email)) {
    throw new Error('这个邮箱已经被使用')
  }
  if (challenge?.email !== email) throw new Error('请先获取新邮箱的验证码')
  if (challenge.expiresAt <= Date.now()) throw new Error('验证码已过期，请重新获取')
  if (String(code).trim() !== challenge.code) throw new Error('验证码不正确，请检查后重试')
  account.rideKey ??= account.email
  account.email = email
  store.session.email = email
  writeStore(store)
}

export function switchDemoRole(nextRole, driverBusy) {
  const store = readStore()
  const account = requireAccount(store)
  if (nextRole === store.session.activeRole) return
  if (driverBusy) throw new Error('请先完成正在进行的接送任务')
  if (nextRole === 'driver' && !(account.driverApproved || account.driverApplication?.status === 'APPROVED')) throw new Error('司机资质审核通过后才能切换')
  store.session.activeRole = nextRole
  writeStore(store)
}

// Address preferences belong to the account, including after an email change.
export function readDemoAddressPreferences() {
  const account = activeAccount(readStore())
  return account?.addressPreferences ?? null
}

export function updateDemoAddressPreferences(update) {
  const store = readStore()
  const account = requireAccount(store)
  if (store.session.activeRole !== 'passenger') throw new Error('请在乘客模式下设置地址')
  account.addressPreferences = update(account.addressPreferences)
  writeStore(store)
}

export function getDemoDriverApplication() {
  const account = requireAccount(readStore())
  return account.driverApplication ?? (account.driverApproved ? { status: 'APPROVED' } : null)
}

export function submitDemoDriverApplication(draft, applicantEmail) {
  const store = readStore()
  const account = requireAccount(store)
  if (account.email !== applicantEmail || store.session.activeRole !== 'passenger') {
    throw new Error('登录身份已变更，请重新打开申请页')
  }
  const previous = account.driverApplication
  if (previous?.status === 'PENDING') throw new Error('申请正在审核中')
  if (account.driverApproved || previous?.status === 'APPROVED') {
    throw new Error('司机资质已通过')
  }

  const realName = draft.realName.trim()
  const licenseNumber = draft.licenseNumber.trim().toUpperCase()
  if (!realName || realName.length > 32) throw new Error('请填写真实姓名')
  if (!licenseNumber || licenseNumber.length > 32) throw new Error('请填写驾驶证号码')
  if (!draft.identityImageUrl || !draft.licenseImageUrl) throw new Error('请添加身份证和驾驶证照片')

  const application = {
    realName,
    licenseNumber,
    identityImageUrl: draft.identityImageUrl,
    licenseImageUrl: draft.licenseImageUrl,
    status: 'PENDING',
    submittedAt: Date.now(),
  }
  account.driverApplication = application
  writeStore(store)
  return application
}

export function readDemoRideAccount() {
  const account = requireAccount(readStore())
  return account.rideAccount ?? { orders: [], credits: [] }
}

export function updateDemoRideAccount(update) {
  const store = readStore()
  const account = requireAccount(store)
  const result = update(account.rideAccount ?? { orders: [], credits: [] })
  account.rideAccount = result
  writeStore(store)
  return result
}


function rideNetwork(store) {
  const active = requireAccount(store)
  const residents = store.accounts.map((profile) => ({
    owner: profile.rideKey ?? profile.email,
    active: profile === active,
    rides: profile.rideAccount ?? { orders: [], credits: [] },
  }))
  return { residents, current: residents.find((resident) => resident.active) }
}

export function readDemoRideNetwork() {
  return rideNetwork(readStore())
}

export function updateDemoRideNetwork(change) {
  const store = readStore()
  const network = rideNetwork(store)
  const result = change(network)
  for (const [index, resident] of network.residents.entries()) {
    if (store.accounts[index].rideAccount || resident.rides.orders.length || resident.rides.credits.length || resident.rides.driverWork) {
      store.accounts[index].rideAccount = resident.rides
    }
  }
  writeStore(store)
  return result
}
