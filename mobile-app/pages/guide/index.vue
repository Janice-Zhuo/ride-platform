<script setup>
import { ref } from 'vue'
import { onBackPress, onShow } from '@dcloudio/uni-app'
import { getDemoSession } from '../../services/demo-auth.js'
import { getPublishedGuides } from '../../services/demo-guide.js'

const session = ref(null)
const guides = ref([])

function refresh() {
  const current = getDemoSession()
  if (!current) {
    session.value = null
    uni.reLaunch({ url: '/pages/login/index' })
    return
  }
  session.value = current
  guides.value = getPublishedGuides(current.activeRole)
}
function back() {
  if (getCurrentPages().length <= 1) {
    uni.switchTab({ url: '/pages/profile/index' })
    return
  }
  uni.navigateBack()
}
function openGuide(id) {
  uni.navigateTo({
    url: '/pages/guide/detail?id=' + encodeURIComponent(id),
    fail: () => uni.showToast({ title: '暂时无法打开详情，请重试', icon: 'none' }),
  })
}
onShow(refresh)
onBackPress(() => {
  if (getCurrentPages().length > 1) return false
  back()
  return true
})
</script>

<template>
  <view class="guide-page">
    <view class="guide-header">
      <button class="guide-back" aria-label="返回" @click="back"><text class="back-arrow">‹</text></button>
      <text class="header-title" role="heading" aria-level="1">用户指南</text>
    </view>
    <view v-if="session" class="guide-content">
      <view class="intro">
        <text class="intro-title">{{ session.activeRole === 'driver' ? '司机指南' : '乘客指南' }}</text>
        <text class="intro-copy">演示指南</text>
      </view>
      <view v-if="guides.length" class="guide-list">
        <button v-for="guide in guides" :key="guide.id" class="guide-item" @click="openGuide(guide.id)">
          <view class="item-copy"><text class="item-title">{{ guide.title }}</text><text class="item-summary">{{ guide.summary }}</text></view>
          <text class="chevron" aria-hidden="true">›</text>
        </button>
      </view>
      <view v-else class="guide-empty"><text class="empty-title">暂无已发布的指南</text></view>
    </view>
  </view>
</template>

<style scoped>
.guide-page { min-height: 100vh; background: var(--ride-background); color: var(--ride-ink); box-sizing: border-box; }
.guide-page button { margin: 0; border: 0; font-family: inherit; }
.guide-page button::after { border: 0; }
.guide-page button:focus-visible { outline: 2px solid var(--ride-primary); outline-offset: -2px; }
.guide-header { min-height: 100rpx; padding: var(--status-bar-height, 0px) 32rpx 0; display: grid; grid-template-columns: 64rpx 1fr 64rpx; place-items: center; background: var(--ride-surface); border-bottom: 1px solid var(--ride-line); }
.guide-back { width: 64rpx; height: 72rpx; display: flex; align-items: center; padding: 0; background: transparent; color: var(--ride-ink); }
.back-arrow { font-size: 64rpx; line-height: 1; margin-top: -6rpx; }
.header-title { font-size: 34rpx; font-weight: 650; }
.guide-content { max-width: 540px; margin: 0 auto; padding: 36rpx 28rpx 64rpx; }
.intro { margin: 0 4rpx 26rpx; }
.intro-title, .intro-copy, .item-title, .item-summary, .empty-title { display: block; }
.intro-title { font-size: 34rpx; font-weight: 700; }
.intro-copy { margin-top: 10rpx; color: var(--ride-muted); font-size: 24rpx; line-height: 1.6; }
.guide-list { overflow: hidden; border: 1px solid var(--ride-line); border-radius: 24rpx; background: var(--ride-surface); }
.guide-item { display: flex; align-items: center; gap: 24rpx; width: 100%; min-height: 124rpx; padding: 25rpx 28rpx; border-radius: 0; background: transparent; color: var(--ride-ink); text-align: left; line-height: 1.4; }
.guide-item + .guide-item { border-top: 1px solid var(--ride-line); }
.guide-item:active { background: var(--ride-soft); }
.item-copy { flex: 1; min-width: 0; }
.item-title { font-size: 29rpx; font-weight: 650; }
.item-summary { margin-top: 8rpx; color: var(--ride-muted); font-size: 24rpx; }
.chevron { color: var(--ride-muted); font-size: 42rpx; }
.guide-empty { padding: 70rpx 24rpx; border: 1px solid var(--ride-line); border-radius: 24rpx; background: var(--ride-surface); text-align: center; }
.empty-title { font-size: 28rpx; font-weight: 650; }
</style>
