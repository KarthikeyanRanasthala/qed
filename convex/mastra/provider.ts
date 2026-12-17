'use node'
import { createAnthropic } from '@ai-sdk/anthropic'
import { createOpenAI } from '@ai-sdk/openai'
export const nativeUrl = 'https://api.anthropic.com/v1'
export const localUrl = 'http://127.0.0.1:4000/v1'
export function route(url = localUrl, model = 'anthropic/claude-sonnet-5-5') {
  if (url === nativeUrl) return { native: true, url, model: model.replace(/^anthropic\//, '') }
  if (url !== localUrl) throw Error('Unrecognized Architect endpoint')
  return { native: false, url, model }
}
export function provider(
  config: ReturnType<typeof route>,
  key?: string,
  transport: typeof fetch = fetch,
) {
  if (config.native) {
    if (!key || key === 'local') throw Error('Native credential required')
    return createAnthropic({ apiKey: key, baseURL: config.url, fetch: transport })(config.model)
  }
  return createOpenAI({
    apiKey: key ?? 'local',
    baseURL: config.url,
    fetch: (input, init) => {
      const params = JSON.parse(String(init?.body))
      return transport(input, { ...init, body: JSON.stringify({ ...params, reasoning_effort: 'low' }) })
    },
  }).chat(config.model)
}

// SDK errors can carry complete request headers, bodies and arbitrary remote text.
// Only let numeric HTTP statuses and explicitly recognized diagnostic names out.
const knownCodes = new Set([
  'authentication_error',
  'permission_error',
  'not_found_error',
  'invalid_request_error',
  'invalid_api_key',
  'model_not_found',
  'rate_limit_exceeded',
  'rate_limit_error',
  'overloaded_error',
  'api_error',
  'request_too_large',
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'TimeoutError',
  'AbortError',
])
export function providerDiagnostic(error: unknown) {
  let status: number | null = null,
    code: string | null = null
  for (let depth = 0; depth < 4 && error && typeof error === 'object'; depth++) {
    const e = error as {
      statusCode?: unknown
      status?: unknown
      code?: unknown
      name?: unknown
      cause?: unknown
      data?: { error?: { type?: unknown; code?: unknown } }
    }
    const http = e.statusCode ?? e.status
    if (typeof http === 'number' && Number.isInteger(http) && http >= 400 && http <= 599) status ??= http
    for (const value of [e.data?.error?.type, e.data?.error?.code, e.code, e.name]) {
      if (typeof value === 'string' && knownCodes.has(value)) code ??= value
    }
    error = e.cause
  }
  return { status, code: code ?? 'provider_error' }
}
