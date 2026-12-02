/**
 * shield-agent-team 的 Team 模式自启（Cordis 插件，随 preset 装载）。
 *
 * 0.2.2 起 Team 模式是「按根会话保存的选择」：新会话默认关闭，关闭时
 * `team_task_*` 工具与 Team 协作提示都不出现。本模式的派工纪律依赖共享任务板，
 * 因此对本 preset 新建的根会话自动写入 `team/mode = on`（等价于 UI 里打开
 * 「Use Agent Teams」），使 5 个能力类与共享任务板在会话第一步就可用。
 *
 * 行为边界：
 * - 新建根会话（`source === "startup"`、非 subagent）总是开启；
 * - `resume` 的会话若从未保存过 `team/mode` 选择（旧会话，或本插件装载前创建），
 *   也自动开启；人类显式关闭过（存在 `team/mode=false`）的保留关闭；
 * - `clear` / `compact` 保留既有选择，不覆盖。
 * - 只处理本 preset 的会话（事件全进程广播，必须按 preset 过滤）。
 * - 开启失败只记 warn，不阻断会话创建；任务板缺失时主控按技能手册第 8 节降级为
 *   消息协作并在最终答复里说明。
 *
 * @module shield-agent-team/team-mode.js
 */

/** Cordis 插件名。 */
export const name = 'shield-team-mode'

/** 依赖服务：agent 注册表、Team 域服务。 */
export const inject = ['agents', 'agentTeams']

/** 本插件只服务本 preset。 */
const PRESET_ID = 'shield-agent-team'

/**
 * 读取 Agent 所属 preset（优先投影，回退会话头）。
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

/**
 * 会话是否保存过 `team/mode` 选择（无论开或关）。
 * @param {import('@deepseek-ai/dsh-agent').Agent} agent - 待判定 Agent。
 * @returns 存在选择事件时为 true。
 */
function hasSavedChoice(agent) {
  try {
    return agent.session.ownEvents().some(event => event.type === 'team/mode')
  } catch {
    // 读取投影失败时按「无选择」处理，仍尝试开启；失败只 warn。
    return false
  }
}

/**
 * 为本 preset 的根会话开启 Team 模式。
 * @param {import('@deepseek-ai/cordis').Context} ctx - preset 行的作用域上下文。
 */
export function apply(ctx) {
  const ensure = async (agent, source, signal) => {
    if (agent.session.header.origin === 'subagent') return
    if (presetOf(ctx, agent) !== PRESET_ID) return
    if (source !== 'startup') {
      if (source !== 'resume' || hasSavedChoice(agent)) return
    }
    try {
      if (ctx.agentTeams.isEnabled(agent)) return
      await ctx.agentTeams.setEnabled(agent, true, signal)
    } catch (error) {
      ctx.logger.warn(`team-mode: failed to enable Team mode for session "${agent.id}": ${String(error)}`)
    }
  }
  ctx.on('agent/created', ({ agent, source, signal }) => ensure(agent, source, signal))
}
