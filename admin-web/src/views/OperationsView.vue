<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { request } from '../api/http.js'

const ADMIN = '/api/operations/admin'
const tabs = [
  { id: 'cities', label: '开城与计价', path: '/api/operations/cities' },
  { id: 'guides', label: '用户指南', path: `${ADMIN}/guides` },
  { id: 'audit', label: '审计日志', path: `${ADMIN}/audit-logs` },
  { id: 'incidents', label: '异常处置', path: `${ADMIN}/incidents` },
]
const labels = {
  DRAFT: '草稿', PUBLISHED: '已发布', OFFLINE: '已下架',
  OPEN: '待处置', RESOLVED: '已解决', DISMISSED: '已驳回',
  SUCCESS: '成功', FAILURE: '失败',
  CITY: '城市', GUIDE: '指南', INCIDENT: '异常', DRIVER: '司机', VEHICLE: '车辆', ACCOUNT: '账户', ORDER: '订单',
  CITY_OPEN: '开通城市', CITY_CLOSE: '关闭城市', PRICING_UPDATE: '更新计价',
  GUIDE_CREATE: '创建指南', GUIDE_EDIT: '编辑指南', GUIDE_PUBLISH: '发布指南', GUIDE_OFFLINE: '下架指南',
  INCIDENT_RESOLVE: '处置异常', PAYMENT_REVIEW: '支付复核', TRIP_STATE: '行程状态', REFUND_REVIEW: '退款复核',
  DRIVER_AUDIT: '审核司机', VEHICLE_BIND: '绑定车辆', VEHICLE_UNBIND: '解绑车辆',
  WALLET_GRANT: '发放余额', ORDER_REFUND: '订单退款',
}
const vehicleTypes = [
  { id: 'ECONOMY', label: '经济型' },
  { id: 'COMFORT', label: '舒适型' },
]
const priceFields = [
  { key: 'baseFareCents', label: '起步价（元）' },
  { key: 'perKmCents', label: '每公里（元）' },
  { key: 'perMinuteCents', label: '每分钟（元）' },
  { key: 'minimumFareCents', label: '最低价（元）' },
  { key: 'poolDiscountBps', label: '拼车实付比例（%）' },
]

const activeTab = ref('cities')
const filters = reactive({
  cities: { enabled: '' },
  guides: { status: '', cityId: '' },
  audit: { actorId: '', action: '', targetType: '', targetId: '', from: '', to: '' },
  incidents: { status: '', from: '', to: '' },
})
const tables = reactive(Object.fromEntries(tabs.map(({ id }) => [id, {
  items: [], cursor: '', history: [], nextCursor: '', query: {},
  loading: false, saving: false, error: '', success: '', sequence: 0,
}])))
const table = computed(() => tables[activeTab.value])
const pricing = ref(null)
const guide = ref(null)
const resolution = ref(null)
let pricingSequence = 0

function translate(value) {
  return labels[value] ?? value
}

function displayTime(value) {
  return value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '—'
}

function displayError(error) {
  return error?.message ?? '操作失败，请重试。'
}

function itemPath(resource, id) {
  return `${ADMIN}/${resource}/${encodeURIComponent(id)}`
}

async function loadList(tab, cursor = '', history = []) {
  const state = tables[tab]
  const sequence = ++state.sequence
  state.loading = true
  state.error = ''
  try {
    const query = { ...state.query, limit: 15 }
    if (cursor) query.cursor = cursor
    const response = await request(tabs.find(({ id }) => id === tab).path, { query })
    if (sequence !== state.sequence) return
    state.items = response.items
    state.cursor = cursor
    state.history = history
    state.nextCursor = response.nextCursor ?? ''
  } catch (error) {
    if (sequence === state.sequence) state.error = displayError(error)
  } finally {
    if (sequence === state.sequence) state.loading = false
  }
}

async function applyFilters() {
  const tab = activeTab.value
  const state = tables[tab]
  const query = {}
  for (const [field, value] of Object.entries(filters[tab])) {
    const trimmed = value.trim()
    if (!trimmed) continue
    if (field === 'from' || field === 'to') {
      const date = new Date(trimmed)
      if (!Number.isFinite(date.getTime())) {
        state.error = '请输入有效的筛选时间。'
        return
      }
      query[field] = date.toISOString()
    } else {
      query[field] = trimmed
    }
  }
  if (query.from && query.to && Date.parse(query.from) >= Date.parse(query.to)) {
    state.error = '结束时间须晚于开始时间。'
    return
  }
  state.query = query
  state.success = ''
  await loadList(tab)
}

function movePage(next) {
  const tab = activeTab.value
  const { cursor, history, nextCursor } = tables[tab]
  if (next && nextCursor) return loadList(tab, nextCursor, [...history, cursor])
  if (!next && history.length) return loadList(tab, history.at(-1), history.slice(0, -1))
}

async function mutate(tab, action, message, refresh = true) {
  const state = tables[tab]
  if (state.saving) return
  state.saving = true
  state.error = ''
  state.success = ''
  try {
    await action()
    state.success = message
    if (refresh) await loadList(tab)
  } catch (error) {
    state.error = displayError(error)
  } finally {
    state.saving = false
  }
}

function toggleCity(city) {
  const enabled = !city.enabled
  return mutate('cities', async () => {
    const updated = await request(itemPath('cities', city.cityId), {
      method: 'PUT', body: { name: city.name, enabled },
    })
    if (pricing.value?.city.cityId === city.cityId) pricing.value.city = updated
  }, enabled ? `已开通${city.name}。` : `已关闭${city.name}。`)
}

function selectVehicle(type) {
  const editor = pricing.value
  editor.vehicleType = type
  const rule = editor.rules.find((item) => item.vehicleType === type)
  editor.version = rule?.version
  editor.values = Object.fromEntries(priceFields.map(({ key }) => [
    key, rule ? decimalHundredths(rule[key]) : key === 'poolDiscountBps' ? '100.00' : '',
  ]))
}

function decimalHundredths(value) {
  if (!Number.isSafeInteger(value) || value < 0) return ''
  return Math.trunc(value / 100) + '.' + String(value % 100).padStart(2, '0')
}

async function openPricing(city) {
  const sequence = ++pricingSequence
  tables.cities.error = ''
  tables.cities.success = ''
  pricing.value = { city, rules: [], vehicleType: 'ECONOMY', version: undefined, values: {}, loading: true, failed: false }
  try {
    const response = await request(`${itemPath('cities', city.cityId)}/pricing`)
    if (sequence !== pricingSequence) return
    pricing.value.rules = response.rules
    selectVehicle(response.rules[0]?.vehicleType ?? 'ECONOMY')
  } catch (error) {
    if (sequence === pricingSequence) {
      pricing.value.failed = true
      tables.cities.error = displayError(error)
    }
  } finally {
    if (sequence === pricingSequence) pricing.value.loading = false
  }
}

function closePricing() {
  pricingSequence++
  pricing.value = null
}

function intHundredths(value) {
  const parsed = /^(\d*)(?:\.(\d{0,2}))?$/.exec(String(value).trim())
  if (!parsed || !(parsed[1] || parsed[2])) return NaN
  const integer = Number(parsed[1]) * 100 + Number((parsed[2] ?? '').padEnd(2, '0'))
  return Number.isSafeInteger(integer) ? integer : NaN
}

function savePricing() {
  const editor = pricing.value
  const body = Object.fromEntries(priceFields.map(({ key }) => [key, intHundredths(editor.values[key])]))
  if (Object.values(body).some(Number.isNaN) || body.poolDiscountBps < 1 || body.poolDiscountBps > 10000) {
    tables.cities.error = '金额须为非负数且至多两位小数，拼车实付比例须在 0.01% 到 100% 之间。'
    return
  }
  return mutate('cities', async () => {
    const type = editor.vehicleType
    const saved = await request(`${itemPath('cities', editor.city.cityId)}/pricing/${type}`, { method: 'PUT', body })
    if (pricing.value === editor) {
      editor.rules = [...editor.rules.filter((rule) => rule.vehicleType !== type), saved]
      selectVehicle(type)
    }
  }, '计价规则已保存。', false)
}

function editGuide(row = {}) {
  tables.guides.error = ''
  tables.guides.success = ''
  guide.value = {
    guideId: row.guideId, cityId: row.cityId ?? '',
    title: row.title ?? '', bodyMarkdown: row.bodyMarkdown ?? '',
  }
}

function saveGuide() {
  const { guideId, cityId, title, bodyMarkdown } = guide.value
  const body = { title: title.trim(), bodyMarkdown: bodyMarkdown.trim() }
  if (!body.title || !body.bodyMarkdown) {
    tables.guides.error = '请填写标题与正文。'
    return
  }
  if (cityId.trim()) body.cityId = cityId.trim()
  return mutate('guides', async () => {
    await request(guideId ? itemPath('guides', guideId) : `${ADMIN}/guides`, {
      method: guideId ? 'PUT' : 'POST', body,
    })
    guide.value = null
  }, '指南草稿已保存。')
}

function changeGuideStatus(row, status) {
  return mutate('guides', async () => {
    await request(`${itemPath('guides', row.guideId)}/status`, { method: 'PUT', body: { status } })
    if (guide.value?.guideId === row.guideId) guide.value = null
  }, status === 'PUBLISHED' ? '指南已发布。' : '指南已下架。')
}

function openResolution(row) {
  tables.incidents.error = ''
  tables.incidents.success = ''
  resolution.value = { incidentId: row.incidentId, decision: 'RESOLVED', note: '', retry: null }
}

function resolveIncident() {
  const editor = resolution.value
  const body = { decision: editor.decision, note: editor.note.trim() }
  if (!body.note) {
    tables.incidents.error = '请填写处理说明。'
    return
  }
  const fingerprint = JSON.stringify(body)
  if (editor.retry?.fingerprint !== fingerprint) editor.retry = { fingerprint, key: crypto.randomUUID() }
  return mutate('incidents', async () => {
    await request(`${itemPath('incidents', editor.incidentId)}/resolutions`, {
      method: 'POST', body, idempotencyKey: editor.retry.key,
    })
    resolution.value = null
  }, '异常处置结果已保存。')
}

watch(activeTab, (tab) => { loadList(tab) }, { immediate: true })
</script>

<template>
  <section class="operations">
    <header class="page-head">
      <div>
        <h1>运营配置</h1>
        <p>管理服务城市、车型运价、出行指南和运营记录。</p>
      </div>
    </header>

    <nav class="operations-tabs" aria-label="运营功能">
      <button v-for="tab in tabs" :key="tab.id" class="operation-tab" type="button"
        :aria-current="activeTab === tab.id ? 'page' : undefined" @click="activeTab = tab.id">
        {{ tab.label }}
      </button>
    </nav>

    <p v-if="table.error" class="notice error" role="alert">{{ table.error }}</p>
    <p v-if="table.success" class="notice success" role="status">{{ table.success }}</p>

    <section v-if="activeTab === 'cities'" class="panel" aria-labelledby="cities-heading">
      <div class="section-heading">
        <h2 id="cities-heading">服务城市</h2>
      </div>
      <form class="toolbar filter-bar" @submit.prevent="applyFilters">
        <label class="field">开通状态
          <select v-model="filters.cities.enabled">
            <option value="">全部城市</option><option value="true">已开通</option><option value="false">未开通</option>
          </select>
        </label>
        <button class="btn secondary" type="submit" :disabled="table.loading || table.saving">筛选</button>
      </form>
      <div class="table-scroll" role="region" aria-label="服务城市表格" tabindex="0">
        <table>
          <thead><tr><th>城市</th><th>城市 ID</th><th>服务状态</th><th>操作</th></tr></thead>
          <tbody>
            <tr v-for="city in table.items" :key="city.cityId">
              <td>{{ city.name }}</td><td>{{ city.cityId }}</td>
              <td><span class="status" :data-tone="city.enabled ? 'success' : 'neutral'">{{ city.enabled ? '已开通' : '未开通' }}</span></td>
              <td><div class="actions">
                <button type="button" class="btn secondary" :disabled="table.saving" @click="openPricing(city)">车型计价</button>
                <button type="button" class="btn" :class="city.enabled ? 'danger' : 'primary'" :disabled="table.saving"
                  @click="toggleCity(city)">{{ city.enabled ? '关闭服务' : '开通服务' }}</button>
              </div></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section v-else-if="activeTab === 'guides'" class="panel" aria-labelledby="guides-heading">
      <div class="section-heading">
        <h2 id="guides-heading">指南列表</h2>
        <button class="btn primary" type="button" :disabled="table.saving" @click="editGuide()">新建指南</button>
      </div>
      <form class="toolbar filter-bar" @submit.prevent="applyFilters">
        <label class="field">指南状态
          <select v-model="filters.guides.status">
            <option value="">全部状态</option><option value="DRAFT">草稿</option>
            <option value="PUBLISHED">已发布</option><option value="OFFLINE">已下架</option>
          </select>
        </label>
        <label class="field">城市 ID<input v-model.trim="filters.guides.cityId" placeholder="全部城市"></label>
        <button class="btn secondary" type="submit" :disabled="table.loading || table.saving">筛选</button>
      </form>
      <div class="table-scroll" role="region" aria-label="用户指南表格" tabindex="0">
        <table>
          <thead><tr><th>标题</th><th>适用范围</th><th>状态</th><th>更新时间</th><th>操作</th></tr></thead>
          <tbody>
            <tr v-for="row in table.items" :key="row.guideId">
              <td>{{ row.title }}</td><td>{{ row.cityId ?? '全平台' }}</td>
              <td><span class="status" :data-tone="row.status === 'PUBLISHED' ? 'success' : 'neutral'">{{ translate(row.status) }}</span></td>
              <td>{{ displayTime(row.updatedAt) }}</td>
              <td><div class="actions">
                <button v-if="row.status === 'DRAFT'" class="btn secondary" type="button" :disabled="table.saving" @click="editGuide(row)">编辑</button>
                <button v-if="row.status === 'PUBLISHED'" class="btn danger" type="button" :disabled="table.saving" @click="changeGuideStatus(row, 'OFFLINE')">下架</button>
                <button v-else class="btn primary" type="button" :disabled="table.saving" @click="changeGuideStatus(row, 'PUBLISHED')">{{ row.status === 'OFFLINE' ? '重新发布' : '发布' }}</button>
              </div></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section v-else-if="activeTab === 'audit'" class="panel" aria-labelledby="audit-heading">
      <div class="section-heading"><h2 id="audit-heading">操作审计</h2></div>
      <form class="toolbar filter-bar" @submit.prevent="applyFilters">
        <label class="field">操作人 ID<input v-model.trim="filters.audit.actorId"></label>
        <label class="field">操作类型<input v-model.trim="filters.audit.action" placeholder="例如 CITY_OPEN"></label>
        <label class="field">对象类型<input v-model.trim="filters.audit.targetType" placeholder="例如 CITY"></label>
        <label class="field">对象 ID<input v-model.trim="filters.audit.targetId"></label>
        <label class="field">开始时间<input v-model="filters.audit.from" type="datetime-local"></label>
        <label class="field">结束时间<input v-model="filters.audit.to" type="datetime-local"></label>
        <button class="btn secondary" type="submit" :disabled="table.loading">筛选</button>
      </form>
      <div class="table-scroll" role="region" aria-label="审计日志表格" tabindex="0">
        <table>
          <thead><tr><th>时间</th><th>操作人</th><th>操作类型</th><th>对象</th><th>结果</th><th>原因代码</th></tr></thead>
          <tbody>
            <tr v-for="(row, index) in table.items" :key="`${row.occurredAt}:${row.targetId}:${index}`">
              <td>{{ displayTime(row.occurredAt) }}</td><td>{{ row.actorId }}</td><td>{{ translate(row.action) }}</td>
              <td>{{ translate(row.targetType) }} · {{ row.targetId }}</td>
              <td><span class="status" :data-tone="row.result === 'SUCCESS' ? 'success' : 'danger'">{{ translate(row.result) }}</span></td>
              <td>{{ row.reasonCode ?? '—' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section v-else class="panel" aria-labelledby="incidents-heading">
      <div class="section-heading"><h2 id="incidents-heading">异常记录</h2></div>
      <form class="toolbar filter-bar" @submit.prevent="applyFilters">
        <label class="field">处置状态
          <select v-model="filters.incidents.status">
            <option value="">全部状态</option><option value="OPEN">待处置</option>
            <option value="RESOLVED">已解决</option><option value="DISMISSED">已驳回</option>
          </select>
        </label>
        <label class="field">开始时间<input v-model="filters.incidents.from" type="datetime-local"></label>
        <label class="field">结束时间<input v-model="filters.incidents.to" type="datetime-local"></label>
        <button class="btn secondary" type="submit" :disabled="table.loading || table.saving">筛选</button>
      </form>
      <div class="table-scroll" role="region" aria-label="异常记录表格" tabindex="0">
        <table>
          <thead><tr><th>异常 ID</th><th>订单 ID</th><th>类型</th><th>状态</th><th>登记时间</th><th>操作</th></tr></thead>
          <tbody>
            <tr v-for="row in table.items" :key="row.incidentId">
              <td>{{ row.incidentId }}</td><td>{{ row.orderId ?? '—' }}</td><td>{{ translate(row.type) }}</td>
              <td><span class="status" :data-tone="row.status === 'OPEN' ? 'warning' : 'neutral'">{{ translate(row.status) }}</span></td>
              <td>{{ displayTime(row.openedAt) }}</td>
              <td><button v-if="row.status === 'OPEN'" class="btn secondary" type="button" :disabled="table.saving"
                @click="openResolution(row)">处置</button><span v-else>—</span></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <p v-if="table.loading" class="empty" role="status">正在加载…</p>
    <p v-else-if="!table.items.length && !table.error" class="empty">暂无符合条件的记录。</p>
    <div v-if="table.history.length || table.nextCursor" class="pager">
      <button class="btn secondary" type="button" :disabled="table.loading || table.saving || !table.history.length" @click="movePage(false)">上一页</button>
      <span>第 {{ table.history.length + 1 }} 页</span>
      <button class="btn secondary" type="button" :disabled="table.loading || table.saving || !table.nextCursor" @click="movePage(true)">下一页</button>
    </div>

    <section v-if="activeTab === 'cities' && pricing" class="panel editor" aria-labelledby="pricing-heading">
      <div class="section-heading">
        <div><h2 id="pricing-heading">{{ pricing.city.name }}车型计价</h2>
          <p class="muted">{{ pricing.version ? `当前版本 ${pricing.version}` : '当前车型暂无计价规则' }}</p>
        </div>
        <button class="btn secondary" type="button" :disabled="table.saving" @click="closePricing">关闭</button>
      </div>
      <p v-if="pricing.loading" class="muted" role="status">正在读取计价规则…</p>
      <button v-else-if="pricing.failed" type="button" class="btn secondary" @click="openPricing(pricing.city)">重试加载</button>
      <form v-else @submit.prevent="savePricing">
        <fieldset :disabled="table.saving">
          <div class="editor-grid">
            <label class="field">车型
              <select :value="pricing.vehicleType" @change="selectVehicle($event.target.value)">
                <option v-for="vehicle in vehicleTypes" :key="vehicle.id" :value="vehicle.id">{{ vehicle.label }}</option>
              </select>
            </label>
            <label v-for="field in priceFields" :key="field.key" class="field">{{ field.label }}
              <input v-model="pricing.values[field.key]" inputmode="decimal" required>
            </label>
          </div>
          <div class="actions"><button class="btn primary" type="submit">{{ table.saving ? '正在保存…' : '保存计价' }}</button></div>
        </fieldset>
      </form>
    </section>

    <section v-if="activeTab === 'guides' && guide" class="panel editor" aria-labelledby="guide-editor-heading">
      <div class="section-heading"><h2 id="guide-editor-heading">{{ guide.guideId ? '编辑指南草稿' : '新建指南草稿' }}</h2></div>
      <form @submit.prevent="saveGuide">
        <fieldset :disabled="table.saving">
          <div class="editor-grid">
            <label class="field">指南标题<input v-model.trim="guide.title" required></label>
            <label class="field">城市 ID<input v-model.trim="guide.cityId" placeholder="留空时适用于全平台"></label>
          </div>
          <label class="field editor-notes">正文（Markdown）<textarea v-model="guide.bodyMarkdown" rows="6" required></textarea></label>
          <div class="actions">
            <button class="btn secondary" type="button" @click="guide = null">取消</button>
            <button class="btn primary" type="submit">保存草稿</button>
          </div>
        </fieldset>
      </form>
    </section>

    <section v-if="activeTab === 'incidents' && resolution" class="panel editor" aria-labelledby="resolution-heading">
      <div class="section-heading"><h2 id="resolution-heading">处置 {{ resolution.incidentId }}</h2></div>
      <form @submit.prevent="resolveIncident">
        <fieldset :disabled="table.saving">
          <label class="field">处置结果
            <select v-model="resolution.decision"><option value="RESOLVED">已解决</option><option value="DISMISSED">已驳回</option></select>
          </label>
          <label class="field editor-notes">处置说明<textarea v-model.trim="resolution.note" rows="3" required></textarea></label>
          <div class="actions">
            <button class="btn secondary" type="button" @click="resolution = null">取消</button>
            <button class="btn primary" type="submit">确认处置</button>
          </div>
        </fieldset>
      </form>
    </section>
  </section>
</template>

<style scoped>
.operations { display: grid; gap: var(--panel-gap); }
.operations > .page-head, .operations > .panel { margin-bottom: 0; }
.operations-tabs { display: flex; gap: .35rem; flex-wrap: wrap; border-bottom: 1px solid var(--border); }
.operation-tab { background: none; color: var(--muted); border: 0; border-bottom: 2px solid transparent; padding: .6rem .75rem; font-size: .9375rem; cursor: pointer; }
.operation-tab[aria-current="page"] { color: var(--accent); border-bottom-color: currentColor; font-weight: 650; }
.status[data-tone="success"] { background: var(--status-success-bg); color: var(--status-success-text); }
.status[data-tone="warning"] { background: var(--status-warning-bg); color: var(--status-warning-text); }
.status[data-tone="danger"] { background: var(--status-error-bg); color: var(--status-error-text); }
.section-heading { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: .75rem; margin-bottom: 1rem; }
.section-heading h2, .section-heading p { margin: 0; }
.section-heading h2 { font-size: 1.125rem; }
.editor-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr)); gap: .8rem; margin-bottom: 1rem; }
.editor fieldset { padding: 0; margin: 0; border: 0; min-inline-size: 0; }
.editor-notes { margin-block: .8rem 1rem; }
.editor textarea { width: 100%; }
</style>
