import { randomBytes } from 'node:crypto'
import { lemmas, compile, solve, encodeInputs, reconstruct } from '@qed/engine'
import { ConvexHttpClient } from 'convex/browser'
import { api } from '../convex/_generated/api.js'
import { localURL } from './local-env.mjs'
export const client = new ConvexHttpClient(localURL(), { logger: false })
export const random = (size = 16) => randomBytes(size).toString('hex')
export async function player() {
  const token = random(32)
  const handle = await client.mutation(api.players.open, { token })
  return { token, handle }
}
export async function submission(token, number, idle = false) {
  const {
    proofHash,
    version,
    proof: { idleHit },
  } = await client.query(api.lemma.paper, { number })
  const events = compile(lemmas[number - 1].score)
  const p = solve(events),
    nonce = random()
  const moves = idle
    ? Array.from({ length: idleHit }, () => ({ dx: 0, dy: 0, focus: false }))
    : p.path
        .slice(1)
        .map(([x, y], i) => ({ dx: 16 * (x - p.path[i][0]), dy: 16 * (y - p.path[i][1]), focus: false }))
  const r = reconstruct(events, moves)
  return {
    token,
    number,
    proofHash,
    version,
    nonce,
    inputs: encodeInputs(moves, nonce, proofHash),
    claimedFrames: r.survivedFrames,
    claimedClear: r.cleared,
  }
}
export async function waitFor(f) {
  const end = Date.now() + 180000
  do {
    const result = await f()
    if (result) return result
    await new Promise((r) => setTimeout(r, 400))
  } while (Date.now() < end)
  throw Error('Timed out')
}
export async function status({ token, nonce }) {
  return await waitFor(async () => {
    const r = await client.query(api.runs.status, { token, nonce })
    return r?.verified !== 'pending' && r
  })
}
