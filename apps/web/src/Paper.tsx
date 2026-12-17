import { diff } from './diff'
import { Live, connected } from './live'
import { Fragment, memo, useState, useRef, useEffect } from 'react'
import { CELL, FRAMES, families, type Part } from '@qed/engine'
import type { Game, View } from './game'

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
const Listing = memo(function Listing({
  attack,
  active,
  commission,
}: Pick<View, 'attack' | 'active' | 'commission'>) {
  const listing = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = listing.current
    if (el) el.scrollTop = commission ? el.scrollHeight : 0
  }, [commission?.source, attack.hash])
  const lines = commission
    ? commission.previous !== undefined
      ? diff(commission.previous, commission.source)
      : commission.source.split('\n')
    : (attack.source?.split('\n') ?? attack.score.parts.map(partCode))
  let part = -1
  const partOf = lines.map((line) => {
    if (/^\s*(?:ring|petal|fan|cross|spiral|curtain|rain|orbit)\s*\(/.test(line)) part++
    return part
  })
  return (
    <div className="code" ref={listing} tabIndex={0} aria-label="Attack score">
      {lines.map((line, i) => (
        <div
          className={
            commission
              ? line[0] === '−'
                ? 'removed'
                : line[0] === '+'
                  ? 'added'
                  : ''
              : partOf[i] >= 0 && active & (1 << partOf[i])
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
function Strip({ game, v, serverMs }: Controls & { serverMs?: number }) {
  const commission = v.commission
  const counts = commission ? commission.counts : v.proof?.counts,
    elapsed = commission ? commission.elapsedMs : (serverMs ?? v.attack.elapsedMs),
    seed = !commission && v.index < game.source.catalog.length,
    t = commission?.failedAt ?? v.tick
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
      <div
        key={
          commission ? String(commission.ordinal) + String(!!counts) : v.attack.hash + String(!!counts)
        }
        className={'graph ' + (commission || v.attack.source ? 'flood' : '')}
      >
        {counts ? <CountPath counts={counts} /> : <span className="awaiting">Awaiting proof data</span>}
        {(!commission || commission.failedAt !== undefined) && (
          <div className="cursor" style={{ left: ((commission?.failedAt ?? t) / 1199) * 100 + '%' }} />
        )}
        <input
          aria-label="Seek proof by tick"
          aria-valuetext={'Tick ' + t + ', ' + (counts?.[t] ?? 0) + ' globally viable cells'}
          type="range"
          min="0"
          max={FRAMES - 1}
          value={t}
          disabled={!v.proof || !!commission}
          onChange={(e) => game.seek(+e.target.value)}
        />
      </div>
      <div className="ticks">
        {[0, 5, 10, 15, 20].map((n) => (
          <span key={n}>{n}s</span>
        ))}
      </div>
      {commission?.rejection && (
        <p className="rejection">
          {commission.interrupted ? 'Interrupted' : 'Rejected'} · {commission.rejection}
        </p>
      )}
      {elapsed !== undefined && (
        <small className="computed">
          {seed ? 'Seed' : 'Daytona'} proof · {Math.round(elapsed)} ms · replayed
        </small>
      )}
    </div>
  )
}
function Footprint({
  profile,
  verified,
  attack,
}: {
  profile?: number[]
  verified?: boolean
  attack?: View['attack']
}) {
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
        {attack?.origin === 'Commission' && attack.lift && (
          <small className="lift">
            {['Upper left', 'Upper right', 'Bottom left', 'Bottom right'][attack.quadrant!]} ·{' '}
            {attack.lift.toFixed(2)}× targeting
          </small>
        )}
      </div>
      <div className="heat" aria-label="4 by 4 occupancy" onMouseLeave={() => setCell(undefined)}>
        {values.map((n, i) => (
          <span
            tabIndex={0}
            className={
              attack?.origin === 'Commission' &&
              attack.quadrant === Math.floor(i / 8) * 2 + Math.floor((i % 4) / 2)
                ? 'target'
                : ''
            }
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
  const { attack, index, commission } = v,
    proof = commission ? undefined : v.proof,
    list = game.source.catalog
  const details = (profile?: number[], verified?: boolean, serverMs?: number) => (
    <>
      <Strip game={game} v={v} serverMs={serverMs} />
      <Footprint profile={profile} verified={verified} attack={commission ? undefined : attack} />
    </>
  )
  function change(i: number) {
    game.select(
      index >= list.length && i >= list.length
        ? i > index
          ? 0
          : list.length - 1
        : (i + list.length) % list.length,
    )
  }
  return (
    <aside
      className={'paper ' + (commission || attack.source ? 'authored' : '')}
      aria-label="Proof sheet"
    >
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
              {index >= list.length && (
                <option value={index}>
                  {attack.id} · {attack.title}
                </option>
              )}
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
      {commission ? (
        <div className="theorem drafting">
          <div className="title">
            <div>
              <div className="origin">
                <strong>{commission.family}</strong> · Personal commission
              </div>
              <h1 className="long">Draft {commission.ordinal} / 3</h1>
            </div>
            <Rosette index={commission.ordinal} />
          </div>
          <p>
            {commission.status === 'queued'
              ? commission.rejection
                ? 'Waiting for a library match.'
                : 'Preparing the prover…'
              : commission.status === 'proving'
                ? 'Checking every tick in Daytona…'
                : commission.previous
                  ? 'Revising the rejected score.'
                  : 'The Architect is writing for your movement.'}
          </p>
          <div className="draft-steps">
            <span>01 · Compose</span>
            <span className={commission.status === 'proving' ? 'current' : ''}>02 · Prove</span>
            <span>03 · Replay</span>
          </div>
        </div>
      ) : (
        <div className="theorem">
          <div className="title">
            <div>
              <div className="origin">
                <strong>{attack.score.family}</strong> <span>·</span>{' '}
                {attack.origin === 'Seed'
                  ? 'Seed library'
                  : attack.origin === 'Commission'
                    ? 'Personal · Written for you'
                    : v.shared
                      ? 'Shared replay'
                      : 'Library fallback'}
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
                  <small>Re-proved locally · {proof.ms.toFixed(1)} ms</small>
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
      )}
      <section className="listing">
        <div className="row">
          <h3>
            <i>I.</i> {commission?.previous ? 'Repair diff' : commission ? 'Live score' : 'Attack score'}
          </h3>
          <small>{v.commission?.status ?? attack.score.parts.length + ' parts'}</small>
        </div>
        <Listing attack={attack} active={v.active} commission={v.commission} />
      </section>
      {connected ? (
        <Live game={game} v={v}>
          {details}
        </Live>
      ) : (
        details(v.profile)
      )}
      <footer className="row">
        <small>QED1 · {attack.hash.slice(0, 10)}</small>
        <span>∎</span>
        <small>
          Folio {two(index + 1)}
          {index < list.length ? ' / ' + two(list.length) : ''}
        </small>
      </footer>
    </aside>
  )
}
