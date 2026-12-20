import { useLayoutEffect, useState, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { Game } from './game'
import { Paper, Rosette, two, type Controls } from './Paper'
import { Connection, connected, ReplayActions } from './live'
import './style.css'

function Speaker({ on }: { on: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M2 8h3l5-4v12l-5-4H2Z" />
      {on ? <path d="M13 7q3 3 0 6M16 4q6 6 0 12" /> : <path d="m13.5 8 4.5 4.5M18 8l-4.5 4.5" />}
    </svg>
  )
}
function Header({ game, v }: Controls) {
  return (
    <header className="row">
      <div className="brand">
        <span>Q.E.D.</span>
        {v.mode === 'ready' && !v.commission ? (
          <small className="intro">
            <span>Drag to dodge · 20 s</span>
            <em>Dodge for 20 s</em>
            {connected && <> · Die twice and the boss writes for you</>}
          </small>
        ) : (
          <small>A proof of survival</small>
        )}
      </div>
      <nav>
        <button aria-label="Sound" className="pill" aria-pressed={v.sound} onClick={() => game.sound()}>
          <Speaker on={v.sound} />
          {v.sound ? 'Sound on' : 'Sound off'}
        </button>
        <button
          className="pause"
          aria-label={v.paused ? 'Resume' : v.mode === 'ready' || v.mode === 'clear' ? 'Play' : 'Pause'}
          onClick={() => game.toggle()}
        >
          {v.paused || v.mode === 'ready' || v.mode === 'clear' ? '▶' : 'Ⅱ'}
        </button>
      </nav>
    </header>
  )
}
function HUD({ game, v }: Controls) {
  if (v.commission) {
    const c = v.commission
    return (
      <div className="forge">
        <div className="forge-title">
          <small>THE ARCHITECT · {c.family?.toUpperCase()}</small>
          <h2>
            {c.status === 'queued'
              ? 'Preparing the next lemma'
              : c.status === 'proving'
                ? 'Testing the path'
                : c.previous
                  ? 'Repairing the score'
                  : 'Writing your lemma'}
          </h2>
        </div>
        <div className="engraver">
          <Rosette
            index={['rose', 'curtain', 'fan', 'lattice', 'orbital', 'vortex'].indexOf(
              c.family ?? 'rose',
            )}
          />
        </div>
        <div className="forge-caption">
          <b>◇ &nbsp; DRAFT {two(c.ordinal ?? 1)} / 03 &nbsp; ◇</b>
          <p>
            {c.rejection ??
              (c.status === 'queued'
                ? 'Preparing the prover…'
                : c.status === 'proving'
                  ? 'Daytona · Checking 1,200 ticks'
                  : 'Composing around your movement')}
          </p>
        </div>
      </div>
    )
  }
  const replay = v.mode === 'replay',
    preview = v.mode === 'ready',
    inspect = v.mode === 'inspect'
  return (
    <>
      {replay ? (
        <div className="death">
          <h2>{v.shared === 'clear' ? 'TWO WAYS THROUGH.' : 'THERE WAS A WAY.'}</h2>
          <div className="panes">
            <label>
              {v.shared ? 'SHARED RUN' : 'YOUR RUN'} <span>· {v.recorded ?? v.hit}</span>
            </label>
            <label>
              THE WITNESS <span>· {v.tick}</span>
            </label>
          </div>
          {!v.shared && (
            <div className="replay-caption">
              Your run froze. <em>Cyan survives.</em> Scrub to see the turn.
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="frame">
            <b />
            <b />
            <b />
            <b />
            {[0, 64, 128, 192, 256, 320, 384, 448].map((y) => (
              <span key={y} style={{ top: (y / 448) * 100 + '%' }}>
                {String(y).padStart(3, '0')}
              </span>
            ))}
          </div>
          <div className="hud row">
            <div>
              <small>{preview ? 'Preview' : inspect ? 'Witness' : 'Survival'}</small>
              <div>{preview ? v.attack.id : (v.tick / 60).toFixed(2) + ' s'}</div>
            </div>
            <div>
              <small>Graze</small>
              <div>
                <em>✦</em> {String(v.grazes).padStart(3, '0')}
              </div>
            </div>
          </div>
        </>
      )}
      {v.alert && <div className="warning">Uncertified · no proven path</div>}
      {v.lost ? (
        <div className="center">Graphics context lost. Waiting for recovery…</div>
      ) : v.paused && !replay && !inspect ? (
        <button className="center" onClick={() => game.toggle()}>
          Paused · Resume ▶
        </button>
      ) : v.mode === 'clear' ? (
        <button className="center clear" onClick={() => game.start()}>
          ∎ Q.E.D.<small>All 1,200 ticks survived. Play again ↻</small>
        </button>
      ) : null}
    </>
  )
}
function Toolbar({ game, v, slot }: Controls & { slot: (el: HTMLDivElement | null) => void }) {
  if (v.commission)
    return (
      <div className="toolbar">
        <small>LIVE COMMISSION</small>
        <button className="play-waiting pill" onClick={() => game.start()}>
          Play while waiting →
        </button>
      </div>
    )
  const replay = v.mode === 'replay',
    inspect = v.mode === 'inspect',
    preview = v.mode === 'ready'
  return (
    <div className="toolbar">
      {replay || inspect ? (
        <div className="transport">
          <button aria-label={v.paused ? 'Play witness' : 'Pause witness'} onClick={() => game.toggle()}>
            {v.paused ? '▶' : 'Ⅱ'}
          </button>
          <button aria-label="Playback speed" onClick={() => game.toggleSpeed()}>
            {v.speed}×
          </button>
          <input
            aria-label="Witness timeline"
            type="range"
            min="0"
            max="1199"
            value={v.tick}
            onChange={(e) => game.seek(+e.target.value)}
          />
          <small>{two(Math.floor(v.tick / 60))} / 20 s</small>
          {inspect && <button onClick={() => game.leaveInspect()}>Back</button>}
        </div>
      ) : (
        <div className="keys">
          <span>
            <kbd>WASD</kbd> Move
          </span>
          <span>
            <kbd>Shift</kbd> Focus
          </span>
          <span>
            <kbd>R</kbd> Retry
          </span>
        </div>
      )}
      <div className="actions">
        {preview ? (
          <button className="start" onClick={() => game.start()}>
            ▶ &nbsp; Begin run
          </button>
        ) : (
          <button className="retry" onClick={() => game.start()}>
            ↻ Retry
          </button>
        )}
        {replay && !v.shared && <div ref={slot} className="replay-summon" />}
        <button
          aria-pressed={v.follow}
          onClick={() => game.toggleFollow()}
          title="Show the next 24 ticks of the witness during play"
        >
          <span className="switch" /> Follow proof
        </button>
        <button
          aria-pressed={v.river}
          onClick={() => game.toggleRiver()}
          title="Show the River of Survival"
        >
          <span className="switch" /> River
        </button>
      </div>
    </div>
  )
}
function App() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [game, setGame] = useState<Game>()
  const [, refresh] = useState(0)
  const [slot, setSlot] = useState<HTMLDivElement | null>(null)
  const [failed, setFailed] = useState(false)
  useLayoutEffect(() => {
    let g: Game
    try {
      g = new Game(canvas.current!, () => refresh((i) => i + 1))
    } catch (e) {
      if (!(e instanceof Error && e.message === 'WebGL2 unavailable')) console.error(e)
      setFailed(true)
      return
    }
    setGame(g)
    if (['verify', 'm3'].includes(import.meta.env.MODE)) Object.assign(window, { qed: g })
    if (import.meta.env.MODE === 'm3') Object.assign(window, { referee: connected })
    return () => g.dispose()
  }, [])
  const v = game?.snapshot()
  return (
    <main>
      <article className={'arena ' + (v?.mode ?? 'loading')}>
        {game && v && <Header game={game} v={v} />}
        <div className="stage">
          <canvas
            ref={canvas}
            tabIndex={0}
            aria-label="Survive for twenty seconds. Move with WASD, arrows or drag. Shift to focus, Space to pause and R to retry."
          />
          {game && v && <HUD game={game} v={v} />}
          {failed && (
            <div className="center">
              WebGL2 is unavailable. Enable hardware acceleration, restart your browser and reload.
            </div>
          )}
        </div>
        {game && v && <Toolbar game={game} v={v} slot={setSlot} />}
      </article>
      {game && v && (
        <ReplayActions.Provider value={slot}>
          <Paper game={game} v={v} />
        </ReplayActions.Provider>
      )}
    </main>
  )
}
createRoot(document.getElementById('root')!).render(
  <Connection>
    <App />
  </Connection>,
)
