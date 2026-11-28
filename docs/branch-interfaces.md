# 32 个任务分支的接口契约（评审稿）

范围以 `scripts/branch-plan.mjs` 登记的 32 个任务分支为准。接口归提供方维护，调用方复用接口编号。本文是完整分工的设计基线。现有 [OpenAPI](openapi.yaml) 已细化车辆绑定、解绑和派单候选，以下其余接口待评审后同步为机器可读契约。

## 公共传参约定

- HTTP 请求和响应使用 JSON，SSE 除外。表中 `?` 表示可省略，其他字段必填。路径占位符如果省略类型，一律为非空字符串 ID。Q 为查询参数，H 为请求头，无输入记为 —。输入对象字段均与方法路径分开传递。
- 基本类型：`id` 为非空字符串，`str` 为字符串，`int` 为整数，`num` 为数字，`bool` 为布尔，`time` 为 UTC ISO 8601 时间；`T[]` 为数组。业务金额使用整数分，距离用米，时长用秒。位置 `Point={latitude:num,longitude:num}` 为 WGS84 十进制度，纬度和经度分别限定在 ±90、±180。车辆类型 `VehicleType=ECONOMY|COMFORT`，行程模式 `Mode=SOLO|POOL`。
- 分页查询可传 `cursor?:str,limit?:int`，默认 20，范围 1–100；响应为 `Page<T>={items:T[],nextCursor?:str}`，空结果为 `items:[]`。列表过滤的时间使用 `from?:time,to?:time`，区间左闭右开。
- P 乘客、D 司机、A 管理员、S 服务身份、U 任意登录用户、公开表示无需登录。A 还须持有对应资源权限。P/D 的操作人从令牌取，查询和写入均校验资源归属。公网只转发约定的公开路径，`/internal/**` 只在服务网络内使用。无凭证 401、权限或归属不符 403、资源不存在 404、参数错误 400 `INVALID_REQUEST`，错误 JSON 中 `code:str` 为机器可读字段。已有车辆端点仍以现有 OpenAPI 的具体响应为准。
- 标记 K 的请求带 `Idempotency-Key`。同操作人、同操作、同键、同参数重试返回首次成功结果，键相同而参数不同返回 409 `IDEMPOTENCY_CONFLICT`。状态冲突用 409，依赖不可用用 503，依赖超时用 504。成功状态默认 200，标明 201/202/204 时按表执行，204 无响应体。
- 下表响应类型见 [业务数据结构](#业务数据结构)。测试场景为各接口的验收起点。未在现有源码确定的路由、枚举和字段均按评审稿处理。

## 后端接口

### feat/gateway-routing

| 接口 | 调用 → 提供 | 输入 | 输出与验收 |
| --- | --- | --- | --- |
| GW1 网关转发 | App／管理端 → 网关 → identity、fleet、ride、operations、realtime | 按对应接口透传 method、path、query、body、Authorization、Idempotency-Key、Last-Event-ID；保留或生成 X-Request-Id | 保留上游业务状态、响应体以及 SSE 流；未授权 401/403；无实例 503 `SERVICE_UNAVAILABLE`；不匹配路由 404；超时 504 `UPSTREAM_TIMEOUT`；从公网请求 `/internal/**` 不转发 |
| GW2 管理端历史路径 | 管理端 → 网关 → fleet | `PUT /dev-api/driver-car/{bind,unbind}`，请求体见 FV3–FV4 | 增加这两个精确路由并保留原路径；验收两个路径可转发、其他未登记的 `/dev-api/**` 路径不转发 |

### feat/identity-email-auth · identity-service

| ID · 接口 | 调用与权限 | 输入 | 输出与验收 |
| --- | --- | --- | --- |
| ID1 POST /api/identity/email-codes | App、管理端／公开 | `{email:str,purpose:LOGIN}` | 202 `{challengeId:id,expiresAt:time,retryAfterSeconds:int}`；限频 429 `RATE_LIMITED` |
| ID2 POST /api/identity/sessions | App、管理端／公开 | `{challengeId:id,email:str,code:str,role:PASSENGER\|DRIVER\|ADMIN}`，验证码按字符串传 | `Session`；错误验证码 400 `CODE_INVALID`、过期 410 `CODE_EXPIRED`、已使用 409 `CODE_USED`、角色不可用 403 |
| ID3 GET /api/identity/me | App、管理端／U | — | `Profile`；返回有效角色及权限 |
| ID4 PATCH /api/identity/me | App／U | `{displayName?:str,avatarUrl?:str}`，至少一项 | `Profile`；再次 GET 可见，不能通过此接口修改角色或权限 |
| ID5 DELETE /api/identity/sessions/current | App、管理端／U | — | 204；注销后原令牌无法访问受保护资源 |
| ID6 SendLoginCode | identity → 邮件适配器 | `{email:str,code:str,expiresAt:time,requestId:id}` | `{providerMessageId:id}`；发送失败 503 `EMAIL_UNAVAILABLE`，失败响应不能成功登录 |

### feat/fleet-driver-review · fleet-service

| ID · 接口 | 调用与权限 | 输入 | 输出与验收 |
| --- | --- | --- | --- |
| FR1 POST /api/fleet/drivers/applications | App／D | `{realName:str,licenseNumber:str,licenseImageUrl:str,identityImageUrl:str}` | 201 `DriverApplication`；只能首次或退回后重提，待审重复提交 409 `APPLICATION_PENDING` |
| FR2 GET /api/fleet/drivers/me/application | App／D | — | `DriverApplication`；仅本人可读，未提交 404 |
| FR3 GET /api/fleet/admin/drivers | 管理端／A | Q 分页、`status?:PENDING\|APPROVED\|REJECTED` | `Page<DriverApplication>`；按状态筛选 |
| FR4 PUT /api/fleet/admin/drivers/{driverId}/audit | 管理端／A | `{applicationId:id,decision:APPROVED\|REJECTED,reason?:str}`；退回须填理由 | `DriverApplication`；仅当前待审版本可裁决，否则 409 `APPLICATION_NOT_PENDING`；产生审计事件 |

### feat/fleet-vehicle-binding · fleet-service

| ID · 接口 | 调用与权限 | 输入 | 输出与验收 |
| --- | --- | --- | --- |
| FV1 GET /api/fleet/admin/vehicles | 管理端／A | Q 分页、`unboundOnly?:bool,plateNo?:str` | `Page<Vehicle>`；已绑定车辆在未绑定过滤中不可见 |
| FV2 POST /api/fleet/admin/vehicles；PUT /api/fleet/admin/vehicles/{vehicleId} | 管理端／A | `{plateNo:str,vehicleType:VehicleType,seatCount:int,enabled:bool}`，座位数大于零 | POST 201／PUT 200 `Vehicle`；重复车牌 409 `PLATE_EXISTS` |
| FV3 PUT /dev-api/driver-car/bind | 管理端／A | `{driverId:id,vehicleId:id}` | 200 同一对 ID；同对重试返回当前关系；车辆已绑定他人 409 `VEHICLE_ALREADY_BOUND`，原关系保留 |
| FV4 PUT /dev-api/driver-car/unbind | 管理端／A | `{driverId:id,vehicleId:id}` | 204；错配 409 `VEHICLE_BINDING_MISMATCH`；无绑定 404 `BINDING_NOT_FOUND`；正常解绑后可重新绑定 |

### feat/fleet-availability-location · fleet-service

| ID · 接口 | 调用与权限 | 输入 | 输出与验收 |
| --- | --- | --- | --- |
| FA1 PUT /api/fleet/drivers/me/availability | App／D | `{online:bool}` | `Availability`；未审核、未绑定启用车辆均拒绝上线，409 `DRIVER_NOT_ELIGIBLE`；下线后退出候选 |
| FA2 GET /api/fleet/drivers/me/availability | App／D | — | `Availability`；可恢复工作台显示 |
| FA3 PUT /api/fleet/drivers/me/location | App／D | `{point:Point,recordedAt:time}` | 204；离线 409 `DRIVER_OFFLINE`，迟到的数据不得覆盖更新的位置 |
| FA4 POST /internal/fleet/dispatch-candidates/search | ride → fleet／S | `{cityId:id,pickup:Point,radiusMeters:int,limit:int}`，半径和上限大于零 | `{candidates:{driverId:id,vehicleId:id,distanceMeters:num}[]}`；同城、在线、空闲、有车辆、在半径内，距离再按司机 ID 排序；空数组与参数错误测试见现有用例 |
| FA5 Kafka ride.driver-occupancy.v1 | ride → fleet | key=`driverId`；`EventEnvelope<{driverId:id,busy:bool,occupancyVersion:int}>` | 接单或释放时随业务事务记待发事件，fleet 按司机只应用更大的版本；忙碌时从候选移除，释放且仍在线时恢复；ride 接单事务仍需检查司机占用 |

### feat/ops-city-pricing · operations-service

| ID · 接口 | 调用与权限 | 输入 | 输出与验收 |
| --- | --- | --- | --- |
| OP1 GET /api/operations/cities | App、管理端／U | Q 分页、`enabled?:bool`；App 只能读取已开通城市 | `Page<City>`；关闭城市从 App 列表移除 |
| OP2 PUT /api/operations/admin/cities/{cityId} | 管理端／A | `{name:str,enabled:bool}` | `City`；切换后询价读取新开关 |
| OP3 PUT /api/operations/admin/cities/{cityId}/pricing/{vehicleType} | 管理端／A | `{baseFareCents:int,perKmCents:int,perMinuteCents:int,minimumFareCents:int,poolDiscountBps:int}`，金额非负、折扣率 1–10000 基点 | `PricingRule`；负价或无效折扣 400；更新生成新版本 |
| OP4 GET /internal/operations/cities/{cityId}/pricing/{vehicleType} | ride → operations／S | — | `PricingRule`；未开城 409 `CITY_DISABLED`，无对应车型规则 404 `PRICING_NOT_FOUND` |
| OP5 GET /api/operations/admin/cities/{cityId}/pricing | 管理端／A | — | `{rules:PricingRule[]}`；按车型返回当前规则 |

### feat/ops-user-guide · operations-service

| ID · 接口 | 调用与权限 | 输入 | 输出与验收 |
| --- | --- | --- | --- |
| OG1 POST /api/operations/admin/guides；PUT /api/operations/admin/guides/{guideId} | 管理端／A | `{cityId?:id,title:str,bodyMarkdown:str}`，省略城市为全局 | 201／200 `Guide`；修改仅适用于草稿，已发布版本先下架 |
| OG2 PUT /api/operations/admin/guides/{guideId}/status | 管理端／A | `{status:PUBLISHED\|OFFLINE}` | `Guide`；发布可见、下架消失 |
| OG3 GET /api/operations/admin/guides | 管理端／A | Q 分页、`cityId?:id,status?:DRAFT\|PUBLISHED\|OFFLINE` | `Page<Guide>`；可查草稿和下架版本 |
| OG4 GET /api/operations/guides；GET /api/operations/guides/{guideId} | App／P | 列表 Q 分页、`cityId?:id`；详情 Q `cityId?:id` | `Page<Guide>`／`Guide`；只返回已发布且适用当前城市的内容；详情校验适用范围，未传城市仅可见全局内容 |

### feat/ride-map-quote · ride-service

| ID · 接口 | 调用与权限 | 输入 | 输出与验收 |
| --- | --- | --- | --- |
| MQ1 GET /api/ride/places | App／P | Q `cityId:id,keyword:str` 和分页 | `Page<Place>`；回传可用于报价的坐标 |
| MQ2 POST /api/ride/quotes | App／P | `{cityId:id,pickup:Point,dropoff:Point,vehicleType:VehicleType,modes:Mode[],seatCount:int}`，模式非空、座位数大于零 | `{options:Quote[]}`；返回所请求模式，记录所用规则版本；地图超时 504 `MAP_TIMEOUT` |
| MQ3 SearchPlaces；PlanRoute | ride → 地图适配器 | `{cityId:id,keyword:str,cursor?:str,limit:int}`；`{cityId:id,waypoints:Point[]}`，按顺序至少两点 | `Page<Place>`／`Route`；超时产生 `MAP_TIMEOUT`；路线结果按输入停靠次序 |

### feat/ride-solo-dispatch · ride-service

| ID · 接口 | 调用与权限 | 输入 | 输出与验收 |
| --- | --- | --- | --- |
| RD1 POST /api/ride/orders | App／P、K | `{quoteId:id}`；起终点、模式、车型、人数来自报价 | 201 `Order`；报价须属当前乘客且未过期，超期 409 `QUOTE_EXPIRED`；独享与拼车复用 |
| RD2 PUT /api/ride/orders/{orderId}/cancellation | App／P、K | `{reason?:str}` | `Order`；乘客上车前可取消（`MATCHING`、`ACCEPTED`、`DRIVER_ARRIVED` → `CANCELLED`），上车后 409 `CANCEL_NOT_ALLOWED`；拼车其他乘客订单继续 |
| RD3 GET /api/ride/driver/offers | App／D | Q 分页 | `Page<Offer>`；只返回当前司机未过期的派单 |
| RD4 POST /api/ride/orders/{orderId}/acceptance | App／D、K | `{offerId:id}` | `Order`；并发只一人成功，过期或被抢占 409 `OFFER_NOT_AVAILABLE` |
| RD5 PUT /api/ride/orders/{orderId}/rejection | App／D、K | `{offerId:id,reason?:str}` | 204；拒单后转下一候选，匹配超时进入 `MATCH_FAILED` 并记录 `MATCH_TIMEOUT` |
| RD6 StartDispatch；ExpireOffer | ride 订单服务 → ride 派单组件 | `{orderId:id,deadlineAt:time}`；`{offerId:id,expectedExpiresAt:time}` | `{orderId:id,state:MATCHING\|ACCEPTED\|MATCH_FAILED}`；重复任务不会二次派发；候选来源 FA4，忙碌占用须与接单并发校验 |

### feat/ride-trip-state · ride-service

| ID · 接口 | 调用与权限 | 输入 | 输出与验收 |
| --- | --- | --- | --- |
| RT1 GET /api/ride/orders；GET /api/ride/orders/{orderId} | App／P 或 D | 列表 Q 分页、`status?:OrderStatus`；详情 — | `Page<Order>`／`Order`；乘客仅本人订单，司机仅其接手的订单 |
| RT2 GET /api/ride/trips/{tripId} | App／P 或 D | — | `Trip`；司机可看整趟停靠点，乘客只可看自有订单停靠点及行程状态 |
| RT3 PUT /api/ride/trips/{tripId}/stops/{sequence}/confirmation | App／D、K | 路径 `sequence:int`；`{action:ARRIVE\|PICK_UP\|DROP_OFF,point:Point,recordedAt:time}` | `Trip`；拒绝跳步或未按顺序确认，409 `INVALID_TRANSITION`；身份校验按行程司机 |
| RT4 GET /api/ride/admin/orders；GET /api/ride/admin/orders/{orderId} | 管理端／A | 列表 Q 分页、`status?:OrderStatus,mode?:Mode,tripId?:id,from?:time,to?:time`；详情 — | `Page<Order>`／`{order:Order,trip?:Trip,relatedOrderIds:id[]}`；可按行程关联拼车单 |

### feat/ride-carpool · ride-service

| ID · 接口 | 调用与权限 | 输入 | 输出与验收 |
| --- | --- | --- | --- |
| CP1 FindPoolMatch | ride 派单 → ride 拼车组件 | `{orderId:id,cityId:id,vehicleType:VehicleType,pickup:Point,dropoff:Point,seatCount:int,maxWaitSeconds:int,maxDetourMeters:int,maxDelaySeconds:int}` | `{match?:{tripId:id,tripVersion:int,stops:Stop[]}}`；无匹配省略 match；校验最多两单、座位、候车、绕行、延迟与先接后送 |
| CP2 AttachPoolOrder；DetachPoolOrder | ride 订单 → ride 拼车组件 | `{tripId:id,orderId:id,tripVersion:int,stops:Stop[]}`；`{tripId:id,orderId:id,tripVersion:int}` | `Trip`；提交时重新校验版本和容量，冲突 409 `POOL_MATCH_STALE`；一单取消后另一单继续 |
| CP3 App 拼车接口 | App → ride／P | MQ2 使用 `POOL`；下单 RD1，取消 RD2，详情 RT1–RT2，更新用 RE4 | 验收拼车报价、等待、行程变更、取消后其他乘客继续 |

### feat/wallet-admin-grant · ride-service

| ID · 接口 | 调用与权限 | 输入 | 输出与验收 |
| --- | --- | --- | --- |
| WA1 POST /api/ride/admin/grants | 管理端／A、K | `{accountId:id,amountCents:int,reason:str}`，金额大于零 | 201 `LedgerOperation`；普通账号拒绝，相同键仅一次入账，产生审计事件 |

### feat/wallet-payment-refund · ride-service

| ID · 接口 | 调用与权限 | 输入 | 输出与验收 |
| --- | --- | --- | --- |
| WP1 GET /api/ride/wallet；GET /api/ride/wallet/entries | App／U | 钱包 —；流水 Q 分页、`from?:time,to?:time` | `{balanceCents:int}`／`Page<LedgerEntry>`；只返回当前账号 |
| WP2 POST /api/ride/orders/{orderId}/payment | App／P、K | —；从订单读取应付金额 | `LedgerOperation`；余额不足 409 `INSUFFICIENT_BALANCE`；同一订单只扣一次；扣款、订单和流水原子提交 |
| WP3 POST /api/ride/admin/orders/{orderId}/refunds | 管理端／A、K | `{reason:str}`；首版只支持全额原路退回 | 201 `LedgerOperation`；未支付或已退 409 `REFUND_NOT_ALLOWED`；写冲正流水并产生审计事件 |
| WP4 GET /api/ride/driver/earnings | App／D | Q `from:time,to:time` 和分页 | `{totalCents:int,entries:Page<LedgerEntry>}`；仅本人收入，退款调整能在流水中核对 |

### feat/realtime-kafka-sse · realtime-service

| ID · 接口 | 调用 → 提供 | 输入 | 输出与验收 |
| --- | --- | --- | --- |
| RE1 Kafka ride.order.events.v1 | ride → realtime | key=`orderId`；`EventEnvelope<OrderEvent>` | 订单状态、派单、停靠点变更及支付结果；重复 eventId 只处理一次 |
| RE2 Kafka fleet.driver-location.v1 | fleet → realtime | key=`driverId`；`EventEnvelope<{driverId:id,point:Point,recordedAt:time}>` | realtime 按 RE3 查当前可见对象；离线位置不分发 |
| RE3 GET /internal/ride/drivers/{driverId}/active-trips | realtime → ride／S | — | `{items:{tripId:id,orderId:id,passengerId:id}[]}`；只含当前司机的进行中关系，包含已确定归属但尚未开始的接驾 |
| RE4 GET /api/realtime/events | App → realtime／P 或 D | H Authorization、Last-Event-ID 可选 | SSE `id,event,data`；data 为授权后的事件。只推当前账号所属事件；有效游标重放遗漏；过期游标发 `RESYNC_REQUIRED`，客户端重读 RT1–RT2 |

### feat/ops-audit · operations-service

| ID · 接口 | 调用 → 提供 | 输入 | 输出与验收 |
| --- | --- | --- | --- |
| AU1 Kafka ops.audit.events.v1 | fleet、ride、operations → operations | key=`targetType:targetId`；`EventEnvelope<AuditRecord>` | 审核、发额、退款及异常处置；按 eventId 去重；审计记录由服务端生成操作者及时间 |
| AU2 GET /api/operations/admin/audit-logs | 管理端 → operations／A | Q 分页，`actorId?:id,action?:str,targetType?:str,targetId?:id,from?:time,to?:time` | `Page<AuditRecord>`；过滤符合条件且不返回凭据或证件号码 |
| AU3 POST /api/operations/admin/incidents/{incidentId}/resolutions | 管理端 → operations／A、K | `{decision:RESOLVED\|DISMISSED,note:str}` | 201 `{incidentId:id,decision:str,resolvedAt:time}`；无异常记录 404，已处置 409，成功发 AU1 |
| AU4 GET /api/operations/admin/incidents | 管理端 → operations／A | Q 分页、`status?:OPEN\|RESOLVED\|DISMISSED`、`from?:time,to?:time` | `Page<{incidentId:id,orderId?:id,type:str,status:str,openedAt:time}>`；能查到待处置记录和处置后的新状态 |

## 前端分支的调用契约

各分支使用上面指定的请求和响应类型。UI 用例要使用相同字段和错误码。

| 分支 | 调用接口 | 验收 |
| --- | --- | --- |
| feat/app-account-role | ID1–ID5、FR2 | 邮箱登录、角色入口、资料修改、注销；审批状态决定司机可用功能 |
| feat/app-passenger-ride | OP1、OG4、MQ1–MQ2、RD1–RD2、RT1–RT2、RE4 | 选点和报价、独享下单、跟踪、详情与断线后刷新 |
| feat/app-driver-workbench | FR1–FR2、FA1–FA3、RD3–RD5、RT1–RT3、WP4、RE4 | 提交资质、上下线、位置上报、接拒单、接驾送达、收入 |
| feat/app-carpool | CP3 | 支持拼车报价、等待、停靠点变更和取消 |
| feat/app-wallet | WP1–WP2 | 支付、余额不足提示、幂等重试、余额和流水刷新 |
| feat/admin-shell | ID1–ID3、ID5 | 管理员登录和注销、权限菜单、未登录路由跳转 |
| feat/admin-fleet | FR3–FR4、FV1–FV4 | 审核退回、车辆编辑、绑定冲突与解绑刷新 |
| feat/admin-orders-wallet | RT4、WA1、WP3 | 查单、关联拼车、发额与退款的表单、错误与反馈 |
| feat/admin-city-guide | OP1–OP3、OP5、OG1–OG3、AU2–AU4 | 开城与计价、发布下架、按条件查审计日志 |

## 文档、CI、基础设施和系统验收分支

这些分支的接口是契约文件、工作流、连接配置或验收入口。

| 分支 | 调用入口与输入 | 输出与验收 |
| --- | --- | --- |
| docs/api-contracts | 各端以分支名或接口编号定位契约；HTTP 使用 OpenAPI，事件与函数使用本文约定 | 调用双方评审确认方法、字段、错误、幂等、版本和验收；维护编号到对应测试的映射 |
| ci/merge-checks | PR／合并队列 → CI；输入提交 SHA、PR 分支名和测试环境配置；命令 `node scripts/branch-plan.mjs <branch>`、`mvn -f backend/pom.xml clean verify` 及现有前端检查 | `Merge gate` 状态与日志；任一必需检查失败则失败；HTTP 业务验收对应服务和数据可用后接入 |
| infra/local-compose | 开发者 → `docker compose -f deploy/compose.dev.yml up -d`；输入 MySQL/Nacos 现有环境变量；服务实例接受 `GET /actuator/health` | 容器健康、两组数据库初始化和可复用测试种子；在隔离环境验证初始化和重启 |
| infra/mysql-ha | 服务 → 两组各自稳定 JDBC 入口；输入 `MYSQL_URL,MYSQL_USERNAME,MYSQL_PASSWORD`；验收分别切断每组主实例 | 单写主、切换后新连接可提交，旧主禁止写；订单和流水可按业务键核对 |
| infra/redis-sentinel | identity、fleet → Sentinel；选择 `redis-sentinel` profile，输入 `REDIS_SENTINEL_NODES` 、`REDIS_SENTINEL_MASTER`、`REDIS_SENTINEL_PASSWORD`、`REDIS_PASSWORD` | 故障后能解析新主并恢复读写；验证码与在线信息按既定 TTL 处理 |
| infra/kafka-cluster | 生产者／消费者 → Kafka；配置 broker 列表；消息 key、topic、payload 见 FA5、RE1、RE2、AU1 | 单节点故障及恢复可继续收发；重复投递按 eventId 去重 |
| infra/nacos-gateway | 服务、网关 → Nacos；输入 `NACOS_ENABLED,NACOS_ADDR,NACOS_USERNAME,NACOS_PASSWORD` 和固定服务名；网关使用 `lb://<service-name>` | 注册、发现与多实例转发；下线摘除验证；走配置中心的开发环境按服务名读取配置 |
| test/e2e-load-failover | 测试运行器 → 网关、SSE、数据库／中间件测试入口；输入网关 URL、测试账号、种子数据、目标在线数 2000 和逐项故障脚本 | 独享／拼车闭环、定位、SSE 订阅和恢复；记录成功率、延迟、重连与一致性结果，容量阈值按需求评审配置 |

## 业务数据结构

下列对象无特别说明均为全量响应结构；服务端可以增加兼容字段。状态值为跨模块数据，须与 Java 枚举在评审时对齐。

- `Profile={accountId:id,email:str,displayName:str,avatarUrl?:str,roles:str[],permissions:str[]}`；`Session={accessToken:str,expiresAt:time,activeRole:str,profile:Profile}`。
- `DriverApplication={applicationId:id,driverId:id,realName:str,status:PENDING|APPROVED|REJECTED,reason?:str,submittedAt:time}`；`Vehicle={vehicleId:id,plateNo:str,vehicleType:VehicleType,seatCount:int,enabled:bool,driverId?:id}`；`Availability={online:bool,eligible:bool,reasonCode?:str,updatedAt:time}`。
- `City={cityId:id,name:str,enabled:bool}`；`PricingRule={cityId:id,vehicleType:VehicleType,version:int,baseFareCents:int,perKmCents:int,perMinuteCents:int,minimumFareCents:int,poolDiscountBps:int}`；`Guide={guideId:id,cityId?:id,title:str,bodyMarkdown:str,status:DRAFT|PUBLISHED|OFFLINE,updatedAt:time}`。
- `Place={placeId:id,name:str,address:str,point:Point}`；`Route={distanceMeters:int,durationSeconds:int,geometry:Point[]}`；`Quote={quoteId:id,mode:Mode,vehicleType:VehicleType,seatCount:int,route:Route,estimatedFareCents:int,pricingVersion:int,expiresAt:time}`。
- `Order={orderId:id,tripId?:id,driverId?:id,mode:Mode,status:OrderStatus,pickup:Point,dropoff:Point,seatCount:int,fareCents:int,cancelReason?:str,updatedAt:time}`；`Offer={offerId:id,orderId:id,mode:Mode,pickup:Point,dropoff:Point,expiresAt:time}`。
- `Trip={tripId:id,driverId:id,version:int,status:TripStatus,stops:Stop[]}`；`Stop={sequence:int,orderId:id,type:PICKUP|DROPOFF,point:Point,status:PENDING|ARRIVED|COMPLETED}`；`TripStatus=ASSIGNED|IN_PROGRESS|COMPLETED|CANCELED`。订单状态以 `backend/ride` 的 `OrderStatus` 公共枚举为准，接口返回枚举名称。
- `LedgerOperation={operationId:id,accountId:id,orderId?:id,type:GRANT|PAYMENT|REFUND,amountCents:int,createdAt:time}`；`LedgerEntry={entryId:id,operationId:id,amountCents:int,createdAt:time}`，流水金额带正负号表示流入或流出。
- `EventEnvelope<T>={eventId:id,eventType:str,occurredAt:time,version:int,requestId?:id,data:T}`；`OrderEvent={orderId:id,tripId?:id,offerId?:id,status:OrderStatus,recipientAccountIds:id[]}`。SSE 对外 data 去除 recipientAccountIds。
- `AuditRecord={actorId:id,action:str,targetType:str,targetId:id,result:SUCCESS|FAILURE,occurredAt:time,reasonCode?:str}`。操作者不得从 App 请求体透传。

## 评审顺序

先由 ride、fleet、operations、identity、realtime 确认各自的跨服务边界，再由 App 和管理端确认公开接口。评审完毕后按接口编号补齐 OpenAPI 或消息 schema，并按分支表的验收场景补测试。服务实现之前，调用方可按已评审的请求响应做联调替身。
