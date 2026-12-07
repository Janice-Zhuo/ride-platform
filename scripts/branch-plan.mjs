import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

const cases = new Map(Object.entries({
  'docs/api-contracts': '核对 App、后台和后端对路由、权限、请求响应、错误码及幂等键的约定。',
  'ci/fix-api-acceptance-gate': '验证 HTTP 契约与验收测试失败时阻止合并。',
  'test/api-acceptance-audit': '验证 30 个审计验收测试进入 CI，夹具或接口失败时阻止合并。',
  'ci/merge-checks': '验证任一检查失败时 Merge gate 失败，全部成功时通过。',
  'feat/gateway-routing': '验证已注册服务可转发，无权限请求被拒绝，下游不可用时返回明确错误。',
  'feat/identity-email-auth': '验证正确验证码登录、过期与重复使用被拒绝、发送限频及角色权限。',
  'feat/fleet-driver-review': '验证资料退回后可重提，审核通过前无法接单。',
  'feat/fleet-vehicle-binding': '验证车辆绑定与解绑，同一车辆不可同时绑定两名司机。',
  'feat/fleet-availability-location': '验证未满足出车条件无法上线，下线后退出派单候选并停止持续上报。',
  'feat/ops-city-pricing': '验证开城开关，按城市与车型读取计价规则，并拒绝非法价格。',
  'feat/ops-user-guide': '验证草稿、发布和下架后在乘客端的可见性。',
  'feat/ride-map-quote': '验证起终点路线、独享和拼车报价，以及地图超时的错误响应。',
  'feat/ride-solo-dispatch': '验证拒单后换司机、匹配超时、乘客取消和并发接单唯一性。',
  'feat/ride-trip-state': '验证接驾至送达的合法状态转换、拒绝跳步和越权查询。',
  'feat/ride-carpool': '验证两单上限、绕路限制、停靠点顺序和一人取消后另一单继续。',
  'feat/wallet-admin-grant': '验证管理员发额成功、普通用户被拒，以及相同幂等键不重复入账。',
  'feat/wallet-payment-refund': '验证扣款入账、余额不足、重复支付、退款冲正与账本一致性。',
  'feat/realtime-kafka-sse': '验证事件投递、重复消息去重、只推送所属订单，以及断线重连状态恢复。',
  'feat/ops-audit': '核对审核、发额、退款和异常处理的操作者、时间、对象与操作结果。',
  'feat/app-account-role': '验证邮箱登录、角色入口、资料更新和未审核司机的限制。',
  'feat/app-passenger-ride': '验证选点、报价、独享下单、行程跟踪和订单详情。',
  'feat/app-driver-workbench': '验证资质提交、上下线、接驾操作、位置与收入显示。',
  'feat/app-carpool': '验证拼车报价、等待、停靠点更新和取消后的界面状态。',
  'feat/app-wallet': '验证支付、余额不足提示、重试和流水刷新。',
  'feat/admin-shell': '验证登录、权限菜单和未登录路由跳转。',
  'feat/admin-fleet': '验证审核、车辆编辑和绑定结果在界面正确显示。',
  'feat/admin-orders-wallet': '验证查单、拼车订单关联、发额和退款表单及结果反馈。',
  'feat/admin-city-guide': '验证开城配置、计价表单、指南发布和日志查询。',
  'infra/local-compose': '验证开发容器、健康检查、数据库初始化和种子数据。',
  'infra/mysql-ha': '分别停掉两组写主，验证自动接管、旧主写入隔离和资金流水核对。',
  'infra/redis-sentinel': '停掉 Redis 主节点，验证 Sentinel 提升副本及应用重连。',
  'infra/kafka-cluster': '验证三节点副本、单节点故障下的消息收发和消费幂等。',
  'infra/nacos-gateway': '验证服务注册、发现、配置读取及多实例路由。',
  'test/e2e-load-failover': '走通独享与拼车闭环，验证 2000 人在线、SSE、定位和组件故障恢复。',
}))

export function plannedBranches() {
  return Array.from(cases.keys())
}

export function acceptanceCase(branch) {
  if (!cases.has(branch)) throw new Error('分支未登记，请核对名称或先更新分支清单。')
  return cases.get(branch)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [option, ...rest] = process.argv.slice(2)
  if (option === '--list' && rest.length === 0) {
    console.log(plannedBranches().join('\n'))
  } else if (option && rest.length === 0) {
    try {
      console.log(acceptanceCase(option))
    } catch (error) {
      console.error(error.message)
      process.exitCode = 1
    }
  } else {
    console.error('用法：node scripts/branch-plan.mjs --list 或 node scripts/branch-plan.mjs <分支名>')
    process.exitCode = 1
  }
}
