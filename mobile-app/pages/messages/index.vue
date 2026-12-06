<script setup>
import RideTabBar from '../../components/RideTabBar.vue'
import { computed, ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { getDemoSession } from '../../services/demo-auth.js'
import { demoOrder, demoRideNotices, selectedOrderFilter } from '../../services/demo-ride.js'

const session = ref(null)
const openedNoticeId = ref(null)
const hasUnread = computed(() => demoRideNotices.value.some((notice) => !notice.read))

onShow(() => {
  session.value = getDemoSession()
  if (!session.value) {
    uni.reLaunch({ url: '/pages/login/index' })
    return
  }
  uni.hideTabBar({ animation: false })
})

function toggleNotice(notice) {
  notice.read = true
  openedNoticeId.value = openedNoticeId.value === notice.id ? null : notice.id
}

function readAll() {
  demoRideNotices.value.forEach((notice) => { notice.read = true })
}

function openTrip() {
  selectedOrderFilter.value = 'all'
  uni.switchTab({ url: '/pages/trips/index' })
}

function noticeTime(timestamp) {
  const time = new Date(timestamp)
  return [time.getHours(), time.getMinutes()].map((value) => String(value).padStart(2, '0')).join(':')
}
</script>

<template>
  <view v-if="session" class="messages-page ride-tab-page">
    <view class="messages-top">
      <view class="top-inner">
        <text class="messages-title" role="heading" aria-level="1">消息</text>
        <button v-if="hasUnread" class="read-all" @click="readAll">全部已读</button>
      </view>
    </view>

    <view class="messages-content">
      <view v-if="!demoRideNotices.length" class="notice-list empty-messages">
        <view class="message-mark"><image class="message-icon" src="/static/tabbar/messages-active.png" mode="aspectFit" /></view>
        <text class="empty-title">暂无消息</text>
        <text class="empty-copy">接单、送达等行程通知会显示在这里。</text>
      </view>

      <template v-else>
        <text class="section-title" role="heading" aria-level="2">行程通知</text>
        <view class="notice-list">
          <view v-for="notice in demoRideNotices" :key="notice.id" class="notice-card">
            <button class="notice-button" :aria-expanded="openedNoticeId === notice.id" @click="toggleNotice(notice)">
              <view class="message-mark"><image class="message-icon" src="/static/tabbar/messages-active.png" mode="aspectFit" /></view>
              <view class="notice-text">
                <text class="notice-title">{{ notice.title }}</text>
                <text class="notice-body" :class="{ 'notice-collapsed': openedNoticeId !== notice.id }">{{ notice.body }}</text>
              </view>
              <view class="notice-meta">
                <text>{{ noticeTime(notice.createdAt) }}</text>
                <view v-if="!notice.read" class="unread-dot" aria-label="未读" />
              </view>
            </button>
            <button v-if="openedNoticeId === notice.id && notice.orderId === demoOrder?.id" class="notice-link" @click="openTrip">查看行程</button>
          </view>
        </view>
      </template>
    </view>
    <RideTabBar active="messages" />
  </view>
</template>

<style scoped>
.messages-page {
  min-height: calc(100vh - var(--window-bottom, 0px));
  min-height: calc(100dvh - var(--window-bottom, 0px));
  background: var(--ride-background);
  color: var(--ride-ink);
  font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
}
.messages-page view, .messages-page button { box-sizing: border-box; }
.messages-page button { margin: 0; line-height: 1.35; font-family: inherit; }
.messages-page button::after { border: 0; }
.messages-page button:focus-visible { outline: 2px solid var(--ride-primary); outline-offset: 2px; }
.messages-top { padding-top: var(--status-bar-height, 0px); border-bottom: 1px solid var(--ride-line); background: var(--ride-surface); }
.top-inner { display: flex; align-items: center; justify-content: space-between; max-width: 540px; min-height: 58px; margin: 0 auto; padding: 0 16px; }
.messages-title { font-size: 20px; font-weight: 750; letter-spacing: -.02em; }
.messages-page .read-all { min-height: 40px; padding: 5px 4px; background: transparent; color: var(--ride-primary-strong); font-size: 13px; font-weight: 650; }
.messages-content { max-width: 540px; margin: 0 auto; padding: 19px 16px 24px; }
.section-title { display: block; margin: 0 0 8px 4px; color: var(--ride-muted); font-size: 13px; font-weight: 650; }
.notice-list { overflow: hidden; border: 1px solid var(--ride-line); border-radius: 13px; background: var(--ride-surface); }
.notice-card + .notice-card { border-top: 1px solid var(--ride-line); }
.message-mark { display: grid; flex: 0 0 auto; place-items: center; width: 37px; height: 37px; border-radius: 9px; background: var(--ride-soft); }
.message-icon { width: 23px; height: 23px; }
.messages-page .notice-button { display: flex; width: 100%; align-items: flex-start; gap: 10px; min-height: 70px; padding: 12px 13px; background: transparent; color: var(--ride-ink); text-align: left; }
.notice-text { min-width: 0; display: flex; flex: 1; flex-direction: column; gap: 4px; }
.notice-title, .empty-title { font-size: 15px; font-weight: 710; }
.notice-body, .empty-copy { color: var(--ride-muted); font-size: 13px; line-height: 1.45; }
.notice-collapsed { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.notice-meta { display: flex; flex: 0 0 auto; flex-direction: column; align-items: flex-end; gap: 7px; color: var(--ride-muted); font-size: 11px; }
.unread-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--ride-primary); }
.messages-page .notice-link { display: flex; min-height: 38px; justify-content: center; align-items: center; margin: 0 13px 12px auto; padding: 4px 12px; border-radius: 8px; background: var(--ride-soft); color: var(--ride-primary-strong); font-size: 13px; font-weight: 680; }
.empty-messages { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 30px 14px 28px; text-align: center; }
.empty-messages .message-mark { width: 47px; height: 47px; margin-bottom: 5px; }
</style>
