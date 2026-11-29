<script setup>
import { computed, defineAsyncComponent, onMounted, onUnmounted, ref, watch } from 'vue'
import { isDemo } from './api/http.js'
import { canAccess, restoreSession, session, signOut } from './auth/session.js'
import LoginView from './views/LoginView.vue'
import DiagnosticsView from './views/DiagnosticsView.vue'

const pages = import.meta.glob(['./views/FleetView.vue', './views/OrdersView.vue', './views/OperationsView.vue'])
const routes = [
  { path: '/', name: '服务诊断', component: DiagnosticsView },
  ...[
    ['/fleet', '司机与车辆', 'admin:fleet', 'FleetView'],
    ['/orders', '订单与账务', 'admin:orders', 'OrdersView'],
    ['/operations', '运营配置与审计', 'admin:operations', 'OperationsView'],
  ].flatMap(([path, name, permission, view]) => {
    const load = pages['./views/' + view + '.vue']
    return load ? [{ path, name, permission, component: defineAsyncComponent(load) }] : []
  }),
]

const locationHash = ref('/')
const initializing = ref(true)
const logoutMessage = ref('')
const currentPath = computed(() => locationHash.value.split('?')[0])
const currentRoute = computed(() => routes.find((route) => route.path === currentPath.value))
const menu = computed(() => routes.filter((route) => canAccess(session.value, route.permission)))
const allowed = computed(() => currentRoute.value && canAccess(session.value, currentRoute.value.permission))

function readHash() {
  locationHash.value = window.location.hash.slice(1) || '/'
}

function navigate(path) {
  window.location.hash = path
  readHash()
}

watch([initializing, session, currentPath], () => {
  if (initializing.value) return
  if (!session.value && currentPath.value !== '/login') {
    const query = new URLSearchParams({ next: currentPath.value })
    navigate('/login?' + query)
  }
  if (session.value && currentPath.value === '/login') {
    const requested = new URLSearchParams(locationHash.value.split('?')[1]).get('next')
    navigate(menu.value.find((route) => route.path === requested)?.path || '/')
  }
})

async function logout() {
  logoutMessage.value = ''
  try {
    await signOut()
  } catch {
    logoutMessage.value = '已清除本地会话。服务端退出请求未成功，请检查连接。'
  }
}

onMounted(async () => {
  readHash()
  window.addEventListener('hashchange', readHash)
  await restoreSession()
  initializing.value = false
})

onUnmounted(() => window.removeEventListener('hashchange', readHash))
</script>

<template>
  <main v-if="initializing" class="center-screen" aria-live="polite">正在检查会话…</main>
  <LoginView v-else-if="!session" :notice="logoutMessage" @signed-in="logoutMessage = ''" />
  <div v-else class="admin-layout">
    <aside class="sidebar">
      <a href="#/" class="site-brand">
        <span class="brand-mark" aria-hidden="true"></span>
        <span>网约车运营后台</span>
      </a>
      <nav class="primary-nav" aria-label="后台导航">
        <a
          v-for="route in menu"
          :key="route.path"
          :href="'#' + route.path"
          :aria-current="route.path === currentPath ? 'page' : undefined"
        >{{ route.name }}</a>
      </nav>
      <div v-if="isDemo" class="demo-mode">本地演示模式</div>
    </aside>
    <div class="admin-main">
      <header class="topbar">
        <div class="topbar-title">{{ currentRoute?.name || '运营后台' }}</div>
        <div class="topbar-account">
          <span class="account-avatar" aria-hidden="true">{{ session.profile.displayName?.slice(0, 1) || '管' }}</span>
          <span>{{ session.profile.displayName || session.profile.email }}</span>
          <button class="btn secondary" type="button" @click="logout">退出登录</button>
        </div>
      </header>
      <main class="workspace">
        <Suspense v-if="allowed">
          <component :is="currentRoute.component" :key="currentRoute.path" />
          <template #fallback><p class="notice" role="status">正在加载页面…</p></template>
        </Suspense>
        <section v-else class="panel">
          <h1>{{ currentRoute ? '无权访问此页面' : '页面不存在' }}</h1>
          <a class="btn secondary" href="#/">返回服务诊断</a>
        </section>
      </main>
    </div>
  </div>
</template>
