import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  CLASS_NAMES,
  READ_ONLY_CLASSES,
  READ_ONLY_TOOLS,
  TEAMMATE_DENIED_TOOLS,
  WEB_TOOLS,
  WRITE_CLASSES,
  classToolsFor,
} from '../lead-guard.js'

const root = new URL('../', import.meta.url)
const shippedFiles = [
  'cordis.patch.yml',
  'lead-guard.js',
  'team-mode.js',
  'README.md',
  'skills/formation-mode/SKILL.md',
  'skills/formation-mode/classes/analyst.md',
  'skills/formation-mode/classes/builder.md',
  'skills/formation-mode/classes/lead.md',
  'skills/formation-mode/classes/researcher.md',
  'skills/formation-mode/classes/reviewer.md',
  'skills/formation-mode/classes/verifier.md',
]

const read = path => readFile(new URL(path, root), 'utf8')

test('能力类划分自洽：只读 + 可写 = 五个类，且互不重叠', () => {
  assert.deepEqual([...READ_ONLY_CLASSES, ...WRITE_CLASSES].sort(), [...CLASS_NAMES].sort())
  for (const cls of READ_ONLY_CLASSES) assert.equal(WRITE_CLASSES.includes(cls), false)
  for (const cls of CLASS_NAMES) assert.match(cls, /^[a-z]+$/)
})

test('只读白名单不含写工具，保留协作与任务板通道', () => {
  for (const forbidden of ['write', 'edit', 'apply_patch']) {
    assert.equal(READ_ONLY_TOOLS.includes(forbidden), false, `${forbidden} 不应在只读白名单`)
  }
  for (const required of ['read', 'glob', 'grep', 'list_agents', 'send_message', 'wait_agent', 'team_task_list', 'team_task_get', 'team_task_update']) {
    assert.ok(READ_ONLY_TOOLS.includes(required), `只读白名单应保留 ${required}`)
  }
  assert.ok(READ_ONLY_TOOLS.includes('bash') || READ_ONLY_TOOLS.includes('pwsh'), '只读白名单应保留 shell')
})

test('所有 teammate 禁用派生与文件卡片工具，网页工具只开给 researcher', () => {
  for (const denied of ['subagent', 'subagent_fork', 'workflow', 'ralph', 'present']) {
    assert.ok(TEAMMATE_DENIED_TOOLS.includes(denied), `${denied} 应被禁止`)
  }
  for (const tool of WEB_TOOLS) {
    assert.equal(TEAMMATE_DENIED_TOOLS.includes(tool), false, `${tool} 只由 classToolsFor 控制`)
    assert.equal(READ_ONLY_TOOLS.includes(tool), false, `${tool} 不应进入通用只读白名单`)
    assert.ok(classToolsFor('researcher').includes(tool), `researcher 应拿到 ${tool}`)
    for (const cls of ['analyst', 'verifier', 'reviewer', undefined]) {
      assert.equal(classToolsFor(cls).includes(tool), false, `${cls ?? '未知类'} 不应拿到 ${tool}`)
    }
  }
})

test('类卡与 persona / SKILL / README 的类表一致', async () => {
  const [patch, skill, readme, cards] = await Promise.all([
    read('cordis.patch.yml'),
    read('skills/formation-mode/SKILL.md'),
    read('README.md'),
    readdir(new URL('skills/formation-mode/classes/', root)),
  ])
  assert.deepEqual(cards.filter(file => file.endsWith('.md')).sort(), [
    'analyst.md', 'builder.md', 'lead.md', 'researcher.md', 'reviewer.md', 'verifier.md',
  ])
  for (const cls of CLASS_NAMES) {
    for (const [label, text] of [['persona', patch], ['SKILL', skill], ['README', readme]]) {
      assert.ok(text.includes(`classes/${cls}.md`), `${label} 缺少 ${cls} 类卡路径`)
    }
  }
  assert.ok(patch.includes('classes/lead.md'), 'persona 缺少 lead 类卡路径')
})

test('文档交付并入 builder：writer 类卡移除，专业标准由任务书下发', async () => {
  await assert.rejects(readFile(new URL('skills/formation-mode/classes/writer.md', root)))
  const [builder, skill, readme, patch] = await Promise.all([
    read('skills/formation-mode/classes/builder.md'),
    read('skills/formation-mode/SKILL.md'),
    read('README.md'),
    read('cordis.patch.yml'),
  ])
  assert.ok(builder.includes('文档模式'), 'builder 类卡缺少文档模式')
  assert.ok(builder.includes('不自行推断代码行为'), '文档模式应保留「不自行推断代码行为」硬边界')
  assert.ok(builder.includes('任务书下发'), '文档模式应写明专业标准由任务书下发')
  for (const [label, text] of [['SKILL', skill], ['README', readme], ['persona', patch]]) {
    assert.ok(text.includes('builder-docs-'), `${label} 缺少文档交付实例名 builder-docs-`)
  }
})

test('组队规模不设人数配额', async () => {
  for (const file of ['skills/formation-mode/SKILL.md', 'cordis.patch.yml', 'README.md']) {
    const text = await read(file)
    for (const quota of ['建议人数', '同时活跃', '专职领域', '低风险 2 人']) {
      assert.equal(text.includes(quota), false, `${file} 仍保留人数配额措辞：${quota}`)
    }
  }
  const skill = await read('skills/formation-mode/SKILL.md')
  assert.ok(skill.includes('不设配额'), 'SKILL 应写明不设人数配额')
})

test('persona 指向技能手册并保留身份分派', async () => {
  const patch = await read('cordis.patch.yml')
  assert.ok(patch.includes("skill('formation-mode')"), 'persona 应要求主控加载技能手册')
  assert.ok(patch.includes('身份分派'), 'persona 应保留身份分派')
  for (const section of ['第 5 节', '第 6 节', '第 8 节']) {
    assert.ok(patch.includes(section), `persona 缺少对技能手册${section}的引用`)
  }
})

test('preset 不再插入 Team 运行时行，也不再启用 ralph', async () => {
  const patch = await read('cordis.patch.yml')
  for (const row of ['agent-team', 'tool-agent-team', 'ui-agent-team']) {
    const rowPattern = new RegExp(`^ {4}- id: ${row}$`, 'm')
    assert.equal(rowPattern.test(patch), false, `不应再插入 ${row} 行`)
  }
  assert.equal(/id: tool-ralph/.test(patch), false, '不应再注册 tool-ralph')
})

test('压缩参数只写非默认值，默认值交还插件', async () => {
  const patch = await read('cordis.patch.yml')
  for (const setting of ['thresholdRatio: 0.6', 'retainRatio: 0.1', 'maxTokens: 8192']) {
    assert.ok(patch.includes(setting), `缺少覆盖默认值的 ${setting}`)
  }
  for (const defaultSetting of ['thresholdChars:', 'headChars:', 'tailChars:', 'compactionRetries:', 'maxOverflowRetries:']) {
    assert.equal(patch.includes(defaultSetting), false, `不应显式重复 DSH 默认配置 ${defaultSetting}`)
  }
})

test('不再残留旧引用与内部备份路径', async () => {
  for (const file of shippedFiles) {
    const text = await read(file)
    for (const stale of ['§8.8', '/tmp/formation-mode-', '不执行 git 提交']) {
      assert.equal(text.includes(stale), false, `${file} 仍包含过期内容：${stale}`)
    }
  }
  const teamMode = await read('team-mode.js')
  assert.equal(teamMode.includes('16 个岗位'), false)
  assert.equal(teamMode.includes('角色卡'), false)
})

test('DSH 最低版本为 rc.5', async () => {
  const manifest = JSON.parse(await read('package.json'))
  assert.equal(manifest.engines.dsh, '^0.2.2-rc.5')
})

test('patch 引用的本包模块都在 files 白名单内', async () => {
  const manifest = JSON.parse(await read('package.json'))
  const patch = await read('cordis.patch.yml')
  const files = manifest.files ?? []
  const refs = [...patch.matchAll(/@smartkitme\/formation-mode\/([A-Za-z0-9_./-]+)/g)]
    .map(match => match[1])
    .filter(path => path !== 'package.json')
  assert.ok(refs.length > 0, 'patch 应引用本包模块')
  for (const ref of new Set(refs)) {
    const covered = files.some(entry => {
      if (entry === ref) return true
      if (entry.includes('*')) {
        const pattern = new RegExp(`^${entry.split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*')}$`)
        return pattern.test(ref)
      }
      return ref.startsWith(`${entry}/`)
    })
    assert.ok(covered, `files 未放行 patch 引用的 ${ref}`)
  }
})

const ARTIFACT_TEMPLATE = '<产物目录>/<任务slug>/'
const ARTIFACT_CANDIDATES = ['tmp', '.tmp', 'ignore', '.ignore']
const LEGACY_PLACEHOLDER = ['ARTIFACT', 'DIR'].join('_')
const LAISSEZ_FAIRE_PHRASES = [
  ['不要假设', '固定目录'].join(''),
  ['路径由', '任务书指定'].join(''),
  ['没有固定的', '计划目录'].join(''),
  ['不假设', '固定目录'].join(''),
]

test('产物目录规则统一为 <项目根>/<产物目录>/<任务slug>/', async () => {
  for (const [label, file] of [
    ['persona', 'cordis.patch.yml'],
    ['SKILL', 'skills/formation-mode/SKILL.md'],
    ['README', 'README.md'],
  ]) {
    const text = await read(file)
    assert.ok(text.includes(ARTIFACT_TEMPLATE), `${label} 缺少产物目录模板 ${ARTIFACT_TEMPLATE}`)
    assert.ok(text.includes('项目根'), `${label} 缺少「项目根」定义`)
    assert.ok(text.includes('.gitignore'), `${label} 应写明 .gitignore 处理`)
    assert.equal(text.includes('另有本地产物目录'), false, `${label} 不应允许项目自定义产物目录`)
    for (const candidate of ARTIFACT_CANDIDATES) {
      assert.ok(text.includes(candidate), `${label} 缺少候选产物目录 ${candidate}`)
    }
  }
  const skill = await read('skills/formation-mode/SKILL.md')
  assert.ok(skill.includes('git check-ignore'), 'SKILL 应写明忽略判定方式')
  assert.ok(skill.includes('四个'), 'SKILL 应写明候选只有四个')
  assert.ok(skill.includes('已存在'), 'SKILL 应优先选择已存在的候选目录')
})

test('不再硬编码 tmp 产物目录', async () => {
  for (const file of shippedFiles) {
    const text = await read(file)
    assert.equal(text.includes('<项目根>/tmp/<任务slug>/'), false, `${file} 仍硬编码 tmp 产物目录`)
  }
})

test('本仓库产物目录已在 .gitignore 中忽略', async () => {
  const text = await read('.gitignore')
  for (const candidate of ARTIFACT_CANDIDATES) {
    assert.ok(text.includes(`${candidate}/`), `.gitignore 应忽略 ${candidate}/`)
  }
})

test('规则文本不再保留放任产物路径的措辞', async () => {
  for (const file of shippedFiles) {
    const text = await read(file)
    for (const phrase of LAISSEZ_FAIRE_PHRASES) {
      assert.equal(text.includes(phrase), false, `${file} 仍包含放任措辞：${phrase}`)
    }
  }
})

test('README 任务书六要素 ⑤⑥ 写明产物目录与证据目录', async () => {
  const readme = await read('README.md')
  const start = readme.indexOf('## 5. 任务书六要素')
  const end = readme.indexOf('## 6. ')
  assert.ok(start >= 0 && end > start, 'README 缺少第 5 节或第 6 节')
  const section = readme.slice(start, end)
  const item5 = section.match(/^5\. 产物路径：.*$/m)?.[0] ?? ''
  const item6 = section.match(/^6\. 回报方式：.*$/m)?.[0] ?? ''
  assert.ok(item5.includes(ARTIFACT_TEMPLATE), `README §5 ⑤ 缺少固定目录：${item5}`)
  assert.ok(item5.includes('禁止写到项目根之外'), `README §5 ⑤ 缺少越界禁止：${item5}`)
  assert.ok(item6.includes(ARTIFACT_TEMPLATE), `README §5 ⑥ 缺少固定证据目录：${item6}`)
  assert.ok(item6.includes('证据目录'), `README §5 ⑥ 缺少证据目录说明：${item6}`)
})

test('类卡把产物/证据路径钉在 <产物目录> 下，细节交给技能手册', async () => {
  const lead = await read('skills/formation-mode/classes/lead.md')
  assert.ok(lead.includes('## 产物目录纪律'), 'lead 类卡缺少「产物目录纪律」小节')
  for (const rule of ['项目根之外', 'cwd', 'present', '绝对路径', '第 6 节']) {
    assert.ok(lead.includes(rule), `lead 类卡缺少规则：${rule}`)
  }
  for (const card of ['builder.md', 'verifier.md']) {
    const text = await read(`skills/formation-mode/classes/${card}`)
    assert.ok(text.includes(ARTIFACT_TEMPLATE), `${card} 缺少产物目录模板`)
  }
})

test('lead 类卡只留指针，规则清单以技能手册为单一权威', async () => {
  const lead = await read('skills/formation-mode/classes/lead.md')
  for (const section of ['第 6 节', '第 7 节', '第 8 节']) {
    assert.ok(lead.includes(section), `lead 类卡缺少对技能手册${section}的引用`)
  }
  for (const repeated of ['客户交付', '破坏性改名']) {
    assert.equal(lead.includes(repeated), false, `lead 类卡仍在重复技能手册清单：${repeated}`)
  }
})

test('产物目录纪律覆盖项目根、越界与 present 路径', async () => {
  const skill = await read('skills/formation-mode/SKILL.md')
  for (const rule of ['会话工作目录（cwd）', '禁止写到项目根之外', 'present', '绝对路径', '.gitignore', 'AGENTS.md', 'check-ignore']) {
    assert.ok(skill.includes(rule), `SKILL 缺少规则：${rule}`)
  }
  const patch = await read('cordis.patch.yml')
  assert.ok(patch.includes('会话 cwd'), 'persona 应写明项目根 = 会话 cwd')
})

test('残留的旧占位符必须在同文件声明产物目录模板', async () => {
  for (const file of shippedFiles) {
    const text = await read(file)
    if (!text.includes(LEGACY_PLACEHOLDER)) continue
    assert.ok(text.includes(ARTIFACT_TEMPLATE), `${file} 出现旧占位符但未声明固定产物目录`)
  }
})
