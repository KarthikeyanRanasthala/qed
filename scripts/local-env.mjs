import { parse } from 'dotenv'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
export function localURL() {
  const env = parse(readFileSync('.env.local'))
  const url = env.CONVEX_URL ?? env.VITE_CONVEX_URL
  if (
    !/^anonymous:/.test(env.CONVEX_DEPLOYMENT) ||
    env.CONVEX_DEPLOY_KEY ||
    env.CONVEX_SELF_HOSTED_URL ||
    !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(url) ||
    process.env.CONVEX_DEPLOY_KEY ||
    process.env.CONVEX_DEPLOYMENT ||
    process.env.CONVEX_SELF_HOSTED_URL
  )
    throw Error('Expected anonymous local Convex')
  return url
}
export function admin(name, args = {}) {
  localURL()
  const result = spawnSync('node_modules/.bin/convex', ['run', name, JSON.stringify(args)], {
    encoding: 'utf8',
    env: { ...process.env, CONVEX_AGENT_MODE: 'anonymous' },
    timeout: 300000,
  })
  if (result.status !== 0) throw Error(name + ' failed')
  return result.stdout.trim() ? JSON.parse(result.stdout) : null
}
export function set(name, value) {
  localURL()
  const cmd = spawnSync('node_modules/.bin/convex', ['env', 'set', name], {
    env: { ...process.env, CONVEX_AGENT_MODE: 'anonymous' },
    input: value + '\n',
    stdio: ['pipe', 'ignore', 'ignore'],
  })
  if (cmd.status !== 0) throw Error('Local env setup failed for ' + name)
}
if (process.argv[1]?.endsWith('/local-env.mjs')) {
  localURL()
  const { owner, slots } = admin('sandboxes:status', { day: new Date().toISOString().slice(0, 10) })
  if (!owner) {
    if (slots.some((s) => s.state !== 'free'))
      throw Error('Reconcile existing leases before initializing the quota owner')
    set('QED_OWNER', crypto.randomUUID())
  }
  const key = parse(readFileSync('../.env')).DAYTONA_API_KEY
  if (!key) throw Error('Missing Daytona credential')
  set('DAYTONA_API_KEY', key)
  console.log('Installed server-only Daytona credential on loopback.')
}
