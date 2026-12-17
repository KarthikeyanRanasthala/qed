import { compile, lemmas, type Lemma, type Proof, type Family } from '@qed/engine'
import hashes from '../../../packages/qed-engine/test/proofs.json'

export interface Attack extends Lemma {
  version: string
  origin: 'Seed' | 'Library' | 'Commission'
  events: Proof['events']
  hash: string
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
  failedAt?: number
  counts?: Uint16Array
}
export interface WorldFeedState {
  version: string
  entries: readonly { number: number; family: Family; title: string; clears: number; deaths: number }[]
}
