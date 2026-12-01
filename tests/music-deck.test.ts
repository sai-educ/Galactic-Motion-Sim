import { describe, expect, test } from 'vitest'
import { IDLE_DECK, loopSeam, reduceDeck, type Cue, type DeckCommand, type DeckEvent, type DeckState } from '../src/music-deck'

const cue = (url: string, overrides: Partial<Cue> = {}): Cue =>
  ({ url, level: 0.5, fadeIn: 4, fadeOut: 3, loop: true, ...overrides })

const sol = cue('sol.mp3')
const sirius = cue('sirius.mp3')
const swell = cue('zoom-1.mp3', { loop: false, fadeIn: 0.4, fadeOut: 1.6 })

function run(state: DeckState, ...events: DeckEvent[]) {
  return events.reduce((result, event) => {
    const next = reduceDeck(result.state, event)
    return { state: next.state, commands: [...result.commands, ...next.commands] }
  }, { state, commands: [] as DeckCommand[] })
}

const request = (next?: Cue): DeckEvent => ({ type: 'request', cue: next })
const silent: DeckEvent = { type: 'silent' }

describe('reduceDeck', () => {
  test('starts a cue straight away from silence', () => {
    const result = reduceDeck(IDLE_DECK, request(sol))
    expect(result.commands).toEqual([{ type: 'start', cue: sol }])
    expect(result.state).toEqual({ current: sol, leaving: false })
  })

  test('eases the current cue out before the next one starts', () => {
    const asked = run({ current: sol, leaving: false }, request(sirius))
    expect(asked.commands).toEqual([{ type: 'ease-out', seconds: sol.fadeOut }])
    expect(asked.state).toEqual({ current: sol, leaving: true, next: sirius })

    const done = reduceDeck(asked.state, silent)
    expect(done.commands).toEqual([{ type: 'start', cue: sirius }])
    expect(done.state).toEqual({ current: sirius, leaving: false })
  })

  test('uses the leaving cue’s own fade, so a swell lets go faster than a theme', () => {
    const result = reduceDeck({ current: swell, leaving: false }, request(sol))
    expect(result.commands).toEqual([{ type: 'ease-out', seconds: swell.fadeOut }])
  })

  test('keeps only the latest request while a cue eases out', () => {
    const result = run({ current: sol, leaving: false }, request(swell), request(sirius), silent)
    expect(result.commands).toEqual([
      { type: 'ease-out', seconds: sol.fadeOut },
      { type: 'start', cue: sirius },
    ])
  })

  test('falls quiet when silence is asked for', () => {
    const result = run({ current: sol, leaving: false }, request(undefined), silent)
    expect(result.commands).toEqual([{ type: 'ease-out', seconds: sol.fadeOut }])
    expect(result.state).toEqual(IDLE_DECK)
  })

  test('eases a leaving cue back up when it is asked for again, instead of starting it over', () => {
    const result = run({ current: sol, leaving: false }, request(undefined), request(swell), request(sol))
    expect(result.commands).toEqual([
      { type: 'ease-out', seconds: sol.fadeOut },
      { type: 'ease-back', cue: sol },
    ])
    expect(result.state).toEqual({ current: sol, leaving: false })
  })

  test('leaves the current cue alone when it is asked for again', () => {
    const result = reduceDeck({ current: sol, leaving: false }, request(sol))
    expect(result.commands).toEqual([])
    expect(result.state).toEqual({ current: sol, leaving: false })
  })

  test('goes idle when a cue that does not loop finishes on its own', () => {
    const result = run(IDLE_DECK, request(swell), silent)
    expect(result.state).toEqual(IDLE_DECK)
  })

  test('ignores silence and silent requests when nothing is playing', () => {
    expect(reduceDeck(IDLE_DECK, silent)).toEqual({ state: IDLE_DECK, commands: [] })
    expect(reduceDeck(IDLE_DECK, request(undefined))).toEqual({ state: IDLE_DECK, commands: [] })
  })

  test('never has two cues sounding at once, whatever the order of events', () => {
    const cues = [sol, sirius, swell, undefined]
    let seed = 7
    const random = () => {
      seed = (seed * 16807) % 2147483647
      return seed / 2147483647
    }
    let state = IDLE_DECK
    let sounding = 0
    for (let step = 0; step < 5000; step++) {
      // Silence only arrives from a cue that is playing: its fade ended, or the track did.
      const event: DeckEvent = random() < 0.35 && state.current
        ? silent
        : request(cues[Math.floor(random() * cues.length)])
      if (event.type === 'silent') sounding--
      const result = reduceDeck(state, event)
      state = result.state
      for (const command of result.commands) if (command.type === 'start') sounding++
      expect(sounding).toBeLessThanOrEqual(1)
      expect(sounding).toBe(state.current ? 1 : 0)
    }
  })
})

describe('loopSeam', () => {
  const duration = 190

  test('does nothing in the middle of a track', () => {
    expect(loopSeam(100, 100.25, duration, 4, false)).toBeUndefined()
  })

  test('eases out as the end of the track nears', () => {
    expect(loopSeam(185.8, 186.1, duration, 4, false)).toBe('ease-out')
    expect(loopSeam(186.1, 186.4, duration, 4, true)).toBeUndefined()
  })

  test('eases back in once the track starts over', () => {
    expect(loopSeam(189.9, 0.1, duration, 4, true)).toBe('ease-in')
  })

  test('waits for a duration before deciding anything', () => {
    expect(loopSeam(0, 0.2, Number.NaN, 4, false)).toBeUndefined()
    expect(loopSeam(0, 0.2, Number.POSITIVE_INFINITY, 4, false)).toBeUndefined()
  })
})
