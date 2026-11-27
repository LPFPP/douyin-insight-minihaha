#!/usr/bin/env node
/**
 * 一句话发版：升版本 → 提交 → 打 tag → 推送 → 等 CI 发布 → 确认 npm 上线。
 *
 *   node scripts/ship.mjs                # 补丁版本 +1，例如 1.5.3 -> 1.5.4
 *   node scripts/ship.mjs minor          # 次版本 +1
 *   node scripts/ship.mjs major          # 主版本 +1
 *   node scripts/ship.mjs --version 2.0.0
 *   node scripts/ship.mjs --no-watch     # 推完就走，不等 CI
 *
 * 前提：本机有 .gh-token（推送用），仓库配好了 GitHub Actions 自动发布。
 */

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OWNER = 'LPFPP'
const REPO = 'douyin-insight-minihaha'
const PKG = 'dsh-plugin-douyin-insight'
const WORKFLOW = 'publish.yml'

const args = process.argv.slice(2)
const noWatch = args.includes('--no-watch')
const versionFlag = args.indexOf('--version')
const explicitVersion = versionFlag >= 0 ? args[versionFlag + 1] : undefined
const kind = args.find(arg => ['patch', 'minor', 'major'].includes(arg)) ?? 'patch'

/** 运行命令，失败即退出。 */
function run(command, commandArgs, options = {}) {
  const result = spawnSync(command, commandArgs, { cwd: ROOT, stdio: 'inherit', ...options })
  if (result.status !== 0) {
    console.error(`命令失败：${command} ${commandArgs.join(' ')}`)
    process.exit(result.status ?? 1)
  }
  return result
}

/** 读取命令输出。 */
function capture(command, commandArgs) {
  return spawnSync(command, commandArgs, { cwd: ROOT, encoding: 'utf8' }).stdout.trim()
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

function token() {
  const file = path.join(ROOT, '.gh-token')
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : undefined
}

async function api(pathname) {
  const tokenValue = token()
  const response = await fetch(`https://api.github.com${pathname}`, {
    headers: {
      accept: 'application/vnd.github+json',
      'user-agent': 'douyin-insight-ship',
      ...(tokenValue === undefined ? {} : { authorization: `Bearer ${tokenValue}` }),
    },
  })
  return response.json()
}

/** 等待这个提交触发的 publish 工作流。 */
async function watch(sha, version) {
  console.log('\n等待 GitHub Actions…')
  let run
  for (let index = 0; index < 12 && run === undefined; index++) {
    const data = await api(`/repos/${OWNER}/${REPO}/actions/runs?event=push&per_page=20`)
    run = (data.workflow_runs ?? []).find(item => item.head_sha === sha && item.path?.endsWith(WORKFLOW))
    if (run === undefined) await sleep(5000)
  }
  if (run === undefined) {
    console.log('没有找到对应的工作流运行，请到 Actions 页面查看：')
    console.log(`https://github.com/${OWNER}/${REPO}/actions`)
    return
  }

  for (let index = 0; index < 40; index++) {
    const data = await api(`/repos/${OWNER}/${REPO}/actions/runs/${run.id}`)
    if (data.status === 'completed') {
      if (data.conclusion !== 'success') {
        console.error(`\nCI 失败（${data.conclusion}）：${data.html_url}`)
        process.exit(1)
      }
      console.log('CI 发布成功')
      break
    }
    if (index % 3 === 0) console.log(`  运行中…（${data.status}）`)
    await sleep(8000)
  }

  console.log('\n等待 npm registry 生效…')
  for (let index = 0; index < 16; index++) {
    const response = await fetch(`https://registry.npmjs.org/${PKG}/${version}`)
    if (response.status === 200) {
      console.log(`npm 已上线：https://www.npmjs.com/package/${PKG}/v/${version}`)
      console.log(`Release：https://github.com/${OWNER}/${REPO}/releases/tag/v${version}`)
      console.log('\n同事打开插件页就会看到 Update。')
      return
    }
    await sleep(8000)
  }
  console.log('npm 仍在处理中，稍后手动确认：')
  console.log(`https://www.npmjs.com/package/${PKG}`)
}

// 1. 确认仓库状态
const dirty = capture('git', ['status', '--porcelain'])
if (dirty !== '') console.log(`检测到 ${dirty.split('\n').length} 个本地改动，将一起提交`)

// 2. 升版本并打包校验
if (explicitVersion === undefined) {
  run(process.execPath, [path.join(ROOT, 'scripts', 'release.mjs'), '--bump', kind])
} else {
  run(process.execPath, [path.join(ROOT, 'scripts', 'release.mjs'), '--version', explicitVersion])
}

const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'douyin-insight', 'package.json'), 'utf8')).version
const tag = `v${version}`

if (capture('git', ['tag', '--list', tag]) !== '') {
  console.error(`tag ${tag} 已存在，先换个版本号`)
  process.exit(1)
}

// 3. 提交 + 打 tag + 推送
run('git', ['add', '-A'])
run('git', ['commit', '-m', `release ${version}`])
run(process.execPath, [path.join(ROOT, 'scripts', 'push.mjs'), '--tag', tag])

const sha = capture('git', ['rev-parse', 'HEAD'])
console.log(`\n已推送 ${tag}（${sha.slice(0, 7)}）`)
console.log(`Actions：https://github.com/${OWNER}/${REPO}/actions`)

if (!noWatch) await watch(sha, version)
