import assert from 'node:assert/strict'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { build, preview } from 'vite'
import { chromium } from 'playwright'
import { lemmas } from '@qed/engine'
import { PNG } from 'pngjs'
import { fixturesPlugin, parity } from './parity.mjs'

const folder = resolve(process.argv.includes('--quick') ? '.cache/quick' : 'artifacts')
await mkdir(folder, { recursive: true })
const outDir = resolve('.cache/verify')
const settings = {
  mode: 'verify',
  logLevel: 'error',
  build: {
    outDir,
    emptyOutDir: true,
    rolldownOptions: { input: ['index.html', 'scripts/parity.html'] },
  },
}
await build(settings)
const server = await preview({
  ...settings,
  plugins: [fixturesPlugin],
  // A 0.1 ms clock quantum is larger than the difference between 1/60 s
  // and the 16.7 ms budget. Isolate the local harness for high resolution.
  preview: {
    host: '127.0.0.1',
    port: 0,
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },
})
const base = server.resolvedUrls.local[0]
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-webgl', '--ignore-gpu-blocklist'],
})
const desktop = { width: 1440, height: 900 }
const errors = []
const metrics = { browser: browser.version(), viewport: desktop, errors }
const file = (name) => resolve(folder, name + '.png')
const check = async (page, fn) => page.waitForFunction(fn, undefined, { timeout: 8000 })
const step = (page, ms) => page.evaluate((t) => window.qed.advance(t), ms)
const sync = (page) =>
  page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  )
async function launch(options = {}) {
  const page = await browser.newPage({ viewport: desktop, ...options })
  page.on('console', (m) => {
    if (m.type() === 'error') {
      console.error(m.text())
      errors.push(m.text())
    }
  })
  page.on('pageerror', (e) => {
    console.error(e.message)
    errors.push(e.message)
  })
  await page.addInitScript(() => {
    const p = WebGL2RenderingContext.prototype,
      link = p.linkProgram
    window.linked = 0
    p.linkProgram = function (program) {
      link.call(this, program)
      if (!this.getProgramParameter(program, this.LINK_STATUS))
        console.error(this.getProgramInfoLog(program))
      else window.linked++
    }
  })
  await page.goto(base)
  await check(page, () => window.qed?.proof)
  await page.evaluate(async () => {
    await document.fonts.ready
    window.qed.manual = true
    window.qed.select(0)
  })
  await sync(page)
  return page
}
async function shot(page, name, clip) {
  await sync(page)
  await page.screenshot({ path: file(name), animations: 'disabled', clip })
}
async function facts(page) {
  return page.evaluate(() => {
    const gl = document.querySelector('canvas').getContext('webgl2')
    const debug = gl.getExtension('WEBGL_debug_renderer_info')
    return {
      version: gl.getParameter(gl.VERSION),
      renderer: gl.getParameter(debug.UNMASKED_RENDERER_WEBGL),
      programs: window.linked,
      glError: gl.getError(),
      ...window.qed.snapshot().quality,
    }
  })
}
const state = (page) =>
  page.evaluate(() => {
    const { mode, tick, paused, hit, sound, active, focus, lost, follow, reduced, alert, speed } =
      window.qed.snapshot()
    return {
      mode,
      tick,
      paused,
      hit,
      sound,
      active,
      focus,
      lost,
      follow,
      reduced,
      alert,
      speed,
      point: window.qed.run.point,
    }
  })
// Exercise the commission UI from a recorded, verified score. No live services.
async function commissionUI() {
  const page = await launch()
  const { results } = JSON.parse(await readFile(resolve('../../artifacts/m4_architect.json'), 'utf8'))
  const attack = results.find((r) => r.attack).attack
  await page.evaluate((source) => {
    const g = window.qed
    g.setCommission({ status: 'writing', ordinal: 1, source, family: 'rose' })
    g.previewTime = 85
    g.draw()
  }, attack.source)
  await sync(page)
  const button = page.getByRole('button', { name: 'Play while waiting →' })
  const padding = await button.evaluate((el) => {
    const css = getComputedStyle(el)
    return [css.paddingTop, css.paddingBottom, css.paddingLeft, css.paddingRight].map((x) =>
      parseFloat(x),
    )
  })
  assert(padding.every((n) => n >= 8))
  const title = await page.locator('.forge-title h2').boundingBox()
  assert(title && title.y >= 0 && title.height > 20 && title.y + title.height < 450)
  await shot(page, 'synthesis_offline')
  await button.click()
  assert.equal((await state(page)).mode, 'play')
  await page.evaluate((a) => window.qed.offer(a, true), attack)
  await check(page, () => !!window.qed.proof)
  await sync(page)
  assert.match(await page.locator('.seal small').textContent(), /^Re-proved locally · [0-9.]+ ms$/)
  assert.equal(
    await page.locator('.computed').textContent(),
    'Daytona proof · ' + Math.round(attack.elapsedMs) + ' ms · replayed',
  )
  await shot(page, 'personal_offline')
  await page.evaluate(() => {
    const g = window.qed
    g.offer({ ...g.source.load(0), number: 1, elapsedMs: 73.4 }, false)
  })
  await check(page, () => !!window.qed.proof)
  await sync(page)
  assert.equal(await page.locator('.computed').textContent(), 'Seed proof · 73 ms · replayed')
  const replay = await page.request.get(new URL('/r/' + '0'.repeat(32), base).href, {
    headers: { accept: 'text/html' },
  })
  assert(replay.ok())
  const html = await replay.text()
  for (const tag of ['description', 'og:title', 'og:description', 'og:image'])
    assert(html.includes('"' + tag + '"'))
  assert(
    html.includes(
      'https://raw.githubusercontent.com/KarthikeyanRanasthala/qed/main/apps/web/artifacts/replay_lemma01.png',
    ),
  )
  await page.close()
  return { padding, localAndRemoteTiming: true, playWhileWaiting: true, replayPreview: true }
}
async function controls(page) {
  const result = {}
  const sound = page.getByRole('button', { name: 'Sound', exact: true })
  assert.equal(await sound.getAttribute('aria-pressed'), 'false')
  result.mutedStart = !(await state(page)).sound
  await sound.click()
  assert.equal(await sound.getAttribute('aria-pressed'), 'true')
  await page.keyboard.down('ArrowLeft')
  await step(page, 17)
  assert.deepEqual((await state(page)).point, [190, 386])
  await page.keyboard.down('Shift')
  await step(page, 17)
  assert.deepEqual((await state(page)).point, [188.3, 386])
  await page.keyboard.up('Shift')
  await page.keyboard.up('ArrowLeft')
  result.shiftSpeed = 1.7
  await page.keyboard.down('w')
  await step(page, 17)
  await page.keyboard.up('w')
  assert.deepEqual((await state(page)).point, [188.3, 382])
  result.keyboard = true
  await page.getByText('Follow proof', { exact: true }).click()
  assert.ok((await state(page)).follow)
  const box = await page.locator('.frame').boundingBox()
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.8)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.75, box.y + box.height * 0.4, { steps: 4 })
  await step(page, 100)
  await page.mouse.up()
  const drag = (await state(page)).point
  assert.ok(drag[0] > 188.3 && drag[1] < 382)
  result.pointerDrag = drag
  await page.getByText('Follow proof', { exact: true }).click()
  await sound.click()
  assert.equal((await state(page)).sound, false)
  await page.keyboard.press('r')
  await step(page, 1651)
  const threatened = await state(page)
  assert.ok(threatened.alert && threatened.tick === 99)
  result.warningTick = threatened.tick
  await step(page, 19)
  assert.equal((await state(page)).mode, 'impact')
  await step(page, 79)
  assert.equal((await state(page)).tick, 100)
  await page.keyboard.press('r')
  assert.equal((await state(page)).tick, 0)
  assert.equal((await state(page)).mode, 'play')
  result.retryDuringHitstop = true
  await step(page, 1670)
  await step(page, 80)
  await step(page, 280)
  assert.equal((await state(page)).tick, 104)
  await shot(page, 'impact_lemma01')
  await step(page, 140)
  await step(page, 1200)
  assert.equal((await state(page)).mode, 'replay')
  await page.getByLabel('Playback speed').click()
  const from = (await state(page)).tick
  await step(page, 101)
  assert.equal((await state(page)).tick, from + 12)
  await page.getByLabel('Pause witness').click()
  await step(page, 100)
  assert.equal((await state(page)).tick, from + 12)
  await page.getByLabel('Playback speed').click()
  const range = page.getByLabel('Witness timeline')
  await range.focus()
  await range.press('Home')
  await range.press('ArrowRight')
  assert.equal((await state(page)).tick, 1)
  await range.fill('320')
  assert.equal((await state(page)).active, 3)
  await page.getByLabel('Seek proof by tick').fill('235')
  assert.equal((await state(page)).hit, 100)
  assert.equal((await state(page)).tick, 235)
  result.replay = {
    hit: 100,
    hitstopMs: 80,
    slowMoTickAt360ms: 104,
    rate2: true,
    pause: true,
    scrub: true,
  }
  await page.locator('canvas').focus()
  await shot(page, 'replay_lemma01_offline')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.keyboard.press('r')
  await step(page, 1670)
  await step(page, 360)
  assert.ok((await state(page)).reduced)
  assert.equal((await state(page)).tick, 100)
  result.reducedMotion = true
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.keyboard.press('r')
  await step(page, 200)
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  assert.equal((await state(page)).paused, true)
  await page.keyboard.press('Space')
  const prior = (await state(page)).tick
  await page.evaluate(() => {
    const gl = document.querySelector('canvas').getContext('webgl2')
    window.loss = gl.getExtension('WEBGL_lose_context')
    window.loss.loseContext()
  })
  await check(page, () => window.qed.snapshot().lost)
  await page.evaluate(() => window.loss.restoreContext())
  await check(page, () => !window.qed.snapshot().lost)
  await sync(page)
  assert.equal((await state(page)).paused, true)
  assert.equal((await state(page)).tick, prior)
  await page.keyboard.press('Space')
  await step(page, 17)
  assert.equal((await state(page)).tick, prior + 1)
  result.contextRestore = await facts(page)
  assert.equal(result.contextRestore.glError, 0)
  await page.evaluate(() => window.qed.select(0))
  await shot(page, 'restored')
  const before = PNG.sync.read(await readFile(file('hero_lemma01'))),
    after = PNG.sync.read(await readFile(file('restored')))
  let changed = 0
  for (let y = 190; y < 805; y++)
    for (let x = 185; x < 735; x++) {
      const k = (y * before.width + x) * 4
      if ([0, 1, 2].some((j) => Math.abs(before.data[k + j] - after.data[k + j]) > 4)) changed++
    }
  result.contextRestore.changedPixels = changed
  assert.ok(changed < 338250 * 0.005, 'context did not redraw the original scene')
  for (const invalid of [{ version: 'QED0' }, { hash: '0'.repeat(64) }, { encoded: [81, 69, 82, 50] }]) {
    await page.evaluate((invalid) => {
      const game = window.qed,
        source = game.source,
        load = source.load
      try {
        source.load = (i) => ({ ...load(i), ...invalid })
        game.select(1)
      } finally {
        source.load = load
      }
    }, invalid)
    await check(
      page,
      () => window.qed.snapshot().warning && window.qed.snapshot().index === 0 && !!window.qed.proof,
    )
  }
  result.invalidArtifactFallback = ['version', 'hash', 'QER2']
  return result
}

async function fallbacks() {
  const ldr = await browser.newPage({ viewport: desktop })
  ldr.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  ldr.on('pageerror', (e) => errors.push(e.message))
  await ldr.addInitScript(() => {
    const p = WebGL2RenderingContext.prototype,
      original = p.getExtension
    p.getExtension = function (name) {
      return name === 'EXT_color_buffer_float' ? null : original.call(this, name)
    }
  })
  await ldr.goto(base)
  await check(ldr, () => window.qed?.proof)
  await sync(ldr)
  const gl = await facts(ldr)
  assert.ok(!gl.hdr && gl.glError === 0)
  await shot(ldr, 'ldr_lemma01')
  await ldr.close()
  const missing = await browser.newPage()
  missing.on('pageerror', (e) => errors.push(e.message))
  await missing.addInitScript(() => {
    const p = HTMLCanvasElement.prototype,
      original = p.getContext
    p.getContext = function (name, ...rest) {
      return name === 'webgl2' ? null : original.call(this, name, ...rest)
    }
  })
  await missing.goto(base)
  await missing.getByText(/Enable hardware acceleration/).waitFor()
  await missing.close()
  return { ldr: true, webgl2RecoveryMessage: true }
}

async function mobile() {
  const page = await launch({
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
    viewport: { width: 390, height: 844 },
  })
  const hint = page.getByText(/Drag to dodge/)
  assert(await hint.isVisible())
  const bounds = await hint.boundingBox()
  assert(bounds && bounds.y >= 0 && bounds.y + bounds.height <= 56)
  await shot(page, 'mobile_lemma01_2x')
  await page.screenshot({ path: file('mobile_lemma01_offline'), animations: 'disabled', scale: 'css' })
  assert.equal(await page.evaluate(() => document.body.scrollWidth), 390)
  const session = await page.context().newCDPSession(page)
  for (const [type, x, y] of [
    ['touchStart', 195, 460],
    ['touchMove', 245, 360],
  ]) {
    await session.send('Input.dispatchTouchEvent', { type, touchPoints: [{ x, y }] })
  }
  await step(page, 134)
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  const s = await state(page)
  assert.ok(s.point[0] > 194 && s.point[1] < 386)
  const quality = await facts(page)
  assert.equal(quality.dpr, 2)
  await page.keyboard.press('r')
  await step(page, 1670)
  await step(page, 500)
  await step(page, 1500)
  await shot(page, 'mobile_replay')
  await page.close()
  const retina = await launch({ deviceScaleFactor: 2 })
  await shot(retina, 'retina_lemma01')
  await retina.getByLabel('Select lemma').selectOption('11')
  await check(retina, () => !!window.qed.proof)
  await retina.getByLabel('Seek proof by tick').fill('720')
  await shot(retina, 'retina_lemma12')
  await retina.close()
  return { viewport: [390, 844], touchDrag: s.point, dpr: quality.dpr }
}
const fixed = [120, 360, 660, 960]
async function library(page) {
  const sheet = [],
    stats = []
  const box = await page.locator('.frame').boundingBox()
  const clip = {
    x: Math.round(box.x) - 2,
    y: Math.round(box.y - box.width / 6),
    width: Math.round(box.width) + 4,
    height: Math.round(box.height + box.width / 6) + 2,
  }
  for (const [i, l] of lemmas.entries()) {
    await page.getByLabel('Select lemma').selectOption(String(i))
    await page.waitForFunction((index) => window.qed.snapshot().index === index && !!window.qed.proof, i)
    const info = await page.evaluate(() => {
      const { peakFrame, peak, ms } = window.qed.proof
      return { peakFrame, peak, ms: +ms.toFixed(2), hash: window.qed.attack.hash }
    })
    stats.push({ id: l.id, family: l.score.family, ...info })
    for (const t of new Set([...fixed, info.peakFrame])) {
      await page.getByLabel('Seek proof by tick').fill(String(t))
      assert.equal((await state(page)).tick, t)
      const name = 'lemma' + String(i + 1).padStart(2, '0') + '_t' + t
      await shot(page, name, clip)
      if (t === info.peakFrame) sheet.push({ name, l, t })
    }
    console.log(l.id, info.peak, 'live at tick', info.peakFrame)
  }
  assert.deepEqual(
    sheet.map(({ l }) => l.id),
    lemmas.map((l) => l.id),
  )
  const contact = await browser.newPage({ viewport: { width: 4 * 446, height: 3 * 627 } })
  try {
    const images = await Promise.all(
      sheet.map(
        async ({ name, l, t }) =>
          '<section><h2>' +
          l.id +
          ' · ' +
          l.title +
          '<span>' +
          l.score.family +
          ' / ' +
          t +
          '</span></h2><img src="data:image/png;base64,' +
          (await readFile(file(name))).toString('base64') +
          '"></section>',
      ),
    )
    await contact.setContent(
      '<style>body{margin:0;background:#06070b;color:#f4efe3;display:grid;grid-template-columns:repeat(4,446px)}section{height:627px;text-align:center}h2{font:normal 20px Georgia;margin:16px;display:flex;align-items:center;justify-content:space-between}span{color:#e7b467;font:12px monospace;text-transform:uppercase}img{width:414px}</style>' +
        images.join(''),
    )
    await shot(contact, 'lemmas_12')
  } finally {
    await contact.close()
  }
  return { fixed, stats }
}

function summary(values) {
  const a = values.slice().sort((x, y) => x - y)
  const percentile = (p) => +a[Math.ceil(a.length * p) - 1].toFixed(3)
  const total = values.reduce((sum, v) => sum + v, 0)
  return {
    frames: a.length,
    elapsedMs: +total.toFixed(2),
    fps: +((1000 * values.length) / total).toFixed(3),
    p50Ms: percentile(0.5),
    p95Ms: percentile(0.95),
    p99Ms: percentile(0.99),
    maxMs: percentile(1),
    over20ms: a.filter((n) => n > 20).length,
  }
}
async function benchmark(page) {
  await page.bringToFront()
  const timer = await page.evaluate(() => {
    let a = performance.now(),
      resolution = Infinity
    for (let i = 0; i < 10000; i++) {
      const b = performance.now()
      if (b > a) resolution = Math.min(resolution, b - a)
      a = b
    }
    return { crossOriginIsolated, resolutionMs: +resolution.toFixed(4) }
  })
  await page.evaluate(() => window.qed.select(0))
  await check(page, () => !!window.qed.proof)
  const runs = []
  for (let i = 0; i <= 3; i++) {
    // Feed the witness only by pressing/releasing arrow keys at simulation ticks.
    // rAF, fixed-step timing, collision, input recording and rendering stay live.
    await page.evaluate(() => {
      const g = window.qed
      g.manual = false
      g.start()
      const frames = (window.samples = [])
      const held = new Set()
      g.onFrame = (dt) => frames.push(dt)
      g.onTick = () => {
        const { path } = g.proof,
          t = g.run.tick
        const [x, y] = path[t],
          [u, v] = path[t + 1]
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
    })
    await page.waitForFunction(() => !!window.qed.run.result, null, { timeout: 45000, polling: 150 })
    const { values, quality, ticks, inputs, grazes, match, clear } = await page.evaluate(() => {
      const g = window.qed
      g.onTick = g.onFrame = undefined
      return {
        values: window.samples,
        quality: g.snapshot().quality,
        ticks: g.run.samples.length,
        inputs: g.run.inputs.length,
        grazes: g.run.grazes,
        match: g.run.samples.every(
          ({ position: [x, y] }, t) => x === g.proof.path[t][0] && y === g.proof.path[t][1],
        ),
        clear: g.run.result === 'clear',
      }
    })
    assert.ok(match && clear && ticks === 1200 && inputs === 1199)
    const entry = { ...summary(values), quality, ticks, inputs, grazes, match, clear }
    console.log(i ? 'Run ' + i : 'Warm-up', entry)
    runs.push(entry)
  }
  return {
    method:
      'Consecutive requestAnimationFrame timestamps, full Lemma 01 keyboard clears, 1 warm-up excluded',
    timer,
    warmup: runs[0],
    runs: runs.slice(1),
    targetMet: runs.slice(1).every((r) => r.p95Ms <= 16.7),
  }
}
try {
  const page = await launch()
  metrics.gl = await facts(page)
  metrics.commission = await commissionUI()
  assert.equal(await page.getByLabel('Select lemma').locator('option').count(), 12)
  assert.ok(
    metrics.gl.version.includes('WebGL 2') && metrics.gl.programs > 10 && metrics.gl.glError === 0,
  )
  await shot(page, 'hero_lemma01')
  metrics.controls = await controls(page)
  metrics.library = await library(page)
  metrics.mobile = await mobile()
  metrics.fallbacks = await fallbacks()
  metrics.parity = await parity(browser, base)
  assert.deepEqual(errors, [])
  if (!process.argv.includes('--quick')) metrics.performance = await benchmark(page)
  metrics.final = await facts(page)
  assert.equal(metrics.final.glError, 0)
  assert.deepEqual(errors, [])
  await writeFile(
    resolve(folder, metrics.performance ? 'm2_verify.json' : 'quick.json'),
    JSON.stringify(metrics, null, 2) + '\n',
  )
  console.log('Verified.', metrics.gl, metrics.performance?.targetMet)
} finally {
  await browser.close()
  await server.close()
}
