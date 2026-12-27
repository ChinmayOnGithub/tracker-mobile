import type { BillingEntitlementsResponse, BillingPlanInfo } from '@/api/types'

export const FALLBACK_PLANS: readonly BillingPlanInfo[] = [
  {
    id: 'FREE',
    tier: 'FREE',
    name: 'Free',
    tagline: 'Core tracking for everyday use',
    price: 0,
    currency: 'INR',
    interval: 'none',
  },
  {
    id: 'PRO_MONTHLY',
    tier: 'PRO',
    name: 'Pro Monthly',
    tagline: 'Full Tracker capabilities with monthly billing',
    price: 99,
    introductoryPrice: 29,
    currency: 'INR',
    interval: 'monthly',
    popular: true,
  },
  {
    id: 'PRO_ANNUAL',
    tier: 'PRO',
    name: 'Pro Annual',
    tagline: 'Full Tracker capabilities with annual billing',
    price: 799,
    currency: 'INR',
    interval: 'annual',
  },
]

export function formatBillingDate(value?: string | null): string {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

export function formatCurrencyAmount(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(amount)
  } catch {
    return `${currency} ${amount.toFixed(2)}`
  }
}

export function shortProviderId(value: string | null | undefined): string {
  if (!value) return '—'
  return value.length > 18 ? `${value.slice(0, 10)}…${value.slice(-5)}` : value
}

export function resolvePlanDisplayName(planId?: string | null): string {
  switch ((planId || 'FREE').toUpperCase()) {
    case 'PRO_ANNUAL':
      return 'Tracker Pro Annual'
    case 'PRO_MONTHLY':
      return 'Tracker Pro Monthly'
    default:
      return 'Tracker Free'
  }
}

export function resolveCanonicalStatusInfo(
  data: Pick<BillingEntitlementsResponse, 'plan' | 'canonicalState' | 'subscription'> | null
): { label: string; tone: 'success' | 'warning' | 'danger' | 'muted' } {
  const sub = data?.subscription
  const state = (
    data?.canonicalState ||
    sub?.canonicalState ||
    (sub?.cancelAtPeriodEnd ? 'CANCEL_AT_PERIOD_END' : sub?.status) ||
    ((data?.plan || 'FREE') === 'FREE' ? 'FREE' : 'ACTIVE')
  ).toUpperCase()

  switch (state) {
    case 'ACTIVE':
    case 'AUTHENTICATED':
      return { label: 'Active', tone: 'success' }
    case 'CANCEL_AT_PERIOD_END':
      return { label: 'Cancels at period end', tone: 'warning' }
    case 'CHECKOUT_PENDING':
    case 'PENDING':
    case 'CREATED':
      return { label: 'Pending confirmation', tone: 'warning' }
    case 'PAST_DUE':
    case 'HALTED':
      return { label: 'Past due', tone: 'danger' }
    case 'PAYMENT_FAILED':
    case 'FAILED':
      return { label: 'Payment failed', tone: 'danger' }
    case 'EXPIRED':
      return { label: 'Expired', tone: 'muted' }
    case 'CANCELLED':
      return { label: 'Cancelled', tone: 'muted' }
    case 'FREE':
    default:
      return { label: 'Free', tone: 'muted' }
  }
}

export function resolvePaymentStatusBadge(status: string): {
  label: string
  tone: 'success' | 'danger' | 'muted'
} {
  switch (status.toUpperCase()) {
    case 'SUCCESS':
      return { label: 'Paid', tone: 'success' }
    case 'FAILED':
      return { label: 'Failed', tone: 'danger' }
    case 'REFUNDED':
      return { label: 'Refunded', tone: 'muted' }
    case 'PENDING':
      return { label: 'Pending', tone: 'muted' }
    default:
      return { label: status, tone: 'muted' }
  }
}

export interface BillingContractRow {
  label: string
  value: string
  monospace?: boolean
}

export function buildSubscriptionContractRows(
  data: BillingEntitlementsResponse,
  activePlan: BillingPlanInfo
): BillingContractRow[] {
  const sub = data.subscription
  const statusInfo = resolveCanonicalStatusInfo(data)
  const rows: BillingContractRow[] = [
    { label: 'Active Plan', value: `${resolvePlanDisplayName(data.plan)} (${data.tier})` },
    { label: 'Contract State', value: statusInfo.label },
    {
      label: 'Plan Rate',
      value:
        activePlan.price > 0
          ? `${formatCurrencyAmount(activePlan.price, activePlan.currency)} / ${
              activePlan.interval === 'annual' ? 'year' : 'month'
            }`
          : 'Free',
    },
  ]

  if (sub?.billingInterval) {
    rows.push({
      label: 'Billing Interval',
      value: sub.billingInterval.charAt(0).toUpperCase() + sub.billingInterval.slice(1),
    })
  }

  if (sub?.provider || data.customer?.provider) {
    rows.push({
      label: 'Payment Gateway',
      value: sub?.provider || data.customer?.provider || 'RAZORPAY',
    })
  }

  if (sub?.providerSubscriptionId || sub?.id) {
    rows.push({
      label: 'Subscription ID',
      value: sub.providerSubscriptionId || sub.id,
      monospace: true,
    })
  }

  const customerId = sub?.providerCustomerId || data.customer?.providerCustomerId
  if (customerId) {
    rows.push({
      label: 'Customer ID',
      value: customerId,
      monospace: true,
    })
  }

  if (sub?.currentPeriodStart || sub?.currentPeriodEnd) {
    rows.push({
      label: 'Current Period',
      value: `${formatBillingDate(sub.currentPeriodStart)} – ${formatBillingDate(sub.currentPeriodEnd)}`,
    })
  }

  if (sub?.nextChargeAt) {
    rows.push({
      label: 'Next Charge Date',
      value: formatBillingDate(sub.nextChargeAt),
    })
  }

  if (typeof sub?.paidCount === 'number' || typeof sub?.totalCount === 'number') {
    const paidPart = typeof sub.paidCount === 'number' ? `${sub.paidCount} paid` : ''
    const totalPart = typeof sub.totalCount === 'number' ? `of ${sub.totalCount}` : ''
    const remPart =
      typeof sub.remainingCount === 'number' ? `(${sub.remainingCount} remaining)` : ''
    rows.push({
      label: 'Billing Cycles',
      value: [paidPart, totalPart, remPart].filter(Boolean).join(' '),
    })
  }

  const latestMethod =
    sub?.paymentMethod ||
    data.history?.find((tx) => Boolean(tx.method))?.method ||
    null
  if (latestMethod) {
    rows.push({
      label: 'Payment Method',
      value: latestMethod.toUpperCase(),
    })
  }

  if (sub) {
    rows.push({
      label: 'Renewal Status',
      value: sub.cancelAtPeriodEnd
        ? `Cancels on ${formatBillingDate(sub.currentPeriodEnd)}`
        : statusInfo.label === 'Active'
          ? 'Auto-renew active'
          : statusInfo.label,
    })
  }

  if (sub?.canceledAt) {
    rows.push({
      label: 'Canceled At',
      value: formatBillingDate(sub.canceledAt),
    })
  }

  if (sub?.isIntroductory || data.customer?.hasUsedIntroductoryOffer || data.isEligibleForIntro) {
    rows.push({
      label: 'Introductory Offer',
      value: sub?.isIntroductory
        ? 'Applied (First month ₹29)'
        : data.customer?.hasUsedIntroductoryOffer
          ? 'Previously used'
          : 'Eligible (First month ₹29)',
    })
  }

  if (sub?.createdAt) {
    rows.push({
      label: 'Subscribed Since',
      value: formatBillingDate(sub.createdAt),
    })
  }

  return rows
}
