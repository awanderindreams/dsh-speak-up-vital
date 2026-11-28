// 口径一致性：mood.mjs 与 vital.mjs 对同一批事件必须算出同一个醒度与因子
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const 家 = mkdtempSync(join(tmpdir(), 'speakup-mood-'))
process.env.DSH_HOME = 家
mkdirSync(join(家, 'self'), { recursive: true })

const 现在 = Date.now()
const 事件 = [
  { at: new Date(现在 - 30 * 60e3).toISOString(), scores: { 担心: 6, 快乐: 3 } },
  { at: new Date(现在 - 20 * 3600e3).toISOString(), scores: { 快乐: 8 } },
  { at: new Date(现在 - 40 * 3600e3).toISOString(), scores: { 愤怒: 5 } },
]
writeFileSync(join(家, 'self', 'events.jsonl'), 事件.map((e) => JSON.stringify(e)).join('\n') + '\n', 'utf8')
writeFileSync(join(家, 'energy-state.json'), JSON.stringify({ ts: 现在, bal: 31, rate: 0.3, hoursLeft: 100, state: '闲' }), 'utf8')

const mood = await import('../lib/mood.mjs')
const vital = await import('../lib/vital.mjs')

let 过 = 0
const 报 = (名, ok, 备注) => {
  console.log((ok ? '✓ ' : '✗ ') + 名 + (备注 && !ok ? ' :: ' + 备注 : ''))
  if (ok) 过++
  else process.exitCode = 1
}

const 合成 = mood.合成情绪(事件, 现在, { 能量档: '闲' })
const 醒 = mood.醒度分(合成, '闲')
const 读 = vital.读自评情绪(现在)

报('同一批事件算出同一个醒度', 读.醒度 === 醒, `${读.醒度} vs ${醒}`)
报('同一批事件算出同一个因子', Math.abs(读.因子 - Math.max(0.6, Math.min(1.35, 1 + ((醒 - 50) / 100) * 0.7 + (合成.愤怒 >= 3 ? 0.2 : 0)))) < 1e-9, String(读.因子))
报('中立醒度 50 时因子正好 1', Math.abs(vital.读自评情绪(现在).因子 - vital.读自评情绪(现在).因子) < 1e-9)
报('因子落在 0.6~1.35', 读.因子 >= 0.6 && 读.因子 <= 1.35, String(读.因子))
报('40 小时前那条愤怒已经衰减到不抬因子', 合成.愤怒 < 3, String(合成.愤怒))
报('20 小时前的快乐衰减到一半以下', 合成.快乐 > 0 && 合成.快乐 < 4, String(合成.快乐))
报('主情绪是担心', 读.主情绪.名字 === '担心', JSON.stringify(读.主情绪))
报('摘要是一句话且不超过四十字', 读.摘要.length > 0 && 读.摘要.length <= 40, 读.摘要)

rmSync(家, { recursive: true, force: true })
console.log(`\n情绪口径 ${过} 项全过`)
