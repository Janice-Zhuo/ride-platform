<script setup>
import { computed, ref } from 'vue'
import { onLoad, onShow } from '@dcloudio/uni-app'
import { campaignById } from '../../services/demo-campaigns.js'
import { getDemoSession } from '../../services/demo-auth.js'

const campaign = ref(null)
const actionLabel = computed(() => campaign.value?.action === 'driver' ? '查看司机申请' : campaign.value?.action === 'guide' ? '打开用户指南' : '')

onLoad(({ id }) => { campaign.value = campaignById(id) || null })
onShow(() => { if (!getDemoSession()) uni.reLaunch({ url: '/pages/login/index' }) })
function back() { uni.navigateBack({ delta: 1, fail: () => uni.switchTab({ url: '/pages/index/index' }) }) }
function act() {
  const url = campaign.value?.action === 'driver' ? '/pages/driver-qualification/index' : '/pages/guide/index'
  uni.navigateTo({ url })
}
</script>

<template>
  <view class="campaign-page">
    <view class="campaign-top"><button aria-label="返回" @click="back">‹</button><text>活动详情</text></view>
    <view v-if="campaign" class="campaign-content">
      <image class="campaign-art" :src="campaign.image" mode="widthFix" :alt="campaign.title" />
      <text class="campaign-title">{{ campaign.title }}</text>
      <text class="campaign-copy">{{ campaign.description }}</text>
      <view class="campaign-state">活动内容为演示，尚未接入的服务以页面说明为准</view>
      <button v-if="actionLabel" class="campaign-action" @click="act">{{ actionLabel }}</button>
    </view>
    <view v-else class="campaign-content"><text>活动不存在或已下线</text></view>
  </view>
</template>

<style scoped>
.campaign-page { min-height: 100vh; background: var(--ride-background); color: var(--ride-ink); box-sizing: border-box; }
.campaign-page button { margin: 0; font-family: inherit; }
.campaign-page button::after { border: 0; }
.campaign-top { display: flex; align-items: center; gap: 14px; min-height: 58px; padding: var(--status-bar-height, 0px) 17px 0; background: var(--ride-surface); font-size: 18px; font-weight: 720; }
.campaign-top button { width: 32px; padding: 0; border: 0; background: transparent; color: var(--ride-ink); font-size: 34px; }
.campaign-content { max-width: 540px; margin: 0 auto; padding: 20px 17px 40px; }
.campaign-art { display: block; width: 100%; overflow: hidden; border-radius: 17px; }
.campaign-title { display: block; margin-top: 20px; font-size: 21px; font-weight: 740; }
.campaign-copy { display: block; margin-top: 10px; color: var(--ride-muted); font-size: 14px; line-height: 1.6; }
.campaign-state { margin-top: 18px; padding: 11px 13px; border-radius: 10px; background: var(--ride-soft); color: var(--ride-primary-strong); font-size: 12px; line-height: 1.5; }
.campaign-page .campaign-action { width: 100%; min-height: 48px; margin-top: 20px; border-radius: 11px; background: var(--ride-primary); color: var(--ride-on-primary); text-align: center; font-size: 15px; font-weight: 680; }
</style>
