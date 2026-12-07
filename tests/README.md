# 接口测试分工

接口编号对应 [分支接口契约](../docs/branch-interfaces.md)。接口提供方维护接口验收，调用方维护请求组装、错误处理和 UI 行为测试。单元测试与接口验收随功能分支提交。集成测试放在 `test/e2e-load-failover` 负责的目录，可在各条链路具备条件时分别接入。

## 并行开发阶段

在仓库根目录运行 `mvn -f backend/pom.xml test` 执行后端模块测试。只验证当前分支负责的模块时，例如行程模块，可运行 `mvn -f backend/pom.xml -pl ride -am test`。接口验收测试随对应模块提交，使用真实入口与业务逻辑，用契约替身处理跨模块调用，并通过夹具初始化测试状态。下表列出需要补齐和核对的验收场景。

PR 的 Independent backend tests 与前端检查进入 Merge gate。跨服务 HTTP 套件与网关跨服务冒烟测试在本阶段暂停执行。当 CI 能稳定启动真实依赖、初始化测试数据并重复通过套件后，恢复跨服务作业并接入 Merge gate。恢复前可在准备好的环境中运行 `python3 scripts/run-api-contracts.py`。

## 分支验收清单

| 分支 | 层级与范围 | 最少验收场景 |
| --- | --- | --- |
| docs/api-contracts | 契约校验 | 核对编号唯一、提供方与消费方均存在；可用的 OpenAPI 路径、方法、参数和响应与评审文档一致 |
| ci/merge-checks | CI 工作流验收 | 后端或前端失败时 Merge gate 失败，两项都成功时通过。静态分析在 PR 中独立报告结果 |
| feat/gateway-routing | 网关组件验收 GW1–GW2 | 透传认证和幂等头；保留业务状态及 SSE 流；未知路径 404；内网路径不转发；无下游 503；超时 504 |
| feat/identity-email-auth | 单元 ID6；HTTP ID1–ID5 | 邮件以测试替身捕获验证码；正确登录、错码、超期、同码重试、发送限频、注销后令牌失效；修改资料不能改角色 |
| feat/fleet-driver-review | 单元状态机；HTTP FR1–FR4 | 待审重复请求冲突；退回必须有理由；退回可重提；旧申请不可覆盖新申请；审核前不能上线 |
| feat/fleet-vehicle-binding | HTTP FV1–FV4；约束并发测试 | 车牌重复拒绝；绑定同一对幂等；另一司机抢绑失败；错配解绑不破坏原关系；正常解绑后可换绑。FV3–FV4 已有脚本 |
| feat/fleet-availability-location | HTTP FA1–FA4；消息 FA5 | 未审核或无车不可上线；下线拒绝上报；旧位置不覆盖新位置；查询只返回合格候选；忙闲乱序事件只能应用更新版本。FA4 已有脚本 |
| feat/ops-city-pricing | 单元计价参数；HTTP OP1–OP5 | 开城才可读取计价；关闭后从 App 列表移除；按车型查询；更新版本后可读；负金额与非法折扣拒绝 |
| feat/ops-user-guide | HTTP OG1–OG4 | 草稿对乘客不可见；按全局和城市检查发布可见性；下架后详情不可读；发布中修改被拒绝 |
| feat/ride-map-quote | 单元地图适配器 MQ3；HTTP MQ1–MQ2 | 搜索返回可用坐标；报价覆盖 SOLO/POOL 并保留计价版本；地图超时为 504；非法坐标为 400 |
| feat/ride-solo-dispatch | 单元 RD6；HTTP RD1–RD5 | 外人报价拒绝；报价过期；重复下单幂等；拒单后切换；匹配超时；两司机并发只有一个接单成功 |
| feat/ride-trip-state | 单元状态机；HTTP RT1–RT4 | 逐步接驾至送达；跳步或乱序 409；乘客和司机越权读取 403；管理端正确关联拼车订单 |
| feat/ride-carpool | 单元 CP1；模块验收 CP2；复用 CP3 公开入口 | 两单上限、座位、绕路、候车与停靠点顺序；版本冲突；取消其中一单后另一单继续 |
| feat/wallet-admin-grant | HTTP WA1；事务测试 | 普通账号 403；相同键相同输入仅加额一次、异参 409；加额、流水和审计事件一致 |
| feat/wallet-payment-refund | HTTP WP1–WP4；事务测试 | 余额不足不改账；并发支付仅扣一次；已支付可退款；重复退款无二次冲正；收入不泄漏他人流水 |
| feat/realtime-kafka-sse | 消息 RE1–RE2；HTTP/SSE RE3–RE4 | 重复事件只处理一次；授权只看关联订单；断线可重放；游标过期触发重新查询；下线位置不分发 |
| feat/ops-audit | 消息 AU1；HTTP AU2–AU4 | 时间和操作者来自服务；事件去重；查询不含证件凭据；异常只处置一次且产生审计事件 |
| feat/app-account-role | 客户端单元；UI ID1–ID5、FR2 | 手机端正确发送角色和字符串验证码；角色进正确页面；未审核司机不能进入上线操作 |
| feat/app-passenger-ride | 客户端单元；UI OP1、OG4、MQ1–MQ2、RD1–RD2、RT1–RT2、RE4 | 拾取坐标到报价传参一致；独享下单和取消；SSE 断线后刷新详情 |
| feat/app-driver-workbench | 客户端单元；UI FR1–FR2、FA1–FA3、RD3–RD5、RT1–RT3、WP4、RE4 | 上下线控制位置上报；接受、拒绝和接驾操作发送正确 ID；收入页面处理空结果 |
| feat/app-carpool | UI CP3 | 拼车模式传给报价；等待页更新停靠点；取消后正确退出当前订单 |
| feat/app-wallet | 客户端单元；UI WP1–WP2 | 重试复用同一个幂等键；余额不足不显示成功；成功刷新两类读模型 |
| feat/admin-shell | 客户端单元；UI ID1–ID3、ID5 | 登录角色为 ADMIN；按权限显示菜单；未登录重定向；退出清理会话 |
| feat/admin-fleet | UI FR3–FR4、FV1–FV4 | 提交退回理由；车辆编辑保留类型和座位；绑定冲突提示以及解绑后列表刷新 |
| feat/admin-orders-wallet | UI RT4、WA1、WP3 | 拼车关联可查看；金额以分发送；幂等键稳定；退款结果正确刷新 |
| feat/admin-city-guide | UI OP1–OP3、OP5、OG1–OG3、AU2–AU4 | 切换开城、计价表单校验、指南发布下架、审计筛选、异常处置刷新 |
| infra/local-compose | 环境验收 | 启动后健康检查通过；首次初始化两库；种子可供接口用例复用；重启数据保留 |
| infra/mysql-ha | 故障演练 | 两个写组分别切主；旧主不能继续写；资金流水与订单一致 |
| infra/redis-sentinel | 故障演练 | 主节点故障后服务发现新主，恢复读写，离线和验证码 TTL 保持约定 |
| infra/kafka-cluster | 故障演练 | 停一节点仍可收发；恢复后重复投递保持幂等 |
| infra/nacos-gateway | 环境验收 | 两实例均可被发现；摘除一实例后继续路由；配置可按服务名读取 |
| test/e2e-load-failover | 跨模块系统验收 | 执行下面的跨服务链路，另跑 2000 在线与故障恢复场景 |

## 最终集成测试

- **独享链路**：登录 → 司机审核、绑车并上线 → 乘客报价下单 → 车队候选与司机接单 → SSE 到达 → 接驾、送达 → 支付、查流水 → 管理员退款并查审计。
- **拼车链路**：两笔订单共享行程 → 两个账号分别收到授权更新 → 一单取消 → 另一单按更新后的停靠点完成并结算。以越权订阅作为反例。
- **系统演练**：在隔离环境验证在线与定位负载、SSE 重连，以及 MySQL／Redis／Kafka 的逐项故障恢复。记录延迟、成功率、重复事件和账本一致性。

## 已有可执行用例

- 订单转换、拼车边界：[RideRulesTest.java](../backend/ride/src/test/java/edu/nwpu/ride/ride/domain/RideRulesTest.java)。
- 车队 HTTP：[车辆绑定与解绑](contract/fleet-vehicle-binding.test.mjs)、[派单候选](contract/fleet-dispatch-candidates.test.mjs)。运行命令和候选种子见 [项目 README](../README.md)。绑定套件需要 `CONTRACT_BASE_URL`、`CONTRACT_ADMIN_TOKEN`、`CONTRACT_DRIVER_A_ID`、`CONTRACT_DRIVER_B_ID`、`CONTRACT_VEHICLE_ID`，以及一辆初始未绑定的专用测试车。
- 网关冒烟检查[网关转发到 ride-service](../scripts/check-gateway.sh)。[CI 工作流](../.github/workflows/ci.yml)另外运行[跨服务 JUnit 契约](../backend/contract-tests/README.md)、车队 Failsafe 集成测试和上述 Node.js 用例。各组执行结果可在 PR 的 `HTTP API contracts` 检查中查看。

分支验收清单也列出了待实现的场景。接口验收应使用测试环境中的实际提供方；前端分支可复用契约响应做组件测试。用例缺少服务或种子数据时应明确报告所缺前置条件。

专项审计验收已按模块扩展为 8 个测试文件、30 个顶层测试，对应 YS-01～YS-27。[运行说明和场景映射](acceptance/audit-run.md)列出服务地址、账号、种子、组件适配器与实际验证结果。每次重跑前恢复隔离数据，在仓库根目录运行 `node --env-file=.env.acceptance --test --test-reporter=tap "tests/acceptance/*.test.mjs"`。
