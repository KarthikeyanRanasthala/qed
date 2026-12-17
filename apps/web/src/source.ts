import { compile, lemmas, type Lemma, type Proof, type Family } from '@qed/engine'
import hashes from '../../../packages/qed-engine/test/proofs.json'

export interface Attack extends Lemma {
  version: string
  origin: 'Seed' | 'Library' | 'Commission'
  events: Proof['events']
  hash: string
  source?: string
  quadrant?: number
  lift?: number
  quadrantLift?: number
  elapsedMs?: number
  // A remote source may supply a gunzipped QER2 object alongside the events.
  encoded?: Uint8Array
}
export type Certificate = Omit<Proof, 'events'> & {
  ms: number
  distance: Uint8Array
  width: Uint8Array
}
export interface AttackSource {
  catalog: readonly Lemma[]
  load(index: number): Attack
}
export const seeds: AttackSource = {
  catalog: lemmas,
  load(index) {
    const lemma = lemmas[index]
    return {
      ...lemma,
      origin: 'Seed',
      version: 'QED1',
      events: compile(lemma.score),
      hash: hashes[lemma.id as keyof typeof hashes],
    }
  },
}
export interface CommissionViewState {
  status: 'queued' | 'writing' | 'proving' | 'ready' | 'library' | 'failed'
  source: string
  previous?: string
  family?: Family
  ordinal?: number
  rejection?: string
  interrupted?: boolean
  elapsedMs?: number
  failedAt?: number
  counts?: Uint16Array
}
export interface WorldFeedState {
  version: string
  entries: readonly { number: number; family: Family; title: string; clears: number; deaths: number }[]
}

export interface OfferedLemma {
  number: number
  title: string
  score: Lemma['score']
  hash: string
  version: string
  source: string
  quadrant?: number
  lift?: number
  quadrantLift?: number
  elapsedMs: number
}
export function delivered(a: OfferedLemma, origin: Attack['origin']): Attack {
  const id = 'Lemma ' + String(a.number).padStart(2, '0')
  return { ...a, id, origin, events: compile(a.score), source: a.number > 12 ? a.source : undefined }
}
