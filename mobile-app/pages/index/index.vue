<script setup>
import RideTabBar from '../../components/RideTabBar.vue'
import { computed, ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { getDemoSession, switchDemoRole } from '../../services/demo-auth.js'
import { demoOrder as order, isTripInProgress } from '../../services/demo-ride.js'
import { bookingAddressUrl, defaultPickupId, destinationPlaces, passengerOrderUrl, pickupPlaces, refreshDemoRideOrders, rideModes } from '../../services/demo-booking.js'
import { campaignsFor, campaignUrl } from '../../services/demo-campaigns.js'

const defaultPickup = pickupPlaces.find((place) => place.id === defaultPickupId)
const suggestedPlace = destinationPlaces[0]

const role = ref('passenger')
const assistantOpen = ref(false)
const assistantQuery = ref('')
const assistantError = ref('')
const entryCampaigns = campaignsFor('entry')
const entryCampaign = ref(entryCampaigns[0])
const homeCampaigns = campaignsFor('home')
const campaignOpen = ref(false)

const pickup = computed(() => order.value?.pickup ?? defaultPickup.name)
const shownPlace = computed(() => order.value?.place)
const isRouteIllustrated = computed(() => Boolean(shownPlace.value && (!order.value.pickupId || order.value.pickupId === defaultPickupId)))
const modeLabel = computed(() => order.value?.vehicleLabel ?? rideModes.find((option) => option.id === order.value?.mode)?.label)
const driverBusy = computed(() => isTripInProgress(order.value) && order.value.status !== 'waiting')
const completed = computed(() => order.value?.status === 'completed')
const tripStatusLabels = { accepted: '司机正在接驾', arrived: '司机已到达', in_trip: '行程进行中', completed: '已到达 · 待支付' }
const passengerTripStatus = computed(() => tripStatusLabels[order.value?.status] ??
  (order.value?.mode === 'pool' ? '等待拼车' : '正在等待司机接单'))

onShow(() => {
  const session = getDemoSession()
  if (!session) {
    uni.reLaunch({ url: '/pages/login/index' })
    return
  }
  const roleChanged = role.value !== session.activeRole
  if (roleChanged) closeAssistant()
  role.value = session.activeRole
  refreshDemoRideOrders()
  uni.hideTabBar({ animation: false })
  if (roleChanged && role.value === 'driver') openDriverWorkbench()
  if (role.value === 'passenger' && !order.value) {
    const lastShown = Number(uni.getStorageSync('demo-campaign-entry-shown-at') || 0)
    campaignOpen.value = Date.now() - lastShown > 24 * 60 * 60 * 1000
    if (campaignOpen.value) {
      const shownCount = Number(uni.getStorageSync('demo-campaign-entry-shown-count') || 0)
      entryCampaign.value = entryCampaigns[shownCount % entryCampaigns.length]
      uni.setStorageSync('demo-campaign-entry-shown-count', shownCount + 1)
      uni.setStorageSync('demo-campaign-entry-shown-at', Date.now())
    }
  } else campaignOpen.value = false
})

function changeRole(nextRole) {
  try {
    const profile = getDemoSession()?.profile
    if (nextRole === 'driver' && profile && !profile.driverApproved && profile.driverApplication?.status !== 'APPROVED') {
      openRideUtility('/pages/driver-qualification/index')
      return
    }
    switchDemoRole(nextRole, role.value === 'driver' && driverBusy.value)
    role.value = nextRole
    closeAssistant()
    if (nextRole === 'driver') openDriverWorkbench()
  } catch (error) {
    uni.showToast({ title: error.message || '暂时无法切换身份', icon: 'none' })
  }
}

function openAddresses({ field = 'destination', destinationId, mode = 'solo' } = {}) {
  openRideUtility(bookingAddressUrl({ field, destinationId, mode }))
}

function closeAssistant() {
  assistantOpen.value = false
  assistantQuery.value = ''
  assistantError.value = ''
}

function openAssistant() {
  assistantOpen.value = true
  assistantError.value = ''
}

function submitAssistant() {
  const text = assistantQuery.value.trim()
  if (!text) {
    assistantError.value = '请输入想去的地点。'
    return
  }
  const matches = destinationPlaces.filter((place) =>
    text.includes(place.name) || place.aliases?.some((alias) => text.includes(alias)),
  )
  if (matches.length !== 1) {
    assistantError.value = '请输入大雁塔、陕西历史博物馆或曲江池中的一个。'
    return
  }
  const prefersSolo = /(?:不(?:想|要|接受)?|别)(?:拼车|合乘)|独享/.test(text)
  const prefersPool = /便宜|省钱|拼车|合乘/.test(text)
  const mode = !prefersSolo && prefersPool ? 'pool' : 'solo'
  const url = bookingAddressUrl({ destinationId: matches[0].id, mode })
  openRideUtility(url, closeAssistant)
}

function openRideUtility(url, success) {
  uni.navigateTo({
    url,
    success,
    fail: () => uni.showToast({ title: '暂时无法打开，请重试', icon: 'none' }),
  })
}

function viewCurrentOrder() {
  if (order.value) openRideUtility(passengerOrderUrl(order.value))
}

function closeCampaign() { campaignOpen.value = false }

function openCampaign(item) {
  closeCampaign()
  openRideUtility(campaignUrl(item.id))
}

function openDriverWorkbench() {
  openRideUtility('/pages/driver-workbench/index')
}
</script>

<template>
  <view class="screen ride-tab-page">
    <view class="header">
      <view class="header-inner">
        <view class="brand">
          <view class="brand-logo" aria-hidden="true"><view class="brand-road" /></view>
          <text class="brand-name">长安出行</text>
        </view>
        <view class="header-actions">
          <view class="role-switch" aria-label="切换使用角色">
            <button class="role-button" :class="{ 'role-active': role === 'passenger' }"
              :aria-pressed="role === 'passenger'" @click="changeRole('passenger')">乘客</button>
            <button class="role-button" :class="{ 'role-active': role === 'driver' }"
              :aria-pressed="role === 'driver'" @click="changeRole('driver')">司机</button>
          </view>
        </view>
      </view>
    </view>

    <view class="workspace" :class="{ 'ride-home': role === 'passenger' && !order, 'map-compact': assistantOpen }">
      <view class="map-frame" role="img" :aria-label="shownPlace ? pickup + '到' + shownPlace.name + '的示意路线' : '西安市上车点示意地图'">
        <image class="map-art" :src="isRouteIllustrated ? '/static/demo/' + shownPlace.id + '.webp' : '/static/demo/xian-overview.webp'" mode="scaleToFill" />
        <view class="map-top"><text class="city-dot" /><text>西安市</text></view>
        <view v-if="!order?.pickupId || order.pickupId === defaultPickupId" class="map-place pickup-marker" :class="{ 'pickup-marker-overview': !isRouteIllustrated }">
          <text class="map-label">{{ pickup }}</text>
          <view class="map-dot map-dot-start" />
        </view>
        <view v-if="isRouteIllustrated" class="map-place" :style="{ left: shownPlace.x + '%', top: shownPlace.y + '%' }">
          <text class="map-label">{{ shownPlace.name }}</text>
          <view class="map-dot map-dot-end" />
        </view>
        <view class="map-bottom">
          <text class="map-caption">{{ isRouteIllustrated ? '路线示意' : '地图示意' }}</text>
          <view v-if="shownPlace" class="map-estimate"><text>{{ order.distance ?? shownPlace.distance }} 公里</text><text class="estimate-dot" /> <text>约 {{ order.minutes ?? shownPlace.minutes }} 分钟</text></view>
        </view>
      </view>

      <view class="sheet">
        <view v-if="role === 'passenger' && !order">
          <view class="stops">
            <button class="stop-row pickup-row home-pickup" aria-label="选择上车点" @click="openAddresses({ field: 'pickup' })">
              <view class="stop-icon start-icon" aria-hidden="true" />
              <view class="stop-content">
                <text class="stop-label">上车点</text>
                <text class="pickup-name">{{ pickup }}</text>
              </view>
            </button>
            <view class="destination-bar">
              <button class="destination" @click="openAddresses()">
                <view class="search-icon" aria-hidden="true" />
                <text class="destination-name">输入目的地</text>
              </button>
              <button class="quick-destination" :aria-label="'去' + suggestedPlace.name" @click="openAddresses({ destinationId: suggestedPlace.id })">去{{ suggestedPlace.name }} <text aria-hidden="true">›</text></button>
            </view>
          </view>
          <view v-if="!assistantOpen" class="ride-utilities">
            <view class="utility-list">
              <button class="utility-button assistant-entry" @click="openAssistant">
                <view class="utility-icon assistant-icon" aria-hidden="true"><image src="/static/booking-icons/assistant.png" mode="aspectFit" /></view><text>AI 叫车</text>
              </button>
              <button class="utility-button pool-quote" @click="openAddresses({ mode: 'pool' })">
                <view class="utility-icon pool-icon" aria-hidden="true"><image src="/static/booking-icons/pool.png" mode="aspectFit" /></view><text>拼车报价</text>
              </button>
              <button class="utility-button" @click="openRideUtility('/pages/wallet/index')">
                <view class="utility-icon wallet-icon" aria-hidden="true"><image src="/static/booking-icons/wallet.png" mode="aspectFit" /></view><text>余额流水</text>
              </button>
              <button class="utility-button" @click="openRideUtility('/pages/guide/index')">
                <view class="utility-icon guide-icon" aria-hidden="true"><image src="/static/booking-icons/guide.png" mode="aspectFit" /></view><text>出行指南</text>
              </button>
            </view>
          </view>
          <view v-if="assistantOpen" class="ride-assistant">
            <view class="assistant-heading"><text class="section-title">AI 叫车</text><button class="assistant-close" @click="closeAssistant">关闭</button></view>
            <text class="assistant-hint">输入目的地和用车偏好，查看预估车费。</text>
            <view class="assistant-controls">
              <input v-model="assistantQuery" class="assistant-input" placeholder="例如：去大雁塔，想省钱" aria-label="输入出行需求" maxlength="100" @input="assistantError = ''" @confirm="submitAssistant" />
              <button class="assistant-submit" @click="submitAssistant">查看报价</button>
            </view>
            <text v-if="assistantError" class="assistant-error" role="alert">{{ assistantError }}</text>
          </view>

        </view>

        <view v-else-if="role === 'passenger'" class="trip-panel">
          <view class="status-line"><view class="status-dot" /><text>当前行程</text></view>
          <text class="title" role="heading" aria-level="1">{{ passengerTripStatus }}</text>
          <view class="trip-summary">
            <text class="summary-pickup">{{ pickup }}</text>
            <text class="summary-destination">{{ order.place.name }}</text>
            <text class="summary-meta">{{ modeLabel }} · 预估 ¥{{ order.price }}</text>
          </view>
          <button class="primary current-trip-link" @click="viewCurrentOrder"><text>{{ completed ? '查看账单与支付' : '查看当前行程' }}</text></button>
        </view>

        <view v-else class="trip-panel">
          <text class="title" role="heading" aria-level="1">司机工作台</text>
          <button class="primary workbench-entry" @click="openDriverWorkbench"><text>打开工作台</text></button>
        </view>
      </view>
    </view>
    <view v-if="role === 'passenger' && !order" class="campaign-feed">
      <view class="campaign-heading"><text class="campaign-title">发现更多出行服务</text><text class="campaign-subtitle">活动与服务预览</text></view>
      <button v-for="item in homeCampaigns" :key="item.id" class="campaign-banner" :aria-label="item.title" @click="openCampaign(item)">
        <image :src="item.image" mode="widthFix" :alt="item.title" lazy-load />
      </button>
    </view>
    <view v-if="campaignOpen" class="campaign-overlay" @click="closeCampaign">
      <view class="campaign-dialog" role="dialog" aria-modal="true" :aria-label="entryCampaign.title" @click.stop>
        <button class="campaign-dismiss" aria-label="关闭活动" @click="closeCampaign">×</button>
        <button class="campaign-entry-art" :aria-label="'查看' + entryCampaign.title" @click="openCampaign(entryCampaign)"><image :src="entryCampaign.image" mode="widthFix" /></button>
        <text class="campaign-demo-note">活动内容为演示，详情以页面说明为准</text>
      </view>
    </view>
    <RideTabBar active="home" />
  </view>
</template>

<style scoped>
.screen { min-height: calc(100vh - var(--window-bottom, 0px)); min-height: calc(100dvh - var(--window-bottom, 0px)); background: var(--ride-background); color: var(--ride-ink); font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif; }
.screen, .screen view, .screen button, .screen input { box-sizing: border-box; }
.header { padding-top: var(--status-bar-height, 0px); background: var(--ride-surface); border-bottom: 0; }
.header-inner { display: flex; align-items: center; justify-content: space-between; gap: 16px; max-width: 1220px; min-height: 58px; padding: 9px 18px; margin: 0 auto; }
.brand { display: flex; align-items: center; gap: 9px; }
.brand-logo { position: relative; display: flex; width: 31px; height: 31px; align-items: center; justify-content: center; border-radius: 10px; background: var(--ride-primary); }
.brand-road { width: 15px; height: 15px; border: 2px solid var(--ride-on-primary); border-top: 0; border-right: 0; border-radius: 3px; transform: translate(1px,-1px) rotate(-45deg); }
.brand-name { font-size: 17px; font-weight: 720; letter-spacing: .03em; white-space: nowrap; }
.header-actions { display: flex; align-items: center; gap: 6px; }
.role-switch { display: flex; gap: 3px; padding: 3px; border: 1px solid var(--ride-line); border-radius: 10px; background: var(--ride-background); }
.screen button { margin: 0; color: inherit; text-align: left; font-family: inherit; line-height: 1.35; }
.screen button::after { border: 0; }
.screen button:focus-visible, .screen input:focus-visible { outline: 2px solid var(--ride-primary); outline-offset: 2px; }
.screen button:not([disabled]):active { transform: translateY(1px); }
.role-button { min-width: 57px; min-height: 33px; padding: 5px 10px; background: transparent; text-align: center !important; font-size: 13px; font-weight: 600; border-radius: 7px; }
.role-button.role-active { color: var(--ride-primary-strong); background: var(--ride-surface); box-shadow: 0 1px 2px #23366b12; }
.workspace { display: grid; max-width: 1220px; margin: 0 auto; }
.map-frame { position: relative; height: 276px; overflow: hidden; background: #e3eaf7; isolation: isolate; }
.ride-home .map-frame { height: 410px; height: clamp(290px, 51vh, 420px); }
.ride-home.map-compact .map-frame { height: 285px; height: clamp(220px, 36vh, 296px); }
.map-art { display: block; width: 100%; height: 100%; }
.map-top { position: absolute; top: 15px; left: 16px; display: flex; align-items: center; gap: 7px; padding: 7px 11px; border: 1px solid var(--ride-line); border-radius: 8px; background: var(--ride-surface); font-size: 13px; font-weight: 700; }
.city-dot, .estimate-dot { width: 6px; height: 6px; flex: 0 0 auto; border-radius: 50%; background: var(--ride-primary); }
.map-place { position: absolute; width: 12px; height: 12px; display: flex; justify-content: center; align-items: center; transform: translate(-50%,-50%); }
.pickup-marker { left: 33.75%; top: 68.09%; }
.pickup-marker-overview { left: 47%; top: 54%; }
.map-label { position: absolute; bottom: 16px; padding: 5px 8px; border: 1px solid var(--ride-line); border-radius: 8px; background: var(--ride-surface); box-shadow: 0 3px 8px #2439641c; color: var(--ride-ink); font-size: 11px; font-weight: 650; white-space: nowrap; }
.map-dot { width: 13px; height: 13px; flex: 0 0 auto; border: 2px solid var(--ride-on-primary); border-radius: 50%; background: var(--ride-primary); box-shadow: 0 0 0 1px var(--ride-primary); }
.pickup-marker-overview .map-dot-start { box-shadow: 0 0 0 5px #2345e62b; }
.map-dot-end { border-radius: 4px; background: var(--ride-ink); box-shadow: 0 0 0 1px var(--ride-ink); }
.map-bottom { position: absolute; bottom: 22px; left: 15px; right: 15px; display: flex; justify-content: space-between; align-items: flex-end; }
.ride-home .map-bottom { bottom: 45px; }
.map-caption { color: var(--ride-muted); background: var(--ride-soft); border-radius: 4px; padding: 3px 5px; font-size: 10px; }
.map-estimate { display: flex; gap: 7px; align-items: center; border: 1px solid var(--ride-line); border-radius: 8px; padding: 7px 10px; background: var(--ride-surface); color: var(--ride-ink); font-size: 12px; font-weight: 650; }
.estimate-dot { width: 4px; height: 4px; }
.sheet { position: relative; z-index: 1; margin-top: -11px; padding: 20px 17px 24px; padding-bottom: calc(24px + env(safe-area-inset-bottom)); border: 1px solid var(--ride-line); border-radius: 19px 19px 0 0; background: var(--ride-surface); }
.ride-home .sheet {
  margin-top: -30px;
  padding: 15px 20px 24px;
  padding-bottom: calc(24px + env(safe-area-inset-bottom));
  border: 0;
  border-radius: 22px 22px 0 0;
  box-shadow: 0 -4px 18px #284b8310;
}
.title { display: block; font-size: 26px; line-height: 1.2; letter-spacing: -.025em; font-weight: 780; }
.screen .pickup-row { display: flex; width: 100%; background: transparent; align-items: center; min-height: 43px; gap: 10px; padding: 0 2px 11px; }
.stop-icon { flex: 0 0 12px; width: 12px; height: 12px; background: var(--ride-primary); border-radius: 50%; }
.stop-content { display: flex; min-width: 0; align-items: baseline; flex-wrap: wrap; column-gap: 8px; }
.stop-label { font-size: 12px; color: var(--ride-muted); }
.pickup-name { font-size: 14px; font-weight: 650; }
.destination-bar { display: flex; min-width: 0; align-items: stretch; border: 1px solid var(--ride-active-line); border-radius: 20px; background: var(--ride-soft); }
.screen button.destination {
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 62px;
  align-items: center;
  gap: 12px;
  padding: 8px 14px;
  border-radius: 19px;
  background: transparent;
}
.search-icon { position: relative; width: 17px; height: 17px; flex: 0 0 17px; border: 2px solid var(--ride-primary); border-radius: 50%; }
.search-icon::after { position: absolute; right: -5px; bottom: -3px; width: 7px; height: 2px; border-radius: 1px; background: var(--ride-primary); transform: rotate(45deg); content: ''; }
.destination-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 17px; font-weight: 720; }
.screen button.quick-destination { display: flex; align-self: center; align-items: center; justify-content: center; gap: 4px; flex: 0 0 auto; min-height: 44px; margin-right: 8px; padding: 0 11px; border: 1px solid var(--ride-line); border-radius: 12px; background: var(--ride-surface); color: var(--ride-primary-strong); font-size: 12px; font-weight: 650; white-space: nowrap; }
.quick-destination text { font-size: 17px; line-height: 1; }
.ride-utilities { margin-top: 12px; }
.utility-list { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 2px; }
.screen .utility-button { display: flex; min-width: 0; min-height: 76px; flex-direction: column; justify-content: flex-start; align-items: center; gap: 5px; padding: 5px 1px 4px; border-radius: 12px; background: transparent; color: var(--ride-ink); font-size: 12px; font-weight: 600; line-height: 17px; white-space: nowrap; }
.screen .assistant-entry { color: var(--ride-primary-strong); font-weight: 700; }
.screen .utility-button:active { background: var(--ride-soft); }
.utility-icon { display: flex; width: 43px; height: 43px; flex: 0 0 43px; align-items: center; justify-content: center; border: 1px solid #e0e8ff; border-radius: 14px; background: #f0f4ff; box-shadow: 0 2px 4px #263f8910; }
.utility-icon image { display: block; width: 33px; height: 33px; }
.assistant-icon { background: #eaf0ff; border-color: #dce5ff; }
.wallet-icon, .guide-icon { background: #f3f6fc; border-color: #e7ecf6; }
.ride-assistant { margin-top: 12px; padding: 12px; border: 1px solid var(--ride-active-line); border-radius: 10px; background: var(--ride-soft); }
.assistant-heading { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.screen button.assistant-close { display: flex; align-items: center; min-height: 36px; padding: 5px 8px; background: transparent; color: var(--ride-primary-strong); font-size: 12px; }
.assistant-hint { display: block; margin: 4px 0 10px; color: var(--ride-muted); font-size: 12px; line-height: 1.5; }
.assistant-controls { display: flex; gap: 8px; }
.assistant-input { flex: 1; min-width: 0; min-height: 42px; padding: 0 9px; border: 1px solid var(--ride-line); border-radius: 8px; background: var(--ride-surface); font-size: 13px; }
.screen button.assistant-submit { display: flex; align-items: center; justify-content: center; min-height: 42px; padding: 7px 10px; border-radius: 8px; background: var(--ride-primary); color: var(--ride-on-primary); font-size: 12px; white-space: nowrap; }
.assistant-error { display: block; margin-top: 8px; color: #b42d36; font-size: 12px; line-height: 1.5; }
.section-title { font-size: 15px; font-weight: 720; }
.screen button.primary { display: flex; width: 100%; min-height: 49px; justify-content: space-between; align-items: center; margin-top: 12px; padding: 9px 15px; border-radius: 9px; color: var(--ride-on-primary); background: var(--ride-primary); font-size: 15px; font-weight: 720; }
.trip-panel .title { margin-bottom: 13px; }
.status-line { display: flex; align-items: center; gap: 8px; margin-bottom: 11px; font-size: 13px; font-weight: 650; color: var(--ride-primary-strong); }
.status-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--ride-primary); }
.trip-summary { display: flex; flex-direction: column; gap: 6px; margin: 16px 0; padding: 14px; border: 1px solid var(--ride-line); border-radius: 10px; background: var(--ride-soft); }
.summary-pickup, .summary-meta { color: var(--ride-muted); font-size: 13px; }
.summary-destination { font-size: 19px; font-weight: 720; }
.campaign-feed { max-width: 1220px; width: 100%; margin: 0 auto; padding: 24px 17px 32px; box-sizing: border-box; }
.campaign-heading { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; margin: 0 2px 13px; }
.campaign-title { font-size: 17px; font-weight: 740; }
.campaign-subtitle { font-size: 12px; color: var(--ride-muted); }
.screen .campaign-banner { display: block; width: 100%; padding: 0; margin: 0 0 13px; overflow: hidden; border: 1px solid var(--ride-line); border-radius: 15px; background: var(--ride-surface); line-height: 0; box-shadow: 0 6px 18px #24447b0d; }
.campaign-banner image { display: block; width: 100%; }
.campaign-overlay { position: fixed; z-index: 30; inset: 0; display: flex; align-items: center; justify-content: center; padding: 26px; background: #101a36a8; }
.campaign-dialog { position: relative; width: min(100%, 350px); }
.screen .campaign-dismiss { position: absolute; z-index: 1; right: -10px; top: -12px; display: grid; width: 36px; height: 36px; padding: 0; place-items: center; border-radius: 50%; background: var(--ride-surface); color: var(--ride-ink); text-align: center; font-size: 27px; line-height: 1; box-shadow: 0 4px 12px #101a3640; }
.screen .campaign-entry-art { display: block; width: 100%; padding: 0; overflow: hidden; border-radius: 20px; background: var(--ride-surface); line-height: 0; }
.campaign-entry-art image { display: block; width: 100%; }
.campaign-demo-note { display: block; margin-top: 12px; color: #f7f9ff; text-align: center; font-size: 11px; }
/* #ifndef H5 */
@media (min-width: 800px) {
  .header-inner { min-height: 70px; padding: 10px 30px; }
  .workspace { grid-template-columns: minmax(330px, 435px) minmax(0, 1fr); gap: 22px; align-items: stretch; padding: 26px 30px 32px; }
  .sheet { grid-row: 1; grid-column: 1; margin: 0; padding: 24px; border-radius: 18px; }
  .ride-home .sheet { margin: 0; padding: 24px; border: 1px solid var(--ride-line); border-radius: 18px; box-shadow: none; }
  .map-frame { grid-row: 1; grid-column: 2; min-height: 515px; height: auto; border: 1px solid var(--ride-line); border-radius: 18px; }
  .ride-home .map-frame, .ride-home.map-compact .map-frame { height: auto; }
  .map-art { position: absolute; inset: 0; }
  .map-top { top: 19px; left: 20px; }
  .map-bottom, .ride-home .map-bottom { bottom: 18px; left: 20px; right: 20px; }
  .map-label { font-size: 12px; }
  .title { font-size: 30px; }
}
/* #endif */
@media (max-width: 359px) {
  .header-inner { gap: 8px; padding-inline: 12px; }
  .role-button { min-width: 44px; }
  .sheet, .ride-home .sheet { padding-inline: 14px; }
  .screen .utility-button { min-height: 73px; gap: 4px; font-size: 11px; }
  .screen button.destination { gap: 9px; padding-inline: 10px; }
  .destination-name { font-size: 15px; }
  .screen button.quick-destination { padding-inline: 8px; }
  .map-frame { height: 243px; }
}
</style>
