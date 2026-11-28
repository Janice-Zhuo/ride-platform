<script setup>
import { ref } from 'vue'
import { ElButton, ElTable, ElTableColumn } from 'element-plus'
import 'element-plus/es/components/button/style/css'
import 'element-plus/es/components/table/style/css'
import 'element-plus/es/components/table-column/style/css'

const service = ref('')
const status = ref('')
const sections = [
  ['identity', '账号与权限', '管理员登录、乘客资料与角色权限'],
  ['fleet', '司机与车辆', '资质审核、车辆档案与绑定'],
  ['ride', '订单与账务', '独享订单、拼车行程、余额发放与退款'],
  ['operations', '运营配置', '开城、计价与用户指南'],
]
async function check(id) {
  service.value = id
  status.value = '正在检查…'
  try {
    const response = await fetch('/api/' + id)
    if (!response.ok) throw new Error(String(response.status))
    const result = await response.json()
    if (service.value === id) status.value = result.service + ' 已连接。'
  } catch {
    if (service.value === id) status.value = '连接失败，请检查网关和对应服务。'
  }
}
</script>

<template>
  <main class="workspace">
    <h1>网约车运营后台</h1>
    <el-table :data="sections">
      <el-table-column label="模块" min-width="135">
        <template #default="{ row }">{{ row[1] }}</template>
      </el-table-column>
      <el-table-column label="功能范围" min-width="240">
        <template #default="{ row }">{{ row[2] }}</template>
      </el-table-column>
      <el-table-column width="120">
        <template #default="{ row }"><el-button @click="check(row[0])">检查连接</el-button></template>
      </el-table-column>
    </el-table>
    <p role="status">{{ status }}</p>
  </main>
</template>

<style scoped>
.workspace { max-width: 920px; margin: 56px auto; padding: 0 24px; }
h1 { font: 600 28px system-ui; }
</style>
