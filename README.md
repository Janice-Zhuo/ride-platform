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
4. 在 `admin-web` 运行 `npm install` 和 `npm run dev`，界面可检查各业务服务连接。`npm run build` 生成静态文件。
5. 用 HBuilderX 打开 `mobile-app` 并运行到 Android 模拟器或设备。生成正式 APK 时配置 DCloud AppID、应用包名与签名。

基础联调默认网关走本地固定地址，MySQL 数据源自动配置禁用。接入 Nacos 时设置 `NACOS_ENABLED=true`、`NACOS_ADDR` 与认证环境变量，并将网关的 `IDENTITY_SERVICE_URI` 等变量改为 `lb://identity-service` 等服务名。注册可按服务独立启用。

本地可选中间件通过 `docker compose -f deploy/compose.dev.yml up -d` 启动。先设置 `MYSQL_ROOT_PASSWORD` 和 Nacos 的三个认证变量（`NACOS_AUTH_TOKEN`、`NACOS_AUTH_IDENTITY_KEY`、`NACOS_AUTH_IDENTITY_VALUE`）。Nacos Token 按官方要求使用足够长度的随机密钥并进行 Base64 编码。初始化 SQL 在 MySQL 首次创建数据卷时执行。

数据服务默认使用 `local` profile。启用 MySQL 时，用 `SPRING_PROFILES_ACTIVE=mysql` 和 `MYSQL_URL`、`MYSQL_USERNAME`、`MYSQL_PASSWORD` 配置每个服务的 JDBC 连接。骑行服务使用 `ride_core`，用户、司机车辆和运营服务使用 `ride_operations`。同时接入 Redis Sentinel 时，identity 和 fleet 可追加 `redis-sentinel` profile，设置 `REDIS_SENTINEL_NODES` 为逗号分隔的 host:port，并设置对应密码。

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
- 前端在 `admin-web` 执行 `npm ci`、`npm run build` 和 `npm run check:mobile`。移动端检查 manifest、页面注册和 Vue 源码，APK 构建仍由 HBuilderX 完成。
- 为 `main` 设置分支规则，要求通过拉取请求合并，并把 GitHub Actions 的 `Merge gate` 设为必需状态检查。待首次工作流运行后即可选择该检查。若主分支名称不同，更新工作流中对应分支。

当前流水线的交付步骤为合并后重新测试和构建。部署地址、凭据及发布流程由部署环境决定。
