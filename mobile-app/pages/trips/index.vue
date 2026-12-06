<script setup>
import RideTabBar from '../../components/RideTabBar.vue'
import { computed, ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { getDemoSession } from '../../services/demo-auth.js'
import { demoRideOrders, isTripInProgress, isUnpaidDemoOrder, orderFilters, selectedOrderFilter } from '../../services/demo-ride.js'
import { driverTripUrl, passengerOrderUrl, refreshDemoRideOrders } from '../../services/demo-booking.js'

const session = ref(null)
const isDriver = computed(() => session.value?.activeRole === 'driver')
const emptyLabels = { all: '暂无订单', upcoming: '暂无待出发订单', unpaid: '暂无待支付订单', history: '暂无历史行程' }
const filters = [...orderFilters, { id: 'history', label: '历史行程' }]
const statusLabels = { waiting: '待接单', accepted: '司机接驾中', arrived: '等待上车', in_trip: '行程中', cancelled: '已取消' }
const visibleOrders = computed(() => demoRideOrders.value.filter((order) => {
  if (selectedOrderFilter.value === 'unpaid') return isUnpaidDemoOrder(order)
  if (selectedOrderFilter.value === 'upcoming') return isTripInProgress(order) && order.status !== 'in_trip'
  if (selectedOrderFilter.value === 'history') return !isTripInProgress(order)
  return true
}))
const orderGroups = computed(() => [
  { id: 'current', label: '当前行程', orders: visibleOrders.value.filter(isTripInProgress) },
  { id: 'history', label: '历史行程', orders: visibleOrders.value.filter((order) => !isTripInProgress(order)) },
].filter((group) => group.orders.length))

function orderTime(order) {
  const value = order.createdAt
  if (!value) return '时间暂无记录'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '时间暂无记录'
  const pad = (part) => String(part).padStart(2, '0')
  return `${date.getFullYear()}年${pad(date.getMonth() + 1)}月${pad(date.getDate())}日 ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function orderStatus(order) {
  if (isUnpaidDemoOrder(order)) return isDriver.value ? '待乘客支付' : '待支付'
  if (order.paymentStatus === 'refunded') return '已退款'
  if (order.paymentStatus === 'paid') return '已支付'
  return statusLabels[order.status] ?? '已完成'
}

function openOrder(order) {
  uni.navigateTo({ url: isDriver.value ? driverTripUrl(order) : passengerOrderUrl(order) })
}

function openEarnings() {
  uni.navigateTo({ url: '/pages/driver-earnings/index' })
}

function openWorkbench() {
  uni.navigateTo({ url: '/pages/driver-workbench/index' })
}

onShow(() => {
  session.value = getDemoSession()
  if (!session.value) {
    uni.reLaunch({ url: '/pages/login/index' })
    return
  }
  refreshDemoRideOrders()
  uni.hideTabBar({ animation: false })
})

function openHome() {
  uni.switchTab({ url: '/pages/index/index' })
}
</script>

<template>
  <view v-if="session" class="trips-page ride-tab-page">
    <view class="trips-top">
      <view class="top-inner"><text class="trips-title" role="heading" aria-level="1">行程</text><button v-if="isDriver" class="earnings-link" @click="openEarnings">收益明细 ›</button></view>
    </view>
    <view class="trips-content">
      <view class="filter-row" aria-label="按订单状态筛选">
        <button v-for="filter in filters" :key="filter.id" class="order-filter"
          :class="{ 'filter-selected': selectedOrderFilter === filter.id }" :aria-pressed="selectedOrderFilter === filter.id"
          @click="selectedOrderFilter = filter.id"><text>{{ filter.label }}</text></button>
      </view>

      <view v-if="visibleOrders.length" class="order-groups">
        <view v-for="group in orderGroups" :key="group.id" class="order-group">
          <view class="group-heading"><text>{{ group.label }}</text><text class="group-count">{{ group.orders.length }} 单</text></view>
          <view class="order-stack">
            <view v-for="order in group.orders" :key="order.id" class="order-card">
              <view class="order-top">
                <text class="order-kind">{{ order.vehicleLabel ?? (order.mode === 'pool' ? '拼车' : '独享') }}</text>
                <text class="order-status">{{ orderStatus(order) }}</text>
              </view>
              <text class="order-time">{{ orderTime(order) }}</text>
              <view class="route">
                <view class="route-row"><view class="route-point start-point" /><text>{{ order.pickup }}</text></view>
                <view class="route-row"><view class="route-point end-point" /><text>{{ order.place.name }}</text></view>
              </view>
              <view class="order-fare"><text>{{ order.status === 'completed' ? '行程费用' : '预估费用' }}</text><text class="fare">¥{{ order.price }}</text></view>
              <button v-if="!isDriver" class="trip-action view-order" @click="openOrder(order)">
                <text>{{ isTripInProgress(order) ? '查看当前行程' : isUnpaidDemoOrder(order) ? '查看账单与支付' : '查看详情' }}</text>
              </button>
              <button v-else-if="order.status === 'waiting'" class="trip-action" @click="openWorkbench"><text>打开工作台</text></button>
              <button v-else-if="order.status !== 'cancelled' || order.acceptedAt" class="trip-action view-driver-order" @click="openOrder(order)"><text>查看接送行程</text></button>
            </view>
          </view>
        </view>
      </view>

      <view v-else class="order-card empty-panel">
        <view class="empty-mark"><image class="empty-icon" src="/static/tabbar/trips-active.png" mode="aspectFit" /></view>
        <text class="empty-title">{{ emptyLabels[selectedOrderFilter] }}</text>
        <text class="order-note">{{ isDriver ? '接单后，订单会显示在这里。' : '叫车后，订单会显示在这里。' }}</text>
        <button class="trip-action empty-action" @click="isDriver ? openWorkbench() : openHome()"><text>{{ isDriver ? '打开工作台' : '去叫车' }}</text></button>
      </view>
    </view>
    <RideTabBar active="trips" />
  </view>
</template>

<style scoped>
.trips-page {
  min-height: calc(100vh - var(--window-bottom, 0px));
  min-height: calc(100dvh - var(--window-bottom, 0px));
  background: var(--ride-background);
  color: var(--ride-ink);
  font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
}
.trips-page view, .trips-page button { box-sizing: border-box; }
.trips-page button { margin: 0; line-height: 1.35; font-family: inherit; }
.trips-page button::after { border: 0; }
.trips-page button:focus-visible { outline: 2px solid var(--ride-primary); outline-offset: 2px; }
.trips-top { padding-top: var(--status-bar-height, 0px); border-bottom: 1px solid var(--ride-line); background: var(--ride-surface); }
.top-inner { display: flex; align-items: center; justify-content: space-between; max-width: 540px; min-height: 58px; margin: 0 auto; padding: 0 16px; }
.trips-page .earnings-link { padding: 6px 0 6px 12px; background: transparent; color: var(--ride-primary-strong); font-size: 13px; font-weight: 650; }
.trips-title { font-size: 20px; font-weight: 750; letter-spacing: -.02em; }
.trips-content { max-width: 540px; margin: 0 auto; padding: 19px 16px 24px; }
.filter-row { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 7px; margin-bottom: 12px; }
.trips-page .order-filter { display: flex; align-items: center; justify-content: center; min-height: 41px; padding: 5px; border: 1px solid var(--ride-line); border-radius: 8px; color: var(--ride-muted); background: var(--ride-surface); font-size: 13px; white-space: nowrap; }
.trips-page .filter-selected { border-color: var(--ride-active-line); color: var(--ride-primary-strong); background: var(--ride-soft); font-weight: 680; }
.order-groups { display: grid; gap: 18px; }
.group-heading { display: flex; align-items: baseline; justify-content: space-between; margin: 2px 1px 9px; font-size: 14px; font-weight: 700; }
.group-count { color: var(--ride-muted); font-size: 12px; font-weight: 400; }
.order-stack { display: grid; gap: 12px; }
.order-card { display: flex; flex-direction: column; gap: 13px; padding: 16px; border: 1px solid var(--ride-line); border-radius: 13px; background: var(--ride-surface); }
.order-top, .order-fare { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.order-kind, .empty-title { font-size: 16px; font-weight: 700; }
.order-time { margin-top: -7px; color: var(--ride-muted); font-size: 12px; font-variant-numeric: tabular-nums; }
.order-status { padding: 3px 7px; border-radius: 5px; background: var(--ride-soft); color: var(--ride-primary-strong); font-size: 12px; font-weight: 660; }
.route { display: flex; flex-direction: column; gap: 10px; }
.route-row { display: flex; align-items: center; gap: 9px; font-size: 14px; }
.route-point { flex: 0 0 8px; width: 8px; height: 8px; border-radius: 50%; background: var(--ride-primary); }
.end-point { border-radius: 2px; background: var(--ride-ink); }
.order-fare { padding-top: 10px; border-top: 1px solid var(--ride-line); color: var(--ride-muted); font-size: 13px; }
.fare { color: var(--ride-primary-strong); font-size: 20px; font-weight: 740; font-variant-numeric: tabular-nums; }
.order-note { color: var(--ride-muted); font-size: 13px; line-height: 1.55; }
.trips-page .trip-action { display: flex; align-items: center; justify-content: center; min-height: 43px; padding: 8px 14px; border-radius: 8px; background: var(--ride-primary); color: var(--ride-on-primary); font-size: 14px; font-weight: 670; }
.empty-panel { align-items: center; gap: 8px; padding: 29px 11px 25px; text-align: center; }
.empty-mark { display: grid; place-items: center; width: 46px; height: 46px; margin-bottom: 5px; border-radius: 12px; background: var(--ride-soft); }
.empty-icon { width: 24px; height: 24px; }
.trips-page .empty-action { min-width: 108px; margin-top: 5px; }
</style>
