<script setup>
import { computed, ref } from 'vue'
import { onLoad, onShow } from '@dcloudio/uni-app'
import { getDemoSession } from '../../services/demo-auth.js'
import { getDemoWallet, formatWalletAmount, addDemoWalletCredit } from '../../services/demo-wallet.js'
import { getPassengerOrder, payPassengerOrder } from '../../services/demo-booking.js'

const orderId = ref('')
const order = ref(null)
const wallet = ref(null)
const state = ref('loading')
const paying = ref(false)
const crediting = ref(false)
const insufficient = ref(false)
const paymentError = ref('')
const paymentStatus = computed(() => order.value?.paymentStatus || (order.value?.status === 'paid' ? 'paid' : order.value?.status === 'refunded' ? 'refunded' : 'unpaid'))
const canPay = computed(() => order.value?.status === 'completed' && paymentStatus.value === 'unpaid')
const heading = computed(() => {
  if (paymentStatus.value === 'refunded') return '已退款'
  if (paymentStatus.value === 'paid') return '支付成功'
  if (canPay.value) return '行程已结束，待支付'
  if (order.value?.status === 'cancelled' || order.value?.status === 'canceled') return '行程已取消'
  return '行程详情'
})
const fare = computed(() => Number.isFinite(Number(order.value?.price)) ? Number(order.value.price).toFixed(2) : '--')
const balance = computed(() => wallet.value && Number.isFinite(wallet.value.balanceCents) ? formatWalletAmount(wallet.value.balanceCents) : '--')
function formatDate(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}
function load() {
  state.value = 'loading'
  try {
    const session = getDemoSession()
    if (!session) { uni.reLaunch({ url: '/pages/login/index' }); return }
    const result = orderId.value && getPassengerOrder(orderId.value)
    if (!result) { order.value = null; state.value = 'missing'; return }
    order.value = result
    wallet.value = getDemoWallet(session)
    state.value = 'ready'
  } catch {
    state.value = 'error'
  }
}
function back() {
  const pages = getCurrentPages()
  const previous = pages[pages.length - 2]?.route
  const returnToTrips = () => uni.switchTab({ url: '/pages/trips/index' })
  if (!previous || ['pages/ride-address/index', 'pages/ride-confirm/index'].includes(previous)) returnToTrips()
  else uni.navigateBack({ fail: returnToTrips })
}
function openWallet() { uni.navigateTo({ url: '/pages/wallet/index' }) }
async function pay() {
  if (paying.value || !canPay.value) return
  paying.value = true
  paymentError.value = ''
  insufficient.value = false
  try {
    order.value = await payPassengerOrder(orderId.value)
    wallet.value = getDemoWallet(getDemoSession())
  } catch (error) {
    insufficient.value = error?.code === 'INSUFFICIENT_BALANCE'
    paymentError.value = insufficient.value ? '余额不足，请确认余额后重试。' : (error?.message || '支付未完成，请稍后重试。')
  } finally { paying.value = false }
}
async function addCredit() {
  if (crediting.value || paying.value) return
  crediting.value = true
  try {
    await addDemoWalletCredit()
    wallet.value = getDemoWallet(getDemoSession())
    insufficient.value = false
    paymentError.value = '平台余额已补充，请确认后重新支付。'
  } catch (error) {
    paymentError.value = error?.message || '补充余额失败，请稍后重试。'
  } finally { crediting.value = false }
}
onLoad((options) => { orderId.value = String(options?.orderId || '') })
onShow(load)
</script>

<template>
  <view class="detail-page">
    <view class="header"><button class="back" aria-label="返回" @click="back">‹</button><text class="header-title" role="heading" aria-level="1">行程详情</text><view /></view>
    <view v-if="state === 'loading'" class="state">正在加载行程…</view>
    <view v-else-if="state === 'missing'" class="state"><text class="state-title">未找到该行程</text><text>请返回行程列表查看</text><button class="secondary" @click="back">返回</button></view>
    <view v-else-if="state === 'error'" class="state"><text class="state-title">暂时无法加载行程</text><text>请稍后重试</text><button class="secondary" @click="load">重新加载</button></view>
    <view v-else class="content">
      <view class="status-card">
        <view class="status-mark" aria-hidden="true">
          <text v-if="paymentStatus === 'paid' || paymentStatus === 'refunded'">✓</text>
          <image v-else class="status-icon" src="/static/tabbar/trips-active.png" mode="aspectFit" />
        </view>
        <view class="status-copy"><text class="status-title">{{ heading }}</text><text class="status-note">{{ paymentStatus === 'paid' ? '费用已从账户余额扣除' : paymentStatus === 'refunded' ? '款项已退回账户余额' : canPay ? (order.paymentRequestedAt ? '司机已提醒支付，可使用账户余额结算' : '请确认账单并使用余额支付') : order.status === 'cancelled' ? '这笔订单无需支付' : '费用以行程结束时的账单为准' }}</text></view>
      </view>
      <view class="card route-card">
        <view class="card-heading"><text>行程路线</text><text class="vehicle">{{ order.vehicleLabel || (order.mode === 'pool' ? '拼车' : '独享') }}</text></view>
        <view class="route-row"><view class="point start" /><text class="route-name">{{ order.pickup }}</text></view>
        <view class="route-row"><view class="point end" /><text class="route-name">{{ order.place?.name || '目的地' }}</text></view>
        <view v-if="order.distance || order.minutes" class="route-meta">{{ order.distance ? `约 ${order.distance} 公里` : '' }}{{ order.distance && order.minutes ? ' · ' : '' }}{{ order.minutes ? `约 ${order.minutes} 分钟` : '' }}</view>
      </view>
      <view class="card bill-card">
        <view class="card-heading"><text>行程账单</text></view>
        <view class="line"><text>{{ canPay || paymentStatus === 'paid' || paymentStatus === 'refunded' ? '行程费用' : '预估费用' }}</text><text>¥{{ fare }}</text></view>
        <view class="total line"><text>{{ paymentStatus === 'paid' ? '已支付' : paymentStatus === 'refunded' ? '退款金额' : canPay ? '应付金额' : '预估总额' }}</text><text class="amount">¥{{ fare }}</text></view>
        <view v-if="paymentStatus === 'paid' || paymentStatus === 'refunded'" class="receipt">
          <view class="line"><text>支付方式</text><text>账户余额</text></view>
          <view v-if="order.paidAt && formatDate(order.paidAt)" class="line"><text>支付时间</text><text>{{ formatDate(order.paidAt) }}</text></view>
          <view v-if="paymentStatus === 'refunded' && order.refundedAt && formatDate(order.refundedAt)" class="line"><text>退款时间</text><text>{{ formatDate(order.refundedAt) }}</text></view>
        </view>
      </view>
      <view v-if="canPay" class="card payment-card">
        <view class="card-heading"><text>支付方式</text></view>
        <button class="wallet-row" @click="openWallet"><view><text class="wallet-title">账户余额</text><text class="wallet-sub">可用余额 ¥{{ balance }}</text></view><text class="wallet-link">查看 ›</text></button>
        <text v-if="paymentError" class="error-message" role="alert">{{ paymentError }}</text>
        <view v-if="insufficient" class="credit-area"><text>补充平台内部余额，不会从外部账户扣款。</text><button class="credit-button" :disabled="crediting || paying" @click="addCredit">{{ crediting ? '处理中…' : '补充 ¥50 平台余额' }}</button></view>
        <button class="pay-button" :disabled="paying || crediting" @click="pay">{{ paying ? '支付中…' : `确认支付 ¥${fare}` }}</button>
      </view>
      <view class="order-id">订单号 {{ order.id }}</view>
    </view>
  </view>
</template>

<style scoped>
.detail-page { min-height: 100vh; box-sizing: border-box; padding-bottom: calc(24px + env(safe-area-inset-bottom)); color: var(--ride-ink, #172440); background: var(--ride-background, #f5f7fc); font-family: -apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif; }
.detail-page view, .detail-page button { box-sizing: border-box; }
.detail-page button { margin: 0; border: 0; font-family: inherit; line-height: 1.4; }
.detail-page button::after { border: 0; }
.detail-page button:focus-visible { outline: 2px solid var(--ride-primary, #2454dc); outline-offset: 2px; }
.header { padding: var(--status-bar-height, 0px) 16px 0; min-height: 56px; display: grid; grid-template-columns: 44px 1fr 44px; align-items: center; text-align: center; background: var(--ride-surface, #fff); }
.detail-page .back { width: 44px; height: 48px; padding: 0; background: transparent; color: var(--ride-ink, #172440); font-size: 36px; text-align: left; }
.header-title { font-size: 17px; font-weight: 700; }
.content { max-width: 540px; margin: 0 auto; padding: 16px; }
.status-card { display: flex; align-items: center; gap: 13px; padding: 10px 2px 20px; }
.status-mark { flex: 0 0 46px; height: 46px; display: flex; align-items: center; justify-content: center; border-radius: 14px; color: var(--ride-primary, #2454dc); background: var(--ride-soft, #eaf0ff); font-size: 20px; font-weight: 700; }
.status-icon { width: 24px; height: 24px; }
.status-copy { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.status-title { font-size: 19px; font-weight: 750; }
.status-note { color: var(--ride-muted, #77849a); font-size: 12px; line-height: 1.5; }
.card { margin-bottom: 12px; padding: 16px; border: 1px solid var(--ride-line, #edf0f6); border-radius: 13px; background: var(--ride-surface, #fff); }
.card-heading { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 17px; font-size: 15px; font-weight: 700; }
.vehicle { color: var(--ride-primary-strong, #2454dc); font-size: 12px; font-weight: 600; }
.route-row { display: flex; align-items: flex-start; gap: 10px; margin-top: 14px; font-size: 14px; line-height: 1.45; }
.point { flex: 0 0 8px; width: 8px; height: 8px; margin-top: 6px; background: var(--ride-primary, #2454dc); }
.start { border-radius: 50%; }.end { border-radius: 2px; background: var(--ride-ink, #172440); }
.route-name { min-width: 0; overflow-wrap: anywhere; }.route-meta { margin: 13px 0 0 18px; color: var(--ride-muted, #77849a); font-size: 12px; }
.line { display: flex; justify-content: space-between; align-items: baseline; gap: 15px; color: var(--ride-muted, #77849a); font-size: 13px; line-height: 1.5; }.line text:last-child { color: var(--ride-ink, #172440); text-align: right; }
.total { margin-top: 15px; padding-top: 13px; border-top: 1px solid var(--ride-line, #edf0f6); color: var(--ride-ink, #172440); font-weight: 650; }.total .amount { color: var(--ride-primary-strong, #2454dc); font-size: 23px; font-weight: 750; font-variant-numeric: tabular-nums; }
.receipt { margin-top: 13px; padding-top: 12px; border-top: 1px solid var(--ride-line, #edf0f6); }.receipt .line + .line { margin-top: 8px; }
.detail-page .wallet-row { display: flex; align-items: center; justify-content: space-between; width: 100%; padding: 0; background: transparent; color: inherit; text-align: left; }.wallet-row view { display: flex; flex-direction: column; gap: 5px; }.wallet-title { font-size: 14px; font-weight: 650; }.wallet-sub, .wallet-link { color: var(--ride-muted, #77849a); font-size: 12px; }.wallet-link { color: var(--ride-primary, #2454dc); }
.error-message { display: block; margin-top: 14px; color: #b13c38; font-size: 13px; line-height: 1.5; }.detail-page .pay-button { display: flex; align-items: center; justify-content: center; width: 100%; min-height: 46px; padding: 8px 12px; margin-top: 17px; border-radius: 9px; color: var(--ride-on-primary, #fff); background: var(--ride-primary, #2454dc); font-size: 15px; font-weight: 700; }.detail-page .pay-button[disabled] { opacity: .6; }
.credit-area { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; margin-top: 10px; color: var(--ride-muted, #77849a); font-size: 12px; line-height: 1.5; }.detail-page .credit-button { display: flex; align-items: center; justify-content: center; min-height: 42px; padding: 8px 12px; border-radius: 7px; color: var(--ride-primary, #2454dc); background: var(--ride-soft, #eaf0ff); font-size: 13px; font-weight: 650; }
.order-id { padding: 2px; color: var(--ride-muted, #77849a); font-size: 12px; overflow-wrap: anywhere; }.state { display: flex; flex-direction: column; align-items: center; gap: 10px; margin: 20px 16px; padding: 40px 16px; border-radius: 13px; color: var(--ride-muted, #77849a); background: var(--ride-surface, #fff); font-size: 13px; text-align: center; }.state-title { color: var(--ride-ink, #172440); font-size: 16px; font-weight: 700; }.detail-page .secondary { margin-top: 8px; padding: 9px 20px; border-radius: 8px; color: var(--ride-primary, #2454dc); background: var(--ride-soft, #eaf0ff); font-size: 13px; }
</style>

