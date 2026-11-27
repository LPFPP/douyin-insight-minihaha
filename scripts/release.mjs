#!/usr/bin/env node
/**
 * 抖音洞察插件发版脚本（DSH 版）。
 *
 * 一条命令完成：升版本号 → 语法检查 → 打 tgz（npm pack）→ 打 zip（含安装说明）→ 生成 sha256。
 *
 *   node scripts/release.mjs --bump patch     # 1.5.1 -> 1.5.2
 *   node scripts/release.mjs --bump minor     # 1.5.1 -> 1.6.0
 *   node scripts/release.mjs --version 2.0.0  # 指定版本
 *   node scripts/release.mjs --no-bump        # 只按当前版本重新打包
 *
 * 依赖：node、npm、zip（macOS/Linux 自带；Windows 需在 Git Bash 或 WSL 里运行）。
 * 产物输出到仓库根目录，文件名与现有交付物一致。
 */

import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PLUGIN_DIR = path.join(ROOT, 'douyin-insight')
const PACKAGE_FILE = path.join(PLUGIN_DIR, 'package.json')
const INSTALL_FILE = path.join(ROOT, 'INSTALL.zh.md')
const BUILD_DIR = path.join(ROOT, 'build')

/** 读取 `--name value` 形式的参数。 */
function parseArgs(argv) {
  const flags = {}
  for (let index = 0; index < argv.length; index++) {
    const token = argv[index]
    if (!token.startsWith('--')) continue
    const name = token.slice(2)
    const next = argv[index + 1]
    if (next !== undefined && !next.startsWith('--')) {
      flags[name] = next
      index++
    } else {
      flags[name] = true
    }
  }
  return flags
}

/** 运行一个命令，失败即退出。 */
function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: ROOT, stdio: 'inherit', ...options })
  if (result.error !== undefined) {
    console.error(`无法执行 ${command}：${result.error.message}`)
    process.exit(1)
  }
  if (result.status !== 0) {
    console.error(`${command} ${args.join(' ')} 退出码 ${result.status}`)
    process.exit(result.status ?? 1)
  }
}

/** 按 SemVer 递增一个版本号。 */
function bumpVersion(version, kind) {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version)
  if (match === null) throw new Error(`版本号无法解析：${version}`)
  const [major, minor, patch] = match.slice(1).map(Number)
  if (kind === 'major') return `${major + 1}.0.0`
  if (kind === 'minor') return `${major}.${minor + 1}.0`
  return `${major}.${minor}.${patch + 1}`
}

/** 只替换 package.json 的 version 文本，保持文件其余排版不变。 */
function writeVersion(file, from, to) {
  const text = fs.readFileSync(file, 'utf8')
  const next = text.replace(`"version": "${from}"`, `"version": "${to}"`)
  if (next === text) throw new Error(`package.json 里没有找到版本 ${from}`)
  fs.writeFileSync(file, next)
}

/** 把 README 里旧的 tgz 文件名替换成新版本。 */
function refreshReadmeVersions(pluginDir, oldVersion, newVersion) {
  const file = path.join(pluginDir, 'README.md')
  if (!fs.existsSync(file)) return
  const text = fs.readFileSync(file, 'utf8')
  const next = text.split(`dsh-plugin-douyin-insight-${oldVersion}.tgz`).join(`dsh-plugin-douyin-insight-${newVersion}.tgz`)
  if (next !== text) fs.writeFileSync(file, next)
}

/** 对插件目录内所有 JS 做语法检查。 */
function checkSyntax(pluginDir) {
  const files = ['index.js', 'client.js']
  for (const name of fs.readdirSync(path.join(pluginDir, 'lib'))) {
    if (name.endsWith('.js')) files.push(path.join('lib', name))
  }
  for (const file of files) {
    const result = spawnSync(process.execPath, ['--check', path.join(pluginDir, file)], { stdio: 'pipe' })
    if (result.status !== 0) {
      console.error(`语法检查失败：${file}\n${result.stderr.toString()}`)
      process.exit(1)
    }
  }
  console.log(`语法检查通过（${files.length} 个文件）`)
}

/** 打 tgz：在插件目录跑 npm pack，缓存与日志放进 build 以免污染用户目录。 */
function packTarball(pluginDir, version) {
  const cache = path.join(BUILD_DIR, '.npm-cache')
  const logs = path.join(BUILD_DIR, '.npm-logs')
  fs.mkdirSync(cache, { recursive: true })
  fs.mkdirSync(logs, { recursive: true })
  const result = spawnSync('npm', ['pack', '--silent'], {
    cwd: pluginDir,
    env: { ...process.env, npm_config_cache: cache, npm_config_logs_dir: logs },
    encoding: 'utf8',
  })
  if (result.status !== 0) {
    console.error(`npm pack 失败：\n${result.stderr || result.stdout}`)
    process.exit(1)
  }
  const produced = result.stdout.trim().split('\n').filter(Boolean).pop()
  if (produced === undefined) {
    console.error('npm pack 没有输出文件名')
    process.exit(1)
  }
  const target = path.join(ROOT, `dsh-plugin-douyin-insight-${version}.tgz`)
  fs.rmSync(target, { force: true })
  fs.renameSync(path.join(pluginDir, produced), target)
  return target
}

/** 打 zip：外层是版本文件夹，里面放安装说明和插件目录。 */
function packZip(pluginDir, version) {
  const wrapper = `dsh-plugin-douyin-insight-${version}`
  const staging = path.join(BUILD_DIR, `dsh-${version}`)
  fs.rmSync(staging, { recursive: true, force: true })
  fs.mkdirSync(path.join(staging, wrapper), { recursive: true })
  fs.cpSync(pluginDir, path.join(staging, wrapper, 'douyin-insight'), {
    recursive: true,
    filter: source => !source.endsWith('.DS_Store') && !source.includes('.npm-cache') && !source.includes('.npm-logs'),
  })
  if (fs.existsSync(INSTALL_FILE)) fs.copyFileSync(INSTALL_FILE, path.join(staging, wrapper, 'INSTALL.zh.md'))
  const target = path.join(ROOT, `dsh-plugin-douyin-insight-${version}.zip`)
  fs.rmSync(target, { force: true })
  run('zip', ['-r', '-X', '-q', target, wrapper], { cwd: staging })
  return target
}

/** 写 sha256 校验文件。 */
function checksums(files) {
  const lines = files.map(file => {
    const hash = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
    return `${hash}  ${path.basename(file)}`
  })
  const target = path.join(ROOT, `dsh-plugin-douyin-insight-${VERSION}.sha256`)
  fs.writeFileSync(target, `${lines.join('\n')}\n`)
  return target
}

const flags = parseArgs(process.argv.slice(2))
if (!fs.existsSync(PACKAGE_FILE)) {
  console.error(`找不到 ${PACKAGE_FILE}`)
  process.exit(1)
}

const packageJson = JSON.parse(fs.readFileSync(PACKAGE_FILE, 'utf8'))
const current = String(packageJson.version)
let VERSION = current

if (flags.version !== undefined) {
  VERSION = String(flags.version)
  if (!/^\d+\.\d+\.\d+$/.test(VERSION)) {
    console.error(`版本号格式应为 x.y.z：${VERSION}`)
    process.exit(1)
  }
} else if (flags.bump !== undefined && flags['no-bump'] !== true) {
  const kind = String(flags.bump)
  if (!['patch', 'minor', 'major'].includes(kind)) {
    console.error('--bump 只接受 patch / minor / major')
    process.exit(1)
  }
  VERSION = bumpVersion(current, kind)
}

if (VERSION !== current) {
  writeVersion(PACKAGE_FILE, current, VERSION)
  refreshReadmeVersions(PLUGIN_DIR, current, VERSION)
  console.log(`版本：${current} → ${VERSION}`)
} else {
  console.log(`版本：${VERSION}（未改动）`)
}

checkSyntax(PLUGIN_DIR)
fs.mkdirSync(BUILD_DIR, { recursive: true })
const tgz = packTarball(PLUGIN_DIR, VERSION)
const zip = packZip(PLUGIN_DIR, VERSION)
const sha = checksums([zip, tgz])

for (const file of [zip, tgz, sha]) {
  const size = fs.statSync(file).size
  console.log(`✓ ${path.relative(ROOT, file)}  ${(size / 1024).toFixed(1)} KB`)
}
console.log('\n下一步（二选一）：')
console.log('  发到 npm registry：node scripts/publish.mjs')
console.log('  或直接把 zip 发给同事：解压覆盖原目录后让他们重启 DSH')
console.log('  推送源码：git add -A && git commit -m "release x.y.z" && node scripts/push.mjs --tag vx.y.z')
