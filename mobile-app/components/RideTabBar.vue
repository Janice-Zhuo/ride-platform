<template>
  <view class="ride-tabbar" role="navigation" aria-label="主导航">
    <button
      v-for="item in items"
      :key="item.key"
      class="ride-tabbar-item"
      :class="{ 'is-active': active === item.key }"
      :aria-label="item.key === 'messages' && hasUnread ? '消息，有未读通知' : item.label"
      :aria-current="active === item.key ? 'page' : undefined"
      @click="go(item)"
    >
      <view class="ride-tabbar-icon-wrap" aria-hidden="true">
        <image class="ride-tabbar-icon" :src="iconPath(item.key, active === item.key)" mode="aspectFit" />
        <view v-if="item.key === 'messages' && hasUnread" class="ride-tabbar-dot" />
      </view>
      <text class="ride-tabbar-label">{{ item.label }}</text>
    </button>
  </view>
</template>

<script setup>
import { computed } from 'vue'
import { demoRideNotices } from '../services/demo-ride.js'

const props = defineProps({
  active: { type: String, required: true }
})

const hasUnread = computed(() => demoRideNotices.value.some((notice) => !notice.read))

const items = [
  { key: 'home', label: '首页', url: '/pages/index/index' },
  { key: 'messages', label: '消息', url: '/pages/messages/index' },
  { key: 'trips', label: '行程', url: '/pages/trips/index' },
  { key: 'profile', label: '我的', url: '/pages/profile/index' }
]

function iconPath(key, selected) {
  return `/static/floating-tabs/${key}-${selected ? 'active' : 'inactive'}.png`
}

function go(item) {
  if (item.key !== props.active) uni.switchTab({ url: item.url })
}
</script>

<style scoped>
.ride-tabbar {
  position: fixed;
  z-index: 1000;
  left: 50%;
  bottom: calc(12px + var(--ride-tabbar-offset, env(safe-area-inset-bottom, 0px)));
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  box-sizing: border-box;
  width: calc(100% - 28px);
  max-width: 460px;
  height: 60px;
  padding: 5px;
  border: 1px solid rgba(255, 255, 255, .88);
  border-radius: 999px;
  background: rgba(247, 249, 255, .94);
  box-shadow: 0 8px 28px rgba(38, 64, 108, .18), inset 0 1px 0 rgba(255, 255, 255, .9);
  -webkit-backdrop-filter: blur(18px) saturate(145%);
  backdrop-filter: blur(18px) saturate(145%);
}
@supports ((-webkit-backdrop-filter: blur(1px)) or (backdrop-filter: blur(1px))) {
  .ride-tabbar { background: rgba(245, 248, 255, .66); }
}
.ride-tabbar-item {
  display: flex;
  flex: 1 1 0;
  min-width: 0;
  height: 48px;
  margin: 0;
  padding: 0;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  gap: 3px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--ride-ink);
  line-height: 1;
  font-size: 12px;
  font-weight: 600;
}
.ride-tabbar-item::after { border: 0; }
.ride-tabbar-item.is-active {
  color: var(--ride-primary-strong);
  background: rgba(35, 69, 230, .12);
}
.ride-tabbar-item:focus-visible { outline: 2px solid var(--ride-primary); outline-offset: -2px; }
.ride-tabbar-icon-wrap { position: relative; flex: 0 0 26px; width: 26px; height: 26px; }
.ride-tabbar-icon { display: block; width: 100%; height: 100%; }
.ride-tabbar-dot { position: absolute; top: -1px; right: -3px; width: 7px; height: 7px; border: 1px solid var(--ride-surface); border-radius: 50%; background: #d75f57; }
.ride-tabbar-label { white-space: nowrap; }
</style>
