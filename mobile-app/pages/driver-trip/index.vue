<script setup>
import { computed, ref } from 'vue'
import { onLoad, onShow, onHide, onUnload } from '@dcloudio/uni-app'
import { getDemoSession } from '../../services/demo-auth.js'
import { defaultPickupId, getDemoDriverTrip, advanceDemoDriverOrder, requestDemoTripPayment } from '../../services/demo-booking.js'

const orderId = ref('')
const order = ref(null)
const loading = ref(true)
const error = ref('')
const busy = ref(false)
let visible = false
let timer = null
const status = computed(() => order.value?.status || '')
const stops = computed(() => order.value?.stops || [])
const passengers = computed(() => order.value?.passengers || [])
const currentStop = computed(() => stops.value.find((stop) => stop.state === 'current'))
const state = computed(() => ({
  accepted: { title: '前往接乘客', hint: '请前往上车点，抵达后告知乘客', action: '已到达上车点' },
  arrived: { title: '已到达上车点', hint: '请确认乘客上车', action: '确认乘客上车' },
  in_trip: { title: '前往目的地', hint: '请将乘客送达目的地', action: '确认送达' },
  completed: { title: '行程已完成', hint: '可查看各乘客的车费与支付状态' },
  cancelled: { title: '行程已取消', hint: '该行程无需继续行驶' },
}[status.value] || { title: '行程状态更新中', hint: '请刷新后查看' }))
const actionAvailable = computed(() => !!state.value.action && !!currentStop.value &&
  (status.value === 'in_trip' ? currentStop.value.kind === 'dropoff' : currentStop.value.kind === 'pickup'))
const illustrated = computed(() => Boolean(order.value?.place?.id) &&
  passengers.value.every((passenger) =>
    (!passenger.pickupId || passenger.pickupId === defaultPickupId) && passenger.place?.id === order.value.place.id))
const mapImage = computed(() => illustrated.value ? `/static/demo/${order.value.place.id}.webp` : '/static/demo/xian-overview.webp')
const currentDestination = computed(() => currentStop.value?.placeName || '')
const destinationLabel = computed(() => currentStop.value?.kind === 'pickup' ? '上车点' : '目的地')
function paymentLabel(passenger) {
  if (passenger.paymentStatus === 'paid') return '已支付'
  if (passenger.paymentStatus === 'refunded') return '已退款'
  if (passenger.status === 'cancelled') return '无需支付'
  return passenger.status === 'completed' ? '待支付' : '未出账'
}
function canRemind(passenger) { return passenger.status === 'completed' && passenger.paymentStatus !== 'paid' && passenger.paymentStatus !== 'refunded' && !passenger.paymentRequestedAt }
function stopLabel(stop) { return ({ done: '已完成', current: '当前', pending: '待前往', cancelled: '已取消' })[stop.state] || '' }
function stopTimer() { if (timer) clearInterval(timer); timer = null }
function refresh() {
  try {
    const next = getDemoDriverTrip(orderId.value)
    if (!next) throw new Error('未找到该行程，或当前账号无法查看。')
    order.value = next
    error.value = ''
  } catch (e) {
    order.value = null
    error.value = e?.message || '行程暂时无法加载，请重试。'
    stopTimer()
  } finally { loading.value = false }
}
function retry() { loading.value = true; refresh(); startTimer() }
function startTimer() { stopTimer(); if (visible && order.value) timer = setInterval(refresh, 3000) }
function goBack() {
  const pages = getCurrentPages()
  if (pages.length > 1) uni.navigateBack({ fail: () => uni.reLaunch({ url: '/pages/driver-workbench/index' }) })
  else uni.reLaunch({ url: '/pages/driver-workbench/index' })
}
function copyDestination() {
  if (!currentDestination.value) return
  uni.setClipboardData({ data: currentDestination.value, success: () => uni.showToast({ title: '地址已复制，可粘贴到导航应用', icon: 'none' }) })
}
function openNavigation() {
  if (!currentDestination.value) return
  const url = 'https://uri.amap.com/search?keyword=' + encodeURIComponent(currentDestination.value) + '&city=' + encodeURIComponent('西安') + '&src=ride-platform&callnative=1'
  // #ifdef H5
  const opened = window.open(url, '_blank')
  if (opened) opened.opener = null
  else uni.showToast({ title: '无法打开地图，请复制地址', icon: 'none' })
  // #endif
  // #ifdef APP-PLUS
  plus.runtime.openURL(url, () => uni.showToast({ title: '无法打开地图，请复制地址', icon: 'none' }))
  // #endif
}
function advance() {
  if (busy.value || !actionAvailable.value) return
  const expected = status.value
  const tripId = order.value.tripId || orderId.value
  const targetId = order.value.orderId
  const perform = () => {
    busy.value = true
    try {
      const latest = getDemoDriverTrip(orderId.value)
      if (!latest || latest.status !== expected || latest.orderId !== targetId) throw new Error('行程状态已更新，请确认当前站点')
      order.value = advanceDemoDriverOrder(expected, tripId, targetId); error.value = ''
    } catch (e) { refresh(); uni.showToast({ title: e?.message || '操作失败，请重试', icon: 'none' }) }
    finally { busy.value = false }
  }
  if (expected === 'in_trip') {
    busy.value = true
    uni.showModal({
      title: '确认送达', content: `确认${currentStop.value?.label || '乘客'}已到达目的地？确认后将生成待支付账单。`,
      confirmText: '确认送达', confirmColor: '#2449d8',
      success: (result) => { if (result.confirm) perform() },
      complete: () => { busy.value = false },
    })
  } else perform()
}
function remindPayment(passenger) {
  if (busy.value || !canRemind(passenger)) return
  busy.value = true
  try { order.value = requestDemoTripPayment(passenger.id); uni.showToast({ title: '已提醒乘客支付', icon: 'none' }) }
  catch (e) { refresh(); uni.showToast({ title: e?.message || '提醒失败，请重试', icon: 'none' }) }
  finally { busy.value = false }
}
onLoad((query) => { orderId.value = String(query?.orderId || '') })
onShow(() => {
  visible = true
  const session = getDemoSession()
  if (!session) { uni.reLaunch({ url: '/pages/login/index' }); return }
  if (session.activeRole !== 'driver') { error.value = '请切换至司机身份后查看行程。'; loading.value = false; return }
  refresh(); startTimer()
})
onHide(() => { visible = false; stopTimer() })
onUnload(() => { visible = false; stopTimer() })
</script>

<template>
  <view class="page">
    <view class="topbar"><button class="back" aria-label="返回" @click="goBack">‹</button><text class="top-title" role="heading" aria-level="1">接送行程</text><view class="top-space" /></view>
    <view v-if="loading" class="empty"><text class="empty-title">正在加载行程</text><text class="muted">请稍候</text></view>
    <view v-else-if="error" class="empty"><text class="empty-title">暂时无法查看行程</text><text class="muted">{{ error }}</text><button class="primary" @click="retry">重新加载</button><button class="secondary" @click="goBack">返回工作台</button></view>
    <template v-else-if="order">
      <view class="map" role="img" :aria-label="illustrated ? '行程路线示意图' : '城市地图示意图'">
        <image class="map-image" :src="mapImage" mode="scaleToFill" />
        <view v-if="illustrated" class="marker start" /><view v-if="illustrated" class="marker end" :style="{ left: order.place.x + '%', top: order.place.y + '%' }" />
        <view class="map-tag">{{ illustrated ? '路线示意' : '地图示意' }}</view>
      </view>
      <view class="sheet">
        <view class="heading"><text class="title">{{ state.title }}</text><text class="mode">{{ order.mode === 'pool' ? '拼车' : '独享' }}</text></view>
        <text class="hint">{{ state.hint }}</text>
        <view v-if="currentStop" class="next-stop">
          <view class="next-main"><text class="next-label">{{ status === 'arrived' ? '当前停靠' : '下一站' }} · {{ destinationLabel }} · {{ currentStop.label }}</text><text class="next-name">{{ currentDestination }}</text></view>
          <view class="next-actions"><button class="navigate" @click="openNavigation">打开地图</button><button class="copy" @click="copyDestination">复制地址</button></view>
        </view>
        <view v-else class="no-stop">{{ status === 'cancelled' ? '行程已取消' : '暂无待前往站点' }}</view>
        <view class="route-header"><text>行程路线</text><text class="route-distance">按实际接送顺序</text></view>
        <view class="route-list"><view v-for="(stop, index) in stops" :key="stop.orderId + '-' + stop.kind" class="stop-row" :class="'stop-' + stop.state"><view class="stop-marker" /><view class="stop-main"><text class="route-label">{{ String(index + 1).padStart(2, '0') }} · {{ stop.label }} · {{ stop.kind === 'pickup' ? '上车' : '送达' }}</text><text class="route-name">{{ stop.placeName }}</text></view><text class="stop-state">{{ stopLabel(stop) }}</text></view></view>
        <view class="route-header passenger-heading"><text>乘客与车费</text></view>
        <view v-for="passenger in passengers" :key="passenger.id" class="passenger-row"><view class="passenger-main"><text class="passenger-name">{{ passenger.label }}</text><text class="passenger-detail">{{ passenger.status === 'cancelled' ? '已取消 · ' : passenger.status !== 'completed' ? '行程进行中 · ' : '' }}{{ paymentLabel(passenger) }}<template v-if="passenger.status === 'completed' && passenger.paymentRequestedAt && paymentLabel(passenger) === '待支付'"> · 已提醒</template></text></view><text class="passenger-price">¥{{ passenger.price }}</text><button v-if="canRemind(passenger)" class="remind" :disabled="busy" @click="remindPayment(passenger)">提醒支付</button></view>
      </view>
      <view class="action-bar"><button v-if="actionAvailable" class="primary trip-primary" :disabled="busy" @click="advance">{{ state.action }}</button><button v-else class="primary trip-primary" @click="goBack">返回</button></view>
    </template>
  </view>
</template>

<style scoped>
.page { min-height: 100vh; padding-bottom: calc(84px + env(safe-area-inset-bottom, 0px)); background: #f4f6fa; color: #162441; font-family: -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Microsoft YaHei', sans-serif; }
.page, .page view, .page button { box-sizing: border-box; }.page button { margin: 0; font-family: inherit; line-height: 1.3; }.page button::after { border: 0; }
.topbar { height: calc(52px + var(--status-bar-height, 0px)); padding: var(--status-bar-height, 0px) 16px 0; background: #fff; display: flex; align-items: center; justify-content: space-between; }.back,.top-space { width: 38px; height: 38px; flex: none; }.back { display: flex; align-items: center; justify-content: center; padding: 0 0 3px; border-radius: 50%; background: #f2f5fa; color: #233653; font-size: 30px; }.top-title { font-size: 16px; font-weight: 700; }
.map { height: clamp(190px, 30vh, 290px); position: relative; overflow: hidden; background: #e8ecf7; }.map-image { display: block; width: 100%; height: 100%; }.map-tag { position: absolute; background: #fffffff0; border-radius: 7px; color: #61708b; font-size: 10px; }.map-tag { left: 16px; bottom: 25px; padding: 5px 8px; }.marker { position: absolute; width: 13px; height: 13px; transform: translate(-50%, -50%); border: 2px solid white; background: #2449d8; border-radius: 50%; box-shadow: 0 0 0 1px #2449d8; }.marker.start { left: 33.75%; top: 68.09%; }.marker.end { background: #243550; border-radius: 4px; box-shadow: 0 0 0 1px #243550; }
.sheet { position: relative; margin-top: -15px; padding: 20px 20px 24px; border-radius: 20px 20px 0 0; background: #fff; }.heading { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; }.title { font-size: 24px; font-weight: 800; line-height: 1.25; }.mode { flex: none; padding: 6px 10px; border-radius: 7px; color: #2449d8; background: #edf1ff; font-size: 11px; font-weight: 700; }.hint { display: block; margin-top: 6px; color: #7e8ba0; font-size: 12px; line-height: 1.5; }
.progress { display: flex; margin: 22px 0 20px; }.step { position: relative; display: flex; flex: 1; flex-direction: column; align-items: center; gap: 7px; color: #9aa6b8; font-size: 10px; white-space: nowrap; }.step.reached { color: #2449d8; font-weight: 700; }.step-line { position: absolute; left: -50%; right: 50%; top: 4px; height: 2px; background: #e4e8f0; }.step:first-child .step-line { display: none; }.step.reached .step-line { background: #2449d8; }.step-dot { z-index: 1; width: 10px; height: 10px; border: 2px solid #ccd5e2; border-radius: 50%; background: #fff; }.reached .step-dot { border-color: #2449d8; background: #2449d8; }
.next-stop { display: flex; align-items: center; gap: 12px; padding: 14px; border-radius: 12px; background: #f0f3ff; }.next-main { flex: 1; min-width: 0; }.next-label,.next-name { display: block; }.next-label { color: #6378c1; font-size: 11px; }.next-name { margin-top: 5px; font-size: 15px; font-weight: 700; line-height: 1.4; }.page button.copy { flex: none; display: flex; align-items: center; justify-content: center; padding: 7px 10px; min-height: 38px; border-radius: 7px; background: #fff; color: #2449d8; font-size: 11px; font-weight: 700; }
.route-header { display: flex; justify-content: space-between; margin: 20px 0 14px; font-size: 14px; font-weight: 700; }.route-distance { color: #9aa6b7; font-size: 11px; font-weight: 400; }.route { display: flex; gap: 12px; }.route-track { width: 10px; flex: none; display: flex; flex-direction: column; align-items: center; padding: 5px 0; }.dot { width: 8px; height: 8px; flex: none; background: #2449d8; border-radius: 50%; }.dropoff { background: #263754; border-radius: 2px; }.track-line { flex: 1; width: 1px; min-height: 30px; margin: 5px 0; background: #d6deeb; }.route-rows { flex: 1; min-width: 0; }.route-row + .route-row { margin-top: 15px; }.route-label,.route-name { display: block; }.route-label { color: #99a5b6; font-size: 10px; }.route-name { margin-top: 4px; font-size: 13px; font-weight: 650; line-height: 1.4; }.fare { display: flex; align-items: baseline; gap: 8px; margin-top: 20px; padding-top: 15px; border-top: 1px solid #edf0f5; color: #8995a8; font-size: 12px; }.price { color: #172a4c; font-size: 20px; font-weight: 800; }.payment { margin-left: auto; color: #2449d8; }
.action-bar { position: fixed; z-index: 5; left: 0; right: 0; bottom: 0; padding: 12px 20px calc(12px + env(safe-area-inset-bottom, 0px)); background: #fff; box-shadow: 0 -4px 20px #1a2c4b0d; }.page button.primary { width: 100%; min-height: 48px; display: flex; align-items: center; justify-content: center; padding: 10px 16px; border-radius: 999px; background: #2449d8; color: #fff; font-size: 14px; font-weight: 700; text-align: center; }.page button.primary[disabled] { opacity: .6; }.empty { display: flex; flex-direction: column; gap: 16px; padding: 70px 24px; }.empty-title { font-size: 20px; font-weight: 750; }.muted { color: #8793a5; font-size: 13px; line-height: 1.5; }.page button.secondary { display: flex; align-items: center; justify-content: center; min-height: 44px; background: transparent; color: #76849b; font-size: 13px; }
.next-actions { flex: none; display: flex; flex-direction: column; gap: 6px; }.page button.navigate,.page button.remind { display: flex; align-items: center; justify-content: center; min-height: 36px; padding: 7px 10px; border-radius: 7px; background: #2449d8; color: #fff; font-size: 11px; font-weight: 700; }.page button.copy { min-height: 34px; }.no-stop { margin-top: 18px; padding: 14px; border-radius: 12px; background: #f4f6fa; color: #75839a; font-size: 12px; }.route-list { display: flex; flex-direction: column; }.stop-row { display: flex; align-items: flex-start; gap: 10px; position: relative; padding: 0 0 18px; }.stop-row:last-child { padding-bottom: 0; }.stop-row:not(:last-child)::before { content: ''; position: absolute; left: 3px; top: 10px; bottom: 0; width: 1px; background: #d6deeb; }.stop-marker { width: 7px; height: 7px; margin-top: 4px; flex: none; border-radius: 50%; background: #2449d8; }.stop-pending .stop-marker,.stop-cancelled .stop-marker { background: #cbd4e1; }.stop-main { flex: 1; min-width: 0; }.stop-state { flex: none; color: #8995a8; font-size: 10px; }.stop-current .stop-state { color: #2449d8; }.stop-cancelled .route-name { color: #a0abba; text-decoration: line-through; }.passenger-heading { margin-bottom: 6px; }.passenger-row { display: flex; align-items: center; gap: 10px; padding: 12px 0; border-bottom: 1px solid #edf0f5; }.passenger-main { flex: 1; min-width: 0; }.passenger-name,.passenger-detail { display: block; }.passenger-name { font-size: 13px; font-weight: 700; }.passenger-detail { margin-top: 4px; color: #8995a8; font-size: 11px; }.passenger-price { font-size: 15px; font-weight: 700; }.page button.remind { min-height: 34px; background: #edf1ff; color: #2449d8; }
@media (max-width: 350px) { .sheet { padding-left: 15px; padding-right: 15px; }.title { font-size: 22px; }.step { font-size: 9px; } }
</style>
