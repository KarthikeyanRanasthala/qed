import { COLS, ROWS, FRAMES } from './physics.js'
import type { Proof } from './proof.js'

export const VISUAL_COLS = COLS / 2,
  VISUAL_ROWS = ROWS / 2,
  VISUAL_FRAMES = FRAMES / 2
export const MAX_RIVER_BYTES = 150_000
const framePixels = VISUAL_COLS * VISUAL_ROWS
const pixels = framePixels * VISUAL_FRAMES
const exactWords = (FRAMES * ROWS * COLS) / 32

/**
 * Visual mask only. Use 3-of-4 coverage per 8 px square at even ticks.
 * Each pair of 4 px columns fits in one word. Never touch the exact kernel.
 */
function downsample(river: Uint32Array) {
  if (river.length !== exactWords) throw new Error('wrong proof grid size')
  const bytes = new Uint8Array(pixels / 8)
  let pixel = 0
  for (let t = 0; t < FRAMES; t += 2)
    for (let y = 0; y < ROWS; y += 2) {
      const start = (t * ROWS + y) * 3
      for (let j = start; j < start + 3; j++) {
        const a = river[j],
          b = river[j + 3]
        const both = a & b,
          any = a | b
        const covered = (both & (any >>> 1)) | ((both >>> 1) & any)
        for (let bit = 0; bit < 32; bit += 2, pixel++)
          bytes[pixel >>> 3] |= ((covered >>> bit) & 1) << (pixel & 7)
      }
    }
  return bytes
}

/**
 * QER2. Bit-packed, row-major, LSB first. XOR against the preceding frame, then byte RLE. A control byte
 * encodes 1..128 bytes. High bit means repeat the next byte, else copy
 * that many literal bytes. Byte runs can span rows and frames.
 */
export function encodeRiver(river: Uint32Array) {
  const src = downsample(river)
  // Walk backwards so the previous frame is still undifferenced.
  const stride = framePixels / 8
  for (let i = src.length - 1; i >= stride; i--) src[i] ^= src[i - stride]
  const output: number[] = [81, 69, 82, 50]
  let i = 0
  const run = () => i + 2 < src.length && src[i] === src[i + 1] && src[i] === src[i + 2]
  while (i < src.length) {
    const start = i
    if (run()) {
      while (i < src.length && i - start < 128 && src[i] === src[start]) i++
      output.push(128 | (i - start - 1), src[start])
    } else {
      while (i < src.length && i - start < 128 && !run()) i++
      output.push(i - start - 1)
      for (let j = start; j < i; j++) output.push(src[j])
    }
  }
  return Uint8Array.from(output)
}

/** Decode a gunzipped QER2 file to 600 consecutive R8 textures (0 or 255). */
export function decodeRiver(input: Uint8Array) {
  if (input[0] !== 81 || input[1] !== 69 || input[2] !== 82 || input[3] !== 50)
    throw new Error('invalid river header')
  const result = new Uint8Array(pixels)
  let pos = 0
  for (let i = 4; i < input.length; ) {
    const control = input[i++],
      length = (control & 127) + 1,
      repeat = Boolean(control & 128)
    if (i + (repeat ? 1 : length) > input.length || pos + length * 8 > pixels)
      throw new Error('invalid river run')
    for (let n = 0; n < length; n++) {
      const value = input[repeat ? i : i++]
      for (let j = 0; j < 8; j++) result[pos++] = ((value >>> j) & 1) * 255
    }
    if (repeat) i++
  }
  if (pos !== pixels) throw new Error('incomplete river')
  for (let i = framePixels; i < pixels; i++) result[i] ^= result[i - framePixels]
  return result
}

/** Browser/Node transport boundary. Never publish an oversized visual stream. */
export async function gzipRiver(river: Uint32Array) {
  const stream = new Blob([encodeRiver(river)]).stream().pipeThrough(new CompressionStream('gzip'))
  const compressed = new Uint8Array(await new Response(stream).arrayBuffer())
  if (compressed.length > MAX_RIVER_BYTES)
    throw new Error(`river payload too large: ${compressed.length}`)
  return compressed
}

/** Stable across host byte order, object key ordering, timers and gzip implementations. */
export async function proofHash(proof: Proof): Promise<string> {
  const { events, path, counts, narrowest, dangerVec, peak, peakFrame, idleHit, verification, river } =
    proof
  const header = new TextEncoder().encode(
    JSON.stringify([
      'QED1',
      events.map((b) => [
        b.birth,
        b.life,
        b.x,
        b.y,
        b.vx,
        b.vy,
        b.r,
        b.primitive,
        b.kind,
        b.color,
        b.angle,
        b.spin,
        b.part,
      ]),
      path,
      Array.from(counts),
      narrowest.cells,
      narrowest.frame,
      dangerVec,
      peak,
      peakFrame,
      idleHit,
      verification.ok,
      verification.margin,
      verification.closest,
    ]),
  )
  const bytes = new Uint8Array(header.length + river.byteLength)
  bytes.set(header)
  const words = new DataView(bytes.buffer, header.length)
  for (let i = 0; i < river.length; i++) words.setUint32(i * 4, river[i], true)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, '0')).join('')
}
