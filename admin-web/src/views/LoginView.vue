<script setup>
import { computed, onUnmounted, ref } from 'vue'
import { isDemo } from '../api/http.js'
import { sendCode, signIn } from '../auth/session.js'

defineProps({ notice: { type: String, default: '' } })
const emit = defineEmits(['signed-in'])
const email = ref('')
const code = ref('')
const challenge = ref(null)
const status = ref('')
const errorMessage = ref('')
const sending = ref(false)
const signingIn = ref(false)
const cooldown = ref(0)
let timer

const inputEmail = computed(() => email.value.trim())
const challengeMatches = computed(() => challenge.value?.email === inputEmail.value)

async function requestCode() {
  sending.value = true
  errorMessage.value = ''
  status.value = ''
  const recipient = inputEmail.value
  try {
    const response = await sendCode(recipient)
    challenge.value = { ...response, email: recipient }
    cooldown.value = response.retryAfterSeconds || 0
    clearInterval(timer)
    if (cooldown.value > 0) {
      timer = setInterval(() => {
        cooldown.value -= 1
        if (cooldown.value <= 0) clearInterval(timer)
      }, 1000)
    }
    status.value = isDemo ? '演示验证码已生成。' : '验证码已发送，请查收邮箱。'
  } catch (error) {
    errorMessage.value = error.message
  } finally {
    sending.value = false
  }
}

async function submit(event) {
  if (event.submitter?.name === 'send-code' || !challengeMatches.value) {
    await requestCode()
    return
  }
  if (!code.value.trim()) {
    errorMessage.value = '请输入验证码。'
    return
  }
  signingIn.value = true
  errorMessage.value = ''
  try {
    await signIn(inputEmail.value, challenge.value.challengeId, code.value.trim())
    emit('signed-in')
  } catch (error) {
    errorMessage.value = error.message
  } finally {
    signingIn.value = false
  }
}

function fillDemo(address) {
  email.value = address
  code.value = '246810'
  errorMessage.value = ''
  status.value = ''
}

onUnmounted(() => clearInterval(timer))
</script>

<template>
  <main class="login-screen">
    <div class="login-intro">
      <div class="site-brand"><span class="brand-mark" aria-hidden="true"></span>网约车运营后台</div>
      <div class="login-intro-content">
        <p class="login-display">城市、车队<br>与出行服务</p>
        <p>管理司机资质、车辆、订单与城市运营配置。</p>
      </div>
      <div class="login-route-decoration" aria-hidden="true"></div>
    </div>
    <div class="login-box">
      <section>
        <h1>管理员登录</h1>
        <p class="muted">使用管理员邮箱获取验证码。</p>
        <p v-if="notice" class="notice error" role="alert">{{ notice }}</p>
        <form class="login-form" @submit.prevent="submit">
          <label class="field">
            邮箱
            <input v-model="email" type="email" autocomplete="email" placeholder="admin@example.com" required>
          </label>
          <div class="code-row">
            <label class="field">
              验证码
              <input v-model="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="12" placeholder="输入邮箱验证码">
            </label>
            <button
              class="btn secondary"
              type="submit"
              name="send-code"
              :disabled="sending || signingIn || (challengeMatches && cooldown > 0)"
            >{{ sending ? '发送中…' : challengeMatches && cooldown > 0 ? cooldown + ' 秒后重发' : '获取验证码' }}</button>
          </div>
          <p v-if="errorMessage" class="notice error" role="alert">{{ errorMessage }}</p>
          <p v-else-if="status" class="notice success" role="status">{{ status }}</p>
          <button type="submit" class="btn primary login-submit" :disabled="!challengeMatches || sending || signingIn">
            {{ signingIn ? '登录中…' : '登录' }}
          </button>
        </form>
        <div v-if="isDemo" class="login-demo">
          <p><strong>本地演示</strong> · 验证码 <code>246810</code></p>
          <div class="actions">
            <button type="button" class="btn secondary" @click="fillDemo('admin@demo.test')">运营管理员</button>
            <button type="button" class="btn secondary" @click="fillDemo('fleet@demo.test')">车队管理员</button>
          </div>
        </div>
      </section>
    </div>
  </main>
</template>
