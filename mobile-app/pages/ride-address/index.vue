<script setup>
import { computed, ref } from 'vue'
import { onBackPress, onLoad, onShow } from '@dcloudio/uni-app'
import { getDemoSession } from '../../services/demo-auth.js'
import {
  defaultPickupId,
  pickupPlaces,
  destinationPlaces,
  rideModes,
  bookingConfirmUrl,
  getAddressPreferences,
  saveAddressShortcut,
} from '../../services/demo-booking.js'

const pickupId = ref(defaultPickupId)
const destinationId = ref('')
const mode = ref('solo')
const activeField = ref('destination')
const query = ref('')
const sessionReady = ref(false)
const pendingSlot = ref('')
const openingQuote = ref(false)
const addressPreferences = ref({
  shortcuts: { home: null, work: null, school: null },
  recommendations: [],
  personalized: false,
})

const pickup = computed(() => pickupPlaces.find((place) => place.id === pickupId.value))
const destination = computed(() => destinationPlaces.find((place) => place.id === destinationId.value))
const canContinue = computed(() => !pendingSlot.value && !openingQuote.value && !!pickup.value && !!destination.value && rideModes.some((item) => item.id === mode.value))
const placeList = computed(() => activeField.value === 'pickup' ? pickupPlaces : destinationPlaces)
const results = computed(() => {
  const keyword = query.value.trim().toLowerCase()
  if (!keyword) return placeList.value
  return placeList.value.filter((place) => [place.name, place.address, ...(place.aliases || [])]
    .some((value) => String(value || '').toLowerCase().includes(keyword)))
})
const currentSelection = computed(() => activeField.value === 'pickup' ? pickupId.value : destinationId.value)
const pendingSlotLabel = computed(() => slotItems.find((item) => item.id === pendingSlot.value)?.label || '')
const slotItems = [
  { id: 'home', label: '家', icon: '⌂' },
  { id: 'work', label: '公司', icon: '▤' },
  { id: 'school', label: '学校', icon: '▥' },
]

function refreshPreferences() {
  try {
    addressPreferences.value = getAddressPreferences(activeField.value)
  } catch {
    addressPreferences.value = {
      shortcuts: { home: null, work: null, school: null },
      recommendations: [],
      personalized: false,
    }
  }
}

onLoad((options = {}) => {
  pickupId.value = pickupPlaces.some((place) => place.id === options.pickupId) ? options.pickupId : defaultPickupId
  destinationId.value = destinationPlaces.some((place) => place.id === options.destinationId) ? options.destinationId : ''
  mode.value = rideModes.some((item) => item.id === options.mode) ? options.mode : 'solo'
  activeField.value = options.field === 'pickup' ? 'pickup' : 'destination'
})
onShow(() => {
  const session = getDemoSession()
  sessionReady.value = session?.activeRole === 'passenger'
  if (!session) uni.reLaunch({ url: '/pages/login/index' })
  else if (!sessionReady.value) uni.switchTab({ url: '/pages/index/index' })
  else refreshPreferences()
})
function back() {
  if (getCurrentPages().length <= 1) uni.switchTab({ url: '/pages/index/index' })
  else uni.navigateBack({ fail: () => uni.switchTab({ url: '/pages/index/index' }) })
}
onBackPress(() => {
  if (getCurrentPages().length > 1) return false
  back()
  return true
})
function activate(field) {
  if (activeField.value !== field) {
    activeField.value = field
    pendingSlot.value = ''
    query.value = ''
    refreshPreferences()
  }
}
function selectPlace(place) {
  if (pendingSlot.value) {
    try {
      saveAddressShortcut(activeField.value, pendingSlot.value, place.id)
      refreshPreferences()
      uni.showToast({ title: '已保存到' + slotItems.find((item) => item.id === pendingSlot.value)?.label, icon: 'none' })
      pendingSlot.value = ''
    } catch {
      uni.showToast({ title: '保存失败，请重试', icon: 'none' })
      return
    }
  }

  if (activeField.value === 'pickup') {
    pickupId.value = place.id
    activeField.value = 'destination'
    refreshPreferences()
  } else destinationId.value = place.id
  query.value = ''
  uni.hideKeyboard()
}
function tapShortcut(slot) {
  const place = addressPreferences.value.shortcuts?.[slot]
  if (place) {
    pendingSlot.value = ''
    selectPlace(place)
    return
  }
  pendingSlot.value = slot
  query.value = ''
  uni.hideKeyboard()
}
function editShortcut(slot) {
  pendingSlot.value = slot
  query.value = ''
  uni.hideKeyboard()
}
function cancelShortcut() {
  pendingSlot.value = ''
}
function next() {
  if (!canContinue.value) return
  openingQuote.value = true
  uni.hideKeyboard()
  uni.navigateTo({
    url: bookingConfirmUrl({ pickupId: pickupId.value, destinationId: destinationId.value, mode: mode.value }),
    fail: () => uni.showToast({ title: '暂时无法打开确认页，请重试', icon: 'none' }),
    complete: () => { openingQuote.value = false },
  })
}
</script>

<template>
  <view class="address-page">
    <view class="address-header">
      <button class="address-back" aria-label="返回" @click="back"><text class="back-chevron"></text></button>
      <text class="header-title" role="heading" aria-level="1">选择地址</text>
      <view class="header-balance"></view>
    </view>
    <view v-if="sessionReady" class="address-content">
      <view class="search-section">
        <view class="search-box">
          <view class="search-icon" aria-hidden="true"></view>
          <input
            v-model="query"
            class="address-search"
            type="text"
            :placeholder="activeField === 'pickup' ? '搜索上车地点' : '搜索目的地'"
            confirm-type="search"
            :aria-label="activeField === 'pickup' ? '搜索上车地点' : '搜索目的地'"
          />
          <button v-if="query" class="clear-search" aria-label="清除搜索" @click="query = ''">×</button>
        </view>
      </view>

      <view class="shortcut-row">
        <view v-for="slot in slotItems" :key="slot.id" class="shortcut-cell">
          <button
            class="saved-shortcut"
            :class="{ 'shortcut-filled': addressPreferences.shortcuts?.[slot.id] }"
            :aria-label="addressPreferences.shortcuts?.[slot.id] ? slot.label + '：' + addressPreferences.shortcuts[slot.id].name : '添加' + slot.label + '地址'"
            @click="tapShortcut(slot.id)"
          >
            <view class="shortcut-icon" :class="'shortcut-' + slot.id"><text>{{ slot.icon }}</text></view>
            <view class="shortcut-copy">
              <text class="shortcut-label">{{ slot.label }}</text>
              <text v-if="addressPreferences.shortcuts?.[slot.id]" class="shortcut-caption">{{ addressPreferences.shortcuts[slot.id].name }}</text>
            </view>
          </button>
          <button
            v-if="addressPreferences.shortcuts?.[slot.id]"
            class="shortcut-edit"
            :aria-label="'修改' + slot.label + '地址'"
            @click="editShortcut(slot.id)"
          ><text aria-hidden="true">···</text></button>
        </view>
      </view>

      <view class="fields">
        <button class="place-field pickup-field" :class="{ active: activeField === 'pickup' }" @click="activate('pickup')">
          <view class="field-marker pickup-marker"></view>
          <view class="field-copy">
            <text class="field-label">上车点</text>
            <text class="field-value">{{ pickup?.name || '请选择上车点' }}</text>
          </view>
          <text class="field-arrow">›</text>
        </button>
        <view class="field-divider"></view>
        <button class="place-field destination-field" :class="{ active: activeField === 'destination' }" @click="activate('destination')">
          <view class="field-marker destination-marker"></view>
          <view class="field-copy">
            <text class="field-label">目的地</text>
            <text class="field-value" :class="{ placeholder: !destination }">{{ destination?.name || '输入或选择目的地' }}</text>
          </view>
          <text class="field-arrow">›</text>
        </button>
      </view>

      <view v-if="!query.trim()" class="recommendation-section">
        <view class="recommendation-heading">
          <view>
            <text class="recommendation-title">{{ addressPreferences.personalized ? '为你推荐' : '推荐地点' }}</text>
            <text v-if="addressPreferences.personalized" class="recommendation-subtitle">按叫车记录</text>
          </view>
        </view>
        <view class="recommendation-card">
          <button
            v-for="place in addressPreferences.recommendations"
            :key="place.id"
            class="recommendation-place"
            @click="selectPlace(place)"
          >
            <view class="recommendation-pin"></view>
            <view class="recommendation-copy">
              <text class="recommendation-name">{{ place.name }}</text>
              <text class="recommendation-address">{{ place.address }}</text>
            </view>
            <text v-if="place.reason" class="recommendation-reason">{{ place.reason }}</text>
          </button>
        </view>
      </view>

      <view class="city-results">
        <view class="results-heading">
          <text class="results-title">{{ query.trim() ? '搜索结果' : '西安市' }}</text>
          <text class="results-count">{{ results.length }} 个地点</text>
        </view>
        <view v-if="results.length" class="results-list">
          <button v-for="place in results" :key="place.id" class="place-result" @click="selectPlace(place)">
            <view class="result-pin"><view></view></view>
            <view class="result-copy">
              <text class="result-name">{{ place.name }}</text>
              <text class="result-address">{{ place.address }}</text>
            </view>
            <text v-if="currentSelection === place.id" class="selected-mark">已选</text>
            <text v-else class="result-arrow">›</text>
          </button>
        </view>
        <view v-else class="address-empty">
          <view class="empty-search-icon"></view>
          <text class="empty-title">没有找到相关地点</text>
          <text class="empty-copy">换个关键词再试试</text>
        </view>
      </view>

      <view v-if="pendingSlot" class="save-hint">
        <view class="save-hint-copy">
          <text class="save-hint-title">选择地点，保存为{{ pendingSlotLabel }}</text>
          <text class="save-hint-detail">保存后可从快捷入口快速选择</text>
        </view>
        <button class="save-cancel" @click="cancelShortcut">取消</button>
      </view>

      <button class="address-next" :disabled="!canContinue" @click="next">查看报价</button>
    </view>
  </view>
</template>

<style scoped>
.address-page {
  min-height: 100vh;
  box-sizing: border-box;
  background: #f3f7ff;
  color: #18233b;
}
.address-page button {
  margin: 0;
  border: 0;
  font-family: inherit;
}
.address-page button::after { border: 0; }
.address-page button:focus-visible,
.address-search:focus-visible { outline: 2px solid #315efb; outline-offset: -2px; }
.address-header {
  min-height: calc(92rpx + var(--status-bar-height, 0px));
  padding: var(--status-bar-height, 0px) 28rpx 0;
  display: grid;
  grid-template-columns: 64rpx 1fr 64rpx;
  place-items: center;
  box-sizing: border-box;
  background: #f3f7ff;
}
.address-back,
.header-balance { width: 64rpx; height: 72rpx; }
.address-back {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  padding: 0 0 0 4rpx;
  background: transparent;
  color: #18233b;
}
.back-chevron {
  width: 20rpx;
  height: 20rpx;
  border-left: 4rpx solid currentColor;
  border-bottom: 4rpx solid currentColor;
  transform: rotate(45deg);
}
.header-title { font-size: 32rpx; font-weight: 700; letter-spacing: 1rpx; }
.address-content {
  max-width: 560px;
  margin: 0 auto;
  padding: 12rpx 28rpx calc(36rpx + env(safe-area-inset-bottom, 0px));
  box-sizing: border-box;
}
.fields {
  margin-top: 20rpx;
  overflow: hidden;
  border: 1rpx solid #e6ecf7;
  border-radius: 26rpx;
  background: #fff;
  box-shadow: 0 10rpx 28rpx rgba(43, 82, 166, .055);
}
.place-field {
  width: 100%;
  min-height: 98rpx;
  display: flex;
  align-items: center;
  gap: 20rpx;
  padding: 15rpx 22rpx;
  border-radius: 0;
  background: #fff;
  color: #18233b;
  text-align: left;
  line-height: 1.35;
}
.place-field.active { background: #f5f8ff; }
.pickup-field .field-value { color: #66738e; font-size: 26rpx; font-weight: 550; }
.destination-field { min-height: 112rpx; }
.destination-field.active { background: #eef3ff; }
.destination-field.active .field-value { color: #17233f; }
.field-marker {
  position: relative;
  flex: none;
  width: 19rpx;
  height: 19rpx;
  margin: 0 5rpx;
  box-sizing: border-box;
}
.pickup-marker { border: 4rpx solid #38a990; border-radius: 50%; }
.destination-marker { border: 5rpx solid #315efb; border-radius: 50% 50% 50% 2rpx; transform: rotate(-45deg); }
.field-copy { flex: 1; min-width: 0; }
.field-label { display: block; color: #7b879e; font-size: 22rpx; }
.field-value {
  display: block;
  overflow: hidden;
  margin-top: 5rpx;
  font-size: 30rpx;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.placeholder { color: #8793a8; font-weight: 500; }
.field-arrow, .result-arrow { color: #9aa6bb; font-size: 38rpx; line-height: 1; }
.field-divider { height: 1rpx; margin-left: 66rpx; background: #edf0f6; }
.search-box {
  display: flex;
  align-items: center;
  gap: 17rpx;
  min-height: 92rpx;
  padding: 0 24rpx;
  border: 1rpx solid #e0e8f8;
  border-radius: 24rpx;
  background: #fff;
  box-shadow: 0 12rpx 28rpx rgba(49, 94, 251, .09);
}
.search-icon {
  position: relative;
  flex: none;
  width: 23rpx;
  height: 23rpx;
  border: 4rpx solid #315efb;
  border-radius: 50%;
  box-sizing: border-box;
}
.search-icon::after {
  position: absolute;
  right: -8rpx;
  bottom: -5rpx;
  width: 9rpx;
  height: 4rpx;
  border-radius: 4rpx;
  background: #315efb;
  content: '';
  transform: rotate(45deg);
}
.address-search { flex: 1; min-width: 0; height: 88rpx; font-size: 27rpx; color: #18233b; }
.clear-search {
  width: 42rpx;
  height: 42rpx;
  padding: 0;
  border-radius: 50%;
  background: #edf2fc;
  color: #63718c;
  font-size: 34rpx;
  line-height: 1;
}
.shortcut-row { display: flex; gap: 8px; margin-top: 10px; }
.shortcut-cell {
  display: flex;
  flex: 1;
  min-width: 0;
  border: 1px solid var(--ride-line);
  border-radius: 11px;
  background: var(--ride-surface);
}
.address-page .saved-shortcut {
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 42px;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 5px 6px;
  border-radius: 10px;
  background: transparent;
  color: var(--ride-ink);
  line-height: 1.25;
}
.address-page .saved-shortcut:active { background: var(--ride-soft); }
.shortcut-icon {
  display: grid;
  width: 20px;
  height: 20px;
  flex: 0 0 20px;
  place-items: center;
  border-radius: 6px;
  background: var(--ride-soft);
  color: var(--ride-primary);
  font-size: 13px;
  font-weight: 700;
}
.shortcut-work { background: #ecf7f4; color: #258a76; }
.shortcut-school { background: #fff4e9; color: #ac6526; }
.shortcut-copy { display: flex; min-width: 0; flex-direction: column; text-align: left; }
.shortcut-label { font-size: 12px; font-weight: 700; white-space: nowrap; }
.shortcut-caption { overflow: hidden; color: var(--ride-muted); font-size: 10px; text-overflow: ellipsis; white-space: nowrap; }
.address-page .shortcut-edit {
  display: flex;
  flex: 0 0 24px;
  align-items: center;
  justify-content: center;
  padding: 0;
  color: var(--ride-muted);
  background: transparent;
  font-size: 14px;
  font-weight: 700;
  line-height: 1;
}
.address-page .shortcut-edit:active { background: var(--ride-soft); }
.recommendation-section { margin-top: 26rpx; overflow: hidden; border: 1px solid var(--ride-line); border-radius: 22rpx; background: var(--ride-surface); }
.recommendation-heading { padding: 18rpx 22rpx; background: var(--ride-soft); }
.recommendation-heading, .results-heading { display: flex; align-items: center; justify-content: space-between; }
.recommendation-title { display: block; font-size: 29rpx; font-weight: 750; letter-spacing: .5rpx; }
.recommendation-subtitle { display: block; margin-top: 4rpx; color: #8a96ab; font-size: 21rpx; }
.recommendation-card {
  overflow: hidden;
  background: var(--ride-surface);
}
.recommendation-place {
  width: 100%;
  min-height: 88rpx;
  display: flex;
  align-items: center;
  gap: 15rpx;
  padding: 13rpx 17rpx;
  border-radius: 0;
  background: #fff;
  color: #202d47;
  text-align: left;
  line-height: 1.3;
}
.recommendation-place + .recommendation-place { border-top: 1rpx solid #eef1f6; }
.recommendation-place:active, .place-result:active { background: #f5f8ff; }
.recommendation-pin, .result-pin {
  position: relative;
  flex: none;
  width: 30rpx;
  height: 30rpx;
  border: 4rpx solid #829cf1;
  border-radius: 50% 50% 50% 2rpx;
  box-sizing: border-box;
  transform: rotate(-45deg);
}
.recommendation-pin::after, .result-pin::after {
  position: absolute;
  top: 7rpx;
  left: 7rpx;
  width: 8rpx;
  height: 8rpx;
  border-radius: 50%;
  background: #829cf1;
  content: '';
}
.recommendation-copy, .result-copy { flex: 1; min-width: 0; }
.recommendation-name, .recommendation-address, .result-name, .result-address { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.recommendation-name { font-size: 24rpx; font-weight: 650; }
.recommendation-address { margin-top: 4rpx; color: #8a96ab; font-size: 20rpx; }
.recommendation-reason {
  max-width: 110rpx;
  padding: 6rpx 9rpx;
  border-radius: 10rpx;
  background: #f5f7fc;
  color: #7785a0;
  font-size: 18rpx;
  white-space: nowrap;
}
.city-results { margin-top: 24rpx; }
.results-heading { margin: 0 2rpx 11rpx; }
.results-title { font-size: 27rpx; font-weight: 700; }
.results-count { color: #98a2b4; font-size: 21rpx; }
.results-list {
  overflow: hidden;
  border: 1rpx solid #e7ecf5;
  border-radius: 22rpx;
  background: #fff;
}
.place-result {
  width: 100%;
  min-height: 96rpx;
  display: flex;
  align-items: center;
  gap: 17rpx;
  padding: 15rpx 18rpx;
  border-radius: 0;
  background: #fff;
  color: #202d47;
  text-align: left;
  line-height: 1.35;
}
.place-result + .place-result { border-top: 1rpx solid #edf0f5; }
.result-pin { width: 28rpx; height: 28rpx; border-color: #5e7ce8; }
.result-pin::after { background: #5e7ce8; }
.result-name { font-size: 25rpx; font-weight: 650; }
.result-address { margin-top: 4rpx; color: #8a96ab; font-size: 20rpx; }
.selected-mark {
  padding: 6rpx 10rpx;
  border-radius: 12rpx;
  background: #eef3ff;
  color: #315efb;
  font-size: 19rpx;
  font-weight: 650;
}
.address-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  margin-top: 12rpx;
  padding: 36rpx 16rpx;
  border: 1rpx solid #e7ecf5;
  border-radius: 20rpx;
  background: #fff;
  text-align: center;
}
.empty-search-icon {
  width: 32rpx;
  height: 32rpx;
  margin-bottom: 13rpx;
  border: 4rpx solid #b7c2d7;
  border-radius: 50%;
  box-sizing: border-box;
}
.empty-title { font-size: 25rpx; font-weight: 650; }
.empty-copy { margin-top: 7rpx; color: #8a96ab; font-size: 21rpx; }
.save-hint {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12rpx;
  margin-top: 16rpx;
  padding: 15rpx 17rpx;
  border: 1rpx solid #dce6ff;
  border-radius: 18rpx;
  background: #edf3ff;
}
.save-hint-copy { min-width: 0; }
.save-hint-title, .save-hint-detail { display: block; }
.save-hint-title { font-size: 22rpx; font-weight: 700; }
.save-hint-detail { margin-top: 4rpx; color: #7685a3; font-size: 19rpx; }
.save-cancel {
  flex: none;
  padding: 9rpx 13rpx;
  border-radius: 12rpx;
  background: #fff;
  color: #536687;
  font-size: 21rpx;
}
.address-next {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-height: 88rpx;
  margin-top: 22rpx !important;
  border-radius: 20rpx;
  background: #315efb;
  box-shadow: 0 10rpx 20rpx rgba(49, 94, 251, .17);
  color: #fff;
  font-size: 29rpx;
  font-weight: 700;
  line-height: 1.35;
}
.address-next[disabled] { background: #c7d2eb; box-shadow: none; color: #71809c; }
@media (max-width: 350px) {
  .address-content { padding-right: 20rpx; padding-left: 20rpx; }
  .shortcut-row { gap: 5px; }
  .address-page .saved-shortcut { padding-inline: 4px; }
  .recommendation-reason { max-width: 92rpx; padding: 5rpx 7rpx; }
}
</style>
