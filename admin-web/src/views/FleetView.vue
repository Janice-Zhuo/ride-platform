<script setup>
import { onMounted, reactive, ref } from 'vue'
import { request } from '../api/http.js'

const driverPath = '/api/fleet/admin/drivers'
const vehiclePath = '/api/fleet/admin/vehicles'
const reviewLabels = { PENDING: '待审核', APPROVED: '已通过', REJECTED: '已退回' }
const typeLabels = { ECONOMY: '经济型', COMFORT: '舒适型' }
const errorLabels = {
  APPLICATION_NOT_PENDING: '申请状态已变化，列表已刷新。',
  PLATE_EXISTS: '车牌已存在，请核对后重试。',
  VEHICLE_ALREADY_BOUND: '该车辆已绑定其他司机，列表已刷新。',
  DRIVER_ALREADY_BOUND: '该司机已有绑定车辆，请先解除原绑定。',
  VEHICLE_BINDING_MISMATCH: '车辆绑定关系已变化，列表已刷新。',
  BINDING_NOT_FOUND: '该车辆当前未绑定，列表已刷新。',
}
const dialogs = {
  approve: '通过司机申请',
  reject: '退回司机申请',
  add: '新增车辆',
  edit: '编辑车辆',
  bind: '绑定司机',
  unbind: '解除绑定',
}
const dateFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short' })

const tab = ref('drivers')
const driverStatus = ref('')
const plateInput = ref('')
const plateFilter = ref('')
const unboundOnly = ref(false)
const success = ref('')
const dialog = ref(null)
const operation = ref('')
const selected = ref(null)
const saving = ref(false)
const formError = ref('')
const reason = ref('')
const driverId = ref('')
const vehicleForm = reactive({ plateNo: '', vehicleType: 'ECONOMY', seatCount: 4, enabled: true })

function usePagedList(path, filters) {
  const list = reactive({ items: [], cursors: [''], nextCursor: '', loading: false, error: '' })
  let loadId = 0

  async function load(cursors = list.cursors) {
    const id = ++loadId
    list.loading = true
    list.error = ''
    try {
      const result = await request(path, { query: { ...filters(), cursor: cursors.at(-1) || undefined, limit: 5 } })
      if (id !== loadId) return
      list.items = result.items
      list.cursors = cursors
      list.nextCursor = result.nextCursor || ''
    } catch (error) {
      if (id === loadId) list.error = error.message || '加载失败，请重试。'
    } finally {
      if (id === loadId) list.loading = false
    }
  }

  function move(direction) {
    if (list.loading || list.error) return
    if (direction === 'next' && list.nextCursor) load([...list.cursors, list.nextCursor])
    if (direction === 'previous' && list.cursors.length > 1) load(list.cursors.slice(0, -1))
  }

  return { list, load, move }
}

const drivers = usePagedList(driverPath, () => ({ status: driverStatus.value || undefined }))
const vehicles = usePagedList(vehiclePath, () => ({
  plateNo: plateFilter.value || undefined,
  unboundOnly: unboundOnly.value || undefined,
}))
const eligible = usePagedList(driverPath, () => ({ status: 'APPROVED' }))

function searchVehicles() {
  plateFilter.value = plateInput.value.trim()
  vehicles.load([''])
}

function showTab(next) {
  tab.value = next
  success.value = ''
  if (next === 'vehicles') vehicles.load()
}

function openDialog(action, item = null) {
  operation.value = action
  selected.value = item
  success.value = ''
  reason.value = ''
  driverId.value = ''
  formError.value = ''
  if (action === 'add' || action === 'edit') {
    Object.assign(vehicleForm, {
      plateNo: item?.plateNo ?? '',
      vehicleType: item?.vehicleType ?? 'ECONOMY',
      seatCount: item?.seatCount ?? 4,
      enabled: item?.enabled ?? true,
    })
  }
  if (action === 'bind') eligible.load([''])
  dialog.value.showModal()
}

function formatDate(value) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : dateFormat.format(date)
}

async function saveDriver(action, item) {
  const decision = action === 'approve' ? 'APPROVED' : 'REJECTED'
  const body = { applicationId: item.applicationId, decision }
  if (decision === 'REJECTED') {
    body.reason = reason.value.trim()
    if (!body.reason) throw new Error('请输入退回理由。')
  }
  await request(`${driverPath}/${encodeURIComponent(item.driverId)}/audit`, { method: 'PUT', body })
  success.value = decision === 'APPROVED' ? '司机申请已通过。' : '已退回申请，司机可重新提交。'
  await drivers.load([''])
}

async function saveVehicle(action, item) {
  const body = { ...vehicleForm, plateNo: vehicleForm.plateNo.trim() }
  if (!body.plateNo || !Number.isSafeInteger(body.seatCount) || body.seatCount <= 0) {
    throw new Error('请输入车牌号和正整数座位数。')
  }
  const path = action === 'add' ? vehiclePath : `${vehiclePath}/${encodeURIComponent(item.vehicleId)}`
  await request(path, { method: action === 'add' ? 'POST' : 'PUT', body })
  success.value = action === 'add' ? '车辆已新增。' : '车辆档案已更新。'
  await vehicles.load(action === 'add' ? [''] : undefined)
}

async function saveBinding(action, item) {
  const bindingDriverId = action === 'bind' ? driverId.value : item.driverId
  if (!bindingDriverId) throw new Error('请选择要绑定的司机。')
  await request(`/dev-api/driver-car/${action}`, {
    method: 'PUT',
    body: { driverId: bindingDriverId, vehicleId: item.vehicleId },
  })
  success.value = action === 'bind' ? '司机与车辆已绑定。' : '车辆已解除绑定。'
  await vehicles.load()
}

async function submit() {
  if (saving.value) return
  const action = operation.value
  saving.value = true
  formError.value = ''
  try {
    if (action === 'approve' || action === 'reject') await saveDriver(action, selected.value)
    else if (action === 'add' || action === 'edit') await saveVehicle(action, selected.value)
    else await saveBinding(action, selected.value)
    dialog.value.close()
  } catch (error) {
    formError.value = errorLabels[error.code] || error.message || '操作失败，请重试。'
    if (error.code === 'APPLICATION_NOT_PENDING') drivers.load([''])
    else if (['VEHICLE_ALREADY_BOUND', 'VEHICLE_BINDING_MISMATCH', 'BINDING_NOT_FOUND'].includes(error.code)) vehicles.load()
  } finally {
    saving.value = false
  }
}

onMounted(() => drivers.load())
</script>

<template>
  <section class="fleet-page">
    <header class="page-head">
      <div>
        <h1>司机与车辆</h1>
        <p>处理司机资质申请，维护车辆和绑定关系。</p>
      </div>
      <button v-if="tab === 'vehicles'" class="btn primary" type="button" @click="openDialog('add')">新增车辆</button>
    </header>

    <nav class="fleet-tabs" aria-label="车队管理">
      <button type="button" class="fleet-tab" :class="{ current: tab === 'drivers' }"
        :aria-pressed="tab === 'drivers'" @click="showTab('drivers')">司机审核</button>
      <button type="button" class="fleet-tab" :class="{ current: tab === 'vehicles' }"
        :aria-pressed="tab === 'vehicles'" @click="showTab('vehicles')">车辆管理</button>
    </nav>
    <p v-if="success" class="notice success" role="status">{{ success }}</p>

    <section v-if="tab === 'drivers'" class="panel" aria-label="司机申请">
      <div class="toolbar filter-bar">
        <label class="field">
          审核状态
          <select v-model="driverStatus" @change="drivers.load([''])">
            <option value="">全部</option>
            <option v-for="(label, key) in reviewLabels" :key="key" :value="key">{{ label }}</option>
          </select>
        </label>
        <button class="btn secondary" type="button" :disabled="drivers.list.loading" @click="drivers.load()">刷新</button>
      </div>
      <p v-if="drivers.list.error" class="notice error" role="alert">{{ drivers.list.error }}</p>
      <p v-else-if="drivers.list.loading" class="empty" role="status">正在加载司机申请…</p>
      <p v-else-if="!drivers.list.items.length" class="empty">暂无符合条件的司机申请。</p>
      <div v-else class="table-scroll" role="region" aria-label="司机申请表格" tabindex="0">
        <table>
          <thead><tr><th>司机</th><th>申请编号</th><th>提交时间</th><th>审核状态</th><th>退回理由</th><th>操作</th></tr></thead>
          <tbody>
            <tr v-for="item in drivers.list.items" :key="item.applicationId">
              <td><strong>{{ item.realName }}</strong><span class="record-id">#{{ item.driverId }}</span></td>
              <td>{{ item.applicationId }}</td>
              <td>{{ formatDate(item.submittedAt) }}</td>
              <td><span class="status" :data-state="item.status">{{ reviewLabels[item.status] || item.status }}</span></td>
              <td>{{ item.reason || '—' }}</td>
              <td>
                <div v-if="item.status === 'PENDING'" class="actions">
                  <button class="btn secondary" type="button" @click="openDialog('approve', item)">通过</button>
                  <button class="btn danger" type="button" @click="openDialog('reject', item)">退回</button>
                </div>
                <span v-else class="muted">已处理</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="pager" aria-label="司机申请分页">
        <button class="btn secondary" type="button" :disabled="drivers.list.loading || !!drivers.list.error || drivers.list.cursors.length < 2"
          @click="drivers.move('previous')">上一页</button>
        <span>第 {{ drivers.list.cursors.length }} 页</span>
        <button class="btn secondary" type="button" :disabled="drivers.list.loading || !!drivers.list.error || !drivers.list.nextCursor"
          @click="drivers.move('next')">下一页</button>
      </div>
    </section>

    <section v-else class="panel" aria-label="车辆档案">
      <form class="toolbar filter-bar" @submit.prevent="searchVehicles">
        <label class="field">车牌号<input v-model="plateInput" placeholder="输入车牌号" /></label>
        <label class="fleet-check"><input v-model="unboundOnly" type="checkbox" @change="searchVehicles" /> 仅未绑定</label>
        <button class="btn secondary" type="submit" :disabled="vehicles.list.loading">查询</button>
      </form>
      <p v-if="vehicles.list.error" class="notice error" role="alert">{{ vehicles.list.error }}</p>
      <p v-else-if="vehicles.list.loading" class="empty" role="status">正在加载车辆…</p>
      <p v-else-if="!vehicles.list.items.length" class="empty">暂无符合条件的车辆。</p>
      <div v-else class="table-scroll" role="region" aria-label="车辆档案表格" tabindex="0">
        <table>
          <thead><tr><th>车牌号</th><th>车型</th><th>座位数</th><th>状态</th><th>绑定司机</th><th>操作</th></tr></thead>
          <tbody>
            <tr v-for="item in vehicles.list.items" :key="item.vehicleId">
              <td><strong>{{ item.plateNo }}</strong><span class="record-id">#{{ item.vehicleId }}</span></td>
              <td>{{ typeLabels[item.vehicleType] || item.vehicleType }}</td>
              <td>{{ item.seatCount }}</td>
              <td><span class="status" :data-state="item.enabled ? 'APPROVED' : 'DISABLED'">{{ item.enabled ? '已启用' : '已停用' }}</span></td>
              <td>{{ item.driverId ? `#${item.driverId}` : '未绑定' }}</td>
              <td>
                <div class="actions">
                  <button class="btn secondary" type="button" @click="openDialog('edit', item)">编辑</button>
                  <button v-if="item.driverId" class="btn danger" type="button" @click="openDialog('unbind', item)">解绑</button>
                  <button v-else class="btn secondary" type="button" @click="openDialog('bind', item)">绑定</button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="pager" aria-label="车辆分页">
        <button class="btn secondary" type="button" :disabled="vehicles.list.loading || !!vehicles.list.error || vehicles.list.cursors.length < 2"
          @click="vehicles.move('previous')">上一页</button>
        <span>第 {{ vehicles.list.cursors.length }} 页</span>
        <button class="btn secondary" type="button" :disabled="vehicles.list.loading || !!vehicles.list.error || !vehicles.list.nextCursor"
          @click="vehicles.move('next')">下一页</button>
      </div>
    </section>

    <dialog ref="dialog" class="fleet-dialog" aria-labelledby="fleet-dialog-title" @cancel="saving && $event.preventDefault()">
      <form class="fleet-form" @submit.prevent="submit">
        <h2 id="fleet-dialog-title">{{ dialogs[operation] }}</h2>
        <p v-if="operation === 'approve'">确认通过 {{ selected.realName }} 的申请（#{{ selected.applicationId }}）？</p>
        <template v-else-if="operation === 'reject'">
          <p>退回 {{ selected.realName }} 的申请（#{{ selected.applicationId }}）。</p>
          <label class="field">退回理由<textarea v-model="reason" rows="3" required /></label>
        </template>
        <template v-else-if="operation === 'add' || operation === 'edit'">
          <label class="field">车牌号<input v-model.trim="vehicleForm.plateNo" required /></label>
          <div class="fleet-columns">
            <label class="field">车型
              <select v-model="vehicleForm.vehicleType">
                <option v-for="(label, key) in typeLabels" :key="key" :value="key">{{ label }}</option>
              </select>
            </label>
            <label class="field">座位数<input v-model.number="vehicleForm.seatCount" type="number" min="1" step="1" required /></label>
          </div>
          <label class="fleet-check"><input v-model="vehicleForm.enabled" type="checkbox" /> 启用车辆</label>
        </template>
        <template v-else-if="operation === 'bind'">
          <p>为车辆 {{ selected.plateNo }} 选择已通过审核的司机。</p>
          <p v-if="eligible.list.error" class="notice error" role="alert">
            {{ eligible.list.error }}
            <button class="btn secondary" type="button" @click="eligible.load()">重试</button>
          </p>
          <p v-else-if="eligible.list.loading" role="status">正在加载司机…</p>
          <p v-else-if="!eligible.list.items.length">暂无已通过审核的司机。</p>
          <label v-else class="field">司机
            <select v-model="driverId" required>
              <option disabled value="">请选择司机</option>
              <option v-for="driver in eligible.list.items" :key="driver.driverId" :value="driver.driverId">
                {{ driver.realName }}（#{{ driver.driverId }}）
              </option>
            </select>
          </label>
          <div v-if="eligible.list.cursors.length > 1 || eligible.list.nextCursor" class="pager">
            <button class="btn secondary" type="button" :disabled="eligible.list.loading || !!eligible.list.error || eligible.list.cursors.length < 2"
              @click="driverId = ''; eligible.move('previous')">上一页</button>
            <span>第 {{ eligible.list.cursors.length }} 页</span>
            <button class="btn secondary" type="button" :disabled="eligible.list.loading || !!eligible.list.error || !eligible.list.nextCursor"
              @click="driverId = ''; eligible.move('next')">下一页</button>
          </div>
        </template>
        <p v-else-if="operation === 'unbind'">确认解除车辆 {{ selected.plateNo }} 与司机 #{{ selected.driverId }} 的绑定？</p>
        <p v-if="formError" class="notice error" role="alert">{{ formError }}</p>
        <div class="actions fleet-dialog-actions">
          <button class="btn secondary" type="button" :disabled="saving" @click="dialog.close()">取消</button>
          <button class="btn primary" type="submit" :disabled="saving || (operation === 'bind' && !driverId)">
            {{ saving ? '提交中…' : '确认' }}
          </button>
        </div>
      </form>
    </dialog>
  </section>
</template>

<style scoped>
.fleet-page > .page-head { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px 16px; }
.fleet-tabs { display: flex; gap: .5rem; margin-bottom: 1rem; border-bottom: 1px solid var(--border); }
.fleet-tab { padding: .6rem .75rem; background: transparent; border: 0; border-bottom: 2px solid transparent; cursor: pointer; color: var(--muted); font-size: .9375rem; }
.fleet-tab.current { color: var(--accent); border-color: currentColor; font-weight: 650; }
.fleet-check { display: inline-flex; align-items: center; gap: .4rem; font-size: .9rem; }
.record-id { display: block; margin-top: .2rem; color: var(--muted); font-size: .83rem; }
.status[data-state="PENDING"] { background: var(--status-warning-bg); color: var(--status-warning-text); }
.status[data-state="APPROVED"] { background: var(--status-success-bg); color: var(--status-success-text); }
.status[data-state="REJECTED"] { background: var(--status-error-bg); color: var(--status-error-text); }
.fleet-dialog {
  width: min(28rem, calc(100% - 2rem));
  max-height: calc(100% - 2rem);
  margin: auto;
  padding: 20px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
}
.fleet-form { display: grid; gap: .9rem; }
.fleet-form h2, .fleet-form p { margin: 0; }
.fleet-columns { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .75rem; }
.fleet-dialog-actions { justify-content: flex-end; }
</style>
