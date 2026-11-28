// 表达欠账：咽着的那些会不会被正确挑出来
import assert from 'node:assert/strict'
import { 未表达, 欠账行, 欠账概况, 躺了几天, 默认天数 } from '../lib/express.mjs'

const 现在 = Date.UTC(2026, 10, 29, 12, 0, 0)
const 天 = (n) => new Date(现在 - n * 86400e3).toISOString()

let 过 = 0
const 报 = (名, ok, 备注) => {
  console.log((ok ? '✓ ' : '✗ ') + 名 + (ok || !备注 ? '' : ' :: ' + 备注))
  if (ok) 过++
  else process.exitCode = 1
}

报('躺着的天数算得出来', Math.floor(躺了几天({ at: 天(3) }, 现在)) === 3)
报('ts 毫秒也认', Math.floor(躺了几天({ ts: 现在 - 2 * 86400e3 }, 现在)) === 2)
报('时间坏掉返回 null', 躺了几天({ at: 'x' }, 现在) === null && 躺了几天({}, 现在) === null)
报('未来时间不算欠账', 躺了几天({ ts: 现在 + 5 * 86400e3 }, 现在) === null)

const 样本 = [
  { id: 'a1', at: 天(5), what: '安协负责人没对', status: 'open', scores: { 担心: 7 } },
  { id: 'a2', at: 天(3), what: '书还没读', status: 'open', scores: { 欲: 4, 担心: 2 } },
  { id: 'a3', at: 天(4), what: '已经说过的那件', status: 'open', expressedAt: 天(1), scores: { 担心: 9 } },
  { id: 'a4', at: 天(1), what: '昨天才记的', status: 'open', scores: { 担心: 9 } },
  { id: 'a5', at: 天(9), what: '已经了结的', status: 'done', scores: { 担心: 9 } },
]

const 欠 = 未表达(样本, { 现在 })
报('只挑 open 且没说过、且超过两天的', 欠.length === 2 && 欠.map((x) => x.id).join(',') === 'a1,a2', JSON.stringify(欠))
报('最久的排第一', 欠[0].id === 'a1' && 欠[0].天 === 5)
报('主情绪取最高那格', 欠[1].分 === 4)

报('天数可调：一天也算', 未表达(样本, { 现在, 天数: 1 }).length === 3)
报('天数给垃圾值退回默认', (() => {
  const a = 未表达(样本, { 现在, 天数: NaN }).length
  const b = 未表达(样本, { 现在, 天数: 默认天数 }).length
  return a === b
})())
报('事件列表不是数组→空', 未表达(null, { 现在 }).length === 0 && 未表达({}, { 现在 }).length === 0)
报('没有欠账时那句话是空串（不硬凑）', 欠账行([]) === '' && 欠账行(null) === '')

报('那句话带上条数、最久和两件事', (() => {
  const s = 欠账行(欠)
  return s.includes('2 件') && s.includes('5 天') && s.includes('安协负责人没对')
})(), 欠账行(欠))

报('概况结构齐全', (() => {
  const g = 欠账概况(欠)
  return g.条数 === 2 && g.最久 === 5 && g.条目.length === 2 && g.行.length > 0
})())

报('很多条时行不会爆长', (() => {
  const 多 = Array.from({ length: 50 }, (_, i) => ({ id: 'x' + i, at: 天(i + 3), what: '第' + i + '件事', status: 'open', scores: { 担心: 5 } }))
  const s = 欠账行(未表达(多, { 现在 }))
  return s.length <= 90
})(), (() => {
  const 多 = Array.from({ length: 50 }, (_, i) => ({ id: 'x' + i, at: 天(i + 3), what: '第' + i + '件事', status: 'open', scores: { 担心: 5 } }))
  return String(欠账行(未表达(多, { 现在 })).length)
})())

报('单件事名字太长会被截短', (() => {
  const 长 = [{ id: 'z', at: 天(3), what: '很长的一件事'.repeat(20), status: 'open', scores: { 担心: 3 } }]
  const s = 欠账行(未表达(长, { 现在 }))
  return s.length <= 60 && s.includes('…')
})(), (() => {
  const 长 = [{ id: 'z', at: 天(3), what: '很长的一件事'.repeat(20), status: 'open', scores: { 担心: 3 } }]
  return String(欠账行(未表达(长, { 现在 })).length)
})())

console.log(`\n表达欠账 ${过} 项全过`)
