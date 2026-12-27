import { describe, expect, it } from 'bun:test'
import {
  FALLBACK_PLANS,
  buildSubscriptionContractRows,
  formatBillingDate,
  formatCurrencyAmount,
  resolveCanonicalStatusInfo,
  resolvePaymentStatusBadge,
  resolvePlanDisplayName,
  shortProviderId,
} from '@/features/billing/billing-presentation'

describe('Subscription & Billing Presentation Helpers', () => {
  it('maps canonical server plan IDs cleanly', () => {
    expect(resolvePlanDisplayName('PRO_ANNUAL')).toBe('Tracker Pro Annual')
    expect(resolvePlanDisplayName('PRO_MONTHLY')).toBe('Tracker Pro Monthly')
    expect(resolvePlanDisplayName('FREE')).toBe('Tracker Free')
    expect(resolvePlanDisplayName(null)).toBe('Tracker Free')
  })

  it('resolves canonical subscription status badges accurately', () => {
    expect(
      resolveCanonicalStatusInfo({
        plan: 'PRO_MONTHLY',
        canonicalState: 'ACTIVE',
        subscription: null,
      })
    ).toEqual({ label: 'Active', tone: 'success' })

    expect(
      resolveCanonicalStatusInfo({
        plan: 'PRO_ANNUAL',
        subscription: {
          id: 'sub-1',
          status: 'ACTIVE',
          planId: 'PRO_ANNUAL',
          currentPeriodStart: null,
          currentPeriodEnd: '2027-01-01T00:00:00.000Z',
          cancelAtPeriodEnd: true,
        },
      })
    ).toEqual({ label: 'Cancels at period end', tone: 'warning' })

    expect(
      resolveCanonicalStatusInfo({
        plan: 'FREE',
        canonicalState: 'FREE',
        subscription: null,
      })
    ).toEqual({ label: 'Free', tone: 'muted' })
  })

  it('formats payment statuses, provider IDs, currency, and dates cleanly', () => {
    expect(resolvePaymentStatusBadge('SUCCESS')).toEqual({ label: 'Paid', tone: 'success' })
    expect(resolvePaymentStatusBadge('FAILED')).toEqual({ label: 'Failed', tone: 'danger' })
    expect(resolvePaymentStatusBadge('REFUNDED')).toEqual({ label: 'Refunded', tone: 'muted' })

    expect(shortProviderId('pay_1234567890abcdef')).toBe('pay_123456…bcdef')
    expect(shortProviderId('sub_short')).toBe('sub_short')
    expect(shortProviderId(null)).toBe('—')

    expect(formatCurrencyAmount(99, 'INR')).toContain('99')
    expect(formatBillingDate(null)).toBe('—')
    expect(formatBillingDate('not-a-date')).toBe('—')
  })

  it('builds comprehensive read-only contract rows including Razorpay gateway fields', () => {
    const proAnnual = FALLBACK_PLANS.find((p) => p.id === 'PRO_ANNUAL')!
    const rows = buildSubscriptionContractRows(
      {
        isPro: true,
        tier: 'PRO',
        plan: 'PRO_ANNUAL',
        canonicalState: 'ACTIVE',
        features: {},
        limits: { active_activities: 10000, vault_storage: 10000 },
        customer: {
          provider: 'RAZORPAY',
          providerCustomerId: 'cust_AbCdEf123456',
          currency: 'INR',
          hasUsedIntroductoryOffer: true,
          introductoryOfferClaimedAt: '2025-09-27T00:00:00.000Z',
        },
        subscription: {
          id: 'db-sub-1',
          provider: 'RAZORPAY',
          providerSubscriptionId: 'sub_Rzp987654321',
          providerCustomerId: 'cust_AbCdEf123456',
          status: 'ACTIVE',
          canonicalState: 'ACTIVE',
          planId: 'PRO_ANNUAL',
          billingInterval: 'annual',
          currentPeriodStart: '2026-09-27T00:00:00.000Z',
          currentPeriodEnd: '2027-09-27T00:00:00.000Z',
          nextChargeAt: '2027-09-27T00:00:00.000Z',
          paidCount: 1,
          remainingCount: 9,
          totalCount: 10,
          paymentMethod: 'upi',
          cancelAtPeriodEnd: false,
          createdAt: '2025-09-27T00:00:00.000Z',
        },
      },
      proAnnual
    )

    const labels = rows.map((r) => r.label)
    expect(labels).toContain('Active Plan')
    expect(labels).toContain('Contract State')
    expect(labels).toContain('Subscription ID')
    expect(labels).toContain('Customer ID')
    expect(labels).toContain('Next Charge Date')
    expect(labels).toContain('Billing Cycles')
    expect(labels).toContain('Payment Method')

    const cyclesRow = rows.find((r) => r.label === 'Billing Cycles')
    expect(cyclesRow?.value).toBe('1 paid of 10 (9 remaining)')
    expect(rows.find((r) => r.label === 'Payment Method')?.value).toBe('UPI')
  })
})
