import { compile, lemmas } from '@qed/engine'
import { Run, type Input } from '../src/run'

const path = location.hash.slice(1)
const fixtures: { index: number; inputs: Input[] }[] = await (await fetch('/' + path)).json()
const results = fixtures.map(({ index, inputs }) => {
  const run = new Run(compile(lemmas[index].score))
  for (const input of inputs) run.advance(input)
  return {
    result: run.result,
    tick: run.tick,
    samples: run.samples,
    grazes: run.grazes,
    profile: run.profile,
  }
})
await fetch('/' + path, { method: 'POST', body: JSON.stringify(results) })
document.querySelector('p')!.textContent = 'Q.E.D. input check finished. This tab can close.'
if (new URLSearchParams(location.search).has('close')) {
  addEventListener('pagehide', () => navigator.sendBeacon('/' + path + '/done', ''))
  window.close()
}
