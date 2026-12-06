const driverSeed = [
  { applicationId: '6101', driverId: '101', realName: '周晓林', status: 'PENDING', submittedAt: '2026-11-28T01:00:00Z' },
  { applicationId: '6102', driverId: '102', realName: '陈思远', status: 'APPROVED', submittedAt: '2026-11-27T07:20:00Z' },
  { applicationId: '6103', driverId: '103', realName: '李文静', status: 'APPROVED', submittedAt: '2026-11-27T06:05:00Z' },
  { applicationId: '6104', driverId: '104', realName: '林嘉豪', status: 'PENDING', submittedAt: '2026-11-26T02:15:00Z' },
  { applicationId: '6105', driverId: '105', realName: '王雨欣', status: 'REJECTED', reason: '请重新上传清晰完整的驾驶证照片。', submittedAt: '2026-11-26T01:30:00Z' },
  { applicationId: '6106', driverId: '106', realName: '赵明宇', status: 'APPROVED', submittedAt: '2026-11-25T08:00:00Z' },
  { applicationId: '6107', driverId: '107', realName: '许和安', status: 'PENDING', submittedAt: '2026-11-25T01:20:00Z' },
]

const vehicleSeed = [
  { vehicleId: '501', plateNo: '陕A·DE201', vehicleType: 'ECONOMY', seatCount: 4, enabled: true, driverId: '102' },
  { vehicleId: '502', plateNo: '陕A·DE202', vehicleType: 'COMFORT', seatCount: 4, enabled: true },
  { vehicleId: '503', plateNo: '陕A·DE203', vehicleType: 'ECONOMY', seatCount: 4, enabled: true, driverId: '103' },
  { vehicleId: '504', plateNo: '陕A·DE204', vehicleType: 'COMFORT', seatCount: 6, enabled: true },
  { vehicleId: '505', plateNo: '陕A·DE205', vehicleType: 'ECONOMY', seatCount: 4, enabled: false },
  { vehicleId: '506', plateNo: '陕A·DE206', vehicleType: 'ECONOMY', seatCount: 4, enabled: true },
]

const vehicleTypes = new Set(['ECONOMY', 'COMFORT'])
const decisions = new Set(['APPROVED', 'REJECTED'])

export function createFleetDemo({ page, fail, audit }) {
  const drivers = driverSeed.map(driver => ({ ...driver }))
  const vehicles = vehicleSeed.map(vehicle => ({ ...vehicle }))
  let nextVehicleId = 507

  function auditDriver(driverId, { applicationId, decision, reason } = {}) {
    const driver = drivers.find(item => item.driverId === driverId)
    if (!driver) fail(404, 'RESOURCE_NOT_FOUND', '未找到该司机的申请。')
    if (!decisions.has(decision) || (decision === 'REJECTED' && !reason?.trim())) {
      fail(400, 'INVALID_REQUEST', '退回申请时须填写理由。')
    }
    if (driver.applicationId !== applicationId || driver.status !== 'PENDING') {
      fail(409, 'APPLICATION_NOT_PENDING', '申请状态已变化，请刷新后查看。')
    }
    driver.status = decision
    if (decision === 'REJECTED') driver.reason = reason.trim()
    audit('DRIVER_AUDIT', 'DRIVER', driverId)
    return { ...driver }
  }

  function saveVehicle(vehicleId, { plateNo, vehicleType, seatCount, enabled } = {}) {
    const plate = typeof plateNo === 'string' ? plateNo.trim().toUpperCase() : ''
    if (!plate || !vehicleTypes.has(vehicleType) || !Number.isSafeInteger(seatCount) || seatCount <= 0 || typeof enabled !== 'boolean') {
      fail(400, 'INVALID_REQUEST', '请填写有效车牌、车型、座位数和启用状态。')
    }
    if (vehicles.some(item => item.plateNo === plate && item.vehicleId !== vehicleId)) {
      fail(409, 'PLATE_EXISTS', '车牌已存在，请核对后重试。')
    }
    const fields = { plateNo: plate, vehicleType, seatCount, enabled }
    if (!vehicleId) {
      const vehicle = { ...fields, vehicleId: String(nextVehicleId++) }
      vehicles.unshift(vehicle)
      return { ...vehicle }
    }
    const vehicle = vehicles.find(item => item.vehicleId === vehicleId)
    if (!vehicle) fail(404, 'RESOURCE_NOT_FOUND', '未找到该车辆。')
    Object.assign(vehicle, fields)
    return { ...vehicle }
  }

  function bindVehicle({ driverId, vehicleId } = {}, binding) {
    if (typeof driverId !== 'string' || !driverId || typeof vehicleId !== 'string' || !vehicleId) {
      fail(400, 'INVALID_REQUEST', '请提供司机和车辆编号。')
    }
    const driver = drivers.find(item => item.driverId === driverId)
    const vehicle = vehicles.find(item => item.vehicleId === vehicleId)
    if (!driver || !vehicle) fail(404, 'RESOURCE_NOT_FOUND', '未找到所选司机或车辆。')
    if (!binding) {
      if (!vehicle.driverId) fail(404, 'BINDING_NOT_FOUND', '该车辆已解除绑定。')
      if (vehicle.driverId !== driverId) fail(409, 'VEHICLE_BINDING_MISMATCH', '车辆的绑定关系已变化。')
      delete vehicle.driverId
      audit('VEHICLE_UNBIND', 'VEHICLE', vehicleId)
      return null
    }
    if (vehicle.driverId === driverId) return { driverId, vehicleId }
    if (vehicle.driverId) fail(409, 'VEHICLE_ALREADY_BOUND', '该车辆已绑定其他司机。')
    if (vehicles.some(item => item.driverId === driverId)) fail(409, 'DRIVER_ALREADY_BOUND', '该司机已有绑定车辆。')
    vehicle.driverId = driverId
    audit('VEHICLE_BIND', 'VEHICLE', vehicleId)
    return { driverId, vehicleId }
  }

  return (method, path, query = {}, body) => {
    if (method === 'GET' && path === '/api/fleet/admin/drivers') {
      return page(drivers.filter(item => !query.status || item.status === query.status).map(item => ({ ...item })), query)
    }
    if (method === 'GET' && path === '/api/fleet/admin/vehicles') {
      const unboundOnly = query.unboundOnly === true || query.unboundOnly === 'true'
      const plate = String(query.plateNo ?? '').trim().toUpperCase()
      return page(vehicles.filter(item => (!unboundOnly || !item.driverId) && item.plateNo.includes(plate)).map(item => ({ ...item })), query)
    }
    if (method === 'POST' && path === '/api/fleet/admin/vehicles') return saveVehicle(null, body)
    if (method !== 'PUT') return undefined
    const driver = /^\/api\/fleet\/admin\/drivers\/([^/]+)\/audit$/.exec(path)
    if (driver) return auditDriver(decodeURIComponent(driver[1]), body)
    const vehicle = /^\/api\/fleet\/admin\/vehicles\/([^/]+)$/.exec(path)
    if (vehicle) return saveVehicle(decodeURIComponent(vehicle[1]), body)
    if (path === '/dev-api/driver-car/bind') return bindVehicle(body, true)
    if (path === '/dev-api/driver-car/unbind') return bindVehicle(body, false)
    return undefined
  }
}
