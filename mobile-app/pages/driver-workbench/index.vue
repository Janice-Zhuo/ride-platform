<script setup>
import { ref } from 'vue'
import { onShow, onHide, onUnload } from '@dcloudio/uni-app'
import RideTabBar from '../../components/RideTabBar.vue'
import { getDemoSession, switchDemoRole } from '../../services/demo-auth.js'
import { getDemoDriverWorkbench, setDemoDriverOnline, acceptDemoDriverOffer, rejectDemoDriverOffer, driverTripUrl } from '../../services/demo-booking.js'

const workbench = ref(null)
const error = ref('')
const busy = ref(false)
let timer = null
let visible = false

function stopRefresh() { if (timer) clearInterval(timer); timer = null }
function refresh() {
  try {
    workbench.value = getDemoDriverWorkbench()
    error.value = ''
  } catch (failure) {
    workbench.value = null
    error.value = failure?.message || '工作台暂时无法加载，请重试。'
  }
}
function retry() { refresh() }
function toast(failure, fallback) { uni.showToast({ title: failure?.message || fallback, icon: 'none' }) }
function openEarnings() {
  uni.navigateTo({ url: '/pages/driver-earnings/index' })
}
function openTrip(order) {
  if (!order) return
  uni.navigateTo({ url: driverTripUrl(order), fail: () => uni.showToast({ title: '暂时无法打开行程', icon: 'none' }) })
}
function toggleOnline() {
  if (busy.value || !workbench.value) return
  busy.value = true
  try { setDemoDriverOnline(!workbench.value.online); refresh() }
  catch (failure) { refresh(); toast(failure, '状态更新失败，请重试') }
  finally { busy.value = false }
}
function respond(accept) {
  const offer = workbench.value?.offer
  if (busy.value || !offer) return
  busy.value = true
  try {
    if (accept) {
      const order = acceptDemoDriverOffer(offer.id)
      refresh()
      openTrip(order)
    } else { rejectDemoDriverOffer(offer.id); refresh() }
  } catch (failure) { refresh(); toast(failure, '订单状态已更新，请重试') }
  finally { busy.value = false }
}
function switchPassenger() {
  if (busy.value || !workbench.value) return
  if (workbench.value.task) { uni.showToast({ title: '请先完成正在进行的接送任务', icon: 'none' }); return }
  busy.value = true
  try {
    switchDemoRole('passenger', Boolean(workbench.value.task))
    uni.switchTab({ url: '/pages/index/index' })
  } catch (failure) { refresh(); toast(failure, '切换身份失败，请重试') }
  finally { busy.value = false }
}
function taskStatus(order) {
  return ({ accepted: '前往接驾', arrived: '已到达上车点', in_trip: '行程进行中' })[order?.status] || '接送任务进行中'
}
onShow(() => {
  visible = true
  const session = getDemoSession()
  if (!session) { uni.reLaunch({ url: '/pages/login/index' }); return }
  if (session.activeRole !== 'driver') { uni.switchTab({ url: '/pages/index/index' }); return }
  if (!(session.profile?.driverApproved || session.profile?.driverApplication?.status === 'APPROVED')) {
    uni.navigateTo({ url: '/pages/driver-qualification/index' }); return
  }
  refresh()
  stopRefresh()
  timer = setInterval(() => { if (visible && !busy.value) refresh() }, 5000)
})
onHide(() => { visible = false; stopRefresh() })
onUnload(() => { visible = false; stopRefresh() })
</script>

<template>
  <view class="workbench-page ride-tab-page">
    <view class="hero">
      <view class="header-row">
        <view><text class="brand">长安出行 <text class="brand-dot">/</text> 司机端</text><text class="headline" role="heading" aria-level="1">司机工作台</text></view>
        <button class="role-switch" :disabled="busy || !workbench" @click="switchPassenger">切换乘客</button>
      </view>
      <view class="city-row"><view class="location-icon">⌖</view><text>{{ workbench?.city || '西安市' }}</text><text class="city-label">运营城市</text><button class="earnings-entry" @click="openEarnings">收入明细 <text>›</text></button></view>
      <view v-if="workbench" class="availability">
        <view class="availability-copy"><view class="status-line"><view class="status-dot" :class="{ online: workbench.online }" /><text>{{ workbench.online ? '接单中' : '已下线' }}</text></view><text class="status-hint">{{ workbench.online ? '保持在线，等待新的订单' : '上线后可接收新的订单' }}</text></view>
        <button class="online-button" :class="{ 'is-online': workbench.online }" :disabled="busy" @click="toggleOnline">{{ workbench.online ? '结束接单' : '开始接单' }}</button>
      </view>
    </view>

    <view class="content">
      <view v-if="error" class="state-card error-card"><text class="state-title">工作台暂时不可用</text><text class="state-copy">{{ error }}</text><button class="primary retry" @click="retry">重新加载</button></view>
      <template v-else-if="workbench">
        <view class="vehicle-card">
          <view class="vehicle-icon" aria-hidden="true"><image src="/static/booking-icons/pool.png" mode="aspectFit" /></view><view class="vehicle-info"><text class="vehicle-label">{{ workbench.vehicle ? (workbench.vehicle.label || '已绑定车辆') : '尚未绑定车辆' }}</text><text class="vehicle-detail">{{ workbench.vehicle ? [workbench.vehicle.plateNo, workbench.vehicle.seatCount ? workbench.vehicle.seatCount + ' 座' : ''].filter(Boolean).join(' · ') || '车辆已绑定' : '绑定车辆后即可上线接单' }}</text></view><text class="vehicle-badge" :class="{ missing: !workbench.vehicle }">{{ workbench.vehicle ? '已绑定' : '未绑定' }}</text>
        </view>

        <view v-if="workbench.task" class="section">
          <view class="section-heading"><view><text class="section-title">当前接送</text></view><text class="section-tag">进行中</text></view>
          <view class="order-card task-card"><view class="order-top"><text class="order-title">{{ taskStatus(workbench.task) }}</text><text class="mode-tag">{{ workbench.task.vehicleLabel || (workbench.task.mode === 'pool' ? '拼车' : '独享') }}</text></view>
            <view class="route"><view class="route-track"><view class="point start"/><view class="route-line"/><view class="point end"/></view><view class="places"><view class="place"><text class="place-caption">上车点</text><text class="place-name">{{ workbench.task.pickup }}</text></view><view class="place"><text class="place-caption">目的地</text><text class="place-name">{{ workbench.task.place?.name }}</text></view></view></view>
            <button class="primary continue-button" @click="openTrip(workbench.task)">继续接送 <text class="arrow">→</text></button>
          </view>
        </view>
        <view v-else-if="workbench.offer" class="section">
          <view class="section-heading"><view><text class="section-title">新的订单</text></view><text class="section-tag">待处理</text></view>
          <view class="order-card offer-card"><view class="order-top"><view><text class="offer-label">{{ workbench.offer.vehicleLabel || (workbench.offer.mode === 'pool' ? '拼车' : '独享') }}</text><text class="offer-meta">{{ workbench.offer.mode === 'pool' ? '拼车 · ' + workbench.offer.orderCount + ' 笔' : '独享' }}<text v-if="workbench.offer.distance"> · 约 {{ workbench.offer.distance }} 公里</text></text></view><view class="price"><text class="currency">¥</text>{{ workbench.offer.groupPrice }}</view></view>
            <view class="route"><view class="route-track"><view class="point start"/><view class="route-line"/><view class="point end"/></view><view class="places"><view class="place"><text class="place-caption">上车点</text><text class="place-name">{{ workbench.offer.pickup }}</text></view><view class="place"><text class="place-caption">目的地</text><text class="place-name">{{ workbench.offer.place?.name }}</text></view></view></view>
            <view class="offer-actions"><button class="reject-button" :disabled="busy" @click="respond(false)">拒绝</button><button class="primary accept-button" :disabled="busy" @click="respond(true)">接单</button></view>
          </view>
        </view>
        <view v-else class="section"><view class="section-heading"><view><text class="section-title">接单动态</text></view></view><view class="state-card waiting-card"><view class="empty-mark"><view class="empty-ring"/><view class="empty-center"/></view><text class="state-title">{{ workbench.online ? '暂时没有新订单' : '当前没有接送任务' }}</text><text class="state-copy">{{ workbench.online ? '有新订单时会显示在这里' : '上线后即可查看新的订单' }}</text></view></view>

        <view v-if="workbench.latestTrip" class="section latest-section"><view class="section-heading"><view><text class="section-title">最近完成</text></view></view><button class="latest-card" @click="openTrip(workbench.latestTrip)"><view class="latest-content"><text class="latest-route">{{ workbench.latestTrip.pickup }} → {{ workbench.latestTrip.place?.name }}</text><text class="latest-meta">{{ workbench.latestTrip.vehicleLabel || (workbench.latestTrip.mode === 'pool' ? '拼车' : '独享') }} · 已送达</text></view><text class="latest-arrow">›</text></button></view>
      </template>
    </view>
    <RideTabBar active="home" />
  </view>
</template>

<style scoped>
.workbench-page { min-height: 100vh; background: var(--ride-background); color: var(--ride-ink); font-family: -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Microsoft YaHei', sans-serif; }
.workbench-page, .workbench-page view, .workbench-page button { box-sizing: border-box; }.workbench-page button { margin: 0; border: 0; font-family: inherit; line-height: 1.25; }.workbench-page button::after { border: 0; }.workbench-page button[disabled] { opacity: .55; }
.hero { padding: calc(var(--status-bar-height, 0px) + 23px) 20px 25px; color: #fff; background: linear-gradient(135deg,#1836c9 0%,#284de9 70%,#3865f0 100%); border-radius: 0 0 25px 25px; }.header-row { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; }.brand { display: block; font-size: 12px; font-weight: 650; letter-spacing: .07em; color: #d7e0ff; }.brand-dot { padding: 0 4px; opacity: .6; }.headline { display: block; margin-top: 8px; font-size: 25px; font-weight: 800; letter-spacing: .02em; }.role-switch { flex: none; min-height: 34px; display: flex; align-items: center; justify-content: center; padding: 0 11px; color: #fff; background: rgba(255,255,255,.14); border: 1px solid rgba(255,255,255,.28) !important; border-radius: 18px; font-size: 11px; }.city-row { display: flex; align-items: center; gap: 6px; margin-top: 19px; font-size: 13px; font-weight: 700; }.location-icon { font-size: 20px; line-height: 1; }.city-label { margin-left: 3px; color: #c8d4ff; font-size: 11px; font-weight: 400; }.earnings-entry { display: flex; align-items: center; justify-content: center; gap: 5px; min-height: 37px; margin-left: auto !important; padding: 4px 10px; border-radius: 8px; background: #ffffff23; color: #fff; font-size: 12px; } .availability { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-top: 18px; padding: 15px; border: 1px solid rgba(255,255,255,.22); border-radius: 15px; background: rgba(10,29,143,.22); }.availability-copy { min-width: 0; }.status-line { display: flex; align-items: center; gap: 7px; font-size: 16px; font-weight: 750; }.status-dot { width: 8px; height: 8px; border-radius: 50%; background: #a9b7ed; }.status-dot.online { background: #7ae4bc; box-shadow: 0 0 0 4px rgba(122,228,188,.14); }.status-hint { display: block; margin-top: 6px; color: #d2dcff; font-size: 11px; }.online-button { flex: none; min-width: 88px; min-height: 39px; padding: 0 12px; display: flex; align-items: center; justify-content: center; border-radius: 11px; background: #fff; color: #2446d9; font-size: 13px; font-weight: 750; }.online-button.is-online { background: #dce5ff; color: #243ba4; }
.content { max-width: 520px; margin: 0 auto; padding: 0 16px 18px; }.vehicle-card { position: relative; display: flex; align-items: center; gap: 11px; margin-top: -1px; padding: 15px 16px; background: #fff; border-radius: 0 0 16px 16px; box-shadow: 0 8px 22px rgba(31,53,120,.05); }.vehicle-icon { display: flex; align-items: center; justify-content: center; width: 39px; height: 39px; flex: none; border-radius: 12px; background: #edf1ff; color: #3152df; font-size: 14px; font-weight: 800; }.vehicle-icon image { width: 24px; height: 24px; }.vehicle-info { flex: 1; min-width: 0; }.vehicle-label,.vehicle-detail { display: block; }.vehicle-label { font-size: 13px; font-weight: 750; }.vehicle-detail { margin-top: 5px; color: #8390a7; font-size: 11px; }.vehicle-badge { flex: none; padding: 5px 8px; border-radius: 6px; background: #edf5f2; color: #45856b; font-size: 10px; }.vehicle-badge.missing { color: #977246; background: #f9f2e8; }.section { margin-top: 24px; }.section-heading { display: flex; justify-content: space-between; align-items: flex-end; margin: 0 2px 11px; }.section-title { display: block; margin-top: 4px; color: #1a2a4a; font-size: 18px; font-weight: 800; }.section-tag { padding: 5px 8px; border-radius: 7px; color: #3154db; background: #e5ebff; font-size: 10px; font-weight: 700; }.order-card,.state-card { padding: 17px; border: 1px solid #e4eafa; border-radius: 17px; background: #fff; box-shadow: 0 7px 20px rgba(33,54,113,.04); }.order-top { display: flex; justify-content: space-between; align-items: center; gap: 10px; }.order-title,.offer-label { font-size: 16px; font-weight: 800; }.mode-tag { padding: 5px 8px; border-radius: 6px; background: #eef2ff; color: #3152d8; font-size: 11px; }.offer-meta { display: block; margin-top: 5px; color: #8a97ab; font-size: 11px; }.price { color: #2446d9; font-size: 26px; font-weight: 800; }.currency { font-size: 14px; }.route { display: flex; gap: 11px; margin: 17px 0; padding: 14px; border-radius: 12px; background: #f6f8fd; }.route-track { display: flex; flex: none; width: 9px; flex-direction: column; align-items: center; padding: 5px 0; }.point { width: 8px; height: 8px; flex: none; }.point.start { border: 2px solid #3154e5; border-radius: 50%; }.point.end { background: #263a65; border-radius: 2px; }.route-line { flex: 1; width: 1px; min-height: 24px; margin: 4px 0; background: #cbd6e9; }.places { flex: 1; min-width: 0; }.place + .place { margin-top: 13px; }.place-caption { display: block; color: #8b98ad; font-size: 10px; }.place-name { display: block; margin-top: 3px; font-size: 13px; line-height: 1.4; font-weight: 700; overflow-wrap: anywhere; }.primary,.reject-button { display: flex; align-items: center; justify-content: center; min-height: 45px; border-radius: 11px; font-size: 13px; font-weight: 750; }.primary { color: #fff; background: var(--ride-primary); }.continue-button { width: 100%; gap: 12px; }.arrow { font-size: 17px; }.offer-actions { display: flex; gap: 10px; }.reject-button { width: 34%; color: #53617b; background: #edf1f8; }.accept-button { flex: 1; }.state-card { display: flex; flex-direction: column; align-items: center; text-align: center; }.waiting-card { min-height: 180px; justify-content: center; }.state-title { font-size: 14px; font-weight: 750; }.state-copy { display: block; margin-top: 7px; color: #8794aa; font-size: 12px; line-height: 1.5; }.empty-mark { position: relative; width: 44px; height: 44px; margin-bottom: 12px; border-radius: 50%; background: #edf1ff; }.empty-ring { position: absolute; inset: 11px; border: 2px solid #a9b9f8; border-radius: 50%; }.empty-center { position: absolute; width: 6px; height: 6px; top: 19px; left: 19px; background: #3154e5; border-radius: 50%; }.error-card { margin-top: 18px; align-items: stretch; text-align: left; }.retry { width: 100%; margin-top: 15px !important; }.latest-card { width: 100%; display: flex; align-items: center; gap: 10px; padding: 15px; text-align: left; background: #fff; border: 1px solid #e4eafa !important; border-radius: 15px; }.latest-content { flex: 1; min-width: 0; }.latest-route { display: block; color: #253552; font-size: 13px; line-height: 1.4; font-weight: 700; overflow-wrap: anywhere; }.latest-meta { display: block; margin-top: 6px; color: #8b98ad; font-size: 11px; }.latest-arrow { color: #9ba8bd; font-size: 24px; }
@media (max-width: 350px) { .hero { padding-left: 16px; padding-right: 16px; }.headline { font-size: 23px; }.content { padding-left: 12px; padding-right: 12px; }.availability { padding: 12px; }.online-button { min-width: 80px; }.order-card { padding: 14px; } }
</style>
