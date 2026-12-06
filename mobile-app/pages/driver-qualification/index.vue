<script setup>
import { computed, nextTick, reactive, ref } from 'vue'
import { onBackPress, onShow, onUnload } from '@dcloudio/uni-app'
import { getDemoDriverApplication, getDemoSession, submitDemoDriverApplication, switchDemoRole } from '../../services/demo-auth.js'
import { demoOrder, isTripInProgress } from '../../services/demo-ride.js'

const session = ref(null)
const application = ref(null)
const panel = ref('overview')
const picking = ref('')
const saving = ref(false)
const error = ref('')
const draft = reactive({ realName: '', licenseNumber: '', identityImageUrl: '', licenseImageUrl: '' })
const newPhotos = new Set()
const photoFields = [
  { key: 'identityImageUrl', name: '身份证照片', hint: '拍摄印有姓名和证件照的一面' },
  { key: 'licenseImageUrl', name: '驾驶证照片', hint: '拍摄驾驶证主页，确保内容清晰' },
]
let draftStarted = false
let disposed = false

const status = computed(() => application.value?.status)
const isDriver = computed(() => session.value?.activeRole === 'driver')
const title = computed(() => ({ overview: '司机资质', form: '填写申请', progress: '审核进度' })[panel.value])
const intro = computed(() => ({
  PENDING: { title: '申请已受理', copy: '资料已保存，可查看当前审核状态。', action: '查看审核进度' },
  REJECTED: { title: '申请需要补充', copy: '请查看审核意见，修改后重新提交。', action: '修改申请资料' },
  APPROVED: { title: '具备接单资质', copy: '进入司机端，查看接单与接送任务。', action: isDriver.value ? '进入司机端' : '切换到司机' },
})[status.value] ?? { title: '成为网约车司机', copy: '提交身份和驾驶资料，审核通过后即可进入司机端。', action: '开始申请' })
const reviewLabel = computed(() => ({ PENDING: '审核中', REJECTED: '已退回', APPROVED: '已通过' })[status.value] ?? '尚未提交')
const reviewCopy = computed(() => ({
  PENDING: '本次申请资料已保存在当前设备，等待审核。',
  REJECTED: '按下方审核意见修改资料后重新提交。',
  APPROVED: '你的司机资质已通过，可以进入司机端。',
})[status.value] ?? '提交申请后，你可以在这里查看审核结果。')
const submittedAt = computed(() => {
  if (!application.value?.submittedAt) return ''
  const date = new Date(application.value.submittedAt)
  const pad = (value) => String(value).padStart(2, '0')
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) +
    ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes())
})

function load() {
  const current = getDemoSession()
  if (session.value?.email !== current?.email) {
    discardDraft()
    application.value = null
    panel.value = 'overview'
    error.value = ''
  }
  session.value = current
  if (!current) {
    uni.reLaunch({ url: '/pages/login/index' })
    return
  }
  try {
    application.value = getDemoDriverApplication()
  } catch (cause) {
    error.value = cause.message || '暂时无法查询申请状态'
  }
}

function showPanel(next) {
  panel.value = next
  error.value = ''
  nextTick(() => uni.pageScrollTo({ scrollTop: 0, duration: 0 }))
}

function goBack() {
  if (panel.value !== 'overview') {
    showPanel('overview')
    return
  }
  uni.navigateBack({ fail: () => uni.switchTab({ url: '/pages/profile/index' }) })
}

function openForm() {
  if (status.value === 'PENDING' || status.value === 'APPROVED') {
    showPanel('progress')
    return
  }
  if (!draftStarted) {
    for (const key of Object.keys(draft)) draft[key] = application.value?.[key] ?? ''
    draftStarted = true
  }
  showPanel('form')
}

function enterDriver() {
  try {
    if (!isDriver.value) switchDemoRole('driver', false)
    uni.redirectTo({
      url: '/pages/driver-workbench/index',
      fail: () => uni.switchTab({ url: '/pages/index/index' }),
    })
  } catch (cause) {
    error.value = cause.message || '暂时无法进入司机端'
  }
}

function primaryAction() {
  if (status.value === 'APPROVED') enterDriver()
  else openForm()
}

function switchToPassenger() {
  try {
    const busy = isTripInProgress(demoOrder.value) && demoOrder.value.status !== 'waiting'
    switchDemoRole('passenger', busy)
    uni.switchTab({ url: '/pages/index/index' })
  } catch (cause) {
    error.value = cause.message || '暂时无法切换到乘客'
  }
}

function openMaterials() {
  uni.pageScrollTo({ selector: '#application-materials', offsetTop: -68, duration: 200 })
}

function savedPhoto(result) {
  const tempPath = result.tempFilePaths[0]
  // #ifdef H5
  const candidate = result.tempFiles[0]
  return (candidate instanceof Blob ? Promise.resolve(candidate) : fetch(tempPath).then((response) => response.blob()))
    .then((file) => {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
        throw new Error('请选择 JPG、PNG 或 WebP 照片')
      }
      if (file.size > 1024 * 1024) throw new Error('请选择小于 1 MB 的照片')
      return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result)
        reader.onerror = () => reject(new Error('照片无法读取，请重新选择'))
        reader.readAsDataURL(file)
      })
    })
  // #endif
  // #ifndef H5
  return new Promise((resolve, reject) => uni.saveFile({
    tempFilePath: tempPath,
    success: ({ savedFilePath }) => resolve(savedFilePath),
    fail: () => reject(new Error('照片无法保存，请重新选择')),
  }))
  // #endif
}

function removeLocalPhoto(path) {
  // #ifndef H5
  if (path && !path.startsWith('data:')) uni.removeSavedFile({ filePath: path })
  // #endif
}

function discardDraft() {
  newPhotos.forEach(removeLocalPhoto)
  newPhotos.clear()
  for (const key of Object.keys(draft)) draft[key] = ''
  draftStarted = false
}

async function choosePhoto(key) {
  if (picking.value || saving.value || !session.value) return
  const owner = session.value.email
  picking.value = key
  error.value = ''
  try {
    const result = await new Promise((resolve, reject) => uni.chooseImage({
      count: 1, sourceType: ['album'], sizeType: ['compressed'], success: resolve, fail: reject,
    }))
    const photo = await savedPhoto(result)
    if (disposed || owner !== getDemoSession()?.email) {
      removeLocalPhoto(photo)
      return
    }
    if (newPhotos.delete(draft[key])) removeLocalPhoto(draft[key])
    newPhotos.add(photo)
    draft[key] = photo
  } catch (cause) {
    if (!disposed && owner === session.value?.email && !cause.errMsg?.includes('cancel')) error.value = cause.message || '暂时无法添加照片，请重试'
  } finally {
    picking.value = ''
  }
}

function submit() {
  if (saving.value || picking.value) return
  saving.value = true
  error.value = ''
  try {
    const previous = application.value
    const result = submitDemoDriverApplication(draft, session.value?.email)
    application.value = result
    newPhotos.clear()
    for (const { key } of photoFields) {
      if (previous?.[key] && previous[key] !== result[key]) removeLocalPhoto(previous[key])
    }
    showPanel('progress')
  } catch (cause) {
    error.value = cause.message || '申请保存失败，请重试'
  } finally {
    saving.value = false
  }
}

onShow(load)
onBackPress(({ from }) => {
  if (from === 'navigateBack' || panel.value === 'overview') return false
  showPanel('overview')
  return true
})
onUnload(() => {
  disposed = true
  discardDraft()
})
</script>

<template>
  <view class="qualification">
    <view class="qualification-header">
      <button class="back-button" aria-label="返回" @click="goBack"><view class="chevron back-chevron" aria-hidden="true" /></button>
      <text class="header-title" role="heading" aria-level="1">{{ title }}</text>
      <view />
    </view>

    <view v-if="session" class="qualification-content">
      <template v-if="panel === 'overview'">
        <view class="recruit-card">
          <view class="recruit-visual">
            <image src="/static/driver/recruitment.webp" class="recruit-photo" mode="widthFix" aria-hidden="true" />
            <view class="recruit-copy">
              <view class="hero-location"><view class="city-dot" aria-hidden="true" /><text>西安 · 长安出行</text></view>
              <text class="recruit-title" role="heading" aria-level="2">{{ intro.title }}</text>
              <text class="recruit-description">{{ intro.copy }}</text>
            </view>
          </view>
          <view class="recruit-actions">
            <button class="primary-button qualification-primary" @click="primaryAction"><text>{{ intro.action }}</text><view class="chevron" aria-hidden="true" /></button>
            <button v-if="isDriver" class="plain-button passenger-switch" @click="switchToPassenger"><text>切换到乘客</text></button>
          </view>
        </view>

        <view class="application-shortcuts">
          <button class="shortcut materials-shortcut" @click="openMaterials">
            <image src="/static/booking-icons/guide.png" mode="aspectFit" aria-hidden="true" />
            <view><text class="shortcut-title">申请材料</text><text class="shortcut-info">身份证、驾驶证</text></view>
            <view class="chevron" aria-hidden="true" />
          </button>
          <button class="shortcut progress-shortcut" @click="showPanel('progress')">
            <image src="/static/booking-icons/clock.png" mode="aspectFit" aria-hidden="true" />
            <view><text class="shortcut-title">审核进度</text><text class="shortcut-info">{{ reviewLabel }}</text></view>
            <view class="chevron" aria-hidden="true" />
          </button>
        </view>

        <view id="application-materials" class="materials">
          <text class="section-title" role="heading" aria-level="2">申请前，请准备</text>
          <view class="material-list">
            <view v-for="item in photoFields" :key="item.key" class="material-row">
              <view class="document-icon" aria-hidden="true"><view /><view /></view>
              <view><text class="material-name">{{ item.name }}</text><text class="material-hint">{{ item.hint }}</text></view>
            </view>
          </view>
        </view>
        <text v-if="error" class="error-message" role="alert">{{ error }}</text>
      </template>

      <template v-else-if="panel === 'form'">
        <view class="form-section">
          <text class="section-title" role="heading" aria-level="2">填写驾驶员信息</text>
          <text class="subcopy">姓名与驾驶证上的信息一致。</text>
          <view class="field-list">
            <label class="form-field"><text>真实姓名</text><input v-model="draft.realName" aria-label="真实姓名" maxlength="32" placeholder="请输入真实姓名" /></label>
            <label class="form-field"><text>驾驶证号码</text><input v-model="draft.licenseNumber" aria-label="驾驶证号码" maxlength="32" placeholder="请输入驾驶证号码" /></label>
          </view>
        </view>
        <view class="form-section photos">
          <text class="section-title" role="heading" aria-level="2">添加证件照片</text>
          <button v-for="item in photoFields" :key="item.key" class="photo-button"
            :aria-label="(draft[item.key] ? '更换' : '添加') + item.name" :disabled="Boolean(picking) || saving" @click="choosePhoto(item.key)">
            <image v-if="draft[item.key]" :src="draft[item.key]" mode="aspectFill" class="photo-thumbnail" />
            <view v-else class="photo-icon" aria-hidden="true">+</view>
            <view class="photo-copy"><text class="material-name">{{ item.name }}</text><text class="material-hint">{{ item.hint }}</text></view>
            <text class="photo-action">{{ picking === item.key ? '处理中' : draft[item.key] ? '更换' : '添加' }}</text>
          </button>
        </view>
        <text v-if="error" class="error-message" role="alert">{{ error }}</text>
        <view class="form-actions">
          <text class="subcopy">资料和照片保存在当前设备。</text>
          <button class="primary-button submit-application" :disabled="saving || Boolean(picking)" @click="submit"><text>{{ saving ? '正在保存…' : '提交申请' }}</text></button>
        </view>
      </template>

      <template v-else>
        <view class="review-card">
          <text class="review-label" :class="status?.toLowerCase()" role="heading" aria-level="2">{{ reviewLabel }}</text>
          <text class="review-copy">{{ reviewCopy }}</text>
          <view v-if="submittedAt" class="review-row"><text>提交时间</text><text>{{ submittedAt }}</text></view>
          <view v-if="status === 'REJECTED'" class="review-feedback">
            <text class="material-name">审核意见</text>
            <text>{{ application.reason || '请确认姓名、驾驶证号码和证件照片清晰一致。' }}</text>
          </view>
        </view>
        <text v-if="error" class="error-message" role="alert">{{ error }}</text>
        <button v-if="status !== 'PENDING'" class="primary-button progress-primary" @click="primaryAction"><text>{{ intro.action }}</text></button>
        <button v-else class="plain-button progress-return" @click="goBack"><text>返回司机资质</text></button>
      </template>
    </view>
  </view>
</template>

<style scoped>
.qualification { min-height: 100vh; background: var(--ride-background); color: var(--ride-ink); font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif; }
.qualification view, .qualification button, .qualification input { box-sizing: border-box; }
.qualification button { margin: 0; border: 0; font: inherit; line-height: 1.35; }
.qualification button::after { border: 0; }
.qualification button:focus-visible, .qualification input:focus-visible { outline: 2px solid var(--ride-primary); outline-offset: 2px; }
.qualification button[disabled] { opacity: .65; }
.qualification-header { position: sticky; z-index: 3; top: 0; display: grid; grid-template-columns: 48px 1fr 48px; align-items: center; min-height: 54px; padding: var(--status-bar-height, 0px) 12px 0; background: var(--ride-surface); border-bottom: 1px solid var(--ride-line); }
.header-title { text-align: center; font-size: 17px; font-weight: 700; }
.qualification .back-button { display: grid; place-items: center; width: 44px; height: 48px; padding: 0; background: transparent; color: var(--ride-ink); }
.chevron { flex: 0 0 auto; width: 7px; height: 7px; border: solid currentColor; border-width: 1.5px 1.5px 0 0; transform: rotate(45deg); }
.back-chevron { width: 9px; height: 9px; margin-left: 4px; transform: rotate(-135deg); border-width: 2px 2px 0 0; }
.qualification-content { width: min(100%, 550px); margin: auto; padding: 14px 14px calc(20px + env(safe-area-inset-bottom, 0px)); }
.recruit-card { overflow: hidden; border-radius: 19px; background: #e0ebff; }
.recruit-visual { position: relative; isolation: isolate; height: 287px; overflow: hidden; background: #dbe8ff; }
.recruit-photo { position: absolute; width: 100%; left: 0; bottom: -4%; z-index: -2; }
.recruit-visual::after { position: absolute; inset: 0; z-index: -1; content: ''; background: linear-gradient(180deg, #e6efff 0%, #e6efff 18%, #e6efff72 36%, transparent 57%); }
.recruit-copy { padding: 18px 18px 0; }
.hero-location { display: flex; align-items: center; gap: 6px; color: #29437a; font-size: 12px; font-weight: 650; }
.city-dot { flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--ride-primary); }
.recruit-title { display: block; margin-top: 8px; color: #152645; font-size: 30px; line-height: 1.2; font-weight: 790; letter-spacing: -.03em; }
.recruit-description { display: block; margin-top: 8px; color: #304568; font-size: 13px; line-height: 1.5; }
.recruit-actions { padding: 12px; background: #e0ebff; }
.qualification .primary-button { display: flex; width: 100%; min-height: 46px; align-items: center; justify-content: center; gap: 10px; padding: 9px 14px; border-radius: 13px; color: var(--ride-on-primary); background: var(--ride-primary); font-size: 15px; font-weight: 720; }
.qualification .primary-button:active { background: var(--ride-primary-strong); }
.qualification-primary { position: relative; }
.qualification-primary .chevron { position: absolute; right: 18px; }
.qualification .plain-button { display: flex; width: 100%; min-height: 42px; align-items: center; justify-content: center; padding: 6px 10px; background: transparent; color: var(--ride-primary-strong); font-size: 13px; }
.application-shortcuts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin: 12px 0 18px; }
.qualification .shortcut { display: flex; width: 100%; min-width: 0; min-height: 72px; align-items: center; gap: 8px; padding: 9px; border-radius: 13px; background: #e8edfc; color: #273967; text-align: left; }
.qualification .progress-shortcut { background: #e6edf1; color: #2c454f; }
.shortcut image { flex: 0 0 21px; width: 21px; height: 21px; }
.shortcut .chevron { margin-left: auto; }
.shortcut-title, .shortcut-info { display: block; }
.shortcut-title { font-size: 14px; font-weight: 730; }
.shortcut-info { margin-top: 3px; color: var(--ride-muted); font-size: 11px; }
.materials { scroll-margin-top: 68px; }
.section-title { display: block; margin: 0 0 8px; font-size: 17px; font-weight: 730; line-height: 1.35; }
.material-list, .field-list, .review-card { border: 1px solid var(--ride-line); border-radius: 14px; background: var(--ride-surface); }
.material-row { display: flex; align-items: center; gap: 10px; min-height: 59px; padding: 10px 13px; }
.material-row + .material-row { border-top: 1px solid var(--ride-line); }
.document-icon { display: flex; flex: 0 0 20px; width: 20px; height: 16px; flex-direction: column; justify-content: center; gap: 3px; padding: 3px; color: var(--ride-primary-strong); border: 1.5px solid currentColor; border-radius: 4px; }
.document-icon > view { width: 8px; height: 1.5px; background: currentColor; }
.document-icon > view:nth-child(2) { width: 5px; }
.material-name, .material-hint { display: block; }
.material-name { font-size: 14px; font-weight: 680; }
.material-hint { margin-top: 4px; color: var(--ride-muted); font-size: 12px; line-height: 1.4; }
.subcopy, .review-copy { display: block; margin: 0 0 10px; color: var(--ride-muted); font-size: 13px; line-height: 1.55; }
.form-field { display: block; padding: 12px 14px; font-size: 13px; font-weight: 650; }
.form-field + .form-field { border-top: 1px solid var(--ride-line); }
.form-field input { width: 100%; min-height: 34px; margin-top: 3px; padding: 5px 0; font-size: 15px; font-weight: 400; }
.photos { margin: 17px 0 12px; }
.qualification .photo-button { display: flex; gap: 10px; width: 100%; min-height: 67px; align-items: center; padding: 8px 10px; border: 1px solid var(--ride-line); border-radius: 12px; background: var(--ride-surface); color: var(--ride-ink); text-align: left; }
.qualification .photo-button + .photo-button { margin-top: 7px; }
.photo-thumbnail, .photo-icon { flex: 0 0 42px; width: 42px; height: 42px; border-radius: 8px; }
.photo-icon { display: grid; place-items: center; color: var(--ride-primary-strong); background: var(--ride-soft); font-size: 23px; line-height: 1; }
.photo-copy { flex: 1; min-width: 0; }
.photo-action { flex: none; color: var(--ride-primary-strong); font-size: 13px; }
.form-actions { margin-top: 10px; }
.error-message { display: block; margin: 10px 0; color: #a13232; font-size: 13px; line-height: 1.5; }
.review-card { padding: 18px 15px 14px; }
.review-label { display: block; margin-bottom: 7px; font-size: 22px; font-weight: 750; }
.review-label.pending { color: var(--ride-primary-strong); }
.review-label.rejected { color: #954929; }
.review-label.approved { color: #186a52; }
.review-row { display: flex; justify-content: space-between; gap: 8px; padding-top: 11px; border-top: 1px solid var(--ride-line); font-size: 13px; }
.review-feedback { display: grid; gap: 6px; margin-top: 12px; padding: 12px; border-radius: 8px; background: #fbefe7; color: #77452c; font-size: 13px; line-height: 1.5; }
.qualification .progress-primary, .qualification .progress-return { margin-top: 12px; }
@media (max-width: 350px) {
  .recruit-visual { height: 248px; }
  .recruit-copy { padding-inline: 15px; }
  .recruit-title { font-size: 27px; }
  .shortcut { gap: 6px; }
  .shortcut image { flex-basis: 18px; width: 18px; height: 18px; }
}
@media (min-width: 480px) { .recruit-visual { height: 330px; } }
</style>