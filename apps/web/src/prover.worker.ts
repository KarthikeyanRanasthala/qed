import { solve, proofHash, decodeRiver, encodeRiver } from '@qed/engine'
import { fields } from './distance'
import type { Attack, Certificate } from './source'

self.onmessage = async ({ data: attack }: MessageEvent<Attack>) => {
  try {
    if (attack.version !== 'QED1') throw Error('Unknown proof version')
    const start = performance.now()
    // solve includes the float replay. Check the full grid, witness, events
    // and metrics against the known digest before exposing certification.
    const proof = solve(attack.events)
    const ms = performance.now() - start
    if (proof.status !== 'PROVEN' || (await proofHash(proof)) !== attack.hash)
      throw Error('Proof mismatch')
    const bytes = encodeRiver(proof.river)
    if (
      attack.encoded &&
      (bytes.length !== attack.encoded.length || bytes.some((v, i) => v !== attack.encoded![i]))
    )
      throw Error('Visual mask mismatch')
    const { distance, width } = fields(decodeRiver(attack.encoded ?? bytes))
    const { events: _, ...verified } = proof
    const result: Certificate = { ...verified, ms, distance, width }
    self.postMessage(result, {
      transfer: [proof.river.buffer, proof.counts.buffer, distance.buffer, width.buffer],
    })
  } catch {
    self.postMessage(null)
  }
}
