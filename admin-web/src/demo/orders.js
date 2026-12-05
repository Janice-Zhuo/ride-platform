const basePath = '/api/ride/admin'
const orderModes = ['SOLO', 'POOL']
const commissionRateBps = 1000
const orderStatuses = [
  'MATCHING', 'ACCEPTED', 'DRIVER_ARRIVED', 'IN_PROGRESS',
  'AWAITING_PAYMENT', 'COMPLETED', 'CANCELLED', 'MATCH_FAILED',
]

export function createOrdersDemo({ page, fail, audit, idempotent }) {
  const now = Date.now()
  const point = (latitude, longitude) => ({ latitude, longitude })
  const pickup = point(34.232314, 108.949212)
  const dropoff = point(34.206117, 108.906233)
  const laterStop = point(34.220812, 108.925707)
  const pickupPlace = { name: '长安路上车点', address: '西安市碑林区长安北路' }
  const dropoffPlace = { name: '电子城下车点', address: '西安市雁塔区电子城街道' }

  function sample(orderId, status, mode, fareCents, minutesAgo, extra = {}) {
    return {
      orderId, status, mode, fareCents, pickup, dropoff, seatCount: 1,
      cityId: '610100', cityName: '西安市', pickupPlace, dropoffPlace,
      updatedAt: new Date(now - minutesAgo * 60_000).toISOString(),
      ...extra,
    }
  }

  const orders = [
    sample('ORD-1001', 'COMPLETED', 'SOLO', 2860, 6, { tripId: 'TRIP-200', driverId: 'DRV-001' }),
    sample('ORD-1002', 'COMPLETED', 'POOL', 1720, 12, {
      tripId: 'TRIP-201', driverId: 'DRV-002', dropoff: laterStop,
      dropoffPlace: { name: '科技路下车点', address: '西安市雁塔区科技路' },
    }),
    sample('ORD-1003', 'COMPLETED', 'POOL', 2190, 13, { tripId: 'TRIP-201', driverId: 'DRV-002' }),
    sample('ORD-1004', 'AWAITING_PAYMENT', 'SOLO', 2490, 21, { tripId: 'TRIP-202', driverId: 'DRV-001' }),
    sample('ORD-1005', 'CANCELLED', 'SOLO', 0, 31, { cancelReason: '乘客取消' }),
    sample('ORD-1006', 'IN_PROGRESS', 'SOLO', 1690, 36, { tripId: 'TRIP-203', driverId: 'DRV-003' }),
    sample('ORD-1007', 'ACCEPTED', 'SOLO', 1980, 43, { tripId: 'TRIP-204', driverId: 'DRV-004' }),
    sample('ORD-1008', 'MATCH_FAILED', 'POOL', 0, 57),
    sample('ORD-1009', 'DRIVER_ARRIVED', 'SOLO', 1290, 61, { tripId: 'TRIP-205', driverId: 'DRV-002' }),
    sample('ORD-1010', 'MATCHING', 'SOLO', 1990, 65),
    sample('ORD-1011', 'COMPLETED', 'SOLO', 3850, 78, {
      tripId: 'TRIP-206', driverId: 'DRV-003', pickupPlace: undefined, dropoffPlace: undefined,
    }),
    sample('ORD-1012', 'COMPLETED', 'SOLO', 1350, 90, {
      tripId: 'TRIP-207', driverId: 'DRV-004', cityId: '330100', cityName: '杭州市',
      pickup: point(30.291, 120.211), dropoff: point(30.271, 120.155),
      pickupPlace: { name: '城东上车点', address: '杭州市上城区东宁路' },
      dropoffPlace: { name: '武林下车点', address: '杭州市拱墅区体育场路' },
    }),
  ]
  const accounts = new Map([
    ['ACC-101', 10_000],
    ['ACC-102', 2_800],
    ['ACC-103', 500],
  ])
  const settledPassengers = new Map([
    ['ORD-1001', 'ACC-101'],
    ['ORD-1002', 'ACC-102'],
    ['ORD-1003', 'ACC-103'],
    ['ORD-1011', 'ACC-102'],
    ['ORD-1012', 'ACC-103'],
  ])
  const driverBalances = new Map()
  for (const order of orders) {
    if (!settledPassengers.has(order.orderId)) continue
    const platformNetCents = Math.round(order.fareCents * commissionRateBps / 10_000)
    const driverNetCents = order.fareCents - platformNetCents
    order.settlement = { driverNetCents, platformNetCents, commissionRateBps, ruleVersion: 'demo-flat-10-v1' }
    driverBalances.set(order.driverId, (driverBalances.get(order.driverId) ?? 0) + driverNetCents)
  }
  let nextOperation = 1

  function findOrder(orderId) {
    return orders.find((order) => order.orderId === orderId) ??
      fail(404, 'NOT_FOUND', '订单不存在')
  }

  function listOrders(query) {
    const { cityId, status, mode, tripId, from, to } = query
    const fromTime = from === undefined ? -Infinity : Date.parse(from)
    const toTime = to === undefined ? Infinity : Date.parse(to)
    if ((status && !orderStatuses.includes(status)) || (mode && !orderModes.includes(mode)) ||
        Number.isNaN(fromTime) || Number.isNaN(toTime) || fromTime >= toTime) {
      fail(400, 'INVALID_REQUEST', '筛选条件无效')
    }
    return page(orders.filter((order) => {
      const updated = Date.parse(order.updatedAt)
      return (!cityId || order.cityId === cityId) &&
        (!status || order.status === status) && (!mode || order.mode === mode) &&
        (!tripId || order.tripId === tripId) && updated >= fromTime && updated < toTime
    }).sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)), query)
  }

  function detail(order) {
    if (!order.tripId) return { order, relatedOrderIds: [] }
    const siblings = orders.filter((item) => item.tripId === order.tripId)
    const tripStatus = ['COMPLETED', 'AWAITING_PAYMENT'].includes(order.status) ? 'COMPLETED' :
      order.status === 'IN_PROGRESS' ? 'IN_PROGRESS' : 'ASSIGNED'
    const stops = ['PICKUP', 'DROPOFF'].flatMap((type) => siblings.map((item) => ({
      orderId: item.orderId,
      type,
      point: type === 'PICKUP' ? item.pickup : item.dropoff,
      place: type === 'PICKUP' ? item.pickupPlace : item.dropoffPlace,
      status: tripStatus === 'COMPLETED' || (tripStatus === 'IN_PROGRESS' && type === 'PICKUP')
        ? 'COMPLETED' : 'PENDING',
    }))).map((stop, index) => ({ ...stop, sequence: index + 1 }))
    return {
      order,
      trip: { tripId: order.tripId, driverId: order.driverId, version: 1, status: tripStatus, stops },
      relatedOrderIds: siblings.filter((item) => item.orderId !== order.orderId).map((item) => item.orderId),
    }
  }

  function requireReason(reason) {
    if (typeof reason !== 'string' || !reason.trim()) fail(400, 'INVALID_REQUEST', '请填写原因')
  }

  function receipt(type, accountId, amountCents, orderId) {
    return {
      operationId: 'LED-' + nextOperation++,
      accountId, type, amountCents,
      ...(orderId ? { orderId } : {}),
      createdAt: new Date().toISOString(),
    }
  }

  return (method, path, query = {}, input, key) => {
    const body = input ?? {}
    if (method === 'GET' && path === basePath + '/orders') return listOrders(query)
    if (method === 'POST' && path === basePath + '/grants') {
      return idempotent('grant', key, body, () => {
        const { accountId, amountCents, reason } = body
        requireReason(reason)
        if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {
          fail(400, 'INVALID_REQUEST', '发放金额必须是大于零的整数分')
        }
        if (!accounts.has(accountId)) fail(404, 'ACCOUNT_NOT_FOUND', '演示账户不存在')
        const balance = accounts.get(accountId) + amountCents
        if (!Number.isSafeInteger(balance)) fail(400, 'INVALID_REQUEST', '金额超出可处理范围')
        accounts.set(accountId, balance)
        const result = receipt('GRANT', accountId, amountCents)
        audit('WALLET_GRANT', 'ACCOUNT', accountId)
        return result
      })
    }

    const match = /^\/api\/ride\/admin\/orders\/([^/]+)(\/refunds)?$/.exec(path)
    if (!match) return undefined
    const orderId = decodeURIComponent(match[1])
    if (method === 'GET' && !match[2]) return detail(findOrder(orderId))
    if (method === 'POST' && match[2]) {
      return idempotent('refund', key, { orderId, reason: body.reason }, () => {
        const order = findOrder(orderId)
        requireReason(body.reason)
        const accountId = settledPassengers.get(orderId)
        if (order.status !== 'COMPLETED' || !accountId || order.refundedAt) {
          fail(409, 'REFUND_NOT_ALLOWED', '订单未支付或已退款')
        }
        const balance = accounts.get(accountId) + order.fareCents
        if (!Number.isSafeInteger(balance)) fail(400, 'INVALID_REQUEST', '金额超出可处理范围')
        const result = receipt('REFUND', accountId, order.fareCents, orderId)
        accounts.set(accountId, balance)
        driverBalances.set(order.driverId, driverBalances.get(order.driverId) - order.settlement.driverNetCents)
        const index = orders.indexOf(order)
        orders[index] = {
          ...order,
          settlement: { ...order.settlement, driverNetCents: 0, platformNetCents: 0 },
          refundedAt: result.createdAt,
          updatedAt: result.createdAt,
        }
        audit('ORDER_REFUND', 'ORDER', orderId)
        return result
      })
    }
    return undefined
  }
}
