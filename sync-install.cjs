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
      const 目标 = path.join(位置.lib, f);
      fs.copyFileSync(path.join(SRC, f), 目标);
      if (f === 'client.js') {
        // 客户端模块 id 必须等于**安装后的包名**，否则宿主会报
        // "loaded without registering <包名> via __ModuleLoader__.load"
        const 包名 = JSON.parse(fs.readFileSync(path.join(path.dirname(位置.lib), 'package.json'), 'utf8')).name;
        const 源 = fs.readFileSync(目标, 'utf8');
        const 改 = 源.replace(/id: '[^']*',\n  factory:/, "id: '" + 包名 + "',\n  factory:");
        if (改 !== 源) { fs.writeFileSync(目标, 改, 'utf8'); console.log('  客户端 id 改成 ' + 包名); }
      }
      console.log('  同步 ' + f);
    } catch (e) {
      console.error('  同步失败 ' + f + '：' + e.message + '\n  （插件在跑时文件会被占用，先在 plugin_manager 里关掉它）');
      坏 += 1;
    }
  }
  // 0.3.7 起 main 直接指向 lib/host.js，不再维护入口快照（旧 bug：快照落后导致装出来没新功能）
}


if (坏) process.exitCode = 1;
console.log('完事。接着在 plugin_manager 里把 include:speak-up 关掉再打开。');
