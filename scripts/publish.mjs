#!/usr/bin/env node
/**
 * 发布到 npm registry。
 *
 *   node scripts/publish.mjs             # 发布当前版本
 *   node scripts/publish.mjs --dry-run   # 只跑校验，不真正上传
 *
 * 认证二选一：
 *   1. 本机已 `npm login`（~/.npmrc 里有 token）
 *   2. 工作区根目录的 .npm-token（已 gitignore），脚本只在本次命令里用它
 */

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PACKAGE_FILE = path.join(ROOT, 'douyin-insight', 'package.json')
const TOKEN_FILE = path.join(ROOT, '.npm-token')
const AUTH_CONFIG = path.join(ROOT, '.npm-config', '.npmrc')
const CACHE = path.join(ROOT, '.npm-cache')
const LOGS = path.join(ROOT, '.npm-logs')

const pkg = JSON.parse(fs.readFileSync(PACKAGE_FILE, 'utf8'))
if (pkg.private === true) {
  console.error('package.json 还是 private: true，先去掉才能发布')
  process.exit(1)
}
const version = String(pkg.version)
const tarball = path.join(ROOT, `dsh-plugin-douyin-insight-${version}.tgz`)
const dryRun = process.argv.includes('--dry-run')

/** 运行 npm，继承输出。 */
function npm(args, env = {}) {
  const result = spawnSync('npm', args, {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, npm_config_cache: CACHE, npm_config_logs_dir: LOGS, ...env },
  })
  if (result.status !== 0) process.exit(result.status ?? 1)
}

fs.mkdirSync(CACHE, { recursive: true })
fs.mkdirSync(LOGS, { recursive: true })

// 1. 认证：优先用工作区的 .npm-token，否则依赖已登录的 ~/.npmrc
let userconfig = process.env.npm_config_userconfig
let cleanup = false
if (fs.existsSync(TOKEN_FILE)) {
  const token = fs.readFileSync(TOKEN_FILE, 'utf8').trim()
  fs.mkdirSync(path.dirname(AUTH_CONFIG), { recursive: true })
  fs.writeFileSync(AUTH_CONFIG, `//registry.npmjs.org/:_authToken=\${NPM_TOKEN}\n`, { mode: 0o600 })
  userconfig = AUTH_CONFIG
  cleanup = true
  process.env.NPM_TOKEN = token
}

const whoami = spawnSync('npm', ['whoami'], {
  cwd: ROOT,
  encoding: 'utf8',
  env: { ...process.env, npm_config_cache: CACHE, npm_config_logs_dir: LOGS, ...(userconfig === undefined ? {} : { npm_config_userconfig: userconfig }) },
})
if (whoami.status !== 0) {
  console.error('未登录 npm。二选一：')
  console.error('  1. 在终端运行 npm login（浏览器登录），然后重跑本脚本')
  console.error(`  2. 把 npm Access Token 写进 ${TOKEN_FILE} 后重跑本脚本`)
  if (cleanup) fs.rmSync(path.dirname(AUTH_CONFIG), { recursive: true, force: true })
  process.exit(1)
}
console.log(`npm 账号：${whoami.stdout.trim()}`)

// 2. 没有 tgz 就先打包
if (!fs.existsSync(tarball)) {
  console.log(`没有找到 ${path.basename(tarball)}，先打包`)
  const built = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'release.mjs'), '--no-bump'], {
    cwd: ROOT,
    stdio: 'inherit',
  })
  if (built.status !== 0) process.exit(built.status ?? 1)
}

// 3. 发布
const args = ['publish', tarball, '--access', 'public', '--registry', 'https://registry.npmjs.org']
if (userconfig !== undefined) args.push('--userconfig', userconfig)
if (dryRun) args.push('--dry-run')
npm(args, userconfig === undefined ? {} : { npm_config_userconfig: userconfig })

fs.rmSync(path.join(ROOT, '.npm-config'), { recursive: true, force: true })
console.log(dryRun ? 'dry-run 通过' : `已发布：https://www.npmjs.com/package/${pkg.name}/v/${version}`)
console.log('同事更新方式：插件页点 Update，或 Remove 后重新填包名安装')
