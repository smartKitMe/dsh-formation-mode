import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import test from 'node:test'

import { READ_ONLY_TOOLS, classOf, isWriteClass } from '../lead-guard.js'

test('类名取名字第一段', () => {
  assert.equal(classOf('analyst-impact'), 'analyst')
  assert.equal(classOf('analyst-contract'), 'analyst')
  assert.equal(classOf('builder-api'), 'builder')
  assert.equal(classOf('builder-web'), 'builder')
  assert.equal(classOf('builder-docs-api'), 'builder')
  assert.equal(classOf('verifier'), 'verifier')
  assert.equal(classOf('reviewer'), 'reviewer')
  assert.equal(classOf('reviewer-retro'), 'reviewer')
  assert.equal(classOf('researcher-standard'), 'researcher')
  assert.equal(classOf('researcher'), 'researcher')
})

test('未知名字不回退为可写', () => {
  assert.equal(classOf('unknown-role'), undefined)
  assert.equal(classOf('lead'), undefined)
  assert.equal(classOf('writer'), undefined)
  assert.equal(isWriteClass('unknown-role'), false)
  assert.equal(isWriteClass('builder-api'), true)
  assert.equal(isWriteClass('builder-docs-api'), true)
  assert.equal(isWriteClass('writer'), false)
  assert.equal(isWriteClass('analyst-impact'), false)
  assert.equal(isWriteClass('researcher-web'), false)
})

test('只读白名单不含写工具', () => {
  for (const forbidden of ['write', 'edit', 'apply_patch']) {
    assert.equal(READ_ONLY_TOOLS.includes(forbidden), false, `${forbidden} 不应在只读白名单`)
  }
})

test('6 张类卡齐全', async () => {
  const dir = new URL('../skills/formation-mode/classes/', import.meta.url)
  const files = (await readdir(dir)).filter(file => file.endsWith('.md')).sort()
  assert.deepEqual(files, ['analyst.md', 'builder.md', 'lead.md', 'researcher.md', 'reviewer.md', 'verifier.md'])

  for (const file of files) {
    const text = await readFile(new URL(file, dir), 'utf8')
    assert.ok(text.trim().length > 0, `${file} 为空`)
  }
})

test('roles 目录已移除', async () => {
  const dir = new URL('../skills/formation-mode/roles/', import.meta.url)
  await assert.rejects(readdir(dir))
})

test('领域资产已移除', async () => {
  const base = new URL('../skills/formation-mode/', import.meta.url)
  await assert.rejects(readdir(new URL('goal-loop.md', base)))
  await assert.rejects(readdir(new URL('templates/', base)))
})
