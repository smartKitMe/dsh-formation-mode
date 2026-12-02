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
  'skills/shield-agent-team/SKILL.md',
  'skills/shield-agent-team/classes/analyst.md',
  'skills/shield-agent-team/classes/builder.md',
  'skills/shield-agent-team/classes/lead.md',
  'skills/shield-agent-team/classes/reviewer.md',
  'skills/shield-agent-team/classes/verifier.md',
  'skills/shield-agent-team/classes/writer.md',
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
    read('skills/shield-agent-team/SKILL.md'),
    read('README.md'),
    readdir(new URL('skills/shield-agent-team/classes/', root)),
  ])
  assert.deepEqual(cards.filter(file => file.endsWith('.md')).sort(), [
    'analyst.md', 'builder.md', 'lead.md', 'researcher.md', 'reviewer.md', 'verifier.md', 'writer.md',
  ])
  for (const cls of CLASS_NAMES) {
    for (const [label, text] of [['persona', patch], ['SKILL', skill], ['README', readme]]) {
      assert.ok(text.includes(`classes/${cls}.md`), `${label} 缺少 ${cls} 类卡路径`)
    }
  }
  assert.ok(patch.includes('classes/lead.md'), 'persona 缺少 lead 类卡路径')
})

test('persona 指向技能手册并保留身份分派', async () => {
  const patch = await read('cordis.patch.yml')
  assert.ok(patch.includes("skill('shield-agent-team')"), 'persona 应要求主控加载技能手册')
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

test('压缩参数为评审证据保留余量', async () => {
  const patch = await read('cordis.patch.yml')
  for (const setting of ['thresholdChars: 8192', 'headChars: 4096', 'tailChars: 1024', 'compactionRetries: 1', 'maxOverflowRetries: 1']) {
    assert.ok(patch.includes(setting), `缺少 ${setting}`)
  }
  assert.equal(patch.includes('thresholdChars: 2048'), false)
})

test('不再残留旧引用与内部备份路径', async () => {
  for (const file of shippedFiles) {
    const text = await read(file)
    for (const stale of ['§8.8', '/tmp/shield-agent-team-', '不执行 git 提交']) {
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
  const refs = [...patch.matchAll(/@gitea\/shield-agent-team\/([A-Za-z0-9_./-]+)/g)]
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
