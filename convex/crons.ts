import { cronJobs } from 'convex/server'
import { internal } from './_generated/api'
const crons = cronJobs()
crons.interval('reconcile owned Daytona leases', { minutes: 1 }, internal.daytona.reap, {})
crons.hourly('checkpoint verified rankings', { minuteUTC: 0 }, internal.attacks.rollup, { cursor: null })
crons.daily(
  'optional human-reviewed evolution',
  { hourUTC: 3, minuteUTC: 0 },
  internal.mastra.evolve.nightly,
  {},
)
export default crons
