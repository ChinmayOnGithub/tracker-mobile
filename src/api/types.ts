export interface MobileUser {
  id: string
  username: string
  email: string | null
  isOwner: boolean
  isPro?: boolean
  tier?: 'FREE' | 'PRO' | 'TEAM'
  plan?: string
}

export interface BillingCustomerInfo {
  provider: string
  providerCustomerId: string
  currency: string
  hasUsedIntroductoryOffer: boolean
  introductoryOfferClaimedAt: string | null
}

export interface BillingSubscription {
  id: string
  provider?: string
  providerSubscriptionId?: string
  providerCustomerId?: string | null
  status: string
  canonicalState?: string
  planId: string
  billingInterval?: string
  currentPeriodStart: string | null
  currentPeriodEnd: string | null
  nextChargeAt?: string | null
  contractStartAt?: string | null
  contractEndAt?: string | null
  paidCount?: number | null
  remainingCount?: number | null
  totalCount?: number | null
  paymentMethod?: string | null
  shortUrl?: string | null
  trialStart?: string | null
  trialEnd?: string | null
  cancelAtPeriodEnd: boolean
  canceledAt?: string | null
  isIntroductory?: boolean
  createdAt?: string | null
  updatedAt?: string | null
}

export interface BillingCapabilityItem {
  key: string
  name: string
  description: string
  moduleLabel?: string
  enabled: boolean
}

export interface BillingPlanInfo {
  id: 'FREE' | 'PRO_MONTHLY' | 'PRO_ANNUAL' | string
  tier: 'FREE' | 'PRO' | 'TEAM'
  name: string
  tagline: string
  price: number
  introductoryPrice?: number | null
  currency: string
  interval: 'monthly' | 'annual' | 'none'
  popular?: boolean
}

export interface BillingPaymentHistoryItem {
  id: string
  provider?: string
  amount: number
  currency: string
  status: string
  method: string | null
  paidAt: string | null
  createdAt?: string | null
  providerPaymentId: string
  providerSubscriptionId?: string | null
  plan?: string | null
  billingInterval?: string | null
}

export interface BillingEntitlementsResponse {
  isPro: boolean
  tier: 'FREE' | 'PRO' | 'TEAM'
  plan: string
  canonicalState?: string
  isEligibleForIntro?: boolean
  paymentsConfigured?: boolean
  features: Record<string, boolean>
  limits: Record<string, number>
  customer?: BillingCustomerInfo | null
  subscription: BillingSubscription | null
  capabilities?: BillingCapabilityItem[]
  plans?: BillingPlanInfo[]
  history?: BillingPaymentHistoryItem[]
}

export interface ActivityTemplate {
  id: string
  name: string
  category: string
  type: string
  icon: string
  color: string
  recurrenceType: string
  isActive: boolean
  sortOrder?: number
  notes?: string | null
  amount?: number | null
  scheduledTime?: string | null
  estimatedDuration?: number | null
  metadata?: string | Record<string, unknown> | null
  createdAt: string
  updatedAt: string
}

export interface ActivityLog {
  id: string
  activityId: string
  date: string
  status: string
  note: string | null
  amount: number | null
  payload?: unknown
  version?: number
  createdAt: string
  updatedAt: string
}

export interface CreateLogInput {
  id?: string
  activityId: string
  date: string
  status: string
  note?: string | null
  amount?: number | null
  payload?: Record<string, unknown>
}

export type ApiSuccess<T> = {
  success: true
  data: T
}

export interface ApiErrorDetail {
  code: string
  message: string
  details?: unknown
}

export type ApiFailure = {
  success: false
  error: ApiErrorDetail
}

export type ApiEnvelope<T> = ApiSuccess<T> | ApiFailure

export interface WorkSession {
  id: string
  userId: string
  date: string
  mode: 'office' | 'wfh'
  status: 'ACTIVE' | 'PAUSED' | 'COMPLETED'
  startedAt: string | null
  endedAt: string | null
  durationMinutes: number
  durationSeconds?: number
  version: number
  inTime?: string | null
  outTime?: string | null
  elapsedSeconds?: number
  loggingMode: 'timer' | 'manual'
  manualMinutes?: number
  createdAt?: string
  updatedAt?: string
}

export interface WorkSessionResponse {
  activeSession: WorkSession | null
  sessionForDate: WorkSession | null
  sessionsForDate?: WorkSession[]
  weekDates?: string[]
  weekStartDay?: 'monday' | 'sunday'
  weekSessions?: WorkSession[]
  rangeSessions?: WorkSession[]
  weeklyTotalHours?: number
  weeklyOfficeHours?: number
  weeklyWfhHours?: number
  weeklyGoal?: number
  serverNow?: string
}

export interface WeightRecord {
  id: string
  userId: string
  date: string
  weight: number
  notes?: string | null
  createdAt?: string
  updatedAt?: string
}

export interface CreateTemplateInput {
  name: string
  category: string
  type?: string
  priority?: string
  estimatedDuration?: number
  icon: string
  color: string
  notes?: string | null
  amount?: number | null
  recurrenceType: 'daily' | 'weekly' | 'monthly' | 'yearly' | 'custom' | 'milestone' | 'one_time'
  recurrenceInterval?: number | null
  recurrenceDaysOfWeek?: string | null
  recurrenceDayOfMonth?: number | null
  recurrenceMonth?: number | null
  targetDate?: string | null
  remindBeforeDays?: number | null
  scheduledTime?: string | null
  metadata?: Record<string, unknown> | null
}

export interface UpdateTemplateInput extends Partial<CreateTemplateInput> {
  isActive?: boolean
  sortOrder?: number
}

export interface JournalEntry {
  id: string
  userId: string
  journalDate: string
  content: string
  mood: string | null
  gratitude: string | null
  reflections: string | null
  lessonsLearned: string | null
  tomorrowPlan: string | null
  metadata?: Record<string, unknown> | null
  createdAt?: string
  updatedAt?: string
}

export interface NoteItem {
  id: string
  userId: string
  date: string
  title: string | null
  content: string
  version?: number
  createdAt?: string
  updatedAt?: string
}

export type BinEntityType = 'journal' | 'note' | 'activity_template' | 'weight' | 'leave' | 'vault'

export interface BinItem {
  id: string
  entityType: BinEntityType
  title: string
  preview?: string | null
  deletedAt: string
}

export interface VaultItem {
  id: string
  name: string
  title?: string
  searchName?: string | null
  mimeGroup?: string | null
  extension?: string | null
  fileSize?: number | null
  isFolder: boolean
  isFavorite: boolean
  parentId?: string | null
  createdAt: string
  updatedAt: string
}

export interface VaultBreadcrumb {
  id: string | null
  name: string
  title?: string
}

export type OnboardingStatus = 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED'

export interface OnboardingState {
  version: 1
  status: OnboardingStatus
  currentStep: number
  completedSteps: number[]
  taskSources: string[]
  calendarProvider: string | null
  workStartTime: string
  workEndTime: string
  planningStyle: string | null
  dailyCapacity: number
  focusAreas: string[]
  firstDayObjective: string
  timezone: string
  firstPlanActivityId: string | null
  momentum: number
  createdAt: string
  completedAt: string | null
}

export interface CalendarMonthSummaryDTO {
  date: string // "YYYY-MM-DD"
  taskCount: number
  eventCount: number
  workedHours: number
  highestPriorityTask: {
    id: string
    title: string
    priority: 'LOW' | 'MEDIUM' | 'NORMAL' | 'HIGH' | 'CRITICAL'
    color: string
  } | null
  hasJournal: boolean
  hasWeight: boolean
  hasLeave: boolean
  statusColor: string
}

export interface CalendarWeekEventDTO {
  id: string
  title: string
  start: string
  end: string
  allDay: boolean
  color: string | null
  type: string
  trackerArtifactId: string | null
  trackerArtifactType: string | null
  status?: string
}

export interface CalendarWeekDayDTO {
  date: string
  events: CalendarWeekEventDTO[]
  workedHours: number
  isLeave: boolean
}

export interface CalendarWeekDTO {
  days: CalendarWeekDayDTO[]
}

export interface CalendarDayEventDTO {
  id: string
  title: string
  start: string
  end: string
  allDay: boolean
  color: string | null
  type: string
  trackerArtifactId: string | null
  trackerArtifactType: string | null
  status: string
  description: string | null
}

export interface CalendarDayDTO {
  date: string
  events: CalendarDayEventDTO[]
  tasks: {
    id: string
    title: string
    status: string
    priority: string
    color: string
  }[]
  workedHours: number
  workStatus: 'office' | 'wfh' | 'cleared'
  workDetails: {
    inTime?: string
    outTime?: string
    hours?: number
  } | null
  journalEntry: {
    id: string
    title: string | null
    content: string
  } | null
  weight: number | null
  habits: {
    id: string
    name: string
    completed: boolean
    streak: number
  }[]
  isLeave: boolean
  leaveDetails: {
    type: string
    status: string
  } | null
}

export type LeaveType = 'CASUAL' | 'SICK' | 'PTO' | 'COMP_OFF' | 'HALF_DAY' | 'WFH'
export type LeaveStatus = 'PENDING' | 'APPROVED' | 'REJECTED'

export interface LeaveAllowance {
  id: string
  userId: string
  year: number
  leaveType: LeaveType
  allowance: number
  createdAt: string
  updatedAt: string
}

export interface LeaveRecord {
  id: string
  userId: string
  leaveType: LeaveType
  startDate: string
  endDate: string
  totalDays: number
  status: LeaveStatus
  notes: string | null
  createdAt: string
  updatedAt: string
}

export interface CreateLeaveInput {
  leaveType: LeaveType
  startDate: string
  endDate: string
  totalDays: number
  notes?: string
}

export interface UpdateLeaveAllowanceInput {
  leaveType: LeaveType
  year: number
  allowance: number
}

export interface LeaveDataResponse {
  year: number
  allowances: LeaveAllowance[]
  records: LeaveRecord[]
}

// -----------------------------------------------------------------------
// Settings – canonical client contract (mirrors /api/mobile/v1/settings)
// -----------------------------------------------------------------------

export interface TrackerMobileSettings {
  appearance: {
    /** AccentKey stored in SecureStore locally, synced to server */
    accent: string
    /** 'sm' | 'md' | 'lg' */
    fontSize: string
    /** 'none' | 'sm' | 'md' | 'lg' */
    rounded: string
    /** 'on' | 'off' */
    animations: string
    /** Shared display preference for clock values */
    timeFormat: '12h' | '24h'
  }
  workHours: {
    /** Hours per week target, 0–168 */
    weeklyGoal: number
    /** 'monday' | 'sunday' */
    startOfWeek: string
    /** 'HH:MM' */
    workingHoursStart: string
    /** 'HH:MM' */
    workingHoursEnd: string
  }
}

export interface SettingsResponse {
  settings: TrackerMobileSettings
}

export type SettingsPatch = {
  appearance?: Partial<TrackerMobileSettings['appearance']>
  workHours?: Partial<TrackerMobileSettings['workHours']>
}
