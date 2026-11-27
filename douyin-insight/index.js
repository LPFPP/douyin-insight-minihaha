/** Host half: storage, collector, agent tools, and the panel's local API. */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DouyinApi } from './lib/api.js'
import { DouyinDB } from './lib/db.js'
import { DouyinService } from './lib/service.js'
import { createTools } from './lib/tools.js'
import { createHandler, PREFIX } from './lib/routes.js'

/** Services required before activation. */
export const inject = ['tools', 'webServer']

/** @returns {string} writable data directory for this plugin. */
function dataDirectory() {
  const profileDir = process.env.DSH_PROFILE_DIR
    ?? (process.env.DSH_HOME !== undefined
      ? path.join(process.env.DSH_HOME)
      : path.join(os.homedir(), '.dsh', 'profiles', process.env.DSH_PROFILE ?? 'desktop'))
  return path.join(profileDir, 'plugin-data', 'douyin-insight')
}

/**
 * Activate the plugin.
 * @param {import('@deepseek-ai/cordis').Context} ctx - plugin context.
 * @param {Record<string, unknown>} config - row config from cordis.patch.yml.
 */
export function apply(ctx, config) {
  const directory = dataDirectory()
  fs.mkdirSync(directory, { recursive: true })
  const db = new DouyinDB(path.join(directory, 'douyin-insight.sqlite'))
  let service
  const api = new DouyinApi(() => service.settings(), { onCall: kind => service.noteCall(kind) })
  const logger = {
    info: message => {
      if (ctx.logger?.info !== undefined) ctx.logger.info(message)
    },
    warn: message => {
      if (ctx.logger?.warn !== undefined) ctx.logger.warn(message)
      else console.warn(message)
    },
  }
  service = new DouyinService({ db, api, config: config ?? {}, logger })

  const disposers = []
  ctx.effect(() => {
    disposers.push(...createTools({ service }).map(tool => ctx.tools.register(tool)))
    disposers.push(ctx.webServer.register({
      kind: 'prefix',
      path: PREFIX,
      handler: createHandler(service),
    }))
    return () => {
      for (const dispose of disposers.splice(0)) {
        try { dispose() } catch { /* already disposed */ }
      }
    }
  }, 'douyin-insight: tools and routes')

  ctx.effect(() => {
    const run = () => {
      service.tick().catch(error => logger.warn(`[douyin-insight] tick failed: ${error.message}`))
    }
    const boot = setTimeout(run, 8000)
    const timer = setInterval(run, 60_000)
    return () => {
      clearTimeout(boot)
      clearInterval(timer)
    }
  }, 'douyin-insight: monitor timer')

  ctx.effect(() => () => db.close(), 'douyin-insight: database')
}

export const name = 'douyin-insight'
