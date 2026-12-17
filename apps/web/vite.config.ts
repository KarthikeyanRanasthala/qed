import { defineConfig, loadEnv } from 'vite'

// Keep the immediate play path static, with long-lived vendor chunks that
// browsers can reuse across changes to a score, shader or paper component.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '../..', ['CONVEX_URL', 'VITE_CONVEX_URL'])
  const app = loadEnv(mode, '.', 'VITE_CONVEX_URL')
  // Only the public endpoint may cross into the browser. Production builds are portable by default.
  const url =
    mode === 'verify'
      ? ''
      : (app.VITE_CONVEX_URL ??
        env.VITE_CONVEX_URL ??
        (['development', 'm3'].includes(mode) ? env.CONVEX_URL : '') ??
        '')
  return {
    define: { 'import.meta.env.VITE_CONVEX_URL': JSON.stringify(url) },
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            includeDependenciesRecursively: false,
            groups: [
              { name: 'three-core', test: /\/three\/build\/three\.core\.js$/ },
              { name: 'three-renderer', test: /\/three\/(?:examples|build\/three\.module\.js)/ },
              { name: 'react', test: /\/node_modules\/(react|react-dom|scheduler)\// },
            ],
          },
        },
      },
    },
  }
})
