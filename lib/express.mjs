// 表达欠账：有哪些情绪还咽着没说出去
//
// 纯函数。事件格式与 self.cjs 一致：{ id, at, what, scores, status, expressedAt?, to?, reaction? }
// 「说过」= 有 expressedAt；「欠着」= status 还是 open 且没有 expressedAt，并且躺了超过 N 天。

export const 默认天数 = 2

/** 一条事件躺了几天（at 是 ISO 或 ts 毫秒，认不出返回 null） */
export function 躺了几天(事件, 现在 = Date.now()) {
  const t = Number.isFinite(事件 && 事件.ts) ? Number(事件.ts) : Date.parse((事件 && 事件.at) || '')
  if (!Number.isFinite(t)) return null
  const 天 = (现在 - t) / 86400e3
  return Number.isFinite(天) && 天 >= 0 ? 天 : null
}

/** 主情绪分（挑最高的那一格） */
function 最高分(scores) {
  let 高 = 0
  for (const v of Object.values(scores || {})) {
    const n = Number(v)
    if (Number.isFinite(n) && n > 高) 高 = n
  }
  return 高
}

/**
 * 还没说出去的那些，按躺得最久排前。
 * @returns {Array<{id:string, what:string, 天:number, 分:number}>}
 */
export function 未表达(事件列表, { 现在 = Date.now(), 天数 = 默认天数 } = {}) {
  if (!Array.isArray(事件列表)) return []
  const 线 = Number.isFinite(天数) && 天数 >= 0 ? 天数 : 默认天数
  return 事件列表
    .filter((e) => e && typeof e === 'object' && e.status === 'open' && !e.expressedAt)
    .map((e) => ({ e, 天: 躺了几天(e, 现在) }))
    .filter((x) => x.天 !== null && x.天 >= 线)
    .map((x) => ({ id: String(x.e.id || ''), what: String(x.e.what || ''), 天: Math.floor(x.天), 分: 最高分(x.e.scores) }))
    .sort((a, b) => b.天 - a.天)
}

/** 单件事的描述别太长，不然一行提示能占半屏 */
function 短(s, n = 24) {
  const t = String(s || '').replace(/\s+/g, ' ').trim()
  return t.length > n ? t.slice(0, n) + '…' : t
}

/** 一句给人看的话；没欠账返回空串（别硬凑「一切正常」那种句子） */
export function 欠账行(列表) {
  const 条 = Array.isArray(列表) ? 列表 : []
  if (!条.length) return ''
  const 最久 = 条[0].天
  return `还欠着 ${条.length} 件没说（最久 ${最久} 天）：${条.slice(0, 2).map((x) => 短(x.what)).join('；')}`
}

/** 给路由/日志用的结构 */
export function 欠账概况(列表) {
  const 条 = Array.isArray(列表) ? 列表 : []
  return { 条数: 条.length, 最久: 条.length ? 条[0].天 : 0, 行: 欠账行(条), 条目: 条.slice(0, 5) }
}
