import { systems } from './systems'

export interface Leg {
  /** Index into `systems`, or -1 for the Galaxy overview. */
  readonly system: number
  readonly title: string
  readonly note: string
  /** How long the tour stays on this leg, in seconds. */
  readonly seconds: number
}

export interface Chapter extends Leg {
  /** Seconds into the tour at which the chapter begins. */
  readonly time: number
}

export interface TourPosition {
  /** Index into `chapters` of the chapter on show. */
  readonly index: number
  /** How many stops the tour has zoomed into so far, counting the current one. */
  readonly stopsReached: number
  /** Index into `chapters` of the next stop, or -1 after the last one. */
  readonly nextStop: number
  /** Seconds until the next stop begins, or until the tour ends after the last stop. */
  readonly remaining: number
}

const ARCTURUS = systems.findIndex(system => system.id === 'arcturus')
const OPENING_SECONDS = 5
const STOP_SECONDS = 30
const BETWEEN_SECONDS = 8
const CLOSING_SECONDS = 14
// Going back within this many seconds of a stop's start goes to the stop before it.
const REWIND_GRACE = 3

// The tour zooms into each system for half a minute, then back out to the Galaxy before the next one,
// so every stop opens with the camera flying in. At each featured system the music swells into its theme.
// Arcturus, a neighboring star, has no theme, so the music rests there.
const legs: readonly Leg[] = [
  { system: -1, seconds: OPENING_SECONDS, title: 'Milky Way overview',
    note: 'A barred spiral about 100,000 light-years across. All four systems on this tour start in one spot, 26,600 light-years from the center.' },
  { system: 0, seconds: STOP_SECONDS, title: 'Solar System',
    note: 'The Sun carries its planets around the Galaxy at about 250 km/s. Their orbits are tipped 60° to the disk, so each planet traces a helix.' },
  { system: -1, seconds: BETWEEN_SECONDS, title: 'Back out to the Galaxy',
    note: 'At this scale the whole Solar System is a single point. Next, our nearest neighbors.' },
  { system: 1, seconds: STOP_SECONDS, title: 'Alpha Centauri',
    note: 'Our nearest neighbors, 4.3 light-years away. Two Sun-like stars swing close and wide every 80 years while Proxima circles far outside.' },
  { system: -1, seconds: BETWEEN_SECONDS, title: 'One spot in the disk',
    note: 'Alpha Centauri is too close to the Sun to tell apart from here. Sirius, next, is twice as far away, at 8.6 light-years.' },
  { system: 2, seconds: STOP_SECONDS, title: 'Sirius',
    note: 'The brightest star in the night sky has a white dwarf for a partner: an Earth-sized ember of a star once larger than Sirius itself.' },
  { system: -1, seconds: BETWEEN_SECONDS, title: 'Farther afield',
    note: 'The next stop, TRAPPIST-1, is about 41 light-years away. That is the farthest of the four, yet on this scale it shares the same spot.' },
  { system: 3, seconds: STOP_SECONDS, title: 'TRAPPIST-1',
    note: 'Seven rocky planets hug a dim red star. It crosses the Sun’s neighborhood at 81 km/s on a stretched orbit that dips deep into the inner Galaxy.' },
  { system: -1, seconds: BETWEEN_SECONDS, title: 'Other company',
    note: 'More stars share this spot today. Some keep pace with the Sun for ages. Others, like Arcturus next, are only passing through.' },
  { system: ARCTURUS, seconds: STOP_SECONDS, title: 'Arcturus',
    note: 'An old red giant that circles the Galaxy about 120 km/s slower than the Sun. Too slow to hold a round path, it falls deep toward the center on every lap.' },
  { system: -1, seconds: CLOSING_SECONDS, title: 'Neighbors for now',
    note: 'Watch the paths separate. Every star follows its own orbit, so today’s neighborhood is only a brief meeting.' },
]

function lay(list: readonly Leg[]): Chapter[] {
  let time = 0
  return list.map(leg => {
    const chapter = { ...leg, time }
    time += leg.seconds
    return chapter
  })
}

export const chapters: readonly Chapter[] = lay(legs)
export const TOUR_DURATION = legs.reduce((total, leg) => total + leg.seconds, 0)
/** Indexes into `chapters` of the chapters that zoom into a system: the tour's stops. */
export const stops: readonly number[] = chapters.flatMap((chapter, index) => (chapter.system >= 0 ? [index] : []))

/** The chapter on show at a time in the tour. Past the end, the last chapter holds. */
export function chapterAt(time: number): number {
  const upcoming = chapters.findIndex(chapter => chapter.time > time)
  return upcoming < 0 ? chapters.length - 1 : Math.max(0, upcoming - 1)
}

export function tourPosition(time: number): TourPosition {
  const clamped = Math.min(Math.max(time, 0), TOUR_DURATION)
  const index = chapterAt(clamped)
  const nextStop = stops.find(stop => stop > index) ?? -1
  const end = nextStop < 0 ? TOUR_DURATION : chapters[nextStop].time
  return { index, stopsReached: stops.filter(stop => stop <= index).length, nextStop, remaining: end - clamped }
}

/**
 * The time to jump to for the next or previous stop. Forward from the last stop goes to the closing view,
 * then to the end. Back goes to the start of the current stop, or to the stop before it near that start.
 */
export function skipTarget(time: number, direction: 1 | -1): number {
  const index = chapterAt(time)
  if (direction > 0) {
    const next = stops.find(stop => stop > index) ?? (index < chapters.length - 1 ? chapters.length - 1 : -1)
    return next < 0 ? TOUR_DURATION : chapters[next].time
  }
  const reached = stops.filter(stop => stop <= index)
  const current = reached.at(-1)
  if (current === undefined) return 0
  if (time - chapters[current].time > REWIND_GRACE) return chapters[current].time
  const previous = reached.at(-2)
  return previous === undefined ? 0 : chapters[previous].time
}

/** A pause holds the tour, except with reduced motion: the scene then starts paused, and the tour still steps through its views. */
export function isTourHeld(paused: boolean, reducedMotion: boolean): boolean {
  return paused && !reducedMotion
}

/** The music rests while the simulation is paused, except during a tour that keeps running through the pause. */
export function isMusicHeld(paused: boolean, touring: boolean, reducedMotion: boolean): boolean {
  return paused && (!touring || isTourHeld(paused, reducedMotion))
}
