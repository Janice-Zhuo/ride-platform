<script setup>
import { computed, reactive } from 'vue'
import { isDemo, request } from '../api/http.js'

const services = [
  ['identity', '账号与权限', '管理员登录、会话与角色权限'],
  ['fleet', '司机与车辆', '司机审核、车辆档案与绑定'],
  ['ride', '订单与账务', '订单查询、余额发放及退款'],
  ['operations', '运营配置', '开城、计价、指南与审计'],
]
const checks = reactive({})
const summary = computed(() => {
  const results = Object.values(checks)
  return [
    ['连接成功', results.filter((check) => check.ok).length, 'success'],
    ['连接失败', results.filter((check) => check.ok === false).length, 'error'],
    ['待检查或检查中', services.length - results.filter((check) => !check.busy).length, ''],
  ]
})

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
    <header class="page-head">
      <h1>服务诊断</h1>
      <p>{{ isDemo ? '重新加载页面会重置演示数据。' : '通过网关检查各业务服务的连接。' }}</p>
    </header>
    <div class="diagnostics-grid">
      <section class="panel" aria-labelledby="services-heading">
        <h2 id="services-heading">服务连接</h2>
        <div class="table-scroll" role="region" aria-label="服务连接表格" tabindex="0">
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
        </div>
      </section>
      <aside class="panel" aria-labelledby="summary-heading">
        <h2 id="summary-heading">检查结果</h2>
        <dl class="diagnostics-summary">
          <div v-for="[label, count, tone] in summary" :key="label" class="summary-item">
            <dt><span :class="['status', tone]">{{ label }}</span></dt>
            <dd>{{ count }}</dd>
          </div>
        </dl>
      </aside>
    </div>
  </section>
</template>

<style scoped>
.diagnostics-grid { display: grid; grid-template-columns: minmax(0, 3fr) minmax(200px, 1fr); align-items: start; gap: var(--panel-gap); }
.diagnostics-grid > .panel { margin-bottom: 0; }
table { min-width: 510px; }
.diagnostics-summary { display: grid; gap: 8px; margin: 0; }
.summary-item { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px; border-radius: var(--control-radius); background: var(--subtle); }
.summary-item dd { margin: 0; font-size: 1.375rem; line-height: 1.2; font-variant-numeric: tabular-nums; }
@media (max-width: 900px) { .diagnostics-grid { grid-template-columns: minmax(0, 1fr); } }
</style>
