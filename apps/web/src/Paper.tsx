import { Live, connected } from './live'
import { Fragment, memo, useState } from 'react'
import { CELL, FRAMES, families, type Part } from '@qed/engine'
import type { Game, View } from './game'
import type { CommissionViewState } from './source'

const fmt = (n: number) => n.toLocaleString('en-US')
export const two = (n: number) => String(n).padStart(2, '0')
export type Controls = { game: Game; v: View }
const split = /(\b(?:petal|cross|curtain|orbit|spiral|rain|fan|ring|wave)\b|-?\d+(?:\.\d+)?|"[^"]*")/g
function tokens(line: string) {
  return line.split(split).map((part, i) =>
    i % 2 ? (
      <span className={part.startsWith('"') ? 'string' : /^[a-z]/.test(part) ? 'fn' : 'number'} key={i}>
        {part}
      </span>
    ) : (
      part
    ),
  )
}
function partCode({ primitive, ...fields }: Part) {
  const args = Object.entries(fields).map(([key, value]) => {
    if (typeof value === 'object')
      return (
        key + ': wave(' + [value.base, value.amplitude, value.degrees, value.phase ?? 0].join(', ') + ')'
      )
    return key + ': ' + JSON.stringify(value)
  })
  return primitive + '({ ' + args.join(', ') + ' })'
}
export function diff(before: string, after: string) {
  const old = before.split('\n'),
    next = after.split('\n')
  let first = 0,
    end = 0
  while (first < old.length && old[first] === next[first]) first++
  while (
    end < Math.min(old.length, next.length) - first &&
    old[old.length - end - 1] === next[next.length - end - 1]
  )
    end++
  return [
    ...old.slice(0, first).map((s) => '  ' + s),
    ...old.slice(first, old.length - end).map((s) => '− ' + s),
    ...next.slice(first, next.length - end).map((s) => '+ ' + s),
    ...next.slice(next.length - end).map((s) => '  ' + s),
  ]
}
const Listing = memo(function Listing({
  attack,
  active,
  commission,
}: Pick<View, 'attack' | 'active' | 'commission'>) {
  const lines = commission
    ? commission.previous !== undefined
      ? diff(commission.previous, commission.source)
      : commission.source.split('\n')
    : attack.score.parts.map(partCode)
  return (
    <div className="code" tabIndex={0} aria-label="Attack score">
      {lines.map((line, i) => (
        <div
          className={
            commission
              ? line[0] === '−'
                ? 'removed'
                : line[0] === '+'
                  ? 'added'
                  : ''
              : active & (1 << i)
                ? 'firing'
                : ''
          }
          key={i}
        >
          <span className="no">{two(i + 1)}</span>
          <code>{tokens(line)}</code>
        </div>
      ))}
    </div>
  )
})

const CountPath = memo(function CountPath({ counts }: { counts: Uint16Array }) {
  const lo = Math.min(...counts),
    hi = Math.max(...counts)
  const curve = Array.from(
    counts,
    (n, i) => i + ',' + (58 - (52 * (n - lo)) / Math.max(1, hi - lo)).toFixed(2),
  ).join(' ')
  return (
    <svg className="plot" viewBox="0 0 1199 66" preserveAspectRatio="none" aria-hidden>
      <defs>
        <linearGradient id="wash" x2="0" y2="1">
          <stop stopColor="currentColor" stopOpacity=".32" />
          <stop offset="1" stopColor="currentColor" stopOpacity=".03" />
        </linearGradient>
      </defs>
      <polygon points={'0,66 ' + curve + ' 1199,66'} fill="url(#wash)" />
      <polyline
        points={curve}
        stroke="currentColor"
        strokeWidth="1.4"
        fill="none"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
})
function Strip({ game, v, commission }: { game: Game; v: View; commission?: CommissionViewState }) {
  const counts = commission?.counts ?? v.proof?.counts,
    t = v.tick
  return (
    <div className="strip">
      <div className="row">
        <h3>
          <i>II.</i> Viable cells
        </h3>
        <span className="reading">
          {counts ? fmt(counts[t]) : '—'} <b>at t = {t}</b>
        </span>
      </div>
      <div className="graph">
        {counts && <CountPath counts={counts} />}
        <div className="cursor" style={{ left: (t / 1199) * 100 + '%' }} />
        <input
          aria-label="Seek proof by tick"
          aria-valuetext={'Tick ' + t + ', ' + (counts?.[t] ?? 0) + ' globally viable cells'}
          type="range"
          min="0"
          max={FRAMES - 1}
          value={t}
          disabled={!v.proof}
          onChange={(e) => game.seek(+e.target.value)}
        />
      </div>
      <div className="ticks">
        {[0, 5, 10, 15, 20].map((n) => (
          <span key={n}>{n}s</span>
        ))}
      </div>
      {commission?.failedAt !== undefined && (
        <button onClick={() => game.seek(commission.failedAt!)}>
          Spawn frontier empty at {commission.failedAt}
        </button>
      )}
    </div>
  )
}
function Footprint({ profile, verified }: { profile?: number[]; verified?: boolean }) {
  const [cell, setCell] = useState<number>()
  const values = profile?.slice(0, 16) ?? Array(16).fill(0)
  const pct = (n: number) => (n * 100).toFixed(1) + '%'
  const label = (i: number) => 'ABCD'[i % 4] + (1 + Math.floor(i / 4))
  return (
    <div className="footprint row">
      <div>
        <h3>
          <i>III.</i> Player occupancy
        </h3>
        <p>
          {cell !== undefined
            ? label(cell) +
              ' · ' +
              pct(values[cell]) +
              (verified ? ' of verified ticks' : ' of last run')
            : profile
              ? (verified ? 'Verified · ' : 'Last run · ') +
                pct(Math.max(...values)) +
                ' in ' +
                label(values.indexOf(Math.max(...values)))
              : 'Complete a run to map your movement.'}
        </p>
      </div>
      <div className="heat" aria-label="4 by 4 occupancy" onMouseLeave={() => setCell(undefined)}>
        {values.map((n, i) => (
          <span
            tabIndex={0}
            key={i}
            style={{ background: 'rgba(173,47,30,' + (0.045 + n * 0.9) + ')' }}
            aria-label={label(i) + ' ' + pct(n)}
            title={label(i) + ' · ' + pct(n)}
            onFocus={() => setCell(i)}
            onMouseEnter={() => setCell(i)}
            onBlur={() => setCell(undefined)}
          />
        ))}
      </div>
    </div>
  )
}
export const Rosette = memo(function Rosette({ index = 0 }: { index?: number }) {
  const n = [5, 8, 3, 4, 7, 9][index % 6]
  const paths = Array.from({ length: 11 }, (_, i) => {
    const coords = []
    for (let k = 0; k <= 360; k++) {
      const a = (k * Math.PI) / 180,
        b = a + i * 0.047
      const r = 33 + Math.cos(n * a + i * 0.023) * (19 - i * 0.55)
      coords.push((60 + Math.sin(b) * r).toFixed(1) + ',' + (60 - Math.cos(b) * r).toFixed(1))
    }
    return <polyline key={i} points={coords.join(' ')} />
  })
  return (
    <svg
      className="rosette"
      viewBox="0 0 120 120"
      fill="none"
      stroke="currentColor"
      strokeWidth=".72"
      aria-hidden
    >
      <circle cx="60" cy="60" r="57" strokeDasharray="1 3" />
      <circle cx="60" cy="60" r="53" opacity=".3" />
      <path d="M0 60H120 M60 0V120" opacity=".35" />
      {paths}
      <circle cx="60" cy="60" r="3" fill="currentColor" />
    </svg>
  )
})
export function Paper({ game, v }: Controls) {
  const { attack, index, proof } = v,
    list = game.source.catalog
  function change(i: number) {
    game.select((i + list.length) % list.length)
  }
  return (
    <aside className="paper" aria-label="Proof sheet">
      <div className="paperHead row">
        <strong>Proof sheet</strong>
        <div className="bookNav">
          <button aria-label="Previous lemma" onClick={() => change(index - 1)}>
            ←
          </button>
          <label>
            {attack.id}
            <span>⌄</span>
            <select
              aria-label="Select lemma"
              value={index}
              onChange={(e) => {
                change(+e.target.value)
                e.target.blur()
              }}
            >
              {Object.keys(families).map((family) => (
                <optgroup key={family} label={family.toUpperCase()}>
                  {list.map((l, i) =>
                    l.score.family === family ? (
                      <option key={i} value={i}>
                        {l.id} · {l.title}
                      </option>
                    ) : null,
                  )}
                </optgroup>
              ))}
            </select>
          </label>
          <button aria-label="Next lemma" onClick={() => change(index + 1)}>
            →
          </button>
        </div>
      </div>
      <div className="theorem">
        <div className="title">
          <div>
            <div className="origin">
              <strong>{attack.score.family}</strong> <span>·</span>{' '}
              {attack.origin === 'Seed' ? 'Seed library' : attack.origin}
            </div>
            <h1 className={attack.title.length > 12 ? 'long' : ''}>{attack.title}</h1>
          </div>
          <Rosette index={index} />
        </div>
        <p>
          {proof
            ? 'There exists a path through all 1,200 ticks.'
            : v.warning
              ? 'Proof unavailable.'
              : 'Checking the path through all 1,200 ticks…'}
        </p>
        <div
          style={{ visibility: proof ? 'visible' : 'hidden' }}
          className="math"
          aria-label="There exists a path gamma with strictly positive clearance for every tick from 0 to 1199"
        >
          ∃ <i>γ</i> &nbsp; ∀ <i>t</i> ∈ {'{0, …, 1199}'}, &nbsp; <i>d</i>(<i>γ</i>(<i>t</i>), <i>B</i>
          <sub>t</sub>) &gt; 0
        </div>
        <div className="stats">
          <div>
            Narrowest gap
            <b title={'At tick ' + proof?.narrowest.frame}>
              {proof ? proof.narrowest.cells * CELL : '—'} <small>px</small>
            </b>
          </div>
          <div>
            Min. clearance
            <b
              title={
                proof ? proof.verification.margin + ' px at tick ' + proof.verification.closest : ''
              }
            >
              {proof ? proof.verification.margin.toFixed(3) : '—'} <small>px</small>
            </b>
          </div>
          <div className="seal">
            {proof ? (
              <Fragment key={attack.hash}>
                <div className="stamp">∎ Q.E.D.</div>
                <small>Proved in {proof.ms.toFixed(1)} ms</small>
              </Fragment>
            ) : v.warning ? (
              'Unverified'
            ) : (
              'Verifying…'
            )}
          </div>
        </div>
        {v.warning && <p role="alert">{v.warning}</p>}
      </div>
      <section className="listing">
        <div className="row">
          <h3>
            <i>I.</i> Attack score
          </h3>
          <small>{v.commission?.status ?? attack.score.parts.length + ' parts'}</small>
        </div>
        <Listing attack={attack} active={v.active} commission={v.commission} />
      </section>
      <Strip game={game} v={v} commission={v.commission} />
      {connected ? (
        <Live game={game} v={v}>
          {(profile, verified) => <Footprint profile={profile} verified={verified} />}
        </Live>
      ) : (
        <Footprint profile={v.profile} />
      )}
      <footer className="row">
        <small>QED1 · {attack.hash.slice(0, 10)}</small>
        <span>∎</span>
        <small>
          Folio {two(index + 1)} / {two(list.length)}
        </small>
      </footer>
    </aside>
  )
}
