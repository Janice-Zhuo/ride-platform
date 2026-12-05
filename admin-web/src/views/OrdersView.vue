<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { ApiError, isDemo, request } from '../api/http.js'

const ordersPath = '/api/ride/admin/orders'
const grantPath = '/api/ride/admin/grants'
const statuses = {
  MATCHING: '匹配中', ACCEPTED: '已接单', DRIVER_ARRIVED: '司机已到达',
  IN_PROGRESS: '行程中', AWAITING_PAYMENT: '待支付', COMPLETED: '已完成',
  CANCELLED: '已取消', MATCH_FAILED: '匹配失败',
}
const modes = { SOLO: '独享', POOL: '拼车' }
const tripStatuses = { ASSIGNED: '已派车', IN_PROGRESS: '进行中', COMPLETED: '已完成', CANCELED: '已取消' }
const stopStatuses = { PENDING: '待到达', ARRIVED: '已到达', COMPLETED: '已完成' }
const errorLabels = {
  REFUND_NOT_ALLOWED: '订单未支付或已退款，请核对最新状态。',
  IDEMPOTENCY_CONFLICT: '该请求标识已对应另一笔操作，请核对输入和已有流水。',
  ACCOUNT_NOT_FOUND: '找不到该账户，请核对账户 ID。',
  FORBIDDEN: '当前账号没有执行这项操作的权限。',
}
const blankFilters = { cityId: '', status: '', mode: '', tripId: '', from: '', to: '' }
const filters = reactive({ ...blankFilters })
const cities = ref([])
const cityLoadFailed = ref(false)
const appliedFilters = ref({})
const rows = ref([])
const cursors = ref([undefined])
const nextCursor = ref()
const loading = ref(false)
const listError = ref('')
let listVersion = 0

const detailDialog = ref()
const detail = ref()
const selectedOrderId = ref('')
const detailLoading = ref(false)
const detailError = ref('')
let detailVersion = 0

const operationDialog = ref()
const operationMode = ref('grant')
const operationOrder = ref()
const form = reactive({ accountId: '', amount: '', reason: '' })
const submitting = ref(false)
const operationError = ref('')
const latestReceipt = ref()
const requestKeys = new Map()
const refundedOrders = ref(new Set())
const isRefund = computed(() => operationMode.value === 'refund')

const timeFormat = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hour12: false,
})
const wholeFormat = new Intl.NumberFormat('zh-CN')

function displayTime(value) {
  const date = new Date(value)
  return value && Number.isFinite(date.getTime()) ? timeFormat.format(date) : '—'
}

function money(cents) {
  if (!Number.isSafeInteger(cents)) return '—'
  const absolute = Math.abs(cents)
  const whole = Math.trunc(absolute / 100)
  return (cents < 0 ? '−' : '') + '¥' + wholeFormat.format(whole) + '.' +
    String(absolute % 100).padStart(2, '0')
}

function points(point) {
  return Number.isFinite(point?.latitude) && Number.isFinite(point?.longitude)
    ? point.latitude.toFixed(5) + ', ' + point.longitude.toFixed(5) : '—'
}

function placeAddress(place) {
  return [...new Set([place?.name, place?.address].filter(Boolean))].join(' · ')
}

function cityLabel(order) {
  return order.cityName || cities.value.find((city) => city.cityId === order.cityId)?.name || order.cityId || '—'
}

async function loadCities() {
  try {
    const items = []
    let cursor
    do {
      const page = await request('/api/operations/cities', { query: { cursor, limit: 100 } })
      items.push(...page.items)
      cursor = page.nextCursor
    } while (cursor)
    cities.value = items
  } catch {
    cityLoadFailed.value = true
  }
}

function describeError(error) {
  if (error instanceof ApiError) return errorLabels[error.code] || error.message
  return error?.message || '请求失败，请稍后重试。'
}

function orderPath(orderId) {
  return ordersPath + '/' + encodeURIComponent(orderId)
}

function refunded(order) {
  return Boolean(order?.refundedAt) || refundedOrders.value.has(order?.orderId)
}

function statusLabel(order) {
  return refunded(order) ? '已退款' : statuses[order.status] || order.status
}

function settlementAmount(order, field) {
  const amount = order.settlement?.[field]
  if (Number.isSafeInteger(amount)) return money(amount)
  return order.status === 'COMPLETED' ? '—' : '未入账'
}

function statusClass(order) {
  if (refunded(order)) return 'refunded'
  if (order.status === 'COMPLETED') return 'positive'
  if (['CANCELLED', 'MATCH_FAILED'].includes(order.status)) return 'inactive'
  if (order.status === 'AWAITING_PAYMENT') return 'pending'
  return 'active'
}

async function loadOrders(query = appliedFilters.value, history = cursors.value) {
  const version = ++listVersion
  loading.value = true
  listError.value = ''
  try {
    const data = await request(ordersPath, { query: { ...query, cursor: history.at(-1), limit: 8 } })
    if (version !== listVersion) return
    if (query.cityId && data.items.some((order) => order.cityId !== query.cityId)) {
      rows.value = []
      nextCursor.value = undefined
      cursors.value = [undefined]
      listError.value = '订单服务暂未返回符合所选城市的订单，请清除城市筛选后查询。'
      return
    }
    rows.value = data.items
    nextCursor.value = data.nextCursor
    appliedFilters.value = query
    cursors.value = history
  } catch (error) {
    if (version === listVersion) listError.value = describeError(error)
  } finally {
    if (version === listVersion) loading.value = false
  }
}

function applyFilters() {
  if (filters.from && filters.to && filters.from >= filters.to) {
    listError.value = '结束时间必须晚于开始时间。'
    return
  }
  const query = {
    cityId: filters.cityId.trim() || undefined,
    status: filters.status || undefined,
    mode: filters.mode || undefined,
    tripId: filters.tripId.trim() || undefined,
    from: filters.from ? new Date(filters.from).toISOString() : undefined,
    to: filters.to ? new Date(filters.to).toISOString() : undefined,
  }
  return loadOrders(query, [undefined])
}

function resetFilters() {
  Object.assign(filters, blankFilters)
  return loadOrders({}, [undefined])
}

async function loadDetail(orderId) {
  const version = ++detailVersion
  selectedOrderId.value = orderId
  detailLoading.value = true
  detailError.value = ''
  detail.value = undefined
  try {
    const data = await request(orderPath(orderId))
    if (version === detailVersion) detail.value = data
  } catch (error) {
    if (version === detailVersion) detailError.value = describeError(error)
  } finally {
    if (version === detailVersion) detailLoading.value = false
  }
}

function openDetail(orderId) {
  if (!detailDialog.value.open) detailDialog.value.showModal()
  return loadDetail(orderId)
}

function openOperation(mode, order) {
  operationMode.value = mode
  operationOrder.value = order
  Object.assign(form, { accountId: '', amount: '', reason: '' })
  operationError.value = ''
  operationDialog.value.showModal()
}

function closeOperation() {
  if (!submitting.value) operationDialog.value.close()
}

function amountInCents(value) {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value.trim())
  if (!match) return undefined
  const cents = Number(match[1] + (match[2] || '').padEnd(2, '0'))
  return Number.isSafeInteger(cents) && cents > 0 ? cents : undefined
}

function newRequestKey() {
  return globalThis.crypto.randomUUID?.() || Array.from(
    globalThis.crypto.getRandomValues(new Uint8Array(16)),
    (value) => value.toString(16).padStart(2, '0'),
  ).join('')
}

async function submitOperation() {
  if (submitting.value) return
  operationError.value = ''
  const reason = form.reason.trim()
  const refund = isRefund.value
  const orderId = operationOrder.value?.orderId
  const accountId = form.accountId.trim()
  const amountCents = amountInCents(form.amount)
  if (!reason) {
    operationError.value = '请填写操作原因。'
    return
  }
  if (!refund && (!accountId || amountCents === undefined)) {
    operationError.value = '请填写账户 ID 和大于零的金额，金额最多两位小数。'
    return
  }

  const path = refund ? orderPath(orderId) + '/refunds' : grantPath
  const body = refund ? { reason } : { accountId, amountCents, reason }
  const signature = JSON.stringify([path, body])
  const idempotencyKey = requestKeys.get(signature) || newRequestKey()
  requestKeys.set(signature, idempotencyKey)
  submitting.value = true
  try {
    latestReceipt.value = await request(path, { method: 'POST', body, idempotencyKey })
    requestKeys.delete(signature)
    if (refund) refundedOrders.value.add(orderId)
    operationDialog.value?.close()
    const updates = [loadOrders()]
    if (refund && detailDialog.value?.open && selectedOrderId.value === orderId) {
      updates.push(loadDetail(orderId))
    }
    await Promise.all(updates)
  } catch (error) {
    operationError.value = describeError(error)
    if (refund && error instanceof ApiError && error.code === 'REFUND_NOT_ALLOWED') {
      const updates = [loadOrders()]
      if (detailDialog.value?.open && selectedOrderId.value === orderId) updates.push(loadDetail(orderId))
      await Promise.all(updates)
    }
  } finally {
    submitting.value = false
  }
}

onMounted(() => {
  loadOrders()
  loadCities()
})
</script>

<template>
  <div class="orders-page">
    <header class="page-head">
      <div>
        <h1>订单与账务</h1>
        <p>查询行程订单、发放账户余额和办理退款</p>
      </div>
      <button class="btn primary" type="button" @click="openOperation('grant')">发放余额</button>
    </header>

    <div v-if="latestReceipt" class="notice success order-receipt" role="status">
      <strong>{{ latestReceipt.type === 'REFUND' ? '全额退款成功' : '余额发放成功' }}</strong>
      <span>流水 {{ latestReceipt.operationId }}</span>
      <span>到账账户 {{ latestReceipt.accountId }}</span>
      <span>{{ money(latestReceipt.amountCents) }}</span>
      <button class="btn secondary" type="button" aria-label="关闭成功提示" @click="latestReceipt = undefined">关闭</button>
    </div>

    <section class="panel order-filter-panel" aria-label="订单筛选">
      <form class="order-filter" @submit.prevent="applyFilters">
        <label class="field order-city-filter">运营城市
          <input v-if="cityLoadFailed" v-model.trim="filters.cityId" name="cityId" placeholder="输入城市 ID" />
          <select v-else v-model="filters.cityId" name="cityId">
            <option value="">全部城市</option>
            <option v-for="city in cities" :key="city.cityId" :value="city.cityId">{{ city.name }}</option>
          </select>
        </label>
        <label class="field">订单状态
          <select v-model="filters.status" name="status">
            <option value="">全部状态</option>
            <option v-for="(label, status) in statuses" :key="status" :value="status">{{ label }}</option>
          </select>
        </label>
        <label class="field">用车类型
          <select v-model="filters.mode" name="mode">
            <option value="">全部类型</option>
            <option value="SOLO">独享</option>
            <option value="POOL">拼车</option>
          </select>
        </label>
        <label class="field order-trip-filter">行程 ID
          <input v-model="filters.tripId" name="tripId" placeholder="输入行程 ID" />
        </label>
        <label class="field">更新起始时间
          <input v-model="filters.from" name="from" type="datetime-local" />
        </label>
        <label class="field">更新结束时间
          <input v-model="filters.to" name="to" type="datetime-local" />
        </label>
        <div class="actions">
          <button class="btn primary" type="submit" :disabled="loading">查询</button>
          <button class="btn secondary" type="button" :disabled="loading" @click="resetFilters">重置</button>
        </div>
      </form>
    </section>

    <section class="panel order-table-panel" aria-label="订单列表" :aria-busy="loading">
      <div class="order-section-head">
        <h2>订单列表</h2>
        <span class="muted">本页 {{ rows.length }} 笔</span>
      </div>
      <p v-if="listError" class="notice error order-list-error" role="alert">{{ listError }}</p>
      <p v-if="loading && !rows.length" class="empty" role="status">正在加载订单…</p>
      <p v-else-if="!rows.length" class="empty">暂无符合条件的订单</p>
      <div v-else class="table-scroll" role="region" aria-label="订单数据表格" tabindex="0">
        <table>
          <thead>
            <tr>
              <th scope="col">订单 ID</th><th scope="col">运营城市</th><th scope="col">用车类型</th><th scope="col">状态</th>
              <th scope="col">行程 ID</th><th scope="col">订单金额</th><th scope="col">司机净入账</th>
              <th scope="col">平台净收入</th><th scope="col">更新时间</th><th scope="col">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in rows" :key="row.orderId">
              <td class="order-id">{{ row.orderId }}</td>
              <td>{{ cityLabel(row) }}</td>
              <td>{{ modes[row.mode] || row.mode }}</td>
              <td><span class="status order-status" :data-tone="statusClass(row)">{{ statusLabel(row) }}</span></td>
              <td>{{ row.tripId || '—' }}</td>
              <td class="order-amount">{{ money(row.fareCents) }}</td>
              <td class="order-amount">{{ settlementAmount(row, 'driverNetCents') }}</td>
              <td class="order-amount">{{ settlementAmount(row, 'platformNetCents') }}</td>
              <td>{{ displayTime(row.updatedAt) }}</td>
              <td>
                <div class="actions">
                  <button class="btn secondary" type="button" @click="openDetail(row.orderId)">详情</button>
                  <button v-if="row.status === 'COMPLETED' && !refunded(row)" class="btn danger" type="button" @click="openOperation('refund', row)">退款</button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <footer v-if="rows.length || cursors.length > 1" class="pager order-pager">
        <button class="btn secondary" type="button" :disabled="cursors.length === 1 || loading" @click="loadOrders(appliedFilters, cursors.slice(0, -1))">上一页</button>
        <span aria-live="polite">第 {{ cursors.length }} 页</span>
        <button class="btn secondary" type="button" :disabled="!nextCursor || loading" @click="loadOrders(appliedFilters, [...cursors, nextCursor])">下一页</button>
      </footer>
    </section>

    <dialog ref="detailDialog" class="order-dialog order-detail-dialog" aria-labelledby="order-detail-title">
      <header class="order-dialog-head">
        <div>
          <h2 id="order-detail-title">订单详情</h2>
          <p class="muted">{{ selectedOrderId }}</p>
        </div>
        <button class="btn secondary" type="button" @click="detailDialog.close()">关闭</button>
      </header>
      <div class="order-dialog-body" :aria-busy="detailLoading">
        <p v-if="detailLoading" class="empty" role="status">正在加载订单详情…</p>
        <p v-else-if="detailError" class="notice error" role="alert">{{ detailError }}</p>
        <template v-else-if="detail">
          <dl class="order-summary">
            <div><dt>用车类型</dt><dd>{{ modes[detail.order.mode] || detail.order.mode }}</dd></div>
            <div><dt>订单状态</dt><dd><span class="status order-status" :data-tone="statusClass(detail.order)">{{ statusLabel(detail.order) }}</span></dd></div>
            <div><dt>订单金额</dt><dd>{{ money(detail.order.fareCents) }}</dd></div>
            <div><dt>司机净入账</dt><dd>{{ settlementAmount(detail.order, 'driverNetCents') }}</dd></div>
            <div><dt>平台净收入</dt><dd>{{ settlementAmount(detail.order, 'platformNetCents') }}</dd></div>
            <div v-if="Number.isInteger(detail.order.settlement?.commissionRateBps)">
              <dt>平台抽成比例</dt><dd>{{ detail.order.settlement.commissionRateBps / 100 }}%</dd>
            </div>
            <div><dt>座位数</dt><dd>{{ detail.order.seatCount }}</dd></div>
            <div><dt>运营城市</dt><dd>{{ cityLabel(detail.order) }}</dd></div>
            <div><dt>更新时间</dt><dd>{{ displayTime(detail.order.updatedAt) }}</dd></div>
            <div v-if="detail.order.cancelReason"><dt>取消原因</dt><dd>{{ detail.order.cancelReason }}</dd></div>
          </dl>
          <dl class="order-summary order-locations">
            <div>
              <dt>上车点</dt>
              <dd>{{ placeAddress(detail.order.pickupPlace) || '暂无地址' }}</dd>
              <dd v-if="detail.order.pickup" class="muted order-coordinates">{{ points(detail.order.pickup) }}</dd>
            </div>
            <div>
              <dt>下车点</dt>
              <dd>{{ placeAddress(detail.order.dropoffPlace) || '暂无地址' }}</dd>
              <dd v-if="detail.order.dropoff" class="muted order-coordinates">{{ points(detail.order.dropoff) }}</dd>
            </div>
          </dl>
          <p v-if="latestReceipt?.type === 'REFUND' && latestReceipt.orderId === detail.order.orderId" class="notice success order-detail-receipt" role="status">
            退款流水 {{ latestReceipt.operationId }} · {{ money(latestReceipt.amountCents) }}
          </p>
          <section v-if="detail.trip" class="order-trip">
            <h3>关联行程</h3>
            <p>{{ detail.trip.tripId }} <span class="muted">· 司机 {{ detail.trip.driverId }} · {{ tripStatuses[detail.trip.status] || detail.trip.status }}</span></p>
            <ol v-if="detail.trip.stops.length" class="order-stop-list">
              <li v-for="stop in detail.trip.stops" :key="stop.sequence">
                <span>{{ stop.type === 'PICKUP' ? '接客' : '送达' }} · {{ stop.orderId }}</span>
                <span class="muted">{{ placeAddress(stop.place) || points(stop.point) }} · {{ stopStatuses[stop.status] || stop.status }}</span>
              </li>
            </ol>
          </section>
          <section v-if="detail.relatedOrderIds.length" class="order-trip">
            <h3>同车拼车订单</h3>
            <div class="actions">
              <button v-for="id in detail.relatedOrderIds" :key="id" class="btn secondary" type="button" @click="loadDetail(id)">{{ id }}</button>
            </div>
          </section>
          <footer v-if="detail.order.status === 'COMPLETED' && !refunded(detail.order)" class="order-detail-actions">
            <button class="btn danger" type="button" @click="openOperation('refund', detail.order)">全额退款</button>
          </footer>
        </template>
      </div>
    </dialog>

    <dialog ref="operationDialog" class="order-dialog order-operation-dialog" aria-labelledby="order-operation-title" @cancel.prevent="closeOperation">
      <header class="order-dialog-head">
        <h2 id="order-operation-title">{{ isRefund ? '确认全额退款' : '发放余额' }}</h2>
        <button class="btn secondary" type="button" :disabled="submitting" @click="closeOperation">关闭</button>
      </header>
      <form class="order-dialog-body" @submit.prevent="submitOperation">
        <fieldset class="order-operation-form" :disabled="submitting">
          <template v-if="isRefund">
            <p class="order-refund-summary">订单 <strong>{{ operationOrder?.orderId }}</strong> 将按原支付方式全额退回 <strong>{{ money(operationOrder?.fareCents) }}</strong>。</p>
          </template>
          <template v-else>
            <label class="field">账户 ID
              <input v-model="form.accountId" required maxlength="128" placeholder="输入要发放余额的账户 ID" />
            </label>
            <p v-if="isDemo" class="muted order-demo-hint">演示账户可用 ACC-101、ACC-102、ACC-103。</p>
            <label class="field">发放金额（元）
              <input v-model="form.amount" inputmode="decimal" required maxlength="19" placeholder="例如 25.50" />
            </label>
          </template>
          <label class="field">{{ isRefund ? '退款原因' : '发放原因' }}
            <textarea v-model="form.reason" required maxlength="500" rows="3" :placeholder="isRefund ? '填写退款原因' : '填写发放余额的原因'"></textarea>
          </label>
          <p v-if="operationError" class="notice error" role="alert">{{ operationError }}</p>
          <div class="actions order-dialog-actions">
            <button class="btn secondary" type="button" @click="closeOperation">取消</button>
            <button class="btn" :class="isRefund ? 'danger' : 'primary'" type="submit">
              {{ submitting ? '正在提交…' : isRefund ? '确认退款' : '确认发放' }}
            </button>
          </div>
        </fieldset>
      </form>
    </dialog>
  </div>
</template>

<style scoped>
.orders-page { display: grid; gap: var(--panel-gap); }
.orders-page > .panel, .orders-page > .page-head { margin-bottom: 0; }
.orders-page > .page-head { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px 16px; }
.order-filter-panel { background: var(--subtle); }
.order-filter {
  display: grid;
  grid-template-columns: repeat(4, minmax(102px, 1fr)) repeat(2, minmax(158px, 1.35fr)) auto;
  align-items: end;
  gap: 10px;
}
.order-filter input, .order-filter select { width: 100%; min-width: 0; }
.order-filter .actions { flex-wrap: nowrap; }
.order-table-panel { overflow: hidden; }
.order-section-head, .order-dialog-head, .order-receipt {
  display: flex;
  gap: 14px;
  align-items: center;
  justify-content: space-between;
}
.order-section-head { padding: 2px 0 12px; }
.order-section-head h2, .order-dialog-head h2 { margin: 0; font-size: 1.125rem; }
.order-receipt { flex-wrap: wrap; justify-content: flex-start; }
.order-receipt button { margin-left: auto; }
.order-list-error { margin-inline: 20px; }
.order-table-panel table { width: 100%; min-width: 960px; }
.order-table-panel .actions { flex-wrap: nowrap; }
.order-id { font-weight: 600; }
.order-amount { font-variant-numeric: tabular-nums; }
.order-status { white-space: nowrap; }
.order-status[data-tone="positive"] { background: var(--status-success-bg); color: var(--status-success-text); }
.order-status[data-tone="pending"] { background: var(--status-warning-bg); color: var(--status-warning-text); }
.order-status[data-tone="inactive"] { background: #eef0f4; color: #475569; }
.order-status[data-tone="refunded"] { background: #f0edf7; color: #584b85; }
.order-status[data-tone="active"] { background: var(--accent-tint); color: var(--accent); }
.order-pager { justify-content: flex-end; }
.order-dialog {
  margin: auto;
  width: min(720px, calc(100% - 32px));
  max-height: calc(100% - 32px);
  padding: 0;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface);
}
.order-operation-dialog { width: min(470px, calc(100% - 32px)); }
.order-dialog-head { padding: 18px 22px; border-bottom: 1px solid #e5ebf0; }
.order-dialog-head p { margin: 4px 0 0; }
.order-dialog-body { padding: 20px 22px; }
.order-summary {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 13px;
  margin: 0;
}
.order-summary div { padding: 10px 12px; border-radius: var(--control-radius); background: var(--subtle); overflow-wrap: anywhere; }
.order-summary dt { color: var(--muted); font-size: .875rem; }
.order-summary dd { margin: 4px 0 0; font-weight: 600; }
.order-locations { grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr)); margin-top: 12px; }
.order-locations .order-coordinates { font-size: .875rem; font-weight: 400; }
.order-trip { margin-top: 20px; }
.order-trip h3 { margin: 0 0 8px; font-size: 1rem; }
.order-trip p { margin: 0 0 10px; }
.order-stop-list { display: grid; gap: 5px; padding-left: 25px; margin-bottom: 0; }
.order-stop-list li { padding: 4px 0; }
.order-stop-list li span { display: inline-block; min-width: 125px; }
.order-detail-actions, .order-dialog-actions { display: flex; justify-content: flex-end; margin-top: 14px; }
.order-operation-form { border: 0; padding: 0; margin: 0; min-width: 0; display: grid; gap: 14px; }
.order-operation-form textarea { resize: vertical; }
.order-demo-hint, .order-refund-summary, .order-operation-form .notice { margin: 0; }
@media (max-width: 1240px) {
  .order-filter { grid-template-columns: repeat(3, minmax(130px, 1fr)); }
}
@media (max-width: 680px) {
  .order-filter { grid-template-columns: repeat(2, minmax(110px, 1fr)); }
  .order-city-filter, .order-trip-filter, .order-filter .actions { grid-column: 1 / -1; }
  .order-summary { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 375px) {
  .order-filter { grid-template-columns: 1fr; }
}
</style>
