import test from 'node:test'
import { Agent } from '@mastra/core/agent'
import { noopLogger } from '@mastra/core/logger'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { route, provider, providerDiagnostic, nativeUrl, localUrl } from '../convex/mastra/provider.ts'
import { draw } from '../convex/mastra/bag.ts'
import { sourcePrefix, writer } from '../convex/mastra/stream.ts'
import { masks, primitiveDistance, novelty, targeting, favorite } from '../convex/mastra/scorers.ts'
import { diff } from '../apps/web/src/diff.ts'
import { interpret } from '../sandbox/interpret.mjs'
import { lemmas, solve, compile, world } from '@qed/engine'

test('provider contract uses only the exact native endpoint and strips one provider prefix', async () => {
  const a = route()
  assert.deepEqual(a, { native: false, url: localUrl, model: 'anthropic/claude-sonnet-5-5' })
  assert.equal(provider(a).provider, 'openai.chat')
  for (const model of ['claude-sonnet-5-5', 'anthropic/claude-sonnet-5-5']) {
    const b = route(nativeUrl, model)
    assert.equal(b.model, 'claude-sonnet-5-5')
    assert.equal(provider(b, 'unit-test').provider, 'anthropic.messages')
    assert.throws(() => provider(b, 'local'))
  }
  for (const url of [nativeUrl + '/', nativeUrl + '?q=1', 'http://localhost:1234/v1'])
    assert.throws(() => route(url))
})
test('both adapters send low effort, and use the correct wire protocol', async () => {
  for (const native of [false, true]) {
    let seen
    const transport = async (url, init) => {
      seen = { url: String(url), body: JSON.parse(init.body) }
      return new Response('offline fixture', { status: 403 })
    }
    const model = provider(route(native ? nativeUrl : localUrl), 'unit-test', transport)
    await assert.rejects(
      model.doGenerate({
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'test' }] }],
        providerOptions: native ? { anthropic: { effort: 'low', thinking: { type: 'adaptive' } } } : {},
      }),
    )
    assert.equal(seen.url, native ? nativeUrl + '/messages' : localUrl + '/chat/completions')
    assert.equal(native ? seen.body.output_config.effort : seen.body.reasoning_effort, 'low')
    assert.equal(seen.body.model, native ? 'claude-sonnet-5-5' : 'anthropic/claude-sonnet-5-5')
  }
})
test('every bag has six distinct families and never repeats either of the two preceding families', () => {
  let bag = [],
    assigned = []
  for (let round = 0; round < 100; round++) {
    const families = new Set()
    for (let i = 0; i < 6; i++) {
      const r = draw(bag, assigned)
      assert(!assigned.includes(r.family))
      families.add(r.family)
      bag = r.bag
      assigned = r.assigned
    }
    assert.equal(families.size, 6)
  }
})
const legal = `// Rose
const beat = 20 * 2
petal({x: wave(185, 7, 8), y:136, n:60, lobes:5,
  depth:0.48, turn:9, every:beat, speed:2.18, r:2.7})
ring({y:136, n:24, turn:-15, every:64, speed:2.45, r:2.5})`
test('static interpreter rejects host access, executable nodes, disguised primitives and resource excess', () => {
  assert(compile(interpret(legal, 'rose')).length > 1000)
  assert.throws(() => compile(interpret(legal, 'lattice')))
  for (const expr of [
    'this',
    'globalThis',
    'process.env',
    'import("node:fs")',
    '({}).constructor',
    '(function(){})()',
    '1/0',
    'new Date()',
    'true',
    'foo()',
    '[1]',
    '1n',
    'null',
    '()=>1',
    'this["x"]',
  ]) {
    assert.throws(() => interpret('const x=' + expr + ';' + legal, 'rose'))
  }
  for (const s of [
    'while(true){}',
    'for(;;){}',
    'const x=1;x++',
    'ring({...{n:10}})',
    'ring({get n(){return 1}})',
    'ring({__proto__:1})',
    'ring({["n"]:2})',
    'ring({n:120,every:1})',
    'ring({n:1,n:2})',
    ' '.repeat(8193),
  ])
    assert.throws(() => interpret(s, 'rose'))
  const dual =
    'spiral({n:3,every:7,speed:2,turn:9});spiral({n:4,every:6,speed:1,turn:12});ring({n:8,every:60,speed:2})'
  assert.throws(() => compile(interpret(dual, 'vortex')), /only one spiral/)
  assert.throws(() => compile(interpret(legal.replace('every:64', 'every:4'), 'rose')), /cadence/)
})
test('bundled runner emits genuine no-path and idle counterexamples with viable counts', () => {
  const root = mkdtempSync(resolve(tmpdir(), 'qed-source-'))
  try {
    for (const [ordinal, source, reason] of [
      [1, legal + '\nring({x:194,y:386,every:60,until:1,n:8,speed:2})', 'no-path'],
      [2, legal.replaceAll('y:136', 'life:10,y:136'), 'idle'],
      [3, legal.replace('wave(185, 7, 8)', '192'), 'trivial-escape'],
    ]) {
      writeFileSync(
        resolve(root, 'draft.json'),
        JSON.stringify({ family: 'rose', history: [], source, ordinal }),
      )
      const out = JSON.parse(
        execFileSync(
          process.execPath,
          ['--max-old-space-size=32', resolve('sandbox/dist/runner.mjs'), 'compose'],
          { cwd: root, timeout: 4000 },
        ),
      )
      assert.equal(out.value.failure.reason, reason)
      if (ordinal === 3) {
        assert.match(out.value.failure.detail, /holding Right/)
        assert.match(out.value.failure.detail, /12-tick Left tap then idle/)
      }
      assert.equal(Buffer.from(out.value.counts, 'base64').length, 2400)
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
test('source streaming decodes split JSON strings, emits newline or 100ms batches and preserves whitespace', async () => {
  const text = '// Ω ✧\n  const s="a\\b"\n\t  ',
    json = JSON.stringify({ source: text }).replace('Ω', '\\u03a9')
  let previous = ''
  for (let i = 0; i <= json.length; i++) {
    const prefix = sourcePrefix(json.slice(0, i))
    assert(prefix.startsWith(previous) && text.startsWith(prefix))
    previous = prefix
  }
  const parts = [],
    w = writer(async (i, text, final) => parts.push({ i, text, final }))
  const cut = json.indexOf('const') + 3
  w.delta(json.slice(0, cut))
  w.delta(json.slice(cut, cut + 2))
  await new Promise((r) => setTimeout(r, 135))
  assert.equal(parts.length, 2)
  w.delta(json.slice(cut + 2))
  await w.finish(text)
  assert.equal(parts.map((p) => p.text).join(''), text)
  assert(parts.every((p, i) => p.i === i && p.final === (i === parts.length - 1)))
  assert.deepEqual(diff('a\nb\nc\nd', 'a\nx\nc\ny'), ['  a', '− b', '+ x', '  c', '− d', '+ y'])
})
test('quadrant ties, zero baselines, multiset multiplicity and independent inflated mask oracle', () => {
  const zero = Array(24).fill(0)
  assert.equal(favorite(zero), 0)
  assert.equal(targeting(zero, zero, [zero]).lift, null)
  const a = lemmas[0].score,
    p = solve(compile(a)),
    b = { ...a, parts: [...a.parts, a.parts[1]] }
  assert(Math.abs(primitiveDistance(a, b) - 1 / 3) < 1e-10)
  assert.equal(novelty(a, p, [{ score: a, peak: p.peak }]), 0)
  assert.equal(novelty(a, p, []), 1)
  const mask = masks(p.events)[0],
    shots = world(p.events)(240)
  for (let i = 0; i < mask.length; i++) {
    const x = (i % 96) * 4 + 2,
      y = Math.floor(i / 96) * 4 + 2
    assert.equal(mask[i], +shots.some((b) => (b.x - x) ** 2 + (b.y - y) ** 2 <= (b.bullet.r + 7) ** 2))
  }
})

test('provider diagnostics retain HTTP status and known error codes without leaking headers or remote text', () => {
  for (const [statusCode, type] of [
    [401, 'authentication_error'],
    [404, 'not_found_error'],
    [429, 'rate_limit_error'],
  ]) {
    const error = {
      cause: {
        statusCode,
        data: { error: { type, message: 'sensitive' } },
        headers: { authorization: 'sensitive' },
        code: 'sensitive',
      },
    }
    assert.deepEqual(providerDiagnostic(error), { status: statusCode, code: type })
  }
  assert.deepEqual(
    providerDiagnostic({
      status: 'sensitive',
      code: 'sensitive',
      name: 'sensitive',
      message: 'sensitive',
    }),
    { status: null, code: 'provider_error' },
  )
  assert.deepEqual(providerDiagnostic({ cause: { code: 'ECONNREFUSED' } }), {
    status: null,
    code: 'ECONNREFUSED',
  })
})

test('a native 401 stream exposes a safe diagnostic without the default SDK response dump', async (t) => {
  const calls = []
  const model = provider(route(nativeUrl), 'fixture-key', async (_, init) => {
    calls.push(JSON.parse(init.body))
    return Response.json(
      { type: 'error', error: { type: 'authentication_error', message: 'private fixture body' } },
      { status: 401 },
    )
  })
  const agent = new Agent({ id: 'offline', name: 'offline', instructions: 'Offline fixture', model })
  agent.__setLogger(noopLogger)
  const log = t.mock.method(console, 'error', () => {})
  const output = await agent.stream('Check the error path', {
    maxSteps: 1,
    modelSettings: { maxOutputTokens: 1500, maxRetries: 0 },
    providerOptions: { anthropic: { effort: 'low', thinking: { type: 'adaptive' } } },
  })
  const diagnostics = []
  for await (const part of output.fullStream)
    if (part.type === 'error') diagnostics.push(providerDiagnostic(part.payload.error))
  await output.usage
  assert.deepEqual(diagnostics, [{ status: 401, code: 'authentication_error' }])
  assert.equal(calls.length, 1)
  assert.equal(calls[0].max_tokens, 1500)
  assert.equal(log.mock.callCount(), 0)
})

test('repeated primitive feedback names the exact multiset sent to the isolated runner', () => {
  const root = mkdtempSync(resolve(tmpdir(), 'qed-repeat-'))
  try {
    writeFileSync(
      resolve(root, 'draft.json'),
      JSON.stringify({ source: legal, family: 'rose', history: ['petal+ring'], ordinal: 1 }),
    )
    const { value } = JSON.parse(
      execFileSync(
        process.execPath,
        ['--max-old-space-size=32', resolve('sandbox/dist/runner.mjs'), 'compose'],
        { cwd: root, timeout: 4000 },
      ),
    )
    assert.equal(value.failure.reason, 'diversity')
    assert.match(value.failure.detail, /Repeated combination: petal\+ring\./)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
