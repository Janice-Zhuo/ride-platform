import { readonly, shallowRef } from 'vue'
import { ApiError, configureAuth, request } from '../api/http.js'

const storageKey = 'ride-admin-session'
const current = shallowRef(null)
let expiryTimer
export const session = readonly(current)

export function isAdmin(candidate) {
  return candidate?.activeRole === 'ADMIN'
    && Array.isArray(candidate.profile?.roles)
    && candidate.profile.roles.includes('ADMIN')
}

export function canAccess(candidate, permission) {
  return isAdmin(candidate) && (
    !permission || (Array.isArray(candidate.profile.permissions) && candidate.profile.permissions.includes(permission))
  )
}

function save(value) {
  clearTimeout(expiryTimer)
  current.value = value
  if (value) {
    const remaining = Date.parse(value.expiresAt) - Date.now()
    expiryTimer = setTimeout(() => {
      if (valid(value)) save(value)
      else save(null)
    }, Math.min(Math.max(remaining, 0), 2_147_483_647))
  }
  try {
    if (value) sessionStorage.setItem(storageKey, JSON.stringify(value))
    else sessionStorage.removeItem(storageKey)
  } catch {
    // The current page can still keep the session when browser storage is disabled.
  }
}

function valid(candidate) {
  return isAdmin(candidate) && Boolean(candidate.accessToken) && Date.parse(candidate.expiresAt) > Date.now()
}

configureAuth(
  () => current.value?.accessToken,
  (token) => {
    if (token === current.value?.accessToken) save(null)
  },
)

export function sendCode(email, purpose) {
  return request('/api/identity/email-codes', { method: 'POST', body: { email, purpose }, token: null })
}

export function registerAdmin(email, challengeId, code, password) {
  return request('/api/identity/admin/registrations', {
    method: 'POST', token: null, body: { email, challengeId, code, password },
  })
}

export async function signIn(credentials) {
  const candidate = await request('/api/identity/sessions', {
    method: 'POST', token: null, body: { ...credentials, role: 'ADMIN' },
  })
  if (!valid(candidate)) {
    throw new ApiError(403, 'ADMIN_REQUIRED', '请使用具备管理员权限的账号。')
  }
  const profile = await request('/api/identity/me', { token: candidate.accessToken })
  const refreshed = { ...candidate, profile }
  if (!valid(refreshed)) throw new ApiError(403, 'ADMIN_REQUIRED', '请使用具备管理员权限的账号。')
  save(refreshed)
}

export async function restoreSession() {
  try {
    const candidate = JSON.parse(sessionStorage.getItem(storageKey) || 'null')
    if (!valid(candidate)) {
      save(null)
      return
    }
    const profile = await request('/api/identity/me', { token: candidate.accessToken })
    const refreshed = { ...candidate, profile }
    save(valid(refreshed) ? refreshed : null)
  } catch {
    save(null)
  }
}

export async function signOut() {
  const token = current.value?.accessToken
  save(null)
  if (token) await request('/api/identity/sessions/current', { method: 'DELETE', token })
}
