import { describe, expect, it } from 'bun:test'
import {
  buildManualWorkSessionPayload,
  buildStartWorkSessionPayload,
  buildWorkSessionMutationPayload,
  buildWorkSessionUpdatePayload,
} from '@/api/workSessionPayloads'

describe('Work-session API payload contract', () => {
  it('sends a stable UUID, local date, mode, and IANA timezone for timer starts', () => {
    expect(buildStartWorkSessionPayload({
      id: '2f1d7a8e-4b4c-4a55-9a0a-4dd4b3c52a10',
      date: '2026-12-17',
      mode: 'office',
      inTime: '09:15',
      timeZone: 'Asia/Kolkata',
    })).toEqual({
      id: '2f1d7a8e-4b4c-4a55-9a0a-4dd4b3c52a10',
      action: 'start',
      date: '2026-12-17',
      mode: 'office',
      inTime: '09:15',
      timeZone: 'Asia/Kolkata',
    })
  })

  it('uses a stable ID for manual entries so retries are idempotent', () => {
    expect(buildManualWorkSessionPayload({
      id: '2f1d7a8e-4b4c-4a55-9a0a-4dd4b3c52a10',
      date: '2026-12-17',
      mode: 'wfh',
      durationMinutes: 480,
    })).toEqual({
      id: '2f1d7a8e-4b4c-4a55-9a0a-4dd4b3c52a10',
      action: 'manual',
      date: '2026-12-17',
      mode: 'wfh',
      durationMinutes: 480,
    })
  })

  it('includes the revision and exact click timestamp for Finish', () => {
    const finishedAt = new Date('2026-12-17T13:42:05.123Z')
    expect(buildWorkSessionMutationPayload({
      id: 'session-1',
      action: 'finish',
      expectedVersion: 9,
      finishedAt,
      timeZone: 'Asia/Kolkata',
    })).toEqual({
      id: 'session-1',
      action: 'finish',
      expectedVersion: 9,
      finishedAt: '2026-12-17T13:42:05.123Z',
      timeZone: 'Asia/Kolkata',
    })
  })

  it('includes the current revision and timezone for pause and resume', () => {
    expect(buildWorkSessionMutationPayload({
      id: 'session-2',
      action: 'pause',
      expectedVersion: 3,
      timeZone: 'Asia/Kolkata',
    })).toEqual({ id: 'session-2', action: 'pause', expectedVersion: 3, timeZone: 'Asia/Kolkata' })
    expect(buildWorkSessionMutationPayload({
      id: 'session-2',
      action: 'resume',
      expectedVersion: 4,
      timeZone: 'Asia/Kolkata',
    })).toEqual({ id: 'session-2', action: 'resume', expectedVersion: 4, timeZone: 'Asia/Kolkata' })
  })

  it('sends timezone and revision when editing a saved timed or manual session', () => {
    expect(buildWorkSessionUpdatePayload({
      id: 'session-3',
      expectedVersion: 4,
      timeZone: 'Asia/Kolkata',
      mode: 'wfh',
      inTime: '09:00',
      outTime: '18:00',
    })).toEqual({
      id: 'session-3',
      action: 'update',
      expectedVersion: 4,
      timeZone: 'Asia/Kolkata',
      mode: 'wfh',
      inTime: '09:00',
      outTime: '18:00',
    })
    expect(buildWorkSessionUpdatePayload({
      id: 'session-4',
      expectedVersion: 2,
      timeZone: 'Asia/Kolkata',
      durationMinutes: 465,
    })).toEqual({
      id: 'session-4',
      action: 'update',
      expectedVersion: 2,
      timeZone: 'Asia/Kolkata',
      durationMinutes: 465,
    })
  })
})
