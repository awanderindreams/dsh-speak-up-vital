// 对外接口：快照、维度注册、契约稳定性
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const 家 = mkdtempSync(join(tmpdir(), 'speakup-api-'))
process.env.DSH_HOME = 家
mkdirSync(join(家, 'self'), { recursive: true })
const 现在 = Date.now()
writeFileSync(join(家, 'self', 'events.jsonl'),
  JSON.stringify({ at: new Date(现在 - 3600e3).toISOString(), what: '测试', scores: { 担心: 5, 快乐: 3 }, status: 'open' }) + '\n', 'utf8')
writeFileSync(join(家, 'energy-state.json'), JSON.stringify({ ts: 现在, bal: 30, rate: 0.3, hoursLeft: 100, state: '闲' }), 'utf8')

const api = await import('../lib/api.mjs')

let 过 = 0
const 报 = (名, ok, 备注) => {
  console.log((ok ? '✓ ' : '✗ ') + 名 + (ok || !备注 ? '' : ' :: ' + 备注))
  if (ok) 过++
  else process.exitCode = 1
}

报('导出了接口版本', typeof api.接口版本 === 'string' && /^\d+\.\d+\.\d+$/.test(api.接口版本), api.接口版本)

const 基 = api.快照(现在)
报('快照字段齐全', ['接口版本', '时间', '能量', '情绪', '主情绪', '醒度', '说话', '欠账', '维度', '摘要']
  .every((k) => k in 基), Object.keys(基).join(','))
报('醒度在 0~100', 基.醒度 >= 0 && 基.醒度 <= 100, String(基.醒度))
报('能量带余额数字', 基.能量.bal === 30, JSON.stringify(基.能量))
报('主情绪是担心', 基.主情绪.名字 === '担心', JSON.stringify(基.主情绪))
报('说话指令不是空的', typeof 基.说话.指令 === 'string' && 基.说话.指令.length > 0, 基.说话.指令)
报('还没注册维度时列表为空', Array.isArray(基.维度) && 基.维度.length === 0)
报('摘要里不带 undefined', !String(基.摘要).includes('undefined') && String(基.摘要).includes('余额30'), 基.摘要)

// —— 注册一个正向维度：醒度应该往上走 ——
const 撤 = api.注册维度({ 名称: '精神', 权重: 1, 取值: () => 6 })
const 上 = api.快照(现在)
报('注册维度后醒度变高', 上.醒度 > 基.醒度, `${基.醒度} → ${上.醒度}`)
报('维度出现在列表里', 上.维度.some((d) => d.名称 === '精神'), JSON.stringify(上.维度))

const 撤2 = api.注册维度({ 名称: '睡意', 权重: 1, 取值: () => -6 })
const 下 = api.快照(现在)
报('负向维度把醒度拉低', 下.醒度 < 上.醒度, `${上.醒度} → ${下.醒度}`)
撤2()

报('撤销后回到只有精神这一维', api.列维度().length === 1, JSON.stringify(api.列维度()))
撤()
报('全撤掉后醒度回到基线', api.快照(现在).醒度 === 基.醒度, `${api.快照(现在).醒度} vs ${基.醒度}`)

// —— 坏 DLC：抛错、返回 NaN、给超大值 ——
api.注册维度({ 名称: '坏的', 取值: () => { throw new Error('炸了') } })
报('维度函数炸了不连累快照', (() => { try { return api.快照(现在).醒度 === 基.醒度 } catch { return false } })())
api.撤掉维度('坏的')

api.注册维度({ 名称: 'NaN', 取值: () => NaN })
报('维度返回 NaN 被忽略', api.快照(现在).醒度 === 基.醒度)
api.撤掉维度('NaN')

api.注册维度({ 名称: '超大', 权重: 100, 取值: () => 10 })
const 封 = api.快照(现在).醒度
报('维度加成有封顶（不超过 100）', 封 <= 100, String(封))
api.撤掉维度('超大')

报('没名称/没函数会报错', (() => {
  let a = false, b = false
  try { api.注册维度({}) } catch { a = true }
  try { api.注册维度({ 名称: 'x' }) } catch { b = true }
  return a && b
})())

rmSync(家, { recursive: true, force: true })
console.log(`\n对外接口 ${过} 项全过`)
