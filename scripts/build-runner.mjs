import sdk from '@daytonaio/sdk/package.json' with { type: 'json' }
import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
if (sdk.version !== '0.242.0')
  throw Error('Daytona SDK changed. Recheck the lease contract before enabling the runner.')
const {
  outputFiles: [{ contents }],
} = await build({
  entryPoints: ['sandbox/runner.mjs'],
  bundle: true,
  minify: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  write: false,
})
const hash = createHash('sha256').update(contents).digest('hex')
await mkdir('sandbox/dist', { recursive: true })
await writeFile('sandbox/dist/runner.mjs', contents)
await writeFile(
  'sandbox/dist/packed.ts',
  'export const hash = ' +
    JSON.stringify(hash) +
    '\nexport const packed = ' +
    JSON.stringify(gzipSync(contents).toString('base64')) +
    '\n',
)
