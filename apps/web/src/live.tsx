import { Component, useEffect, useState, useRef, type ReactNode } from 'react'
import {
  ConvexProvider,
  ConvexReactClient,
  useConvexConnectionState,
  useQuery,
  useMutation,
} from 'convex/react'
import { encodeInputs } from '@qed/engine'
import { api } from '../../../convex/_generated/api'
import type { Controls } from './Paper'

const url = import.meta.env.VITE_CONVEX_URL
function connect() {
  if (!url) return
  try {
    return new ConvexReactClient(url)
  } catch {
    return
  }
}
export const connected = connect()
export function Connection({ children }: { children: ReactNode }) {
  return connected ? <ConvexProvider client={connected}>{children}</ConvexProvider> : children
}

function random(bytes: number) {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')
}
function session() {
  const key = 'qed-session-v1'
  const fresh = random(32)
  try {
    const saved = localStorage.getItem(key)
    if (saved && /^[0-9a-f]{64}$/.test(saved)) return saved
    localStorage.setItem(key, fresh)
  } catch {
    /* Private browsing can restrict persistence. Keep an in-memory capability. */
  }
  return fresh
}
const link = location.pathname.match(/^\/r\/([a-f0-9]{32})\/?$/)?.[1]
type Claim = { nonce: string; number: number; error?: boolean }
type LiveProps = Controls & {
  children: (profile?: number[], verified?: boolean, serverMs?: number) => ReactNode
}
export class Live extends Component<LiveProps, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (this.state.failed)
      return (
        <>
          {this.props.children(this.props.v.profile)}
          <p>Playing locally · world feed unavailable</p>
        </>
      )
    return <RecordSheet {...this.props} />
  }
}
function RecordSheet({ game, v, children }: LiveProps) {
  const [token] = useState(session)
  const [claim, setClaim] = useState<Claim>()
  const [error, setError] = useState('')
  const [cursor, setCursor] = useState(0)
  const seen = useRef(false)
  const { isWebSocketConnected: online } = useConvexConnectionState()
  const open = useMutation(api.players.open)
  const submit = useMutation(api.runs.submit)
  const retry = useMutation(api.runs.retry)
  const share = useMutation(api.runs.share)
  const me = useQuery(api.players.me, { token })
  const paper = useQuery(api.lemma.paper, { number: v.index + 1 })
  const links = useQuery(api.runs.links, me ? { token } : 'skip')
  const recent = useQuery(api.feed.recent, {})
  const summon = useMutation(api.commission.summon)
  const shown = useRef('')
  const [busy, setBusy] = useState(false)
  const commission = useQuery(api.commission.view, { token })
  const result = useQuery(api.runs.status, claim && me ? { token, nonce: claim.nonce } : 'skip')
  const replay = useQuery(api.attacks.lookupByShare, link ? { shareId: link } : 'skip')

  useEffect(() => {
    // Convex preserves mutation order across reconnects. Starting play never waits on it.
    void open({ token }).catch(() => setError('Playing locally'))
    game.onFinish = (run, attack, number) => {
      const nonce = random(16)
      const inputs = encodeInputs(run.inputs, nonce, attack.hash)
      setClaim({ nonce, number })
      setError('')
      void submit({
        token,
        nonce,
        number,
        inputs,
        version: attack.version,
        proofHash: attack.hash,
        claimedFrames: run.result === 'clear' ? 1200 : run.tick,
        claimedClear: run.result === 'clear',
      }).catch(() => {
        setClaim((c) => (c?.nonce === nonce ? { ...c, error: true } : c))
      })
    }
    return () => {
      game.onFinish = undefined
    }
  }, [game, token, open, submit])
  useEffect(() => {
    if (!link || replay === undefined || location.pathname === '/') return
    if (!replay) {
      if (game.snapshot().shared) game.select(0)
      setError('Replay unavailable or revoked')
    } else if (!seen.current) {
      seen.current = true
      // Never interrupt a game started while a slow link was resolving.
      if (game.snapshot().mode !== 'ready') return
      try {
        game.watchReplay(replay)
      } catch {
        setError('Replay does not match this edition')
      }
    }
  }, [replay, game])
  useEffect(() => {
    setCursor(0)
    if (!recent || recent.length < 2) return
    const id = setInterval(() => setCursor((c) => (c + 1) % recent.length), 5200)
    return () => clearInterval(id)
  }, [recent])
  const item = recent?.[cursor] ?? recent?.[0]
  const verified = result?.verified === 'ok'
  const live = online && me && paper?.proofHash === v.attack.hash
  const mine = claim?.number === v.index + 1 && !v.shared
  const active =
    !!commission && !commission.attack && ['queued', 'writing', 'proving'].includes(commission.status)
  const eligible = !!me && me.deaths >= 2
  const offered = commission?.late ?? commission?.attack
  useEffect(() => {
    if (
      !commission ||
      (link && location.pathname !== '/') ||
      v.shared ||
      ['play', 'inspect', 'impact'].includes(v.mode)
    )
      return
    const key = commission.selected
      ? commission.id + '/' + commission.selected
      : [
          commission.id,
          commission.status,
          commission.ordinal,
          commission.source,
          commission.draft,
          commission.selected,
        ].join('/')
    if (key === shown.current) return
    shown.current = key
    const f = commission.failure
    const rejection = f
      ? f.reason === 'no-path'
        ? 'No proven path at t = ' + ((f.frame ?? 0) / 60).toFixed(1) + ' s'
        : f.reason === 'idle'
          ? 'Idle clear rejected'
          : f.detail
      : undefined
    if (active) {
      game.setCommission({
        status: commission.status,
        source: commission.source,
        family: commission.family,
        previous: commission.previous,
        ordinal: commission.ordinal ?? 1,
        failedAt: f?.frame,
        rejection,
        interrupted: commission.interrupted,
        counts: commission.counts ? new Uint16Array(commission.counts) : undefined,
        elapsedMs: commission.elapsedMs,
      })
    } else if (commission.attack) {
      try {
        game.offer(commission.attack, commission.status === 'ready')
      } catch {
        game.setCommission()
        setError('Unable to read proof')
      }
    } else game.setCommission()
  }, [game, commission, active, v.mode, v.shared])
  const request = async () => {
    setBusy(true)
    try {
      await summon({ token, nonce: random(16) })
    } catch {
      setError('Could not commission a lemma')
    } finally {
      setBusy(false)
    }
  }
  const others = links?.filter((r) => !mine || r.nonce !== claim?.nonce)
  const toggleShare = async (nonce: string, enabled: boolean) => {
    try {
      await share({ token, nonce, enabled })
      setError('')
    } catch {
      setError('Could not change sharing')
    }
  }
  return (
    <>
      {children(
        me?.samples ? me.fingerprint : v.profile,
        !!me?.samples,
        live ? paper.proof.elapsedMs : undefined,
      )}
      <section
        className="register"
        aria-label="World record"
        data-live={!!live}
        data-commission={commission?.id}
        data-stage={commission?.status}
      >
        <div className="row">
          <strong>{live ? '● Live' : '○ Local'}</strong>
          {live && (
            <span className="tallies">
              <b data-kills={paper.kills}>{paper.kills}</b> kills ·{' '}
              <b data-clears={paper.clears}>{paper.clears}</b> clears
            </span>
          )}
          {live && paper.first && <span className="engraving">First Clear · {paper.first.handle}</span>}
          {!live && <span>Seed library available</span>}
        </div>
        {live && item && (
          <div className="ticker" data-latest={recent?.[0]?.at}>
            Worldwide · {item.handle} {item.cleared ? 'cleared' : 'fell at tick ' + item.frames + ' in'}{' '}
            {item.title}
          </div>
        )}
        {v.shared && replay && <div>Verified replay · {replay.handle}</div>}
        {mine && claim && (
          <div className="row outcome" role="status">
            <span>
              {claim.error
                ? 'Submission unavailable'
                : verified
                  ? '✓ Verified'
                  : result?.verified === 'failed'
                    ? 'Replay unverified'
                    : result?.canRetry
                      ? 'Verification delayed'
                      : online
                        ? 'Verifying replay in Daytona…'
                        : 'Queued until reconnect'}
            </span>
            {result?.canRetry && (
              <button
                onClick={() => {
                  setError('')
                  void retry({ token, nonce: claim.nonce }).catch(() =>
                    setError('Retry unavailable. Try again shortly.'),
                  )
                }}
              >
                Retry verification
              </button>
            )}
            {verified && result.shareId && (
              <a href={'/r/' + result.shareId} target="_blank" rel="noopener noreferrer">
                Open replay ↗
              </a>
            )}
            {verified && (
              <button onClick={() => toggleShare(claim.nonce, !result.shareId)}>
                {result.shareId ? 'Revoke link' : 'Share replay'}
              </button>
            )}
          </div>
        )}
        {!!others?.length && (
          <details>
            <summary>Shared replays · {others.length}</summary>
            {others.map((r) => (
              <div className="row" key={r.nonce}>
                <a href={'/r/' + r.shareId} target="_blank" rel="noopener noreferrer">
                  {r.title} · {r.frames} ticks ↗
                </a>
                <button onClick={() => toggleShare(r.nonce, false)}>Revoke link</button>
              </div>
            ))}
          </details>
        )}
        {error && <div role="status">{error}</div>}
        {live && eligible && !v.shared && (
          <div className="row summon">
            {active ? (
              <span className="status-dot">Architect · {commission.status}</span>
            ) : (
              <button disabled={busy} onClick={request}>
                Summon personal lemma
              </button>
            )}
            {commission?.status === 'library' && <span>Library · {commission.reason}</span>}
            {offered &&
              !active &&
              !['play', 'impact', 'inspect'].includes(v.mode) &&
              offered.hash !== v.attack.hash && (
                <button
                  onClick={() =>
                    game.offer(offered, !!commission?.late || commission?.status === 'ready')
                  }
                >
                  Load {offered.title} →
                </button>
              )}
          </div>
        )}
      </section>
    </>
  )
}
