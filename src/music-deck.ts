/** A track the soundtrack can play: how loud it plays and how it eases in and out. */
export interface Cue {
  readonly url: string
  readonly level: number
  /** Seconds the cue takes to ease in from silence. */
  readonly fadeIn: number
  /** Seconds the cue takes to ease out to silence before the next cue may start. */
  readonly fadeOut: number
  /** Whether the cue repeats until something else is asked for. */
  readonly loop: boolean
}

/**
 * The music plays one cue at a time. A new cue waits until the one before it has eased out
 * to silence, so two tracks never sound together.
 */
export interface DeckState {
  /** The cue that is sounding, easing in, or easing out. */
  readonly current?: Cue
  /** Whether `current` is easing out. */
  readonly leaving: boolean
  /** The cue that starts once `current` falls silent. */
  readonly next?: Cue
}

export type DeckEvent =
  /** Ask for a cue, or for silence when `cue` is undefined. */
  | { readonly type: 'request', readonly cue?: Cue }
  /** The current cue finished easing out, reached its end, or could not play. */
  | { readonly type: 'silent' }

export type DeckCommand =
  | { readonly type: 'start', readonly cue: Cue }
  | { readonly type: 'ease-out', readonly seconds: number }
  /** The cue that was easing out was asked for again, so it eases back up rather than starting over. */
  | { readonly type: 'ease-back', readonly cue: Cue }

export interface DeckResult {
  readonly state: DeckState
  readonly commands: readonly DeckCommand[]
}

export const IDLE_DECK: DeckState = { leaving: false }

const sameCue = (a: Cue | undefined, b: Cue | undefined) => a?.url === b?.url

function fallSilent(state: DeckState): DeckResult {
  if (!state.next) return { state: IDLE_DECK, commands: [] }
  return { state: { current: state.next, leaving: false }, commands: [{ type: 'start', cue: state.next }] }
}

/** Decides what the music does when a cue is asked for or the sounding cue falls silent. */
export function reduceDeck(state: DeckState, event: DeckEvent): DeckResult {
  if (event.type === 'silent') return state.current ? fallSilent(state) : { state: IDLE_DECK, commands: [] }
  const { cue } = event
  const { current } = state
  if (!current) {
    if (!cue) return { state: IDLE_DECK, commands: [] }
    return { state: { current: cue, leaving: false }, commands: [{ type: 'start', cue }] }
  }
  if (sameCue(current, cue)) {
    const commands: DeckCommand[] = state.leaving ? [{ type: 'ease-back', cue: current }] : []
    return { state: { current, leaving: false }, commands }
  }
  // Whatever is sounding finishes easing out first. Only the latest request waits behind it.
  if (state.leaving) return { state: { current, leaving: true, next: cue }, commands: [] }
  return { state: { current, leaving: true, next: cue }, commands: [{ type: 'ease-out', seconds: current.fadeOut }] }
}

/**
 * Where a looping cue is in its track: it eases out over its last `easeOut` seconds, and back in once
 * the track starts over, so the seam is a soft dip rather than a cut or a second copy on top.
 */
export function loopSeam(previous: number, time: number, duration: number, easeOut: number, dipped: boolean): 'ease-out' | 'ease-in' | undefined {
  if (!Number.isFinite(duration) || duration <= 0) return undefined
  if (dipped) return time < previous ? 'ease-in' : undefined
  return duration - time <= easeOut ? 'ease-out' : undefined
}
