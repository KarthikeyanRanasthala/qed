import { FRAMES, FPS, START, decodeInputs, reconstruct, type Point } from '@qed/engine'
import { Arena, type Frame } from './scene/arena'
import { Run, quantize, schedule } from './run'
import { Synth } from './audio'
import {
  seeds,
  delivered,
  type OfferedLemma,
  type Attack,
  type AttackSource,
  type Certificate,
  type CommissionViewState,
  type WorldFeedState,
} from './source'

type Mode = 'ready' | 'play' | 'impact' | 'replay' | 'inspect' | 'clear'
const last = FRAMES - 1,
  step = 1000 / FPS
const motion = ['ArrowUp', 'KeyW', 'ArrowDown', 'KeyS', 'ArrowLeft', 'KeyA', 'ArrowRight', 'KeyD']
const plates = [234, 424, 304, 418, 313, 410, 552, 485, 397, 443, 928, 714]
export class Game {
  private synth = new Synth()
  private arena: Arena
  private worker?: Worker
  private cache = new Map<string, Certificate>()
  private good = 0
  private observer: ResizeObserver
  private abort = new AbortController()
  private keys = new Set<string>()
  private drag?: Point
  private pointerId?: number
  private reduced = matchMedia('(prefers-reduced-motion: reduce)')
  private elapsed = 0
  private previewTime = 0
  private accumulator = 0
  private clock = 0
  private raf = 0
  private notified = 0
  private dirty = true
  private beforeInspect: Mode = 'ready'
  private wasPaused = false
  private score!: ReturnType<typeof schedule>
  private lost = false
  private warning = ''
  private index = 0
  private mode: Mode = 'ready'
  private paused = false
  private follow = false
  private river = true
  private speed = 1
  private cursor = 0
  private profile?: number[]
  private commission?: CommissionViewState
  private feed?: WorldFeedState
  attack!: Attack
  proof?: Certificate
  run!: Run
  // The verification entry can drive the same accumulator with a manual clock.
  manual = false
  onFinish?: (run: Run, attack: Attack, number: number) => void
  private shared?: ReturnType<typeof reconstruct>
  onTick?: () => void
  onFrame?: (ms: number) => void

  constructor(
    private canvas: HTMLCanvasElement,
    private notify: () => void,
    readonly source: AttackSource = seeds,
  ) {
    this.arena = new Arena(canvas)
    this.select(0)
    const options = { signal: this.abort.signal }
    window.addEventListener('keydown', this.key, options)
    window.addEventListener(
      'keyup',
      (e) => {
        this.keys.delete(e.code)
        if (!e.shiftKey) this.keys.delete('ShiftLeft')
      },
      options,
    )
    window.addEventListener('blur', this.suspend, options)
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden) this.suspend()
      },
      options,
    )
    canvas.addEventListener(
      'webglcontextlost',
      (e) => {
        e.preventDefault()
        this.lost = true
        this.suspend()
        this.changed()
      },
      options,
    )
    canvas.addEventListener(
      'webglcontextrestored',
      () => {
        this.lost = false
        this.arena.restore()
        this.changed()
      },
      options,
    )
    canvas.addEventListener(
      'pointerdown',
      (e) => {
        if (!e.isPrimary || e.button !== 0 || this.lost) return
        canvas.focus({ preventScroll: true })
        if (this.mode === 'ready' || this.mode === 'clear') this.start()
        if (this.mode !== 'play' || this.paused) return
        canvas.setPointerCapture(e.pointerId)
        this.pointerId = e.pointerId
        this.drag = this.arena.pointer(e.clientX, e.clientY)
      },
      options,
    )
    canvas.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerId === this.pointerId) this.drag = this.arena.pointer(e.clientX, e.clientY)
      },
      options,
    )
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'])
      canvas.addEventListener(
        event,
        () => {
          this.drag = undefined
          this.pointerId = undefined
        },
        options,
      )
    this.observer = new ResizeObserver(() => {
      this.arena.resize()
      this.dirty = true
    })
    this.observer.observe(canvas)
    this.raf = requestAnimationFrame(this.loop)
  }
  private key = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const code = e.code
    if (code === 'KeyR' && !e.repeat) {
      this.start()
      return
    }
    if (e.target instanceof HTMLSelectElement) return
    if (e.target instanceof HTMLInputElement && code.startsWith('Arrow')) return
    if ((code === 'Space' || code === 'Enter') && e.target instanceof HTMLButtonElement) return
    if (code === 'Escape' && this.mode === 'ready') return
    if (code === 'Space' || code === 'Escape' || code === 'KeyP') {
      e.preventDefault()
      if (!e.repeat) this.toggle()
    } else if (motion.includes(code) || code.startsWith('Shift')) {
      e.preventDefault()
      if (this.mode === 'ready' && motion.includes(code)) {
        this.start()
        if (e.shiftKey) this.keys.add('ShiftLeft')
      }
      this.keys.add(code)
    }
  }
  private release(keepClock = false) {
    this.keys.clear()
    this.drag = undefined
    this.pointerId = undefined
    this.synth.cancel()
    if (!keepClock) this.clock = 0
    this.accumulator = 0
  }
  private suspend = () => {
    this.release()
    if (!['ready', 'clear'].includes(this.mode)) this.paused = true
    this.changed()
  }
  private changed() {
    this.dirty = true
    this.notify()
  }
  watchReplay(replay: {
    delivery?: OfferedLemma
    number: number
    version: string
    proofHash: string
    inputs: ArrayBuffer
    nonce: string
    cleared: boolean
    survivedFrames: number
  }) {
    const index = replay.number - 1
    const attack = replay.delivery ? delivered(replay.delivery, 'Library') : this.source.load(index)
    if (attack.hash !== replay.proofHash || attack.version !== replay.version)
      throw Error('Unknown proof')
    const inputs = decodeInputs(replay.inputs, replay.nonce, replay.proofHash)
    const r = reconstruct(attack.events, inputs)
    if (r.cleared !== replay.cleared || r.survivedFrames !== replay.survivedFrames)
      throw Error('Replay mismatch')
    this.select(index, attack)
    this.shared = r
    this.mode = 'replay'
    this.elapsed = 900
    this.speed = 1
    this.cursor = 0
    this.changed()
  }
  private leaveShare() {
    if (this.shared) history.replaceState(null, '', '/')
    this.shared = undefined
  }
  offer(a: OfferedLemma, personal: boolean) {
    this.select(a.number - 1, delivered(a, personal ? 'Commission' : 'Library'))
  }
  select(index: number, remote?: Attack) {
    this.commission = undefined
    this.leaveShare()
    this.release()
    this.worker?.terminate()
    this.index = index
    this.attack = remote ?? this.source.load(index)
    this.run = new Run(this.attack.events)
    this.mode = 'ready'
    this.paused = false
    this.elapsed = 0
    this.previewTime = 0
    this.warning = ''
    this.score = schedule(this.attack.events)
    this.arena.setAttack(this.attack, this.score.active, this.score.pulse)
    // Only reuse bundled, immutable scores. A remote delivery has to prove
    // its own version, events and bytes even if its claimed hash is familiar.
    this.proof =
      !remote && this.source === seeds && this.attack.version === 'QED1' && !this.attack.encoded
        ? this.cache.get(this.attack.hash)
        : undefined
    this.cursor = plates[index] ?? 230
    if (!this.proof) {
      const worker = (this.worker = new Worker(new URL('./prover.worker.ts', import.meta.url), {
        type: 'module',
      }))
      const finish = (proof?: Certificate) => {
        if (this.worker !== worker) return
        worker.terminate()
        this.worker = undefined
        if (!proof) {
          if (remote || (this.cache.size && index !== this.good)) this.select(this.good)
          this.warning = 'Proof check failed. Reload to try again.'
        } else {
          this.proof = proof
          if (!remote) this.cache.set(this.attack.hash, proof)
          if (remote && this.mode === 'ready')
            this.cursor = Math.max(230, Math.min(1120, proof.peakFrame))
          if (this.source !== seeds && this.cache.size > 1) {
            for (const hash of this.cache.keys()) if (hash !== this.attack.hash) this.cache.delete(hash)
          }
          if (!remote) this.good = index
          if (!this.paused && !document.hidden) this.synth.stamp()
        }
        this.changed()
      }
      worker.onmessage = (e) => finish(e.data)
      worker.onerror = () => finish()
      worker.postMessage(this.attack)
    } else {
      if (!remote) this.good = index
      this.synth.stamp()
    }
    this.changed()
  }
  setCommission(value?: CommissionViewState) {
    if (value && !this.commission) {
      this.release()
      this.cursor = 0
      this.elapsed = 0
      this.previewTime = 0
      this.mode = 'ready'
      this.paused = false
    }
    this.commission = value
    this.changed()
  }
  setWorldFeed(value: WorldFeedState) {
    this.feed = value
    this.changed()
  }
  start() {
    if (this.lost) return
    this.commission = undefined
    this.release()
    this.leaveShare()
    this.mode = 'play'
    this.run = new Run(this.attack.events)
    this.cursor = this.elapsed = 0
    this.paused = false
    this.speed = 1
    this.canvas.focus({ preventScroll: true })
    this.voices(0)
    this.changed()
  }
  private voices(t: number) {
    for (const shot of this.score.volleys[t]) this.synth.volley(shot.part, shot.angle)
  }
  toggle() {
    if (this.lost) return
    if (this.mode === 'ready' || this.mode === 'clear') {
      this.start()
      return
    }
    if (this.paused && this.cursor === last && (this.mode === 'replay' || this.mode === 'inspect'))
      this.cursor = 0
    if (this.mode === 'replay') this.elapsed = 900
    this.paused = !this.paused
    this.release()
    this.changed()
  }
  seek(t: number) {
    if (!this.proof || this.lost) return
    this.release()
    if (this.mode === 'impact' || this.mode === 'replay') {
      this.mode = 'replay'
      this.elapsed = 900
    }
    if (this.mode !== 'replay' && this.mode !== 'inspect') {
      this.beforeInspect = this.mode
      this.wasPaused = this.paused
      this.mode = 'inspect'
    }
    this.paused = true
    this.cursor = Math.min(last, Math.max(0, Math.round(t)))
    this.changed()
  }
  leaveInspect() {
    this.release()
    this.mode = this.beforeInspect
    this.cursor = this.mode === 'ready' ? (plates[this.index] ?? 230) : this.run.tick
    this.paused = this.wasPaused
    this.changed()
  }
  sound() {
    this.synth.toggle()
    this.changed()
  }
  toggleSpeed() {
    this.speed = 3 - this.speed
    this.changed()
  }
  toggleRiver() {
    this.river = !this.river
    this.changed()
  }
  toggleFollow() {
    this.follow = !this.follow
    this.changed()
  }
  private get focus() {
    return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')
  }
  private get moving() {
    return (
      (!this.shared || !!this.proof) &&
      !this.paused &&
      !this.lost &&
      this.mode !== 'ready' &&
      this.mode !== 'clear'
    )
  }
  private get split() {
    return this.mode === 'replay'
      ? this.reduced.matches
        ? 1
        : 1 - (1 - Math.min(1, (this.elapsed - 500) / 340)) ** 3
      : 0
  }
  snapshot() {
    return {
      attack: this.attack,
      proof: this.proof,
      mode: this.mode,
      paused: this.paused,
      river: this.river,
      follow: this.follow,
      speed: this.speed,
      sound: this.synth.enabled,
      tick: this.cursor,
      active: this.score.active[this.cursor],
      index: this.index,
      alert: this.mode === 'play' && this.run.outside,
      grazes: this.run.grazes,
      profile: this.profile,
      lost: this.lost,
      shared: this.shared?.cleared ? 'clear' : this.shared ? 'death' : undefined,
      recorded: this.shared ? Math.min(this.cursor, this.shared.samples.length - 1) : undefined,
      hit: this.run.result === 'hit' ? this.run.tick : null,
      focus: this.focus,
      warning: this.warning,
      feed: this.feed,
      commission: this.commission,
      quality: this.arena.quality,
      reduced: this.reduced.matches,
    }
  }
  private playTick() {
    this.onTick?.()
    const dir = (i: number) => Number(this.keys.has(motion[i]) || this.keys.has(motion[i + 1]))
    const [x, y] = this.run.point
    const dx = this.drag ? this.drag[0] - x : 4 * (dir(6) - dir(4))
    const dy = this.drag ? this.drag[1] - y : 4 * (dir(2) - dir(0))
    const g = this.run.grazes
    this.run.advance(quantize(dx, dy, this.focus), this.proof)
    this.cursor = this.run.tick
    this.voices(this.cursor)
    if (this.run.grazes > g) this.synth.graze()
    if (this.run.result) {
      this.profile = this.run.profile
      this.onFinish?.(this.run, this.attack, this.index + 1)
      this.mode = this.run.result === 'hit' ? 'impact' : 'clear'
      this.release(true)
      if (this.mode === 'impact') this.synth.impact()
      else this.synth.stamp()
      this.changed()
    }
  }
  advance(dt: number) {
    if (!this.moving) return
    this.dirty = true
    if (this.mode === 'impact') {
      this.elapsed += dt
      if (this.elapsed < 80) return
      if (!this.proof && this.warning) {
        this.paused = true
        this.changed()
        return
      }
      const u = Math.min(1, (this.elapsed - 80) / 420)
      this.cursor = Math.min(
        last,
        this.run.tick + (this.reduced.matches ? 0 : Math.floor((420 / step) * 0.25 * u)),
      )
      if (u >= 1 && this.proof) {
        this.mode = 'replay'
        this.elapsed = 500
        this.accumulator = 0
        this.changed()
      }
      return
    }
    if (this.mode === 'replay') this.elapsed += dt
    this.accumulator += dt * (this.mode === 'play' ? 1 : this.speed)
    while (this.accumulator >= step) {
      this.accumulator -= step
      if (this.mode === 'play') this.playTick()
      else {
        this.cursor = Math.min(last, this.cursor + 1)
        this.voices(this.cursor)
        if (this.cursor === last) {
          this.paused = true
          this.elapsed = 900
          this.release()
          this.changed()
        }
      }
    }
  }
  draw() {
    if (this.lost) return
    const witness = this.mode === 'replay' || this.mode === 'inspect'
    const preview = this.mode === 'ready'
    const player = witness || preview ? (this.proof?.path[this.cursor] ?? START) : this.run.point
    const u = Math.min(1, Math.max(0, (this.elapsed - 80) / 420))
    const f: Frame = {
      previewTime: preview ? this.previewTime : 0,
      tick: this.cursor,
      player: this.commission ? [-900, -900] : player,
      proof: this.proof,
      alert: this.run.outside || this.mode === 'impact',
      focus: this.focus,
      follow: this.follow,
      showRiver: !this.commission && this.river,
      sparks: this.run.sparks,
      witness,
      hit:
        !this.commission && this.run.result === 'hit'
          ? { point: this.run.point, tick: this.run.tick, progress: u * u * (3 - 2 * u) }
          : undefined,
      recorded: this.shared
        ? {
            ...this.shared.samples[Math.min(this.cursor, this.shared.samples.length - 1)],
            tick: Math.min(this.cursor, this.shared.samples.length - 1),
            hit: !this.shared.cleared && this.cursor >= this.shared.survivedFrames,
          }
        : undefined,
      split: this.split,
      reduced: this.reduced.matches,
      commission: this.commission,
    }
    this.arena.render(f)
    this.dirty = false
  }
  private loop = (now: number) => {
    if (!this.manual && this.moving) {
      const dt = this.clock ? now - this.clock : 0
      if (dt > 0) {
        this.arena.adapt(dt)
        this.onFrame?.(dt)
      }
      this.clock = now
      this.advance(Math.min(dt, 250))
    }
    if (
      this.mode === 'ready' &&
      !this.lost &&
      !this.manual &&
      !this.reduced.matches &&
      !document.hidden &&
      now - this.clock >= 1000 / 30
    ) {
      this.previewTime += this.clock ? (now - this.clock) * 0.06 : 0
      this.clock = now
      if (!this.dirty) this.draw()
    }
    if (this.dirty && !this.lost) {
      this.draw()
      if (this.manual || now - this.notified > 45 || !this.moving) {
        this.notify()
        this.notified = now
      }
    }
    this.raf = requestAnimationFrame(this.loop)
  }
  dispose() {
    cancelAnimationFrame(this.raf)
    this.abort.abort()
    this.worker?.terminate()
    this.observer.disconnect()
    this.synth.dispose()
    this.arena.dispose()
  }
}
export type View = ReturnType<Game['snapshot']>
