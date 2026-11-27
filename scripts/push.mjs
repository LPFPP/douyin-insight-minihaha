#!/usr/bin/env node
/**
 * 把当前仓库推送到 GitHub。
 *
 *   node scripts/push.mjs            # 推 main
 *   node scripts/push.mjs --tag v1.5.2
 *
 * 需要工作区根目录的 .gh-token（node tools/github-login.mjs 生成，已 gitignore）。
 * token 只在这一条命令里通过临时 HTTP header 使用，不写进 git 配置或远端地址。
 */

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const TOKEN_FILE = path.join(ROOT, '.gh-token')
const REMOTE = 'https://github.com/LPFPP/douyin-insight-minihaha.git'

/** 运行 git，失败即退出。 */
function git(args, env = process.env) {
  const result = spawnSync('git', args, { cwd: ROOT, stdio: 'inherit', env })
  if (result.status !== 0) process.exit(result.status ?? 1)
}

if (!fs.existsSync(TOKEN_FILE)) {
  console.error('缺少 .gh-token：先运行 node tools/github-login.mjs start，授权后再 poll')
  process.exit(1)
}
const token = fs.readFileSync(TOKEN_FILE, 'utf8').trim()
const auth = Buffer.from(`x-access-token:${token}`).toString('base64')
const extraheader = `http.https://github.com/.extraheader=AUTHORIZATION: basic ${auth}`

const remotes = spawnSync('git', ['remote'], { cwd: ROOT, encoding: 'utf8' }).stdout
if (!remotes.split('\n').includes('origin')) git(['remote', 'add', 'origin', REMOTE])

git(['-c', extraheader, 'push', 'origin', 'main'])

const tagIndex = process.argv.indexOf('--tag')
if (tagIndex >= 0) {
  const tag = process.argv[tagIndex + 1]
  if (tag === undefined) {
    console.error('--tag 后面需要版本号，例如 --tag v1.5.2')
    process.exit(1)
  }
  git(['tag', '-a', tag, '-m', tag].filter(Boolean))
  git(['-c', extraheader, 'push', 'origin', tag])
}
console.log('已推送：https://github.com/LPFPP/douyin-insight-minihaha')
