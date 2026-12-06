<script setup>
import { computed, ref, watch } from 'vue'
import { onShow, onUnload } from '@dcloudio/uni-app'
import {
  createDemoChallenge,
  demoEmail,
  getDemoSession,
  isValidEmail,
  normalizeEmail,
  saveDemoSession,
} from '../../services/demo-auth.js'

const email = ref('')
const code = ref('')
const challenge = ref(null)
const now = ref(Date.now())
const emailError = ref('')
const codeError = ref('')
const submitError = ref('')
const submitting = ref(false)
let clockTimer

const address = computed(() => normalizeEmail(email.value))
const currentChallenge = computed(() => challenge.value?.email === address.value ? challenge.value : null)
const resendSeconds = computed(() => Math.max(0, Math.ceil(((currentChallenge.value?.retryAt ?? 0) - now.value) / 1000)))
const codeAvailable = computed(() => currentChallenge.value && currentChallenge.value.expiresAt > now.value)

watch(address, () => {
  emailError.value = ''
  codeError.value = ''
  submitError.value = ''
  code.value = ''
})

watch(code, () => {
  codeError.value = ''
  submitError.value = ''
})

function updateClock() {
  now.value = Date.now()
  if (challenge.value && now.value >= challenge.value.expiresAt) {
    clearInterval(clockTimer)
    clockTimer = undefined
  }
}

function validateEmail() {
  if (isValidEmail(address.value)) return true
  emailError.value = address.value ? '请输入有效的邮箱地址' : '请填写邮箱地址'
  return false
}

function sendCode() {
  if (submitting.value || !validateEmail()) return
  if (currentChallenge.value && currentChallenge.value.retryAt > Date.now()) return
  challenge.value = createDemoChallenge(address.value)
  code.value = ''
  codeError.value = ''
  submitError.value = ''
  updateClock()
  clearInterval(clockTimer)
  clockTimer = setInterval(updateClock, 1000)
}

function goHome() {
  if (submitting.value) return
  submitting.value = true
  uni.reLaunch({
    url: '/pages/index/index',
    fail: () => {
      submitting.value = false
      submitError.value = '暂时无法打开首页，请重试'
    },
  })
}

function login() {
  if (submitting.value || !validateEmail()) return
  const active = currentChallenge.value
  if (!active) {
    codeError.value = '请先获取验证码'
    return
  }
  if (active.expiresAt <= Date.now()) {
    codeError.value = '验证码已过期，请重新获取'
    return
  }
  if (!/^\d{6}$/.test(code.value.trim())) {
    codeError.value = '请输入 6 位数字验证码'
    return
  }
  if (code.value.trim() !== active.code) {
    codeError.value = '验证码不正确，请检查后重试'
    return
  }
  try {
    saveDemoSession(address.value)
  } catch {
    submitError.value = '暂时无法保存登录状态，请重试'
    return
  }
  goHome()
}

onShow(() => {
  updateClock()
  if (getDemoSession()) goHome()
})
onUnload(() => clearInterval(clockTimer))
</script>

<template>
  <view class="login-screen">
    <view class="login-panel">
      <view class="login-brand">
        <view class="login-logo" aria-hidden="true"><view class="login-mark" /></view>
        <text>长安出行</text>
      </view>

      <view class="login-intro">
        <text class="login-title" role="heading" aria-level="1">邮箱登录</text>
        <text class="login-subtitle">乘客和司机共用一个账号。</text>
      </view>

      <view class="login-form">
        <view class="field-label-row">
          <text class="field-label">邮箱地址</text>
          <button class="demo-fill" :disabled="submitting" @click="email = demoEmail">使用示例邮箱</button>
        </view>
        <input v-model="email" class="login-input email-input" :class="{ 'input-error': emailError }"
          aria-label="邮箱地址" :aria-invalid="!!emailError" placeholder="name@example.com"
          placeholder-class="login-placeholder" type="text" inputmode="email" maxlength="254"
          :disabled="submitting" />
        <text v-if="emailError" class="field-error" role="alert">{{ emailError }}</text>

        <text class="field-label code-label">验证码</text>
        <view class="code-row">
          <input v-model="code" class="login-input code-input" :class="{ 'input-error': codeError }"
            aria-label="验证码" :aria-invalid="!!codeError" placeholder="6 位数字"
            placeholder-class="login-placeholder" type="number" maxlength="6" confirm-type="go"
            :disabled="submitting" @confirm="login" />
          <button class="send-code" :disabled="resendSeconds > 0 || submitting" @click="sendCode">
            {{ resendSeconds ? resendSeconds + ' 秒后重发' : '获取验证码' }}
          </button>
        </view>
        <text v-if="codeError" class="field-error" role="alert">{{ codeError }}</text>

        <view v-if="codeAvailable" class="demo-code" role="status">
          <text>本次演示验证码</text>
          <text class="demo-digits" selectable>{{ currentChallenge.code }}</text>
        </view>

        <button class="login-submit" :loading="submitting" :disabled="submitting" @click="login">
          {{ submitting ? '正在进入' : '验证并登录' }}
        </button>
        <text v-if="submitError" class="field-error" role="alert">{{ submitError }}</text>
        <text class="login-note">演示模式，验证码显示在页面上，无需查收邮件。</text>
      </view>
    </view>
  </view>
</template>

<style scoped>
.login-screen {
  box-sizing: border-box;
  min-height: 100vh;
  min-height: 100dvh;
  padding: max(42px, calc(var(--status-bar-height, 0px) + 30px)) 24px 36px;
  background: var(--ride-surface);
  color: var(--ride-ink);
  font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
}
.login-panel { box-sizing: border-box; width: 100%; max-width: 420px; margin: 0 auto; }
.login-brand { display: flex; align-items: center; gap: 10px; font-size: 16px; font-weight: 740; }
.login-logo { display: grid; place-items: center; width: 34px; height: 34px; border-radius: 10px; background: var(--ride-primary); }
.login-mark { width: 15px; height: 15px; border: solid var(--ride-on-primary); border-width: 0 0 2px 2px; border-radius: 3px; transform: translateY(-3px) rotate(-45deg); }
.login-intro { margin-top: 38px; }
.login-title { display: block; font-size: 34px; line-height: 1.18; font-weight: 750; letter-spacing: -.035em; }
.login-subtitle { display: block; margin-top: 10px; color: var(--ride-muted); font-size: 14px; line-height: 1.6; }
.login-form { margin-top: 32px; }
.field-label-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 7px; }
.field-label { display: block; font-size: 14px; font-weight: 675; }
.login-screen button { box-sizing: border-box; margin: 0; line-height: 1.35; font-family: inherit; }
.login-screen button::after { border: 0; }
.login-screen button:focus-visible { outline: 2px solid var(--ride-primary); outline-offset: 2px; }
.login-screen button:not([disabled]):active { transform: translateY(1px); }
.demo-fill { min-height: 40px; padding: 5px 0 5px 8px; background: transparent; color: var(--ride-primary-strong); font-size: 13px; }
.login-input {
  box-sizing: border-box;
  width: 100%;
  height: 52px;
  min-height: 52px;
  padding: 0 13px;
  border: 1px solid #b9c6e1;
  border-radius: 10px;
  background: var(--ride-surface);
  color: var(--ride-ink);
  font-size: 16px;
}
.login-input:focus-within { border-color: var(--ride-primary); outline: 1px solid var(--ride-primary); }
.login-placeholder { color: var(--ride-muted); font-size: 14px; }
.login-input.input-error { border-color: #b33d45; }
.code-label { margin: 21px 0 8px; }
.code-row { display: flex; gap: 9px; align-items: stretch; }
.code-input { min-width: 0; flex: 1; }
.send-code {
  flex: 0 0 auto;
  min-width: 110px;
  padding: 6px 10px;
  border: 1px solid var(--ride-line);
  border-radius: 10px;
  background: var(--ride-soft);
  color: var(--ride-primary-strong);
  font-size: 13px;
  font-weight: 650;
  white-space: nowrap;
}
.send-code[disabled] { background: var(--ride-background); color: var(--ride-muted); }
.field-error { display: block; margin-top: 7px; color: #9c2938; font-size: 13px; line-height: 1.5; }
.demo-code {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 13px;
  padding: 9px 12px;
  background: var(--ride-soft);
  color: var(--ride-primary-strong);
  border-radius: 8px;
  font-size: 13px;
}
.demo-digits { font-size: 16px; font-weight: 750; letter-spacing: .12em; font-variant-numeric: tabular-nums; }
.login-screen .login-submit {
  width: 100%;
  min-height: 52px;
  margin-top: 25px;
  padding: 10px 16px;
  border-radius: 10px;
  background: var(--ride-primary);
  color: var(--ride-on-primary);
  font-size: 15px;
  font-weight: 730;
}
.login-submit[disabled] { opacity: .72; }
.login-note { display: block; margin-top: 14px; text-align: center; color: var(--ride-muted); font-size: 12px; line-height: 1.55; }
@media (min-width: 700px) {
  .login-screen { display: flex; align-items: flex-start; justify-content: center; padding-top: 70px; background: var(--ride-background); }
  .login-panel { max-width: 454px; padding: 35px 39px; border: 1px solid var(--ride-line); border-radius: 18px; background: var(--ride-surface); }
}
</style>
