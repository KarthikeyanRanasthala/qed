import { createPortal } from 'react-dom'
import {
  createContext,
  useContext,
  Component,
  useCallback,
  useEffect,
  useState,
  useRef,
  type ReactNode,
} from 'react'
import {
  ConvexProvider,
  ConvexReactClient,
  useConvexConnectionState,
  useQuery,
  useMutation,
} from 'convex/react'
import type { FunctionArgs } from 'convex/server'
import { encodeInputs } from '@qed/engine'
import { api } from '../../../convex/_generated/api'
import type { Controls } from './Paper'
import { commissionRetry } from './commissionRetry'

// The session and mutation stay with the live record as the action moves
// between the paper and the replay controls.
export const ReplayActions = createContext<HTMLDivElement | null>(null)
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
type Submission = Omit<FunctionArgs<typeof api.runs.submit>, 'token'>
type Claim = Pick<Submission, 'nonce' | 'number' | 'claimedClear'>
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
  const slot = useContext(ReplayActions)
  const [token] = useState(session)
  const [claim, setClaim] = useState<Claim>()
  const [unsent, setUnsent] = useState<Submission[]>([])
  const [sending, setSending] = useState(false)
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
  const [retryWindow, setRetryWindow] = useState<{ retryAt: number; until: number }>()
  const [hint, setHint] = useState('')
  const commission = useQuery(api.commission.view, { token })
  const result = useQuery(api.runs.status, claim && me ? { token, nonce: claim.nonce } : 'skip')
  const replay = useQuery(api.attacks.lookupByShare, link ? { shareId: link } : 'skip')

  // Keep each failed payload, including the original nonce, through retries
  // and new rounds. A lost acknowledgement is safe to resend.
  const send = useCallback(
    async (payload: Submission) => {
      const { nonce, number, claimedClear } = payload
      setClaim({ nonce, number, claimedClear })
      setError('')
      try {
        await submit({ ...payload, token })
        setUnsent((rows) => rows.filter((r) => r.nonce !== nonce))
      } catch {
        setUnsent((rows) => (rows.some((r) => r.nonce === nonce) ? rows : [...rows, payload]))
      }
    },
    [submit, token],
  )
  useEffect(() => {
    // Convex preserves mutation order across reconnects. Starting play never waits on it.
    void open({ token }).catch(() => setError('Playing locally'))
    game.onFinish = (run, attack, number) => {
      const nonce = random(16)
      const inputs = encodeInputs(run.inputs, nonce, attack.hash)
      void send({
        nonce,
        number,
        inputs,
        version: attack.version,
        proofHash: attack.hash,
        claimedFrames: run.result === 'clear' ? 1200 : run.tick,
        claimedClear: run.result === 'clear',
      })
    }
    return () => {
      game.onFinish = undefined
    }
  }, [game, token, open, send])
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
  const eligible = !!me && me.deaths >= 1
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
  useEffect(() => {
    if (!retryWindow) return
    // Anchor the countdown to the server's duration even if the device clock
    // differs. Localize the actual server timestamp for the wall-clock hint.
    const { until, retryAt } = retryWindow
    let timer: number
    function update() {
      const remaining = until - Date.now()
      if (remaining <= 0) {
        setHint('')
        setRetryWindow(undefined)
        return
      }
      setHint(commissionRetry(remaining, retryAt))
      // Refresh just below each minute boundary, then once at expiry.
      timer = window.setTimeout(update, remaining < 60_000 ? remaining : (remaining % 60_000) + 1)
    }
    update()
    return () => window.clearTimeout(timer)
  }, [retryWindow])
  const notice = error || hint
  const request = async () => {
    setBusy(true)
    try {
      const result = await summon({ token, nonce: random(16) })
      setError('')
      if (result.id === null)
        setRetryWindow({ retryAt: result.retryAt, until: Date.now() + result.retryAfterMs })
    } catch {
      setError('Could not commission a lemma')
    } finally {
      setBusy(false)
    }
  }
  const onBar = slot && v.mode === 'replay' && live && eligible && !v.shared && !active
  const nextProof = commission?.late && offered && offered.hash !== v.attack.hash
  const summonButton = (
    <button disabled={busy || !!retryWindow || commission?.awaitingLate} onClick={request}>
      {busy
        ? 'Requesting…'
        : commission?.awaitingLate
          ? 'Personal boss queued…'
          : 'Summon Personal Boss'}
    </button>
  )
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
              <b data-kills={paper.kills}>{paper.kills}</b> {paper.kills === 1 ? 'kill' : 'kills'} ·{' '}
              <b data-clears={paper.clears}>{paper.clears}</b> {paper.clears === 1 ? 'clear' : 'clears'}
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
        {live && paper.leaders.length > 0 && !active && (
          <div className="leaders">
            <small>Top 5 · Verified runs</small>
            <ol>
              {paper.leaders.map((r, i) => (
                <li key={i} title={r.handle + ' · ' + r.frames + ' ticks'}>
                  <b>{i + 1}</b> <span>{r.handle.replace(/^Quill-(?=[0-9a-f]{6}$)/, '')}</span>
                  <strong>{r.cleared ? 'Clear' : ((r.frames ?? 0) / 60).toFixed(2) + ' s'}</strong>
                </li>
              ))}
            </ol>
          </div>
        )}
        {unsent.length > 0 && (
          <div className="row outcome" role="status">
            <span>
              {unsent.length} unsent · Lemma {unsent[0].number}
            </span>
            <button
              disabled={!online || sending}
              onClick={async () => {
                setSending(true)
                await send(unsent[0])
                setSending(false)
              }}
            >
              {sending ? 'Retrying…' : 'Retry submission'}
            </button>
          </div>
        )}
        {mine && claim && !unsent.some((r) => r.nonce === claim.nonce) && (
          <div className="row outcome" role="status">
            <span>
              {verified
                ? '✓ Verified'
                : result?.verified === 'failed'
                  ? 'Replay unverified'
                  : result?.canRetry
                    ? 'Verification delayed'
                    : online
                      ? claim.claimedClear
                        ? 'Verifying replay in Daytona…'
                        : 'Checking collision…'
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
        {onBar &&
          createPortal(
            <>
              {nextProof ? (
                <button onClick={() => game.offer(offered, true)}>Play Personal Boss →</button>
              ) : (
                summonButton
              )}
              {notice && <span role="status">{notice}</span>}
            </>,
            slot,
          )}
        {notice && !onBar && <div role="status">{notice}</div>}
        {live && eligible && !v.shared && (
          <div className="row summon">
            {active ? (
              <span className="status-dot">Architect · {commission.status}</span>
            ) : (
              !onBar && summonButton
            )}
            {commission?.status === 'library' && commission.late?.hash !== v.attack.hash && (
              <span>
                Library ·{' '}
                {commission.awaitingLate ? 'Personal boss queued for next round' : commission.reason}
              </span>
            )}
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
