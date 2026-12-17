import { cronJobs } from 'convex/server'
import { internal } from './_generated/api'
const crons = cronJobs()
crons.interval('reconcile owned Daytona leases', { minutes: 1 }, internal.daytona.reap, {})
crons.hourly('checkpoint verified rankings', { minuteUTC: 0 }, internal.attacks.rollup, { cursor: null })
export default crons
