import { VISUAL_COLS as W, VISUAL_ROWS as H } from '@qed/engine'

// Lower envelope of parabolas. A finite sentinel keeps completely dry
// columns well-defined. The extra border is always a dry sample.
const pitch = W + 2,
  height = H + 2,
  area = pitch * height,
  far = area * 4
const sites = new Int32Array(height),
  cuts = new Float64Array(height + 1)
function transform(src: Float64Array, dst: Float64Array, start: number, step: number, n: number) {
  let k = 0
  sites[0] = 0
  cuts[0] = -Infinity
  cuts[1] = Infinity
  for (let q = 1; q < n; q++) {
    let s: number
    for (;;) {
      const v = sites[k]
      s = (src[start + step * q] + q * q - src[start + step * v] - v * v) / (2 * (q - v))
      if (s > cuts[k]) break
      k--
    }
    sites[++k] = q
    cuts[k] = s
    cuts[k + 1] = Infinity
  }
  k = 0
  for (let q = 0; q < n; q++) {
    while (cuts[k + 1] < q) k++
    const v = sites[k]
    dst[start + step * q] = (q - v) ** 2 + src[start + step * v]
  }
}

function edt(a: Float64Array, tmp: Float64Array) {
  for (let y = 0; y < height; y++) transform(a, tmp, y * pitch, 1, pitch)
  for (let x = 0; x < pitch; x++) transform(tmp, a, x, pitch, height)
}

// Shortest bank-to-bank chord, including both diagonals. Widths >= 32
// cannot trigger the tension light, so the walk has a small constant bound.
function chord(mask: Uint8Array, i: number) {
  let w = 32
  for (const s of steps) {
    let n = 1
    for (let j = i + s; mask[j] && n < 4; j += s) n++
    for (let j = i - s; mask[j] && n < 4; j -= s) n++
    w = Math.min(w, n * 8 * (s === 1 || s === pitch ? 1 : Math.SQRT2))
  }
  return Math.round((w * 255) / 32)
}
const steps = [1, pitch, pitch - 1, pitch + 1]

export function fields(frames: Uint8Array) {
  const distance = new Uint8Array(frames.length),
    width = new Uint8Array(frames.length)
  const wet = new Float64Array(area),
    dry = new Float64Array(area),
    tmp = new Float64Array(area)
  const mask = new Uint8Array(area)
  for (let start = 0; start < frames.length; start += W * H) {
    wet.fill(far)
    dry.fill(0)
    let count = 0
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = (y + 1) * pitch + x + 1
        mask[i] = frames[start + y * W + x]
        if (mask[i]) {
          wet[i] = 0
          dry[i] = far
          count++
        }
      }
    if (!count) continue // All dry, quantized -32.
    if (count < W * H) edt(wet, tmp)
    edt(dry, tmp)
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = (y + 1) * pitch + x + 1,
          j = start + y * W + x
        const d = mask[i] ? Math.sqrt(dry[i]) : -Math.sqrt(wet[i])
        distance[j] = Math.round(255 * (0.5 + Math.max(-4, Math.min(4, d)) / 8))
        // Extend the value across the dry side of a rim for bilinear sampling.
        if (mask[i]) width[j] = chord(mask, i)
        else {
          let w = 255
          for (const s of steps) {
            if (mask[i + s]) w = Math.min(w, chord(mask, i + s))
            if (mask[i - s]) w = Math.min(w, chord(mask, i - s))
          }
          width[j] = w
        }
      }
  }
  return { distance, width }
}
