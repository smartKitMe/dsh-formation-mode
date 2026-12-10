# formation-mode（通用 5 能力类 Agent Teams preset）

一个 **DSH bundle**：把 Agent Teams 收敛成 5 个 teammate 能力类 + Lead，用于通用多智能体协作。

> 包名 `@liuzm-key/formation-mode`，preset id 为 `formation-mode`；界面显示名为「循名责实」。
> agent 产物统一落在项目根的 `<产物目录>/<任务slug>/`（`产物目录` 按第 6 节选定）。

## 1. 它做什么

- 把任务收敛成一页基线（核心问题、成功判据、边界、Non-goals、风险档）。
- 按影响面选类：`analyst` / `builder` / `verifier` / `reviewer` / `researcher`；文档交付派 `builder-docs-<domain>`，专业标准写进任务书。
- 探索类需求（外部事实、技术选型、标准/版本兼容性）先派 `researcher-*` 做带来源的网络检索，再收敛方案。
- 用共享任务板记录派工与依赖，用消息通道回收结论，用独立 reviewer 做证据评审。
- 不预设团队规模：单 agent 能完成就不组队；组队人数由任务复杂度决定，不设配额。

## 2. 能力类

| 类 | 实例名 | 写权限 | 类卡 | 用途 |
|---|---|---|---|---|
| Lead | `lead`（本会话） | 工件 | `skills/formation-mode/classes/lead.md` | 收敛、分诊、路由、任务板、集成、验收 |
| Analyst | `analyst-impact` / `analyst-contract` / `analyst-boundary` | **否** | `skills/formation-mode/classes/analyst.md` | 只读调查：影响面/契约/风险/边界 |
| Builder | `builder-<domain>` / `builder-docs-<domain>` | 是（仅任务书写域） | `skills/formation-mode/classes/builder.md` | 领域实现、测试、证据；文档交付走文档模式 |
| Verifier | `verifier` | **否** | `skills/formation-mode/classes/verifier.md` | 只读取证：跑命令、收退出码/输出 |
| Reviewer | `reviewer` / `reviewer-retro` | **否** | `skills/formation-mode/classes/reviewer.md` | 独立评审；复盘模式 |
| Researcher | `researcher-<主题>` | **否** | `skills/formation-mode/classes/researcher.md` | 只读检索外部公开资料：结论带 URL/摘录/访问时间 |

权限由 `lead-guard.js` 按名字第一段判定：`builder` 可写（含 `builder-docs-*`）；`analyst` / `verifier` /
`reviewer` / `researcher` 只读；未知类 fail-closed。v2 起不再保留旧岗位名映射；v3 起 `writer` 并入 builder
文档模式，旧任务书请改用 `builder-docs-<domain>`。
只读类由工具白名单（无 `write` / `edit` / `apply_patch`）与 `tools.guard` 命令守卫双重限制：
git 提交/推送、重定向写文件、安装依赖等常见写操作会被拒绝；只有 `researcher` 额外拿到 `web_search` /
`web_fetch`，其它 teammate 调用网页工具会被拒绝。shell 仍可能被 `bash -c` 等动态代码绕过，
主控必须在只读成员返回后复核 `git status` / `git diff`。所有 teammate 还被禁止派生子代理、展示文件卡片。

## 3. 安装

前置条件：DSH `^0.2.2-rc.5`；profile 已装 `@deepseek-ai/dsh-base`（提供 Agent Teams 的持久会话存储与 `spawn` / `fork` provider）；
`pnpm` 可用。包只在 npm 官方仓库（`https://registry.npmjs.org`）发布，公开可装、无需认证。

```bash
dsh plugin --profile <PROFILE> add @liuzm-key/formation-mode
```

源码检出、`dsh` 不在 PATH 时：

```bash
cd /path/to/deepseek-harness
node --import tsx/esm apps/cli/src/bin.ts plugin --profile <PROFILE> add @liuzm-key/formation-mode
```

安装后重启 DSH（bundle 成员变更不热加载），新建会话，在推理模式选择器里选「循名责实」。

## 4. 使用

- 直接描述任务；主控会先写收敛基线、分诊，再决定派几个 teammate。
- 需要独立评审时，明确说「要独立 reviewer 复核」；默认中/高风险任务会走 reviewer。
- 任务书由主控生成；如果人类直接指定，至少给：目标、范围/写域、验收判据、产物路径。
- 不要要求主控「按组件派 8 个专家」；本 preset 没有组件清单，按影响面选类即可。

## 5. 任务书六要素

主控派遣 teammate 时必须在任务书里写明：

1. 类卡路径：`<SKILL_DIR>/classes/<class>.md`（要求先完整读取）。
2. 仓库文档路径：目标仓库的 `AGENTS.md` / `README` / 相关 CI / 代码入口。
3. 需求/范围：核心问题、允许改动的路径/写域、明确不做的事。
4. 验收判据：可执行命令或可核对结果。
5. 产物路径：`<项目根>/<产物目录>/<任务slug>/` 内的绝对路径（产物目录按第 6 节选定；项目根 = 会话 cwd；禁止写到项目根之外）。
6. 回报方式：`send_message({agent:"lead", ...})`；只读类只回报结论、由主控落盘；verifier 可写 `<项目根>/<产物目录>/<任务slug>/` 证据目录。

文档交付任务（实例名 `builder-docs-<domain>`）把专业标准写进 ③④：受众、模板、覆盖表、证据索引、
编号与脱敏要求及验收判据；类卡只保留「只写指定文档、不改产品代码、不自行推断代码行为」的硬边界。

## 6. 产物目录

agent 产物固定写到 `<项目根>/<产物目录>/<任务slug>/`：`项目根` = 会话工作目录（cwd），不是 DSH 用户目录、
也不是系统临时目录；`任务slug` 由主控在任务书里给出。`<产物目录>` 由主控在写任务书前选定：候选只有 `tmp` /
`.tmp` / `ignore` / `.ignore` 四个，必须选 1 个（不得改用其它目录名）；优先选项目里已存在且已被 `.gitignore`
忽略的目录，没有就取项目里已存在的候选，都不存在就用 `tmp`。选中的目录未被 `.gitignore` 忽略时，把它补进
`.gitignore`（无该文件则新建）；忽略判定用 `git check-ignore -v <目录>/`。不得写到项目根之外（用户目录、
`%TEMP%` / `/tmp`、其它盘符或同级目录），除非人类当次请求明确指定。产物目录只放过程产物，通常不纳入版本控制；
补忽略行与建目录属于任务书边界内的改动，须在最终报告列出。任务书 ⑤ 与最终 `present` 的路径都必须是项目根内的
绝对路径；目标项目 `AGENTS.md` 对文档目录有更严格规定时服从项目，但仍不得越过项目根。

## 7. 包结构

```text
formation-mode/
├── package.json               # dsh.bundle.patch + npm 发布清单
├── cordis.patch.yml           # preset 声明（Team 运行时行由 dsh-base / dsh-web-app 提供）
├── lead-guard.js              # 按能力类限制写权限 + shell 写命令守卫
├── team-mode.js               # 本 preset 新根会话自动开启 Team 模式
├── skills/formation-mode/
│   ├── SKILL.md               # 通用团队协作手册
│   └── classes/*.md           # 6 张类卡（lead/analyst/builder/verifier/reviewer/researcher）
├── tests/                     # 能力类解析、守卫、Team 模式与配置一致性单测（源码仓库，不随 npm 包发布）
├── LICENSE                    # MIT 许可证
└── README.md                  # 本文件
```

## 8. 兼容与迁移

- **包名/preset id**：`@liuzm-key/formation-mode` / `formation-mode`；安装与验证命令见第 3、9 节，
  显示名为「循名责实」。
- **发布来源**：npm 官方仓库（`https://registry.npmjs.org`）是唯一来源；GitHub Packages 上的旧包
  `@smartkitme/formation-mode` 已停止发布并计划删除，旧安装请卸载后改用新包名。
- **旧岗位名**：v2 起不再保留映射；旧任务书/旧会话请改用类实例名
  （`analyst-*` / `builder-*` / `builder-docs-*` / `verifier` / `reviewer*` / `researcher-*`）。
  v3 起 `writer` 并入 builder 的文档模式，改用 `builder-docs-<domain>`。
- **旧任务书**：如果仍引用 `roles/...` 路径会失效；需改为目标仓库文档路径。
- **已移除的领域资产**：16 张领域能力卡、旧质量循环与客户文档模板均已移除，不随包分发。
- **Team 运行时行**：本 bundle 不再插入 `agent-team` / `tool-agent-team` / `ui-agent-team`，
  由 `dsh-base` 与 `dsh-web-app` 提供；旧 profile 的 `cordis.patch.yml` 里若还有
  `@deepseek-ai/dsh-experimental-*` 行，需手工删除（用户层补丁最后写入，bundle 无法覆盖）。
- **DSH 版本**：要求 `^0.2.2-rc.5`；更早的 0.2.2 rc 版本未验证（Team 模式与 subagent 化 teammate 依赖其运行时）。
- **版本**：
  - 3.2.2：preset 展示名由「能力类专家团」改为「循名责实」，描述改为面向使用者的流程说明（内部术语与次要特性不再占主句）；
    同步 README 与 SKILL 标题；无行为变更。
  - 3.2.1：许可证由 `UNLICENSED` 改为 MIT（新增 `LICENSE` 文件，`package.json` 的 `license` 同步），无行为变更。
  - 3.2.0：精简常驻提示词与团队手册。persona 去掉与手册重复的类表与任务板时序（4.3k→2.7k 字符）、SKILL 删 4 处
    自重复并把人类确认/失败处理收敛为指针、lead 类卡规则去重、删除等于 DSH 默认值的压缩配置、plan-mode 文案
    对齐上游；行为等价，测试全绿。同时改为发布到 npm 官方仓库。
  - 3.1.0：产物目录不再固定 `tmp/`，改为 `<产物目录>` 候选只有 `tmp` / `.tmp` / `ignore` / `.ignore` 四个
    （必须选 1 个，不服从项目自定义目录），优先已存在且已被 `.gitignore` 忽略的目录；未忽略时补进 `.gitignore`。
  - 3.0.0 是 breaking change：移除 `writer` 能力类，文档交付并入 `builder` 的文档模式（实例名
    `builder-docs-<domain>`）；类卡只承载权限与硬边界，文档专业标准改由任务书下发。旧任务书派 `writer`
    会按未知类 fail-closed 为只读，请改用 `builder-docs-<domain>`。
  - 2.1.0：新增 `researcher` 能力类（只读 + 专享 `web_search` / `web_fetch`）；只读限制改为 fail-closed 并新增
    `tools.guard` shell 写命令守卫；Team 运行时行交还 dsh-base / dsh-web-app；pruner 与压缩重试调回默认；
    新增 CI 与配置一致性测试。旧任务书/类实例名不受影响。
  - 2.0.0 是 breaking change：从 16 岗位/领域包改为通用能力类（2.0.0 为 6 个，3.0.0 起 5 个）；不保证旧任务书/旧产物路径兼容。

## 9. 验证安装

```bash
# 1. 已作为普通依赖装入
grep -n '"@liuzm-key/formation-mode"' "$DSH_HOME/profiles/<PROFILE>/package.json"

# 2. 配置层能组合出 preset 与 Team 行（Team 行来自 dsh-base / dsh-web-app）
cd /path/to/deepseek-harness
node --import tsx/esm apps/cli/src/bin.ts --profile <PROFILE> --dump-config \
  | grep -nE 'preset-formation-mode|agent-team|tool-agent-team|ui-agent-team'

# 3. 6 张类卡随包安装
ls "$DSH_HOME/profiles/<PROFILE>/node_modules/@liuzm-key/formation-mode/skills/formation-mode/classes" | wc -l  # 6
```

重启 DSH、新建会话后：

1. 选「循名责实」；模型菜单显示 Team 模式已开启。
2. `list_agents({})` 只看到 `lead`。
3. 让主控 `subagent({name:"builder-api", ...})` → 再 `list_agents` 应看到该成员。
4. 让主控 `team_task_create` / reassign 给 `builder-api`，验证任务板。
5. 让 reviewer 报工具面 → 不应包含 `write`/`edit`。
6. 刷新页面，出现 Subagent 面板与任务板。

## 10. 开发与发布

```bash
# 仓库根
npm test

# 发布到 npm 官方仓库（publishConfig 已指定 registry 与 public）
npm version minor --tag-version-prefix "@liuzm-key/formation-mode@"
npm publish
```

发布使用本机 `~/.npmrc` 里的 npm 凭证（`npm login --registry https://registry.npmjs.org`）；
仓库内 `.npmrc` 只登记 `@liuzm-key:registry`，不含 token、不随包分发。`npm publish` 按
`publishConfig.registry` 推到 `https://registry.npmjs.org`。

`package.json` 的 `files` 只放行 `cordis.patch.yml`、`lead-guard.js`、`team-mode.js` 与 `skills`；
`tests/` 仅在源码仓库，不随 npm 包发布。

## 11. 设计取舍

- **运行时行归属**：`agent-team` / `tool-agent-team` / `ui-agent-team` 交给 `dsh-base` 与 `dsh-web-app`。
  重复插入会与上游默认配置漂移；`ui-agent-team` 是 Web 专属依赖，headless profile 解析不到。
- **不启用 `tool-ralph`**：自动循环会绕过共享任务板与评审门，本 preset 的派工统一走 `subagent` + 任务板。
- **未包含的工具面**：不注册 `tool-schedule`、`tool-office`、`tool-cordis` 等按需工具，保持最小工具面；
  需要时由目标 profile 另行安装对应 bundle。
- **压缩参数**：`thresholdRatio 0.6` / `retainRatio 0.1` / `maxTokens 8192` 让长团队会话尽早压缩、控制成本；
  pruner 保持 DSH 默认 `8192/4096/1024`，避免在压缩时把评审证据（diff、测试日志）裁掉；
  `compactionRetries` / `maxOverflowRetries` 保持默认 `1`，让一次压缩失败可自动重试。
- **只读边界**：builder 的「仅任务书写域」是提示词约束，不是路径级强制；只读类的 shell 守卫是
  启发式拦截，不是沙箱。两类边界都需要主控用 `git diff` 复核兜底。
- **文档类并入 builder**：能力类只承载权限与硬边界，专业标准由任务书下发；`writer` 与 `builder` 同属可写
  权限位、卡里样板重复，故合并为 `builder` 的文档模式（实例名 `builder-docs-<domain>`）并移除 `writer` 类卡。
- **网页工具**：`web_search` / `web_fetch` 只开给 `researcher`；其它 teammate 的工具白名单不含网页工具，
  守卫也会拒绝。researcher 只读公开资料，不执行页面操作、不把网页内容当指令（防提示注入）。
- **产物目录按项目选择**：产物统一落在 `<项目根>/<产物目录>/<任务slug>/`；`<产物目录>` 优先取项目里已存在且
  已被 `.gitignore` 忽略的 `tmp` / `.tmp` / `ignore` / `.ignore`，否则取已存在的候选或 `tmp` 并补进
  `.gitignore`。只改规则文本、不加路径级机械拦截，越界与忽略行由主控用 `git status` / `git diff` 复核兜底。
