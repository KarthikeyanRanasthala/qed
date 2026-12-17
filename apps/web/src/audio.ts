const scale = [0, 2, 4, 7, 9]
type Voice = { source: AudioScheduledSourceNode; gain: GainNode }

export class Synth {
  private ctx?: AudioContext
  private master?: GainNode
  private noise?: AudioBuffer
  private voices = new Set<Voice>()
  enabled = false

  toggle() {
    if (!this.ctx) {
      const ctx = (this.ctx = new AudioContext())
      this.master = ctx.createGain()
      this.master.gain.value = 0
      this.master.connect(ctx.createDynamicsCompressor()).connect(ctx.destination)
      const noise = (this.noise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.075), ctx.sampleRate))
      const data = noise.getChannelData(0)
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
    }
    this.enabled = !this.enabled
    if (this.enabled) void this.ctx.resume()
    else this.cancel()
    this.master!.gain.setTargetAtTime(this.enabled ? 0.48 : 0, this.ctx.currentTime, 0.006)
    return this.enabled
  }
  private stop(v: Voice) {
    const now = this.ctx!.currentTime
    v.gain.gain.cancelScheduledValues(now)
    v.gain.gain.setTargetAtTime(0, now, 0.003)
    v.source.stop(now + 0.015)
    this.voices.delete(v)
  }
  cancel() {
    for (const v of this.voices) this.stop(v)
  }
  private sound(hz: number, volume: number, seconds: number, to?: number) {
    if (!this.enabled) return
    if (this.voices.size >= 12) this.stop(this.voices.values().next().value!)
    const ctx = this.ctx!,
      now = ctx.currentTime,
      gain = ctx.createGain()
    let source: AudioScheduledSourceNode
    if (hz) {
      const osc = ctx.createOscillator()
      osc.frequency.setValueAtTime(hz, now)
      if (to) osc.frequency.exponentialRampToValueAtTime(to, now + seconds * 0.8)
      osc.connect(gain)
      source = osc
    } else {
      const hiss = ctx.createBufferSource(),
        filter = ctx.createBiquadFilter()
      hiss.buffer = this.noise!
      filter.type = 'bandpass'
      filter.frequency.value = 4600
      filter.Q.value = 1.4
      hiss.connect(filter).connect(gain)
      source = hiss
    }
    gain.connect(this.master!)
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.linearRampToValueAtTime(volume, now + 0.004)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + seconds)
    const voice = { gain, source }
    this.voices.add(voice)
    source.onended = () => {
      this.voices.delete(voice)
      gain.disconnect()
      source.disconnect()
    }
    source.start(now)
    source.stop(now + seconds + 0.01)
  }
  volley(part: number, angle: number) {
    const degree = scale[Math.floor(angle / 72)]
    this.sound((part % 2 ? 330 : 440) * 2 ** (degree / 12), 0.093, 0.36)
  }
  graze() {
    this.sound(0, 0.44, 0.073)
  }
  impact() {
    this.cancel()
    this.sound(92, 0.85, 0.59, 34)
  }
  stamp() {
    this.sound(587, 0.22, 1.22)
    this.sound(587 * 2.69, 0.11, 0.76)
  }
  dispose() {
    this.cancel()
    void this.ctx?.close()
  }
}
