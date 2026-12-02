import { describe, expect, test } from 'vitest'
import { formatCountdown } from '../src/timeline'
import { chapterAt, chapters, isMusicHeld, isTourHeld, skipTarget, stops, TOUR_DURATION, tourPosition } from '../src/tour'

const stopTime = (number: number) => chapters[stops[number]].time

describe('the tour timeline', () => {
  test('lays the chapters end to end, so the last one finishes the tour', () => {
    chapters.forEach((chapter, index) => {
      const next = chapters[index + 1]
      expect(chapter.time + chapter.seconds).toBe(next ? next.time : TOUR_DURATION)
    })
  })

  test('opens on the Galaxy and zooms into the first stop within a few seconds', () => {
    expect(chapters[0].system).toBe(-1)
    expect(stopTime(0)).toBeGreaterThanOrEqual(4)
    expect(stopTime(0)).toBeLessThanOrEqual(6)
  })

  test('lists every chapter that zooms into a system as a stop', () => {
    expect(stops.map(index => chapters[index].system >= 0)).toEqual(stops.map(() => true))
    expect(stops).toHaveLength(chapters.filter(chapter => chapter.system >= 0).length)
  })
})

describe('chapterAt', () => {
  test('finds the chapter on show, holding the last one at the end', () => {
    expect(chapterAt(0)).toBe(0)
    expect(chapterAt(stopTime(0) - 0.01)).toBe(0)
    expect(chapterAt(stopTime(0))).toBe(stops[0])
    expect(chapterAt(TOUR_DURATION + 10)).toBe(chapters.length - 1)
  })
})

describe('tourPosition', () => {
  test('counts down to the first stop from the opening view', () => {
    const position = tourPosition(1)
    expect(position).toEqual({ index: 0, stopsReached: 0, nextStop: stops[0], remaining: stopTime(0) - 1 })
  })

  test('counts down to the next stop during a stop and the flight out after it', () => {
    const during = tourPosition(stopTime(0) + 5)
    expect(during.index).toBe(stops[0])
    expect(during.stopsReached).toBe(1)
    expect(during.nextStop).toBe(stops[1])
    expect(during.remaining).toBeCloseTo(stopTime(1) - stopTime(0) - 5)

    const between = tourPosition(stopTime(1) - 2)
    expect(between.index).toBe(stops[1] - 1)
    expect(between.nextStop).toBe(stops[1])
    expect(between.remaining).toBeCloseTo(2)
  })

  test('counts down to the end of the tour after the last stop', () => {
    const last = stopTime(stops.length - 1)
    const position = tourPosition(last + 1)
    expect(position.stopsReached).toBe(stops.length)
    expect(position.nextStop).toBe(-1)
    expect(position.remaining).toBeCloseTo(TOUR_DURATION - last - 1)
  })
})

describe('skipTarget', () => {
  test('jumps forward to the start of the next stop', () => {
    expect(skipTarget(0, 1)).toBe(stopTime(0))
    expect(skipTarget(stopTime(0) + 3, 1)).toBe(stopTime(1))
    expect(skipTarget(stopTime(1) - 1, 1)).toBe(stopTime(1))
  })

  test('jumps from the last stop to the closing view, and from there to the end', () => {
    const closing = chapters[chapters.length - 1].time
    expect(skipTarget(stopTime(stops.length - 1) + 1, 1)).toBe(closing)
    expect(skipTarget(closing + 1, 1)).toBe(TOUR_DURATION)
  })

  test('jumps back to the start of the current stop, or to the stop before it near the start', () => {
    expect(skipTarget(stopTime(1) + 10, -1)).toBe(stopTime(1))
    expect(skipTarget(stopTime(1) + 1, -1)).toBe(stopTime(0))
    expect(skipTarget(stopTime(1) - 1, -1)).toBe(stopTime(0))
    expect(skipTarget(stopTime(0) + 1, -1)).toBe(0)
    expect(skipTarget(1, -1)).toBe(0)
  })
})

describe('formatCountdown', () => {
  test('rounds up to whole seconds, so it reads 0:01 until the moment arrives', () => {
    expect(formatCountdown(0.2)).toBe('0:01')
    expect(formatCountdown(26)).toBe('0:26')
    expect(formatCountdown(75.1)).toBe('1:16')
    expect(formatCountdown(0)).toBe('0:00')
    expect(formatCountdown(-3)).toBe('0:00')
  })
})

describe('isTourHeld and isMusicHeld', () => {
  test('a pause holds the tour, except with reduced motion, where the scene starts paused', () => {
    expect(isTourHeld(true, false)).toBe(true)
    expect(isTourHeld(true, true)).toBe(false)
    expect(isTourHeld(false, false)).toBe(false)
  })

  test('the music rests while paused outside a tour', () => {
    expect(isMusicHeld(true, false, false)).toBe(true)
    expect(isMusicHeld(true, false, true)).toBe(true)
    expect(isMusicHeld(false, false, true)).toBe(false)
  })

  test('the music plays on through a tour that keeps running while paused under reduced motion', () => {
    expect(isMusicHeld(true, true, true)).toBe(false)
  })

  test('the music rests with a tour that a pause holds', () => {
    expect(isMusicHeld(true, true, false)).toBe(true)
    expect(isMusicHeld(false, true, false)).toBe(false)
  })
})
