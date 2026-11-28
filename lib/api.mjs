// 对外接口：别的插件只认这一层
//
// 三个用法，按稳定性排：
//   1) import { 快照, 注册维度 } from 'dsh-speak-up-vital/api'   ← 同进程最稳
//   2) fetch('/dsh-speak-up/api')                                 ← 跨进程/命令行
//   3) import { 合成情绪, 醒度分 } from 'dsh-speak-up-vital/mood'  ← 想自己算的时候
//
// 契约：字段只加不删；接口版本换了才可能动语义。

import { 读能量, 读情绪事件 } from './vital.mjs'
import { 合成情绪, 醒度分, 主情绪 as 取主情绪, 摘要 } from './mood.mjs'
import { 未表达, 欠账行, 欠账概况 } from './express.mjs'
import { 说明 as 说话说明 } from './speech.mjs'

/** 接口版本：加字段不改它；改语义才进第二位 */
export const 接口版本 = '1.0.0'

/** 维度登记表：名称 → { 名称, 权重, 取值 } */
const 维度们 = new Map()

/**
 * 注册一个「体征维度」，DLC 用这个参与醒度计算。
 * @param {{名称:string, 取值:()=>number, 权重?:number}} 维度 取值返回 -10~10 之间的数
 * @returns {() => void} 撤销函数
 */
export function 注册维度(维度) {
  const 名称 = String((维度 && 维度.名称) || '').trim()
  if (!名称) throw new Error('注册维度要给名称')
  if (typeof 维度.取值 !== 'function') throw new Error('维度 ' + 名称 + ' 要给 取值() 函数')
  const 权重 = Number(维度.权重)
  维度们.set(名称, { 名称, 权重: Number.isFinite(权重) ? 权重 : 1, 取值: 维度.取值 })
  return () => 撤掉维度(名称)
}

export function 撤掉维度(名称) {
  return 维度们.delete(String(名称 || ''))
}

export function 列维度() {
  return [...维度们.values()].map((d) => ({ 名称: d.名称, 权重: d.权重 }))
}

const 夹 = (x, lo, hi) => Math.min(hi, Math.max(lo, x))

/** 把登记进来的维度折进醒度分：每个维度给 -10~10 分，乘权重，总和夹在 ±20 内 */
export function 维度加成() {
  let 加 = 0
  for (const d of 维度们.values()) {
    try {
      const v = Number(d.取值())
      if (Number.isFinite(v)) 加 += d.权重 * 夹(v, -10, 10)
    } catch {
      // 某个 DLC 的函数炸了，不能连累整个体征
    }
  }
  return 夹(加, -20, 20)
}

/**
 * 此刻的完整读数——DLC 想要的一切都在这一份里。
 * @returns {{接口版本:string, 时间:string, 能量:object, 情绪:object, 主情绪:object, 醒度:number, 说话:object, 欠账:object, 维度:Array}}
 */
export function 快照(现在 = Date.now()) {
  const 能量 = 读能量(现在)
  const 事件 = 读情绪事件()
  const 情绪 = 合成情绪(事件, 现在, { 能量档: 能量.state || '正常' })
  const 醒度 = 夹(Math.round(醒度分(情绪, 能量.state) + 维度加成()), 0, 100)
  return {
    接口版本,
    时间: new Date(现在).toISOString(),
    能量,
    情绪,
    主情绪: 取主情绪(情绪),
    醒度,
    说话: 说话说明(情绪),
    欠账: 欠账概况(未表达(事件, { 现在 })),
    维度: 列维度(),
    摘要: 摘要({ 能量, 情绪, 主情绪: 取主情绪(情绪), 醒度 }),
  }
}

export { 欠账行, 合成情绪, 醒度分 }
