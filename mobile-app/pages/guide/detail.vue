<script setup>
import { ref } from 'vue'
import { onBackPress, onLoad, onShow } from '@dcloudio/uni-app'
import { getDemoSession } from '../../services/demo-auth.js'
import { getPublishedGuide } from '../../services/demo-guide.js'

const guideId = ref('')
const session = ref(null)
const guide = ref(null)

onLoad((query) => { guideId.value = typeof query?.id === 'string' ? query.id : '' })
function refresh() {
  const current = getDemoSession()
  if (!current) {
    session.value = null
    guide.value = null
    uni.reLaunch({ url: '/pages/login/index' })
    return
  }
  session.value = current
  guide.value = getPublishedGuide(guideId.value, current.activeRole)
}
function previousPageIsList() {
  const stack = getCurrentPages()
  return stack[stack.length - 2]?.route === 'pages/guide/index'
}

function back() {
  if (previousPageIsList()) {
    uni.navigateBack()
    return
  }
  uni.redirectTo({
    url: '/pages/guide/index',
    fail: () => uni.switchTab({ url: '/pages/profile/index' }),
  })
}

onShow(refresh)
onBackPress(({ from }) => {
  if (from === 'navigateBack' || previousPageIsList()) return false
  back()
  return true
})
</script>

<template>
  <view class="guide-page">
    <view class="guide-header">
      <button class="guide-back" aria-label="返回" @click="back"><text class="back-arrow">‹</text></button>
      <text class="header-title" role="heading" aria-level="1">指南详情</text>
    </view>
    <view v-if="session" class="guide-content">
      <view v-if="guide" class="article">
        <text class="article-label">演示指南</text>
        <text class="guide-detail-title" role="heading" aria-level="2">{{ guide.title }}</text>
        <view class="guide-detail-body"><text v-for="(paragraph, index) in guide.paragraphs" :key="index" class="paragraph">{{ paragraph }}</text></view>
      </view>
      <view v-else class="guide-empty"><text class="empty-title">指南暂不可查看</text><text class="empty-copy">请返回列表查看适用于当前身份的指南。</text><button class="return-button" @click="back">返回列表</button></view>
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
.guide-content { max-width: 540px; margin: 0 auto; padding: 30rpx 28rpx 64rpx; }
.article, .guide-empty { padding: 36rpx 30rpx; border: 1px solid var(--ride-line); border-radius: 24rpx; background: var(--ride-surface); }
.article-label { display: block; color: var(--ride-primary-strong); font-size: 23rpx; }
.guide-detail-title { display: block; margin-top: 16rpx; font-size: 38rpx; line-height: 1.4; font-weight: 700; }
.guide-detail-body { margin-top: 28rpx; }
.paragraph { display: block; color: var(--ride-muted); font-size: 28rpx; line-height: 1.85; }
.paragraph + .paragraph { margin-top: 24rpx; }
.guide-empty { padding: 70rpx 24rpx; text-align: center; }
.empty-title, .empty-copy { display: block; }
.empty-title { font-size: 28rpx; font-weight: 650; }
.empty-copy { margin-top: 12rpx; color: var(--ride-muted); font-size: 24rpx; line-height: 1.6; }
.guide-page .return-button { margin: 28rpx auto 0; padding: 0 36rpx; border-radius: 36rpx; background: var(--ride-soft); color: var(--ride-primary-strong); font-size: 25rpx; line-height: 2.6; }
</style>
