// A prefix of the single JSON string argument. Incomplete escapes wait for the next event.
export function sourcePrefix(json: string) {
  const match = /^\s*\{\s*"source"\s*:\s*"/.exec(json)
  if (!match) return ''
  let quoted = '"'
  for (let i = match[0].length; i < json.length; i++) {
    const c = json[i]
    if (c === '"') break
    if (c === '\\') {
      if (i + 1 === json.length) break
      if (json[i + 1] === 'u') {
        if (i + 6 > json.length) break
        quoted += json.slice(i, i + 6)
        i += 5
      } else quoted += c + json[++i]
    } else quoted += c
  }
  try {
    return (JSON.parse(quoted + '"') as string).replace(/[\ud800-\udbff]$/, '')
  } catch {
    return ''
  }
}
export function writer(send: (index: number, text: string, final: boolean) => Promise<void>) {
  let sent = '',
    index = 0,
    raw = '',
    closed = false,
    chain = Promise.resolve(),
    timer: ReturnType<typeof setTimeout> | undefined
  function flush(text: string, final = false) {
    if (closed || !text.startsWith(sent)) throw Error('Stream changed')
    clearTimeout(timer)
    timer = undefined
    const piece = text.slice(sent.length)
    if (piece || final) {
      const cursor = index++
      chain = chain.then(() => send(cursor, piece, final))
      chain.catch(() => {})
      sent = text
    }
    closed = final
  }
  return {
    delta(part: string) {
      if (closed) return
      raw += part
      if (raw.length > 50000) throw Error('Stream limit')
      const next = sourcePrefix(raw)
      if (!next.startsWith(sent)) return
      if (next.slice(sent.length).includes('\n')) flush(next)
      else if (!timer)
        timer = setTimeout(() => {
          timer = undefined
          const s = sourcePrefix(raw)
          if (!closed && s.startsWith(sent)) flush(s)
        }, 100)
    },
    async finish(source: string) {
      flush(source, true)
      await chain
    },
    stop() {
      clearTimeout(timer)
      closed = true
    },
  }
}
