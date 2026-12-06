<script setup>
import { computed, ref } from 'vue'
import { onLoad, onShow } from '@dcloudio/uni-app'
import { getDemoSession } from '../../services/demo-auth.js'
import { bookingAddressUrl, createDemoOrder, getDemoQuote, passengerOrderUrl, vehicleOffers } from '../../services/demo-booking.js'

const pickupId = ref('')
const destinationId = ref('')
const replaceOrderId = ref('')
const selectedOfferId = ref('economy-solo')
const activeCategory = ref('all')
const panelPositions = ['vehicles', 'balanced', 'map']
const panelHeights = { vehicles: '23%', balanced: '42%', map: 'calc(100% - 44px)' }
const panelPosition = ref('balanced')
const dragOffset = ref(0)
const dragging = ref(false)
const panelStyle = computed(() => ({
  '--map-height': 'calc(' + panelHeights[panelPosition.value] + ' + ' + dragOffset.value + 'px)',
}))
let touchStart = null
let listScrollTop = 0
let ignoreHandleClickUntil = 0
const categories = [
  { id: 'all', label: '全部' },
  { id: 'solo', label: '独享' },
  { id: 'pool', label: '拼车' },
]
const selectedOffer = computed(() => vehicleOffers.find((offer) => offer.id === selectedOfferId.value))
const quote = ref(null)
const pending = ref(false)
const error = ref('')
const recoveryHome = ref(false)
const isValid = computed(() => Boolean(quote.value))
const options = computed(() => vehicleOffers
  .filter((offer) => (!replaceOrderId.value || offer.mode === 'solo') &&
    (activeCategory.value === 'all' || offer.mode === activeCategory.value))
  .map((offer) => ({
    ...offer,
    price: getDemoQuote(pickupId.value, destinationId.value, offer.mode, offer.vehicleType)?.price,
  })))
const visibleGroups = computed(() => categories.slice(1)
  .map((category) => ({ ...category, offers: options.value.filter((offer) => offer.mode === category.id) }))
  .filter((category) => category.offers.length))
const priceText = computed(() => quote.value ? `¥${quote.value.price}` : '—')
const isCampusMap = computed(() => pickupId.value === 'campus-east' && Boolean(quote.value?.destination))
const mapImage = computed(() => isCampusMap.value
  ? `/static/demo/${quote.value.destination.id}.webp`
  : '/static/demo/xian-overview.webp')
const pickupStyle = computed(() => ({ left: '33.75%', top: '68.09%' }))
const destinationStyle = computed(() => ({
  left: `${quote.value?.destination?.x ?? 50}%`,
  top: `${quote.value?.destination?.y ?? 50}%`,
}))

function refreshQuote() {
  const offer = selectedOffer.value
  quote.value = getDemoQuote(pickupId.value, destinationId.value, offer.mode, offer.vehicleType)
  if (!quote.value) error.value = '上车点或目的地信息已失效，请返回重新选择。'
  else if (error.value.includes('信息已失效')) error.value = ''
}

function guardSession() {
  const session = getDemoSession()
  if (!session) {
    uni.reLaunch({ url: '/pages/login/index' })
    return false
  }
  if (session.activeRole !== 'passenger') {
    error.value = '请切换到乘客身份后再确认行程。'
    uni.showToast({ title: '当前为司机身份', icon: 'none' })
    uni.switchTab({ url: '/pages/index/index' })
    return false
  }
  return true
}

onLoad((query) => {
  pickupId.value = String(query?.pickupId || '')
  destinationId.value = String(query?.destinationId || '')
  replaceOrderId.value = String(query?.replaceOrderId || '')
  selectedOfferId.value = query?.mode === 'pool' ? 'economy-pool' : 'economy-solo'
  refreshQuote()
})

onShow(() => {
  guardSession()
})

function trackListScroll(event) {
  listScrollTop = event.detail.scrollTop
}

function startPanelDrag(event, fromList = false) {
  if (event.touches.length !== 1 || (fromList && listScrollTop > 2)) return
  const touch = event.touches[0]
  touchStart = { x: touch.clientX, y: touch.clientY, fromList }
}

function movePanelDrag(event) {
  if (!touchStart || event.touches.length !== 1) return
  const touch = event.touches[0]
  const offset = touch.clientY - touchStart.y
  if (!dragging.value) {
    if (Math.abs(offset) < 8) return
    if (Math.abs(touch.clientX - touchStart.x) > Math.abs(offset)
        || (touchStart.fromList && (offset < 0 || listScrollTop > 2))) {
      touchStart = null
      return
    }
    dragging.value = true
  }
  dragOffset.value = offset
}

function finishPanelDrag(event, cancelled = false) {
  if (!touchStart) return
  const touch = event.changedTouches?.[0]
  const offset = touch ? touch.clientY - touchStart.y : dragOffset.value
  const vertical = touch && Math.abs(touch.clientX - touchStart.x) < Math.abs(offset)
  const canSnap = !cancelled && vertical && Math.abs(offset) >= 36
    && (!touchStart.fromList || (offset > 0 && listScrollTop <= 2))
  if (canSnap) {
    const current = panelPositions.indexOf(panelPosition.value)
    const next = Math.min(panelPositions.length - 1, Math.max(0, current + Math.sign(offset)))
    panelPosition.value = panelPositions[next]
  }
  if (dragging.value || canSnap) ignoreHandleClickUntil = Date.now() + 320
  touchStart = null
  dragOffset.value = 0
  dragging.value = false
}

function toggleMap() {
  if (Date.now() < ignoreHandleClickUntil) return
  panelPosition.value = panelPosition.value === 'map' ? 'balanced' : 'map'
}

function chooseOffer(offer) {
  if (pending.value) return
  selectedOfferId.value = offer.id
  error.value = ''
  refreshQuote()
}

function goBack() {
  if (getCurrentPages().length > 1) {
    uni.navigateBack({ delta: 1, fail: () => editAddresses() })
    return
  }
  editAddresses()
}

function editAddresses() {
  const pages = getCurrentPages()
  const previous = pages.length > 1 ? pages[pages.length - 2] : null
  if (previous?.route === 'pages/ride-address/index') {
    uni.navigateBack({ delta: 1 })
    return
  }
  const url = bookingAddressUrl({
    pickupId: pickupId.value,
    destinationId: destinationId.value,
    mode: selectedOffer.value.mode,
    field: 'destination',
  })
  uni.redirectTo({ url, fail: () => uni.showToast({ title: '暂时无法返回地址选择，请重试', icon: 'none' }) })
}

function openHome() {
  uni.switchTab({ url: '/pages/index/index' })
}

function submitOrder() {
  if (pending.value) return
  if (!guardSession()) return
  refreshQuote()
  if (!quote.value) {
    error.value = '行程信息不完整，请返回选择上车点和目的地。'
    return
  }
  pending.value = true
  error.value = ''
  try {
    const offer = selectedOffer.value
    const order = createDemoOrder(pickupId.value, destinationId.value, offer.mode, offer.vehicleType, replaceOrderId.value)
    uni.redirectTo({
      url: passengerOrderUrl(order),
      fail: () => {
        recoveryHome.value = true
        error.value = '行程已确认。返回首页查看行程状态。'
        uni.showToast({ title: '行程已确认，请返回首页查看', icon: 'none', duration: 2600 })
      },
    })
  } catch (cause) {
    pending.value = false
    error.value = cause?.message || '暂时无法确认行程，请稍后重试。'
  }
}
</script>

<template>
  <view class="confirm-page">
    <view class="confirm-body" :class="{ 'panel-dragging': dragging, 'map-only': panelPosition === 'map' }" :style="panelStyle">
        <view class="confirm-map">
          <image class="map-image" :src="mapImage" mode="scaleToFill" aria-hidden="true" />
          <view class="map-wash" />
          <view v-if="isCampusMap" class="map-route-pins" aria-hidden="true">
            <view class="map-pin pickup-pin" :style="pickupStyle"><view class="pin-core" /></view>
            <view class="map-pin destination-pin" :style="destinationStyle"><view class="pin-core" /></view>
          </view>
          <view class="map-header">
            <button class="confirm-back" aria-label="返回" @click="goBack"><text class="back-arrow">‹</text></button>
            <text class="header-title" role="heading" aria-level="1">确认叫车</text>
            <view class="header-spacer" />
          </view>
          <view class="quote-summary">
            <view class="summary-topline">
              <text class="map-kicker">{{ isCampusMap ? '路线概览' : '行程地点' }}</text>
              <text v-if="quote" class="map-distance">{{ quote.distance }} 公里 · {{ quote.minutes }} 分钟</text>
            </view>
            <view class="map-stop-row">
              <view class="map-stop-icon pickup-icon"><view /></view>
              <view class="map-stop-copy">
                <text class="map-stop-label">上车点</text>
                <text class="map-stop-name">{{ quote?.pickup?.name || '请选择上车点' }}</text>
              </view>
            </view>
            <view class="map-stop-row destination-row">
              <view class="map-stop-icon destination-icon"><view /></view>
              <view class="map-stop-copy">
                <text class="map-stop-label">目的地</text>
                <text class="map-stop-name">{{ quote?.destination?.name || '请选择目的地' }}</text>
              </view>
              <button v-if="!replaceOrderId" class="edit-button" aria-label="修改地址" @click="editAddresses"><text>修改</text></button>
            </view>
          </view>
        </view>

        <view class="selection-panel">
          <button
            class="panel-handle" :aria-expanded="panelPosition !== 'map'"
            :aria-label="panelPosition === 'map' ? '展开车型' : '收起车型，查看地图'"
            @touchstart="startPanelDrag($event)" @touchmove.stop.prevent="movePanelDrag"
            @touchend="finishPanelDrag($event)" @touchcancel="finishPanelDrag($event, true)"
            @click="toggleMap"
          >
            <view class="handle-bar" aria-hidden="true" />
            <text class="panel-handle-title">{{ panelPosition === 'map' ? '展开车型' : '选择车型' }}</text>
            <text class="panel-handle-action" aria-hidden="true">{{ panelPosition === 'map' ? '⌃' : '看地图' }}</text>
          </button>
          <view class="panel-scroll-wrap" :aria-hidden="panelPosition === 'map'">
            <scroll-view
              class="confirm-scroll" scroll-y :show-scrollbar="false" @scroll="trackListScroll"
              @touchstart="startPanelDrag($event, true)" @touchmove="movePanelDrag"
              @touchend="finishPanelDrag($event)" @touchcancel="finishPanelDrag($event, true)"
            >
              <view class="vehicle-content">
                <view class="vehicle-layout">
                  <view class="vehicle-categories" aria-label="筛选车型">
                    <button
                      v-for="category in replaceOrderId ? categories.slice(0, 2) : categories" :key="category.id" class="vehicle-category"
                      :class="{ 'category-active': activeCategory === category.id }"
                      :aria-pressed="activeCategory === category.id" @click="activeCategory = category.id"
                    ><text>{{ category.label }}</text></button>
                  </view>
                  <view class="quote-options">
                  <view v-for="group in visibleGroups" :key="group.id" class="vehicle-group">
                      <text class="vehicle-group-title">{{ group.id === 'solo' ? '独享用车' : '拼车出行' }}</text>
                      <button v-for="option in group.offers" :key="option.id"
                          class="quote-option" :class="{ 'quote-selected': selectedOfferId === option.id }"
                          :aria-pressed="selectedOfferId === option.id" @click="chooseOffer(option)">
                          <view class="option-icon" :class="[option.mode === 'pool' ? 'pool-icon' : 'solo-icon', { 'comfort-icon': option.vehicleType === 'COMFORT' }]" aria-hidden="true">
                            <image v-if="option.mode === 'pool'" src="/static/booking-icons/pool.png" mode="aspectFit" />
                            <view v-else class="solo-car"><view /><view /></view>
                          </view>
                          <view class="option-copy">
                            <view class="option-title-line">
                              <text class="option-label">{{ option.label }}</text>
                            </view>
                            <text class="option-detail">{{ option.detail }}</text>
                          </view>
                          <view class="option-price"><text class="price-value">{{ option.price != null ? '¥' + option.price : '—' }}</text><text class="price-unit">预估</text></view>
                          <view class="option-check" aria-hidden="true"><view v-if="selectedOfferId === option.id" /></view>
                      </button>
                    </view>
                  </view>
                </view>
                <view class="demo-note"><view class="note-mark">i</view><text>订单仅在当前设备生成，车费为预估。</text></view>
                <view v-if="error" class="confirm-error" role="alert">
                  <text>{{ error }}</text>
                  <button v-if="recoveryHome" class="recovery-button" @click="openHome">返回首页</button>
                  <button v-else-if="!isValid" class="recovery-button" @click="editAddresses">重新选择</button>
                </view>
              </view>
            </scroll-view>
          </view>
        </view>
    </view>

    <view class="confirm-footer">
      <view class="footer-price"><text class="footer-label">预估车费</text><text class="footer-amount">{{ priceText }}</text></view>
      <button class="confirm-submit" :disabled="pending || !isValid" @click="submitOrder">
        <text>{{ pending ? '正在确认…' : '确认叫车' }}</text><text class="submit-arrow" aria-hidden="true">→</text>
      </button>
    </view>
  </view>
</template>

<style scoped>
.confirm-page { height: 100vh; min-height: 100vh; display: flex; flex-direction: column; overflow: hidden; box-sizing: border-box; background: #f2f5fb; color: #192641; }
.confirm-page button { margin: 0; border: 0; font-family: inherit; }
.confirm-page button::after { border: 0; }
.confirm-page button:focus-visible { outline: 2px solid #2856d8; outline-offset: -2px; }
.confirm-body { width: 100%; max-width: 680px; min-height: 0; flex: 1; display: grid; grid-template-rows: clamp(22%, var(--map-height), calc(100% - 44px)) minmax(0, 1fr); margin: 0 auto; transition: grid-template-rows .25s ease; }
.confirm-body.panel-dragging { transition: none; }
.confirm-scroll { height: 100%; overscroll-behavior-y: contain; }
.confirm-map { position: relative; min-height: 0; overflow: hidden; background: #dfe8f3; }
.map-image { position: absolute; inset: 0; width: 100%; height: 100%; }
.map-wash { position: absolute; inset: 0; background: linear-gradient(180deg, rgba(15, 37, 77, .27) 0%, rgba(15, 37, 77, 0) 38%, rgba(16, 34, 66, .2) 100%); pointer-events: none; }
.map-header { position: absolute; z-index: 2; top: 0; left: 0; right: 0; display: grid; grid-template-columns: 76rpx 1fr 76rpx; align-items: center; padding: calc(var(--status-bar-height, 20px) + 12px) 28rpx 10rpx; color: #fff; }
.confirm-back { width: 68rpx; height: 68rpx; padding: 0; display: grid; place-items: center; border: 1px solid rgba(255, 255, 255, .56) !important; border-radius: 50%; background: rgba(17, 37, 70, .32); color: #fff; backdrop-filter: blur(12px); }
.back-arrow { margin-top: -5rpx; font-size: 58rpx; font-weight: 300; line-height: 1; }
.header-title { text-align: center; font-size: 31rpx; font-weight: 700; letter-spacing: .04em; text-shadow: 0 1px 8px rgba(13, 32, 68, .25); }
.header-spacer { width: 68rpx; }
.map-route-pins { position: absolute; inset: 0; pointer-events: none; }
.map-pin { position: absolute; z-index: 1; width: 31rpx; height: 31rpx; display: grid; place-items: center; border: 5rpx solid #fff; border-radius: 50%; box-sizing: border-box; box-shadow: 0 3px 12px rgba(17, 41, 83, .32); transform: translate(-50%, -50%); }
.pickup-pin { background: #21a889; }
.destination-pin { width: 36rpx; height: 36rpx; background: #2856d8; }
.pin-core { width: 8rpx; height: 8rpx; border-radius: 50%; background: #fff; }
.quote-summary { position: absolute; z-index: 2; left: 24rpx; right: 24rpx; bottom: 38rpx; padding: 22rpx 24rpx 18rpx; border: 1px solid rgba(255, 255, 255, .76); border-radius: 24rpx; background: rgba(255, 255, 255, .94); box-shadow: 0 14px 40px rgba(25, 45, 78, .16); backdrop-filter: blur(16px); }
.summary-topline { display: flex; justify-content: space-between; align-items: center; gap: 8rpx; padding-bottom: 12rpx; border-bottom: 1px solid #e8edf5; }
.map-kicker { color: #2856d8; font-size: 20rpx; font-weight: 750; letter-spacing: .06em; }
.map-distance { color: #68758d; font-size: 20rpx; white-space: nowrap; }
.map-stop-row { min-height: 66rpx; display: flex; align-items: center; gap: 14rpx; }
.destination-row { border-top: 1px dashed #e3e8f1; }
.map-stop-icon { width: 20rpx; height: 20rpx; flex: none; display: grid; place-items: center; border: 2px solid #23a789; border-radius: 50%; box-sizing: border-box; }
.map-stop-icon > view { width: 6rpx; height: 6rpx; border-radius: 50%; background: #23a789; }
.destination-icon { border-color: #2856d8; border-radius: 50% 50% 50% 3rpx; transform: rotate(-45deg); }
.destination-icon > view { background: #2856d8; }
.map-stop-copy { min-width: 0; flex: 1; display: flex; flex-direction: column; }
.map-stop-label { color: #78849a; font-size: 18rpx; }
.map-stop-name { overflow: hidden; color: #202d47; font-size: 24rpx; font-weight: 650; line-height: 1.35; text-overflow: ellipsis; white-space: nowrap; }
.edit-button { display: flex; align-items: center; justify-content: center; flex: none; min-width: 76rpx; min-height: 74rpx; padding: 8rpx; background: transparent; color: #2856d8; font-size: 22rpx; font-weight: 700; }
.selection-panel { min-height: 0; position: relative; z-index: 3; display: flex; flex-direction: column; margin-top: -12px; overflow: hidden; border-radius: 18px 18px 0 0; background: #fff; box-shadow: 0 -4px 16px rgba(24, 47, 90, .1); }
.confirm-page .panel-handle { position: relative; display: flex; align-items: center; justify-content: space-between; gap: 12px; flex: none; height: 52px; padding: 8px 28rpx 0; border-radius: 0; background: #fff; color: #1b2944; line-height: 1.3; touch-action: none; }
.handle-bar { position: absolute; top: 7px; left: 50%; width: 34px; height: 4px; transform: translateX(-50%); border-radius: 4px; background: #b9c4d8; }
.panel-handle-title { font-size: 32rpx; font-weight: 750; }
.panel-handle-action { color: var(--ride-primary-strong); font-size: 22rpx; font-weight: 650; }
.panel-scroll-wrap { min-height: 0; flex: 1; overflow: hidden; }
.map-only .panel-scroll-wrap { visibility: hidden; }
.vehicle-content { padding: 0 28rpx 24rpx; }
@media (prefers-reduced-motion: reduce) { .confirm-body { transition: none; } }
.vehicle-layout { display: grid; grid-template-columns: 48px minmax(0, 1fr); gap: 9px; align-items: start; }
.vehicle-categories { display: grid; gap: 5px; padding: 4px 0; background: var(--ride-background); border-radius: 12px; }
.confirm-page .vehicle-category { display: flex; align-items: center; justify-content: center; min-height: 42px; padding: 0; border-radius: 9px; color: var(--ride-muted); background: transparent; font-size: 12px; font-weight: 650; }
.confirm-page .vehicle-category.category-active { margin: 0 3px; color: var(--ride-primary-strong); background: var(--ride-surface); }
.quote-options { min-width: 0; display: flex; flex-direction: column; gap: 9px; }
.vehicle-group { display: grid; gap: 7px; }
.vehicle-group-title { display: block; padding: 2px 3px; color: var(--ride-muted); font-size: 12px; font-weight: 700; }
.quote-option { width: 100%; min-height: 149rpx; display: flex; align-items: center; gap: 16rpx; padding: 18rpx 17rpx; border: 1px solid #e3e9f2 !important; border-radius: 20rpx; background: #fff; color: #1c2a45; text-align: left; line-height: 1.35; transition: border-color .16s ease, background .16s ease, box-shadow .16s ease; }
.quote-option:active { background: #f6f8fc; }
.quote-option.quote-selected { border-color: #6383e5 !important; background: #f4f7ff; box-shadow: inset 0 0 0 1px rgba(40, 86, 216, .12); }
.option-icon { width: 64rpx; height: 64rpx; flex: none; display: grid; place-items: center; border-radius: 17rpx; background: #edf2fc; }
.option-icon.comfort-icon { background: #e5eaf9; color: #425089; }
.option-icon image { width: 46rpx; height: 46rpx; }
.solo-icon { background: #edf4f5; }
.solo-car { position: relative; width: 39rpx; height: 25rpx; border: 3rpx solid #426087; border-radius: 9rpx 9rpx 7rpx 7rpx; box-sizing: border-box; }
.solo-car::before { position: absolute; top: -10rpx; left: 7rpx; width: 20rpx; height: 9rpx; border: 3rpx solid #426087; border-bottom: 0; border-radius: 7rpx 7rpx 0 0; content: ''; }
.solo-car > view { position: absolute; bottom: -6rpx; width: 7rpx; height: 7rpx; border-radius: 50%; background: #426087; }
.solo-car > view:first-child { left: 4rpx; }
.solo-car > view:last-child { right: 4rpx; }
.option-copy { min-width: 0; flex: 1; display: flex; flex-direction: column; }
.option-title-line { display: flex; flex-wrap: wrap; align-items: center; gap: 8rpx; }
.option-label { font-size: 26rpx; font-weight: 750; }
.option-detail { margin-top: 7rpx; color: #748199; font-size: 19rpx; line-height: 1.4; }
.option-price { flex: none; display: flex; flex-direction: column; align-items: flex-end; padding-left: 3rpx; }
.price-value { color: #22375f; font-size: 30rpx; font-weight: 750; white-space: nowrap; }
.quote-selected .price-value { color: #2856d8; }
.price-unit { margin-top: 2rpx; color: #8792a7; font-size: 17rpx; }
.option-check { width: 27rpx; height: 27rpx; flex: none; display: grid; place-items: center; border: 2rpx solid #c7d0df; border-radius: 50%; box-sizing: border-box; }
.quote-selected .option-check { border-color: #2856d8; }
.option-check > view { width: 13rpx; height: 13rpx; border-radius: 50%; background: #2856d8; }
.demo-note { display: flex; align-items: flex-start; gap: 10rpx; margin: 20rpx 2rpx 0; color: #808ca1; font-size: 20rpx; line-height: 1.5; }
.note-mark { width: 25rpx; height: 25rpx; flex: none; display: grid; place-items: center; margin-top: 1rpx; border-radius: 50%; background: #edf2fc; color: #5270b7; font-size: 17rpx; font-weight: 750; }
.confirm-error { display: flex; align-items: flex-start; justify-content: space-between; gap: 14rpx; margin: 18rpx 2rpx 0; padding: 16rpx; border: 1px solid #edc7c7; border-radius: 15rpx; background: #fff8f8; color: #9b3434; font-size: 21rpx; line-height: 1.5; }
.recovery-button { flex: none; padding: 0; background: transparent; color: #2856d8; font-size: 20rpx; font-weight: 650; white-space: nowrap; }
.confirm-footer { flex: none; display: flex; align-items: center; gap: 18rpx; padding: 17rpx 26rpx calc(17rpx + env(safe-area-inset-bottom, 0px)); border-top: 1px solid #e8edf5; background: rgba(255, 255, 255, .98); box-shadow: 0 -8px 28px rgba(24, 42, 77, .07); }
.footer-price { min-width: 116rpx; display: flex; flex-direction: column; }
.footer-label { color: #8590a4; font-size: 19rpx; }
.footer-amount { margin-top: 1rpx; color: #1c2a45; font-size: 34rpx; font-weight: 800; }
.confirm-submit { min-width: 0; height: 88rpx; flex: 1; display: flex; align-items: center; justify-content: center; gap: 14rpx; border-radius: 999rpx; background: var(--ride-primary); color: var(--ride-on-primary); font-size: 27rpx; font-weight: 750; line-height: 1.35; box-shadow: 0 7px 18px rgba(40, 86, 216, .2); }
.confirm-submit:active { background: #1f48bf; }
.confirm-submit[disabled] { background: #aeb8cc; color: #fff; opacity: .82; box-shadow: none; }
.submit-arrow { font-size: 31rpx; font-weight: 450; }
@media (max-width: 350px) {
  .vehicle-layout { grid-template-columns: 43px minmax(0, 1fr); gap: 6px; }
  .quote-summary { left: 18rpx; right: 18rpx; padding: 18rpx 18rpx 14rpx; }
  .map-distance { font-size: 18rpx; }
  .vehicle-content { padding-right: 20rpx; padding-left: 20rpx; }
  .quote-option { gap: 11rpx; padding-right: 12rpx; padding-left: 12rpx; }
  .option-icon { width: 56rpx; height: 56rpx; }
  .option-icon image { width: 40rpx; height: 40rpx; }
  .option-label { font-size: 24rpx; }
  .option-detail { font-size: 18rpx; }
  .price-value { font-size: 27rpx; }
  .option-check { width: 23rpx; height: 23rpx; }
  .footer-price { min-width: 104rpx; }
  .confirm-footer { gap: 12rpx; padding-right: 20rpx; padding-left: 20rpx; }
  .confirm-submit { font-size: 25rpx; }
}
</style>