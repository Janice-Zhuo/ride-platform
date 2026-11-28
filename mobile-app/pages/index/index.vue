<script setup>
import { ref } from 'vue'

const role = ref('passenger')
const mode = ref('solo')
</script>

<template>
  <view class="page">
    <view class="roles">
      <button size="mini" :type="role === 'passenger' ? 'primary' : 'default'"
        @click="role = 'passenger'">乘客</button>
      <button size="mini" :type="role === 'driver' ? 'primary' : 'default'"
        @click="role = 'driver'">司机</button>
    </view>
    <view v-if="role === 'passenger'">
      <view class="title">乘客叫车</view>
      <radio-group @change="mode = $event.detail.value">
        <label><radio value="solo" :checked="mode === 'solo'" />独享</label>
        <label><radio value="pool" :checked="mode === 'pool'" />拼车</label>
      </radio-group>
      <view class="hint">当前为界面骨架，地点搜索、报价和下单待接入。</view>
    </view>
    <view v-else>
      <view class="title">司机工作台</view>
      <view class="hint">资质审核、上线接单、接送停靠点和收入流水待接入。</view>
    </view>
  </view>
</template>

<style scoped>
.page { padding: 28px 20px; }
.roles { display: flex; gap: 10px; margin-bottom: 24px; }
.roles button { margin: 0; }
.title { margin-bottom: 16px; font-size: 24px; font-weight: 600; }
label { display: inline-block; margin-right: 16px; }
.hint { margin-top: 16px; color: #53677b; }
</style>
