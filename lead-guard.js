/**
 * formation-mode 的能力类写权限守卫（Cordis 插件，随 preset 装载）。
 *
 * 0.2.2 起 teammate 就是普通 subagent，Teams 本身没有 per-role `toolFilter`。
 * 本插件按「5 个能力类」判定权限：
 *
 *   analyst / verifier / reviewer / researcher  → 只读（无 write/edit/apply_patch）
 *   researcher                                 → 只读 + 网页工具（web_search / web_fetch）
 *   builder（含 builder-docs-*）                → 可写（仅任务书指定写域；文档交付走文档模式）
 *   未知类 / 未知名字                           → 只读 fail-closed
 *
 * 类名取自 subagent 名字的第一段：`analyst-*`→analyst、`builder-*`→builder（含 `builder-docs-*`）、
 * `verifier`→verifier、`reviewer*`→reviewer、`researcher*`→researcher。
 * 名字来自 subagent catalog（`ctx.subagents.namesOf(agent)`），不是提示词；
 * 改名或伪造身份都不生效。
 *
 * 只读保证分两层：
 * 1. 工具面：read-only 白名单不含写工具，也丢弃派生/文件卡片类工具；网页工具只开给
 *    researcher，其它 teammate 调用会被守卫拒绝；
 * 2. 命令面：`tools.guard` 全局守卫按 agent 过滤，拦截只读类的常见仓库写命令
 *    （git 提交/推送、重定向写文件、安装依赖等），并禁止所有 teammate 派生子代理、
 *    展示文件卡片。
 * 两层都是启发式/白名单，不能替代沙箱：shell 仍可能被 `bash -c` 等方式绕过，
 * 主控必须在只读成员返回后复核 `git status --porcelain` / `git diff --numstat`。
 *
 * 身份时序：子代理 Agent 在 `agent/created` 之前尚未进入 subagent runtime 的
 * resident 表，此时 `namesOf()` 抛 `UNAUTHORIZED`——这是预期竞态，不视为失败，
 * 等该 Agent 的 `agent/status`（进入 running 前）再判定；其它错误照旧向上抛，
 * 让 spawn/mount 响亮失败。
 *
 * 限制失败时 fail-closed：DSH 升级改名白名单工具时，把未知名字从 allow 名单里
 * 收敛掉再重试，只收窄不放开；只有无法收敛时才按路径区分——created 路径抛出
 * （spawn 响亮失败），agent/status 路径记 error 并在下个状态边重试。
 *
 * 事件由全进程广播（agent/created、agent/status 不带 scope 过滤），因此只判定
 * `agentPreset === "formation-mode"` 的 Agent，绝不误伤其它 preset 的子代理。
 *
 * @module formation-mode/lead-guard.js
 */

/** Cordis 插件名。 */
export const name = 'formation-mode-lead-guard'

/** 依赖服务：agent 注册表、subagent 域服务、工具注册表。 */
export const inject = ['agents', 'subagents', 'tools']

/** 本守卫只判定本 preset 的会话（事件是全进程广播的，别的 preset 的子代理不能碰）。 */
const PRESET_ID = 'formation-mode'

/** 五个 teammate 能力类。文档交付并入 builder 的文档模式，不再单列 writer。 */
export const CLASS_NAMES = Object.freeze(['analyst', 'builder', 'verifier', 'reviewer', 'researcher'])

/** 可写类：只受任务书写域约束，不做工具限制。 */
export const WRITE_CLASSES = Object.freeze(['builder'])

/** 只读类：禁用 write/edit/apply_patch，并由 shell 守卫拦截仓库写命令。 */
export const READ_ONLY_CLASSES = Object.freeze(['analyst', 'verifier', 'reviewer', 'researcher'])

/** 网页工具：只开给 researcher，其它 teammate 由守卫拒绝。 */
export const WEB_TOOLS = Object.freeze(['web_fetch', 'web_search'])

/**
 * 所有 teammate 都不该调用的工具：派生、文件卡片。
 * 根会话（lead）不受此限制；网页工具单独由 {@link WEB_TOOLS} 控制。
 */
export const TEAMMATE_DENIED_TOOLS = Object.freeze([
  'subagent',
  'subagent_fork',
  'workflow',
  'ralph',
  'present',
])

/**
 * 某个能力类实际拿到的只读白名单。只有 researcher 额外拿到网页工具；
 * 未知类按最保守的只读白名单处理。
 *
 * @param classId - 能力类 id；未知时为 undefined。
 * @returns 该类的工具白名单（新数组）。
 */
export function classToolsFor(classId) {
  return [...READ_ONLY_TOOLS, ...(classId === 'researcher' ? WEB_TOOLS : [])]
}

/**
 * 解析 teammate 名字对应的能力类：取名字第一段。
 *
 * 不是已知类时返回 undefined（调用方按只读 fail-closed 处理）。
 *
 * @param agentName - 子代理名字（如 `builder-api`）。
 * @returns 能力类 id，未知时 undefined。
 */
export function classOf(agentName) {
  const prefix = String(agentName).split('-')[0]
  return CLASS_NAMES.includes(prefix) ? prefix : undefined
}

/**
 * 名字是否属于可写类（builder，含 builder-docs-*）。
 *
 * @param agentName - 子代理名字。
 * @returns 可写时为 true；未知/只读为 false。
 */
export function isWriteClass(agentName) {
  const cls = classOf(agentName)
  return cls !== undefined && WRITE_CLASSES.includes(cls)
}

/**
 * 读取 Agent 所属 preset。
 * 优先读 preset 投影（`agent-preset/selected` 之后的权威值），投影不可用时回退到会话头。
 * @param ctx - preset 行的作用域上下文。
 * @param agent - 待判定 Agent。
 * @returns preset id，未选择时为 undefined。
 */
function presetOf(ctx, agent) {
  try {
    const recorded = ctx.get('agentPresets')?.presetForSession(agent.session)
    if (recorded !== undefined && recorded !== null) return recorded
  } catch {
    // 投影尚未就绪（会话刚创建）时回退到会话头。
  }
  return agent.session.header.agentPreset
}

/** 平台二选一：`tool-bash` 只在非 Windows 注册，`tool-pwsh` 只在 Windows 注册。 */
const SHELL = process.platform === 'win32' ? 'pwsh' : 'bash'

/**
 * 只读类白名单：不含 `write` / `edit` / `apply_patch`。
 *
 * 除本地读写/检索/后台任务外，必须保留协作通道（`list_agents` / `send_message` /
 * `wait_agent`）与任务板（`team_task_*`），否则只读成员既不能领任务也不能回报结论。
 * `get_goal` 只读目标状态，用于 verifier/reviewer 核对达标口径。
 */
export const READ_ONLY_TOOLS = Object.freeze([
  SHELL,
  'read',
  'read_image',
  'glob',
  'grep',
  'job_list',
  'job_output',
  'job_kill',
  'todo_write',
  'skill',
  'get_goal',
  'list_agents',
  'send_message',
  'wait_agent',
  'team_task_list',
  'team_task_get',
  'team_task_update',
])

/**
 * 会改写仓库的 git 命令。`git tag` / `git branch` / `git config` / `git stash`
 * 的只读形态（列表、查询）放行，避免 verifier 核对版本时被误伤。
 */
const MUTATING_GIT = [
  /\bgit\s+(?:commit|push|reset|checkout|restore|clean|rebase|merge|cherry-pick|worktree|init|update-ref|rm|apply|am)\b/,
  /\bgit\s+tag\s+(?:-[dasfm]|--delete|--annotate|--force|--sign)\b/,
  /\bgit\s+tag\s+(?!-)/,
  /\bgit\s+branch\s+(?:-[dDmM]|--delete|--move)\b/,
  /\bgit\s+config\b(?![^;|&\n]*(?:--get|--get-all|--list|\s-l\b))/,
  /\bgit\s+stash\b(?!\s+(?:list|show)\b)/,
]

/** 会安装/卸载依赖或改动系统包的命令。 */
const PACKAGE_MUTATION = /\b(?:npm|pnpm|yarn|pip|pip3|apt|apt-get|apk|dnf|yum|brew|cargo|go)\s+(?:i|install|add|ci|get|update|upgrade|remove|uninstall)\b/

/** 严格只读模式额外禁止的文件写命令。 */
const FILE_MUTATION = [
  [/\b(?:rm|rmdir|mv|cp|dd|truncate|touch|mkdir|chmod|chown|ln|tee|shred)\s/, '禁止执行会改写文件的命令'],
  [/\bsed\s+(?:-i|--in-place)\b/, '禁止使用 sed -i 改写文件'],
  [/\bperl\s+-i\b/, '禁止使用 perl -i 改写文件'],
  [/\bfind\b[^|;]*\s-delete\b/, '禁止使用 find -delete 删除文件'],
  [/\b(?:python3?|node|ruby|perl)\s+-[ce]\b/, '禁止用解释器内联代码写文件'],
]

/** 写重定向：匹配重定向目标，排除 fd 复制与 /dev/null。 */
const REDIRECT_WRITES = [
  /(?:^|[^0-9&>])[0-9]*>{1,2}\s*([^\s;|&<>]+)/g,
  /(?:^|[^0-9])&>{1,2}\s*([^\s;|&<>]+)/g,
]

/**
 * 命令是否把输出重定向到 /dev/null 之外的文件。
 * @param text - shell 命令文本。
 * @returns 命中时为 true。
 */
export function writesOutsideDevNull(text) {
  for (const pattern of REDIRECT_WRITES) {
    for (const match of text.matchAll(pattern)) {
      if (match[1].startsWith('/dev/null')) continue
      return true
    }
  }
  return false
}

/**
 * 判断一条 shell 命令是否属于只读类禁止的写操作（启发式，可被动态代码绕过）。
 *
 * @param command - shell 命令文本。
 * @param mode - `strict`（analyst/reviewer/未知类，禁文件写）或 `vcs`
 *   （verifier，只禁 VCS 写与依赖安装，允许重定向写证据目录）。
 * @returns 命中时返回中文原因；未命中返回 undefined。
 */
export function mutationOf(command, mode = 'strict') {
  const text = typeof command === 'string' ? command : ''
  if (text.trim() === '') return undefined
  if (MUTATING_GIT.some(pattern => pattern.test(text))) return '只读类禁止执行会改写仓库的 git 命令'
  if (PACKAGE_MUTATION.test(text)) return '只读类禁止安装/卸载依赖或改动系统包'
  if (mode !== 'strict') return undefined
  for (const [pattern, reason] of FILE_MUTATION) {
    if (pattern.test(text)) return reason
  }
  if (writesOutsideDevNull(text)) return '禁止用重定向写文件（仅允许 /dev/null）'
  return undefined
}

/**
 * 所有 teammate 的禁用工具判定。
 * @param toolName - 被调用的工具名。
 * @param classId - 调用者的能力类；未知时为 undefined。
 * @returns 拒绝信息；不是禁用工具时 undefined。
 */
export function teammateToolDenial(toolName, classId) {
  if (TEAMMATE_DENIED_TOOLS.includes(toolName)) {
    return {
      reason: `teammate 不得调用 ${toolName}：派生与文件卡片由主控执行`,
      info: { name: 'TeamGuardError', code: 'TEAMMATE_TOOL_DENIED' },
    }
  }
  if (WEB_TOOLS.includes(toolName) && classId !== 'researcher') {
    return {
      reason: `teammate 不得调用 ${toolName}：网页检索只开给 researcher`,
      info: { name: 'TeamGuardError', code: 'TEAMMATE_WEB_DENIED' },
    }
  }
  return undefined
}

/**
 * 从 `restrict()` 的未知工具名报错里取出名字列表。
 * @param error - restrict 抛出的错误。
 * @returns 未知工具名数组；不是未知工具名错误时 undefined。
 */
function unknownToolNames(error) {
  const message = String(error?.message ?? error)
  const match = /names unknown global tools? (.*?); known global tools/.exec(message)
  if (match === null) return undefined
  return [...match[1].matchAll(/"([^"]+)"/g)].map(item => item[1])
}

/**
 * 只读白名单收紧：restrict 遇到当前 DSH 未注册的工具名时，把未知名字从 allow
 * 名单移除后重试。只收窄不放开；无法收窄时抛出原始错误（由调用方按路径处理）。
 *
 * @param agent - 待限制的 teammate Agent。
 * @param allow - 期望的只读白名单。
 * @returns 实际生效的白名单与被丢弃的名字。
 */
export function restrictReadOnly(agent, allow = READ_ONLY_TOOLS) {
  let remaining = [...allow]
  const dropped = []
  for (;;) {
    try {
      agent.ctx.tools.restrict({ allow: remaining })
      return { allowed: remaining, dropped }
    } catch (error) {
      const unknown = unknownToolNames(error)
      if (unknown === undefined || unknown.length === 0) throw error
      const before = remaining.length
      remaining = remaining.filter(name => !unknown.includes(name))
      if (remaining.length === before) throw error
      dropped.push(...unknown.filter(name => allow.includes(name)))
      // 所有名字都无法识别时收紧为空白名单（拒绝全部继承工具），绝不裸奔。
      if (remaining.length === 0) {
        agent.ctx.tools.restrict({ allow: [] })
        return { allowed: [], dropped }
      }
    }
  }
}

/**
 * 构造 shells/工具面的全局守卫。
 *
 * guard 由 `tools.guard()` 注册，是进程级全局的：回调里先按 preset 与成员身份过滤，
 * 只处理本 preset 的 teammate；任何内部异常都放行，避免影响其它 preset 的工具调用。
 *
 * @param ctx - preset 行的作用域上下文。
 * @returns ToolGuard。
 */
export function createGuard(ctx) {
  return (exec) => {
    try {
      const agent = exec.agent
      if (agent === undefined) return undefined
      if (presetOf(ctx, agent) !== PRESET_ID) return undefined
      const membership = ctx.subagents.namesOf(agent)
      // 根代理（lead）不受 teammate 限制。
      if (membership.parent === undefined) return undefined
      const agentName = membership.self.split('/').at(-1)
      const cls = classOf(agentName)
      const toolDenial = teammateToolDenial(exec.name, cls)
      if (toolDenial !== undefined) return toolDenial
      if (exec.name !== 'bash' && exec.name !== 'pwsh') return undefined
      // builder（含文档模式）只受任务书写域约束，不做 shell 限制。
      if (cls !== undefined && WRITE_CLASSES.includes(cls)) return undefined
      const args = exec.arguments
      const command = typeof args === 'object' && args !== null
        ? args.command
        : undefined
      const reason = mutationOf(command, cls === 'verifier' ? 'vcs' : 'strict')
      if (reason === undefined) return undefined
      return {
        reason: `${reason}（teammate "${agentName}" 为只读${cls === undefined ? '（未知名 fail-closed）' : `类 ${cls}`}）`,
        info: { name: 'TeamGuardError', code: 'TEAMMATE_SHELL_DENIED' },
      }
    } catch {
      // 身份不可判定时放行；不为了让守卫报错而中断其它 preset 的正常调用。
      return undefined
    }
  }
}

/** 子代理身份尚未进入 resident 表时的预期错误码（等 `agent/status` 重试）。 */
function isUnresolvedIdentity(error) {
  return typeof error === 'object' && error !== null
    && error.name === 'SubagentError' && error.code === 'UNAUTHORIZED'
}

/**
 * 为 preset 作用域内的子代理安装类级写权限限制与命令守卫。
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx - preset 行的作用域上下文。
 */
export function apply(ctx) {
  /** 已判定过的 Agent（根或可写类只记一次，避免每个状态边都重算）。 */
  const decided = new WeakSet()

  /**
   * @param agent - 待判定的 Agent。
   * @param retryable - true 表示来自 agent/status 的可重试路径（限制失败只记日志）；
   *   false 表示 created/初始 list 路径（无法收敛时必须抛出，让 spawn/mount 响亮失败）。
   */
  const install = (agent, retryable) => {
    if (decided.has(agent)) return
    // 事件按全进程广播分发；只处理本 preset 的 Agent。
    if (presetOf(ctx, agent) !== PRESET_ID) return
    let membership
    try {
      membership = ctx.subagents.namesOf(agent)
    } catch (error) {
      // 子代理在 agent/created 时还没进 resident 表；等 agent/status 再判定。
      if (isUnresolvedIdentity(error)) return
      throw error
    }
    // 根代理没有创建者（self === "lead"）：不限制。
    if (membership.parent === undefined) {
      decided.add(agent)
      return
    }
    // 直属子代理 self 即实例名；更深的路径取最后一段。
    const agentName = membership.self.split('/').at(-1)
    const cls = classOf(agentName)
    if (cls !== undefined && WRITE_CLASSES.includes(cls)) {
      decided.add(agent)
      return
    }
    // 未知类/未知名字按只读 fail-closed；已知只读类不加额外日志。
    // allow 名单会随当前 DSH 的工具名收敛（只收窄不放开），因此升级改名不会让
    // 只读成员带着全量写工具静默开工；无法收敛时才按路径区分失败方式。
    const applyRestriction = () => {
      const { dropped } = restrictReadOnly(agent, classToolsFor(cls))
      if (dropped.length > 0) {
        ctx.logger.warn(`lead-guard: dropped unregistered read-only tools for "${agentName}": ${dropped.join(', ')}`)
      }
      // 只有 restrict 成功后才标记。
      decided.add(agent)
      if (cls === undefined) {
        ctx.logger.warn(`lead-guard: unknown teammate class for "${agentName}" restricted as read-only (fail-closed)`)
      }
    }
    if (retryable) {
      try {
        applyRestriction()
      } catch (error) {
        ctx.logger.error(`lead-guard: failed to restrict teammate "${agentName}" on agent/status: ${String(error)}`)
      }
    } else {
      applyRestriction()
    }
  }

  for (const agent of ctx.agents.list()) install(agent, false)
  ctx.on('agent/created', ({ agent }) => install(agent, false))
  ctx.on('agent/status', ({ agent }) => install(agent, true))
  // guard 是全局注册；用本插件 effect 绑定生命周期，卸载 preset 时自动移除。
  ctx.effect(() => ctx.tools.guard(createGuard(ctx)))
}
