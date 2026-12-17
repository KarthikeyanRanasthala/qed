import { parse } from 'acorn'
import { families, primitives } from '@qed/engine'

// A score is a sequence of declarations and static part calls, never executed JS.
export function interpret(source, family) {
  if (typeof source !== 'string' || Buffer.byteLength(source) > 8192 || !Object.hasOwn(families, family))
    throw Error('source limit or family')
  let program
  try {
    program = parse(source, { ecmaVersion: 2022, sourceType: 'script' })
  } catch {
    throw Error('invalid score syntax')
  }
  const names = new Map(),
    parts = []
  let fuel = 100000,
    scheduled = 0
  function step(depth = 0) {
    if (--fuel < 0 || depth > 48) throw Error('AST limit')
  }
  function numeric(x) {
    if (typeof x !== 'number' || !Number.isFinite(x) || Math.abs(x) > 1000000)
      throw Error('finite bounded number required')
    return x
  }
  function value(n, d = 0) {
    step(d)
    const next = (x) => value(x, d + 1)
    if (n.type === 'Literal') {
      if (['left', 'right', 'top', 'bottom', 'rose', 'amber'].includes(n.value)) return n.value
      return numeric(n.value)
    }
    if (n.type === 'Identifier' && names.has(n.name)) return names.get(n.name)
    if (n.type === 'UnaryExpression' && ['+', '-'].includes(n.operator))
      return numeric(next(n.argument)) * (n.operator === '-' ? -1 : 1)
    if (n.type === 'BinaryExpression') {
      const a = numeric(next(n.left)),
        b = numeric(next(n.right))
      switch (n.operator) {
        case '+':
          return numeric(a + b)
        case '-':
          return numeric(a - b)
        case '*':
          return numeric(a * b)
        case '/':
          return numeric(a / b)
        case '%':
          return numeric(a % b)
      }
    }
    if (
      n.type === 'CallExpression' &&
      !n.optional &&
      n.callee.type === 'Identifier' &&
      n.callee.name === 'wave' &&
      [3, 4].includes(n.arguments.length)
    ) {
      const [base, amplitude, degrees, phase = 0] = n.arguments.map((a) => numeric(next(a)))
      return { base, amplitude, degrees, phase }
    }
    throw Error('only constants, arithmetic and wave are allowed')
  }
  for (const s of program.body) {
    step()
    if (s.type === 'EmptyStatement') continue
    if (s.type === 'VariableDeclaration' && s.kind === 'const') {
      for (const decl of s.declarations) {
        const id = decl.id
        if (
          id.type !== 'Identifier' ||
          names.has(id.name) ||
          [...primitives, 'wave', 'constructor', 'prototype', '__proto__'].includes(id.name)
        )
          throw Error('invalid constant')
        names.set(id.name, value(decl.init))
      }
      continue
    }
    const call = s.expression
    if (
      s.type !== 'ExpressionStatement' ||
      call?.type !== 'CallExpression' ||
      call.optional ||
      call.callee.type !== 'Identifier' ||
      !primitives.includes(call.callee.name) ||
      call.arguments.length !== 1 ||
      call.arguments[0].type !== 'ObjectExpression'
    )
      throw Error('static primitive call required')
    const part = Object.create(null)
    part.primitive = call.callee.name
    for (const p of call.arguments[0].properties) {
      step()
      if (
        p.type !== 'Property' ||
        p.kind !== 'init' ||
        p.method ||
        p.computed ||
        p.key.type !== 'Identifier' ||
        Object.hasOwn(part, p.key.name) ||
        ['__proto__', 'constructor', 'prototype'].includes(p.key.name)
      )
        throw Error('invalid part field')
      part[p.key.name] = value(p.value)
    }
    if (parts.length >= 16) throw Error('part limit')
    const every = numeric(part.every),
      duration = numeric(part.until ?? 1200) - numeric(part.from ?? 0)
    if (!Number.isInteger(every) || every < 1 || duration < 1) throw Error('invalid schedule')
    const n = part.primitive === 'cross' ? 4 : numeric(part.n)
    if (n < 1 || !Number.isInteger(n)) throw Error('invalid n')
    scheduled += Math.ceil(duration / every) * (1 + n)
    if (scheduled > 30000) throw Error('schedule limit')
    parts.push(part)
  }
  return { family, parts }
}
