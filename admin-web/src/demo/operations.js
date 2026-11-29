const CITY_PATH = '/api/operations/cities'
const ADMIN_PATH = '/api/operations/admin'
const PRICE_FIELDS = ['baseFareCents', 'perKmCents', 'perMinuteCents', 'minimumFareCents', 'poolDiscountBps']
const vehicleTypes = ['ECONOMY', 'COMFORT']

function inRange(value, { from, to }) {
  const time = Date.parse(value)
  return (!from || time >= Date.parse(from)) && (!to || time < Date.parse(to))
}

function matches(record, query, fields) {
  return fields.every((field) => !query[field] || record[field] === String(query[field]))
}

export function createOperationsDemo({ page, fail, audit, idempotent, auditRecords }) {
  const cities = [
    { cityId: '610100', name: '西安市', enabled: true },
    { cityId: '510100', name: '成都市', enabled: false },
    { cityId: '330100', name: '杭州市', enabled: true },
  ]
  const rules = [
    { cityId: '610100', vehicleType: 'ECONOMY', version: 1, baseFareCents: 800,
      perKmCents: 220, perMinuteCents: 55, minimumFareCents: 1000, poolDiscountBps: 8000 },
    { cityId: '610100', vehicleType: 'COMFORT', version: 1, baseFareCents: 1300,
      perKmCents: 290, perMinuteCents: 70, minimumFareCents: 1500, poolDiscountBps: 8500 },
    { cityId: '330100', vehicleType: 'ECONOMY', version: 2, baseFareCents: 1100,
      perKmCents: 250, perMinuteCents: 65, minimumFareCents: 1300, poolDiscountBps: 8200 },
  ]
  const now = new Date().toISOString()
  const guides = [
    { guideId: 'G-1001', title: '首次叫车指南', bodyMarkdown: '## 首次叫车\n\n选择上车点和目的地，查看报价后确认下单。',
      status: 'PUBLISHED', updatedAt: now },
    { guideId: 'G-1002', cityId: '610100', title: '西安站上车点说明',
      bodyMarkdown: '请根据行程页指引到达指定上车点。', status: 'DRAFT', updatedAt: now },
    { guideId: 'G-1003', title: '节假日出行提醒', bodyMarkdown: '高峰期请预留接驾时间。',
      status: 'OFFLINE', updatedAt: now },
  ]
  const incidents = [
    { incidentId: 'INC-1001', orderId: 'ORD-1004', type: 'PAYMENT_REVIEW', status: 'OPEN', openedAt: now },
    { incidentId: 'INC-1002', type: 'TRIP_STATE', status: 'OPEN', openedAt: now },
    { incidentId: 'INC-1003', orderId: 'ORD-1001', type: 'REFUND_REVIEW', status: 'RESOLVED', openedAt: now },
  ]
  let nextGuideId = 1004

  function findCity(cityId) {
    return cities.find((city) => city.cityId === cityId)
      ?? fail(404, 'CITY_NOT_FOUND', '该城市不存在。')
  }

  function findGuide(guideId) {
    return guides.find((guide) => guide.guideId === guideId)
      ?? fail(404, 'GUIDE_NOT_FOUND', '该指南已不存在。')
  }

  function saveGuide(guide, body) {
    const title = body?.title?.trim()
    const bodyMarkdown = body?.bodyMarkdown?.trim()
    if (!title || !bodyMarkdown) fail(400, 'INVALID_REQUEST', '请填写指南标题和正文。')
    if (body.cityId) findCity(body.cityId)
    const city = body.cityId ? { cityId: body.cityId } : {}
    const saved = { guideId: guide?.guideId ?? `G-${nextGuideId++}`, ...city, title, bodyMarkdown,
      status: 'DRAFT', updatedAt: new Date().toISOString() }
    if (guide) guides.splice(guides.indexOf(guide), 1, saved)
    else guides.unshift(saved)
    audit(guide ? 'GUIDE_EDIT' : 'GUIDE_CREATE', 'GUIDE', saved.guideId)
    return { ...saved }
  }

  return function operations(method, path, query = {}, body, key) {
    if (method === 'GET' && path === CITY_PATH) {
      return page(cities.filter((city) => query.enabled === undefined || query.enabled === ''
        || String(city.enabled) === String(query.enabled)), query)
    }

    const cityMatch = path.match(/^\/api\/operations\/admin\/cities\/([^/]+)(?:\/pricing(?:\/([^/]+))?)?$/)
    if (cityMatch) {
      const cityId = decodeURIComponent(cityMatch[1])
      const type = cityMatch[2]
      if (method === 'GET' && path.endsWith('/pricing')) {
        findCity(cityId)
        return { rules: rules.filter((rule) => rule.cityId === cityId).map((rule) => ({ ...rule })) }
      }
      if (method === 'PUT' && type) {
        findCity(cityId)
        if (!vehicleTypes.includes(type) || PRICE_FIELDS.some((field) =>
          !Number.isSafeInteger(body?.[field]) || body[field] < 0)
          || body.poolDiscountBps < 1 || body.poolDiscountBps > 10000) {
          fail(400, 'INVALID_REQUEST', '价格须为非负整数分，拼车折扣须在 1–10000 基点之间。')
        }
        const current = rules.find((rule) => rule.cityId === cityId && rule.vehicleType === type)
        const values = Object.fromEntries(PRICE_FIELDS.map((field) => [field, body[field]]))
        const saved = { cityId, vehicleType: type, version: (current?.version ?? 0) + 1, ...values }
        if (current) rules.splice(rules.indexOf(current), 1, saved)
        else rules.push(saved)
        audit('PRICING_UPDATE', 'CITY', cityId)
        return { ...saved }
      }
      if (method === 'PUT' && !path.endsWith('/pricing')) {
        const city = findCity(cityId)
        const name = body?.name?.trim()
        if (!name || typeof body.enabled !== 'boolean') fail(400, 'INVALID_REQUEST', '请填写城市名称和服务状态。')
        city.name = name
        city.enabled = body.enabled
        audit(city.enabled ? 'CITY_OPEN' : 'CITY_CLOSE', 'CITY', cityId)
        return { ...city }
      }
    }

    if (method === 'GET' && path === `${ADMIN_PATH}/guides`) {
      return page(guides.filter((guide) => matches(guide, query, ['status', 'cityId'])), query)
    }
    if (method === 'POST' && path === `${ADMIN_PATH}/guides`) return saveGuide(null, body)
    const guideMatch = path.match(/^\/api\/operations\/admin\/guides\/([^/]+)(\/status)?$/)
    if (method === 'PUT' && guideMatch) {
      const guide = findGuide(decodeURIComponent(guideMatch[1]))
      if (!guideMatch[2]) {
        if (guide.status !== 'DRAFT') fail(409, 'GUIDE_NOT_DRAFT', '仅草稿可修改。')
        return saveGuide(guide, body)
      }
      if (!['PUBLISHED', 'OFFLINE'].includes(body?.status)) fail(400, 'INVALID_REQUEST', '指南状态无效。')
      if (body.status === guide.status) return { ...guide }
      if (body.status === 'OFFLINE' && guide.status !== 'PUBLISHED') {
        fail(409, 'GUIDE_NOT_PUBLISHED', '仅已发布的指南可下架。')
      }
      guide.status = body.status
      guide.updatedAt = new Date().toISOString()
      audit(guide.status === 'PUBLISHED' ? 'GUIDE_PUBLISH' : 'GUIDE_OFFLINE', 'GUIDE', guide.guideId)
      return { ...guide }
    }

    if (method === 'GET' && path === `${ADMIN_PATH}/audit-logs`) {
      return page(auditRecords.filter((record) => matches(record, query, ['actorId', 'action', 'targetType', 'targetId'])
        && inRange(record.occurredAt, query)), query)
    }
    if (method === 'GET' && path === `${ADMIN_PATH}/incidents`) {
      return page(incidents.filter((incident) => matches(incident, query, ['status'])
        && inRange(incident.openedAt, query)), query)
    }
    const incidentMatch = path.match(/^\/api\/operations\/admin\/incidents\/([^/]+)\/resolutions$/)
    if (method === 'POST' && incidentMatch) {
      const incidentId = decodeURIComponent(incidentMatch[1])
      return idempotent(`incident:${incidentId}`, key, body, () => {
        const incident = incidents.find((item) => item.incidentId === incidentId)
        if (!incident) fail(404, 'INCIDENT_NOT_FOUND', '该异常记录已不存在。')
        if (incident.status !== 'OPEN') fail(409, 'INCIDENT_ALREADY_RESOLVED', '该异常已被处置。')
        const note = body?.note?.trim()
        if (!['RESOLVED', 'DISMISSED'].includes(body?.decision) || !note) {
          fail(400, 'INVALID_REQUEST', '请选择处理结果并填写说明。')
        }
        incident.status = body.decision
        audit('INCIDENT_RESOLVE', 'INCIDENT', incidentId)
        return { incidentId, decision: body.decision, resolvedAt: new Date().toISOString() }
      })
    }

    return undefined
  }
}
