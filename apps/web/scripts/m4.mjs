import assert from 'node:assert/strict'
import { readFile, writeFile, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { build, preview } from 'vite'
const dir = resolve('artifacts')
const path = (name) => resolve(dir, name + '.png')
const wait = (page, fn, arg) => page.waitForFunction(fn, arg, { timeout: 100000 })
async function gallery(page) {
  const { results } = JSON.parse(await readFile(resolve(dir, 'm4_architect.json')))
  const { repair } = JSON.parse(await readFile(resolve(dir, 'm4_drills.json')))
  const tiles = []
  for (const [index, row] of [...results, repair].entries()) {
    const { attack, peakFrame } = row
    if (!attack) {
      tiles.push(null)
      continue
    }
    await page.evaluate((a) => {
      const g = window.qed
      g.manual = true
      g.offer(a, true)
    }, attack)
    await wait(page, (hash) => window.qed?.proof && window.qed.attack.hash === hash, attack.hash)
    await page.evaluate(
      (frame) => {
        const g = window.qed
        g.cursor = frame
        g.draw()
      },
      Math.max(
        220,
        Math.min(1130, peakFrame ?? (await page.evaluate(() => window.qed.proof.peakFrame))),
      ),
    )
    const area = await page.locator('.frame').boundingBox()
    const buffer = await page.screenshot({ clip: area })
    tiles.push(buffer.toString('base64'))
    if (index === 0 || index === 1 || index === 2)
      await page.screenshot({ path: path('m4_study_' + index) })
  }
  const sheet = await page.context().newPage()
  await sheet.setViewportSize({ width: 1580, height: 2100 })
  await sheet.setContent(
    '<style>body{margin:0;background:#080b11;font:14px monospace;color:#f4efe3}main{display:grid;grid-template-columns:repeat(5,300px);gap:12px;padding:16px}section{display:flex;flex-direction:column;border:1px solid #b89e6860}img,b{width:298px;height:348px;object-fit:cover}b{display:grid;place-content:center}span{padding:8px;display:block;color:#e7bb75}</style><main></main>',
  )
  await sheet.evaluate(
    ({ tiles, labels }) => {
      tiles.forEach((img, i) => {
        const tile = document.createElement('section'),
          shot = document.createElement(img ? 'img' : 'b')
        if (img) shot.src = 'data:image/png;base64,' + img
        else shot.textContent = 'NO PERSONAL PROOF'
        if (i === 30) {
          tile.style.gridColumn = '1/-1'
          tile.style.flexDirection = 'row'
          tile.style.alignItems = 'center'
          tile.style.fontSize = '21px'
        }
        const label = document.createElement('span')
        label.textContent =
          i === 30
            ? 'Supplement · Counterexample repair drill · ' +
              labels[i].slice(3) +
              ' · Excluded from the 30 trials'
            : labels[i]
        tile.append(shot, label)
        document.querySelector('main').appendChild(tile)
      })
    },
    {
      tiles,
      labels: [...results, repair].map(
        (r, i) =>
          String(i + 1).padStart(2, '0') +
          ' ' +
          r.family.toUpperCase() +
          ' · ' +
          (r.attack?.title ??
            (r.attempts.at(-1)?.failure?.reason === 'timeout' ? 'Timeout' : 'Unproven')),
      ),
    },
  )
  await sheet.evaluate(() => Promise.all([...document.images].map((i) => i.decode())))
  await sheet.locator('main').screenshot({ path: path('m4_architect_30') })
  await sheet.close()
}
export async function run(url, mode) {
  const settings = {
    root: resolve('apps/web'),
    mode: 'm3',
    logLevel: 'error',
    define: { 'import.meta.env.VITE_CONVEX_URL': JSON.stringify(url) },
    build: { outDir: resolve('apps/web/.cache/m4'), emptyOutDir: true },
  }
  await build(settings)
  const server = await preview({ ...settings, preview: { host: '127.0.0.1', port: 0 } })
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--enable-webgl', '--ignore-gpu-blocklist'],
  })
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
  const errors = [],
    metrics = { utc: new Date().toISOString(), browser: browser.version(), errors }
  page.on('pageerror', (e) => errors.push(e.name))
  page.on('console', (msg) => {
    if (msg.type() === 'error')
      errors.push(
        msg
          .text()
          .replace(/[a-zA-Z0-9_-]{24,}/g, '…')
          .slice(0, 120),
      )
  })
  try {
    await page.goto(server.resolvedUrls.local[0])
    await wait(page, () => window.qed?.proof && document.querySelector('[data-live=true]'))
    if (mode !== 'gallery') await live(page, metrics, mode === 'interactions')
    if (!mode || mode === 'gallery') {
      if (!mode) {
        await page.close()
        const other = await (
          await browser.newContext({ viewport: { width: 1440, height: 900 } })
        ).newPage()
        await other.goto(server.resolvedUrls.local[0])
        await wait(other, () => !!window.qed?.proof)
        await gallery(other)
      } else await gallery(page)
    }
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    await server.close()
    if (mode !== 'gallery')
      await writeFile(
        resolve(dir, mode === 'interactions' ? 'm4_interactions.json' : 'm4_web.json'),
        JSON.stringify(metrics, null, 2) + '\n',
      )
  }
}
async function replayBar(page, m) {
  m.replayBar = []
  const summon = page.getByRole('button', { name: 'Summon Personal Boss' })
  const retry = page.locator('.actions .retry')
  await page.getByText('Your run froze. Cyan survives. Scrub to see the turn.').waitFor()
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
    [841, 700],
    [320, 568],
  ]) {
    await page.setViewportSize({ width, height })
    await page.evaluate(async () => {
      window.scrollTo(0, 0)
      await document.fonts.ready
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      window.qed.draw()
    })
    await page.waitForTimeout(180)
    const a = await retry.boundingBox(),
      b = await summon.boundingBox()
    assert(
      a && b && Math.abs(a.y + a.height / 2 - b.y - b.height / 2) < 2 && a.x + a.width <= b.x,
      'Retry and Summon must be adjacent',
    )
    assert(a.x >= 0 && b.x + b.width <= width && b.y + b.height <= height, 'Summon below fold')
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    m.replayBar.push({ width, height, retry: a, summon: b })
    if (width === 1440 || width === 390) {
      const name = width === 1440 ? 'replay_lemma01' : 'mobile_lemma01'
      await page.screenshot({
        path: resolve('apps/web/artifacts', name + '.png'),
        animations: 'disabled',
      })
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.waitForTimeout(240)
}
async function live(page, m, interactions) {
  await page.evaluate(() => {
    window.qed.manual = true
    window.qed.sound()
  })
  m.deaths = []
  for (let i = 0; i < 2; i++) {
    const tick = await page.evaluate(() => {
      const g = window.qed
      g.start()
      g.advance(1670)
      g.advance(500)
      g.advance(350)
      if (g.run.result !== 'hit') throw Error('Expected idle death')
      return g.run.tick
    })
    m.deaths.push(tick)
    if (!i) {
      await page.locator('.outcome').getByText('✓ Verified').waitFor({ timeout: 5000 })
      await page.getByRole('button', { name: 'Summon Personal Boss' }).waitFor()
      m.summonAfterOne = true
      m.leaders = await page.locator('.leaders li').count()
      const summon = page.getByRole('button', { name: 'Summon Personal Boss' })
      if (m.leaders === 5) {
        await page.getByLabel('Seek proof by tick').fill('235')
        await page.locator('canvas').focus()
        await wait(page, () => window.qed.snapshot().tick === 235)
        await replayBar(page, m)
        await page.locator('.leaders').scrollIntoViewIfNeeded()
        await page.screenshot({ path: path('proof_sheet_top5'), animations: 'disabled' })
      }
      if (interactions) {
        await summon.click()
        m.manualAfterOne = true
        break
      }
    }
  }
  await wait(page, () => !!window.qed.snapshot().commission)
  const id = await page.locator('.register').getAttribute('data-commission')
  await page.evaluate(() => {
    window.qed.manual = false
  })
  const twin = await page.context().newPage()
  twin.on('pageerror', (e) => m.errors.push(e.name))
  twin.on('console', (msg) => {
    if (msg.type() === 'error') m.errors.push('reconnect console error')
  })
  await twin.goto(page.url())
  await wait(twin, () => !!window.qed?.snapshot().commission)
  await page.bringToFront()
  await wait(page, () => window.qed.snapshot().commission?.source.length > 12)
  const part = await page.evaluate(() => window.qed.snapshot().commission)
  m.beforeReload = { status: part.status, draft: part.ordinal, chars: part.source.length }
  assert.equal(part.status, 'writing')
  const reload = twin.reload()
  await wait(page, () => window.qed.snapshot().commission?.source.length > 90)
  const heading = page.locator('.forge-title h2')
  await heading.waitFor()
  assert(
    await heading.evaluate((el) => {
      const box = el.getBoundingClientRect(),
        parent = el.closest('.forge').getBoundingClientRect()
      return box.top >= parent.top && box.bottom <= parent.bottom && box.height > 20
    }),
  )
  m.heading = await heading.textContent()
  if (!interactions) await page.screenshot({ path: path('m4_synthesis') })
  await reload
  await wait(twin, (id) => document.querySelector('.register')?.dataset.commission === id, id)
  await wait(page, () =>
    ['ready', 'library'].includes(document.querySelector('.register')?.dataset.stage),
  )
  await wait(page, () => window.qed.proof && window.qed.snapshot().attack.origin !== 'Seed')
  if ((await page.locator('.register').getAttribute('data-stage')) === 'library') {
    // A late proof is an explicit offer on both clients. A library fallback
    // alone must never count as a successful personal commission.
    m.late = true
    await Promise.all(
      [page, twin].map((p) => p.getByRole('button', { name: /^Load / }).click({ timeout: 8000 })),
    )
    await wait(page, () => window.qed.proof && window.qed.attack.origin === 'Commission')
  }
  const chosen = await page.evaluate(() => {
    const g = window.qed
    return {
      origin: g.attack.origin,
      hash: g.attack.hash,
      title: g.attack.title,
      lift: g.attack.lift,
      quadrant: g.attack.quadrant,
      quadrantLift: g.attack.quadrantLift,
    }
  })
  m.chosen = chosen
  assert.equal(chosen.origin, 'Commission')
  assert.equal(
    await page
      .locator('.summon')
      .getByText(/^Library ·/)
      .count(),
    0,
  )
  await wait(twin, (hash) => window.qed?.attack?.hash === hash, chosen.hash)
  assert.equal(await twin.locator('.register').getAttribute('data-commission'), id)
  m.resumed = true
  m.webgl2 = await page.evaluate(() => !!document.querySelector('canvas')?.getContext('webgl2'))
  assert(m.webgl2)
  await twin.close()
  await page.bringToFront()
  await page.locator('.stamp').waitFor()
  await page.getByText(/Personal · Written for you/i).waitFor()
  await page.waitForTimeout(950)
  if (!interactions) await page.screenshot({ path: path('m4_personal_lemma') })
  m.play = await page.evaluate((clear) => {
    const g = window.qed
    g.manual = true
    const frame = clear ? 1200 : Math.max(260, Math.min(1080, g.proof.peakFrame))
    const held = new Set()
    g.start()
    g.onTick = () => {
      const i = g.run.tick,
        [x, y] = g.proof.path[i],
        [u, v] = g.proof.path[i + 1]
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
    g.advance((frame * 1000) / 60 + 1)
    g.onTick = undefined
    g.draw()
    return { frame: g.run.tick, mode: g.snapshot().mode, hash: g.attack.hash }
  }, interactions)
  if (interactions) {
    assert.equal(m.play.mode, 'clear')
    assert.equal(m.play.hash, chosen.hash)
    await checkInteractions(page, m)
    return
  }
  assert.equal(m.play.mode, 'play')
  assert.equal(m.play.hash, chosen.hash)
  await page.waitForTimeout(250)
  await page.screenshot({ path: path('gallery_hero') })
  m.heroBytes = (await stat(path('gallery_hero'))).size
  assert(m.heroBytes < 5000000)
  assert.equal(
    await page
      .locator('.register button')
      .filter({ hasText: /Summon personal boss/i })
      .count(),
    1,
  )
  console.log(m)
}
async function checkInteractions(page, m) {
  await page.locator('.outcome').getByText('✓ Verified').waitFor({ timeout: 90000 })
  await page.locator('.engraving').waitFor()
  m.verifiedClear = true
  await page.getByRole('button', { name: 'Share replay' }).click()
  const href = await page.locator('.outcome a').getAttribute('href')
  const viewer = await page.context().browser().newPage()
  viewer.on('pageerror', (e) => m.errors.push(e.name))
  viewer.on('console', (e) => {
    if (e.type() === 'error') m.errors.push('viewer console error')
  })
  await viewer.goto(new URL(href, page.url()).href)
  await wait(
    viewer,
    (hash) =>
      window.qed?.proof && window.qed.snapshot().shared === 'clear' && window.qed.attack.hash === hash,
    m.play.hash,
  )
  await viewer.getByText('TWO WAYS THROUGH.').waitFor()
  m.shared = true
  await page.getByRole('button', { name: 'Revoke link' }).click()
  await viewer.getByText('Replay unavailable or revoked').waitFor()
  await viewer.close()
  m.revoked = true
  await page.bringToFront()
  const summon = async () => {
    const old = await page.locator('.register').getAttribute('data-commission')
    await page.getByRole('button', { name: /Summon personal boss/i }).click()
    await wait(
      page,
      (id) => {
        const data = document.querySelector('.register')?.dataset
        return data?.commission && data.commission !== id && ['ready', 'library'].includes(data.stage)
      },
      old,
    )
    return page.locator('.register').getAttribute('data-stage')
  }
  await page.evaluate(() => {
    window.qed.start()
    window.qed.advance(100)
  })
  m.manual = await summon()
  assert(['ready', 'library'].includes(m.manual))
  assert.equal(await page.evaluate(() => window.qed.attack.hash), m.play.hash)
  assert.equal(await page.evaluate(() => window.qed.snapshot().mode), 'play')
  m.uninterrupted = true
  await page.evaluate(() => window.qed.select(0))
  await wait(
    page,
    ({ hash, origin }) =>
      window.qed.proof && window.qed.attack.origin === origin && window.qed.attack.hash !== hash,
    { hash: m.play.hash, origin: m.manual === 'ready' ? 'Commission' : 'Library' },
  )
  m.third = await summon()
  const last = await page.locator('.register').getAttribute('data-commission')
  await page.getByRole('button', { name: /Summon personal boss/i }).click()
  await page.getByText(/Commission limit reached/).waitFor()
  assert.equal(await page.locator('.register').getAttribute('data-commission'), last)
  m.fourth = 'denied without new commission'
  console.log(m)
}
