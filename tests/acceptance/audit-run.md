# 审计验收脚本运行说明

本套件有 8 个测试文件、30 个顶层测试，覆盖 YS-01～YS-27。YS-02、17、22 各拆为两个测试。标题保留原接口的业务名称，方法与路径采用 docs/branch-interfaces.md。YS-27 验证三种角色经网关的接口闭环，界面展示仍需客户端联验。

| 文件 | 场景 |
|---|---|
| pricing-dispatch.test.mjs | YS-01、02、05 |
| ride-audit.test.mjs | YS-03、04、06、16、17 |
| trip-carpool.test.mjs | YS-07～12 |
| wallet-audit.test.mjs | YS-13～15、17、18 |
| fleet-audit.test.mjs | YS-19～21 |
| gateway-realtime.test.mjs | YS-22、23 |
| identity-operations.test.mjs | YS-24～26 |
| solo-journey.test.mjs | YS-27 |

在仓库根目录用 Node.js 运行。所有写入针对隔离测试环境，每次重跑恢复订单、派单、钱包、车牌与事件数据。并行文件中的账号和车辆各自独立，示例种子里的 ID、金额、事件类型、审计 action 都需与实际夹具核对。

```powershell
node --env-file=.env.acceptance --test --test-reporter=tap "tests/acceptance/*.test.mjs"
node --env-file=.env.acceptance --test --test-name-pattern="YS-15" tests/acceptance/wallet-audit.test.mjs
node --test --test-name-pattern="本地网关 JAR" tests/acceptance/gateway-realtime.test.mjs
```

.env.acceptance 自行保存在本地。设置 CONTRACT_RIDE_URL、CONTRACT_FLEET_URL、CONTRACT_OPERATIONS_URL、CONTRACT_IDENTITY_URL、CONTRACT_GATEWAY_URL 为各测试服务根地址。故障网关另设 CONTRACT_GATEWAY_UNAVAILABLE_URL、CONTRACT_GATEWAY_TIMEOUT_URL，分别指向无实例和固定超时的隔离配置。它们应在支付前就已准备好。

复制 audit-fixtures.example.json 并将 CONTRACT_AUDIT_FIXTURES 指向副本的绝对路径。示例文件只描述前置数据，准备数据由各服务测试环境完成。YS-12 的 approvedRule 必须在评审后填 PER_PERSON 或 PER_ACCOUNT，否则测试明确失败。

令牌使用 CONTRACT_<角色>_TOKEN。固定角色包括 PASSENGER、OTHER_PASSENGER、DRIVER、OTHER_DRIVER、ADMIN、LIMITED_ADMIN、SERVICE。其他角色来自种子中的 role、roleA、roleB、driverRole、passengerRole 字段，各账号归属必须匹配。原五条测试继续使用课程文档第七节列出的独立 CONTRACT_* 配置。

Kafka 用例 YS-21、23、26 使用 docker compose exec 向本仓库 Compose 的 kafka 容器投递消息，需先在隔离环境启动该容器并设置 Compose 要求的环境变量。CONTRACT_KAFKA_BROKER 默认为容器内 localhost:9092。事件等待 CONTRACT_EVENT_WAIT_MS 默认 10000 毫秒，重复事件观察 CONTRACT_EVENT_QUIET_MS 默认 2000 毫秒，应根据测试队列的最长可接受消费延迟配置。

YS-24 使用测试邮件适配器将邮件写为 JSONL，每行包含 email、code、expiresAt。种子 mailboxFile 指向该文件。执行前清空该测试邮箱的历史捕获，并固定验证码以 0 开头。

组件调用使用 CONTRACT_AUDIT_ADAPTER 指向服务测试环境提供的 ESM 文件绝对路径。以下方法需要连接真实组件及测试时钟。当前仓库业务分支只有领域骨架，相应组件尚未实现，测试会报告缺少适配器或方法。

| 场景 | 方法与返回约定 |
|---|---|
| YS-02 | PlanRoute(input, runId) 调用地图适配器；capturedWaypoints(runId) 返回本次下游实际收到的有序坐标数组。 |
| YS-05 | StartDispatch({orderId,deadlineAt})、ExpireOffer({offerId,expectedExpiresAt}) 调用派单组件；advanceClock(ISO时间) 推进测试时钟；dispatchFailureReason(orderId) 返回持久化失败原因。 |
| YS-09 | FindPoolMatch(query) 返回契约中的 match；poolSnapshot(tripId) 返回 version、stops、seatsBySegment 等稳定业务快照；poolReply(orderId,角色,ACCEPT或REJECT) 驱动邀请回复；expireInvitation(orderId) 驱动邀请超时。 |
| YS-10 | AttachPoolOrder(input) 调用真实拼车组件，冲突抛出的错误带 code=POOL_MATCH_STALE；poolSnapshot 同上。 |
| YS-12 | completeSharedTrip(orderIds) 驱动这两单匹配到同一行程并完成接送，支付仍由 HTTP 接口执行。 |

gateway-probe.mjs 会临时启动本地 gateway JAR 和只监听回环地址的记录型下游，结束时关闭两者。默认构建路径为 backend/gateway/target/gateway-service-0.1.0-SNAPSHOT.jar，可通过 CONTRACT_GATEWAY_JAR 覆盖。

2026-12-06 验证记录

- 全部 .mjs 通过 Node 语法检查。
- 隔离 HTTP 替身下 YS-07、15、20、25 正常路径通过。分别注入上车后错误放行、支付扣错金额、并发双绑和指南跨城泄露，四种缺陷均被对应断言检出。
- 真实本地 gateway JAR 的查询参数及请求头透传、未登记路径、内网路径拦截三条子测试通过。绑定和解绑旧路径实际均为 404，分别预期 200 和 204，两条失败。该结果要求补充网关历史路由实现。
- 上轮真实 ride JAR 在 YS-03 第一步报价返回 404。完整业务环境的测试仍待接口实现与种子就绪。

