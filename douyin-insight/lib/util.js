/** Small shared helpers for the Douyin plugin. */

/** @param {unknown} value - candidate. @returns {number} finite positive integer or 0. */
export function toInt(value) {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0
}

/** @param {unknown} value - candidate. @returns {number} finite number or fallback. */
export function toNumber(value, fallback = 0) {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

/** Clamp a number into [min, max]. */
export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

/**
 * Accept a raw aweme id, a share URL, or a full douyin.com video URL.
 * @param {string} input - user target.
 * @returns {string} numeric aweme id.
 */
export function parseAwemeId(input) {
  const text = String(input ?? '').trim()
  const direct = /^\d{6,25}$/.exec(text)
  if (direct !== null) return direct[0]
  const url = /(?:video|note|slides|share\/(?:video|slides))\/(\d{6,25})/.exec(text)
  if (url !== null) return url[1]
  const loose = /(\d{15,25})/.exec(text)
  if (loose !== null) return loose[1]
  throw new Error('无法从链接中识别视频 ID，请粘贴抖音视频链接或纯数字 ID')
}

/** @param {string} desc - video caption. @returns {string[]} hashtags without '#'. */
export function hashtags(desc) {
  const tags = []
  const pattern = /#([^\s#@]+)/g
  let match
  while ((match = pattern.exec(String(desc ?? ''))) !== null) {
    if (!tags.includes(match[1])) tags.push(match[1])
  }
  return tags
}

/** @param {number} ms - epoch ms. @returns {string} ISO string or ''. */
export function iso(ms) {
  const n = Number(ms)
  return Number.isFinite(n) && n > 0 ? new Date(n).toISOString() : ''
}

/** @param {number} value - counter. @returns {string} compact Chinese unit. */
export function humanCount(value) {
  const n = Number(value) || 0
  if (n >= 100000000) return `${(n / 100000000).toFixed(2)}亿`
  if (n >= 10000) return `${(n / 10000).toFixed(2)}万`
  return String(n)
}

/** Milliseconds per hour. */
export const HOUR_MS = 3600000

/** Milliseconds per day. */
export const DAY_MS = 86400000

/**
 * Growth/engagement summary over ordered snapshots.
 * @param {Array<object>} samples - snapshots ascending by captured_at.
 * @returns {object} summary used by tools and the panel.
 */
export function summarize(samples) {
  if (samples.length === 0) {
    return { sampleCount: 0, firstAt: null, lastAt: null, playGain: 0, playPerHour: 0, recentPlayPerHour: 0, acceleration: 0, engagement: {}, signal: 'nodata' }
  }
  const first = samples[0]
  const last = samples[samples.length - 1]
  const hours = Math.max((last.captured_at - first.captured_at) / HOUR_MS, 0.0001)
  const playGain = Math.max(0, last.play_count - first.play_count)
  const playPerHour = playGain / hours
  // Recent window: last 6 samples or the whole series when shorter.
  const recent = samples.length <= 6 ? samples : samples.slice(-6)
  const recentHours = Math.max((last.captured_at - recent[0].captured_at) / HOUR_MS, 0.0001)
  const recentGain = Math.max(0, last.play_count - recent[0].play_count)
  const recentPlayPerHour = recentGain / recentHours
  const acceleration = playPerHour > 0 ? recentPlayPerHour / playPerHour : 0
  const play = Number(last.play_count) || 0
  const engagement = play > 0
    ? {
        likeRate: last.digg_count / play,
        commentRate: last.comment_count / play,
        collectRate: last.collect_count / play,
        shareRate: last.share_count / play,
        totalRate: (last.digg_count + last.comment_count + last.collect_count + last.share_count) / play,
      }
    : { likeRate: null, commentRate: null, collectRate: null, shareRate: null, totalRate: null }
  const signal = samples.length < 2
    ? 'collecting'
    : acceleration >= 1.5 ? 'rising' : acceleration <= 0.6 ? 'cooling' : 'steady'
  return {
    sampleCount: samples.length,
    firstAt: first.captured_at,
    lastAt: last.captured_at,
    elapsedHours: last.elapsed_hours,
    playGain,
    playPerHour,
    recentPlayPerHour,
    acceleration,
    engagement,
    signal,
  }
}
