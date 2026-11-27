/** Local HTTP surface consumed by the settings panel, mounted on the Host web server. */

import { gzipSync, gunzipSync } from 'node:zlib'
import { importVideoFile } from './import.js'

const PREFIX = '/plugins/douyin-insight/api'
const MAX_BODY = 1024 * 1024
const MAX_UPLOAD = 10 * 1024 * 1024
const HISTORY_MAX_BODY = 50 * 1024 * 1024
const HISTORY_MAX_CONTENT = 20 * 1024 * 1024

/** @param {import('node:http').ServerResponse} res - response. @param {number} status - HTTP status. @param {unknown} data - JSON value. */
function sendJson(res, status, data) {
  if (res.writableEnded || res.destroyed) return
  const text = JSON.stringify(data)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(text),
    'cache-control': 'no-store',
  })
  res.end(text)
}

/** @param {import('node:http').ServerResponse} res - response. @param {string} content - body. @param {string} filename - download name. */
function sendCsv(res, content, filename) {
  const fallback = String(filename).replace(/[^\x20-\x7E]/g, '_').replace(/"/g, '')
  const encoded = encodeURIComponent(String(filename))
  res.writeHead(200, {
    'content-type': 'text/csv; charset=utf-8',
    'content-disposition': `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`,
    'content-length': Buffer.byteLength(content),
    'cache-control': 'no-store',
  })
  res.end(content)
}

/** @param {import('node:http').IncomingMessage} req - request. @param {number} [limit] - max bytes.
 * @returns {Promise<object>} parsed body. */
async function readBody(req, limit = MAX_BODY) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw new Error('请求体过大')
    chunks.push(chunk)
  }
  const text = Buffer.concat(chunks).toString('utf8')
  if (text === '') return {}
  try { return JSON.parse(text) } catch { return {} }
}

/** @param {import('node:http').IncomingMessage} req - request. @param {number} limit - max bytes. */
async function readRaw(req, limit) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw new Error('文件过大，最大 10MB')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

/** @param {string} path - request path. */
function routePath(path) {
  const clean = path.startsWith(PREFIX) ? path.slice(PREFIX.length) : path
  return clean === '' ? '/' : clean
}

/**
 * Build the prefix handler.
 * @param {import('./service.js').DouyinService} service - shared service.
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => Promise<void>}
 */
export function createHandler(service) {
  return async function handle(req, res) {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const path = routePath(url.pathname)
    const method = req.method ?? 'GET'
    try {
      if (method === 'GET' && (path === '/' || path === '/status')) {
        sendJson(res, 200, service.status())
        return
      }
      if (method === 'GET' && path === '/settings') {
        sendJson(res, 200, { settings: service.settingsView() })
        return
      }
      if (method === 'POST' && path === '/settings') {
        sendJson(res, 200, { settings: service.updateSettings(await readBody(req)) })
        return
      }
      if (method === 'POST' && path === '/search') {
        sendJson(res, 200, await service.search(await readBody(req)))
        return
      }
      if (method === 'GET' && path === '/video') {
        const target = url.searchParams.get('target') ?? ''
        sendJson(res, 200, await service.video(target, {
          capture: url.searchParams.get('capture') === '1',
          record: url.searchParams.get('record') === '1',
          withComments: url.searchParams.get('withComments') === '1',
          maxComments: 3,
        }))
        return
      }
      if (method === 'GET' && path === '/trend') {
        const target = url.searchParams.get('target') ?? ''
        const data = await service.video(target)
        sendJson(res, 200, { awemeId: data.video.awemeId, samples: data.samples, summary: data.summary })
        return
      }
      if (method === 'GET' && path === '/comments') {
        const target = url.searchParams.get('target') ?? ''
        const controller = new AbortController()
        res.once('close', () => { if (!res.writableEnded) controller.abort() })
        sendJson(res, 200, await service.comments(target, {
          pages: url.searchParams.get('pages') ?? 1,
          maxComments: url.searchParams.get('maxComments') ?? 20,
          includeReplies: url.searchParams.get('includeReplies') !== '0',
          full: url.searchParams.get('full') === '1',
          maxMainComments: url.searchParams.get('maxMainComments') ?? undefined,
          maxRepliesPerThread: url.searchParams.get('maxRepliesPerThread') ?? undefined,
          maxRepliesTotal: url.searchParams.get('maxRepliesTotal') ?? undefined,
          signal: controller.signal,
        }))
        return
      }
      if (method === 'POST' && path === '/export-history/save') {
        const input = await readBody(req, HISTORY_MAX_BODY)
        const csv = String(input.csv ?? '')
        const size = Buffer.byteLength(csv, 'utf8')
        if (csv === '') {
          sendJson(res, 400, { error: 'csv 不能为空' })
          return
        }
        if (size > HISTORY_MAX_CONTENT) {
          sendJson(res, 413, { error: '历史记录过大，未保存' })
          return
        }
        sendJson(res, 200, service.saveExportHistory({
          kind: input.kind,
          title: input.title,
          summary: input.summary,
          filename: input.filename,
          size,
          blob: gzipSync(Buffer.from(csv, 'utf8')),
        }))
        return
      }
      if (method === 'GET' && path === '/export-history/list') {
        const scope = url.searchParams.get('scope') ?? 'all'
        sendJson(res, 200, service.listExportHistory(scope, Number(url.searchParams.get('limit') ?? 50)))
        return
      }
      if (method === 'GET' && path === '/export-history/export') {
        const record = service.getExportHistory(Number(url.searchParams.get('id') ?? 0))
        sendCsv(res, gunzipSync(Buffer.from(record.blob)).toString('utf8'), record.filename)
        return
      }
      if (method === 'POST' && path === '/export-history/clear') {
        const input = await readBody(req)
        const scope = String(input.scope ?? '')
        if (scope === '') {
          sendJson(res, 400, { error: 'scope 必填' })
          return
        }
        sendJson(res, 200, service.clearExportHistory(scope))
        return
      }
      if (method === 'GET' && path === '/history') {
        sendJson(res, 200, service.history(Number(url.searchParams.get('limit') ?? 30)))
        return
      }
      if (method === 'POST' && path === '/history/clear') {
        sendJson(res, 200, service.clearHistory())
        return
      }
      if (method === 'GET' && path === '/usage') {
        sendJson(res, 200, await service.usage())
        return
      }
      if (method === 'GET' && path === '/health') {
        sendJson(res, 200, await service.healthCheck())
        return
      }
      if (method === 'GET' && path === '/watches') {
        sendJson(res, 200, { watches: service.listWatches() })
        return
      }
      if (method === 'POST' && path === '/watch') {
        const input = await readBody(req)
        const action = String(input.action ?? '')
        if (input.target === undefined) {
          sendJson(res, 400, { error: 'target 必填' })
          return
        }
        if (action === 'add') sendJson(res, 200, await service.addWatch(input.target, { days: input.days, hourlyDays: input.hourlyDays, intervalMinutes: input.intervalMinutes, note: input.note }))
        else if (action === 'remove') sendJson(res, 200, service.removeWatch(input.target))
        else if (action === 'pause') sendJson(res, 200, service.setWatchActive(input.target, false))
        else if (action === 'resume') sendJson(res, 200, service.setWatchActive(input.target, true))
        else if (action === 'update') sendJson(res, 200, service.setWatchDays(input.target, input.days))
        else if (action === 'schedule') sendJson(res, 200, service.setWatchSchedule(input.target, { days: input.days, hourlyDays: input.hourlyDays, intervalMinutes: input.intervalMinutes }))
        else sendJson(res, 400, { error: `未知 action: ${action}` })
        return
      }
      if (method === 'POST' && path === '/import-videos') {
        const raw = await readRaw(req, MAX_UPLOAD)
        const header = req.headers['x-filename']
        const encoded = Array.isArray(header) ? header[0] : header
        let filename = 'upload.csv'
        try { filename = decodeURIComponent(encoded ?? '') || filename } catch { /* keep default */ }
        sendJson(res, 200, importVideoFile(raw, filename))
        return
      }
      if (method === 'POST' && path === '/batch-video') {
        const input = await readBody(req)
        if (!Array.isArray(input.targets) || input.targets.length === 0) {
          sendJson(res, 400, { error: 'targets 必须是非空数组' })
          return
        }
        sendJson(res, 200, await service.batchVideos(input.targets, {
          watch: input.watch === true,
          capture: input.capture !== false,
          days: input.days,
          hourlyDays: input.hourlyDays,
          label: input.label,
          withComments: input.withComments === true,
          maxComments: input.maxComments,
        }))
        return
      }
      if (method === 'POST' && path === '/collect') {
        const input = await readBody(req)
        if (input.target === undefined) {
          sendJson(res, 400, { error: 'target 必填' })
          return
        }
        sendJson(res, 200, await service.collect(input.target, { source: 'manual', force: true }))
        return
      }
      if (method === 'POST' && path === '/collect-all') {
        sendJson(res, 200, await service.collectAll())
        return
      }
      if (method === 'GET' && path === '/export') {
        const target = url.searchParams.get('target') ?? ''
        const type = url.searchParams.get('type') === 'comments' ? 'comments' : 'snapshots'
        const file = type === 'comments'
          ? await service.exportCommentsCsv(target)
          : await service.exportSnapshotsCsv(target)
        sendCsv(res, file.content, file.filename)
        return
      }
      sendJson(res, 404, { error: 'not found' })
    } catch (error) {
      const isApi = error?.name === 'DouyinApiError'
      const code = typeof error?.code === 'string' ? error.code : isApi ? 'gateway_error' : 'douyin_error'
      sendJson(res, isApi ? 502 : 400, { error: error?.message ?? String(error), code })
    }
  }
}

export { PREFIX }
