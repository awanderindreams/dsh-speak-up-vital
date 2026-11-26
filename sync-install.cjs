#!/usr/bin/env node
// 把源码目录的 lib 同步到「装好的那一份」，然后由 plugin_manager 把插件关掉再打开。
// 为什么需要它：DSH 的 node_modules 里那份是**副本**，改 ~/.dsh/local-plugins 的源码不会传过去；
// 插件在跑的时候文件还被占用，直接拷会失败。
//
// 用法：
//   node sync-install.cjs                 # 自动找哪个 profile 装着它（默认 desktop）
//   node sync-install.cjs --profile web   # 指定 profile
//   node sync-install.cjs --list          # 只打印找到的安装位置，不动文件
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');

const 包名 = 'dsh-speak-up';
const DSH = path.join(os.homedir(), '.dsh');
const 档案目录 = path.join(DSH, 'profiles');

const argv = process.argv.slice(2);
const 取参数 = (名) => {
  const i = argv.indexOf('--' + 名);
  return i >= 0 ? argv[i + 1] : undefined;
};

/** 找所有装着这个包的位置（profile 名 → lib 目录）。 */
function 找安装位置() {
  const 出 = [];
  let 档案们 = [];
  try { 档案们 = fs.readdirSync(档案目录, { withFileTypes: true }).filter((d) => d.isDirectory()) } catch { return 出 }
  for (const d of 档案们) {
    const lib = path.join(档案目录, d.name, 'node_modules', 包名, 'lib');
    if (fs.existsSync(lib)) 出.push({ profile: d.name, lib });
  }
  return 出;
}

const 指定 = 取参数('profile');
let 位置们 = 找安装位置();
if (指定) 位置们 = 位置们.filter((x) => x.profile === 指定);

if (位置们.length === 0) {
  console.error('没找到装好的 ' + 包名 + '（找的是 ~/.dsh/profiles/<profile>/node_modules/' + 包名 + '/lib）');
  console.error('先确认插件装在哪个 profile：node sync-install.cjs --list');
  process.exit(1);
}

if (argv.includes('--list')) {
  for (const x of 位置们) console.log(x.profile + '\t' + x.lib);
  process.exit(0);
}

const SRC = path.join(__dirname, 'lib');
const 文件们 = fs.readdirSync(SRC).filter((f) => /\.(js|mjs)$/.test(f));
let 坏 = 0;

for (const 位置 of 位置们) {
  console.log('—— profile ' + 位置.profile);
  for (const f of 文件们) {
    try {
      fs.copyFileSync(path.join(SRC, f), path.join(位置.lib, f));
      console.log('  同步 ' + f);
    } catch (e) {
      console.error('  同步失败 ' + f + '：' + e.message + '\n  （插件在跑时文件会被占用，先在 plugin_manager 里关掉它）');
      坏 += 1;
    }
  }
  // 入口副本：package.json 的 main 可能指向 lib/host-030.js 这种快照文件
  try {
     const 入口 = path.join(位置.lib, 'host-030.js');
     if (fs.existsSync(入口)) {
       fs.copyFileSync(path.join(SRC, 'host.js'), 入口);
       console.log('  刷新入口副本 host-030.js');
     }
  } catch (e) {
    console.error('  入口副本刷新失败：' + e.message);
    坏 += 1;
  }
}

if (坏) process.exitCode = 1;
console.log('完事。接着在 plugin_manager 里把 include:speak-up 关掉再打开。');
