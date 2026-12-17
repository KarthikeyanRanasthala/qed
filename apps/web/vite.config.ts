import { defineConfig } from 'vite'

// Keep the immediate play path static, with long-lived vendor chunks that
// browsers can reuse across changes to a score, shader or paper component.
export default defineConfig({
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
})
