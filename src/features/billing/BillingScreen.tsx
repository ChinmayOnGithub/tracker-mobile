import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { router, useFocusEffect } from 'expo-router'
import { trackerApi } from '@/api/client'
import type {
  BillingCapabilityItem,
  BillingEntitlementsResponse,
  BillingPaymentHistoryItem,
} from '@/api/types'
import { useEntitlements } from '@/auth/EntitlementProvider'
import { Card } from '@/components/Card'
import { InlineNotice } from '@/components/InlineNotice'
import { LoadingState } from '@/components/LoadingState'
import { Screen } from '@/components/Screen'
import { TrackerIcon, type TrackerIconName } from '@/components/TrackerIcon'
import { useTheme } from '@/theme/ThemeContext'
import { layout, radius, spacing, typography, type ThemeColors } from '@/theme/tokens'
import {
  FALLBACK_PLANS,
  buildSubscriptionContractRows,
  formatBillingDate,
  formatCurrencyAmount,
  resolveCanonicalStatusInfo,
  resolvePaymentStatusBadge,
  resolvePlanDisplayName,
  shortProviderId,
} from './billing-presentation'

const CAPABILITY_DEFINITIONS: readonly {
  key: string
  name: string
  description: string
  icon: TrackerIconName
}[] = [
    {
      key: 'advanced_calendar',
      name: 'Advanced Calendar',
      description: 'Two-way Google Calendar synchronization and supported writebacks.',
      icon: 'calendar',
    },
    {
      key: 'advanced_journal',
      name: 'Advanced Journal',
      description: 'Journal daily writing and multi-format archive export (JSON, Markdown).',
      icon: 'journal',
    },
    {
      key: 'unlimited_notes',
      name: 'Notes & Workspace',
      description: 'Notes creation, rich formatting, and deep search history.',
      icon: 'notes',
    },
    {
      key: 'advanced_vault',
      name: 'Advanced Vault',
      description: 'Higher storage limits and secure file operations.',
      icon: 'vault',
    },
    {
      key: 'priority_sync',
      name: 'Priority Sync',
      description: 'Priority cloud sync and offline conflict resolution.',
      icon: 'refresh',
    },
  ]

export function BillingScreen() {
  const ctx = useEntitlements()
  const { colors } = useTheme()
  const styles = useMemo(() => createStyles(colors), [colors])

  const [billing, setBilling] = useState<BillingEntitlementsResponse | null>(null)
  const billingRef = useRef<BillingEntitlementsResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [fetchError, setFetchError] = useState<string | null>(null)
  const refreshEntitlementsRef = useRef(ctx.refreshEntitlements)
  useEffect(() => {
    refreshEntitlementsRef.current = ctx.refreshEntitlements
  }, [ctx.refreshEntitlements])

  const loadBilling = useCallback(async (isPull = false) => {
    if (isPull) setRefreshing(true)
    else if (!billingRef.current) setLoading(true)
    setFetchError(null)

    try {
      const res = await trackerApi.getBilling()
      billingRef.current = res
      setBilling(res)
      void refreshEntitlementsRef.current()
    } catch (err) {
      setFetchError(
        err instanceof Error
          ? err.message
          : 'Unable to fetch subscription details from server.'
      )
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useFocusEffect(
    useCallback(() => {
      void loadBilling(false)
    }, [loadBilling])
  )

  const effectiveData: BillingEntitlementsResponse = useMemo(() => {
    if (billing) return billing
    return {
      isPro: ctx.isPro,
      tier: ctx.tier,
      plan: ctx.plan,
      features: ctx.features,
      limits: ctx.limits,
      subscription: ctx.subscription,
    }
  }, [billing, ctx.isPro, ctx.tier, ctx.plan, ctx.features, ctx.limits, ctx.subscription])

  const activePlanId = (
    effectiveData.plan ||
    effectiveData.subscription?.planId ||
    'FREE'
  ).toUpperCase()
  const isPro = Boolean(effectiveData.isPro)
  const sub = effectiveData.subscription
  const plans = billing?.plans && billing.plans.length > 0 ? billing.plans : FALLBACK_PLANS
  const activePlanConfig = plans.find((p) => p.id === activePlanId) || plans[0]
  const statusInfo = resolveCanonicalStatusInfo(effectiveData)
  const isCancelScheduled =
    statusInfo.label === 'Cancels at period end' || Boolean(sub?.cancelAtPeriodEnd)

  const contractRows = useMemo(
    () => buildSubscriptionContractRows(effectiveData, activePlanConfig),
    [effectiveData, activePlanConfig]
  )

  const capabilityRows: Array<BillingCapabilityItem & { icon: TrackerIconName }> = useMemo(() => {
    if (billing?.capabilities && billing.capabilities.length > 0) {
      return billing.capabilities.map((cap) => {
        const def = CAPABILITY_DEFINITIONS.find((d) => d.key === cap.key)
        return {
          ...cap,
          icon: def?.icon || 'shield',
        }
      })
    }
    return CAPABILITY_DEFINITIONS.map((def) => ({
      key: def.key,
      name: def.name,
      description: def.description,
      icon: def.icon,
      enabled: isPro || Boolean(effectiveData.features?.[def.key]),
    }))
  }, [billing?.capabilities, effectiveData.features, isPro])

  const quotaRows = useMemo(
    () => [
      {
        label: 'Active Activities Capacity',
        value: (effectiveData.limits?.active_activities ?? (isPro ? 10000 : 10)).toLocaleString(),
      },
      {
        label: 'Secure Vault Files',
        value: (effectiveData.limits?.vault_storage ?? (isPro ? 10000 : 10)).toLocaleString(),
      },
      {
        label: 'Daily Task Creations',
        value: (effectiveData.limits?.tasks_created_daily ?? (isPro ? 10000 : 50)).toLocaleString(),
      },
      {
        label: 'Daily Calendar Events',
        value: (
          effectiveData.limits?.calendar_events_created_daily ?? (isPro ? 10000 : 5)
        ).toLocaleString(),
      },
    ],
    [effectiveData.limits, isPro]
  )

  const hasHistoryField = Array.isArray(billing?.history)
  const history: BillingPaymentHistoryItem[] = billing?.history ?? []

  const statusColors = (tone: 'success' | 'warning' | 'danger' | 'muted') => {
    if (tone === 'success') return { bg: colors.emeraldSubtle, fg: colors.emerald }
    if (tone === 'warning') return { bg: colors.warningSubtle, fg: colors.warning }
    if (tone === 'danger') return { bg: colors.dangerSubtle, fg: colors.danger }
    return { bg: colors.surfaceRaised, fg: colors.textMuted }
  }

  const showPaymentDetail = (tx: BillingPaymentHistoryItem) => {
    const badge = resolvePaymentStatusBadge(tx.status)
    const details = [
      `Amount: ${formatCurrencyAmount(tx.amount, tx.currency)}`,
      `Status: ${badge.label}`,
      `Date: ${formatBillingDate(tx.paidAt || tx.createdAt)}`,
      tx.plan ? `Plan: ${resolvePlanDisplayName(tx.plan)}` : null,
      tx.method ? `Method: ${tx.method.toUpperCase()}` : null,
      `Payment ID: ${tx.providerPaymentId}`,
      tx.providerSubscriptionId || sub?.providerSubscriptionId
        ? `Subscription ID: ${tx.providerSubscriptionId || sub?.providerSubscriptionId}`
        : null,
    ]
      .filter(Boolean)
      .join('\n')

    Alert.alert('Transaction Record', details)
  }

  const renderHeader = () => (
    <View style={styles.header}>
      <View style={styles.topRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go back"
          hitSlop={8}
          onPress={() => router.back()}
          style={styles.back}
        >
          <TrackerIcon name="chevron-left" size="sm" color={colors.textMuted} />
          <Text style={styles.backText}>Back</Text>
        </Pressable>

        <TouchableOpacity
          onPress={() => void loadBilling(true)}
          disabled={refreshing}
          style={styles.refreshBtn}
          accessibilityRole="button"
          accessibilityLabel="Refresh subscription and payments"
        >
          <TrackerIcon name="refresh" size="xs" color={colors.primary} />
          <Text style={styles.refreshText}>{refreshing ? 'Syncing…' : 'Refresh'}</Text>
        </TouchableOpacity>
      </View>

      <Text style={styles.title}>Subscription & Billing</Text>
      <Text style={styles.subtitle}>
        Read-only subscription contract, entitlements, and Razorpay billing records synced from your Tracker account.
      </Text>
    </View>
  )

  if (loading && !billing && !refreshing) {
    return (
      <Screen>
        {renderHeader()}
        <LoadingState message="Fetching subscription contract..." />
      </Screen>
    )
  }

  const activeBadgeStyle = statusColors(statusInfo.tone)

  return (
    <Screen onRefresh={() => void loadBilling(true)} refreshing={refreshing}>
      {renderHeader()}

      {fetchError ? (
        <InlineNotice
          tone="warning"
          title="Could not refresh billing data"
          message={fetchError}
          actionLabel="Retry"
          onAction={() => void loadBilling(true)}
        />
      ) : null}

      {/* Read-Only Active Plan Overview */}
      <Card style={[styles.heroCard, isPro && { borderColor: colors.primary }]}>
        <View style={styles.heroTopRow}>
          <View
            style={[
              styles.heroIconWrap,
              { backgroundColor: isPro ? colors.warningSubtle : colors.primarySubtle },
            ]}
          >
            <TrackerIcon
              name={isPro ? 'crown' : 'shield'}
              size="sm"
              color={isPro ? colors.warning : colors.primary}
            />
          </View>
          <View style={styles.heroCopy}>
            <View style={styles.heroTitleRow}>
              <Text style={styles.heroPlanTitle}>{resolvePlanDisplayName(activePlanId)}</Text>
              <View style={[styles.badgePill, { backgroundColor: activeBadgeStyle.bg }]}>
                <Text style={[styles.badgeText, { color: activeBadgeStyle.fg }]}>
                  {statusInfo.label}
                </Text>
              </View>
              <View style={[styles.badgePill, { backgroundColor: colors.surfaceRaised }]}>
                <Text style={[styles.badgeText, { color: colors.textSubtle }]}>READ-ONLY</Text>
              </View>
            </View>
            <Text style={styles.heroTagline}>{activePlanConfig.tagline}</Text>
          </View>
        </View>

        {isCancelScheduled && sub?.currentPeriodEnd ? (
          <InlineNotice
            tone="warning"
            title="Cancellation scheduled"
            message={`Your Pro entitlements remain active until ${formatBillingDate(sub.currentPeriodEnd)}.`}
          />
        ) : null}
      </Card>

      {/* Subscription Contract Details Table */}
      <View style={styles.sectionBlock}>
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>SUBSCRIPTION CONTRACT</Text>
          <Text style={styles.sectionCount}>Authoritative record</Text>
        </View>
        <Card style={styles.tableCard}>
          {contractRows.map((row, idx) => (
            <View
              key={row.label}
              style={[
                styles.kvRow,
                idx > 0 && styles.rowBorder,
                idx % 2 === 1 && styles.rowAlt,
              ]}
            >
              <Text style={styles.kvLabel}>{row.label}</Text>
              <Text
                style={[styles.kvValue, row.monospace && styles.monoText]}
                selectable
              >
                {row.value}
              </Text>
            </View>
          ))}
        </Card>
      </View>

      {/* Billing History Table (Web Parity) */}
      <View style={styles.sectionBlock}>
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>BILLING HISTORY</Text>
          <Text style={styles.sectionCount}>
            {hasHistoryField
              ? `${history.length} transaction${history.length === 1 ? '' : 's'}`
              : 'Pending server sync'}
          </Text>
        </View>

        {!hasHistoryField && billing ? (
          <InlineNotice
            tone="info"
            title="Billing history awaiting backend update"
            message="Your active subscription is shown above, but the connected server endpoint did not return the transaction history list yet. Deploying the updated backend route will populate all payment records here."
          />
        ) : history.length === 0 ? (
          <Card style={styles.emptyHistoryCard}>
            <TrackerIcon name="clock" size="md" color={colors.textSubtle} />
            <Text style={styles.emptyHistoryTitle}>No billing transactions found</Text>
            <Text style={styles.emptyHistorySub}>
              No payment records exist in the database for this account yet.
            </Text>
          </Card>
        ) : (
          <Card style={styles.tableCard}>
            <ScrollView horizontal showsHorizontalScrollIndicator>
              <View>
                {/* Table Header */}
                <View style={styles.tableHeaderRow}>
                  <Text style={[styles.thCell, styles.colDate]}>DATE</Text>
                  <Text style={[styles.thCell, styles.colAmount]}>AMOUNT</Text>
                  <Text style={[styles.thCell, styles.colStatus]}>STATUS</Text>
                  <Text style={[styles.thCell, styles.colPlan]}>PLAN</Text>
                  <Text style={[styles.thCell, styles.colMethod]}>METHOD</Text>
                  <Text style={[styles.thCell, styles.colId]}>PAYMENT</Text>
                  <Text style={[styles.thCell, styles.colId]}>SUBSCRIPTION</Text>
                </View>

                {/* Table Body */}
                {history.map((tx, idx) => {
                  const badge = resolvePaymentStatusBadge(tx.status)
                  const badgeColors = statusColors(badge.tone)
                  const subIdValue = tx.providerSubscriptionId || sub?.providerSubscriptionId

                  return (
                    <TouchableOpacity
                      key={tx.id}
                      activeOpacity={0.75}
                      onPress={() => showPaymentDetail(tx)}
                      style={[
                        styles.tableBodyRow,
                        styles.rowBorder,
                        idx % 2 === 1 && styles.rowAlt,
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel={`View payment ${tx.providerPaymentId}`}
                    >
                      <Text style={[styles.tdText, styles.colDate]}>
                        {formatBillingDate(tx.paidAt || tx.createdAt)}
                      </Text>
                      <Text style={[styles.tdStrong, styles.colAmount]}>
                        {formatCurrencyAmount(tx.amount, tx.currency)}
                      </Text>
                      <View style={styles.colStatus}>
                        <View style={[styles.badgePill, { backgroundColor: badgeColors.bg }]}>
                          <Text style={[styles.badgeText, { color: badgeColors.fg }]}>
                            {badge.label}
                          </Text>
                        </View>
                      </View>
                      <Text style={[styles.tdMuted, styles.colPlan]}>
                        {tx.plan ? resolvePlanDisplayName(tx.plan).replace('Tracker ', '') : '—'}
                      </Text>
                      <Text style={[styles.tdMuted, styles.colMethod]}>
                        {tx.method ? tx.method.toUpperCase() : '—'}
                      </Text>
                      <Text style={[styles.tdMono, styles.colId]}>
                        {shortProviderId(tx.providerPaymentId)}
                      </Text>
                      <Text style={[styles.tdMono, styles.colId]}>
                        {subIdValue ? shortProviderId(subIdValue) : '—'}
                      </Text>
                    </TouchableOpacity>
                  )
                })}
              </View>
            </ScrollView>
          </Card>
        )}
      </View>

      {/* Plan Capabilities Table - I think this is not needed */}
      {/* <View style={styles.sectionBlock}>
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>PLAN CAPABILITIES</Text>
          <Text style={styles.sectionCount}>From active entitlement set</Text>
        </View>
        <Card style={styles.tableCard}>
          <View style={styles.tableHeaderRow}>
            <Text style={[styles.thCell, styles.flexCap]}>CAPABILITY</Text>
            <Text style={[styles.thCell, styles.capStatusCol]}>ENTITLEMENT</Text>
          </View>
          {capabilityRows.map((cap, idx) => (
            <View
              key={cap.key}
              style={[
                styles.capTableRow,
                styles.rowBorder,
                idx % 2 === 1 && styles.rowAlt,
              ]}
            >
              <View style={styles.capLeft}>
                <View
                  style={[
                    styles.capIconWrap,
                    {
                      backgroundColor: cap.enabled
                        ? colors.emeraldSubtle
                        : colors.surfaceRaised,
                    },
                  ]}
                >
                  <TrackerIcon
                    name={cap.icon}
                    size="xs"
                    color={cap.enabled ? colors.emerald : colors.textMuted}
                  />
                </View>
                <View style={styles.copyFlex}>
                  <Text style={styles.capName}>{cap.name}</Text>
                  <Text style={styles.capDesc}>{cap.description}</Text>
                </View>
              </View>
              <View
                style={[
                  styles.badgePill,
                  {
                    backgroundColor: cap.enabled
                      ? colors.emeraldSubtle
                      : colors.surfaceRaised,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.badgeText,
                    { color: cap.enabled ? colors.emerald : colors.textMuted },
                  ]}
                >
                  {cap.enabled ? 'Included' : 'Not included'}
                </Text>
              </View>
            </View>
          ))}
        </Card>
      </View> */}

      {/* Quotas Table - I think this is also not needed (intention is it only show the necessary)*/}
      {/* <View style={styles.sectionBlock}>
        <Text style={styles.sectionTitle}>PLAN QUOTAS & LIMITS</Text>
        <Card style={styles.tableCard}>
          {quotaRows.map((q, idx) => (
            <View
              key={q.label}
              style={[
                styles.kvRow,
                idx > 0 && styles.rowBorder,
                idx % 2 === 1 && styles.rowAlt,
              ]}
            >
              <Text style={styles.kvLabel}>{q.label}</Text>
              <Text style={styles.kvValue}>{q.value}</Text>
            </View>
          ))}
        </Card>
      </View> */}

      {/* Plans Reference Table (Read-Only)  - this is redandant as its already shown at top*/}
      {/* <View style={styles.sectionBlock}>
        <Text style={styles.sectionTitle}>PLANS CATALOG</Text>
        <Card style={styles.tableCard}>
          <View style={styles.tableHeaderRow}>
            <Text style={[styles.thCell, styles.flexCap]}>PLAN</Text>
            <Text style={[styles.thCell, styles.rateCol]}>RATE</Text>
            <Text style={[styles.thCell, styles.planStatusCol]}>STATUS</Text>
          </View>
          {plans.map((plan, idx) => {
            const isCurrent = plan.id === activePlanId
            return (
              <View
                key={plan.id}
                style={[
                  styles.capTableRow,
                  styles.rowBorder,
                  idx % 2 === 1 && styles.rowAlt,
                  isCurrent && { backgroundColor: colors.primarySubtle },
                ]}
              >
                <View style={styles.copyFlex}>
                  <Text style={styles.capName}>{plan.name}</Text>
                  <Text style={styles.capDesc}>{plan.tagline}</Text>
                </View>
                <View style={styles.rateCol}>
                  <Text style={styles.tdStrong}>
                    {plan.price > 0
                      ? formatCurrencyAmount(plan.price, plan.currency)
                      : '₹0'}
                  </Text>
                  <Text style={styles.cadenceText}>
                    {plan.interval === 'annual'
                      ? '/ year'
                      : plan.interval === 'monthly'
                        ? '/ month'
                        : 'forever'}
                  </Text>
                </View>
                <View style={styles.planStatusCol}>
                  {isCurrent ? (
                    <View style={[styles.badgePill, { backgroundColor: colors.primary }]}>
                      <Text style={[styles.badgeText, { color: colors.white }]}>ACTIVE</Text>
                    </View>
                  ) : (
                    <Text style={styles.tdMuted}>—</Text>
                  )}
                </View>
              </View>
            )
          })}
        </Card>
      </View> */}
    </Screen>
  )
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    header: {
      gap: spacing.xs,
    },
    topRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    back: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      minHeight: layout.minTouchTarget,
      paddingRight: spacing.sm,
    },
    backText: {
      color: colors.textMuted,
      fontSize: typography.sm.fontSize,
      fontWeight: '600',
    },
    refreshBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      minHeight: 38,
      paddingHorizontal: spacing.sm,
      borderRadius: radius.full,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    refreshText: {
      color: colors.primary,
      fontSize: typography.xs.fontSize,
      fontWeight: '700',
    },
    title: {
      color: colors.text,
      fontSize: typography.hero.fontSize,
      lineHeight: typography.hero.lineHeight,
      fontWeight: '800',
    },
    subtitle: {
      color: colors.textMuted,
      fontSize: typography.sm.fontSize,
      lineHeight: typography.sm.lineHeight,
    },
    heroCard: {
      padding: spacing.md,
      gap: spacing.sm,
    },
    heroTopRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
    },
    heroIconWrap: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
    },
    heroCopy: {
      flex: 1,
      gap: 4,
    },
    heroTitleRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: spacing.xs,
    },
    heroPlanTitle: {
      color: colors.text,
      fontSize: typography.lg.fontSize,
      fontWeight: '800',
    },
    heroTagline: {
      color: colors.textMuted,
      fontSize: typography.xs.fontSize,
      lineHeight: typography.xs.lineHeight,
    },
    badgePill: {
      alignSelf: 'flex-start',
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: radius.sm,
    },
    badgeText: {
      fontSize: 10,
      fontWeight: '800',
      letterSpacing: 0.3,
    },
    sectionBlock: {
      gap: spacing.xs,
    },
    sectionHeaderRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    sectionTitle: {
      color: colors.textMuted,
      fontSize: 11,
      fontWeight: '800',
      letterSpacing: 0.6,
    },
    sectionCount: {
      color: colors.textSubtle,
      fontSize: typography.xs.fontSize,
      fontWeight: '600',
    },
    tableCard: {
      padding: 0,
      overflow: 'hidden',
    },
    kvRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm + 2,
      gap: spacing.md,
    },
    rowBorder: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
    },
    rowAlt: {
      backgroundColor: colors.surfaceRaised,
    },
    kvLabel: {
      color: colors.textMuted,
      fontSize: typography.xs.fontSize,
      fontWeight: '600',
      minWidth: 115,
    },
    kvValue: {
      flex: 1,
      textAlign: 'right',
      color: colors.text,
      fontSize: typography.xs.fontSize,
      fontWeight: '700',
    },
    monoText: {
      fontFamily: 'monospace',
      fontSize: 11,
    },
    tableHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surfaceRaised,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      gap: spacing.sm,
    },
    tableBodyRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm + 2,
      gap: spacing.sm,
      minHeight: layout.minTouchTarget,
    },
    thCell: {
      color: colors.textSubtle,
      fontSize: 10,
      fontWeight: '800',
      letterSpacing: 0.5,
    },
    tdText: {
      color: colors.text,
      fontSize: typography.xs.fontSize,
      fontWeight: '500',
    },
    tdStrong: {
      color: colors.text,
      fontSize: typography.xs.fontSize,
      fontWeight: '800',
    },
    tdMuted: {
      color: colors.textMuted,
      fontSize: typography.xs.fontSize,
    },
    tdMono: {
      color: colors.text,
      fontFamily: 'monospace',
      fontSize: 11,
    },
    colDate: { width: 96 },
    colAmount: { width: 84 },
    colStatus: { width: 78 },
    colPlan: { width: 94 },
    colMethod: { width: 74 },
    colId: { width: 132 },
    flexCap: { flex: 1 },
    capStatusCol: { width: 92, textAlign: 'right' },
    rateCol: { width: 88, alignItems: 'flex-end', textAlign: 'right' },
    planStatusCol: { width: 68, alignItems: 'flex-end', textAlign: 'right' },
    capTableRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm + 2,
      gap: spacing.sm,
    },
    capLeft: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    capIconWrap: {
      width: 32,
      height: 32,
      borderRadius: 8,
      alignItems: 'center',
      justifyContent: 'center',
    },
    copyFlex: {
      flex: 1,
      gap: 2,
    },
    capName: {
      color: colors.text,
      fontSize: typography.xs.fontSize,
      fontWeight: '700',
    },
    capDesc: {
      color: colors.textMuted,
      fontSize: 11,
      lineHeight: 15,
    },
    cadenceText: {
      color: colors.textSubtle,
      fontSize: 10,
      fontWeight: '600',
    },
    emptyHistoryCard: {
      padding: spacing.lg,
      alignItems: 'center',
      gap: spacing.xs,
    },
    emptyHistoryTitle: {
      color: colors.text,
      fontSize: typography.sm.fontSize,
      fontWeight: '700',
      marginTop: spacing.xs,
    },
    emptyHistorySub: {
      color: colors.textMuted,
      fontSize: typography.xs.fontSize,
      textAlign: 'center',
      lineHeight: typography.xs.lineHeight,
    },
  })
}
