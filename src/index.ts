import type { Context, FetchHandler } from '@luckylillia-dev/plugin-sdk'

export const name = 'satori-onebot11'
export const inject = ['satori', 'onebot']

/** What this plugin uses of the OneBot 11 plugin's `ctx.onebot`, which that plugin does not export types for. */
interface OneBotAction {
  handle(payload: unknown, config: { messageFormat: 'array' | 'string'; debug: boolean }): Promise<unknown>
}
interface OneBotAdapter {
  readonly actionMap: ReadonlyMap<string, OneBotAction>
}

/** `ctx.satori` of a Bot with Satori internal routes. SDK releases from 1.1 type it themselves. */
interface SatoriService {
  internal(name: string, handler: FetchHandler): () => void
}

interface Services {
  satori?: Partial<SatoriService>
  onebot: OneBotAdapter
}

const ROUTE = 'onebot11'
const PREFIX = `/v1/internal/${ROUTE}/`

/** A failure in the shape OneBot 11 clients expect, with the HTTP status always 200 as the old endpoint had it. */
function failed(message: string, retcode: number) {
  return Response.json({ status: 'failed', retcode, data: null, message, wording: message })
}

async function payloadOf(request: Request, url: URL): Promise<unknown> {
  if (request.method !== 'POST') return Object.fromEntries(url.searchParams)
  const text = await request.text()
  return text.trim() ? JSON.parse(text) : {}
}

export function apply(ctx: Context) {
  const services = ctx as unknown as Services
  const satori = services.satori
  if (typeof satori?.internal !== 'function') {
    throw new Error('当前 Bot 的 Satori 不支持插件注册内部接口，请先更新 LuckyLillia Bot')
  }
  satori.internal(ROUTE, {
    async fetch(request) {
      const url = new URL(request.url)
      const action = url.pathname.startsWith(PREFIX) ? decodeURIComponent(url.pathname.slice(PREFIX.length)) : ''
      if (!action || action.includes('/')) return failed(`Unsupported OB11 action: ${action}`, 404)
      // Looked up on every call: the OneBot 11 adapter can be restarted, and its actions bind to the instance that built them
      const handler = services.onebot.actionMap.get(action)
      if (!handler) return failed(`Unsupported OB11 action: ${action}`, 404)
      let payload: unknown
      try {
        payload = await payloadOf(request, url)
      } catch (e) {
        return failed(`请求体解析失败: ${(e as Error).message}`, 400)
      }
      return Response.json(await handler.handle(payload, { messageFormat: 'array', debug: false }))
    },
  })
}
