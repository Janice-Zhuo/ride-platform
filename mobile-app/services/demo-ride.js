import { ref } from 'vue'

// The account store owns the records. These refs keep open tabs in sync.
export const demoOrder = ref(null)
export const demoRideOrders = ref([])

export function isTripInProgress(order) {
  return ['waiting', 'accepted', 'arrived', 'in_trip'].includes(order?.status)
}

export function isUnpaidDemoOrder(order) {
  return order?.status === 'completed' && !['paid', 'refunded'].includes(order.paymentStatus)
}

export function findOpenDemoOrder(orders) {
  return orders.find((order) => isTripInProgress(order) || isUnpaidDemoOrder(order)) ?? null
}

export function updateDemoRideOrders(orders) {
  demoRideOrders.value = orders
  demoOrder.value = findOpenDemoOrder(orders)
}

export const orderFilters = [
  { id: 'all', label: '全部订单', icon: 'trip' },
  { id: 'upcoming', label: '待出发', icon: 'time' },
  { id: 'unpaid', label: '待支付', icon: 'wallet' },
]
export const selectedOrderFilter = ref('all')

export const demoRideNotices = ref([])

const noticesByStatus = {
  waiting: { title: '已发起叫车', description: '正在等待司机接单。' },
  accepted: { title: '司机已接单', description: '已有司机接单，请关注接驾进度。' },
  arrived: { title: '司机已到达', description: '请前往上车点。' },
  in_trip: { title: '行程已开始', description: '车辆正在前往目的地。' },
  cancelled: { title: '行程已取消', description: '已取消。' },
  payment_requested: { title: '司机提醒支付', description: '车费待支付，可打开行程账单查看。' },
  paid: { title: '行程已支付', description: '车费已从平台余额扣除。' },
  completed: { title: '行程已送达', description: '已送达，可以在行程页查看订单状态和费用。' },
}

export function addDemoRideNotice(order, status = order.status) {
  const notice = noticesByStatus[status]
  if (!notice) return
  demoRideNotices.value.unshift({
    id: order.id + '-' + status,
    orderId: order.id,
    title: notice.title,
    body: '前往' + order.place.name + '的订单' + notice.description,
    createdAt: Date.now(),
    read: false,
  })
}

export function resetDemoRide() {
  updateDemoRideOrders([])
  selectedOrderFilter.value = 'all'
  demoRideNotices.value = []
}


export function assignedDemoOrders({ residents, current }) {
  return residents.flatMap((resident) => resident.rides.orders.filter((order) =>
    order.driverOwner === current.owner || (!order.driverOwner && resident.active &&
      (['accepted', 'arrived', 'in_trip', 'completed'].includes(order.status) || Boolean(order.acceptedAt))),
  )).sort((a, b) => b.id - a.id)
}
