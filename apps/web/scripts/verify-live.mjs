import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { build, preview } from 'vite'
import { localURL } from '../../../scripts/local-env.mjs'
import { chdir, cwd } from 'node:process'
const web = cwd()
chdir('../..')
const url = localURL()
chdir(web)
const settings = {
  mode: 'm3',
  logLevel: 'error',
  define: { 'import.meta.env.VITE_CONVEX_URL': JSON.stringify(url) },
  build: { outDir: resolve('.cache/m3'), emptyOutDir: true },
}
const root = resolve('../../artifacts')
await mkdir(root, { recursive: true })
await build(settings)
const server = await preview({ ...settings, preview: { host: '127.0.0.1', port: 0 } })
const base = server.resolvedUrls.local[0]
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-webgl', '--ignore-gpu-blocklist'],
})
const errors = [],
  report = { browser: browser.version(), utc: new Date().toISOString(), errors }
const screenshot = (page, name) => page.screenshot({ path: resolve(root, 'm3_' + name + '.png') })
async function tab(path = '') {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.on('console', (m) => {
    if (m.type() === 'error')
      errors.push(
        m
          .text()
          .replace(/[a-f0-9]{24,}/gi, '…')
          .slice(0, 160),
      )
  })
  page.on('pageerror', (e) => errors.push(e.name))
  await page.addInitScript(() => {
    window.connections = []
    window.WebSocket = class extends WebSocket {
      constructor(...args) {
        super(...args)
        window.connections.push(this)
      }
    }
  })
  await page.goto(new URL(path, base).href)
  await page.waitForFunction(() => window.qed?.proof && document.querySelector('[data-live=true]'))
  return page
}
const counts = (page) =>
  page.evaluate(() => ({
    kills: +document.querySelector('[data-kills]').dataset.kills,
    clears: +document.querySelector('[data-clears]').dataset.clears,
  }))
const until = (page, fn, arg) => page.waitForFunction(fn, arg, { timeout: 120000 })
async function accepted(a, b, expected) {
  if (expected.clears > (await counts(b)).clears)
    await a.getByText('Verifying replay in Daytona…').waitFor({ timeout: 10000 })
  const start = Date.now()
  await Promise.all(
    [a, b].map((p) =>
      until(
        p,
        ({ kills, clears }) =>
          +document.querySelector('[data-kills]')?.dataset.kills === kills &&
          +document.querySelector('[data-clears]')?.dataset.clears === clears,
        expected,
      ),
    ),
  )
  await a.locator('.outcome').getByText('✓ Verified').waitFor({ timeout: 15000 })
  await a
    .locator('.footprint')
    .getByText(/Verified/)
    .waitFor()
  assert.equal(
    await a.locator('.ticker').getAttribute('data-latest'),
    await b.locator('.ticker').getAttribute('data-latest'),
  )
  return { propagationMs: Date.now() - start, ...(await counts(b)) }
}
async function shared(a, mode) {
  await a.getByRole('button', { name: 'Share replay' }).click()
  const link = await a.getByRole('link', { name: 'Open replay ↗' }).getAttribute('href')
  assert.match(link, /^\/r\/[0-9a-f]{32}$/)
  const c = await tab(link)
  try {
    await until(c, (m) => window.qed.snapshot().shared === m, mode)
    await until(c, () => window.qed.snapshot().tick > 3)
    const samples = await a.evaluate(
      (mode) => (mode === 'death' ? window.deathSamples : window.qed.run.samples),
      mode,
    )
    const check = await c.evaluate((samples) => {
      const g = window.qed
      g.manual = true
      g.seek(600)
      g.draw()
      const v = g.snapshot()
      return {
        count: g.shared.samples.length,
        equal: JSON.stringify(g.shared.samples) === JSON.stringify(samples),
        recorded: v.recorded,
        witness: v.tick,
      }
    }, samples)
    assert(check.equal)
    assert.equal(check.recorded, mode === 'death' ? 100 : 600)
    assert.equal(check.witness, 600)
    await screenshot(c, mode + '_replay')
    if (mode === 'clear') {
      await a.reload()
      await a.locator('.register summary').click()
      assert.equal(await a.locator('.register details a').getAttribute('href'), link)
    }
    await a.getByRole('button', { name: 'Revoke link' }).click()
    await c.getByText('Replay unavailable or revoked').waitFor()
    return { ...check, revoked: true }
  } finally {
    await c.close()
  }
}
try {
  const cold = await browser.newPage()
  await cold.routeWebSocket('**', () => {})
  await cold.goto(base)
  await cold.waitForFunction(() => window.qed?.proof)
  await cold.evaluate(() => {
    const g = window.qed
    g.manual = true
    g.start()
    g.advance(500)
  })
  assert.equal(await cold.evaluate(() => window.qed.snapshot().mode), 'play')
  assert.equal(await cold.locator('.register').getAttribute('data-live'), 'false')
  report.coldPlay = true
  await cold.close()
  const a = await tab(),
    b = await tab()
  const before = (report.before = await counts(b))
  assert.deepEqual(await counts(a), before)
  report.tabs = 2
  await b.evaluate(() => {
    window.connections.at(-1).close(4000, 'test reconnect')
  })
  await until(
    b,
    () =>
      window.connections.length >= 2 &&
      window.connections.at(-1).readyState === 1 &&
      document.querySelector('[data-live=true]'),
  )
  report.reconnected = true
  // Inject one transport refusal at the mutation boundary, then use real
  // Convex for the retry. Compare the payload in-page, never export secrets.
  await a.evaluate(() => {
    const client = window.referee
    const send = client.mutation.bind(client)
    let first
    client.mutation = (fn, args, ...rest) => {
      if (args?.inputs) {
        const key = JSON.stringify([args.nonce, args.proofHash, ...new Uint8Array(args.inputs)])
        if (!first) {
          first = key
          return Promise.reject(Error('Temporary submission refusal'))
        }
        window.sameReplay = first === key
        client.mutation = send
      }
      return send(fn, args, ...rest)
    }
    const g = window.qed
    g.manual = true
    g.start()
    g.advance(1670)
    g.advance(500)
    g.advance(360)
  })
  const retry = a.getByRole('button', { name: 'Retry submission' })
  await retry.waitFor({ timeout: 5000 })
  await a.evaluate(() => {
    window.deathSamples = window.qed.run.samples
    window.qed.start()
  })
  await retry.click()
  assert.equal(await a.evaluate(() => window.sameReplay), true)
  report.retryAfterRestart = true
  report.death = await accepted(a, b, { ...before, kills: before.kills + 1 })
  console.log('Cross-tab death and reconnect passed')
  report.deathReplay = await shared(a, 'death')
  await a.evaluate(() => {
    const g = window.qed
    g.start()
    const held = new Set()
    g.onTick = () => {
      const t = g.run.tick,
        [x, y] = g.proof.path[t],
        [u, v] = g.proof.path[t + 1]
      for (const [code, down] of [
        ['ArrowLeft', u < x],
        ['ArrowRight', u > x],
        ['ArrowUp', v < y],
        ['ArrowDown', v > y],
      ]) {
        if (down === held.has(code)) continue
        if (down) held.add(code)
        else held.delete(code)
        window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code }))
      }
    }
    g.advance(20001)
    g.onTick = undefined
    if (g.run.result !== 'clear') throw Error('Input mismatch')
  })
  report.clear = await accepted(a, b, { kills: before.kills + 1, clears: before.clears + 1 })
  await b.locator('.engraving').waitFor()
  assert.equal(await a.locator('.engraving').textContent(), await b.locator('.engraving').textContent())
  report.firstPlaque = true
  await screenshot(a, 'live')
  report.clearReplay = await shared(a, 'clear')
  assert.deepEqual(await counts(b), { kills: before.kills + 1, clears: before.clears + 1 })
  assert.deepEqual(errors, [])
  console.log('Cross-tab clear, engraving and both replay links passed')
} finally {
  await browser.close()
  await server.close()
  await writeFile(resolve(root, 'm3_web.json'), JSON.stringify(report, null, 2) + '\n')
}
