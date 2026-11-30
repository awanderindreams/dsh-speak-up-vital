// 客户端半边：不打开浏览器，也能验它注册了哪些槽、有没有在 apply 里炸
//
// 做法：造一个假 window.__ModuleLoader__ 接住模块，再用假 slots 记录 inject/register。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const 源码 = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')

const 假的注册 = []
const 假的注入 = []
const 假slots = {
  inject(名, 回调) {
    假的注入.push(名)
    const r = 回调()
    假的注册.push({ 名, 结果: typeof r })
    return () => {}
  },
  register(选项, 组件) {
    assert.ok(组件, '注册必须有组件')
    假的注册.push({ 名: 选项 && 选项.name, id: 选项 && (选项.id ?? 选项.key), 组件: typeof 组件 })
    return () => {}
  },
}

// 极简 React 桩：只够让模块加载和注册跑通，不真渲染
const React = {
  createElement: (type, props, ...children) => ({ type, props, children }),
  useState: (v) => [v, () => {}],
  useEffect: () => {},
  useMemo: (f) => f(),
  useCallback: (f) => f,
  useRef: (v) => ({ current: v }),
}

let 导出
globalThis.window = {
  __ModuleLoader__: {
    load(spec) {
      导出 = spec.factory((名) => {
        if (名 === 'react') return React
        throw new Error('没桩的依赖：' + 名)
      })
    },
  },
}
globalThis.document = { body: { appendChild() {} }, createElement: () => ({ style: {}, appendChild() {} }) }
globalThis.fetch = async () => ({ json: async () => ({ ok: true }) })

let 过 = 0
const 报 = (名, ok, 备注) => {
  console.log((ok ? '✓ ' : '✗ ') + 名 + (ok || !备注 ? '' : ' :: ' + 备注))
  if (ok) 过++
  else process.exitCode = 1
}

await import('../lib/client.js')

报('模块被 __ModuleLoader__ 接住', !!导出)
报('导出了 apply', typeof (导出 && 导出.apply) === 'function')

const 假ctx = {
  get(名) {
    if (名 === 'slots') return 假slots
    if (名 === 'layout') return { selectPanel() {}, beginNavigation() { return { abort() {} } } }
    return undefined
  },
}

导出.apply(假ctx)

报('注入设置页槽', 假的注入.includes('settings.section'), JSON.stringify(假的注入))
报('注入侧栏底部入口', 假的注入.includes('sidebar.footer.action'), JSON.stringify(假的注入))
报('注入主面板槽', 假的注入.includes('main'), JSON.stringify(假的注入))
报('设置页注册了 speak-up', 假的注册.some((r) => r.id === 'speak-up'), JSON.stringify(假的注册))
报('侧栏注册了 vital', 假的注册.some((r) => r.id === 'vital' && r.名 === 'sidebar.footer.action'), JSON.stringify(假的注册))
报('主面板注册了 key=vital', 假的注册.some((r) => r.名 === 'main' && r.id === 'vital'), JSON.stringify(假的注册))

// 没有 slots 的时候不能炸（有些宿主版本可能没这个服务）
导出.apply({ get: () => undefined })
报('拿不到 slots 时安静退出，不抛错', true)


报('侧栏点击时现拿 layout（不在 apply 时缓存）', 源码.includes("onClick") && /onClick[\s\S]{0,200}ctx\.get\('layout'\)/.test(源码), '没找到点击时取 layout')
报('拿不到 layout 时有提示', 源码.includes('拿不到 layout 服务'))

console.log(`\n客户端注册 ${过} 项全过`)
