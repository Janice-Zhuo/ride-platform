<script setup>
import { ref } from 'vue'
import { onReady, onUnload } from '@dcloudio/uni-app'
import { getDemoSession } from '../../services/demo-auth.js'

const splashDurationMs = 1000

const failed = ref(false)
let launchTimer

function openNextPage() {
  failed.value = false
  const fail = () => { failed.value = true }
  if (getDemoSession()) uni.switchTab({ url: '/pages/index/index', fail })
  else uni.redirectTo({ url: '/pages/login/index', fail })
}

onReady(() => { launchTimer = setTimeout(openNextPage, splashDurationMs) })
onUnload(() => clearTimeout(launchTimer))
</script>

<template>
  <view class="launch">
    <view class="launch-brand">
      <view class="launch-symbol" aria-hidden="true">
        <view class="launch-mark" />
      </view>
      <text class="launch-name" role="heading" aria-level="1">长安出行</text>
    </view>

    <view class="launch-status" role="status" aria-live="polite">
      <template v-if="failed">
        <text>暂时无法打开页面</text>
        <button class="launch-retry" @click="openNextPage">重试</button>
      </template>
      <template v-else>
        <view class="launch-track" aria-hidden="true"><view class="launch-indicator" /></view>
        <text>正在启动</text>
      </template>
    </view>
  </view>
</template>

<style scoped>
.launch {
  min-height: 100vh;
  min-height: 100dvh;
  overflow: hidden;
  position: relative;
  display: flex;
  justify-content: center;
  align-items: center;
  background: var(--ride-launch-background);
  color: var(--ride-ink);
  font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
}
.launch-brand {
  transform: translateY(-30px);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 19px;
}
.launch-symbol {
  display: grid;
  place-items: center;
  width: 84px;
  height: 84px;
  border-radius: 28px;
  background: var(--ride-primary);
}
.launch-mark {
  width: 37px;
  height: 37px;
  border: solid var(--ride-on-primary);
  border-width: 0 0 5px 5px;
  border-radius: 8px;
  transform: translateY(-7px) rotate(-45deg);
}
.launch-name { font-size: 31px; font-weight: 750; letter-spacing: .12em; line-height: 1.2; text-indent: .12em; }
.launch-status {
  position: absolute;
  right: 16px;
  left: 16px;
  bottom: max(48px, calc(env(safe-area-inset-bottom) + 30px));
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  color: var(--ride-muted);
  font-size: 13px;
  letter-spacing: .08em;
}
.launch-track { width: 76px; height: 3px; border-radius: 3px; overflow: hidden; background: var(--ride-line); }
.launch-indicator {
  height: 100%;
  width: 28px;
  border-radius: 3px;
  background: var(--ride-primary);
  animation: slide 900ms ease-in-out infinite alternate;
}
.launch-retry {
  margin: 0;
  min-width: 100px;
  min-height: 42px;
  padding: 6px 16px;
  border-radius: 10px;
  background: var(--ride-primary);
  color: var(--ride-on-primary);
  font-size: 14px;
}
.launch-retry::after { border: 0; }
@keyframes slide { from { transform: translateX(0); } to { transform: translateX(48px); } }
@media (prefers-reduced-motion: reduce) {
  .launch-indicator { animation: none; transform: translateX(24px); }
}
</style>
