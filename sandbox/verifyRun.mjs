import { decodeInputs, reconstruct, solve, proofHash } from '@qed/engine'
import { createHash } from 'node:crypto'

// Metadata is supplied by the owner from the immutable database row.
export async function verifyRun(events, log, job) {
  if (job.version !== 'QED1' || createHash('sha256').update(log).digest('hex') !== job.inputsHash)
    throw Error('binding')
  const inputs = decodeInputs(Uint8Array.from(log).buffer, job.nonce, job.proofHash)
  const { samples, ...result } = reconstruct(events, inputs)
  if (job.claimedFrames !== result.survivedFrames || job.claimedClear !== result.cleared)
    throw Error('claim')
  const proof = solve(events)
  if (proof.status !== 'PROVEN' || (await proofHash(proof)) !== job.proofHash) throw Error('proof')
  return result
}
