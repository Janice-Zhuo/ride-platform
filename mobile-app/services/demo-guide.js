// Local sample content for the frontend demo.
const guides = [
  {
    id: 'passenger-request', role: 'passenger', published: true,
    title: '如何发起叫车', summary: '选择目的地、查看预估车费',
    paragraphs: [
      '在首页打开目的地选择，从演示地点中选一个，再选择独享或拼车。确认前可以看到预估车费、里程和用时。',
      '确认叫车后，可以在首页或「行程」查看订单进度。演示订单不会呼叫实际车辆。',
    ],
  },
  {
    id: 'passenger-modes', role: 'passenger', published: true,
    title: '独享和拼车有什么不同', summary: '了解两种用车方式',
    paragraphs: [
      '独享行程直接前往你的目的地。拼车允许与顺路乘客合乘，途中可能增加停靠点，每位乘客分别结算。',
      '当前可以对比两种方式的演示报价。拼车匹配和合乘接送待接入。',
    ],
  },
  {
    id: 'passenger-payment', role: 'passenger', published: true,
    title: '如何支付车费', summary: '了解平台余额和待支付订单',
    paragraphs: [
      '行程结束后，在「行程 → 待支付」打开账单，确认金额后使用平台余额支付。',
      '支付后可以在行程详情查看结果，也可以在「我的 → 余额与流水」查看扣款记录。余额不足时，按账单提示补充平台余额后再试。',
    ],
  },
  {
    id: 'driver-start', role: 'driver', published: true,
    title: '开始接单前需要什么', summary: '了解司机资格和上线条件',
    paragraphs: [
      '正式接单需要通过资质审核、绑定启用的车辆，并保持账号状态正常。',
      '使用已通过资质的示例账号切换到司机身份后，可在首页点「开始接单」，接取乘客发起的演示订单。资质提交和车辆绑定待接入。',
    ],
  },
  {
    id: 'driver-pool', role: 'driver', published: true,
    title: '拼车订单怎么接送', summary: '了解多位乘客的停靠和结算',
    paragraphs: [
      '拼车行程根据停靠顺序确认各位乘客的上下车，每笔订单单独结算。',
      '当前司机工作台可以演示接单和结束订单。多位乘客停靠和发起收款待接入。',
    ],
  },
]

export function getPublishedGuides(role) {
  return guides.filter((guide) => guide.published && guide.role === role)
}

export function getPublishedGuide(id, role) {
  return getPublishedGuides(role).find((guide) => guide.id === id) ?? null
}

