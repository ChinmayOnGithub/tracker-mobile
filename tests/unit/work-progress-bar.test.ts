import { describe, expect, it } from 'bun:test'
import { computeWorkProgressSegments } from '@/features/work/workSummary'

describe('WorkProgressBar Segment Math', () => {
  it('computes completed and ongoing office percentages accurately within 0..100', () => {
    const seg = computeWorkProgressSegments(20, 5, 40)
    expect(seg.completedPercent).toBe(50)
    expect(seg.currentPercent).toBe(12.5)
    expect(seg.totalPercent).toBe(62.5)
  })

  it('caps combined segments cleanly at 100% so ongoing bar never overflows track', () => {
    const over = computeWorkProgressSegments(36, 10, 40)
    expect(over.completedPercent).toBe(90)
    expect(over.currentPercent).toBe(10)
    expect(over.totalPercent).toBe(100)
  })

  it('handles zero or invalid goals safely without NaN', () => {
    const zero = computeWorkProgressSegments(12, 4, 0)
    expect(zero).toEqual({ completedPercent: 0, currentPercent: 0, totalPercent: 0 })
  })
})
