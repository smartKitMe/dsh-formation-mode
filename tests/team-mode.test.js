import assert from 'node:assert/strict'
import test from 'node:test'

import { apply } from '../team-mode.js'

const PRESET = 'shield-agent-team'

/**
 * 构造 fake ctx / Agent。
 * @param {{preset?: string, origin?: string, events?: object[]}} options - Agent 头与会话事件。
 */
function fakeEnv({ preset = PRESET, origin = undefined, events = [] } = {}) {
  const handlers = new Map()
  const logs = []
  const calls = []
  const agent = {
    id: 'session-1',
    session: {
      header: { agentPreset: preset, origin },
      ownEvents: () => events,
    },
  }
  const ctx = {
    get: () => undefined,
    on: (event, handler) => { handlers.set(event, handler) },
    logger: { warn: (message) => logs.push(message) },
    agentTeams: {
      isEnabled: () => false,
      setEnabled: (target, enabled, signal) => {
        calls.push({ target, enabled, signal })
        return Promise.resolve()
      },
    },
  }
  return { ctx, agent, handlers, logs, calls }
}

function emit(env, payload) {
  return env.handlers.get('agent/created')(payload)
}

test('startup 根会话自动开启 Team 模式', async () => {
  const env = fakeEnv()
  apply(env.ctx)
  const handler = env.handlers.get('agent/created')
  assert.ok(handler !== undefined)

  const signal = new AbortController().signal
  await handler({ agent: env.agent, source: 'startup', signal })

  assert.equal(env.calls.length, 1)
  assert.equal(env.calls[0].target, env.agent)
  assert.equal(env.calls[0].enabled, true)
  assert.equal(env.calls[0].signal, signal)
})

test('其它 preset 的会话不处理', async () => {
  const env = fakeEnv({ preset: 'standard' })
  apply(env.ctx)
  await emit(env, { agent: env.agent, source: 'startup' })

  assert.equal(env.calls.length, 0)
})

test('subagent 会话不处理', async () => {
  const env = fakeEnv({ origin: 'subagent' })
  apply(env.ctx)
  await emit(env, { agent: env.agent, source: 'startup' })

  assert.equal(env.calls.length, 0)
})

test('resume 未保存过选择时开启，保存过则保留', async () => {
  const noChoice = fakeEnv()
  apply(noChoice.ctx)
  await emit(noChoice, { agent: noChoice.agent, source: 'resume' })
  assert.equal(noChoice.calls.length, 1)

  const saved = fakeEnv({ events: [{ type: 'team/mode', data: { enabled: false } }] })
  apply(saved.ctx)
  await emit(saved, { agent: saved.agent, source: 'resume' })
  assert.equal(saved.calls.length, 0)
})

test('clear 与 compact 保留既有选择，不覆盖', async () => {
  for (const source of ['clear', 'compact']) {
    const env = fakeEnv()
    apply(env.ctx)
    await emit(env, { agent: env.agent, source })
    assert.equal(env.calls.length, 0, `${source} 不应开启`)
  }
})

test('已开启的会话不重复写入', async () => {
  const env = fakeEnv()
  env.ctx.agentTeams.isEnabled = () => true
  apply(env.ctx)
  await emit(env, { agent: env.agent, source: 'startup' })

  assert.equal(env.calls.length, 0)
})

test('开启失败只记 warn，不阻断会话创建', async () => {
  const env = fakeEnv()
  env.ctx.agentTeams.setEnabled = () => Promise.reject(new Error('flush failed'))
  apply(env.ctx)

  await assert.doesNotReject(emit(env, { agent: env.agent, source: 'startup' }))
  assert.equal(env.logs.length, 1)
  assert.match(env.logs[0], /failed to enable Team mode/)
})
