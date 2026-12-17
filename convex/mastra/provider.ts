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
