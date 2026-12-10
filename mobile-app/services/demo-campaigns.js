// 演示活动清单。以后可由运营接口下发同样的字段，图片和跳转仍需前端校验。
export const demoCampaigns = [
  { id: 'airport', title: '接送机 省心出发', placement: 'entry', image: '/static/campaigns/airport-ride.png', audience: 'passenger', action: 'detail', description: '接送机活动展示。预约接送机服务尚未接入。' },
  { id: 'welcome', title: '新人出行礼', placement: 'entry', image: '/static/campaigns/welcome-coupon.png', audience: 'passenger', action: 'detail', description: '新人券包活动展示。领券和核销功能尚未接入。' },
  { id: 'safety', title: '安心出行 每一程', placement: 'home', image: '/static/campaigns/ride-safety.png', audience: 'passenger', action: 'guide', description: '查看现有用户指南，了解行程操作。图片中的安全功能仍待接入。' },
  { id: 'business', title: '企业用车 更省心', placement: 'home', image: '/static/campaigns/business-ride.png', audience: 'passenger', action: 'detail', description: '企业用车活动展示。企业账户、统一结算和费用管理尚未接入。' },
  { id: 'weekend', title: '周末出行好心情', placement: 'home', image: '/static/campaigns/weekend-ride.png', audience: 'passenger', action: 'detail', description: '周末出行活动展示。图片中的领券活动尚未接入。' },
  { id: 'planned', title: '把下次出发安排好', placement: 'profile', image: '/static/campaigns/planned-ride.png', audience: 'passenger', action: 'detail', description: '预约出行活动展示。预约用车功能尚未接入。' },
  { id: 'invite', title: '邀请好友 一起出发', placement: 'profile', image: '/static/campaigns/invite-friends.png', audience: 'passenger', action: 'detail', description: '好友邀请活动展示。邀请关系和奖励发放尚未接入。' },
  { id: 'driver', title: '成为出行伙伴', placement: 'profile', image: '/static/campaigns/driver-recruit.png', audience: 'passenger', action: 'driver', description: '了解司机资质申请。' },
]

export function campaignsFor(placement, role = 'passenger') {
  return demoCampaigns.filter((item) => item.placement === placement && item.audience === role)
}

export function campaignById(id) {
  return demoCampaigns.find((item) => item.id === id)
}

export function campaignUrl(id) {
  return '/pages/campaign/index?id=' + encodeURIComponent(id)
}
