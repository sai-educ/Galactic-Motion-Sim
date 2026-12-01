import { IDLE_DECK, loopSeam, reduceDeck, type Cue, type DeckCommand, type DeckEvent } from './music-deck'
import { easeInOut, levelAt, pickWithoutRepeat, reduceMusic, SILENT, type Fade, type MusicAction, type MusicEvent } from './soundtrack-plan'

export interface SoundtrackTracks {
  /** One looping theme per system, in the order of `systems`. */
  readonly themes: readonly string[]
  /** Short swells, one of which plays while the camera flies in from outside the systems. */
  readonly zooms: readonly string[]
}

interface AudioGraph {
  readonly context: AudioContext
  readonly master: GainNode
  /** The one channel every cue plays through. Only one cue sounds at a time, so one is all it takes. */
  readonly voice: GainNode
  readonly element: HTMLAudioElement
}

const THEME: Omit<Cue, 'url'> = { level: 0.55, fadeIn: 4, fadeOut: 3, loop: true }
const ZOOM: Omit<Cue, 'url'> = { level: 0.8, fadeIn: 0.4, fadeOut: 1.6, loop: false }
// After a cue eases out, the next waits this much longer, so the fade has surely reached silence.
const SILENCE_MARGIN = 0.15
// A theme eases out over its last seconds and back in as it starts over, rather than cutting at the seam.
const LOOP_EASE_OUT = 4
const LOOP_EASE_IN = 3
// The ease-out ends this long before the track does, since time updates arrive only a few times a second.
const LOOP_MARGIN = 0.3
const MUTE_FADE = 0.8
const PAUSE_FADE = 2.5
const RESUME_FADE = 3
const CURVE_POINTS = 48

function fadeCurve(from: number, to: number) {
  return Float32Array.from({ length: CURVE_POINTS }, (_, index) =>
    from + (to - from) * easeInOut(index / (CURVE_POINTS - 1)))
}

/**
 * Eases an audio parameter from wherever its current fade has reached to a new level. Never throws, so a
 * refused fade cannot stop the music from moving on to its next cue.
 */
function ramp(context: AudioContext, param: AudioParam, fade: Fade, to: number, seconds: number): Fade {
  const now = context.currentTime
  const from = levelAt(fade, now)
  const duration = Math.max(0, seconds)
  try {
    // Cancelling from time zero also drops a curve that is under way. Cancelling from `now` keeps it in some
    // browsers, and then any new automation that overlaps it is refused.
    param.cancelScheduledValues(0)
    if (duration === 0) param.setValueAtTime(to, now)
    else param.setValueCurveAtTime(fadeCurve(from, to), now, duration)
  } catch (error) {
    console.info('Using a linear fade instead of a curve.', error)
    try {
      param.cancelScheduledValues(0)
      param.setValueAtTime(from, now)
      param.linearRampToValueAtTime(to, now + duration)
    } catch (fallbackError) {
      console.info('Unable to fade the music.', fallbackError)
    }
  }
  return { from: duration === 0 ? to : from, to, start: now, duration }
}

const still = (level: number): Fade => ({ from: level, to: level, start: 0, duration: 0 })

export function createSoundtrack(tracks: SoundtrackTracks) {
  let audio: AudioGraph | undefined
  let deck = IDLE_DECK
  let state = SILENT
  let lastZoom = -1
  let muted = false
  let paused = false
  let masterFade = still(1)
  let voiceFade = still(0)
  // Bumped whenever the element is given a new track or emptied, so callbacks from an older cue do nothing.
  let generation = 0
  let silenceTimer: number | undefined
  // Whether a looping theme has eased out for its seam and waits to start over.
  let dipped = false
  // Whether the current cue's sound has begun. Until then its ease-in waits for playback to start.
  let audible = false

  const masterTarget = () => (muted || paused ? 0 : 1)

  /** Call from a user gesture. Creates the audio graph once and resumes it after interruptions. */
  function unlock() {
    if (audio) {
      if (audio.context.state === 'suspended') audio.context.resume().catch(error => console.info('Unable to resume audio.', error))
      return
    }
    if (typeof AudioContext === 'undefined') return
    const context = new AudioContext()
    const master = context.createGain()
    const voice = context.createGain()
    const element = new Audio()
    element.preload = 'auto'
    // Some browsers let a media element play only once it has been touched during a gesture, as this one is.
    element.load()
    masterFade = still(masterTarget())
    master.gain.value = masterTarget()
    voice.gain.value = 0
    context.createMediaElementSource(element).connect(voice).connect(master).connect(context.destination)
    audio = { context, master, voice, element }
  }

  function fadeVoice(to: number, seconds: number) {
    if (audio) voiceFade = ramp(audio.context, audio.voice.gain, voiceFade, to, seconds)
  }

  function fadeMaster(seconds: number) {
    if (audio) masterFade = ramp(audio.context, audio.master.gain, masterFade, masterTarget(), seconds)
  }

  function send(event: DeckEvent) {
    const result = reduceDeck(deck, event)
    deck = result.state
    for (const command of result.commands) run(command)
  }

  function request(cue: Cue | undefined) {
    if (audio) send({ type: 'request', cue })
  }

  function run(command: DeckCommand) {
    if (command.type === 'start') start(command.cue)
    else if (command.type === 'ease-out') easeOut(command.seconds)
    else easeBack(command.cue)
  }

  function empty(element: HTMLAudioElement) {
    generation++
    window.clearTimeout(silenceTimer)
    element.onended = element.onerror = element.ontimeupdate = null
    element.pause()
    element.removeAttribute('src')
    element.load()
    fadeVoice(0, 0)
  }

  /** The sounding cue has gone quiet: free the channel for whatever waits behind it. */
  function fallSilent() {
    if (!audio) return
    empty(audio.element)
    send({ type: 'silent' })
  }

  function start(cue: Cue) {
    if (!audio) return
    const { element } = audio
    empty(element)
    const current = generation
    const isCurrent = () => current === generation
    dipped = false
    audible = false
    element.src = cue.url
    element.loop = cue.loop
    element.onended = () => { if (isCurrent()) fallSilent() }
    element.onerror = () => {
      if (!isCurrent()) return
      console.info(`Unable to load ${cue.url}.`, element.error)
      fallSilent()
    }
    if (cue.loop) watchSeam(element, cue, isCurrent)
    element.play().then(() => {
      if (!isCurrent()) return
      audible = true
      // The ease-in starts with the sound itself, and not at all if the cue is already on its way out.
      if (!deck.leaving) fadeVoice(cue.level, cue.fadeIn)
    }).catch(error => {
      if (!isCurrent()) return
      console.info(`Unable to play ${cue.url}.`, error)
      fallSilent()
    })
  }

  function watchSeam(element: HTMLAudioElement, cue: Cue, isCurrent: () => boolean) {
    let previous = 0
    element.ontimeupdate = () => {
      if (!isCurrent()) return
      const time = element.currentTime
      const seam = loopSeam(previous, time, element.duration, LOOP_EASE_OUT, dipped)
      previous = time
      if (deck.leaving || !seam) return
      dipped = seam === 'ease-out'
      if (dipped) fadeVoice(0, Math.max(0.2, element.duration - time - LOOP_MARGIN))
      else fadeVoice(cue.level, LOOP_EASE_IN)
    }
  }

  function easeOut(seconds: number) {
    fadeVoice(0, seconds)
    window.clearTimeout(silenceTimer)
    const current = generation
    silenceTimer = window.setTimeout(() => {
      if (current === generation) fallSilent()
    }, (seconds + SILENCE_MARGIN) * 1000)
  }

  function easeBack(cue: Cue) {
    window.clearTimeout(silenceTimer)
    // A cue still waiting to sound eases in when playback starts, and a theme dipped for its loop seam
    // eases in when it starts over. Fading up now would skip that ease-in or click at the seam.
    if (audible && !dipped) fadeVoice(cue.level, cue.fadeIn)
  }

  const themeCue = (system: number): Cue | undefined => {
    const url = tracks.themes[system]
    return url ? { url, ...THEME } : undefined
  }

  function zoomCue(): Cue | undefined {
    if (tracks.zooms.length === 0) return undefined
    lastZoom = pickWithoutRepeat(tracks.zooms.length, lastZoom)
    return { url: tracks.zooms[lastZoom], ...ZOOM }
  }

  function apply(action: MusicAction) {
    if (action === 'fade-out') request(undefined)
    else if (muted) return
    else if (action === 'zoom') {
      if (!paused) request(zoomCue())
    } else request(themeCue(state.playing))
  }

  function dispatch(event: MusicEvent) {
    const result = reduceMusic(state, event)
    state = result.state
    for (const action of result.actions) apply(action)
  }

  return {
    unlock,
    /** A system was chosen (-1 for any view outside the systems). Call from the gesture that chose it. */
    select(system: number) {
      unlock()
      dispatch({ type: 'select', system })
    },
    /** The camera finished flying to a system. */
    arrive(system: number) {
      dispatch({ type: 'arrive', system })
    },
    get muted() { return muted },
    /** Pausing the simulation eases the music out while the theme keeps running silently; resuming eases it back in. */
    setPaused(value: boolean) {
      if (value === paused) return
      paused = value
      fadeMaster(paused ? PAUSE_FADE : RESUME_FADE)
    },
    setMuted(value: boolean) {
      if (value === muted) return
      muted = value
      if (!muted) unlock()
      fadeMaster(MUTE_FADE)
      if (muted) request(undefined)
      else if (state.playing >= 0) request(themeCue(state.playing))
    },
  }
}
