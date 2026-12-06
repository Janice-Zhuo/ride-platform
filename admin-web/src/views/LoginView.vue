<script setup>
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue'
import { isDemo } from '../api/http.js'
import { registerAdmin, sendCode, signIn } from '../auth/session.js'

defineProps({ notice: { type: String, default: '' } })
const emit = defineEmits(['signed-in'])
const mode = ref('password')
const emailInput = ref(null)
const email = ref('')
const code = ref('')
const password = ref('')
const confirmation = ref('')
const challenges = reactive(new Map())
const now = ref(Date.now())
const status = ref('')
const errorMessage = ref('')
const sending = ref(false)
const submitting = ref(false)
let timer

const inputEmail = computed(() => email.value.trim().toLowerCase())
const registering = computed(() => mode.value === 'register')
const usesCode = computed(() => mode.value !== 'password')
const purpose = computed(() => registering.value ? 'REGISTER' : 'LOGIN')
const challengeKey = computed(() => purpose.value + ':' + inputEmail.value)
const challenge = computed(() => challenges.get(challengeKey.value))
const cooldown = computed(() => Math.max(0, Math.ceil(((challenge.value?.resendAt ?? 0) - now.value) / 1000)))
const busy = computed(() => sending.value || submitting.value)

function changeMode(next) {
  if (mode.value === next) return
  mode.value = next
  code.value = ''
  password.value = ''
  confirmation.value = ''
  errorMessage.value = ''
  status.value = ''
}

async function requestCode() {
  if (busy.value || cooldown.value || !emailInput.value?.reportValidity()) return
  sending.value = true
  errorMessage.value = ''
  status.value = ''
  const key = challengeKey.value
  try {
    const response = await sendCode(inputEmail.value, purpose.value)
    now.value = Date.now()
    challenges.set(key, { ...response, resendAt: now.value + (response.retryAfterSeconds ?? 0) * 1000 })
    status.value = isDemo ? '演示验证码已生成。' : '验证码已发送，请查收邮箱。'
  } catch (error) {
    errorMessage.value = error.message
  } finally {
    sending.value = false
  }
}

async function submit() {
  if (busy.value) return
  errorMessage.value = ''
  status.value = ''
  if (usesCode.value && (!challenge.value || Date.parse(challenge.value.expiresAt) <= Date.now())) {
    errorMessage.value = '请先获取有效的邮箱验证码。'
    return
  }
  if (registering.value && password.value !== confirmation.value) {
    errorMessage.value = '两次输入的密码不一致。'
    return
  }
  submitting.value = true
  try {
    if (registering.value) {
      await registerAdmin(inputEmail.value, challenge.value.challengeId, code.value.trim(), password.value)
      challenges.delete(challengeKey.value)
      changeMode('password')
      status.value = '注册成功，请用邮箱账号和密码登录。'
      return
    }
    const credentials = usesCode.value
      ? { email: inputEmail.value, challengeId: challenge.value.challengeId, code: code.value.trim() }
      : { email: inputEmail.value, password: password.value }
    await signIn(credentials)
    emit('signed-in')
  } catch (error) {
    errorMessage.value = error.message
  } finally {
    submitting.value = false
  }
}

function fillDemo(address) {
  email.value = address
  if (usesCode.value) code.value = '246810'
  else password.value = 'RideDemo123!'
  errorMessage.value = ''
  status.value = ''
}

onMounted(() => { timer = setInterval(() => { now.value = Date.now() }, 1000) })
onUnmounted(() => clearInterval(timer))
</script>

<template>
  <div class="login-screen">
    <header class="topbar">
      <div class="site-brand"><span class="brand-mark" aria-hidden="true"></span>网约车运营后台</div>
    </header>
    <main class="login-box">
      <section>
        <h1>{{ registering ? '管理员注册' : '管理员登录' }}</h1>
        <p v-if="registering" class="muted">验证邮箱并设置登录密码。</p>
        <div v-if="!registering" class="login-methods" role="group" aria-label="登录方式">
          <button type="button" class="btn" :aria-pressed="mode === 'password'" :disabled="busy"
            @click="changeMode('password')">账号密码</button>
          <button type="button" class="btn" :aria-pressed="mode === 'code'" :disabled="busy"
            @click="changeMode('code')">邮箱验证码</button>
        </div>
        <p v-if="notice" class="notice error" role="alert">{{ notice }}</p>
        <form class="login-form" @submit.prevent="submit">
          <label class="field">
            {{ mode === 'password' ? '邮箱账号' : '邮箱' }}
            <input ref="emailInput" v-model="email" type="email" :autocomplete="registering ? 'email' : 'username'"
              placeholder="admin@example.com" :readonly="busy" required>
          </label>
          <div v-if="usesCode" class="code-row">
            <label class="field">
              验证码
              <input v-model="code" type="text" inputmode="numeric" autocomplete="one-time-code"
                maxlength="12" placeholder="输入邮箱验证码" :readonly="submitting" required>
            </label>
            <button
              class="btn secondary"
              type="button"
              :disabled="busy || cooldown > 0"
              @click="requestCode"
            >{{ sending ? '发送中…' : cooldown > 0 ? cooldown + ' 秒后重发' : '获取验证码' }}</button>
          </div>
          <label v-if="mode !== 'code'" class="field">
            {{ registering ? '设置密码' : '密码' }}
            <input v-model="password" type="password" :autocomplete="registering ? 'new-password' : 'current-password'"
              :minlength="registering ? 8 : undefined" maxlength="128" placeholder="输入密码" :readonly="submitting" required>
            <span v-if="registering" class="muted password-hint">至少 8 个字符</span>
          </label>
          <label v-if="registering" class="field">
            确认密码
            <input v-model="confirmation" type="password" autocomplete="new-password"
              maxlength="128" placeholder="再次输入密码" :readonly="submitting" required>
          </label>
          <p v-if="errorMessage" class="notice error" role="alert">{{ errorMessage }}</p>
          <p v-else-if="status" class="notice success" role="status">{{ status }}</p>
          <button type="submit" class="btn primary login-submit" :disabled="busy">
            {{ submitting ? '提交中…' : registering ? '注册' : '登录' }}
          </button>
        </form>
        <p class="login-switch">
          {{ registering ? '已有账号？' : '首次使用？' }}
          <button type="button" class="login-link" :disabled="busy" @click="changeMode(registering ? 'password' : 'register')">
            {{ registering ? '返回登录' : '注册管理员' }}
          </button>
        </p>
        <div v-if="isDemo" class="login-demo">
          <p><strong>本地演示</strong> · {{ usesCode ? '验证码' : '密码' }} <code>{{ usesCode ? '246810' : 'RideDemo123!' }}</code></p>
          <div class="actions">
            <button v-if="registering" type="button" class="btn secondary" :disabled="busy"
              @click="fillDemo('register@demo.test')">填入演示注册邮箱</button>
            <template v-else>
              <button type="button" class="btn secondary" :disabled="busy" @click="fillDemo('admin@demo.test')">运营管理员</button>
              <button type="button" class="btn secondary" :disabled="busy" @click="fillDemo('fleet@demo.test')">车队管理员</button>
            </template>
          </div>
        </div>
      </section>
    </main>
  </div>
</template>
