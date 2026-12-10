<script setup>
import RideTabBar from '../../components/RideTabBar.vue'
import { computed, reactive, ref, watch } from 'vue'
import { onBackPress, onShow, onUnload } from '@dcloudio/uni-app'
import {
  clearDemoSession, createDemoChallenge, getDemoSession, isValidEmail,
  normalizeEmail, rebindDemoEmail, saveDemoProfile,
} from '../../services/demo-auth.js'
import { demoOrder, isTripInProgress, orderFilters, selectedOrderFilter } from '../../services/demo-ride.js'
import { formatWalletAmount, getDemoWallet } from '../../services/demo-wallet.js'
import { campaignsFor, campaignUrl } from '../../services/demo-campaigns.js'

const orderShortcutIcons = {
  trip: '/static/floating-tabs/trips-active.png',
  time: '/static/booking-icons/clock.png',
  wallet: '/static/booking-icons/wallet.png',
}

const avatars = [
  { id: 'blue', label: '克莱因蓝' },
  { id: 'navy', label: '深蓝' },
  { id: 'ice', label: '冰蓝' },
  { id: 'gray', label: '蓝灰' },
]
const session = ref(null)
const screen = ref('main')
const openedHelp = ref(-1)
const profileCampaigns = campaignsFor('profile')

const pageTitles = {
  main: '我的', edit: '编辑资料', email: '换绑邮箱',
  support: '客服与帮助', recharge: '充值中心',
}
const helpQuestions = [
  { title: '如何查看或继续行程？', detail: '在「我的订单」选择当前订单。司机接单前可查看等待状态，司机接单后可查看接驾进度。' },
  { title: '余额不足怎么办？', detail: '内部余额由项目管理员发放。请联系项目管理员处理发放、账务异常或退款。' },
  { title: '司机资质审核在哪里看？', detail: '在「我的」打开「成为司机」，查看资质状态和切换身份的条件。' },
]
const error = ref('')
const emailDraft = ref('')
const code = ref('')
const challenge = ref(null)
const now = ref(Date.now())
const draft = reactive({ displayName: '', contact: '', avatar: 'blue' })
let clock

const profile = computed(() => session.value?.profile)
const isDriver = computed(() => session.value?.activeRole === 'driver')
const initial = computed(() => Array.from(profile.value?.displayName ?? '乘')[0] || '乘')
const draftInitial = computed(() => Array.from(draft.displayName.trim())[0] || initial.value)
const nextEmail = computed(() => normalizeEmail(emailDraft.value))
const activeChallenge = computed(() => challenge.value?.email === nextEmail.value ? challenge.value : null)
const resend = computed(() => Math.max(0, Math.ceil(((activeChallenge.value?.retryAt ?? 0) - now.value) / 1000)))
const codeVisible = computed(() => activeChallenge.value?.expiresAt > now.value)
const title = computed(() => pageTitles[screen.value])
const driverBusy = computed(() => isDriver.value && isTripInProgress(demoOrder.value) && demoOrder.value.status !== 'waiting')
const demoBalance = computed(() => formatWalletAmount(getDemoWallet(session.value).balanceCents))

function refresh() {
  const current = getDemoSession()
  if (!current) {
    uni.reLaunch({ url: '/pages/login/index' })
    return
  }
  session.value = current
  uni.hideTabBar({ animation: false })
}

function showScreen(next) {
  error.value = ''
  openedHelp.value = -1
  screen.value = next
  uni.pageScrollTo({ scrollTop: 0, duration: 0 })
}

function back() {
  resetEmail()
  showScreen('main')
}

function openOrders(filter) {
  selectedOrderFilter.value = filter
  uni.switchTab({ url: '/pages/trips/index' })
}

function openWallet() {
  uni.navigateTo({
    url: '/pages/wallet/index',
    fail: () => uni.showToast({ title: '暂时无法打开钱包，请重试', icon: 'none' }),
  })
}

function openCampaign(item) {
  if (item.action === 'driver') return openDriverQualification()
  uni.navigateTo({ url: campaignUrl(item.id), fail: () => uni.showToast({ title: '暂时无法打开活动', icon: 'none' }) })
}

function openGuide() {
  uni.navigateTo({
    url: '/pages/guide/index',
    fail: () => uni.showToast({ title: '暂时无法打开用户指南，请重试', icon: 'none' }),
  })
}

function editProfile() {
  Object.assign(draft, {
    displayName: profile.value.displayName,
    contact: profile.value.contact,
    avatar: profile.value.avatar,
  })
  showScreen('edit')
}

function saveProfile() {
  try {
    saveDemoProfile(draft)
    refresh()
    showScreen('main')
    uni.showToast({ title: '资料已保存', icon: 'success' })
  } catch (failure) {
    error.value = failure?.message || '保存失败，请重试'
  }
}

function resetEmail() {
  clearInterval(clock)
  clock = undefined
  emailDraft.value = ''
  code.value = ''
  challenge.value = null
}

function editEmail() {
  resetEmail()
  showScreen('email')
}

watch(nextEmail, () => {
  code.value = ''
  error.value = ''
})

function sendCode() {
  error.value = ''
  if (!isValidEmail(nextEmail.value)) {
    error.value = '请输入有效的新邮箱'
    return
  }
  if (nextEmail.value === profile.value.email) {
    error.value = '新邮箱和当前邮箱相同'
    return
  }
  if (resend.value) return
  challenge.value = createDemoChallenge(nextEmail.value)
  now.value = Date.now()
  clearInterval(clock)
  clock = setInterval(() => {
    now.value = Date.now()
    if (now.value >= challenge.value.expiresAt) clearInterval(clock)
  }, 1000)
}

function saveEmail() {
  try {
    rebindDemoEmail(nextEmail.value, activeChallenge.value, code.value)
    refresh()
    resetEmail()
    showScreen('main')
    uni.showToast({ title: '邮箱已更新', icon: 'success' })
  } catch (failure) {
    error.value = failure?.message || '换绑失败，请重试'
  }
}

function openDriverQualification() {
  uni.navigateTo({
    url: '/pages/driver-qualification/index',
    fail: () => uni.showToast({ title: '暂时无法打开司机资质', icon: 'none' }),
  })
}

function logout() {
  if (driverBusy.value) {
    error.value = '请先完成正在进行的接送任务'
    return
  }
  try {
    clearDemoSession()
    uni.reLaunch({ url: '/pages/login/index' })
  } catch {
    error.value = '退出失败，请重试'
  }
}

onShow(refresh)
onUnload(() => clearInterval(clock))
onBackPress(() => {
  if (screen.value === 'main') return false
  back()
  return true
})
</script>

<template>
  <view v-if="profile" class="profile-page" :class="{ 'ride-tab-page': screen === 'main' }">
    <view class="profile-top">
      <view class="top-inner">
        <button v-if="screen !== 'main'" class="back-button" aria-label="返回" @click="back"><view class="back-arrow" /></button>
        <text class="page-title" role="heading" aria-level="1">{{ title }}</text>
      </view>
    </view>

    <view class="profile-content">
      <template v-if="screen === 'main'">
        <view class="account-card">
          <view class="avatar" :class="'avatar-' + profile.avatar">{{ initial }}</view>
          <view class="account-information">
            <text class="account-name">{{ profile.displayName }}</text>
            <text class="account-email">{{ profile.email }}</text>
          </view>
          <text class="account-role">{{ isDriver ? '司机' : '乘客' }}</text>
        </view>

        <text class="group-title" role="heading" aria-level="2">我的订单</text>
        <view class="settings-group shortcut-grid shortcuts-four">
          <button v-for="filter in orderFilters" :key="filter.id" class="shortcut"
            :class="'order-shortcut-' + filter.id" @click="openOrders(filter.id)">
            <view class="shortcut-icon" aria-hidden="true"><image :src="orderShortcutIcons[filter.icon]" mode="aspectFit" /></view>
            <text class="shortcut-title">{{ filter.label }}</text>
          </button>
          <button class="shortcut support-entry" @click="showScreen('support')">
            <view class="shortcut-icon" aria-hidden="true"><image src="/static/floating-tabs/messages-active.png" mode="aspectFit" /></view>
            <text class="shortcut-title">客服</text>
          </button>
        </view>

        <text class="group-title" role="heading" aria-level="2">我的钱包</text>
        <view class="settings-group">
          <button class="setting-row wallet-entry" @click="openWallet">
            <view class="shortcut-icon" aria-hidden="true"><image src="/static/booking-icons/wallet.png" mode="aspectFit" /></view>
            <view class="setting-copy"><text class="setting-name">余额与流水</text><text class="setting-detail">平台内部余额</text></view>
            <text class="wallet-price">¥{{ demoBalance }}</text>
          </button>
        </view>

        <text class="group-title" role="heading" aria-level="2">出行服务</text>
        <view class="settings-group shortcut-grid shortcuts-three">
          <button class="shortcut driver-entry" @click="openDriverQualification">
            <view class="shortcut-icon" aria-hidden="true"><image src="/static/floating-tabs/profile-active.png" mode="aspectFit" /></view>
            <text class="shortcut-title">{{ isDriver ? '司机服务' : '成为司机' }}</text>
          </button>
          <button class="shortcut recharge-entry" @click="showScreen('recharge')">
            <view class="shortcut-icon" aria-hidden="true"><image src="/static/booking-icons/credit.png" mode="aspectFit" /></view>
            <text class="shortcut-title">充值中心</text>
          </button>
          <button class="shortcut guide-entry" @click="openGuide">
            <view class="shortcut-icon" aria-hidden="true"><image src="/static/booking-icons/guide.png" mode="aspectFit" /></view>
            <text class="shortcut-title">用户指南</text>
          </button>
        </view>

        <text class="group-title" role="heading" aria-level="2">账号与安全</text>
        <view class="settings-group shortcut-grid">
          <button class="shortcut edit-profile" @click="editProfile">
            <view class="shortcut-icon" aria-hidden="true"><image src="/static/floating-tabs/profile-active.png" mode="aspectFit" /></view>
            <text class="shortcut-title">个人资料</text>
            <text class="shortcut-detail">头像、昵称与联系方式</text>
          </button>
          <button class="shortcut bind-email" @click="editEmail">
            <view class="shortcut-icon" aria-hidden="true"><image src="/static/booking-icons/mail.png" mode="aspectFit" /></view>
            <text class="shortcut-title">绑定邮箱</text>
            <text class="shortcut-detail">更换登录邮箱</text>
          </button>
        </view>

        <text class="group-title" role="heading" aria-level="2">精选活动</text>
        <scroll-view class="profile-campaign-scroll" scroll-x :show-scrollbar="false">
          <view class="profile-campaign-list">
            <button v-for="item in profileCampaigns" :key="item.id" class="profile-campaign" :aria-label="item.title" @click="openCampaign(item)"><image :src="item.image" mode="aspectFill" :alt="item.title" lazy-load /></button>
          </view>
        </scroll-view>
        <text class="profile-campaign-note">活动图片为演示，具体服务以详情页为准</text>

        <text v-if="error" class="form-error" role="alert">{{ error }}</text>
        <button class="sign-out" @click="logout"><text>退出登录</text></button>
      </template>

      <view v-else-if="screen === 'support'" class="settings-group">
        <view v-for="(item, index) in helpQuestions" :key="item.title" class="help-row">
          <button class="setting-row help-question" :aria-expanded="openedHelp === index" @click="openedHelp = openedHelp === index ? -1 : index">
            <text class="setting-name">{{ item.title }}</text>
            <text class="help-toggle">{{ openedHelp === index ? '−' : '+' }}</text>
          </button>
          <text v-if="openedHelp === index" class="panel-copy help-answer">{{ item.detail }}</text>
        </view>
      </view>

      <view v-else-if="screen === 'recharge'" class="form-card">
        <text class="setting-name">余额由平台发放</text>
        <text class="panel-copy">需要补充余额时，请联系项目管理员。收到发放后，可在「余额与流水」查看记录。</text>
        <button class="profile-primary" @click="openWallet">查看余额与流水</button>
      </view>

      <view v-else-if="screen === 'edit'" class="form-card">
        <text class="field-label">头像样式</text>
        <view class="avatars">
          <button v-for="avatar in avatars" :key="avatar.id" class="avatar-choice"
            :class="{ 'avatar-chosen': draft.avatar === avatar.id }" :aria-label="avatar.label"
            :aria-pressed="draft.avatar === avatar.id" @click="draft.avatar = avatar.id">
            <view class="avatar" :class="'avatar-' + avatar.id">{{ draftInitial }}</view>
          </button>
        </view>
        <text class="field-label spaced">昵称</text>
        <input :value="draft.displayName" @input="draft.displayName = $event.detail.value" class="profile-input nickname-input" aria-label="昵称" maxlength="20" placeholder="填写昵称" />
        <text class="field-label spaced">联系方式</text>
        <input :value="draft.contact" @input="draft.contact = $event.detail.value" class="profile-input contact-input" aria-label="联系方式" maxlength="30" placeholder="选填" />
        <text v-if="error" class="form-error" role="alert">{{ error }}</text>
        <button class="profile-primary save-profile" @click="saveProfile">保存资料</button>
      </view>

      <view v-else class="form-card">
        <text class="field-label">当前邮箱</text>
        <text class="current-email">{{ profile.email }}</text>
        <text class="field-label spaced">新邮箱</text>
        <input v-model="emailDraft" class="profile-input new-email-input" aria-label="新邮箱" maxlength="254" inputmode="email" placeholder="name@example.com" />
        <text class="field-label spaced">验证码</text>
        <view class="code-row">
          <input v-model="code" class="profile-input bind-code-input" aria-label="验证码" maxlength="6" type="text" inputmode="numeric" placeholder="6 位数字" @confirm="saveEmail" />
          <button class="send-bind-code" :disabled="resend > 0" @click="sendCode">{{ resend ? resend + ' 秒后重发' : '获取验证码' }}</button>
        </view>
        <view v-if="codeVisible" class="demo-code" role="status"><text>演示验证码</text><text class="demo-digits">{{ activeChallenge.code }}</text></view>
        <text v-if="error" class="form-error" role="alert">{{ error }}</text>
        <button class="profile-primary save-email" @click="saveEmail">确认换绑</button>
      </view>
    </view>
    <RideTabBar v-if="screen === 'main'" active="profile" />
  </view>
</template>

<style scoped>
.profile-page { min-height: calc(100vh - var(--window-bottom, 0px)); min-height: calc(100dvh - var(--window-bottom, 0px)); background: var(--ride-background); color: var(--ride-ink); font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif; }
.profile-page view, .profile-page button, .profile-page input { box-sizing: border-box; }
.profile-page button { margin: 0; font-family: inherit; line-height: 1.35; }
.profile-page button::after { border: 0; }
.profile-page button:focus-visible { outline: 2px solid var(--ride-primary); outline-offset: 2px; }
.profile-top { padding-top: var(--status-bar-height, 0px); border-bottom: 1px solid var(--ride-line); background: var(--ride-surface); }
.top-inner { display: flex; align-items: center; gap: 8px; max-width: 540px; min-height: 58px; margin: auto; padding: 0 16px; }
.back-button { display: grid; width: 37px; min-height: 40px; place-items: center; background: transparent; }
.back-arrow { width: 8px; height: 8px; border: solid currentColor; border-width: 0 0 2px 2px; transform: rotate(45deg); }
.page-title { font-size: 20px; font-weight: 750; letter-spacing: -.02em; }
.profile-content { max-width: 540px; padding: 19px 16px 34px; margin: 0 auto; }
.profile-campaign-scroll { width: 100%; white-space: nowrap; }
.profile-campaign-list { display: flex; gap: 12px; width: max-content; padding: 2px 1px 8px; }
.profile-page .profile-campaign { display: block; width: 236px; height: 236px; flex: 0 0 236px; padding: 0; overflow: hidden; border: 1px solid var(--ride-line); border-radius: 16px; background: var(--ride-surface); box-shadow: 0 5px 14px #24447b10; }
.profile-campaign image { display: block; width: 100%; height: 100%; }
.profile-campaign-note { display: block; margin: 3px 3px 0; color: var(--ride-muted); font-size: 11px; }
.account-card { display: flex; align-items: center; gap: 12px; min-height: 105px; padding: 16px; border: 1px solid var(--ride-line); border-radius: 16px; background: var(--ride-surface); }
.avatar { display: grid; flex: 0 0 auto; width: 52px; height: 52px; place-items: center; border-radius: 15px; font-size: 22px; font-weight: 740; }
.avatar-blue { color: var(--ride-on-primary); background: var(--ride-primary); }
.avatar-navy { color: var(--ride-on-primary); background: var(--ride-ink); }
.avatar-ice { color: var(--ride-primary-strong); background: #dbe4ff; }
.avatar-gray { color: var(--ride-ink); background: #dbe2f0; }
.account-information, .setting-copy { display: flex; min-width: 0; flex: 1; flex-direction: column; gap: 5px; }
.account-name, .account-email, .setting-detail { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.account-name { font-size: 20px; font-weight: 750; }
.account-email, .setting-detail { color: var(--ride-muted); font-size: 13px; }
.group-title { display: block; margin: 24px 0 8px 4px; color: var(--ride-muted); font-size: 13px; font-weight: 650; }
.settings-group, .form-card { border: 1px solid var(--ride-line); border-radius: 13px; background: var(--ride-surface); }
.setting-row { display: flex; align-items: center; gap: 10px; min-height: 67px; padding: 11px 14px; }
.setting-name { color: var(--ride-ink); font-size: 15px; font-weight: 670; }
.account-role { flex: 0 0 auto; padding: 4px 9px; border-radius: 6px; background: var(--ride-soft); color: var(--ride-primary-strong); font-size: 12px; font-weight: 650; }
.shortcut-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
.profile-page .shortcut { display: flex; flex-direction: column; align-items: flex-start; gap: 5px; min-width: 0; min-height: 105px; padding: 13px 14px; border-radius: 12px; background: transparent; color: var(--ride-ink); text-align: left; }
.profile-page .shortcut + .shortcut { border-left: 1px solid var(--ride-line); border-radius: 0 12px 12px 0; }
.profile-page .shortcut:active { background: var(--ride-soft); }
.shortcut-icon { display: grid; place-items: center; width: 36px; height: 36px; margin-bottom: 3px; border-radius: 11px; background: var(--ride-soft); }
.shortcut-icon image { width: 26px; height: 26px; }
.shortcut-title { font-size: 14px; font-weight: 710; line-height: 1.25; }
.shortcut-detail { color: var(--ride-muted); font-size: 11px; line-height: 1.4; }
.shortcuts-four { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.shortcuts-three { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.profile-page .shortcuts-four .shortcut, .profile-page .shortcuts-three .shortcut { min-height: 77px; align-items: center; justify-content: center; padding: 9px 3px; text-align: center; }
.profile-page .shortcuts-four .shortcut-title, .profile-page .shortcuts-three .shortcut-icon image { width: 26px; height: 26px; }
.shortcut-title { font-size: 13px; white-space: nowrap; }
.profile-page .shortcut { min-height: 89px; }
.profile-page .wallet-entry, .profile-page .help-question { width: 100%; text-align: left; background: transparent; }
.wallet-entry .shortcut-icon { margin: 0; }
.wallet-price { color: var(--ride-primary-strong); flex: 0 0 auto; font-weight: 730; font-size: 18px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.panel-copy { display: block; margin-top: 8px; color: var(--ride-muted); font-size: 13px; line-height: 1.6; }
.help-row + .help-row { border-top: 1px solid var(--ride-line); }
.profile-page .help-question { min-height: 54px; justify-content: space-between; }
.help-toggle { color: var(--ride-primary-strong); font-size: 19px; }
.help-answer { margin: 0; padding: 0 14px 13px; }
.profile-page .sign-out { display: flex; align-items: center; justify-content: center; width: 100%; min-height: 45px; margin-top: 24px; border: 1px solid var(--ride-line); border-radius: 10px; background: var(--ride-surface); color: var(--ride-muted); font-size: 14px; }
.form-card { padding: 17px 15px; }
.field-label { display: block; margin-bottom: 7px; font-size: 14px; font-weight: 680; }
.spaced { margin-top: 19px; }
.avatars { display: flex; flex-wrap: wrap; gap: 9px; }
.profile-page .avatar-choice { padding: 3px; border: 1px solid transparent; border-radius: 14px; background: transparent; }
.avatar-choice .avatar { width: 39px; height: 39px; border-radius: 10px; font-size: 17px; }
.profile-page .avatar-chosen { border-color: var(--ride-primary); }
.profile-input { width: 100%; height: 46px; min-height: 46px; padding: 0 11px; border: 1px solid #b9c6e1; border-radius: 9px; background: var(--ride-surface); color: var(--ride-ink); font-size: 15px; }
.profile-input:focus-within { border-color: var(--ride-primary); outline: 1px solid var(--ride-primary); }
.form-error { display: block; margin: 9px 2px 0; color: #9c2938; font-size: 13px; line-height: 1.55; }
.profile-page .profile-primary { width: 100%; min-height: 46px; margin-top: 20px; padding: 7px 13px; border-radius: 9px; background: var(--ride-primary); color: var(--ride-on-primary); font-size: 15px; font-weight: 700; }
.current-email { color: var(--ride-muted); overflow-wrap: anywhere; font-size: 14px; }
.code-row { display: flex; gap: 8px; }
.bind-code-input { min-width: 0; flex: 1; }
.profile-page .send-bind-code { flex: 0 0 auto; min-width: 104px; padding: 6px 8px; border: 1px solid var(--ride-line); border-radius: 9px; color: var(--ride-primary-strong); background: var(--ride-soft); font-size: 13px; white-space: nowrap; }
.profile-page .send-bind-code[disabled] { color: var(--ride-muted); background: var(--ride-background); }
.demo-code { display: flex; justify-content: space-between; gap: 8px; margin-top: 10px; padding: 8px 10px; border-radius: 8px; background: var(--ride-soft); color: var(--ride-primary-strong); font-size: 13px; }
.demo-digits { font-weight: 750; letter-spacing: .1em; }
@media (min-width: 700px) {
  .profile-content { padding-top: 25px; }
  .account-card, .form-card { padding: 20px; }
}
</style>
