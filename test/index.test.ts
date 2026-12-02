import { Context, Service, type FetchHandler } from '@luckylillia-dev/plugin-sdk'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as plugin from '../src/index.js'

/** The Bot's ctx.satori, as far as internal routes go */
class Satori extends Service {
  routes = new Map<string, FetchHandler>()
  constructor(ctx: Context) { super(ctx, 'satori') }
  internal(name: string, handler: FetchHandler) {
    return this.ctx.effect(() => {
      this.routes.set(name, handler)
      return () => { this.routes.delete(name) }
    })
  }
}

/** The OneBot 11 plugin's ctx.onebot: actions answer in OneBot's shape and catch their own errors */
class OneBot extends Service {
  handle = vi.fn(async (payload: unknown) => ({ status: 'ok', retcode: 0, data: { payload }, message: '', wording: '' }))
  actionMap = new Map([['get_group_info', { handle: this.handle }]])
  constructor(ctx: Context) { super(ctx, 'onebot') }
}

let ctx: Context
let satori: Satori
let onebot: OneBot

beforeEach(async () => {
  ctx = new Context()
  await ctx.plugin(Satori)
  await ctx.plugin(OneBot)
  satori = (ctx as unknown as { satori: Satori }).satori
  onebot = (ctx as unknown as { onebot: OneBot }).onebot
})

afterEach(async () => {
  await ctx.fiber.dispose()
})

async function call(path: string, init?: RequestInit) {
  const handler = satori.routes.get('onebot11')
  if (!handler) throw new Error('onebot11 is not mounted')
  const response = await handler.fetch(new Request(`http://localhost/v1/internal/onebot11/${path}`, init))
  expect(response.status).toBe(200)
  return response.json()
}

it('runs the OneBot 11 action with the JSON body, or the query of other methods', async () => {
  await ctx.plugin(plugin)
  expect(await call('get_group_info', { method: 'POST', body: JSON.stringify({ group_id: 123 }) }))
    .toEqual({ status: 'ok', retcode: 0, data: { payload: { group_id: 123 } }, message: '', wording: '' })
  expect(onebot.handle).toHaveBeenLastCalledWith({ group_id: 123 }, { messageFormat: 'array', debug: false })
  await call('get_group_info?group_id=456')
  expect(onebot.handle).toHaveBeenLastCalledWith({ group_id: '456' }, { messageFormat: 'array', debug: false })
  await call('get_group_info', { method: 'POST' })
  expect(onebot.handle).toHaveBeenLastCalledWith({}, { messageFormat: 'array', debug: false })
})

it('answers unknown actions and unreadable bodies in the OneBot shape without running anything', async () => {
  await ctx.plugin(plugin)
  expect(await call('no_such_action')).toMatchObject({ status: 'failed', retcode: 404, message: 'Unsupported OB11 action: no_such_action' })
  expect(await call('get_group_info/extra')).toMatchObject({ status: 'failed', retcode: 404 })
  expect(await call('get_group_info', { method: 'POST', body: '{oops' })).toMatchObject({ status: 'failed', retcode: 400 })
  expect(onebot.handle).not.toHaveBeenCalled()
})

it('takes the route away with the plugin, and refuses a Bot whose Satori has no internal routes', async () => {
  const fiber = await ctx.plugin(plugin)
  expect(satori.routes.has('onebot11')).toBe(true)
  await fiber.dispose()
  expect(satori.routes.has('onebot11')).toBe(false)

  const old = new Context()
  await old.plugin(class extends Service { constructor(ctx: Context) { super(ctx, 'satori') } })
  await old.plugin(OneBot)
  await expect(old.plugin(plugin)).rejects.toThrow('更新 LuckyLillia Bot')
  await old.fiber.dispose()
})
