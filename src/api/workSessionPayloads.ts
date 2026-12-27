export type WorkMode = 'office' | 'wfh'

export function buildStartWorkSessionPayload(input: {
  id: string
  date: string
  mode: WorkMode
  inTime?: string
  timeZone: string
}) {
  return { id: input.id, action: 'start' as const, date: input.date, mode: input.mode, inTime: input.inTime, timeZone: input.timeZone }
}

export function buildManualWorkSessionPayload(input: {
  id: string
  date: string
  mode: WorkMode
  durationMinutes?: number
  inTime?: string
  outTime?: string
  timeZone?: string
}) {
  return {
    id: input.id,
    action: 'manual' as const,
    date: input.date,
    mode: input.mode,
    ...(input.durationMinutes !== undefined ? { durationMinutes: input.durationMinutes } : {}),
    ...(input.inTime ? { inTime: input.inTime } : {}),
    ...(input.outTime ? { outTime: input.outTime } : {}),
    ...(input.timeZone ? { timeZone: input.timeZone } : {}),
  }
}

export function buildWorkSessionMutationPayload(input: {
  id: string
  action: 'pause' | 'resume' | 'finish'
  expectedVersion: number
  timeZone?: string
  finishedAt?: Date
}) {
  return {
    id: input.id,
    action: input.action,
    expectedVersion: input.expectedVersion,
    ...(input.timeZone ? { timeZone: input.timeZone } : {}),
    ...(input.action === 'finish'
      ? { finishedAt: (input.finishedAt ?? new Date()).toISOString() }
      : {}),
  }
}

export function buildWorkSessionUpdatePayload(input: {
  id: string
  expectedVersion: number
  timeZone: string
  mode?: WorkMode
  durationMinutes?: number
  inTime?: string
  outTime?: string
}) {
  return { id: input.id, action: 'update' as const, expectedVersion: input.expectedVersion, timeZone: input.timeZone, ...(input.mode ? { mode: input.mode } : {}), ...(input.durationMinutes !== undefined ? { durationMinutes: input.durationMinutes } : {}), ...(input.inTime !== undefined ? { inTime: input.inTime } : {}), ...(input.outTime !== undefined ? { outTime: input.outTime } : {}) }
}
