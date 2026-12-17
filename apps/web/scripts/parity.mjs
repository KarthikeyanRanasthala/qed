import { compile, lemmas, solve, move, START, clearance, world, fingerprint } from '@qed/engine'
import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID, createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { firefox, webkit } from 'playwright'

function fixtures() {
  const list = lemmas.map(({ score }, index) => {
    const p = solve(compile(score))
    assert.equal(p.status, 'PROVEN')
    return {
      index,
      inputs: p.path.slice(1).map(([x, y], i) => ({
        dx: (x - p.path[i][0]) * 16,
        dy: (y - p.path[i][1]) * 16,
        focus: false,
      })),
    }
  })
  for (let i = 0; i < 8; i++) {
    list.push({
      index: i,
      inputs: Array.from({ length: 1199 }, (_, t) => ({
        dx: i === 0 ? 0 : (((t >> 4) * 31 + i * 23) % 129) - 64,
        dy: i === 0 ? 0 : (((t >> 5) * 71 + i * 59) % 129) - 64,
        focus: !!(i && t & 16),
      })),
    })
  }
  return list
}
function reference({ index, inputs }) {
  const at = world(compile(lemmas[index].score)),
    samples = [{ position: START }]
  let near = new Set(),
    grazes = 0
  for (const { dx, dy, focus } of inputs) {
    const position = move(samples.at(-1).position, dx / 16, dy / 16, focus ? 1.7 : 4)
    const live = at(samples.length)
    samples.push({ position, focus })
    if (clearance(position, live) <= 0) break
    const now = new Set(live.filter((p) => clearance(position, [p]) <= 5).map((p) => p.id))
    for (const id of now) if (!near.has(id)) grazes++
    near = now
  }
  return {
    result: samples.length === 1200 ? 'clear' : 'hit',
    tick: samples.length - 1,
    samples,
    grazes,
    profile: fingerprint(samples),
  }
}

const routes = new Map()
function register(server) {
  server.middlewares.use((req, res, next) => {
    const route = routes.get(req.url.split('/')[1])
    if (route) return route(req, res)
    next()
  })
}
export const fixturesPlugin = {
  name: 'fixtures',
  configureServer: register,
  configurePreviewServer: register,
}
export async function parity(chrome, base) {
  const data = fixtures()
  const expected = data.map(reference)
  const result = {
    fixtures: data.length,
    clear: expected.filter((f) => f.result === 'clear').length,
    sha256: createHash('sha256').update(JSON.stringify(expected)).digest('hex'),
  }
  for (const name of [
    'Chrome',
    'Firefox',
    'WebKit',
    ...(process.platform === 'darwin' && process.env.QED_SAFARI === '1' ? ['Safari'] : []),
  ]) {
    const key = randomUUID()
    let accept, done
    const response = new Promise((resolve) => {
      accept = resolve
    })
    const closed = new Promise((resolve) => {
      done = resolve
    })
    routes.set(key, (req, res) => {
      if (req.url.endsWith('/done')) {
        done()
        res.end()
        return
      }
      if (req.method === 'GET') {
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify(data))
        return
      }
      let str = ''
      req.on('data', (chunk) => {
        str += chunk
      })
      req.on('end', () => {
        accept({ str, agent: req.headers['user-agent'] })
        res.end('ok')
      })
    })
    const url = base + 'scripts/parity.html' + (name === 'Safari' ? '?close' : '') + '#' + key
    let browser, page, timeout, temp
    try {
      if (name === 'Safari') execFile('open', ['-g', '-a', 'Safari', url])
      else {
        const options = {}
        if (name === 'Firefox' && process.platform === 'darwin') {
          temp = mkdtempSync(join(tmpdir(), 'qed-firefox-'))
          mkdirSync(join(temp, 'Downloads'))
          for (const f of ['Application Support', 'Caches'])
            mkdirSync(join(temp, 'Library', f, 'Firefox', 'Profiles'), { recursive: true })
          options.env = { ...process.env, HOME: temp, CFFIXED_USER_HOME: temp }
        }
        browser =
          name === 'Chrome' ? chrome : await (name === 'Firefox' ? firefox : webkit).launch(options)
        page = await browser.newPage()
        page.on('pageerror', (e) => console.error(e))
        await page.goto(url)
      }
      const { str, agent } = await Promise.race([
        response,
        new Promise((_, reject) => {
          timeout = setTimeout(() => reject(Error(name + ' fixture timeout')), 20000)
        }),
      ])
      const answers = JSON.parse(str)
      assert.equal(answers.length, 20)
      for (let i = 0; i < 20; i++) assert.deepEqual(answers[i], expected[i], name + ' fixture ' + i)
      result[name] = {
        version: browser?.version() ?? agent.match(/(?:Firefox|Version)\/([^ ]+)/)?.[1],
        passed: 20,
      }
      if (name === 'Safari')
        result[name].closed = await Promise.race([
          closed.then(() => true),
          new Promise((r) => setTimeout(() => r(false), 3000)),
        ])
      console.log(name, result[name])
    } finally {
      clearTimeout(timeout)
      routes.delete(key)
      await page?.close()
      if (browser && browser !== chrome) await browser.close()
      if (temp) rmSync(temp, { recursive: true, force: true, maxRetries: 6 })
    }
  }
  return result
}
