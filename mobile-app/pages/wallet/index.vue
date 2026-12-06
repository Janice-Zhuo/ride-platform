<script setup>
import { computed, ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { getDemoSession } from '../../services/demo-auth.js'
import { getDemoWallet, formatWalletAmount } from '../../services/demo-wallet.js'

const wallet = ref(null)
const error = ref(false)
const selectedFilter = ref('all')
const expandedId = ref(null)
const filters = [{ id: 'all', label: '全部' }, { id: 'income', label: '收入' }, { id: 'expense', label: '支出' }]
const kindLabels = { grant: '余额发放', payment: '行程支付', refund: '退款', earning: '行程收入' }
const kindMarks = { grant: '发', payment: '行', refund: '退', earning: '收' }
const visibleEntries = computed(() => {
  const entries = wallet.value?.entries || []
  if (selectedFilter.value === 'income') return entries.filter((entry) => entry.amountCents > 0)
  if (selectedFilter.value === 'expense') return entries.filter((entry) => entry.amountCents < 0)
  return entries
})
function loadWallet() {
  error.value = false
  wallet.value = null
  try {
    const session = getDemoSession()
    if (!session) {
      uni.reLaunch({ url: '/pages/login/index' })
      return
    }
    const result = getDemoWallet(session)
    if (!result || !Number.isFinite(result.balanceCents) || !Array.isArray(result.entries)) throw new Error('Invalid wallet data')
    wallet.value = result
  } catch {
    error.value = true
  }
}
function back() {
  uni.navigateBack({ fail: () => uni.switchTab({ url: '/pages/profile/index' }) })
}
function selectFilter(id) {
  selectedFilter.value = id
  expandedId.value = null
}
function toggleEntry(id) { expandedId.value = expandedId.value === id ? null : id }
function signedAmount(cents) { return `${cents < 0 ? '-' : '+'}¥${formatWalletAmount(Math.abs(cents))}` }
function formatDate(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  const pad = (number) => String(number).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}
onShow(loadWallet)
</script>

<template>
  <view class="wallet-page">
    <view class="wallet-header">
      <button class="wallet-back" aria-label="返回" @click="back"><text class="back-arrow">‹</text></button>
      <text class="header-title" role="heading" aria-level="1">余额与流水</text>
    </view>
    <view v-if="error" class="state-card error-state">
      <view class="state-icon">!</view><text class="state-title">暂时无法加载钱包</text>
      <text class="state-description">请稍后重试</text><button class="retry-button" @click="loadWallet">重新加载</button>
    </view>
    <view v-else-if="wallet" class="wallet-content">
      <view class="balance-card">
        <view class="balance-top"><text>账户余额</text><text class="balance-tag">演示数据</text></view>
        <view class="balance-number"><text class="currency">¥</text><text class="wallet-balance-amount">{{ formatWalletAmount(wallet.balanceCents) }}</text></view>
      </view>
      <view class="ledger-section">
        <view class="section-heading"><text class="section-title">收支明细</text></view>
        <view class="filter-bar">
          <button v-for="filter in filters" :key="filter.id" class="wallet-filter" :class="{ active: selectedFilter === filter.id }" :aria-pressed="selectedFilter === filter.id" @click="selectFilter(filter.id)">{{ filter.label }}</button>
        </view>
        <view v-if="visibleEntries.length" class="ledger-list">
          <view v-for="entry in visibleEntries" :key="entry.id" class="ledger-entry">
            <button class="entry-main" :aria-expanded="expandedId === entry.id" @click="toggleEntry(entry.id)">
              <view class="entry-icon" :class="{ outgoing: entry.amountCents < 0 }">{{ kindMarks[entry.kind] || '账' }}</view>
              <view class="entry-copy"><text class="entry-title">{{ entry.title }}</text><text class="entry-date">{{ formatDate(entry.postedAt) }}</text></view>
              <view class="entry-end"><text class="entry-amount" :class="{ income: entry.amountCents > 0 }">{{ signedAmount(entry.amountCents) }}</text><text class="entry-chevron">{{ expandedId === entry.id ? '收起' : '详情' }} {{ expandedId === entry.id ? '⌃' : '⌄' }}</text></view>
            </button>
            <view v-if="expandedId === entry.id" class="ledger-entry-detail">
              <view class="detail-row"><text>类型</text><text>{{ kindLabels[entry.kind] || '账户流水' }}</text></view>
              <view class="detail-row"><text>说明</text><text class="detail-value">{{ entry.description || '暂无说明' }}</text></view>
            </view>
          </view>
        </view>
        <view v-else class="wallet-empty">
          <view class="empty-art">≡</view><text class="state-title">{{ wallet.entries.length ? '暂无相关流水' : '暂无流水记录' }}</text>
          <text class="state-description">{{ wallet.entries.length ? '试试切换其他分类' : '账户有收支后，记录会显示在这里' }}</text>
        </view>
      </view>
    </view>
    <view v-else class="state-card"><text class="state-description">正在加载钱包…</text></view>
  </view>
</template>

<style scoped>
.wallet-page { min-height: 100vh; background: var(--ride-background, #f5f7fc); color: var(--ride-ink, #172440); padding-bottom: 64rpx; box-sizing: border-box; }
.wallet-page button { margin: 0; border: 0; }
.wallet-page button::after { border: 0; }
.wallet-page button:focus-visible { outline: 2px solid var(--ride-primary); outline-offset: -2px; }
.wallet-header { min-height: 100rpx; padding: var(--status-bar-height, 0px) 32rpx 0; display: grid; grid-template-columns: 64rpx 1fr 64rpx; place-items: center; background: var(--ride-surface, #fff); }
.wallet-back { width: 64rpx; height: 72rpx; display: flex; align-items: center; padding: 0; background: transparent; color: var(--ride-ink, #172440); }
.back-arrow { font-size: 64rpx; line-height: 1; margin-top: -6rpx; }
.header-title { font-size: 34rpx; font-weight: 650; }
.wallet-content { max-width: 540px; margin: 0 auto; padding: 28rpx 28rpx 0; }
.balance-card {
  padding: 30rpx 34rpx 32rpx;
  border: 1rpx solid var(--ride-line);
  border-radius: 24rpx;
  color: var(--ride-ink);
  background: var(--ride-surface);
}
.balance-top { display: flex; justify-content: space-between; align-items: baseline; gap: 16rpx; color: var(--ride-muted); font-size: 26rpx; }
.balance-tag { font-size: 22rpx; }
.balance-number { display: flex; align-items: baseline; gap: 8rpx; margin-top: 18rpx; }
.currency { font-size: 31rpx; font-weight: 500; }
.wallet-balance-amount { font-size: 58rpx; font-weight: 600; font-variant-numeric: tabular-nums; }
.ledger-section { margin-top: 42rpx; }
.section-heading { display: flex; align-items: baseline; justify-content: space-between; margin: 0 4rpx 22rpx; }
.section-title { font-size: 32rpx; font-weight: 700; }
.filter-bar { display: flex; gap: 16rpx; margin-bottom: 22rpx; }
.wallet-filter { padding: 13rpx 29rpx; line-height: 1.5; border-radius: 36rpx; color: var(--ride-muted, #77849a); background: var(--ride-surface, #fff); font-size: 25rpx; }
.wallet-filter.active { color: var(--ride-primary, #2454dc); background: var(--ride-soft, #eaf0ff); font-weight: 600; }
.ledger-list { background: var(--ride-surface, #fff); border-radius: 24rpx; overflow: hidden; }
.ledger-entry { border-bottom: 1rpx solid var(--ride-line, #edf0f6); }
.ledger-entry:last-child { border-bottom: 0; }
.entry-main { display: flex; align-items: center; gap: 22rpx; width: 100%; padding: 26rpx 28rpx; background: transparent; color: inherit; text-align: left; line-height: 1.3; }
.entry-icon { display: flex; align-items: center; justify-content: center; flex-shrink: 0; width: 72rpx; height: 72rpx; border-radius: 22rpx; color: var(--ride-primary, #2454dc); background: var(--ride-soft, #eaf0ff); font-size: 27rpx; font-weight: 600; }
.entry-icon.outgoing { color: #60718d; background: #f0f3f8; }
.entry-copy { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 10rpx; }
.entry-title { font-size: 28rpx; font-weight: 600; }
.entry-date { color: var(--ride-muted, #77849a); font-size: 22rpx; }
.entry-end { display: flex; flex-direction: column; align-items: flex-end; gap: 10rpx; }
.entry-amount { font-size: 29rpx; font-weight: 700; white-space: nowrap; }
.entry-amount.income { color: var(--ride-primary, #2454dc); }
.entry-chevron { font-size: 22rpx; color: var(--ride-muted, #77849a); }
.ledger-entry-detail { margin: 0 28rpx 26rpx 122rpx; padding: 18rpx 20rpx; border-radius: 14rpx; background: var(--ride-background, #f5f7fc); }
.detail-row { display: flex; justify-content: space-between; gap: 24rpx; color: var(--ride-muted, #77849a); font-size: 23rpx; line-height: 1.6; }
.detail-row + .detail-row { margin-top: 10rpx; }
.detail-value { text-align: right; color: var(--ride-ink, #172440); }
.wallet-empty, .state-card { display: flex; flex-direction: column; align-items: center; text-align: center; background: var(--ride-surface, #fff); border-radius: 24rpx; padding: 72rpx 24rpx; }
.empty-art, .state-icon { display: flex; align-items: center; justify-content: center; width: 88rpx; height: 88rpx; margin-bottom: 24rpx; border-radius: 50%; color: var(--ride-primary, #2454dc); background: var(--ride-soft, #eaf0ff); font-size: 48rpx; }
.state-title { font-size: 28rpx; font-weight: 600; }
.state-description { margin-top: 12rpx; color: var(--ride-muted, #77849a); font-size: 24rpx; }
.error-state { margin: 32rpx 28rpx; }
.wallet-page .retry-button { margin-top: 28rpx; padding: 0 36rpx; border: 0; border-radius: 36rpx; color: var(--ride-on-primary, #fff); background: var(--ride-primary, #2454dc); font-size: 25rpx; line-height: 2.6; }
.retry-button::after { border: 0; }
</style>
