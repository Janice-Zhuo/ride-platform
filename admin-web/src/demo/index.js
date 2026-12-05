import { ApiError } from '../api/http.js'
import { createIdentityDemo } from './identity.js'

const featureFactories = import.meta.glob(['./fleet.js', './orders.js', './operations.js'], { eager: true })
const auditRecords = []
const mutations = new Map()
let actor

function fail(status, code, message) {
  throw new ApiError(status, code, message)
}

function page(items, query) {
  const start = Number(query.cursor || 0)
  const limit = Number(query.limit || 20)
  if (!Number.isSafeInteger(start) || start < 0 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    fail(400, 'INVALID_REQUEST', '分页参数无效。')
  }
  const end = start + limit
  return { items: items.slice(start, end), ...(end < items.length ? { nextCursor: String(end) } : {}) }
}

function audit(action, targetType, targetId, result = 'SUCCESS', reasonCode) {
  auditRecords.unshift({
    actorId: actor.accountId, action, targetType, targetId, result,
    occurredAt: new Date().toISOString(), ...(reasonCode ? { reasonCode } : {}),
  })
}

function idempotent(scope, key, body, operation) {
  if (!key) fail(400, 'INVALID_REQUEST', '请求缺少幂等标识。')
  const identity = JSON.stringify([actor.accountId, scope, key])
  const input = JSON.stringify(body, Object.keys(body ?? {}).sort())
  const previous = mutations.get(identity)
  if (previous) {
    if (previous.input !== input) fail(409, 'IDEMPOTENCY_CONFLICT', '同一个请求标识已经用于不同参数。')
    return structuredClone(previous.result)
  }
  const result = operation()
  mutations.set(identity, { input, result: structuredClone(result) })
  return result
}

const helpers = { page, fail, audit, idempotent, auditRecords }
const identity = createIdentityDemo(fail)
const features = [
  ['admin:fleet', /^(\/api\/fleet\/admin\/|\/dev-api\/driver-car\/)/, featureFactories['./fleet.js']?.createFleetDemo],
  ['admin:orders', /^\/api\/ride\/admin\//, featureFactories['./orders.js']?.createOrdersDemo],
  ['admin:operations', /^\/api\/operations\//, featureFactories['./operations.js']?.createOperationsDemo],
].map(([permission, path, factory]) => ({ permission, path, handler: factory?.(helpers) }))

export async function demoRequest(method, path, query, body, key, token) {
  if (path.startsWith('/api/identity/')) {
    const result = await identity.handle(method, path, body, token)
    if (result !== undefined) return structuredClone(result)
  }
  const candidate = identity.principal(token)
  if (!candidate.roles.includes('ADMIN')) fail(403, 'ADMIN_REQUIRED', '需要管理员角色。')
  const feature = features.find((item) => item.path.test(path))
  if (feature) {
    const canReadCities = method === 'GET' && path === '/api/operations/cities'
    if (!canReadCities && !candidate.permissions.includes(feature.permission)) fail(403, 'FORBIDDEN', '当前账号没有此模块的权限。')
    actor = candidate
    try {
      const result = feature.handler?.(method, path, query, body, key)
      if (result !== undefined) return structuredClone(result)
    } finally {
      actor = undefined
    }
  }
  if (method === 'GET' && /^\/api\/(identity|fleet|ride|operations)$/.test(path)) {
    return { service: path.split('/').pop(), stage: 'demo' }
  }
  fail(404, 'NOT_FOUND', '演示接口暂不可用。')
}
