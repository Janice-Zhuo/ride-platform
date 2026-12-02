# 司机车辆绑定验收

追踪 AC-01。用隔离实例、具备绑定权限的管理员、两名不同司机和一辆初始未绑定的车辆。由随分支已有的 `FleetVehicleBindingContractIT` 执行 HTTP 契约检查。

| 步骤 | 操作 | 预期结果 |
|---|---|---|
| 1 | `PUT /dev-api/driver-car/bind` 将车辆绑定给 A，再用同样数据重复绑定。 | 均返回 200 和同一绑定关系。 |
| 2 | 将同一车辆绑定给 B。 | 返回 409 `VEHICLE_ALREADY_BOUND`。A 重复绑定仍返回原关系。 |
| 3 | `PUT /dev-api/driver-car/unbind` 解除 A 的绑定，然后把车绑定给 B。 | 解绑返回 204，B 绑定返回 200，返回的司机为 B。 |

对应测试使用独立车辆，执行后检查测试车辆可重置。接口及 Maven profile 以分支 README 为准。
