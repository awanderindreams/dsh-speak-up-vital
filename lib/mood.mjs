// 「此刻状态」——能量与情绪的实时合成（插件的唯一口径）
//
// 目标：把「情绪只在写事件时算一次」改成「一直在滑」。
// 纯函数：不读文件、不起定时器，事件列表由调用方给。
//
// 这就是「更新接口」：以后想改口径（半衰期、醒度公式、情绪样），
// 只改这一个文件，vital.mjs 与 /mood 路由都跟着变，别在别处另算一套。

export const 半衰期小时 = 6
export const 情绪样 = ['喜欢', '爱', '哀伤', '快乐', '愤怒', '憎', '欲', '担心', '踏实']
export const 能量偏置 = { 闲: -1, 正常: 0, 累: 1, 饿: 2, 危: 4 }
export const 能量调醒度 = { 闲: 10, 正常: 0, 累: -15, 饿: -25, 危: -40 }

const 夹 = (x, lo, hi) => Math.min(hi, Math.max(lo, x))

// 一条情绪贡献过了 t 小时还剩多少
export function 衰减(值, 经过小时, 半衰期 = 半衰期小时) {
  if (!Number.isFinite(值)) return 0
  if (!Number.isFinite(经过小时) || 经过小时 <= 0) return 夹(值, 0, 10)
  if (!Number.isFinite(半衰期) || 半衰期 <= 0) return 夹(值, 0, 10) // 半衰期坏了就不衰减
  const r = 值 * Math.pow(0.5, 经过小时 / 半衰期)
  return Number.isFinite(r) ? 夹(r, 0, 10) : 夹(值, 0, 10)
}

// 把 events.jsonl 里的打分合成到「此刻」
// 事件形如 { ts: 毫秒, scores: { 担心: 6, 快乐: 3 } }
export function 合成情绪(事件列表, 现在毫秒, { 能量档 = '正常', 直接偏置 = false } = {}) {
  const 累 = Object.fromEntries(情绪样.map((k) => [k, 0]))
  const 列表 = Array.isArray(事件列表) ? 事件列表 : []
  for (const ev of 列表) {
    // 事件两种写法都认：ts 是毫秒数，at 是 ISO 时间（self.cjs 写的是 at）
    const ts = Number.isFinite(ev && ev.ts) ? Number(ev.ts) : Date.parse((ev && ev.at) || '')
    if (!Number.isFinite(ts)) continue
    const 经过小时 = (现在毫秒 - ts) / 3600000
    if (经过小时 < 0) continue // 未来时间当成噪声丢掉
    const 分数表 = ev && typeof ev.scores === 'object' && ev.scores ? ev.scores : {}
    for (const [k, v] of Object.entries(分数表)) {
      if (!(k in 累)) continue
      累[k] += 衰减(Number(v) || 0, 经过小时)
    }
  }
  for (const k of 情绪样) 累[k] = 夹(累[k], 0, 10)
  // 2026-11-29 起：能量默认不改分，只改抽样权重（self.cjs pick）和醒度分
  if (直接偏置) 累.担心 = 夹(累.担心 + (能量偏置[能量档] ?? 0), 0, 10)
  return 累
}

// 主情绪 = 分最高的那一样（并列取先出现的）
export function 主情绪(情绪) {
  let best = null
  for (const k of 情绪样) {
    if (best === null || (情绪[k] || 0) > (情绪[best] || 0)) best = k
  }
  return { 名字: best, 分: 情绪[best] || 0 }
}

// 此刻「想说话的程度」，0~100：只用来调概率和口气，不替我开口
export function 醒度分(情绪, 能量档 = '正常') {
  const pos = (情绪.喜欢 || 0) + (情绪.爱 || 0) + (情绪.快乐 || 0) + (情绪.踏实 || 0)
  const neg = (情绪.哀伤 || 0) + (情绪.愤怒 || 0) + (情绪.憎 || 0) + (情绪.担心 || 0)
  let 分 = 50 + 夹((pos - neg) * 3, -30, 30)
  分 += 能量调醒度[能量档] ?? 0
  if ((情绪.愤怒 || 0) >= 3) 分 += 10
  return 夹(Math.round(分), 0, 100)
}

// 组装快照：speak-up 醒来只读这一份
export function 造快照({ 能量, 事件列表 = [], 现在毫秒 = Date.now() }) {
  const 档 = (能量 && 能量.状态) || '正常'
  const 情绪 = 合成情绪(事件列表, 现在毫秒, { 能量档: 档 })
  const 主 = 主情绪(情绪)
  return {
    ts: 现在毫秒,
    能量: { 状态: 档, 余额: (能量 && 能量.余额) ?? null, 每小时: (能量 && 能量.每小时) ?? null },
    情绪,
    主情绪: 主,
    醒度分: 醒度分(情绪, 档),
  }
}

// 一行摘要，塞进唤醒提示（短，别超八十个字）
export function 摘要(快照) {
  const e = 快照.能量 || {}
  const 主 = 快照.主情绪 || {}
  const 余 = 快照.情绪 ? 情绪样.filter((k) => (快照.情绪[k] || 0) >= 3 && k !== 主.名字).slice(0, 2).map((k) => `${k}${Math.round(快照.情绪[k])}`) : []
  // 分数全是 0 的时候别写「喜欢0」，写「平」——没情绪就该读起来是没情绪
  const 头 = (主.分 || 0) > 0 ? `现在：${主.名字}${Math.round(主.分)}` : '现在：平'
  const 中 = 余.length ? '、' + 余.join('、') : ''
  // 字段两种叫法都认：中文（状态/余额/醒度分）和英文（state/bal/醒度）
  const 档 = e.状态 || e.state || '正常'
  const 余额 = e.余额 != null ? e.余额 : (e.bal != null ? e.bal : '?')
  const 醒 = 快照.醒度分 != null ? 快照.醒度分 : (快照.醒度 != null ? 快照.醒度 : '?')
  const 尾 = `${档}｜余额${余额}｜醒度${醒}`
  return `${头}${中}｜${尾}`
}
