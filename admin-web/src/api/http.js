export const isDemo = Boolean(import.meta.env?.DEV && import.meta.env.MODE === 'demo')

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}

const messages = {
  400: '请求参数有误，请检查表单。',
  401: '登录已失效，请重新登录。',
  403: '当前账号没有执行此操作的权限。',
  404: '资源或接口暂不可用。',
  409: '数据已变化，请刷新后重试。',
  410: '验证码已过期，请重新获取。',
  429: '请求过于频繁，请稍后重试。',
  503: '服务暂不可用，请稍后重试。',
  504: '请求超时，请稍后重试。',
}

let readToken = () => null
let onUnauthorized = () => {}

export function configureAuth(tokenProvider, unauthorizedHandler) {
  readToken = tokenProvider
  onUnauthorized = unauthorizedHandler
}

export async function request(path, { method = 'GET', query, body, idempotencyKey, token = readToken() } = {}) {
  try {
    if (import.meta.env.DEV && isDemo) {
      const { demoRequest } = await import('../demo/index.js')
      return await demoRequest(method, path, query ?? {}, body, idempotencyKey, token)
    }

    const params = new URLSearchParams()
    for (const [name, value] of Object.entries(query ?? {})) {
      if (value !== undefined && value !== null && value !== '') params.set(name, String(value))
    }
    const headers = { Accept: 'application/json' }
    if (token) headers.Authorization = 'Bearer ' + token
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey
    if (body !== undefined) headers['Content-Type'] = 'application/json'

    const response = await fetch(params.size ? path + '?' + params : path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    })
    if (response.status === 204) return null
    const json = response.headers.get('content-type')?.includes('json')
      ? await response.json().catch(() => null)
      : null
    if (!response.ok) {
      throw new ApiError(response.status, json?.code ?? 'HTTP_ERROR', json?.message || messages[response.status] || '请求失败。')
    }
    if (json === null) throw new ApiError(502, 'INVALID_RESPONSE', '服务返回了无法读取的数据。')
    return json
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.status === 401 && token) onUnauthorized(token)
      throw error
    }
    if (error.name === 'TimeoutError') throw new ApiError(504, 'REQUEST_TIMEOUT', messages[504])
    throw new ApiError(0, 'NETWORK_ERROR', '无法连接服务，请检查网络和网关。')
  }
}
