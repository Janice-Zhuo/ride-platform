# 网约车实训平台工程骨架

一个 Android 优先的双角色 App、一个 Web 后台和六个 Spring Cloud 启动模块。Java 编译目标为 17，Maven 使用 Spring Boot 3.5.0、Spring Cloud 2025.0.0 与 Spring Cloud Alibaba 2025.0.0.0 的兼容组合。此仓库用于分工与联调，各业务模块的 GET 入口仅报告服务名，不读写业务数据。

| 路径 | 职责 | 本地端口 |
| --- | --- | --- |
| `backend/gateway` | Spring Cloud Gateway 路由 | 8080 |
| `backend/identity` | 邮箱验证码、账号、权限 | 8081 |
| `backend/fleet` | 司机审核、车辆和位置 | 8082 |
| `backend/ride` | 独享与拼车、派单、计价、余额发放、结算和退款 | 8083 |
| `backend/operations` | 开城、指南和运营管理 | 8084 |
| `backend/realtime` | Kafka 事件与 SSE 通知 | 8085 |
| `mobile-app` | HBuilderX / Uni-app Vue 3，乘客与司机两个入口 | — |
| `admin-web` | Vue 3、Vite、Element Plus | 5173 |
| `deploy` | 本地中间件和核心 MySQL 表结构 | — |

## 本地运行

1. 在项目根目录运行 `mvn -f backend/pom.xml package`。
2. 分别用 `java -jar backend/gateway/target/gateway-service-0.1.0-SNAPSHOT.jar` 和其他模块各自的 JAR 启动进程。
3. 访问 `http://localhost:8080/api/ride` 检查网关路由，或访问各服务的 `/actuator/health`。
4. 在 `admin-web` 运行 `npm ci` 和 `npm run dev`，运营后台经网关调用业务接口。`npm run build` 生成静态文件。也可以运行 `npm run dev:demo`，使用模拟数据独立操作后台。
5. 用 HBuilderX 打开 `mobile-app` 并运行到 Android 模拟器或设备。生成正式 APK 时配置 DCloud AppID、应用包名与签名。

基础联调默认网关走本地固定地址，MySQL 数据源自动配置禁用。接入 Nacos 时设置 `NACOS_ENABLED=true`、`NACOS_ADDR` 与认证环境变量，并将网关的 `IDENTITY_SERVICE_URI` 等变量改为 `lb://identity-service` 等服务名。注册可按服务独立启用。

本地可选中间件通过 `docker compose -f deploy/compose.dev.yml up -d` 启动。先设置 `MYSQL_ROOT_PASSWORD` 和 Nacos 的三个认证变量（`NACOS_AUTH_TOKEN`、`NACOS_AUTH_IDENTITY_KEY`、`NACOS_AUTH_IDENTITY_VALUE`）。Nacos Token 按官方要求使用足够长度的随机密钥并进行 Base64 编码。初始化 SQL 在 MySQL 首次创建数据卷时执行。

数据服务默认使用 `local` profile。启用 MySQL 时，用 `SPRING_PROFILES_ACTIVE=mysql` 和 `MYSQL_URL`、`MYSQL_USERNAME`、`MYSQL_PASSWORD` 配置每个服务的 JDBC 连接。骑行服务使用 `ride_core`，用户、司机车辆和运营服务使用 `ride_operations`。同时接入 Redis Sentinel 时，identity 和 fleet 可追加 `redis-sentinel` profile，设置 `REDIS_SENTINEL_NODES` 为逗号分隔的 host:port，并设置对应密码。

## 运营管理后台

从 `admin-web` 运行 `npm run dev:demo`。演示邮箱为 `admin@demo.test`，密码为 `RideDemo123!`，邮箱验证码为 `246810`。也可用 `fleet@demo.test` 验证仅开放车队菜单的权限场景。注册演示使用 `register@demo.test`，验证邮箱后设置密码，返回登录页即可使用新账号。演示数据和新注册的演示账号在页面重新加载时重置。

实际联调使用 `npm run dev`。邮箱验证码登录沿用 ID1–ID3、ID5。注册邮箱作为登录账号。密码登录和注册的请求由下表与 Identity 服务联调确认，管理员注册资格和角色由服务端校验。

| 流程 | 新增请求草案 |
| --- | --- |
| 发注册码 | `POST /api/identity/email-codes`，对象含 `email`、`purpose: REGISTER` |
| 注册管理员 | `POST /api/identity/admin/registrations`，对象含 `email`、`challengeId`、`code`、`password`，返回 `Profile` |
| 密码登录 | `POST /api/identity/sessions`，对象含 `email`、`password`、`role: ADMIN`，返回 `Session` |

前端菜单权限使用 `admin:fleet`、`admin:orders`、`admin:operations`，接入时由身份服务在 `Profile.permissions` 返回约定值。后台业务路径见[接口及验收清单](docs/branch-interfaces.md#前端分支的调用契约)。绑车、解绑还需要网关提供 `/dev-api/driver-car/bind`、`/dev-api/driver-car/unbind` 转发。

使用 `npm run test:admin` 运行后台验收相关的本地回归测试。

#### 订单地址和城市筛选联调草案

- OP1 城市列表给后台筛选提供选项。RT4 列表新增可选 `cityId`，Ride 应在分页前按城市与其他条件筛选。列表和详情返回 `cityId`，可选返回 `cityName`。
- RT4 详情增加可选的 `pickupPlace`、`dropoffPlace` 和 `trip.stops[].place`，结构为 `{name?:str,address?:str}`，经纬度仍在原字段。已有订单没有地址时保留坐标展示。
- 待 App、Ride 和后台确认。报价应随选点保存名称、地址与坐标，下单时从报价写入订单地点快照，后台读取快照。当前前端和本地模拟已采用上述字段，正式接口需共同更新契约后验收。

#### 订单分账联调草案

- RT4 的订单列表和详情预留可选的 `settlement`，包含整数分字段 `driverNetCents`、`platformNetCents`，可选 `commissionRateBps`（例如 1000 表示 10%）和 `ruleVersion`。当前金额为该订单的入账减退款冲正。旧接口缺字段时，后台已完成订单的分账金额显示为「—」。
- 本地演示按每笔已支付的乘客订单抽成 10%，平台抽成四舍五入到分，司机取得剩余金额。全额退款退还乘客原支付金额，并冲正该笔订单的司机收入和平台收入。同一行程里的拼车订单分别分账。
- 正式联调由 Ride 在 WP2 支付时计算并保存分账结果和规则版本，在 WP3 退款时按原分账冲正，RT4 返回账务结果。后续若调整算法，已入账订单仍按支付时的分账记录处理。

## 业务代码边界

- `OrderStatus` 提供独享和拼车乘客订单共用的状态校验。取消资格还要由业务服务校验。
- `PoolConstraints` 校验两单上限、座位、候车、绕行和延迟。地图接口负责计算候选停靠点序列，事务内需重新检查座位和订单状态。
- `Ledger` 声明管理员发额、余额支付和退款接口，金额统一为整数分。落地时把状态、余额及流水放在同一事务，并验证重复请求使用同一业务标识和同一请求参数。账户没有自助充值或提现入口。
- 模块探测接口用于开发环境。接入真实业务前实现 JWT 和服务端角色、订单归属校验，再开放下单、发额和退款等业务接口。

### 后续业务接口约定

| 路由 | 调用方 | 职责 |
| --- | --- | --- |
| `POST /api/identity/email-codes`、`POST /api/identity/sessions` | App | 发邮箱验证码并验证登录 |
| `POST /api/fleet/drivers/applications`、`PUT /api/fleet/drivers/me/availability` | 司机 | 提交资质和切换接单状态 |
| `POST /api/ride/quotes`、`POST /api/ride/orders` | 乘客 | 获取独享或拼车报价并下单 |
| `POST /api/ride/orders/{id}/acceptance`、`PUT /api/ride/trips/{id}/stops/{sequence}/confirmation` | 司机 | 接单和确认接送停靠点 |
| `POST /api/ride/orders/{id}/payment` | 乘客 | 以内部余额支付 |
| `POST /api/ride/admin/grants`、`POST /api/ride/admin/orders/{id}/refunds` | 管理员 | 发放余额和按原单退款 |
| `GET /api/realtime/events` | App | 订阅与当前账号相关的 SSE 事件 |

表中路由是接口约定，当前只开放各模块根路径的探测接口。写接口应取服务端认证出的操作人，发额、接单、支付和退款请求携带幂等键。订单和资金提交后再发出对应事件，可在组 A 中通过事务消息表衔接 Kafka。

## 模块间接口契约与验收

[32 个任务分支的接口设计](docs/branch-interfaces.md)逐项列出调用方、提供方、输入输出和验收场景。

[分支测试清单](tests/README.md)记录各分支的单元测试、接口验收和跨模块集成场景。

在实现前，由调用方和提供方共同确认请求参数、响应字段、校验规则和错误码，并为关键场景写可执行验收用例。[OpenAPI 契约草案](docs/openapi.yaml)和[HTTP 验收用例](tests/contract/)供双方联调。

派单候选由 `ride-service` 直接调用 `fleet-service` 的 `POST /internal/fleet/dispatch-candidates/search`。请求传城市 ID、WGS84 上车点、搜索半径（米）和结果上限。响应按距离升序返回司机 ID、车辆 ID 和距离（米），无候选时返回空数组。

在隔离的车队测试实例准备下列数据，所有列出了车辆 ID 的司机均已绑定对应车辆。用例使用城市 `610100` 和上车点 `(34.25, 108.95)`，坐标顺序为纬度、经度。

| 司机 / 车辆 | 城市 | 位置 | 状态 |
| --- | --- | --- | --- |
| `101` / `501` | `610100` | `(34.251, 108.95)` | 在线、可接单 |
| `102` / `502` | `610100` | `(34.254, 108.95)` | 在线、可接单 |
| `103` / `503` | `610100` | `(34.251, 108.95)` | 离线 |
| `104` / `504` | 另一测试城市 | `(34.251, 108.95)` | 在线、可接单 |
| `105` / `505` | `610100` | `(34.251, 108.95)` | 在线、忙碌 |
| `106` / 无 | `610100` | `(34.251, 108.95)` | 在线、可接单 |
| `107` / `507` | `610100` | `(34.27, 108.95)` | 在线、可接单 |

测试实例只使用上表中的司机数据。设置 `CONTRACT_FLEET_URL` 为车队测试实例地址（本地默认 `http://127.0.0.1:8082`），设置 `CONTRACT_SERVICE_TOKEN` 为有效的测试服务间凭证，再从仓库根目录运行：

```sh
mvn -f backend/pom.xml -pl fleet -Pcontract-tests "-Dit.test=FleetDispatchCandidatesContractIT" verify
```

当前车队服务还是骨架。提供方实现端点并准备测试数据后，即可用上述命令验收真实服务。

绑定验收使用 `FleetVehicleBindingContractIT`，需要 `CONTRACT_BASE_URL`、`CONTRACT_ADMIN_TOKEN`、`CONTRACT_DRIVER_A_ID`、`CONTRACT_DRIVER_B_ID`、`CONTRACT_VEHICLE_ID` 和一辆初始未绑定的专用测试车。省略 `-Dit.test` 将执行两组 JUnit 验收。

## 高可用验收环境

| 组件 | 验收目标 | 待接入 |
| --- | --- | --- |
| MySQL | 两个业务组，各一写主一备 | 组 A 托管订单、拼车和账本，组 B 托管账号及运营数据。为每组接入自动复制、外部仲裁、旧主写入隔离和切换入口。 |
| Redis | 一主一从，三个 Sentinel | 三个 Sentinel 配置为同一主组，部署到独立故障域，应用启用 Sentinel 客户端重连。 |
| Kafka | 三个 Broker | 配置跨节点副本及最小同步副本，接入订单和支付事件，验证消费幂等。 |

开发 Compose 使用单节点实例。高可用配置和业务集成需要在部署环境中实现和演练。容量目标为 2000 人同时在线，验收时测量 SSE 长连接、司机位置上报、业务吞吐与延迟，并检查 MySQL 与 Redis 切换后的恢复情况。

## 测试与合并

将 `ride-platform` 作为 GitHub 仓库根目录。流水线在针对 `main` 的拉取请求、合并队列及 `main` 推送时运行，也支持手动触发。

- 后端执行 `mvn -f backend/pom.xml clean verify`，运行订单状态与拼车边界测试。随后在临时端口启动真实网关和骑行业务服务，验证 `/api/ride` 能正确转发。
- 前端在 `admin-web` 执行 `npm ci`、`npm run test:admin`、`npm run build` 和 `npm run check:mobile`。移动端检查 manifest、页面注册和 Vue 源码，APK 构建仍由 HBuilderX 完成。
- `HTTP API contracts` 在独立 runner 上启动本次提交构建的六个服务，依次执行跨服务 JUnit 用例、车队 Failsafe 集成测试和 Node.js HTTP 测试。一组失败后仍会执行下一组。PR 的 Checks 显示结果，Actions 运行页提供分组日志和 `api-contract-reports` 测试报告。
- `Java static analysis (SpotBugs)` 扫描后端编译产物，高置信度的缺陷会使这项检查失败。`Merge gate` 要求后端、前端、HTTP 契约（含 30 个审计验收测试）、静态分析和分支校验全部成功，失败、取消和跳过都会阻止门禁通过。
- 为 `main` 设置分支规则，要求通过拉取请求合并，并把 GitHub Actions 的 `Merge gate` 设为必需状态检查。待首次工作流运行后即可选择该检查。若主分支名称不同，更新工作流中对应分支。

当前流水线的交付步骤为合并后重新测试和构建。部署地址、凭据及发布流程由部署环境决定。

本地复现全部接口检查需要 JDK 17、Maven、Node.js 和 Python 3.8+。在仓库根目录运行：

```sh
mvn -f backend/pom.xml -DskipTests package
python scripts/run-api-contracts.py
```

脚本使用本机 18080–18085 端口和 `local` profile，等待六个服务健康后发送 HTTP 请求，结束时关闭服务。[CI 测试输入](tests/contract/ci-fixtures.json)列出了各角色、订单和城市的示例值，可通过同名环境变量覆盖。当前业务服务仍是骨架，业务契约会报告失败。功能分支实现接口时，需要在隔离服务中准备对应的测试数据，并为测试账号签发有效令牌。支付、取消、发额等场景每次运行前都需要恢复初始数据。

审计验收的环境预检、配置与当前缺失项见 [验收运行说明](tests/acceptance/audit-run.md)。服务日志、验收 JUnit XML 和汇总保存在 `target/api-contract-reports`。
