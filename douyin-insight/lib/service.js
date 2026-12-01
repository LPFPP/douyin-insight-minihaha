/** Application service shared by agent tools and the panel's HTTP routes. */

import fs from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { normalizeProfile } from './api.js'
import { parseCsv } from './import.js'
import { parseAwemeId, hashtags, summarize, HOUR_MS, DAY_MS, clamp, toNumber } from './util.js'

/**
 * Plugin version straight from package.json, so the settings page never shows a
 * stale hand-written number.
 * @returns {string} semver, or an empty string when the file cannot be read.
 */
function pluginVersion() {
  try {
    const file = new URL('../package.json', import.meta.url)
    return String(JSON.parse(fs.readFileSync(file, 'utf8')).version ?? '')
  } catch { return '' }
}

const VERSION = pluginVersion()

const DEFAULT_SETTINGS = {
  apiBaseUrl: 'http://115.190.137.33:10158',
  searchApiKey: '',
  videoApiKey: '',
  commentApiKey: '',
  authorApiKey: '',
  intervalMinutes: 60,
  defaultWatchDays: 7,
  defaultHourlyDays: 3,
  requestTimeoutMs: 20000,
  maxWatches: 30,
}

const SETTING_KEYS = new Set(Object.keys(DEFAULT_SETTINGS))
/** Preview reads at most this much CSV text; the full file stays available by export. */
const PREVIEW_MAX_TEXT = 4 * 1024 * 1024
/** Preview returns at most this many data rows. */
const PREVIEW_MAX_ROWS = 500
const EXPORT_SCOPES = {
  keyword: ['keyword', 'keyword-comments', 'keyword-profiles'],
  link: ['link', 'link-comments', 'link-profiles'],
  comments: ['comments'],
}
const EXPORT_KINDS = new Set(Object.values(EXPORT_SCOPES).flat())
/** A creator's counters move slowly; reuse a stored profile within this window. */
const PROFILE_TTL_MS = 30 * 60 * 1000
/** One batch never spends more profile calls than a full keyword search returns. */
const PROFILE_BATCH_MAX = 1000
const KEY_FIELDS = {
  searchApiKey: '搜索',
  videoApiKey: '视频数据',
  commentApiKey: '评论',
  authorApiKey: '博主数据',
}

/** Business error with a stable machine code for tools and routes. */
export class ServiceError extends Error {
  /**
   * @param {string} message - human readable failure.
   * @param {string} code - stable code.
   */
  constructor(message, code = 'douyin_error') {
    super(message)
    this.name = 'ServiceError'
    this.code = code
  }
}

/** @param {unknown} value - candidate. @returns {object} plain object. */
function asRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

/** Mask a secret for display. */
function maskKey(key) {
  const text = String(key ?? '')
  if (text === '') return ''
  if (text.length <= 4) return '••••'
  return `${text.slice(0, 2)}••••${text.slice(-2)}`
}

/** Turn one `authors` row back into the profile shape the panel expects. */
function profileFromRow(row) {
  return {
    secUid: row.sec_uid,
    uid: row.uid,
    nickname: row.nickname,
    uniqueId: row.unique_id,
    signature: row.signature,
    avatarUrl: row.avatar_url,
    followerCount: Number(row.follower_count ?? 0),
    followingCount: Number(row.following_count ?? 0),
    awemeCount: Number(row.aweme_count ?? 0),
    totalFavorited: Number(row.total_favorited ?? 0),
    region: row.region,
    isSeriesUser: Number(row.is_series_user ?? 0) === 1,
    seriesCount: Number(row.series_count ?? 0),
    mixCount: Number(row.mix_count ?? 0),
    homeUrl: `https://www.douyin.com/user/${row.sec_uid}`,
    collectedAt: Number(row.fetched_at ?? 0),
  }
}

/**
 * Decode one stored export blob into workbook sheets. Records written before
 * the two-sheet exports are a plain CSV, so they come back as one sheet.
 * @param {string} text - gunzipped history payload.
 * @returns {Array<{name: string, csv: string}>} sheets.
 */
function decodeExportSheets(text) {
  const raw = String(text ?? '')
  if (raw.startsWith('{')) {
    try {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed?.sheets)) {
        const sheets = parsed.sheets
          .filter(sheet => sheet !== null && typeof sheet === 'object' && typeof sheet.csv === 'string')
          .map((sheet, index) => ({ name: String(sheet.name ?? `Sheet${index + 1}`), csv: sheet.csv }))
        if (sheets.length > 0) return sheets
      }
    } catch { /* not the envelope; treat it as CSV */ }
  }
  return [{ name: '数据', csv: raw }]
}

/** @param {string} ms - sleep helper. */
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

/** Core operations over the gateway, SQLite, and the monitor. */
export class DouyinService {
  /**
   * @param {{ db: import('./db.js').DouyinDB, api: import('./api.js').DouyinApi,
   *   config: Record<string, unknown>, logger?: { warn: Function, info: Function } }} options - dependencies.
   */
  constructor({ db, api, config, logger }) {
    this.db = db
    this.api = api
    this.config = asRecord(config)
    this.logger = logger ?? { warn: () => {}, info: () => {} }
    this.ticking = false
    this.lastTickAt = 0
    this.startedAt = Date.now()
  }

  /** Effective settings: defaults <- plugin config <- UI overrides. */
  settings() {
    const overrides = asRecord(this.db.getSetting('overrides'))
    const merged = { ...DEFAULT_SETTINGS, ...this.config, ...overrides }
    merged.apiBaseUrl = String(merged.apiBaseUrl ?? DEFAULT_SETTINGS.apiBaseUrl).trim()
    // Compatibility: a single legacy `apiKey` applies to every endpoint until
    // the user saves the three dedicated keys.
    const legacyKey = String(merged.apiKey ?? '').trim()
    delete merged.apiKey
    for (const field of Object.keys(KEY_FIELDS)) {
      merged[field] = String(merged[field] ?? '').trim() || legacyKey
    }
    merged.intervalMinutes = clamp(Math.round(toNumber(merged.intervalMinutes, 60)), 5, 1440)
    merged.defaultWatchDays = clamp(toNumber(merged.defaultWatchDays, 7), 0.25, 30)
    merged.defaultHourlyDays = clamp(toNumber(merged.defaultHourlyDays, 3), 0, 30)
    merged.requestTimeoutMs = clamp(Math.round(toNumber(merged.requestTimeoutMs, 20000)), 2000, 60000)
    merged.maxWatches = clamp(Math.round(toNumber(merged.maxWatches, 30)), 1, 200)
    return merged
  }

  /** Public settings view (secrets masked). */
  settingsView() {
    const settings = this.settings()
    const { searchApiKey, videoApiKey, commentApiKey, authorApiKey, ...rest } = settings
    return {
      ...rest,
      hasSearchKey: searchApiKey !== '',
      searchKeyPreview: maskKey(searchApiKey),
      hasVideoKey: videoApiKey !== '',
      videoKeyPreview: maskKey(videoApiKey),
      hasCommentKey: commentApiKey !== '',
      commentKeyPreview: maskKey(commentApiKey),
      hasAuthorKey: authorApiKey !== '',
      authorKeyPreview: maskKey(authorApiKey),
    }
  }

  /** @param {Record<string, unknown>} patch - partial settings to persist. */
  updateSettings(patch) {
    const candidate = asRecord(patch)
    const next = {}
    for (const [key, value] of Object.entries(candidate)) {
      if (!SETTING_KEYS.has(key) || key === 'requestTimeoutMs' || key === 'maxWatches') continue
      if (key === 'apiBaseUrl') {
        const url = String(value ?? '').trim().replace(/\/+$/, '')
        if (!/^https?:\/\//.test(url)) throw new ServiceError('接口地址必须以 http:// 或 https:// 开头', 'invalid_base_url')
        next.apiBaseUrl = url
      } else if (Object.hasOwn(KEY_FIELDS, key)) {
        const key_ = String(value ?? '').trim()
        if (key_ === '') throw new ServiceError(`${KEY_FIELDS[key]} Key 不能为空`, 'invalid_api_key')
        next[key] = key_
      } else if (key === 'intervalMinutes') {
        next.intervalMinutes = clamp(Math.round(toNumber(value, 60)), 5, 1440)
      } else if (key === 'defaultWatchDays') {
        next.defaultWatchDays = clamp(toNumber(value, 7), 0.25, 30)
      } else if (key === 'defaultHourlyDays') {
        next.defaultHourlyDays = clamp(toNumber(value, 3), 0, 30)
      }
    }
    const current = asRecord(this.db.getSetting('overrides'))
    this.db.setSetting('overrides', { ...current, ...next })
    return this.settingsView()
  }

  /** @param {string} target - URL or id. @returns {string} numeric id. */
  resolveId(target) {
    try { return parseAwemeId(target) } catch (error) {
      throw new ServiceError(error.message, 'invalid_target')
    }
  }

  /** @param {object} detail - normalized video. @param {number} now - capture time. */
  recordSnapshot(detail, now, source) {
    const createTime = detail.createTime > 0 ? detail.createTime : now
    this.db.insertSnapshot({
      awemeId: detail.awemeId,
      capturedAt: now,
      elapsedHours: (now - createTime) / HOUR_MS,
      playCount: detail.playCount,
      diggCount: detail.diggCount,
      commentCount: detail.commentCount,
      collectCount: detail.collectCount,
      shareCount: detail.shareCount,
      followerCount: detail.followerCount,
      source,
    })
    return {
      awemeId: detail.awemeId,
      capturedAt: now,
      elapsedHours: (now - createTime) / HOUR_MS,
      playCount: detail.playCount,
      diggCount: detail.diggCount,
      commentCount: detail.commentCount,
      collectCount: detail.collectCount,
      shareCount: detail.shareCount,
      source,
    }
  }

  /**
   * Fetch detail and record one snapshot.
   * @param {string} target - URL or id.
   * @param {{ source?: string, force?: boolean }} [options] - capture controls.
   */
  async collect(target, options = {}) {
    const awemeId = this.resolveId(target)
    const detail = await this.api.detail(awemeId)
    if (detail === null || detail.awemeId === '') {
      throw new ServiceError('接口未返回该视频的详情（可能已删除或设为私密）', 'video_not_found')
    }
    this.db.upsertVideo(detail, { detail: true })
    const now = Date.now()
    const last = this.db.latestSnapshot(awemeId)
    const fresh = last !== undefined && now - Number(last.captured_at) < 5 * 60000
    const snapshot = fresh && options.force !== true
      ? this.snapshotRow(last)
      : this.recordSnapshot(detail, now, options.source ?? 'manual')
    return { video: detail, snapshot, skipped: fresh && options.force !== true }
  }

  /** @param {object} row - snapshot row. */
  snapshotRow(row) {
    return {
      awemeId: row.aweme_id,
      capturedAt: row.captured_at,
      elapsedHours: row.elapsed_hours,
      playCount: row.play_count,
      diggCount: row.digg_count,
      commentCount: row.comment_count,
      collectCount: row.collect_count,
      shareCount: row.share_count,
      source: row.source,
    }
  }

  /**
   * Keyword search with optional play-count enrichment.
   * @param {{ keyword: string, count?: number, pages?: number, sortType?: string, publishTime?: string,
   *   enrich?: boolean, limit?: number, withComments?: boolean, maxCommentsPerVideo?: number,
   *   withProfiles?: boolean, signal?: AbortSignal }} input - query. `count` is the number of videos; `pages`/`limit` remain
   *   accepted for older callers.
   */
  async search(input) {
    const keyword = String(input.keyword ?? '').trim()
    if (keyword === '') throw new ServiceError('请输入搜索关键词', 'invalid_keyword')
    const requested = clamp(Math.round(toNumber(
      input.count,
      input.pages !== undefined ? toNumber(input.pages, 1) * 10 : toNumber(input.limit, 50),
    )), 1, 1000)
    const pages = clamp(Math.ceil(requested / 10), 1, 100)
    const limit = requested
    const sortType = String(input.sortType ?? '0')
    const publishTime = String(input.publishTime ?? '0')
    const collected = []
    const seen = new Set()
    let cursor = 0
    let searchId = ''
    let hasMore = true
    for (let page = 0; page < pages && hasMore; page++) {
      const result = await this.api.search({ keyword, cursor, searchId, sortType, publishTime, signal: input.signal })
      if (result.searchId !== '') searchId = result.searchId
      for (const item of result.items) {
        if (seen.has(item.awemeId)) continue
        seen.add(item.awemeId)
        collected.push(item)
      }
      cursor = result.cursor
      hasMore = result.hasMore
      if (!hasMore || result.items.length === 0) break
    }
    const picked = collected.slice(0, requested)
    const searchRowId = this.db.insertSearch(keyword, { sortType, publishTime, searchId, resultCount: picked.length })
    for (const item of picked) this.db.upsertVideo(item)
    this.db.insertSearchResults(searchRowId, picked)
    let enriched = 0
    if (input.enrich !== false) {
      const targets = picked.slice(0, limit)
      let nextIndex = 0
      const worker = async () => {
        while (nextIndex < targets.length && input.signal?.aborted !== true) {
          const item = targets[nextIndex++]
          try {
            const detail = await this.api.detail(item.awemeId)
            if (detail !== null) {
              // Never let a detail payload without sec_uid erase the creator id
              // the search card already carried: profile reads depend on it.
              if (detail.secUid === '') delete detail.secUid
              Object.assign(item, detail)
              this.db.upsertVideo(detail, { detail: true })
              enriched++
            }
          } catch (error) {
            this.logger.warn(`[douyin-insight] enrich ${item.awemeId} failed: ${error.message}`)
          }
          await sleep(120)
        }
      }
      await Promise.all(Array.from({ length: Math.min(3, targets.length) }, worker))
    }
    let profilesFetched = 0
    let profilesError = ''
    if (input.withProfiles === true) {
      const unique = []
      const seenIds = new Set()
      for (const item of picked) {
        const secUid = String(item.secUid ?? '')
        if (secUid === '' || seenIds.has(secUid)) continue
        seenIds.add(secUid)
        unique.push(secUid)
      }
      try {
        const bundle = await this.profiles(unique, { signal: input.signal })
        const bySecUid = new Map(bundle.items.map(entry => [entry.secUid, entry]))
        for (const item of picked) {
          const entry = bySecUid.get(String(item.secUid ?? ''))
          if (entry === undefined) continue
          if (entry.ok === true) {
            item.profile = entry.profile
            profilesFetched++
          } else {
            item.profileError = entry.error ?? '达人数据读取失败'
          }
        }
      } catch (error) {
        // A key problem must not throw away the videos already collected: keep
        // the search result and report the creator failure alongside it.
        profilesError = error?.message ?? String(error)
        for (const item of picked) item.profileError = profilesError
        this.logger.warn(`[douyin-insight] profiles for "${keyword}" failed: ${profilesError}`)
      }
    }
    let commentsFetched = 0
    if (input.withComments === true) {
      const perVideo = clamp(Math.round(toNumber(input.maxCommentsPerVideo, 3)), 1, 10)
      for (const item of picked.slice(0, limit)) {
        const payload = await this.commentPayload(item.awemeId, perVideo)
        item.comments = payload.comments
        item.commentsTotal = payload.commentsTotal
        item.commentsFetched = payload.commentsFetched
        item.commentsError = payload.commentsError
        if (payload.commentsError === null) commentsFetched++
        else this.logger.warn(`[douyin-insight] comments ${item.awemeId} failed: ${payload.commentsError}`)
        await sleep(200)
        if (input.signal?.aborted === true) break
      }
    }
    for (const item of picked) {
      item.hashtags = hashtags(item.desc)
      item.awemeUrl = `https://www.douyin.com/video/${item.awemeId}`
    }
    this.db.insertHistory('keyword', keyword, {
      keyword, sortType, publishTime, count: requested,
      withComments: input.withComments === true, withProfiles: input.withProfiles === true,
    }, picked.length)
    return {
      keyword,
      searchId,
      total: picked.length,
      enriched,
      profilesFetched,
      ...(profilesError === '' ? {} : { profilesError }),
      commentsFetched,
      items: picked,
      savedSearchId: searchRowId,
    }
  }

  /**
   * Resolve one target to an aweme id, following short share links when the
   * URL carries no numeric id.
   * @param {string} target - link or id.
   * @returns {Promise<string>} numeric aweme id.
   */
  async resolveTarget(target) {
    const text = String(target ?? '').trim()
    try { return parseAwemeId(text) } catch { /* try a redirect below */ }
    if (!/^https?:\/\//.test(text)) throw new ServiceError('无法从链接中识别视频 ID', 'invalid_target')
    try {
      const response = await fetch(text, {
        redirect: 'follow',
        signal: AbortSignal.timeout(10000),
        headers: { 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148' },
      })
      try { return parseAwemeId(response.url) } catch { /* inspect the body */ }
      const body = await response.text()
      for (const pattern of [/"aweme_id"\s*:\s*"(\d{6,25})"/, /aweme_id=(\d{6,25})/, /(?:video|note|slides)\/(\d{6,25})/]) {
        const match = pattern.exec(body)
        if (match !== null) return match[1]
      }
    } catch { /* fall through */ }
    throw new ServiceError('无法从该分享链接解析视频 ID，请使用完整视频链接', 'invalid_target')
  }

  /**
   * Fetch a batch of pasted links/ids. Each item is isolated: one failure does
   * not stop the rest.
   * @param {string[]} targets - links or aweme ids.
   * @param {{ watch?: boolean, capture?: boolean, days?: number }} [options] - batch mode.
   */
  async batchVideos(targets, options = {}) {
    const list = Array.isArray(targets) ? targets.map(item => String(item ?? '').trim()).filter(Boolean) : []
    const unique = []
    const seen = new Set()
    for (const target of list) {
      let key = target
      try { key = await this.resolveTarget(target) } catch { key = target }
      if (seen.has(key)) continue
      seen.add(key)
      unique.push({ target, key })
      if (unique.length >= 500) break
    }
    const results = []
    for (const entry of unique) {
      try {
        if (options.watch === true) {
          const added = await this.addWatch(entry.key, { days: options.days, hourlyDays: options.hourlyDays })
          const extra = options.withComments === true ? await this.commentPayload(entry.key, options.maxComments) : {}
          results.push({ target: entry.target, ok: true, awemeId: added.video.awemeId, video: added.video, watch: added.watch, watched: true, ...extra })
        } else {
          const data = await this.video(entry.key, {
            capture: options.capture !== false,
            withComments: options.withComments === true,
            maxComments: options.maxComments,
          })
          results.push({
            target: entry.target,
            ok: true,
            awemeId: data.video.awemeId,
            video: data.video,
            summary: data.summary,
            watch: data.watch,
            watched: false,
            comments: data.comments,
            commentsTotal: data.commentsTotal,
            commentsFetched: data.commentsFetched,
            commentsError: data.commentsError,
          })
        }
      } catch (error) {
        results.push({ target: entry.target, ok: false, error: error?.message ?? String(error) })
      }
      await sleep(150)
    }
    const succeeded = results.filter(item => item.ok).length
    this.db.insertHistory('batch', options.label ? String(options.label) : `批量 ${unique.length} 条`, {
      targets: unique.map(entry => entry.target),
      awemeIds: results.filter(item => item.ok).map(item => item.awemeId),
      watch: options.watch === true,
      comments: options.withComments === true,
    }, succeeded)
    return { total: unique.length, succeeded, results }
  }

  /**
   * Fetch a small comment bundle for one video without failing the caller when
   * the comment key or endpoint fails.
   * @param {string} awemeId - numeric id.
   * @param {number} maxComments - main comments to fetch.
   */
  async commentPayload(awemeId, maxComments = 3) {
    try {
      const bundle = await this.comments(awemeId, {
        pages: 1,
        maxComments: clamp(Math.round(toNumber(maxComments, 3)), 1, 10),
        includeReplies: true,
        save: true,
      })
      return {
        comments: bundle.threads,
        commentsTotal: bundle.total,
        commentsFetched: bundle.fetched,
        commentsError: null,
      }
    } catch (error) {
      return { comments: [], commentsTotal: 0, commentsFetched: 0, commentsError: error?.message ?? String(error) }
    }
  }

  /**
   * Read creator profiles for a batch of sec_uids, de-duplicated and cached.
   * A keyword result and a link result often share the same creator, so caching
   * matters as much as de-duplication: both save creator calls.
   * @param {string[]} secUids - creator ids, in display order.
   * @param {{ force?: boolean, signal?: AbortSignal }} [options] - cache/skip.
   * @returns {Promise<{total: number, fetched: number, cached: number,
   *   items: Array<{secUid: string, ok: boolean, cached: boolean, profile?: object, error?: string}>}>}
   */
  async profiles(secUids, options = {}) {
    const unique = []
    const seen = new Set()
    for (const raw of Array.isArray(secUids) ? secUids : []) {
      const id = String(raw ?? '').trim()
      if (id === '' || seen.has(id)) continue
      seen.add(id)
      unique.push(id)
      if (unique.length >= PROFILE_BATCH_MAX) break
    }
    const now = Date.now()
    const items = new Array(unique.length)
    const pending = []
    unique.forEach((secUid, index) => {
      const row = options.force === true ? undefined : this.db.getAuthor(secUid)
      if (row !== undefined && now - Number(row.fetched_at ?? 0) < PROFILE_TTL_MS) {
        items[index] = { secUid, ok: true, cached: true, profile: profileFromRow(row) }
      } else {
        pending.push({ secUid, index })
      }
    })
    // Only live reads need the key: a cache hit still serves results after the
    // key is removed, which keeps old exports reproducible.
    if (pending.length > 0 && this.settings().authorApiKey === '') {
      throw new ServiceError(
        '未配置博主数据 Key，无法采集达人主页数据。请在「设置 → 抖音洞察 → 设置」里填写博主数据 Key（网关按接口授权，视频数据 Key 不能调用 /douyin/profile）',
        'author_key_missing',
      )
    }
    let fetched = 0
    let fatal = ''
    let next = 0
    // Two workers: the creator endpoint is slower than the video one and one
    // call at a time would make a 200-link batch visibly stall.
    const worker = async () => {
      while (next < pending.length && options.signal?.aborted !== true) {
        const entry = pending[next++]
        try {
          const body = await this.api.profile(entry.secUid)
          const profile = normalizeProfile(body.data)
          if (profile === null) throw new Error('接口没有返回博主数据')
          this.db.upsertAuthor(profile)
          items[entry.index] = { secUid: entry.secUid, ok: true, cached: false, profile }
          fetched++
        } catch (error) {
          const message = error?.message ?? String(error)
          // A permission answer is about the key, not about one creator: stop
          // the batch so the panel shows one actionable error, not N red rows.
          if (/无权限|authorization|unauthori[sz]ed/i.test(message)) {
            fatal = message
            break
          }
          items[entry.index] = {
            secUid: entry.secUid,
            ok: false,
            cached: false,
            error: message,
          }
        }
        await sleep(150)
      }
    }
    await Promise.all([worker(), worker()])
    if (fatal !== '') {
      throw new ServiceError(
        `博主数据 Key 无权读取达人主页（/douyin/profile）：${fatal}。请在设置里换一把有该接口权限的 Key`,
        'author_key_invalid',
      )
    }
    const resolved = items.filter(item => item !== undefined)
    return {
      total: unique.length,
      fetched,
      cached: resolved.filter(item => item.cached === true).length,
      items: resolved,
    }
  }

  /**
   * Read one video with its trend.
   * @param {string} target - URL or id.
   * @param {{ capture?: boolean, withComments?: boolean, maxComments?: number,
   *   withProfiles?: boolean }} [options] - capture/comments/creator.
   */
  async video(target, options = {}) {
    const awemeId = await this.resolveTarget(target)
    let video = this.db.getVideo(awemeId)
    if (video === undefined || video.last_detail_at === null || video.last_detail_at === undefined) {
      const detail = await this.api.detail(awemeId)
      if (detail === null) throw new ServiceError('未找到该视频', 'video_not_found')
      this.db.upsertVideo(detail, { detail: true })
      video = this.db.getVideo(awemeId)
    }
    const history = {
      target: String(target), awemeId,
      withComments: options.withComments === true, withProfiles: options.withProfiles === true,
    }
    const extras = async secUid => ({
      ...(options.withProfiles === true ? await this.profilePayload(secUid) : {}),
      ...(options.withComments === true ? await this.commentPayload(awemeId, options.maxComments) : {}),
    })
    if (options.capture === true) {
      const result = await this.collect(awemeId, { source: 'manual' })
      if (options.record === true) this.db.insertHistory('link', String(target), history, 1)
      return {
        video: this.videoView(result.video),
        watch: this.watchView(awemeId),
        captureSkipped: result.skipped === true,
        ...await extras(result.video.secUid ?? video.sec_uid),
        ...this.trendData(awemeId),
      }
    }
    const detail = toDetail(video)
    if (options.record === true) this.db.insertHistory('link', String(target), history, 1)
    return {
      video: this.videoView(detail),
      watch: this.watchView(awemeId),
      ...await extras(detail.secUid),
      ...this.trendData(awemeId),
    }
  }

  /**
   * Read one creator profile without failing the caller, for single-video reads.
   * @param {string} secUid - creator id from the video payload.
   * @returns {Promise<{profile?: object, profileError?: string}>} profile or its failure.
   */
  async profilePayload(secUid) {
    const id = String(secUid ?? '').trim()
    if (id === '') return { profileError: '缺少 sec_uid，无法读取达人主页' }
    try {
      const bundle = await this.profiles([id])
      const entry = bundle.items[0]
      if (entry === undefined) return { profileError: '没有返回达人数据' }
      return entry.ok === true ? { profile: entry.profile } : { profileError: entry.error ?? '达人数据读取失败' }
    } catch (error) {
      return { profileError: error?.message ?? String(error) }
    }
  }

  /** @param {object} detail - normalized video. */
  videoView(detail) {
    return {
      ...detail,
      hashtags: hashtags(detail.desc),
      awemeUrl: `https://www.douyin.com/video/${detail.awemeId}`,
      publishAt: detail.createTime,
      elapsedHours: detail.createTime > 0 ? (Date.now() - detail.createTime) / HOUR_MS : null,
    }
  }

  /** @param {string} awemeId - video id. */
  trendData(awemeId) {
    const rows = this.db.snapshots(awemeId)
    const samples = []
    let previous = null
    for (const row of rows) {
      const sample = {
        capturedAt: row.captured_at,
        elapsedHours: row.elapsed_hours,
        playCount: row.play_count,
        diggCount: row.digg_count,
        commentCount: row.comment_count,
        collectCount: row.collect_count,
        shareCount: row.share_count,
        source: row.source,
      }
      if (previous !== null) {
        const hours = (sample.capturedAt - previous.capturedAt) / HOUR_MS
        sample.playDelta = Math.max(0, sample.playCount - previous.playCount)
        sample.playPerHour = hours > 0 ? sample.playDelta / hours : 0
      }
      previous = sample
      samples.push(sample)
    }
    return { samples, summary: summarize(rows) }
  }

  /**
   * Decide the collection phase from publication age.
   * @param {object} row - watch row shape (`days`, `hourly_days`, `interval_minutes`).
   * @param {number|null} elapsedHours - age since publication.
   * @param {object} settings - effective settings.
   * @returns {{phase: 'hourly'|'daily'|'completed', minutes: number}} phase and next interval.
   */
  phaseFor(row, elapsedHours, settings) {
    const totalHours = Number(row.days) * 24
    if (elapsedHours !== null && elapsedHours > totalHours) return { phase: 'completed', minutes: 0 }
    const hourlyHours = Math.max(0, Number(row.hourly_days ?? 0)) * 24
    if (elapsedHours === null || elapsedHours <= hourlyHours) {
      return { phase: 'hourly', minutes: Math.max(5, Number(row.interval_minutes) || settings.intervalMinutes) }
    }
    return { phase: 'daily', minutes: 1440 }
  }

  /** @param {string} awemeId - video id. */
  watchView(awemeId) {
    const row = this.db.getWatch(awemeId)
    if (row === undefined) return null
    const latest = this.db.latestSnapshot(awemeId)
    const createTime = Number(this.db.getVideo(awemeId)?.create_time ?? 0)
    const now = Date.now()
    const elapsedHours = createTime > 0 ? Math.max(0, (now - createTime) / HOUR_MS) : null
    const horizon = Number(row.days) * 24
    const hourlyDays = Math.min(Number(row.days), Math.max(0, Number(row.hourly_days ?? row.days)))
    const phase = this.phaseFor(row, elapsedHours, this.settings())
    return {
      awemeId,
      days: Number(row.days),
      hourlyDays,
      dailyDays: Math.max(0, Number(row.days) - hourlyDays),
      phase: phase.phase,
      phaseMinutes: phase.minutes,
      intervalMinutes: Number(row.interval_minutes),
      note: row.note,
      active: Number(row.active) === 1,
      completedAt: row.completed_at,
      nextDueAt: row.next_due_at,
      lastCollectAt: row.last_collect_at,
      lastError: row.last_error,
      sampleCount: this.db.snapshotCount(awemeId),
      elapsedHours,
      progress: elapsedHours === null ? 0 : clamp(elapsedHours / horizon, 0, 1),
      latest: latest === undefined ? null : this.snapshotRow(latest),
    }
  }

  /**
   * Collect one snapshot for every active watch, regardless of its due time.
   * Used by the panel's "collect all" action.
   */
  async collectAll() {
    const settings = this.settings()
    const rows = this.db.listWatches().filter(row => Number(row.active) === 1)
    const results = []
    for (const row of rows) {
      try {
        const collected = await this.collect(row.aweme_id, { source: 'manual' })
        const phase = this.phaseFor(row, collected.snapshot.elapsedHours, settings)
        if (phase.phase === 'completed') this.db.completeWatch(row.aweme_id)
        else this.db.markCollected(row.aweme_id, Date.now() + phase.minutes * 60000)
        results.push({ awemeId: row.aweme_id, ok: true, elapsedHours: collected.snapshot.elapsedHours, skipped: collected.skipped })
      } catch (error) {
        this.db.markFailed(row.aweme_id, error.message, Date.now() + 10 * 60000)
        results.push({ awemeId: row.aweme_id, ok: false, error: error.message })
      }
      await sleep(250)
    }
    return { checked: rows.length, collected: results.filter(item => item.ok).length, results }
  }

  /** @param {string} target - URL or id. @param {number} days - new horizon. */
  setWatchDays(target, days) {
    const row = this.db.getWatch(this.resolveId(target))
    if (row === undefined) throw new ServiceError('该视频不在监控列表中', 'watch_not_found')
    return this.setWatchSchedule(target, { days, hourlyDays: row.hourly_days })
  }

  /**
   * Set a per-video schedule: total days and how many of them use the hourly phase.
   * @param {string} target - URL or id.
   * @param {{days?: number, hourlyDays?: number}} schedule - schedule.
   */
  setWatchSchedule(target, schedule = {}) {
    const awemeId = this.resolveId(target)
    const row = this.db.getWatch(awemeId)
    if (row === undefined) throw new ServiceError('该视频不在监控列表中', 'watch_not_found')
    const days = clamp(Math.round(toNumber(schedule.days, row.days)), 1, 30)
    const hourlyDays = clamp(Math.round(toNumber(schedule.hourlyDays, row.hourly_days ?? days)), 0, days)
    const intervalMinutes = clamp(Math.round(toNumber(schedule.intervalMinutes, row.interval_minutes ?? 60)), 5, 1440)
    this.db.setWatchSchedule(awemeId, days, hourlyDays, intervalMinutes)
    const settings = this.settings()
    const createTime = Number(this.db.getVideo(awemeId)?.create_time ?? 0)
    const elapsed = createTime > 0 ? (Date.now() - createTime) / HOUR_MS : null
    const phase = this.phaseFor({ ...row, days, hourly_days: hourlyDays, interval_minutes: intervalMinutes }, elapsed, settings)
    if (phase.phase === 'completed') {
      this.db.completeWatch(awemeId)
    } else {
      this.db.setWatchActive(awemeId, true)
      this.db.markCollected(awemeId, Date.now() + phase.minutes * 60000)
    }
    return { awemeId, watch: this.watchView(awemeId) }
  }

  /** @param {string} target - URL or id. @param {{days?: number, note?: string}} [options] - watch config. */
  async addWatch(target, options = {}) {
    const awemeId = this.resolveId(target)
    const settings = this.settings()
    const days = clamp(Math.round(toNumber(options.days, settings.defaultWatchDays)), 1, 30)
    const hourlyDays = clamp(Math.round(toNumber(options.hourlyDays, settings.defaultHourlyDays)), 0, days)
    const intervalMinutes = clamp(Math.round(toNumber(options.intervalMinutes, settings.intervalMinutes)), 5, 1440)
    if (this.db.getWatch(awemeId) === undefined && this.db.listWatches().length >= settings.maxWatches) {
      throw new ServiceError(`监控数量已达上限（${settings.maxWatches}），请先移除部分视频`, 'watch_limit')
    }
    const collected = await this.collect(awemeId, { source: 'watch-start', force: true })
    const now = Date.now()
    const phase = this.phaseFor(
      { days, hourly_days: hourlyDays, interval_minutes: intervalMinutes },
      collected.snapshot.elapsedHours,
      settings,
    )
    this.db.upsertWatch(awemeId, {
      days,
      hourlyDays,
      intervalMinutes,
      note: String(options.note ?? ''),
      nextDueAt: now + (phase.minutes || intervalMinutes) * 60000,
    })
    if (phase.phase === 'completed') this.db.completeWatch(awemeId)
    return {
      video: this.videoView(collected.video),
      watch: this.watchView(awemeId),
      message: `已加入监控：T+${days} 天，前 ${hourlyDays} 天按小时、后 ${Math.max(0, days - hourlyDays)} 天按天`,
    }
  }

  /** @param {string} target - URL or id. */
  removeWatch(target) {
    const awemeId = this.resolveId(target)
    const existed = this.db.getWatch(awemeId) !== undefined
    this.db.removeWatch(awemeId)
    return { awemeId, removed: existed }
  }

  /**
   * Compact content-breakdown payload: video metadata, trend summary, recent
   * samples, hashtags, and top comment threads.
   * @param {string} target - URL or id.
   * @param {{maxComments?: number}} [options] - comment depth.
   */
  async report(target, options = {}) {
    const data = await this.video(target)
    const maxComments = clamp(Math.round(toNumber(options.maxComments, 10)), 1, 20)
    let comments = null
    try {
      comments = await this.comments(target, { pages: 1, maxComments, includeReplies: true, save: true })
    } catch (error) {
      comments = { error: error.message, threads: [] }
    }
    return {
      video: data.video,
      summary: data.summary,
      samples: data.samples.slice(-72),
      hashtags: data.video.hashtags,
      topComments: comments.threads ?? [],
      commentsError: comments.error,
    }
  }

  /** @param {string} target - URL or id. @param {boolean} active - desired state. */
  setWatchActive(target, active) {
    const awemeId = this.resolveId(target)
    if (this.db.getWatch(awemeId) === undefined) throw new ServiceError('该视频不在监控列表中', 'watch_not_found')
    this.db.setWatchActive(awemeId, active)
    if (active) {
      const settings = this.settings()
      const row = this.db.getWatch(awemeId)
      const createTime = Number(this.db.getVideo(awemeId)?.create_time ?? 0)
      const elapsed = createTime > 0 ? (Date.now() - createTime) / HOUR_MS : null
      const phase = this.phaseFor(row, elapsed, settings)
      this.db.markCollected(awemeId, Date.now() + (phase.minutes || settings.intervalMinutes) * 60000)
    }
    return { awemeId, watch: this.watchView(awemeId) }
  }

  /** @returns {object[]} monitor cards. */
  listWatches() {
    return this.db.listWatches().map(row => {
      const watch = this.watchView(row.aweme_id)
      const video = toDetail(row)
      return {
        awemeId: row.aweme_id,
        description: row.description ?? '',
        nickname: row.nickname ?? '',
        coverUrl: row.cover_url ?? '',
        createTime: row.create_time ?? 0,
        hashtags: hashtags(row.description ?? ''),
        days: watch?.days ?? 7,
        hourlyDays: watch?.hourlyDays ?? 0,
        dailyDays: watch?.dailyDays ?? 0,
        phase: watch?.phase ?? 'hourly',
        phaseMinutes: watch?.phaseMinutes ?? 60,
        intervalMinutes: watch?.intervalMinutes ?? 60,
        active: watch?.active ?? false,
        completedAt: watch?.completedAt ?? null,
        nextDueAt: watch?.nextDueAt ?? null,
        lastError: watch?.lastError ?? null,
        sampleCount: watch?.sampleCount ?? 0,
        elapsedHours: watch?.elapsedHours ?? null,
        progress: watch?.progress ?? 0,
        latest: watch?.latest ?? null,
        status: watch === null ? 'missing' : watch.lastError !== null ? 'error'
          : !watch.active || watch.phase === 'completed' ? 'completed' : 'collecting',
        video: this.videoView(video),
      }
    })
  }

  /**
   * Fetch main comments and replies. Normal mode caps main comments and takes
   * one reply page per thread; `full` follows every main page and every reply
   * page with protective caps so one huge video cannot run forever.
   * @param {string} target - URL or id.
   * @param {{ pages?: number, maxComments?: number, includeReplies?: boolean, save?: boolean,
   *   full?: boolean, maxMainComments?: number, maxRepliesPerThread?: number,
   *   maxRepliesTotal?: number, signal?: AbortSignal }} [options] - comment options.
   *   In full mode, 0 for a reply cap means unlimited.
   */
  async comments(target, options = {}) {
    const awemeId = await this.resolveTarget(target)
    const full = options.full === true
    const pages = clamp(Math.round(toNumber(options.pages, 1)), 1, 5)
    const maxComments = clamp(Math.round(toNumber(options.maxComments, 20)), 1, 50)
    const includeReplies = options.includeReplies !== false
    const save = options.save !== false
    const mainCap = full
      ? clamp(Math.round(toNumber(options.maxMainComments, 2000)), 1, 5000)
      : maxComments
    const replyPerThreadRaw = options.maxRepliesPerThread === undefined
      ? 500
      : Math.round(toNumber(options.maxRepliesPerThread, 500))
    const replyTotalRaw = options.maxRepliesTotal === undefined
      ? 2000
      : Math.round(toNumber(options.maxRepliesTotal, 2000))
    const replyCapPerThread = full
      ? (replyPerThreadRaw <= 0 ? Number.POSITIVE_INFINITY : clamp(replyPerThreadRaw, 1, 50000))
      : 30
    const replyCapTotal = full
      ? (replyTotalRaw <= 0 ? Number.POSITIVE_INFINITY : clamp(replyTotalRaw, 1, 200000))
      : Number.MAX_SAFE_INTEGER
    const pageLimit = full ? 500 : pages
    const threads = []
    let cursor = ''
    let hasMore = true
    let total = 0
    let replyFetched = 0
    let mainTruncated = false
    let repliesTruncated = false
    for (let page = 0; page < pageLimit && hasMore && threads.length < mainCap; page++) {
      if (options.signal?.aborted) { mainTruncated = true; break }
      const result = await this.api.comments(awemeId, cursor)
      total = result.total
      if (result.comments.length === 0) break
      for (const comment of result.comments) {
        if (threads.length >= mainCap) { mainTruncated = true; break }
        const thread = { ...comment, replies: [] }
        if (save) this.db.upsertComment(comment)
        if (includeReplies && comment.replyTotal > 0) {
          if (full) {
            if (replyFetched >= replyCapTotal) {
              thread.repliesTruncated = true
              repliesTruncated = true
            } else {
              let replyCursor = ''
              let replyHasMore = true
              let replyPages = 0
              try {
                while (replyHasMore && thread.replies.length < replyCapPerThread
                  && replyFetched < replyCapTotal && replyPages < 1000) {
                  if (options.signal?.aborted) {
                    thread.repliesTruncated = true
                    repliesTruncated = true
                    break
                  }
                  const replies = await this.api.replies(awemeId, comment.cid, replyCursor)
                  const batch = replies.comments
                  thread.replies.push(...batch)
                  replyFetched += batch.length
                  if (save) for (const reply of batch) this.db.upsertComment(reply)
                  replyCursor = replies.cursor
                  replyHasMore = replies.hasMore && batch.length > 0
                  replyPages++
                  if (replyHasMore) await sleep(80)
                }
              } catch (error) {
                thread.replyError = error.message
              }
              if (replyHasMore) {
                thread.repliesTruncated = true
                repliesTruncated = true
              }
            }
          } else {
            try {
              const replies = await this.api.replies(awemeId, comment.cid, '')
              thread.replies = replies.comments.slice(0, 30)
              if (save) for (const reply of thread.replies) this.db.upsertComment(reply)
              await sleep(120)
            } catch (error) {
              thread.replyError = error.message
            }
          }
        }
        threads.push(thread)
      }
      if (threads.length >= mainCap) {
        mainTruncated = total > 0 ? threads.length < total : true
        break
      }
      cursor = result.cursor
      hasMore = result.hasMore
      if (!hasMore) break
      if (full) await sleep(80)
    }
    if (full && hasMore) mainTruncated = total === 0 || threads.length < total
    return {
      awemeId,
      total,
      threads,
      fetched: threads.length,
      full,
      ...(full ? { mainTruncated, repliesTruncated, replyFetched } : {}),
    }
  }

  /** Run due monitor work serially with a small per-tick budget. */
  async tick(options = {}) {
    if (this.ticking) return { skipped: true, reason: 'already-running' }
    this.ticking = true
    this.lastTickAt = Date.now()
    const settings = this.settings()
    const now = Date.now()
    const due = this.db.dueWatches(now)
    const budget = clamp(Math.round(toNumber(options.budget, 5)), 1, 20)
    const results = []
    try {
      for (const row of due.slice(0, budget)) {
        const awemeId = row.aweme_id
        try {
          const detail = await this.api.detail(awemeId)
          if (detail === null) throw new Error('detail empty')
          this.db.upsertVideo(detail, { detail: true })
          const capturedAt = Date.now()
          const snapshot = this.recordSnapshot(detail, capturedAt, 'monitor')
          const phase = this.phaseFor(row, snapshot.elapsedHours, settings)
          if (phase.phase === 'completed') {
            this.db.completeWatch(awemeId)
          } else {
            this.db.markCollected(awemeId, capturedAt + phase.minutes * 60000)
          }
          results.push({ awemeId, ok: true, elapsedHours: snapshot.elapsedHours })
        } catch (error) {
          this.db.markFailed(awemeId, error.message, Date.now() + 10 * 60000)
          results.push({ awemeId, ok: false, error: error.message })
        }
        await sleep(350)
      }
    } finally {
      this.ticking = false
    }
    return { checked: due.length, collected: results.length, results }
  }

  /** @param {string} target - URL or id. */
  async exportSnapshotsCsv(target) {
    const awemeId = this.resolveId(target)
    const video = this.db.getVideo(awemeId)
    const rows = this.db.snapshots(awemeId)
    const header = ['aweme_id', 'desc', 'captured_at', 'elapsed_hours', 'play_count', 'digg_count', 'comment_count', 'collect_count', 'share_count']
    const lines = [header.join(',')]
    for (const row of rows) {
      lines.push([
        awemeId, csvCell(video?.description ?? ''), new Date(row.captured_at).toISOString(),
        row.elapsed_hours.toFixed(2), row.play_count, row.digg_count, row.comment_count,
        row.collect_count, row.share_count,
      ].join(','))
    }
    return { filename: `douyin-${awemeId}-snapshots.csv`, content: `\uFEFF${lines.join('\n')}`, rows: rows.length }
  }

  /** @param {string} target - URL or id. */
  async exportCommentsCsv(target) {
    const awemeId = this.resolveId(target)
    const rows = this.db.allComments(awemeId)
    const header = ['cid', 'aweme_id', 'parent_cid', 'nickname', 'text', 'digg_count', 'reply_total', 'create_time', 'ip_label']
    const lines = [header.join(',')]
    for (const row of rows) {
      lines.push([
        row.cid, row.aweme_id, row.parent_cid, csvCell(row.nickname), csvCell(row.text),
        row.digg_count, row.reply_total, new Date(row.create_time).toISOString(), csvCell(row.ip_label),
      ].join(','))
    }
    return { filename: `douyin-${awemeId}-comments.csv`, content: `\uFEFF${lines.join('\n')}`, rows: rows.length }
  }

  /** @param {'search'|'video'|'comment'|'author'} kind - key role used by one successful gateway call. */
  noteCall(kind) {
    if (kind === 'search' || kind === 'video' || kind === 'comment' || kind === 'author') this.db.noteKeyCall(kind)
  }

  /**
   * Read the gateway's remaining balance for every configured key and join it
   * with the plugin's own successful-call counters.
   * @returns {Promise<{keys: Record<string, object>, checkedAt: number}>} per-key usage.
   */
  async usage() {
    const settings = this.settings()
    const stored = this.db.keyUsage()
    const config = {
      search: settings.searchApiKey,
      video: settings.videoApiKey,
      comment: settings.commentApiKey,
      author: settings.authorApiKey,
    }
    const keys = {}
    for (const [kind, key] of Object.entries(config)) {
      const row = stored[kind] ?? { calls: 0, last_used_at: null, last_remaining: null, last_checked_at: null }
      const entry = {
        configured: key !== '',
        used: row.calls,
        lastUsedAt: row.last_used_at,
        remaining: row.last_remaining,
        checkedAt: row.last_checked_at,
        error: null,
      }
      if (key === '') {
        entry.error = '未配置 Key'
      } else {
        try {
          entry.remaining = await this.api.remainingQuota(kind)
          entry.checkedAt = Date.now()
          this.db.setKeyRemaining(kind, entry.remaining)
        } catch (error) {
          entry.error = error?.message ?? String(error)
        }
      }
      keys[kind] = entry
    }
    return { keys, checkedAt: Date.now() }
  }

  /** Probe the gateway with one public video, surfacing quota or auth failures. */
  async healthCheck() {
    const keys = {}
    const probeId = '7622684417278748584'
    const probe = async (name, operation) => {
      try {
        const result = await operation()
        keys[name] = { ok: true, message: '连接正常' }
        return result
      } catch (error) {
        keys[name] = { ok: false, message: error?.message ?? String(error) }
        return null
      }
    }
    await probe('search', () => this.api.search({ keyword: '猫', pages: 1, limit: 1, enrich: false }))
    const detail = await probe('video', () => this.api.detail(probeId))
    await probe('comment', () => this.api.comments(probeId, ''))
    // The blogger key is optional, so only spend a call on it when it is set.
    if (this.settings().authorApiKey !== '') {
      const secUid = String(detail?.secUid ?? '')
      await probe('author', () => {
        if (secUid === '') throw new Error('测试视频缺少 sec_uid，无法验证博主数据 Key')
        return this.api.profile(secUid)
      })
    }
    return { ok: Object.values(keys).every(item => item.ok), keys }
  }

  /** @param {number} [limit] - newest rows. @returns {{items: object[]}} fetch history. */
  history(limit = 30) {
    return { items: this.db.listHistory(limit) }
  }

  clearHistory() {
    this.db.clearHistory()
    return { ok: true, cleared: true }
  }

  /**
   * Persist one compressed CSV snapshot for the panel's history list.
   * @param {{kind: string, title: string, summary: string, filename: string,
   *   size: number, blob: Buffer|Uint8Array}} entry - export row.
   * @returns {{id: number}} inserted history id.
   */
  saveExportHistory(entry) {
    const kind = String(entry.kind ?? '')
    if (!EXPORT_KINDS.has(kind)) throw new ServiceError('未知的历史类型', 'invalid_history_kind')
    const id = this.db.insertExportHistory({
      kind,
      title: String(entry.title ?? '').slice(0, 300),
      summary: String(entry.summary ?? '').slice(0, 500),
      filename: String(entry.filename ?? 'douyin-export.csv').slice(0, 200),
      size: entry.size,
      blob: entry.blob,
      createdAt: Date.now(),
    })
    return { id }
  }

  /** @param {string} scope - keyword|link|comments|all. @param {number} [limit] - newest rows. */
  listExportHistory(scope, limit = 50) {
    const kinds = scope === 'all'
      ? [...new Set(Object.values(EXPORT_SCOPES).flat())]
      : (EXPORT_SCOPES[scope] ?? [])
    return { items: this.db.listExportHistory(kinds, limit) }
  }

  /** @param {number} id - history row id. */
  getExportHistory(id) {
    const row = this.db.getExportHistory(id)
    if (row === null) throw new ServiceError('历史记录不存在', 'history_not_found')
    return row
  }

  /**
   * Decode one saved history record into the sheets it exports as.
   * @param {number} id - history row id.
   * @returns {{filename: string, sheets: Array<{name: string, csv: string}>}} workbook payload.
   */
  exportHistorySheets(id) {
    const row = this.getExportHistory(id)
    let text = ''
    try {
      text = gunzipSync(Buffer.from(row.blob)).toString('utf8')
    } catch {
      throw new ServiceError('历史记录已损坏，无法读取', 'history_corrupt')
    }
    return { filename: row.filename, sheets: decodeExportSheets(text) }
  }

  /**
   * Read one saved history sheet as a table preview.
   * @param {number} id - history row id.
   * @param {number} [limit] - data rows to return after the header row.
   * @param {number} [sheetIndex] - which sheet, for records holding several.
   * @returns {object} header, rows, sheet names, and whether the preview was cut short.
   */
  previewExportHistory(id, limit = 200, sheetIndex = 0) {
    const row = this.getExportHistory(id)
    let text = ''
    try {
      text = gunzipSync(Buffer.from(row.blob)).toString('utf8')
    } catch {
      throw new ServiceError('历史记录已损坏，无法读取', 'history_corrupt')
    }
    const sheets = decodeExportSheets(text)
    const index = Math.max(0, Math.min(sheets.length - 1, Math.round(toNumber(sheetIndex, 0))))
    const sheet = sheets[index]
    let csv = sheet.csv
    const cut = csv.length > PREVIEW_MAX_TEXT
    if (cut) csv = csv.slice(0, PREVIEW_MAX_TEXT)
    const table = parseCsv(csv)
    if (table.length > 0 && table[table.length - 1].length === 1 && table[table.length - 1][0] === '') table.pop()
    const columns = table.length > 0 ? table[0] : []
    const body = table.slice(1)
    const max = Math.max(1, Math.min(PREVIEW_MAX_ROWS, Number(limit) || 200))
    return {
      id: row.id,
      kind: row.kind,
      title: row.title,
      summary: row.summary,
      filename: row.filename,
      size: row.size,
      createdAt: row.createdAt,
      sheetNames: sheets.map(item => item.name),
      sheet: index,
      columns,
      rows: body.slice(0, max),
      totalRows: body.length,
      truncated: cut || body.length > max,
    }
  }

  /** @param {string} scope - keyword|link|comments|all. */
  clearExportHistory(scope) {
    const kinds = scope === 'all'
      ? [...new Set(Object.values(EXPORT_SCOPES).flat())]
      : (EXPORT_SCOPES[scope] ?? [])
    return { cleared: this.db.clearExportHistory(kinds) }
  }

  /** @returns {object} panel status payload. */
  status() {
    const watches = this.listWatches()
    return {
      ok: true,
      version: VERSION,
      settings: this.settingsView(),
      counts: this.db.counts(),
      dbPath: this.db.file,
      monitor: {
        ticking: this.ticking,
        lastTickAt: this.lastTickAt,
        active: watches.filter(watch => watch.active).length,
        completed: watches.filter(watch => !watch.active).length,
        due: watches.filter(watch => watch.active && watch.nextDueAt !== null && watch.nextDueAt <= Date.now()).length,
        startedAt: this.startedAt,
      },
      watches,
      serverTime: Date.now(),
    }
  }
}

/** @param {object} row - SQLite video row. */
function toDetail(row) {
  return {
    awemeId: row.aweme_id,
    desc: row.description ?? '',
    createTime: row.create_time ?? 0,
    authorUid: row.author_uid ?? '',
    nickname: row.nickname ?? '',
    secUid: row.sec_uid ?? '',
    followerCount: row.follower_count ?? 0,
    playCount: row.last_play ?? 0,
    diggCount: row.last_digg ?? 0,
    commentCount: row.last_comment ?? 0,
    collectCount: row.last_collect ?? 0,
    shareCount: row.last_share ?? 0,
    shareUrl: row.share_url ?? '',
    coverUrl: row.cover_url ?? '',
    duration: row.duration ?? 0,
    ipAttribution: row.ip_attribution ?? null,
  }
}

/** @param {unknown} value - CSV cell. */
function csvCell(value) {
  const text = String(value ?? '')
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}
