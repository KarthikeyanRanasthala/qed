// Run in an isolated release checkout. Only the static dist directory goes to Vercel.
import { execFileSync } from 'node:child_process'
import { writeFileSync, readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { nativeUrl, route } from '../convex/mastra/provider.ts'
const dry = process.argv.includes('--dry-run')
// Only the release command supplies this default. An unset backend cap still fails closed.
process.env.QED_CPU_CAP ??= '54000'
const dist = resolve('apps/web/dist')
const convex = resolve('node_modules/.bin/convex')
const production = [
  'DAYTONA_API_KEY',
  'LLM_BASE_URL',
  'LLM_API_KEY',
  'ARCHITECT_MODEL',
  'QED_OWNER',
  'QED_CPU_CAP',
  'QED_TOKEN_CAP',
]
const clean = { ...process.env }
for (const key of [
  ...production,
  'CONVEX_AGENT_MODE',
  'CONVEX_DEPLOYMENT',
  'CONVEX_DEPLOY_KEY',
  'CONVEX_SELF_HOSTED_URL',
  'VITE_CONVEX_URL',
  'CONVEX_URL',
])
  delete clean[key]
const server = { ...clean, CONVEX_DEPLOY_KEY: process.env.CONVEX_DEPLOY_KEY }
function run(cmd, args, env = clean, cwd = process.cwd()) {
  execFileSync(cmd, args, { env, cwd, stdio: 'inherit' })
}
if (!dry) {
  if (!server.CONVEX_DEPLOY_KEY?.startsWith('prod:')) throw Error('Set a production Convex deploy key')
  if (!clean.VERCEL_ORG_ID || !clean.VERCEL_PROJECT_ID)
    throw Error('Choose the existing Vercel team and static project')
  for (const key of production)
    if (!process.env[key]?.trim() || /[\r\n]/.test(process.env[key]))
      throw Error('Missing or invalid ' + key)
  if (process.env.LLM_BASE_URL !== nativeUrl || process.env.LLM_API_KEY === 'local')
    throw Error('Native Anthropic endpoint and key required')
  for (const key of ['QED_CPU_CAP', 'QED_TOKEN_CAP'])
    if (!/^[1-9]\d*$/.test(process.env[key])) throw Error('Invalid daily allowance')
  if (
    existsSync('.env.local') &&
    /^CONVEX_DEPLOYMENT=["']?anonymous:/m.test(readFileSync('.env.local', 'utf8'))
  )
    throw Error('Use a clean release checkout')
  run('vercel', ['--version'])
  const { model } = route(nativeUrl, process.env.ARCHITECT_MODEL)
  if (!/^[a-zA-Z0-9._-]+$/.test(model)) throw Error('Invalid model identifier')
  const r = await fetch(nativeUrl + '/models/' + encodeURIComponent(model), {
    headers: { 'x-api-key': process.env.LLM_API_KEY, 'anthropic-version': '2023-06-01' },
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  })
  if (!r.ok || !(await r.json()).id)
    throw Error('Confirm native model access and identifier before release')
}
run('pnpm', ['runner'])
if (dry) {
  run('pnpm', ['--filter', '@qed/web', 'run', 'build'], {
    ...clean,
    VITE_CONVEX_URL: 'https://dry-run.convex.cloud',
  })
} else {
  for (const name of [...production, 'QED_EVOLVE', 'QED_DRILLS']) {
    const value = production.includes(name) ? process.env[name] : '0'
    execFileSync(convex, ['env', 'set', name], {
      env: server,
      input: value + '\n',
      stdio: ['pipe', 'ignore', 'ignore'],
    })
  }
  run(
    convex,
    [
      'deploy',
      '--typecheck',
      'enable',
      '--cmd',
      'pnpm --filter @qed/web run build',
      '--cmd-url-env-var-name',
      'VITE_CONVEX_URL',
    ],
    server,
  )
  run(convex, ['run', 'seed:install'], server)
}
writeFileSync(
  resolve(dist, 'vercel.json'),
  JSON.stringify(
    {
      framework: null,
      buildCommand: null,
      rewrites: [{ source: '/r/:shareId', destination: '/index.html' }],
    },
    null,
    2,
  ) + '\n',
)
if (dry)
  console.log('Static build and replay rewrite checked locally. No provider, backend or hosting calls.')
else run('vercel', ['deploy', '--prod', '--yes'], clean, dist)
