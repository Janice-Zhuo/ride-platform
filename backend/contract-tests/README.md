# HTTP 契约验收

这些 JUnit 5 用例独立于后端默认 Maven 构建。切到对应功能分支，在仓库根目录运行：

```powershell
mvn -f backend/contract-tests/pom.xml test
```

用 `"-Dtest=OpsCityPricingContractTest"` 可选择单个测试类。用例需要隔离的测试服务和预置数据，配置缺失会指出变量名。接口尚未实现时，相应测试会失败。

- 服务地址按套件使用 `CONTRACT_GATEWAY_URL`、`CONTRACT_IDENTITY_URL`、`CONTRACT_FLEET_URL`、`CONTRACT_OPERATIONS_URL`、`CONTRACT_RIDE_URL`、`CONTRACT_REALTIME_URL`。地址填服务根地址。网关冒烟需要能够转发到现有 fleet 探测端点。
- 令牌变量按角色设置。乘客与其他乘客使用不同账号，司机待审令牌必须对应预置申请，服务令牌须可访问内部接口，管理员令牌须有对应操作权限。
- 城市定价需准备一个开启且有 ECONOMY 规则的城市、一个关闭城市。指南使用同城或全局的已发布及草稿记录。报价需接测试地图数据。
- 订单用例需准备当前乘客的已过期报价和可读取订单，以及当前乘客的拼车订单。支付用例需准备余额不足的专用账号及其未支付订单；测试要求其账本无并发操作。
- 邮箱挑战使用隔离的测试邮箱。发额会写入账本，只可对专用测试账户运行。日志查询需预置匹配目标 ID 的审计记录。测试 ID 使用 URL 安全字符。

车队绑定和派单候选仍由 `fleet` 模块的 `contract-tests` profile 验收，运行入口见项目 README。

AC-02 的立即独享用例通过固定坐标实时获取报价并创建真实测试订单。使用开启 ECONOMY 的 `CONTRACT_ENABLED_CITY_ID`、可报价的隔离地图数据和专用乘客，执行后重置订单夹具。预约及完整派单步骤见 [`tests/acceptance/ride-dispatch.md`](../../tests/acceptance/ride-dispatch.md)。
AC-12 的支付重试用例需要 `CONTRACT_FUNDED_PASSENGER_TOKEN` 和 `CONTRACT_PAYABLE_ORDER_ID`，令牌须属于该待支付订单的乘客，专用钱包须有足额余额。用例会扣款，每次运行前须重置订单和钱包。其余步骤见 [`tests/acceptance/ride-payment.md`](../../tests/acceptance/ride-payment.md)。
