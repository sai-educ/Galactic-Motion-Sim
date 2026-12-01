import { formatCountdown, formatTime } from './timeline'
import { chapters, stops, TOUR_DURATION, type TourPosition } from './tour'

export interface TourPanelHandlers {
  onSkip: (direction: 1 | -1) => void
  onReplay: () => void
  onExit: () => void
}

function part<T extends HTMLElement = HTMLElement>(root: HTMLElement, id: string) {
  const found = root.querySelector<T>(`#${id}`)
  if (!found) throw new Error(`The tour panel is missing #${id}.`)
  return found
}

/** The guided tour's caption, narration, clock, countdown to the next stop, and stop controls. */
export function createTourPanel(root: HTMLElement, handlers: TourPanelHandlers) {
  const caption = part(root, 'tour-caption')
  const step = part(root, 'tour-step')
  const note = part(root, 'tour-note')
  const progress = part(root, 'tour-progress')
  const elapsed = part(root, 'tour-elapsed')
  const upcoming = part(root, 'tour-next')
  const previous = part<HTMLButtonElement>(root, 'tour-previous')
  const forward = part<HTMLButtonElement>(root, 'tour-forward')
  const replay = part<HTMLButtonElement>(root, 'tour-replay')
  const marks = part(root, 'tour-marks')

  part(root, 'tour-total').textContent = formatTime(TOUR_DURATION)
  marks.innerHTML = stops.map(stop => `<i style="left:${(chapters[stop].time / TOUR_DURATION) * 100}%"></i>`).join('')
  const markers = [...marks.children] as HTMLElement[]
  previous.addEventListener('click', () => handlers.onSkip(-1))
  forward.addEventListener('click', () => handlers.onSkip(1))
  replay.addEventListener('click', handlers.onReplay)
  part(root, 'tour-exit').addEventListener('click', handlers.onExit)

  let shownChapter = -1

  function setText(target: HTMLElement, text: string) {
    if (target.textContent !== text) target.textContent = text
  }

  function setFinished(finished: boolean) {
    root.classList.toggle('is-finished', finished)
    previous.hidden = forward.hidden = finished
    replay.hidden = !finished
  }

  function countdown(position: TourPosition, holding: boolean) {
    if (holding) return 'Paused · press Space to go on'
    const time = formatCountdown(position.remaining)
    return position.nextStop < 0 ? `Tour ends in ${time}` : `Next: ${chapters[position.nextStop].title} in ${time}`
  }

  return {
    /** Shows where the tour is. `holding` is true while a pause holds the tour. */
    show(time: number, position: TourPosition, holding: boolean) {
      root.hidden = false
      setFinished(false)
      const chapter = chapters[position.index]
      if (position.index !== shownChapter) {
        shownChapter = position.index
        setText(caption, chapter.title)
        setText(note, chapter.note)
      }
      setText(step, chapter.system >= 0 ? `Stop ${position.stopsReached} of ${stops.length}` : '')
      setText(elapsed, formatTime(time))
      setText(upcoming, countdown(position, holding))
      progress.style.transform = `scaleX(${Math.min(1, time / TOUR_DURATION)})`
      markers.forEach((marker, index) => marker.classList.toggle('is-reached', index < position.stopsReached))
    },
    finish() {
      shownChapter = -1
      setFinished(true)
      setText(caption, 'Tour complete')
      setText(note, 'That was every stop. Replay the tour, or choose any star to explore it on your own.')
      setText(step, '')
      setText(elapsed, formatTime(TOUR_DURATION))
      setText(upcoming, '')
      progress.style.transform = 'scaleX(1)'
      for (const marker of markers) marker.classList.add('is-reached')
    },
    hide() {
      shownChapter = -1
      root.hidden = true
    },
  }
}
