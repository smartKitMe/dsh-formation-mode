import assert from 'node:assert/strict'
import test from 'node:test'

import {
  READ_ONLY_TOOLS,
  TEAMMATE_DENIED_TOOLS,
  WEB_TOOLS,
  apply,
  classToolsFor,
  createGuard,
  mutationOf,
  restrictReadOnly,
} from '../lead-guard.js'

const PRESET = 'shield-agent-team'

/** 构造一个可记录 restrict/guard 调用的 fake preset ctx。 */
function fakeCtx({ agents = [], members = new Map(), preset = PRESET } = {}) {
  const handlers = new Map()
  const logs = []
  const guards = []
  const ctx = {
    get: () => undefined,
    effect: (fn) => fn(),
    agents: { list: () => agents },
    subagents: {
      namesOf: (agent) => {
        if (!members.has(agent)) {
          throw Object.assign(new Error('identity not resident'), { name: 'SubagentError', code: 'UNAUTHORIZED' })
        }
        return members.get(agent)
      },
    },
    on: (event, handler) => { handlers.set(event, handler) },
    logger: {
      warn: (message) => logs.push({ level: 'warn', message }),
      error: (message) => logs.push({ level: 'error', message }),
    },
    tools: {
      guard: (guard) => {
        guards.push(guard)
        return () => guards.splice(guards.indexOf(guard), 1)
      },
    },
  }
  return { ctx, handlers, logs, guards, preset }
}

/** 构造一个带 restrict 记录的 teammate Agent。 */
function fakeAgent(name, { headerPreset = PRESET, restrict } = {}) {
  const calls = []
  const agent = {
    id: name,
    session: { header: { agentPreset: headerPreset } },
    ctx: {
      tools: {
        restrict: (filter) => {
          calls.push(filter)
          if (restrict !== undefined) restrict(filter, calls.length)
        },
      },
    },
  }
  return { agent, calls }
}

/** 从 restrict 抛出「未知工具名」错误，message 与 DSH 实际格式一致。 */
function unknownToolError(names) {
  const quoted = names.map(name => `"${name}"`).join(', ')
  return new Error(
    `tools.restrict() names unknown global tool${names.length > 1 ? 's' : ''} ${quoted}; `
    + 'known global tools: bash, read, write',
  )
}

function emit(fake, event, payload) {
  const handler = fake.handlers.get(event)
  assert.ok(handler !== undefined, `missing ${event} handler`)
  return handler(payload)
}

function guardExec(agent, name, args) {
  return { agent, name, arguments: args }
}

test('只读类 teammate 被限制为只读白名单', () => {
  const { agent, calls } = fakeAgent('analyst-impact')
  const fake = fakeCtx({ agents: [agent], members: new Map([[agent, { self: 'analyst-impact', parent: 'lead' }]]) })

  apply(fake.ctx)

  assert.equal(calls.length, 1)
  assert.deepEqual(calls[0], { allow: [...READ_ONLY_TOOLS] })
})

test('可写类与根代理不限制', () => {
  const builder = fakeAgent('builder-api').agent
  const root = fakeAgent('lead').agent
  const names = new Map([
    [root, { self: 'lead' }],
    [builder, { self: 'builder-api', parent: 'lead' }],
  ])
  let restrictCalls = 0
  for (const agent of [root, builder]) {
    agent.ctx.tools.restrict = () => { restrictCalls += 1 }
  }
  const fake = fakeCtx({ agents: [root, builder], members: names })

  apply(fake.ctx)

  assert.equal(restrictCalls, 0)
})

test('researcher 的白名单额外包含网页工具，其它只读类不含', () => {
  const researcher = fakeAgent('researcher-standard')
  const analyst = fakeAgent('analyst-impact')
  const fake = fakeCtx({
    agents: [researcher.agent, analyst.agent],
    members: new Map([
      [researcher.agent, { self: 'researcher-standard', parent: 'lead' }],
      [analyst.agent, { self: 'analyst-impact', parent: 'lead' }],
    ]),
  })

  apply(fake.ctx)

  assert.deepEqual(researcher.calls[0], { allow: [...READ_ONLY_TOOLS, ...WEB_TOOLS] })
  assert.deepEqual(analyst.calls[0], { allow: [...READ_ONLY_TOOLS] })
  assert.ok(classToolsFor('researcher').includes('web_search'))
  assert.equal(classToolsFor(undefined).includes('web_fetch'), false)
})

test('未知类 fail-closed 为只读并记录 warn', () => {
  const { agent, calls } = fakeAgent('mystery-role')
  const fake = fakeCtx({ agents: [agent], members: new Map([[agent, { self: 'mystery-role', parent: 'lead' }]]) })

  apply(fake.ctx)

  assert.equal(calls.length, 1)
  assert.deepEqual(calls[0], { allow: [...READ_ONLY_TOOLS] })
  const warnings = fake.logs.filter(entry => entry.level === 'warn').map(entry => entry.message)
  assert.ok(warnings.some(message => message.includes('unknown teammate class')))
})

test('其它 preset 的 Agent 不被误伤', () => {
  const { agent, calls } = fakeAgent('analyst-impact', { headerPreset: 'standard' })
  const fake = fakeCtx({ agents: [agent], members: new Map([[agent, { self: 'analyst-impact', parent: 'lead' }]]) })

  apply(fake.ctx)

  assert.equal(calls.length, 0)
})

test('身份竞态：created 跳过、status 再限制', () => {
  const { agent, calls } = fakeAgent('reviewer')
  const fake = fakeCtx({ agents: [] })
  let first = true
  fake.ctx.subagents.namesOf = () => {
    if (first) {
      first = false
      throw Object.assign(new Error('identity not resident'), { name: 'SubagentError', code: 'UNAUTHORIZED' })
    }
    return { self: 'reviewer', parent: 'lead' }
  }

  apply(fake.ctx)
  emit(fake, 'agent/created', { agent })
  assert.equal(calls.length, 0)
  emit(fake, 'agent/status', { agent })
  assert.equal(calls.length, 1)
})

test('白名单含未注册工具名时收敛名单并告警（fail-closed）', () => {
  const { agent, calls } = fakeAgent('analyst-impact', {
    restrict: (filter, call) => {
      if (call === 1) throw unknownToolError(['read_image'])
    },
  })
  const fake = fakeCtx({ agents: [agent], members: new Map([[agent, { self: 'analyst-impact', parent: 'lead' }]]) })

  apply(fake.ctx)

  assert.equal(calls.length, 2)
  assert.ok(calls[0].allow.includes('read_image'))
  assert.ok(!calls[1].allow.includes('read_image'))
  assert.ok(fake.logs.some(entry => entry.message.includes('read_image')))
})

test('created 路径无法收敛时抛出（响亮失败）', () => {
  const { agent } = fakeAgent('analyst-impact', {
    restrict: () => { throw new Error('boom') },
  })
  const fake = fakeCtx({ agents: [], members: new Map([[agent, { self: 'analyst-impact', parent: 'lead' }]]) })

  apply(fake.ctx)

  assert.throws(() => emit(fake, 'agent/created', { agent }), /boom/)
})

test('status 路径无法收敛时记 error 且下个状态边重试', () => {
  let calls = 0
  const { agent } = fakeAgent('analyst-impact', {
    restrict: () => { calls += 1; throw new Error('boom') },
  })
  const fake = fakeCtx({ agents: [], members: new Map([[agent, { self: 'analyst-impact', parent: 'lead' }]]) })

  apply(fake.ctx)
  assert.doesNotThrow(() => emit(fake, 'agent/status', { agent }))
  assert.equal(calls, 1)
  emit(fake, 'agent/status', { agent })
  assert.equal(calls, 2)
  assert.ok(fake.logs.some(entry => entry.level === 'error'))
})

test('restrictReadOnly 只收窄不放开', () => {
  const calls = []
  const agent = {
    ctx: {
      tools: {
        restrict: (filter) => {
          calls.push(filter)
          if (calls.length === 1) throw unknownToolError(['b', 'z'])
        },
      },
    },
  }

  const result = restrictReadOnly(agent, ['a', 'b', 'z'])

  assert.deepEqual(result.allowed, ['a'])
  assert.deepEqual(result.dropped, ['b', 'z'])
})

test('restrictReadOnly 全部未注册时收紧为空白名单', () => {
  const calls = []
  const agent = {
    ctx: {
      tools: {
        restrict: (filter) => {
          calls.push(filter)
          if (calls.length === 1) throw unknownToolError(['a', 'b'])
        },
      },
    },
  }

  const result = restrictReadOnly(agent, ['a', 'b'])

  assert.deepEqual(result.allowed, [])
  assert.deepEqual(calls[1], { allow: [] })
})

test('mutationOf：严格模式拦截仓库写命令，放行只读命令', () => {
  assert.match(mutationOf('git push origin main'), /git/)
  assert.match(mutationOf('git commit -m "x"'), /git/)
  assert.match(mutationOf('git tag v1.0.0'), /git/)
  assert.match(mutationOf('git tag -d v1.0.0'), /git/)
  assert.match(mutationOf('git config user.name x'), /git/)
  assert.match(mutationOf('git stash'), /git/)
  assert.match(mutationOf('rm -rf build'), /改写文件/)
  assert.match(mutationOf('echo hi > tracked.txt'), /重定向/)
  assert.match(mutationOf('pnpm install'), /依赖/)
  assert.match(mutationOf('sed -i s/a/b/ file'), /sed/)
  assert.match(mutationOf('bash -c "rm -rf x"'), /改写文件/)
  assert.equal(mutationOf('git status --porcelain'), undefined)
  assert.equal(mutationOf('git diff --stat'), undefined)
  assert.equal(mutationOf('git tag -l'), undefined)
  assert.equal(mutationOf('git config --get user.name'), undefined)
  assert.equal(mutationOf('git stash list'), undefined)
  assert.equal(mutationOf('ls -la 2>&1'), undefined)
  assert.equal(mutationOf('echo hi > /dev/null'), undefined)
  assert.equal(mutationOf('grep -rn "x" src'), undefined)
})

test('mutationOf：verifier 模式只拦 VCS 写与依赖安装', () => {
  assert.match(mutationOf('git commit -m "x"', 'vcs'), /git/)
  assert.match(mutationOf('pip install requests', 'vcs'), /依赖/)
  assert.equal(mutationOf('make test > evidence.log', 'vcs'), undefined)
  assert.equal(mutationOf('mkdir -p evidence', 'vcs'), undefined)
})

test('guard：只读类 shell 写命令被拒，只读命令放行', () => {
  const analyst = fakeAgent('analyst-impact').agent
  const verifier = fakeAgent('verifier').agent
  const builder = fakeAgent('builder-api').agent
  const unknown = fakeAgent('mystery-role').agent
  const lead = fakeAgent('lead').agent
  const names = new Map([
    [analyst, { self: 'analyst-impact', parent: 'lead' }],
    [verifier, { self: 'verifier', parent: 'lead' }],
    [builder, { self: 'builder-api', parent: 'lead' }],
    [unknown, { self: 'mystery-role', parent: 'lead' }],
    [lead, { self: 'lead' }],
  ])
  const guard = createGuard(fakeCtx({ members: names }).ctx)

  assert.match(guard(guardExec(analyst, 'bash', { command: 'git push origin main' })).reason, /git/)
  assert.match(guard(guardExec(analyst, 'bash', { command: 'echo x > a.txt' })).reason, /重定向/)
  assert.equal(guard(guardExec(analyst, 'bash', { command: 'git status --porcelain' })), undefined)
  assert.equal(guard(guardExec(analyst, 'bash', { command: 'ls 2>&1' })), undefined)
  assert.match(guard(guardExec(verifier, 'bash', { command: 'pnpm add x' })).reason, /依赖/)
  assert.equal(guard(guardExec(verifier, 'bash', { command: 'go test ./... > evidence.log' })), undefined)
  assert.equal(guard(guardExec(builder, 'bash', { command: 'git commit -m x' })), undefined)
  assert.match(guard(guardExec(unknown, 'bash', { command: 'rm -rf build' })).reason, /改写文件/)
  assert.equal(guard(guardExec(lead, 'bash', { command: 'git push origin main' })), undefined)
  const researcher = fakeAgent('researcher-standard').agent
  names.set(researcher, { self: 'researcher-standard', parent: 'lead' })
  assert.match(guard(guardExec(researcher, 'bash', { command: 'git push origin main' })).reason, /git/)
  assert.equal(guard(guardExec(researcher, 'bash', { command: 'git status --porcelain' })), undefined)
})

test('guard：所有 teammate 禁派生与文件卡片', () => {
  const builder = fakeAgent('builder-api').agent
  const names = new Map([[builder, { self: 'builder-api', parent: 'lead' }]])
  const guard = createGuard(fakeCtx({ members: names }).ctx)

  for (const tool of TEAMMATE_DENIED_TOOLS) {
    const denial = guard(guardExec(builder, tool, {}))
    assert.ok(denial !== undefined, `${tool} 应被拒绝`)
    assert.equal(denial.info.code, 'TEAMMATE_TOOL_DENIED')
  }
  assert.equal(guard(guardExec(builder, 'bash', { command: 'ls' })), undefined)
})

test('guard：网页工具只开给 researcher', () => {
  const researcher = fakeAgent('researcher-standard').agent
  const analyst = fakeAgent('analyst-impact').agent
  const builder = fakeAgent('builder-api').agent
  const names = new Map([
    [researcher, { self: 'researcher-standard', parent: 'lead' }],
    [analyst, { self: 'analyst-impact', parent: 'lead' }],
    [builder, { self: 'builder-api', parent: 'lead' }],
  ])
  const guard = createGuard(fakeCtx({ members: names }).ctx)

  assert.equal(guard(guardExec(researcher, 'web_search', { queries: ['x'] })), undefined)
  assert.equal(guard(guardExec(researcher, 'web_fetch', { url: 'https://example.com' })), undefined)
  for (const agent of [analyst, builder]) {
    for (const tool of WEB_TOOLS) {
      const denial = guard(guardExec(agent, tool, {}))
      assert.ok(denial !== undefined, `${tool} 对非 researcher 应被拒绝`)
      assert.equal(denial.info.code, 'TEAMMATE_WEB_DENIED')
    }
  }
})

test('guard：其它 preset 与未识别身份的调用放行', () => {
  const other = fakeAgent('analyst-impact', { headerPreset: 'standard' }).agent
  const guard = createGuard(fakeCtx({ members: new Map([[other, { self: 'analyst-impact', parent: 'lead' }]]) }).ctx)

  assert.equal(guard(guardExec(other, 'bash', { command: 'git push origin main' })), undefined)
  assert.equal(guard({ name: 'bash', arguments: { command: 'git push origin main' } }), undefined)
})
