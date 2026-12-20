const localTime = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
const minute = 60_000
export function commissionRetry(retryAfterMs: number, retryAt: number) {
  const minutes = Math.ceil(retryAfterMs / minute)
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  const wait =
    retryAfterMs < minute
      ? '<1 min'
      : hours
        ? hours + ' hr' + (rest ? ' ' + rest + ' min' : '')
        : minutes + ' min'
  return 'Commission limit reached · Try again in ' + wait + ' (at ' + localTime.format(retryAt) + ')'
}
