import type { Sample } from './api'
import { $, html, put } from './dom'
import { clock } from './format'

interface Series { key: 'cpu' | 'memory' | 'rx' | 'tx'; label: string }
interface Options { series: [Series, Series]; format: (value: number) => string; max?: number; label: string }

const WIDTH = 600, HEIGHT = 160
const SPAN = 600 // seconds shown

/** Two lines over the last ten minutes, sharing one axis. */
export function chart(element: HTMLElement, { series, format, max, label }: Options) {
  put(element, html`<figure class="chart">
    <figcaption>${series.map((s, i) => html`<span class="key s${i + 1}">${s.label}<b data-now="${s.key}">–</b></span>`)}</figcaption>
    <div class="plot"><span class="axis max"></span><span class="axis min">${format(0)}</span>
      <svg viewBox="0 0 ${WIDTH} ${HEIGHT}" preserveAspectRatio="none" role="img" aria-label="${label}">
        <path class="grid" d="M0 .5H${WIDTH}M0 ${HEIGHT / 2}H${WIDTH}M0 ${HEIGHT - 0.5}H${WIDTH}"/>
        <path class="area s1"/>
        ${series.map((_, i) => html`<path class="line s${i + 1}"/>`)}
      </svg><div class="cross" hidden></div><div class="tip" hidden></div></div></figure>`)
  const plot = $('.plot', element), cross = $('.cross', element), tip = $('.tip', element)
  const lines = [...element.querySelectorAll('.line')]
  let samples: Sample[] = [], pointer: number | null = null

  const x = (s: Sample) => 1 - (samples[samples.length - 1].time - s.time) / SPAN

  function hover() {
    const shown = pointer === null || !samples.length ? null
      : samples.reduce((best, s) => (Math.abs(x(s) - pointer!) < Math.abs(x(best) - pointer!) ? s : best))
    cross.hidden = tip.hidden = !shown
    if (!shown) return
    cross.style.left = `${x(shown) * 100}%`
    put(tip, html`<time>${clock(shown.time)}</time>${series.map((s, i) => html`<span class="key s${i + 1}">${s.label}<b>${format(shown[s.key])}</b></span>`)}`)
    tip.style.left = `clamp(0px, calc(${x(shown) * 100}% - ${tip.offsetWidth / 2}px), calc(100% - ${tip.offsetWidth}px))`
  }
  plot.onpointermove = e => {
    const box = plot.getBoundingClientRect()
    pointer = (e.clientX - box.left) / box.width
    hover()
  }
  plot.onpointerleave = () => { pointer = null; hover() }

  return (next: Sample[]) => {
    if (!next.length) return
    const newest = next[next.length - 1].time
    samples = next.filter(s => newest - s.time <= SPAN)
    const top = max ?? nice(Math.max(1024, ...samples.flatMap(s => series.map(d => s[d.key]))))
    $('.max', element).textContent = format(top)
    series.forEach((s, i) => {
      lines[i].setAttribute('d', samples.map((p, n) =>
        `${n ? 'L' : 'M'}${(x(p) * WIDTH).toFixed(1)} ${(HEIGHT - 1 - (p[s.key] / top) * (HEIGHT - 2)).toFixed(1)}`).join(''))
      if (!i) $('.area', element).setAttribute('d', `${lines[0].getAttribute('d')}V${HEIGHT}H${(x(samples[0]) * WIDTH).toFixed(1)}Z`)
      $(`[data-now=${s.key}]`, element).textContent = format(samples[samples.length - 1][s.key])
    })
    hover()
  }
}

function nice(value: number): number {
  let step = 1024
  while (step < value) step *= 2
  return step
}
