import { getDemoSession, readDemoAddressPreferences, readDemoRideAccount, readDemoRideNetwork, updateDemoAddressPreferences, updateDemoRideAccount, updateDemoRideNetwork } from './demo-auth.js'
import { addDemoRideNotice, assignedDemoOrders, findOpenDemoOrder, isTripInProgress, updateDemoRideOrders } from './demo-ride.js'
import { getDemoWallet } from './demo-wallet.js'

export const defaultPickupId = 'campus-east'

export const pickupPlaces = [
  { id: defaultPickupId, name: '西工大长安校区 · 东门', address: '西安市长安区 · 西北工业大学', aliases: ['西工大', '东门'], distanceAdjustment: 0, timeAdjustment: 0, fareAdjustment: 0 },
  { id: 'campus-north', name: '西工大长安校区 · 北门', address: '西安市长安区 · 西北工业大学', aliases: ['西工大', '北门'], distanceAdjustment: 1.2, timeAdjustment: 4, fareAdjustment: 2 },
  { id: 'campus-metro', name: '西工大长安校区站', address: '西安市长安区 · 校区周边示例上车点', aliases: ['西工大', '地铁'], distanceAdjustment: -0.8, timeAdjustment: -2, fareAdjustment: -1 },
]

export const destinationPlaces = [
  { id: 'dayan', name: '大雁塔', address: '西安市雁塔区 · 大慈恩寺', distance: '25.6', minutes: 42, solo: 49, pool: 34, x: 76.5, y: 32.94 },
  { id: 'museum', name: '陕西历史博物馆', address: '西安市雁塔区 · 小寨东路', aliases: ['博物馆', '陕历博'], distance: '24.8', minutes: 40, solo: 47, pool: 32, x: 64, y: 24.26 },
  { id: 'qujiang', name: '曲江池遗址公园', address: '西安市曲江新区 · 曲江池南路', aliases: ['曲江池'], distance: '28.4', minutes: 46, solo: 54, pool: 38, x: 78.38, y: 59.56 },
]

export const rideModes = [
  { id: 'solo', label: '独享', detail: '单独用车，直接前往目的地' },
  { id: 'pool', label: '拼车', detail: '与顺路乘客合乘，途中可能增加停靠点' },
]

export const vehicleOffers = [
  { id: 'economy-solo', mode: 'solo', vehicleType: 'ECONOMY', label: '经济快车', detail: '独享车辆，直接前往', fareFactor: 1 },
  { id: 'comfort-solo', mode: 'solo', vehicleType: 'COMFORT', label: '舒适专车', detail: '独享车辆，舒适车型', fareFactor: 1.3 },
  { id: 'economy-pool', mode: 'pool', vehicleType: 'ECONOMY', label: '经济拼车', detail: '与顺路乘客合乘', fareFactor: 1 },
  { id: 'comfort-pool', mode: 'pool', vehicleType: 'COMFORT', label: '舒适拼车', detail: '合乘，优先选择舒适车型', fareFactor: 1.3 },
]

function bookingUrl(path, fields) {
  const query = Object.entries(fields)
    .filter(([, value]) => typeof value === 'string' && value.length)
    .map(([key, value]) => key + '=' + encodeURIComponent(value))
    .join('&')
  return query ? path + '?' + query : path
}

export function bookingAddressUrl({ pickupId = defaultPickupId, destinationId, mode = 'solo', field } = {}) {
  return bookingUrl('/pages/ride-address/index', { pickupId, destinationId, mode, field })
}

export function bookingConfirmUrl({ pickupId, destinationId, mode, replaceOrderId }) {
  return bookingUrl('/pages/ride-confirm/index', { pickupId, destinationId, mode, replaceOrderId })
}

export function passengerOrderUrl(order) {
  const path = isTripInProgress(order) ? '/pages/trip-active/index' : '/pages/trip-detail/index'
  return bookingUrl(path, { orderId: String(order.id) })
}

export function refreshDemoRideOrders() {
  const session = getDemoSession()
  if (!session) updateDemoRideOrders([])
  else if (session.activeRole === 'driver') updateDemoRideOrders(assignedDemoOrders(readDemoRideNetwork()))
  else updateDemoRideOrders(readDemoRideAccount().orders)
}

export function getPassengerOrder(orderId) {
  if (getDemoSession()?.activeRole !== 'passenger') return null
  return readDemoRideAccount().orders.find((order) => String(order.id) === String(orderId)) ?? null
}

function storeRideOrders(update) {
  const result = updateDemoRideAccount((account) => ({ ...account, orders: update(account.orders) }))
  updateDemoRideOrders(result.orders)
}

function changeRideOrder(orderId, update) {
  let updated
  storeRideOrders((orders) => {
    const original = orders.find((order) => String(order.id) === String(orderId))
    if (!original) throw new Error('未找到这笔订单')
    updated = update(original)
    return orders.map((order) => order === original ? updated : order)
  })
  return updated
}

export function cancelPassengerOrder(orderId) {
  if (getDemoSession()?.activeRole !== 'passenger') throw new Error('请在乘客模式下取消行程')
  const order = changeRideOrder(orderId, (current) => {
    if (!['waiting', 'accepted', 'arrived'].includes(current.status)) throw new Error('当前状态无法取消行程')
    return { ...current, status: 'cancelled', cancelledAt: Date.now() }
  })
  addDemoRideNotice(order)
  return order
}

const nextDriverStatus = { accepted: 'arrived', arrived: 'in_trip', in_trip: 'completed' }
const fixtureVehicle = { label: '已登记轿车', seatCount: 4 }

function requireDemoDriver() {
  const session = getDemoSession()
  if (session?.activeRole !== 'driver') throw new Error('请在司机模式下操作')
  if (!(session.profile.driverApproved || session.profile.driverApplication?.status === 'APPROVED')) {
    throw new Error('司机资质审核通过后才能操作')
  }
  return session.profile
}

function availableOffers(network) {
  const { declinedOrderIds = [], declinedOrderId } = network.current.rides.driverWork ?? {}
  const candidates = network.residents.flatMap((resident) => resident.rides.orders)
    .filter((order) => order.status === 'waiting' && !declinedOrderIds.includes(order.id) && order.id !== declinedOrderId)
  return candidates.sort((a, b) => a.id - b.id)
}

function matchingPassenger(offers, first) {
  return offers.find((order) => order.id !== first.id && order.mode === 'pool' &&
    order.pickupId === first.pickupId && order.place.id === first.place.id &&
    (order.vehicleType ?? 'ECONOMY') === (first.vehicleType ?? 'ECONOMY'))
}

function driverWorkbench(network, profile) {
  const work = network.current.rides.driverWork ?? {}
  const vehicle = work.vehicle ?? (profile.driverApproved ? fixtureVehicle : null)
  const online = Boolean(work.online && vehicle)
  const orders = assignedDemoOrders(network)
  const active = orders.find((order) => Object.hasOwn(nextDriverStatus, order.status))
  const task = active ? tripView(orders, active.id) : null
  const offers = online && !task ? availableOffers(network) : []
  const candidate = offers.find((order) => order.mode === 'solo' || matchingPassenger(offers, order))
  const peer = candidate?.mode === 'pool' ? matchingPassenger(offers, candidate) : null
  const offer = candidate
    ? { ...candidate, orderCount: peer ? 2 : 1, groupPrice: candidate.price + (peer?.price ?? 0) }
    : null
  const latestTrip = orders.find((order) => order.status === 'completed') ?? null
  return { city: '西安市', online, vehicle, offer, task, latestTrip }
}

export function getDemoDriverWorkbench() {
  const profile = requireDemoDriver()
  return driverWorkbench(readDemoRideNetwork(), profile)
}

export function setDemoDriverOnline(online) {
  const profile = requireDemoDriver()
  return updateDemoRideNetwork((network) => {
    const { vehicle, task } = driverWorkbench(network, profile)
    if (online && !vehicle) throw new Error('绑定车辆后才能上线接单')
    if (!online && task) throw new Error('请先完成当前接送任务')
    const rides = network.current.rides
    rides.driverWork = { ...rides.driverWork, online: Boolean(online) }
    return driverWorkbench(network, profile)
  })
}

export function driverTripUrl(order) {
  return bookingUrl('/pages/driver-trip/index', { orderId: String(order.driverTripId ?? order.id) })
}

function tripView(orders, orderId) {
  const anchor = orders.find((order) => String(order.id) === String(orderId))
  if (!anchor) return null
  const tripId = anchor.driverTripId ?? anchor.id
  const passengers = orders.filter((order) => (order.driverTripId ?? order.id) === tripId)
    .sort((a, b) => (a.pickupSequence ?? 0) - (b.pickupSequence ?? 0))
    .map((order, index) => ({ ...order, label: passengersLabel(index) }))
  const current = passengers.find((order) => ['accepted', 'arrived'].includes(order.status)) ??
    passengers.find((order) => order.status === 'in_trip')
  const aggregate = current ?? passengers.find((order) => order.status === 'completed') ?? passengers[0]
  const stops = ['pickup', 'dropoff'].flatMap((kind) => passengers.map((order) => {
    const pickedUp = ['in_trip', 'completed'].includes(order.status)
    const done = kind === 'pickup' ? pickedUp : order.status === 'completed'
    const isCurrent = current?.id === order.id && (kind === 'pickup' ? !pickedUp : pickedUp)
    const state = order.status === 'cancelled' ? 'cancelled' : done ? 'done' : isCurrent ? 'current' : 'pending'
    return {
      orderId: order.id, label: order.label, kind, state,
      placeName: kind === 'pickup' ? order.pickup : order.place.name,
    }
  }))
  return { ...aggregate, id: tripId, orderId: aggregate.id, tripId, stops, passengers }
}

function passengersLabel(index) {
  return '乘客 ' + (index + 1)
}

export function getDemoDriverTrip(orderId) {
  requireDemoDriver()
  return tripView(assignedDemoOrders(readDemoRideNetwork()), orderId)
}

function notifyDriverUpdate(network, order, status) {
  if (network.current.rides.orders.some((candidate) => candidate.id === order.id)) addDemoRideNotice(order, status)
}

function refreshDriverHistory() {
  updateDemoRideOrders(assignedDemoOrders(readDemoRideNetwork()))
}

export function acceptDemoDriverOffer(orderId) {
  const profile = requireDemoDriver()
  const result = updateDemoRideNetwork((network) => {
    const { offer } = driverWorkbench(network, profile)
    if (!offer || String(offer.id) !== String(orderId)) throw new Error('订单已更新，请重新查看')
    const peer = offer.mode === 'pool' ? matchingPassenger(availableOffers(network), offer) : null
    const pickupIds = peer ? [offer.id, peer.id] : [offer.id]
    const acceptedAt = Date.now()
    for (const resident of network.residents) {
      resident.rides.orders = resident.rides.orders.map((order) => {
        const pickupSequence = pickupIds.indexOf(order.id)
        if (pickupSequence < 0) return order
        return { ...order, driverOwner: network.current.owner, driverTripId: offer.id, pickupSequence, acceptedAt, status: 'accepted' }
      })
    }
    return { network, trip: tripView(assignedDemoOrders(network), offer.id) }
  })
  for (const order of result.trip.passengers) notifyDriverUpdate(result.network, order)
  refreshDriverHistory()
  return result.trip
}

export function rejectDemoDriverOffer(orderId) {
  const profile = requireDemoDriver()
  return updateDemoRideNetwork((network) => {
    const { offer } = driverWorkbench(network, profile)
    if (!offer || String(offer.id) !== String(orderId)) throw new Error('订单已更新，请重新查看')
    const rides = network.current.rides
    rides.driverWork = {
      ...rides.driverWork,
      declinedOrderIds: [...(rides.driverWork?.declinedOrderIds ?? []), offer.id],
    }
    return driverWorkbench(network, profile)
  })
}

function changeDriverOrder(orderId, change) {
  const result = updateDemoRideNetwork((network) => {
    const orders = assignedDemoOrders(network)
    const current = tripView(orders, orderId)
    if (!current) throw new Error('未找到该接送任务')
    const updated = change(current, orders)
    for (const resident of network.residents) {
      resident.rides.orders = resident.rides.orders.map((order) => order.id === updated.id ? updated : order)
    }
    return { network, order: updated, trip: tripView(assignedDemoOrders(network), orderId) }
  })
  refreshDriverHistory()
  return result
}

export function advanceDemoDriverOrder(expectedStatus, tripId, passengerOrderId) {
  requireDemoDriver()
  const result = changeDriverOrder(tripId, (trip, orders) => {
    const next = nextDriverStatus[expectedStatus]
    if (!next || trip.status !== expectedStatus ||
        (passengerOrderId != null && String(passengerOrderId) !== String(trip.orderId))) {
      throw new Error('行程状态已更新，请重试')
    }
    const order = orders.find((entry) => entry.id === trip.orderId)
    return next === 'completed'
      ? { ...order, status: next, completedAt: Date.now(), paymentStatus: 'unpaid' }
      : { ...order, status: next }
  })
  notifyDriverUpdate(result.network, result.order)
  return result.trip
}

export function requestDemoTripPayment(orderId) {
  requireDemoDriver()
  let changed = false
  const result = changeDriverOrder(orderId, (trip, orders) => {
    const order = orders.find((entry) => String(entry.id) === String(orderId))
    if (order.status !== 'completed' || ['paid', 'refunded'].includes(order.paymentStatus)) {
      throw new Error('当前订单无需提醒支付')
    }
    if (order.paymentRequestedAt) return order
    changed = true
    return { ...order, paymentRequestedAt: Date.now() }
  })
  if (changed) notifyDriverUpdate(result.network, result.order, 'payment_requested')
  return result.trip
}

export { getDemoDriverEarnings } from './demo-wallet.js'

export function payPassengerOrder(orderId) {
  const session = getDemoSession()
  if (session?.activeRole !== 'passenger') throw new Error('请在乘客模式下支付')
  const existing = getPassengerOrder(orderId)
  if (existing?.paymentStatus === 'paid') return existing
  const order = changeRideOrder(orderId, (current) => {
    if (current.status !== 'completed' || current.paymentStatus === 'refunded') throw new Error('当前订单无需支付')
    if (getDemoWallet(session).balanceCents < current.price * 100) {
      const error = new Error('平台余额不足')
      error.code = 'INSUFFICIENT_BALANCE'
      throw error
    }
    return { ...current, paymentStatus: 'paid', paidAt: Date.now() }
  })
  addDemoRideNotice(order, 'paid')
  return order
}

export function getDemoQuote(pickupId, destinationId, mode, vehicleType = "ECONOMY") {
  const pickup = pickupPlaces.find((place) => place.id === pickupId)
  const destination = destinationPlaces.find((place) => place.id === destinationId)
  const vehicle = vehicleOffers.find((offer) => offer.mode === mode && offer.vehicleType === vehicleType)
  if (!pickup || !destination || !vehicle) return null

  return {
    pickup,
    destination,
    distance: (Number(destination.distance) + pickup.distanceAdjustment).toFixed(1),
    minutes: destination.minutes + pickup.timeAdjustment,
    price: Math.round((destination[mode] + pickup.fareAdjustment) * vehicle.fareFactor),
    mode,
    vehicleType,
    vehicleLabel: vehicle.label,
  }
}

export function createDemoOrder(pickupId, destinationId, mode, vehicleType = 'ECONOMY', replaceOrderId = '') {
  if (getDemoSession()?.activeRole !== 'passenger') throw new Error('请在乘客模式下叫车')

  const quote = getDemoQuote(pickupId, destinationId, mode, vehicleType)
  if (!quote) throw new Error('请重新选择出发点和目的地')

  const createdAt = Date.now()
  const newestOrderId = readDemoRideNetwork().residents.reduce((newest, resident) =>
    Math.max(newest, Number(resident.rides.orders[0]?.id ?? 0)), 0)
  const order = {
    createdAt,
    pickupId,
    pickup: quote.pickup.name,
    place: quote.destination,
    distance: quote.distance,
    minutes: quote.minutes,
    mode,
    price: quote.price,
    vehicleType: quote.vehicleType,
    vehicleLabel: quote.vehicleLabel,
    status: 'waiting',
  }
  let replaced
  storeRideOrders((orders) => {
    const current = findOpenDemoOrder(orders)
    if (replaceOrderId) {
      if (String(current?.id) !== replaceOrderId || current.status !== 'waiting' ||
          current.mode !== 'pool' || mode !== 'solo') throw new Error('拼车状态已更新，请返回查看')
      replaced = { ...current, status: 'cancelled', cancelledAt: Date.now() }
    } else if (current) {
      throw new Error('已有订单，请先处理当前行程')
    }
    order.id = Math.max(createdAt, newestOrderId + 1)
    return [order, ...orders.map((entry) => replaced?.id === entry.id ? replaced : entry)]
  })
  if (replaced) addDemoRideNotice(replaced)
  addDemoRideNotice(order)
  try {
    recordAddressUsage(pickupId, destinationId)
  } catch {
    // A local preference storage failure must not undo an accepted order.
  }
  return order
}


const addressKinds = ['pickup', 'destination']
const addressSlots = ['home', 'work', 'school']

function placesFor(kind) {
  if (kind === 'pickup') return pickupPlaces
  if (kind === 'destination') return destinationPlaces
  throw new Error('不支持的地址类型')
}

function cleanAddressPreferences(raw) {
  const result = {}
  for (const kind of addressKinds) {
    const places = placesFor(kind)
    const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw[kind] : null
    const shortcuts = {}
    const history = {}
    for (const slot of addressSlots) {
      const id = source?.shortcuts?.[slot]
      if (typeof id === 'string' && places.some((place) => place.id === id)) shortcuts[slot] = id
    }
    for (const place of places) {
      const item = source?.history?.[place.id]
      if (item && Number.isSafeInteger(item.count) && item.count > 0 &&
          Number.isFinite(item.lastUsed) && item.lastUsed > 0) {
        history[place.id] = { count: item.count, lastUsed: item.lastUsed }
      }
    }
    result[kind] = { shortcuts, history }
  }
  return result
}

export function getAddressPreferences(kind) {
  const places = placesFor(kind)
  let data
  try {
    data = cleanAddressPreferences(readDemoAddressPreferences())[kind]
  } catch {
    data = cleanAddressPreferences(null)[kind]
  }
  const shortcuts = {}
  for (const slot of addressSlots) {
    shortcuts[slot] = places.find((place) => place.id === data.shortcuts[slot]) ?? null
  }
  const used = places.filter((place) => data.history[place.id])
  used.sort((a, b) => data.history[b.id].count - data.history[a.id].count ||
    data.history[b.id].lastUsed - data.history[a.id].lastUsed || a.id.localeCompare(b.id))
  return {
    shortcuts,
    recommendations: used.length
      ? used.map((place) => ({ ...place, reason: '叫车记录' }))
      : places,
    personalized: used.length > 0,
  }
}

export function saveAddressShortcut(kind, slot, placeId) {
  const places = placesFor(kind)
  if (!addressSlots.includes(slot)) throw new Error('不支持的快捷地址')
  if (typeof placeId !== 'string' || !places.some((place) => place.id === placeId)) {
    throw new Error('请选择有效的地址')
  }
  updateDemoAddressPreferences((raw) => {
    const data = cleanAddressPreferences(raw)
    data[kind].shortcuts[slot] = placeId
    return data
  })
}

function recordAddressUsage(pickupId, destinationId) {
  updateDemoAddressPreferences((raw) => {
    const data = cleanAddressPreferences(raw)
    const now = Date.now()
    for (const [kind, id] of [['pickup', pickupId], ['destination', destinationId]]) {
      if (!placesFor(kind).some((place) => place.id === id)) continue
      const previous = data[kind].history[id]
      data[kind].history[id] = {
        count: Math.min((previous?.count ?? 0) + 1, Number.MAX_SAFE_INTEGER),
        lastUsed: now,
      }
    }
    return data
  })
}
