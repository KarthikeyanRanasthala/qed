import { defineApp } from 'convex/server'
import workpool from '@convex-dev/workpool/convex.config.js'
import limiter from '@convex-dev/rate-limiter/convex.config.js'
import aggregate from '@convex-dev/aggregate/convex.config.js'
import streams from '@convex-dev/persistent-text-streaming/convex.config.js'
import { v } from 'convex/values'
const app = defineApp({
  env: {
    DAYTONA_API_KEY: v.optional(v.string()),
    QED_OWNER: v.optional(v.string()),
    LLM_BASE_URL: v.optional(v.string()),
    ARCHITECT_MODEL: v.optional(v.string()),
    LLM_API_KEY: v.optional(v.string()),
    QED_TOKEN_CAP: v.optional(v.string()),
    QED_EVOLVE: v.optional(v.string()),
    QED_DRILLS: v.optional(v.string()),
    QED_CPU_CAP: v.optional(v.string()),
  },
})
app.use(workpool, { name: 'proverPool' })
app.use(workpool, { name: 'verifyPool' })
app.use(limiter)
app.use(aggregate)
app.use(streams)
export default app
