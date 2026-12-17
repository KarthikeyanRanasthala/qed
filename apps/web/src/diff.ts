// Shortest line insertion/deletion script. Bound the table for malformed input.
export function diff(before: string, after: string) {
  const a = before.split('\n'),
    b = after.split('\n')
  if (a.length * b.length > 65536) return [...a.map((s) => '− ' + s), ...b.map((s) => '+ ' + s)]
  const n = b.length + 1,
    d = new Uint16Array((a.length + 1) * n)
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--) {
      const k = i * n + j
      d[k] = a[i] === b[j] ? 1 + d[k + n + 1] : Math.max(d[k + n], d[k + 1])
    }
  let i = 0,
    j = 0
  const lines: string[] = []
  while (i < a.length || j < b.length) {
    const k = i * n + j
    if (i < a.length && j < b.length && a[i] === b[j]) {
      lines.push('  ' + a[i++])
      j++
    } else if (j === b.length || (i < a.length && d[k + n] >= d[k + 1])) lines.push('− ' + a[i++])
    else lines.push('+ ' + b[j++])
  }
  return lines
}
