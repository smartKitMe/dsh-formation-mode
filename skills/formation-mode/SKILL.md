---
name: formation-mode
description: >-
  Generic 6-class Agent Teams preset: a Lead plus analyst / builder / verifier / reviewer / writer / researcher.
  Use when a task benefits from convergent, independently verified multi-agent work; exploratory requests can
  use researcher for web research with URL-level evidence. This skill contains
  no project domain knowledge: components, commands, contracts, paths and quality gates come from the
  target repository's AGENTS.md / README / CI / code and from the task brief.
---

# 能力类专家团（通用）

本技能是**通用团队协作手册**，不含任何项目领域知识。组件清单、构建命令、契约、目录约定、质量门禁
一律以目标仓库的 `AGENTS.md` / `README` / CI / 代码为准；本文件只规定“怎么组队、怎么派工、怎么验收”。

## 0. 适用与规模

先用最轻的方案：单 agent 能完成就不组队；需要独立并行、独立验证或独立评审时才组队。

| 风险档 | 典型任务 | 建议人数 |
|---|---|---|
| 低（T0） | 现象明确、单点修复、不改契约 | 2：builder + reviewer；Lead 可兼分析 |
| 中（T1） | 改变用户可见行为、无契约破坏 | 3–4：analyst（可选）+ builder(s) + reviewer |
| 高（T2） | 契约/跨组件/不可逆/高风险 | 4–5：analyst + verifier + builder(s) + reviewer |

同时活跃 teammate **≤5**；更多成员分批/顺序。未匹配到专职领域的实现工作由 `builder` 承接，
不需要为每个组件预置角色。

**探索类需求**（外部事实、技术选型、标准与版本兼容性、生态对比）：先派 `researcher-<主题>` 做网络检索，
拿到带 URL、原文摘录与访问时间的结论后再收敛方案。researcher 只读、不改仓库；外部资料不能替代仓库事实，
冲突时以仓库 `AGENTS.md` / `README` / CI / 代码为准并记录差异。

## 1. 六个 teammate 能力类

| 类 | 实例名 | 写权限 | 类卡 | 用途 |
|---|---|---|---|---|
| Lead | `lead`（本会话） | 工件 | `classes/lead.md` | 收敛、分诊、路由、任务板、集成、验收 |
| Analyst | `analyst-impact` / `analyst-contract` / `analyst-boundary` | **否** | `classes/analyst.md` | 只读调查：影响面/契约/风险/边界 |
| Builder | `builder-<domain>` | 是（仅任务书写域） | `classes/builder.md` | 领域实现、测试、证据 |
| Verifier | `verifier` | **否** | `classes/verifier.md` | 只读取证：跑命令、收退出码/输出 |
| Reviewer | `reviewer` / `reviewer-retro` | **否** | `classes/reviewer.md` | 独立评审；复盘模式 |
| Writer | `writer` | 是（仅任务书指定文档） | `classes/writer.md` | 把已核实事实写成文档/报告 |
| Researcher | `researcher-<主题>` | **否** | `classes/researcher.md` | 只读检索外部公开资料：结论带 URL/摘录/访问时间 |

权限由 `lead-guard.js` 按名字第一段判定：`builder` / `writer` 可写；`analyst` / `verifier` / `reviewer` /
`researcher` 只读；未知类 fail-closed。v2 不再保留旧岗位名映射，旧任务书请改用类实例名。
只读类除工具白名单外，还由 `tools.guard` 拦截常见仓库写命令（git 提交/推送、重定向写文件、安装依赖等）；
只有 `researcher` 额外拿到 `web_search` / `web_fetch`，其它 teammate 调用网页工具会被拒绝。
shell 仍可能被 `bash -c` 等动态代码绕过，主控必须在只读成员返回后复核 `git status` / `git diff`。

## 2. 组建与任务板

- 创建：`subagent({name, description, prompt})`（fresh）或 `subagent_fork`（继承已完成轮次），仅主控可调用。
- 名字：小写 kebab-case，建议 `类名-领域`（如 `builder-api`、`reviewer`）；同一创建者下一次性占用、不可复用。
- 顺序：`subagent` → `team_task_create` → **立即** `team_task_update(action:"reassign", owner:"<实例名>", ...)`
  → `send_message({agent:"<实例名>", message:"task id + 开工任务书"})`。
- 依赖：带未完成 `blocked_by` 的任务不得立即 reassign；等前置 `complete` 后再指派并唤醒。
- 等待：`wait_agent` 等自己的下一步输入；任务变更不会唤醒成员，需要对方行动时显式 `send_message`。
- 复用：同一实例的后续任务用 `send_message`；失败重试换名或新开会话，不重用失败名。
- 边界：teammate 不得派生子代理；主控在最终答复前必须等齐必需成员。

## 3. 任务书模板

任务书缺一项即视为派工不合规：

```text
① 类卡路径：<SKILL_DIR>/classes/<class>.md（要求先完整读取）
② 仓库文档路径：AGENTS.md / README / 相关 CI / 代码入口（领域知识唯一来源）
③ 需求/范围：核心问题、允许改动的路径/写域、明确不做的事
④ 验收判据：可执行命令或可核对结果
⑤ 产物路径：<项目根>/tmp/<任务slug>/ 内的绝对路径（项目根 = 会话 cwd；禁止写到项目根之外）
⑥ 回报方式：send_message({agent:"lead", ...})；只读类只回报结论、由主控落盘；verifier 可写 <项目根>/tmp/<任务slug>/ 证据目录
```

范围必须能机械核对（路径/glob）；「相关文件」这类描述不接受。

## 4. 工作流

```text
收敛基线 → 影响面/方案（按需） → 实现 → 独立验证 → 独立评审 → 汇聚交付
```

- **收敛基线**：核心问题一句话、1–3 条成功判据、允许改动的边界、≥3 条 Non-goals、风险档。
  一页以内；超出边界的问题只登记「发散候选」。
- **影响面/方案**：只追踪核心问题因果链；按任务复杂度决定是否派 analyst。外部事实、选型与版本兼容性
  先派 researcher 检索，结论带 URL 与摘录；方案由主控定稿，必要时由 reviewer 评审。
- **实现**：一个面一个 builder 主责；并行写域互斥；最小 diff；真实工具链验证。
- **验证**：builder 自测；高风险或关键结论由 verifier 独立复跑并交原始证据。
- **评审**：reviewer 独立评审，不写代码、不自评；通过才交付。
- **汇聚**：主控核对证据、实际 diff、边界；写最终报告；对结论负责。

## 5. 评审门（证据制，不评分）

reviewer 每轮只回答四件事：

1. **真实性**：结论是否有真实来源（文件:行、命令回显、日志、sha256）；有没有把「未实测」写成「已通过」。
2. **范围**：改动是否 ⊆ 任务书边界；有没有顺手优化、同类隐患、历史债混入。
3. **完整性**：影响链上的消费方是否实测；关键路径/边界条件是否覆盖；0 命中是否有回显。
4. **一致性**：与上游需求/方案/契约是否一致；文档与代码是否漂移。

结论只有 **通过 / 不通过**：

- 阻断发现（编造、关键未测、越界、破坏契约）→ 不通过，列整改项。
- 无阻断发现且证据可核对 → 通过。
- 不要求满分；不要求穷举未受影响部分；越界扩写反而扣分。

reviewer 不改文件；评审记录由主控落盘。被评产物在评审后又被改动，该次评审作废，须重评。

## 6. 产物

产物目录固定为 `<项目根>/tmp/<任务slug>/`：`项目根` = 会话工作目录（cwd），不是 DSH 用户目录、也不是
系统临时目录；`任务slug` 用本次任务的短横线小写名，由主控在任务书 ⑤ 里给出，全员沿用。

```text
<项目根>/tmp/<任务slug>/
├── convergence.md      # 核心问题/成功判据/边界/Non-goals/风险档
├── impact.md           # 影响面/契约/风险分析（可选）
├── change-note.md      # 改动清单、验证命令、风险与回滚
├── test-report.md      # 构建/测试/检查结果（可选）
├── review.md           # reviewer 结论与证据
└── final-report.md     # 主控汇聚
```

- 禁止写到项目根之外：用户目录、系统临时目录（`%TEMP%` / `/tmp`）、其它盘符或同级目录都不允许；
  只有人类在当次请求里明确指出路径时才例外。
- 任务书 ⑤ 与最终 `present` 的路径都必须是项目根内的绝对路径，不要只给相对路径或「临时目录」。
- `tmp/` 只放过程产物，通常不纳入版本控制；preset 不替目标项目创建 `.gitignore`。
- 目标项目 `AGENTS.md` / `README` 对文档目录有更严格规定时服从项目，但仍不得越过项目根。
- 历史任务书里的 `<ARTIFACT_DIR>` 占位符，其值即 `<项目根>/tmp/<任务slug>/`。
- 文件名可以按项目约定调整；目录默认不变，项目有更严格规定时按项目（仍须在项目根内）。

## 7. 人类确认

只有以下情况才打断人类，一次 ≤3 问，附推荐项：

1. 材料歧义：多种解读会改变方案/范围，且代码/文档无法判定。
2. 破坏性/不可逆：删数据、迁移、破坏性改名、破坏对外契约、权限模型变更。
3. 对外承诺：客户交付、合规声明、公开发布、合同/价格。
4. 扩围/降档：超出边界、降低风险档、把非本次范围纳入。
5. 人类资源：账号、环境、审批、业务优先级。
6. 人类显式要求确认。

能用代码、文档、日志、既有约定判断的，自行判断并记录依据；不要用「人类没确认」卡常规流程。

## 8. 失败处理

- `inactive` 只表示当前没有 turn 在执行，**不等于完成**；队员以 error/aborted 收尾时，任务可能挂在
  `in_progress` 且保留 owner，需要主控 reassign/release。
- 冷成员不会自动恢复；需要时 `send_message` 唤醒或新开会话。
- 团队通道不可用：降级为 subagent + 消息协作，在最终答复首行说明降级原因与影响，不得降低验收标准。
- 轮次/预算上限：输出剩余差距与选项，交人类决定；不要自行扩围。

## 9. 红线

- 不编造、不夸大、不把计划写成已实现；结论必须有真实来源。
- 改动集必须 ⊆ 任务书边界；界外问题只登记「发散候选」。
- 不主动提交，除非用户主动授权（推送/PR/打 tag 同理）。
- 修改文件前先 read；先读后改；最小 diff。
- 除 `researcher` 外，teammate 不抓取外部网页；researcher 只读公开资料、不执行页面操作。
  teammate 不展示文件卡片、不自行派生子代理；对外动作经主控。
- 只读类由工具白名单（无 `write`/`edit`/`apply_patch`）与 `tools.guard` shell 守卫双重限制；
  shell 仍可能被 `bash -c` 等动态代码绕过，主控必须复核 `git status` / `git diff`。

## 10. 与项目文档的关系

本 skill **不重复**项目领域知识。领域事实按以下优先级获取：

1. 目标仓库的 `AGENTS.md` / `README` / `docs/` / CI 配置；
2. 代码、配置、测试、日志、部署记录；
3. 任务书明确指定的材料。

探索类需求可由 `researcher` 检索外部公开资料作为补充（标准、版本兼容性、生态事实），
但外部资料不能替代仓库事实：冲突时以仓库为准，并在产物中记录差异与来源。

如果发现项目文档缺失或过时，登记为「文档缺口」并回报主控，由主控决定是否补文档；
不要把领域知识重新写回 preset。
