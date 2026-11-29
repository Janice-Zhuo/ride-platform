<script setup>
import { reactive } from 'vue'
import { isDemo, request } from '../api/http.js'

const services = [
  ['identity', '账号与权限', '管理员登录、会话与角色权限'],
  ['fleet', '司机与车辆', '司机审核、车辆档案与绑定'],
  ['ride', '订单与账务', '订单查询、余额发放及退款'],
  ['operations', '运营配置', '开城、计价、指南与审计'],
]
const checks = reactive({})

async function check(id) {
  checks[id] = { busy: true, message: '检查中…' }
  try {
    const result = await request('/api/' + id)
    checks[id] = { ok: true, message: result.stage === 'demo' ? '演示服务可用' : result.service + ' 已连接' }
  } catch (error) {
    checks[id] = { ok: false, message: error.message }
  }
}
</script>

<template>
  <section>
    <header class="diagnostics-hero">
      <div>
        <h1>服务诊断</h1>
        <p>{{ isDemo ? '当前操作使用本地模拟数据。重新加载页面会重置演示数据。' : '通过网关检查各业务服务是否可以访问。' }}</p>
      </div>
    </header>
    <section class="panel table-scroll">
      <table>
        <thead><tr><th>服务</th><th>负责业务</th><th>连接状态</th><th>操作</th></tr></thead>
        <tbody>
          <tr v-for="[id, name, description] in services" :key="id">
            <td><strong>{{ name }}</strong><br><span class="muted service-id">{{ id }}</span></td>
            <td>{{ description }}</td>
            <td>
              <span v-if="checks[id]" role="status" :class="['status', checks[id].ok ? 'success' : checks[id].busy ? '' : 'error']">{{ checks[id].message }}</span>
              <span v-else class="muted">待检查</span>
            </td>
            <td><button type="button" class="btn secondary" :disabled="checks[id]?.busy" @click="check(id)">检查连接</button></td>
          </tr>
        </tbody>
      </table>
    </section>
  </section>
</template>
