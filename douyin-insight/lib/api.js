/** Minimal client for the Douyin data gateway documented in docs/API.md. */

const DEFAULT_TIMEOUT_MS = 20000

/** Error carrying the gateway's business code when one is returned. */
export class DouyinApiError extends Error {
  /**
   * @param {string} message - human readable failure.
   * @param {{ code?: number, status?: number, path?: string }} [meta] - gateway diagnostics.
   */
  constructor(message, meta = {}) {
    super(message)
    this.name = 'DouyinApiError'
    this.code = meta.code
    this.status = meta.status
    this.path = meta.path
  }
}

/**
 * @typedef {object} DouyinSettings
 * @property {string} apiBaseUrl
 * @property {string} searchApiKey
 * @property {string} videoApiKey
 * @property {string} commentApiKey
 * @property {string} authorApiKey
 * @property {number} requestTimeoutMs
 */

/**
 * Finite number, else the fallback. The gateway sometimes returns text in a
 * numeric field (a sec_uid, a formatted count), and Number() would hand NaN to
 * node:sqlite, which binds it as NULL and trips a NOT NULL constraint.
 * @param {unknown} value - raw field.
 * @param {number} [fallback] - value when the field is not numeric.
 */
function num(value, fallback = 0) {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

/** Normalise one gateway video payload into the plugin's own shape. */
function normalizeVideo(data) {
  if (data === null || typeof data !== 'object') return null
  const video = data.video ?? {}
  const cover = video.cover ?? video.origin_cover ?? video.dynamic_cover ?? {}
  return {
    awemeId: String(data.aweme_id ?? ''),
    desc: typeof data.desc === 'string' ? data.desc : '',
    createTime: num(data.create_time) * 1000,
    authorUid: String(data.uid ?? data.author?.uid ?? ''),
    nickname: String(data.nickname ?? data.author?.nickname ?? ''),
    secUid: String(data.sec_uid ?? data.author?.sec_uid ?? ''),
    // A note payload can carry the author's sec_uid here; fall back to the
    // nested author counter instead of trusting a non-numeric field.
    followerCount: num(data.follower_count) || num(data.author?.follower_count),
    playCount: num(data.play_count),
    diggCount: num(data.digg_count),
    commentCount: num(data.comment_count),
    collectCount: num(data.collect_count),
    shareCount: num(data.share_count),
    shareUrl: String(data.share_url ?? ''),
    coverUrl: Array.isArray(cover.url_list) && typeof cover.url_list[0] === 'string' ? cover.url_list[0] : '',
    duration: num(video.duration ?? data.duration),
    ipAttribution: data.ip_attribution ?? null,
  }
}

/** Normalise one search card (it may be a non-video card). */
function normalizeSearchItem(item) {
  const info = item?.aweme_info
  if (info === null || typeof info !== 'object') return null
  const video = normalizeVideo({
    ...info,
    play_count: info.statistics?.play_count ?? info.play_count ?? 0,
    digg_count: info.statistics?.digg_count ?? info.digg_count ?? 0,
    comment_count: info.statistics?.comment_count ?? info.comment_count ?? 0,
    collect_count: info.statistics?.collect_count ?? info.collect_count ?? 0,
    share_count: info.statistics?.share_count ?? info.share_count ?? 0,
  })
  if (video === null || video.awemeId === '') return null
  const cover = info.video?.cover ?? {}
  if (video.coverUrl === '' && Array.isArray(cover.url_list)) video.coverUrl = cover.url_list[0] ?? ''
  return video
}

/**
 * Reduce one creator payload to the handful of fields the panel shows and
 * exports. The gateway answer is ~14 KB with signed image URLs, nested
 * commerce permissions and embedded JSON strings; none of that belongs in a
 * spreadsheet or in the local database.
 * @param {unknown} data - `data` from `GET /douyin/profile`.
 * @returns {object|null} compact profile, or null when it carries no sec_uid.
 */
function normalizeProfile(data) {
  if (data === null || typeof data !== 'object') return null
  const secUid = String(data.sec_uid ?? '')
  if (secUid === '') return null
  const uniqueId = String(data.unique_id ?? '')
  const shortId = String(data.short_id ?? '')
  const handle = uniqueId !== '' && uniqueId !== '0'
    ? uniqueId
    : (shortId !== '' && shortId !== '0' ? shortId : '')
  return {
    secUid,
    uid: String(data.uid ?? ''),
    nickname: typeof data.nickname === 'string' ? data.nickname : '',
    uniqueId: handle,
    signature: typeof data.signature === 'string' ? data.signature : '',
    avatarUrl: String(data.avatar_thumb?.url_list?.[0] ?? data.avatar_medium?.url_list?.[0] ?? ''),
    followerCount: num(data.follower_count) || num(data.mplatform_followers_count),
    followingCount: num(data.following_count),
    awemeCount: num(data.aweme_count),
    totalFavorited: num(data.total_favorited),
    // Coarse region only (e.g. cn-ah); province/city are usually blank here.
    region: String(data.store_region ?? ''),
    isSeriesUser: data.is_series_user === true,
    seriesCount: num(data.series_count),
    mixCount: num(data.mix_count),
    homeUrl: `https://www.douyin.com/user/${secUid}`,
    collectedAt: Date.now(),
  }
}

/** Normalise one comment (main or reply). */
function normalizeComment(comment, parentCid = '') {
  if (comment === null || typeof comment !== 'object') return null
  const user = comment.user ?? {}
  const cid = String(comment.cid ?? '')
  if (cid === '') return null
  return {
    cid,
    awemeId: String(comment.aweme_id ?? ''),
    parentCid,
    text: typeof comment.text === 'string' ? comment.text : '',
    diggCount: Number(comment.digg_count ?? 0),
    replyTotal: Number(comment.reply_comment_total ?? 0),
    userUid: String(user.uid ?? ''),
    nickname: String(user.nickname ?? ''),
    avatar: user.avatar_thumb?.url_list?.[0] ?? '',
    createTime: Number(comment.create_time ?? 0) * 1000,
    ipLabel: comment.ip_label ?? '',
    isAuthor: Number(comment.label_type ?? 0) === 1,
  }
}

/** Thin HTTP layer: one place for auth, timeout, and business-code checks. */
export class DouyinApi {
  /**
   * @param {() => DouyinSettings} getSettings - live settings reader.
   * @param {{ onCall?: (kind: 'search'|'video'|'comment'|'author') => void }} [options] - usage hook.
   */
  constructor(getSettings, options = {}) {
    this.getSettings = getSettings
    this.onCall = typeof options.onCall === 'function' ? options.onCall : () => {}
  }

  /**
   * Pick the key that belongs to one gateway path.
   * @param {string} path - gateway path.
   * @param {DouyinSettings} settings - live settings.
   * @returns {{ key: string, label: string, kind: 'search'|'video'|'comment' }} selected credential.
   */
  credentialFor(path, settings) {
    if (path.startsWith('/douyin/search')) {
      return { key: String(settings.searchApiKey ?? ''), label: '搜索', kind: 'search' }
    }
    if (path.startsWith('/douyin/aweme/reply/comments') || path.startsWith('/douyin/aweme/comments')) {
      return { key: String(settings.commentApiKey ?? ''), label: '评论', kind: 'comment' }
    }
    if (path.startsWith('/douyin/profile') || path.startsWith('/douyin/user/post') || path.startsWith('/douyin/creator/index')) {
      // The gateway authorises keys per endpoint: the video key is rejected by
      // /douyin/profile with「authorization 无权限访问此接口」, so this group
      // really needs its own key. The service refuses the batch up front when it
      // is missing instead of turning every creator into a failed row.
      return { key: String(settings.authorApiKey ?? ''), label: '博主数据', kind: 'author' }
    }
    return { key: String(settings.videoApiKey ?? ''), label: '视频数据', kind: 'video' }
  }

  /** @param {string} path - gateway path. @param {RequestInit} [init] - fetch options. */
  async request(path, init = {}) {
    const settings = this.getSettings()
    const base = String(settings.apiBaseUrl || '').replace(/\/+$/, '')
    if (!/^https?:\/\//.test(base)) {
      throw new DouyinApiError('数据接口地址无效，请以 http(s):// 开头', { path })
    }
    const credential = this.credentialFor(path, settings)
    if (credential.key === '') {
      throw new DouyinApiError(`未配置${credential.label} Key，请在「设置 → 抖音洞察 → 设置」中填写`, { path })
    }
    const timeoutMs = Math.max(1000, Number(settings.requestTimeoutMs) || DEFAULT_TIMEOUT_MS)
    const timeout = AbortSignal.timeout(timeoutMs)
    const signal = init.signal === undefined ? timeout : AbortSignal.any([init.signal, timeout])
    const headers = {
      authorization: credential.key,
      accept: 'application/json',
      ...(init.body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(init.headers ?? {}),
    }
    let response
    try {
      response = await fetch(`${base}${path}`, { ...init, headers, signal })
    } catch (error) {
      if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
        throw new DouyinApiError(`数据接口超时（${timeoutMs}ms）`, { path })
      }
      throw new DouyinApiError(`无法连接数据接口：${error?.message ?? String(error)}`, { path })
    }
    const text = await response.text()
    let body = null
    try { body = text === '' ? null : JSON.parse(text) } catch { body = null }
    if (!response.ok) {
      const detail = body !== null && typeof body.detail === 'string' ? body.detail : undefined
      const message = detail ?? (body !== null && typeof body.message === 'string' ? body.message : undefined)
      throw new DouyinApiError(
        message === undefined ? `数据接口 HTTP ${response.status}` : `数据接口：${message}`,
        { status: response.status, path },
      )
    }
    if (body === null || typeof body !== 'object') {
      throw new DouyinApiError('数据接口返回了非 JSON 内容', { status: response.status, path })
    }
    if (body.err_no !== undefined && Number(body.err_no) !== 0) {
      // Some failures carry a whole JSON blob in `message`; keep the panel line
      // readable instead of pasting kilobytes into a hint.
      const detail = String(body.message ?? 'unknown').slice(0, 300)
      throw new DouyinApiError(
        `数据接口错误${body.err_no === undefined ? '' : ` ${body.err_no}`}：${detail}`,
        { code: Number(body.err_no), path },
      )
    }
    this.onCall(credential.kind)
    return body
  }

  /**
   * Read the gateway's remaining call balance for one key.
   * The endpoint takes the key itself as the `name` query value and does not
   * consume a call.
   * @param {'search'|'video'|'comment'|'author'} kind - which configured key to check.
   * @returns {Promise<number>} remaining calls.
   */
  async remainingQuota(kind) {
    const settings = this.getSettings()
    const base = String(settings.apiBaseUrl || '').replace(/\/+$/, '')
    if (!/^https?:\/\//.test(base)) {
      throw new DouyinApiError('数据接口地址无效，请以 http(s):// 开头')
    }
    const labels = { search: '搜索', video: '视频数据', comment: '评论', author: '博主数据' }
    const key = kind === 'search' ? settings.searchApiKey
      : kind === 'comment' ? settings.commentApiKey
        : kind === 'author' ? settings.authorApiKey
          : settings.videoApiKey
    if (String(key ?? '') === '') {
      throw new DouyinApiError(`未配置${labels[kind] ?? '视频数据'} Key`)
    }
    const url = `${base}/tool/authorization/count?name=${encodeURIComponent(String(key))}`
    const timeout = AbortSignal.timeout(Math.max(1000, Number(settings.requestTimeoutMs) || DEFAULT_TIMEOUT_MS))
    const response = await fetch(url, { headers: { authorization: String(key) }, signal: timeout })
    const text = await response.text()
    let body = null
    try { body = text === '' ? null : JSON.parse(text) } catch { body = null }
    if (!response.ok || body === null) {
      throw new DouyinApiError(`额度接口 HTTP ${response.status}`)
    }
    if (body.err_no !== undefined && Number(body.err_no) !== 0) {
      throw new DouyinApiError(`额度接口：${body.message ?? 'unknown'}`)
    }
    const remaining = Number(body.data)
    if (!Number.isFinite(remaining)) throw new DouyinApiError('额度接口返回了未知数值')
    return remaining
  }

  /**
   * Fetch one blogger profile by sec_uid.
   * @param {string} secUid - author sec_uid, e.g. from a video detail payload.
   * @returns {Promise<object>} gateway body with the profile payload in `data`.
   */
  async profile(secUid) {
    const id = String(secUid ?? '').trim()
    if (id === '') throw new DouyinApiError('缺少 sec_uid，无法读取博主数据')
    return this.request(`/douyin/profile?sec_uid=${encodeURIComponent(id)}`)
  }

  /** Fetch one video's current detail. @param {string} awemeId - numeric video id. */
  async detail(awemeId) {
    const body = await this.request(`/douyin/detail?cid=${encodeURIComponent(awemeId)}`)
    return normalizeVideo(body.data)
  }

  /**
   * Search videos by keyword.
   * @param {{ keyword: string, cursor?: number|string, searchId?: string,
   *   sortType?: string, publishTime?: string, signal?: AbortSignal }} input - search query.
   */
  async search(input) {
    const filter = {}
    if (input.sortType !== undefined && input.sortType !== '' && input.sortType !== '0') {
      filter.sort_type = String(input.sortType)
    }
    if (input.publishTime !== undefined && input.publishTime !== '' && input.publishTime !== '0') {
      filter.publish_time = String(input.publishTime)
    }
    const body = await this.request('/douyin/search', {
      method: 'POST',
      body: JSON.stringify({
        keyword: input.keyword,
        cursor: input.cursor ?? 0,
        filter_selected: Object.keys(filter).length === 0 ? '' : JSON.stringify(filter),
        search_id: input.searchId ?? '',
      }),
      signal: input.signal,
    })
    const data = body.data ?? {}
    const items = Array.isArray(data.data)
      ? data.data.map(item => normalizeSearchItem(item)).filter(item => item !== null)
      : []
    return {
      items,
      cursor: Number(data.cursor ?? 0),
      hasMore: Number(data.has_more ?? 0) === 1,
      searchId: String(data.log_pb?.impr_id ?? data.extra?.logid ?? ''),
      rawCount: Array.isArray(data.data) ? data.data.length : 0,
    }
  }

  /** Fetch one page of main comments. */
  async comments(awemeId, cursor = '') {
    const suffix = cursor === '' ? '' : `&cursor=${encodeURIComponent(cursor)}`
    const body = await this.request(`/douyin/aweme/comments?aweme_id=${encodeURIComponent(awemeId)}${suffix}`)
    const data = body.data ?? {}
    return {
      comments: Array.isArray(data.comments)
        ? data.comments.map(item => normalizeComment(item, '')).filter(item => item !== null)
        : [],
      cursor: String(data.cursor ?? ''),
      hasMore: Number(data.has_more ?? 0) === 1,
      total: Number(data.total ?? 0),
    }
  }

  /** Fetch one page of replies under a main comment. */
  async replies(awemeId, commentId, cursor = '') {
    const body = await this.request(
      `/douyin/aweme/reply/comments?aweme_id=${encodeURIComponent(awemeId)}`
      + `&cursor=${encodeURIComponent(cursor)}&comment_id=${encodeURIComponent(commentId)}`,
    )
    const data = body.data ?? {}
    return {
      comments: Array.isArray(data.comments)
        ? data.comments.map(item => normalizeComment(item, commentId)).filter(item => item !== null)
        : [],
      cursor: String(data.cursor ?? ''),
      hasMore: Number(data.has_more ?? 0) === 1,
      total: Number(data.total ?? 0),
    }
  }
}

export { normalizeVideo, normalizeSearchItem, normalizeComment, normalizeProfile }
