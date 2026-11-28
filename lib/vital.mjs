// vital.mjs —— 生命体征：能量（钱/代谢）、情绪（近 24h 打分）、两者给苏醒概率的因子
// 2026-11-26 从 energy.cjs + host.js 里抽出来，成为插件内脏的一部分：
//   定时器在插件里每 30 分钟刷一次余额，不再依赖外部计划任务 EnergyPulse。
// 文件落盘位置不变（~/.dsh/energy-state.json、~/.dsh/energy-log.jsonl），
// 这样 qq-bot\bridge\energy.cjs 那条命令行还照常能用。
import { readFileSync, writeFileSync, appendFileSync, existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { request } from 'node:https'

import { 合成情绪, 主情绪 as 取主情绪, 醒度分 as 算醒度, 摘要 as 情绪摘要 } from './mood.mjs'
const 目录 = process.env.DSH_HOME || join(homedir(), '.dsh')
const 状态文件 = join(目录, 'energy-state.json')
const 账本文件 = join(目录, 'energy-log.jsonl')
const 凭据文件 = join(目录, '.credentials.yaml')
const 情绪事件文件 = join(目录, 'self', 'events.jsonl')
// 心情挂件（dsh-feiyu-mood）的状态文件。装了就读它，没装就当没有。
const 心情状态文件 = join(目录, 'feiyu-mood', 'state.json')

/** 能量 → 命中线的倍率。危 = 0，这一轮干脆不掷。 */
export const 能量因子表 = { 未知: 1, 正常: 1, 闲: 1.3, 累: 0.6, 饿: 0.3, 危: 0 }
/** 能量 → 情绪倾向（给「我打分」时的偏置，不是替我写分数）。 */
const 偏置表 = {
  未知: { 正: 0, 负: 0 },
  闲: { 正: 1, 负: -1 },
  正常: { 正: 0, 负: 0 },
  累: { 正: -1, 负: 1 },
  饿: { 正: -1, 负: 2 },
  危: { 正: -2, 负: 3 },
}
const 正面词 = ['喜欢', '爱', '快乐', '踏实']
const 负面词 = ['担心', '哀伤', '愤怒', '憎']

function 读key() {
  try {
    const m = readFileSync(凭据文件, 'utf8').match(/sk-[A-Za-z0-9_-]+/)
    return m ? m[0] : ''
  } catch { return '' }
}

/** 拉一次真实余额（10 秒超时，失败返回 null）。 */
export function 拉余额() {
  return new Promise((resolve) => {
    const k = 读key()
    if (!k) return resolve(null)
    let done = false
    const 收 = (v) => { if (!done) { done = true; resolve(v) } }
    try {
      const req = request(
        {
          hostname: 'api.deepseek.com',
          path: '/user/balance',
          method: 'GET',
          headers: { Authorization: 'Bearer ' + k },
          timeout: 10000,
        },
        (res) => {
          let b = ''
          res.on('data', (c) => { b += c })
          res.on('end', () => {
            try {
              const j = JSON.parse(b)
              const v = j && j.balance_infos && j.balance_infos[0] && j.balance_infos[0].total_balance
              收(v == null ? null : Number(v))
            } catch { 收(null) }
          })
        },
      )
      req.on('error', () => 收(null))
      req.on('timeout', () => { req.destroy(); 收(null) })
      req.end()
    } catch { 收(null) }
  })
}

function 读账本() {
  if (!existsSync(账本文件)) return []
  return readFileSync(账本文件, 'utf8').trim().split('\n').filter(Boolean).map((l) => {
    try { return JSON.parse(l) } catch { return null }
  }).filter(Boolean)
}

/** 由余额 + 最近 6 小时的样本算代谢率（元/小时）。 */
function 算代谢(现在, 余额) {
  const 历史 = 读账本().filter((r) => Number.isFinite(r.ts) && Number.isFinite(r.bal))
  const 近 = 历史.filter((r) => 现在 - r.ts <= 6 * 3600e3)
  if (!近.length) return null
  const 最早 = 近[0]
  const 小时 = (现在 - 最早.ts) / 3600e3
  const 花 = 最早.bal - 余额
  if (小时 <= 0.05 || 花 < 0) return null
  return 花 / 小时
}

function 判状态(余额, 速率, 剩余小时) {
  if (余额 < 2 || (剩余小时 !== null && 剩余小时 < 2)) return '危'
  if (余额 < 5) return '饿'
  if (速率 !== null && 速率 > 1.5) return '累'
  if (速率 !== null && 速率 < 0.3 && 剩余小时 !== null && 剩余小时 > 24) return '闲'
  return '正常'
}

/** 刷一次：拉余额、算代谢、判状态、落盘。返回快照（失败也给快照，state = 危）。 */
export async function 刷新能量() {
  const 现在 = Date.now()
  const 余额 = await 拉余额()
  if (余额 == null) {
    // 拉不到余额时**沿用上一次的状态**（只把时间戳刷新），别因为一次网络抖动就把自己封成「危」
    let 旧 = null
    try { 旧 = JSON.parse(readFileSync(状态文件, 'utf8')) } catch {}
    const 还能用 = 旧 && Number.isFinite(旧.ts) && 现在 - 旧.ts <= 180 * 60e3 && 偏置表[旧.state]
    const 快照 = 还能用
      ? { ...旧, ts: 现在, note: '拉不到余额（沿用上次状态）' }
      : { ts: 现在, bal: null, rate: null, hoursLeft: null, state: '未知', note: '还没拿到余额（没填 key 或网络不通）' }
    try { writeFileSync(状态文件, JSON.stringify(快照), 'utf8') } catch {}
    return 快照
  }
  const 速率 = 算代谢(现在, 余额)
  const 剩余小时 = 速率 && 速率 > 0.01 ? 余额 / 速率 : null
  const state = 判状态(余额, 速率, 剩余小时)
  const 快照 = { ts: 现在, bal: 余额, rate: 速率, hoursLeft: 剩余小时, state }
  try {
    writeFileSync(状态文件, JSON.stringify(快照), 'utf8')
    appendFileSync(账本文件, JSON.stringify({ ts: 现在, bal: 余额 }) + '\n', 'utf8')
  } catch {}
  return 快照
}

/** 读落盘的能量状态（超 180 分钟当没读到，因子按 1）。 */
export function 读能量(现在 = Date.now()) {
  try {
    const j = JSON.parse(readFileSync(状态文件, 'utf8'))
    if (!j || !Number.isFinite(j.ts)) return { state: null, 因子: 1, 短语: '没读到能量' }
    const 年龄分钟 = (现在 - j.ts) / 60000
    if (年龄分钟 > 180) return { state: null, 因子: 1, 短语: `能量数据过期 ${Math.round(年龄分钟)} 分钟，按 1 算` }
    const state = String(j.state || '')
    const 因子 = 能量因子表[state] === undefined ? 1 : 能量因子表[state]
    const 钱 = Number.isFinite(j.bal) ? `，剩 ${j.bal.toFixed(2)} 元` : ''
    // bal / rate / hoursLeft 一并给出：页面和 /vital 直接显示，不用再解析短语
    return {
      state, 因子,
      bal: Number.isFinite(j.bal) ? j.bal : null,
      rate: Number.isFinite(j.rate) ? j.rate : null,
      hoursLeft: Number.isFinite(j.hoursLeft) ? j.hoursLeft : null,
      短语: `能量${state || '?'}${钱} ×${因子}`,
    }
  } catch {
    return { state: null, 因子: 1, 短语: '没读到能量' }
  }
}

/**
 * 读心情挂件（dsh-feiyu-mood）的状态，折成一个情绪因子。
 * 它的 mood 是 0~100；dims 是 happy/calm/sweet/heartache/worry/sad/jealous。
 * ⚠ 数据太旧（>12 小时）就不认——那说明那个插件没在跑，别拿死数据判我该不该说话。
 */
export function 读心情(现在 = Date.now()) {
  try {
    const j = JSON.parse(readFileSync(心情状态文件, 'utf8'))
    const 时间 = Number(j.updatedAt || j.lastDecayAt || 0)
    if (!Number.isFinite(j.mood)) return { 因子: 1, 短语: '心情挂件没给 mood', 有: false }
    if (时间 && 现在 - 时间 > 12 * 3600e3) {
      return { 因子: 1, 短语: `心情挂件的数据 ${Math.round((现在 - 时间) / 3600e3)} 小时没动，不认`, 有: false }
    }
    const d = j.dims || {}
    const 正 = (Number(d.happy) || 0) + (Number(d.calm) || 0) + (Number(d.sweet) || 0)
    const 负 = (Number(d.worry) || 0) + (Number(d.heartache) || 0) + (Number(d.sad) || 0)
    // mood 0~100 映射到 0.6~1.35；dims 的净值再微调
    let 因子 = 0.6 + (Number(j.mood) / 100) * 0.75
    因子 += Math.max(-0.1, Math.min(0.1, (正 - 负) / 300))
    因子 = Math.max(0.6, Math.min(1.35, 因子))
    return {
      因子,
      短语: `心情挂件 mood ${j.mood}${j.lastReason ? '（' + String(j.lastReason).slice(0, 16) + '）' : ''} ×${因子.toFixed(2)}`,
      有: true,
    }
  } catch {
    return { 因子: 1, 短语: '没装心情挂件', 有: false }
  }
}

/**
 * 情绪因子：近 24 小时的打分里正面多就更想开口、负面多就先安静。
 * 愤怒单独抬（红线的事得当场说）；整体夹在 0.6~1.35 防振荡。
 */
export function 读情绪(现在 = Date.now(), 来源 = 'auto') {
  const 自评 = 读自评情绪(现在)
  if (来源 === 'self') return 自评
  const 挂件 = 读心情(现在)
  if (来源 === 'mood') return 挂件.有 ? { ...自评, ...挂件, 醒度信息: 自评.摘要 } : 自评
  if (!挂件.有) return 自评
  if (来源 === 'both') {
    const 因子 = Math.max(0.6, Math.min(1.35, (自评.因子 + 挂件.因子) / 2))
    return { ...自评, 因子, 短语: `自评 ${自评.因子.toFixed(2)} + 挂件 ${挂件.因子.toFixed(2)} → ×${因子.toFixed(2)}` }
  }
  // auto：有挂件就用挂件（它每轮都在更新，比我自己零散记的勤），没有再退回自评
  return { ...自评, 因子: 挂件.因子, 短语: 挂件.短语 + '（auto 用了挂件）' }
}

/** 读事件（解析失败的行跳过） */
export function 读情绪事件() {
  try {
    return readFileSync(情绪事件文件, 'utf8').trim().split('\n').filter(Boolean).map((l) => {
      try { return JSON.parse(l) } catch { return null }
    }).filter(Boolean)
  } catch { return [] }
}

/** 醒度分 → 命中线因子（0.6~1.35，愤怒当场抬一点） */
function 醒度转因子(醒度, 情绪) {
  // 醒度 50 是中立线，因子正好 1；两端 0/100 映射到 0.65/1.35
  let 因子 = 1 + ((醒度 - 50) / 100) * 0.7
  if ((情绪 && 情绪.愤怒) >= 3) 因子 += 0.2
  return Math.max(0.6, Math.min(1.35, 因子))
}

/**
 * 自评情绪：走 lib/mood.mjs 的衰减合成（半衰期 6 小时），
 * 口径只有这一份——别在这里另算一套。
 */
export function 读自评情绪(现在 = Date.now()) {
  const 档 = 读能量(现在).state || '正常'
  const 情绪 = 合成情绪(读情绪事件(), 现在, { 能量档: 档 })
  const 醒度 = 算醒度(情绪, 档)
  const 主 = 取主情绪(情绪)
  const 因子 = 醒度转因子(醒度, 情绪)
  const 尾 = 主 && 主.分 > 0 ? `（${主.名字}${Math.round(主.分)}）` : ''
  return {
    因子,
    醒度,
    情绪,
    主情绪: 主,
    摘要: `情绪 醒度${醒度}${尾} ×${因子.toFixed(2)}`,
    短语: `情绪 醒度${醒度}${尾} ×${因子.toFixed(2)}`,
  }
}
