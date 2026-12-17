import test from 'node:test'
import assert from 'node:assert/strict'
import { gunzipSync } from 'node:zlib'
import { decodeRiver, encodeRiver, gzipRiver, proofHash, inside, solve, compile } from '@qed/engine'

const make = () =>
  solve(
    compile({
      family: 'fan',
      parts: [
        { primitive: 'fan', spread: 70, n: 13, angle: 90, speed: 2.2, every: 24 },
        { primitive: 'ring', speed: 1.3, n: 17, every: 68, r: 2, turn: 8 },
      ],
    }),
  )

test('QER2 matches scalar 3/4 pooling for every pixel on every even tick', async () => {
  const { river } = make(),
    before = river.slice()
  const packed = encodeRiver(river)
  assert.deepEqual(gunzipSync(await gzipRiver(river)), Buffer.from(packed))
  const decoded = decodeRiver(packed)
  assert.equal(decoded.length, 48 * 56 * 600)
  let i = 0
  for (let t = 0; t < 1200; t += 2)
    for (let y = 0; y < 112; y += 2)
      for (let x = 0; x < 96; x += 2) {
        const count =
          Number(inside(river, t, x, y)) +
          Number(inside(river, t, x + 1, y)) +
          Number(inside(river, t, x, y + 1)) +
          Number(inside(river, t, x + 1, y + 1))
        if (decoded[i++] !== (count >= 3 ? 255 : 0)) assert.fail(`pooling at ${x},${y},${t}`)
      }
  assert.deepEqual(river, before)
})

test('codec rejects corrupt lengths, invalid headers and out-of-range runs', () => {
  assert.throws(() => encodeRiver(new Uint32Array(1)))
  assert.throws(() => decodeRiver(Uint8Array.of(0)))
  for (const value of [0, 0xffffffff]) {
    const encoded = encodeRiver(new Uint32Array(403200).fill(value))
    assert.ok(encoded.length < 3200)
    assert.ok(decodeRiver(encoded).every((v) => v === (value ? 255 : 0)))
    assert.throws(() => decodeRiver(encoded.slice(0, -1)))
    assert.throws(() => decodeRiver(encoded.slice(0, -2)))
    assert.throws(() => decodeRiver(Uint8Array.of(...encoded, 128, 0)))
  }
})

test('delivery refuses incompressible masks over the wire budget', async () => {
  const river = new Uint32Array(403200)
  let random = 129
  for (let i = 0; i < river.length; i++) {
    random = (Math.imul(random, 1664525) + 1013904223) >>> 0
    river[i] = random
  }
  await assert.rejects(gzipRiver(river), /too large/)
})

test('SHA-256 binds the exact river, shot metadata and witness', async () => {
  const p = make(),
    hash = await proofHash(p)
  assert.match(hash, /^[0-9a-f]{64}$/)
  assert.equal(hash, await proofHash(make()))
  p.river[0] ^= 1
  assert.notEqual(await proofHash(p), hash)
  p.river[0] ^= 1
  p.events[0].spin++
  assert.notEqual(await proofHash(p), hash)
  p.events[0].spin--
  p.path[60] = [123, 123]
  assert.notEqual(await proofHash(p), hash)
})
