import { getDemoSession, readDemoRideAccount, readDemoRideNetwork, updateDemoRideAccount } from './demo-auth.js'
import { assignedDemoOrders } from './demo-ride.js'

﻿// Local preview fixtures only; no wallet data is stored or requested from a server.
const fixtures = Object.freeze([
  Object.freeze({ id: 'earning-1', title: '行程收入', kind: 'earning', amountCents: 2000, postedAt: '2026-11-28T10:00:00.000Z', description: '示例行程收入', roles: Object.freeze(['driver']) }),
  Object.freeze({ id: 'refund-1', title: '行程退款', kind: 'refund', amountCents: 800, postedAt: '2026-11-27T10:00:00.000Z', description: '示例行程退款', roles: Object.freeze(['passenger']) }),
  Object.freeze({ id: 'payment-1', title: '行程支付', kind: 'payment', amountCents: -4800, postedAt: '2026-11-26T10:00:00.000Z', description: '示例行程费用', roles: Object.freeze(['passenger']) }),
  Object.freeze({ id: 'grant-1', title: '体验余额', kind: 'grant', amountCents: 12000, postedAt: '2026-11-25T10:00:00.000Z', description: '示例账户初始体验余额', roles: Object.freeze(['passenger', 'driver']) }),
])

export function getDemoWallet(session) {
  if (!session?.email || session.email !== getDemoSession()?.email) {
    return { balanceCents: 0, entries: [] }
  }

  const { credits, orders } = readDemoRideAccount()
  const baseEntries = session.profile?.driverApproved ? fixtures : []
  const rideEntries = orders.flatMap((order) => {
    if (!order.paidAt) return []
    const description = order.pickup + ' → ' + order.place.name
    const payment = {
      id: 'ride-payment-' + order.id, title: '行程支付', kind: 'payment',
      amountCents: -order.price * 100, postedAt: new Date(order.paidAt).toISOString(), description,
    }
    if (!order.refundedAt) return [payment]
    return [payment, {
      id: 'ride-refund-' + order.id, title: '行程退款', kind: 'refund',
      amountCents: order.price * 100, postedAt: new Date(order.refundedAt).toISOString(), description,
    }]
  })
  const driverEntries = session.activeRole === 'driver' ? postedDriverEntries() : []
  const accountEntries = [...baseEntries, ...credits, ...rideEntries, ...driverEntries]
  const balanceCents = accountEntries.reduce((total, entry) => total + entry.amountCents, 0)
  const entries = (session.activeRole === 'passenger'
    ? [...baseEntries.filter((entry) => entry.roles.includes('passenger')), ...credits, ...rideEntries]
    : [...baseEntries.filter((entry) => entry.roles.includes('driver')), ...driverEntries])
    .map(({ roles, ...entry }) => entry)
    .sort((a, b) => b.postedAt.localeCompare(a.postedAt))
  return { balanceCents, entries }
}

export function addDemoWalletCredit() {
  const session = getDemoSession()
  if (session?.activeRole !== 'passenger') throw new Error('请在乘客模式下补充余额')
  updateDemoRideAccount((account) => ({
    ...account,
    credits: [...account.credits, {
      id: 'wallet-credit-' + account.credits.length, title: '平台余额补充', kind: 'grant',
      amountCents: 5000, postedAt: new Date().toISOString(), description: '平台内部余额',
    }],
  }))
  return getDemoWallet(session)
}

function postedDriverEntries() {
  return getDemoDriverEarnings().entries.flatMap(({ order, amountCents, status }) => {
    if (status === 'unpaid' || !order.paidAt) return []
    const description = order.pickup + ' → ' + order.place.name
    const receipt = {
      id: 'ride-earning-' + order.id, title: '行程收入', kind: 'earning',
      amountCents, postedAt: new Date(order.paidAt).toISOString(), description,
    }
    if (status !== 'refunded' || !order.refundedAt) return [receipt]
    return [receipt, {
      id: 'ride-earning-refund-' + order.id, title: '退款调整', kind: 'refund',
      amountCents: -amountCents, postedAt: new Date(order.refundedAt).toISOString(), description,
    }]
  })
}

export function getDemoDriverEarnings() {
  const session = getDemoSession()
  if (session?.activeRole !== 'driver' ||
      !(session.profile.driverApproved || session.profile.driverApplication?.status === 'APPROVED')) {
    throw new Error('请在司机模式下查看收入记录')
  }
  const entries = assignedDemoOrders(readDemoRideNetwork())
    .filter((order) => order.status === 'completed')
    .map((order) => {
      const status = order.paymentStatus ?? 'unpaid'
      const stamp = order.refundedAt ?? order.paidAt ?? order.completedAt ?? order.acceptedAt ?? order.createdAt ?? order.id
      return { order, status, amountCents: Math.round(order.price * 100), postedAt: new Date(stamp).toISOString() }
    })
    .sort((a, b) => b.postedAt.localeCompare(a.postedAt))
  return entries.reduce((summary, row) => {
    if (row.status === 'paid') summary.receivedCents += row.amountCents
    if (row.status === 'unpaid') summary.pendingCents += row.amountCents
    return summary
  }, { receivedCents: 0, pendingCents: 0, entries })
}

export function formatWalletAmount(cents) {
  return (cents / 100).toFixed(2)
}
