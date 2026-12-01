/** SQLite persistence for video metadata, hourly snapshots, searches, and comments. */

import { DatabaseSync } from 'node:sqlite'

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS videos (
  aweme_id TEXT PRIMARY KEY,
  description TEXT NOT NULL DEFAULT '',
  author_uid TEXT NOT NULL DEFAULT '',
  nickname TEXT NOT NULL DEFAULT '',
  sec_uid TEXT NOT NULL DEFAULT '',
  follower_count INTEGER NOT NULL DEFAULT 0,
  create_time INTEGER NOT NULL DEFAULT 0,
  share_url TEXT NOT NULL DEFAULT '',
  cover_url TEXT NOT NULL DEFAULT '',
  duration INTEGER NOT NULL DEFAULT 0,
  ip_attribution TEXT,
  first_seen_at INTEGER NOT NULL,
  last_detail_at INTEGER,
  last_play INTEGER,
  last_digg INTEGER,
  last_comment INTEGER,
  last_collect INTEGER,
  last_share INTEGER
);

CREATE TABLE IF NOT EXISTS snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  aweme_id TEXT NOT NULL,
  captured_at INTEGER NOT NULL,
  elapsed_hours REAL NOT NULL,
  play_count INTEGER NOT NULL DEFAULT 0,
  digg_count INTEGER NOT NULL DEFAULT 0,
  comment_count INTEGER NOT NULL DEFAULT 0,
  collect_count INTEGER NOT NULL DEFAULT 0,
  share_count INTEGER NOT NULL DEFAULT 0,
  follower_count INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'monitor'
);
CREATE INDEX IF NOT EXISTS snapshots_by_video ON snapshots (aweme_id, captured_at);

CREATE TABLE IF NOT EXISTS searches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  keyword TEXT NOT NULL,
  sort_type TEXT NOT NULL DEFAULT '',
  publish_time TEXT NOT NULL DEFAULT '',
  search_id TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  result_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS search_results (
  search_id INTEGER NOT NULL,
  aweme_id TEXT NOT NULL,
  rank INTEGER NOT NULL DEFAULT 0,
  play_count INTEGER NOT NULL DEFAULT 0,
  digg_count INTEGER NOT NULL DEFAULT 0,
  comment_count INTEGER NOT NULL DEFAULT 0,
  collect_count INTEGER NOT NULL DEFAULT 0,
  share_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (search_id, aweme_id)
);

CREATE TABLE IF NOT EXISTS comments (
  cid TEXT PRIMARY KEY,
  aweme_id TEXT NOT NULL,
  parent_cid TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL DEFAULT '',
  digg_count INTEGER NOT NULL DEFAULT 0,
  reply_total INTEGER NOT NULL DEFAULT 0,
  user_uid TEXT NOT NULL DEFAULT '',
  nickname TEXT NOT NULL DEFAULT '',
  avatar TEXT NOT NULL DEFAULT '',
  create_time INTEGER NOT NULL DEFAULT 0,
  ip_label TEXT NOT NULL DEFAULT '',
  is_author INTEGER NOT NULL DEFAULT 0,
  captured_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS comments_by_video ON comments (aweme_id, parent_cid);

CREATE TABLE IF NOT EXISTS authors (
  sec_uid TEXT PRIMARY KEY,
  uid TEXT NOT NULL DEFAULT '',
  nickname TEXT NOT NULL DEFAULT '',
  unique_id TEXT NOT NULL DEFAULT '',
  signature TEXT NOT NULL DEFAULT '',
  avatar_url TEXT NOT NULL DEFAULT '',
  follower_count INTEGER NOT NULL DEFAULT 0,
  following_count INTEGER NOT NULL DEFAULT 0,
  aweme_count INTEGER NOT NULL DEFAULT 0,
  total_favorited INTEGER NOT NULL DEFAULT 0,
  region TEXT NOT NULL DEFAULT '',
  is_series_user INTEGER NOT NULL DEFAULT 0,
  series_count INTEGER NOT NULL DEFAULT 0,
  mix_count INTEGER NOT NULL DEFAULT 0,
  fetched_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  detail TEXT NOT NULL,
  result_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS export_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  filename TEXT NOT NULL,
  size INTEGER NOT NULL DEFAULT 0,
  blob BLOB NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS export_history_by_time ON export_history (created_at DESC);

CREATE TABLE IF NOT EXISTS key_usage (
  kind TEXT PRIMARY KEY,
  calls INTEGER NOT NULL DEFAULT 0,
  last_used_at INTEGER,
  last_remaining INTEGER,
  last_checked_at INTEGER
);

CREATE TABLE IF NOT EXISTS watches (
  aweme_id TEXT PRIMARY KEY,
  added_at INTEGER NOT NULL,
  days REAL NOT NULL DEFAULT 7,
  hourly_days REAL NOT NULL DEFAULT 0,
  interval_minutes INTEGER NOT NULL DEFAULT 60,
  note TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  completed_at INTEGER,
  next_due_at INTEGER NOT NULL,
  last_collect_at INTEGER,
  last_error TEXT
);
`;

/** One database handle owned by the plugin instance. */
export class DouyinDB {
  /** @param {string} file - absolute database path. */
  constructor(file) {
    this.file = file
    this.db = new DatabaseSync(file)
    this.db.exec(SCHEMA)
    // Forward-compatible columns for databases created by earlier builds.
    for (const column of ['last_play', 'last_digg', 'last_comment', 'last_collect', 'last_share']) {
      try { this.db.exec(`ALTER TABLE videos ADD COLUMN ${column} INTEGER`) } catch { /* already present */ }
    }
    try { this.db.exec('ALTER TABLE watches ADD COLUMN hourly_days REAL') } catch { /* already present */ }
    this.db.exec('UPDATE watches SET hourly_days = days WHERE hourly_days IS NULL')
    this.db.exec('UPDATE watches SET days = 1 WHERE days < 1')
    this.db.exec('UPDATE watches SET days = 30 WHERE days > 30')
    this.db.exec('UPDATE watches SET hourly_days = days WHERE hourly_days > days OR hourly_days < 0')
  }

  close() {
    try { this.db.close() } catch { /* already closed */ }
  }

  /** @param {string} key - settings key. @returns {unknown} parsed value or undefined. */
  getSetting(key) {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key)
    if (row === undefined) return undefined
    try { return JSON.parse(row.value) } catch { return undefined }
  }

  /** @param {string} key - settings key. @param {unknown} value - JSON value. */
  setSetting(key, value) {
    this.db.prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    ).run(key, JSON.stringify(value))
  }

  /**
   * @param {Record<string, unknown>} video - normalized video.
   * @param {{ detail?: boolean }} [options] - true when counters came from the detail endpoint.
   */
  upsertVideo(video, options = {}) {
    const now = Date.now()
    const detailAt = options.detail === true ? now : null
    this.db.prepare(`
      INSERT INTO videos (aweme_id, description, author_uid, nickname, sec_uid, follower_count,
        create_time, share_url, cover_url, duration, ip_attribution, first_seen_at, last_detail_at,
        last_play, last_digg, last_comment, last_collect, last_share)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(aweme_id) DO UPDATE SET
        description = CASE WHEN excluded.description <> '' THEN excluded.description ELSE videos.description END,
        author_uid = CASE WHEN excluded.author_uid <> '' THEN excluded.author_uid ELSE videos.author_uid END,
        nickname = CASE WHEN excluded.nickname <> '' THEN excluded.nickname ELSE videos.nickname END,
        sec_uid = CASE WHEN excluded.sec_uid <> '' THEN excluded.sec_uid ELSE videos.sec_uid END,
        follower_count = CASE WHEN excluded.follower_count > 0 THEN excluded.follower_count ELSE videos.follower_count END,
        create_time = CASE WHEN excluded.create_time > 0 THEN excluded.create_time ELSE videos.create_time END,
        share_url = CASE WHEN excluded.share_url <> '' THEN excluded.share_url ELSE videos.share_url END,
        cover_url = CASE WHEN excluded.cover_url <> '' THEN excluded.cover_url ELSE videos.cover_url END,
        duration = CASE WHEN excluded.duration > 0 THEN excluded.duration ELSE videos.duration END,
        ip_attribution = COALESCE(excluded.ip_attribution, videos.ip_attribution),
        last_detail_at = COALESCE(excluded.last_detail_at, videos.last_detail_at),
        last_play = CASE WHEN excluded.last_play > 0 THEN excluded.last_play ELSE videos.last_play END,
        last_digg = CASE WHEN excluded.last_digg > videos.last_digg THEN excluded.last_digg ELSE videos.last_digg END,
        last_comment = CASE WHEN excluded.last_comment > videos.last_comment THEN excluded.last_comment ELSE videos.last_comment END,
        last_collect = CASE WHEN excluded.last_collect > videos.last_collect THEN excluded.last_collect ELSE videos.last_collect END,
        last_share = CASE WHEN excluded.last_share > videos.last_share THEN excluded.last_share ELSE videos.last_share END
    `).run(
      video.awemeId, video.desc ?? '', video.authorUid ?? '', video.nickname ?? '', video.secUid ?? '',
      Number(video.followerCount ?? 0), Number(video.createTime ?? 0), video.shareUrl ?? '',
      video.coverUrl ?? '', Number(video.duration ?? 0), video.ipAttribution ?? null, now,
      detailAt, Number(video.playCount ?? 0), Number(video.diggCount ?? 0),
      Number(video.commentCount ?? 0), Number(video.collectCount ?? 0), Number(video.shareCount ?? 0),
    )
  }

  /** @param {string} awemeId - video id. @returns {object|undefined} stored video row. */
  getVideo(awemeId) {
    return this.db.prepare('SELECT * FROM videos WHERE aweme_id = ?').get(awemeId)
  }

  /** @param {object} snapshot - normalized counters plus timing. */
  insertSnapshot(snapshot) {
    this.db.prepare(`
      INSERT INTO snapshots (aweme_id, captured_at, elapsed_hours, play_count, digg_count,
        comment_count, collect_count, share_count, follower_count, source)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      snapshot.awemeId, snapshot.capturedAt, snapshot.elapsedHours,
      snapshot.playCount ?? 0, snapshot.diggCount ?? 0, snapshot.commentCount ?? 0,
      snapshot.collectCount ?? 0, snapshot.shareCount ?? 0, snapshot.followerCount ?? 0,
      snapshot.source ?? 'monitor',
    )
  }

  /** @param {string} awemeId - video id. @returns {object|undefined} newest sample. */
  latestSnapshot(awemeId) {
    return this.db.prepare(
      'SELECT * FROM snapshots WHERE aweme_id = ? ORDER BY captured_at DESC LIMIT 1',
    ).get(awemeId)
  }

  /** @param {string} awemeId - video id. @param {number} [limit] - max rows. */
  snapshots(awemeId, limit = 2000) {
    return this.db.prepare(
      'SELECT * FROM snapshots WHERE aweme_id = ? ORDER BY captured_at ASC LIMIT ?',
    ).all(awemeId, limit)
  }

  /** @param {string} awemeId - video id. @returns {number} sample count. */
  snapshotCount(awemeId) {
    const row = this.db.prepare('SELECT COUNT(*) AS n FROM snapshots WHERE aweme_id = ?').get(awemeId)
    return Number(row?.n ?? 0)
  }

  /** @param {string} keyword - query. @param {{sortType?: string, publishTime?: string,
   *   searchId?: string, resultCount: number}} meta - search metadata. @returns {number} search row id. */
  insertSearch(keyword, meta) {
    const result = this.db.prepare(`
      INSERT INTO searches (keyword, sort_type, publish_time, search_id, created_at, result_count)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(keyword, meta.sortType ?? '', meta.publishTime ?? '', meta.searchId ?? '', Date.now(), meta.resultCount)
    return Number(result.lastInsertRowid)
  }

  /** @param {number} searchId - search row id. @param {Array<object>} items - videos with counters. */
  insertSearchResults(searchId, items) {
    const statement = this.db.prepare(`
      INSERT OR REPLACE INTO search_results
        (search_id, aweme_id, rank, play_count, digg_count, comment_count, collect_count, share_count)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `)
    items.forEach((item, index) => {
      statement.run(searchId, item.awemeId, index + 1, item.playCount ?? 0, item.diggCount ?? 0,
        item.commentCount ?? 0, item.collectCount ?? 0, item.shareCount ?? 0)
    })
  }

  /** @param {object} profile - normalized creator profile. */
  upsertAuthor(profile) {
    this.db.prepare(`
      INSERT INTO authors (sec_uid, uid, nickname, unique_id, signature, avatar_url, follower_count,
        following_count, aweme_count, total_favorited, region, is_series_user, series_count,
        mix_count, fetched_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(sec_uid) DO UPDATE SET
        uid = excluded.uid,
        nickname = excluded.nickname,
        unique_id = excluded.unique_id,
        signature = excluded.signature,
        avatar_url = excluded.avatar_url,
        follower_count = excluded.follower_count,
        following_count = excluded.following_count,
        aweme_count = excluded.aweme_count,
        total_favorited = excluded.total_favorited,
        region = excluded.region,
        is_series_user = excluded.is_series_user,
        series_count = excluded.series_count,
        mix_count = excluded.mix_count,
        fetched_at = excluded.fetched_at
    `).run(
      profile.secUid, profile.uid ?? '', profile.nickname ?? '', profile.uniqueId ?? '',
      profile.signature ?? '', profile.avatarUrl ?? '', Number(profile.followerCount ?? 0),
      Number(profile.followingCount ?? 0), Number(profile.awemeCount ?? 0),
      Number(profile.totalFavorited ?? 0), profile.region ?? '', profile.isSeriesUser === true ? 1 : 0,
      Number(profile.seriesCount ?? 0), Number(profile.mixCount ?? 0),
      Number(profile.collectedAt ?? Date.now()),
    )
  }

  /** @param {string} secUid - creator id. @returns {object|undefined} stored profile row. */
  getAuthor(secUid) {
    return this.db.prepare('SELECT * FROM authors WHERE sec_uid = ?').get(secUid)
  }

  /** @param {object} comment - normalized comment. */
  upsertComment(comment) {
    this.db.prepare(`
      INSERT INTO comments (cid, aweme_id, parent_cid, text, digg_count, reply_total, user_uid,
        nickname, avatar, create_time, ip_label, is_author, captured_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(cid) DO UPDATE SET
        text = excluded.text,
        digg_count = excluded.digg_count,
        reply_total = excluded.reply_total,
        captured_at = excluded.captured_at
    `).run(
      comment.cid, comment.awemeId, comment.parentCid ?? '', comment.text ?? '',
      comment.diggCount ?? 0, comment.replyTotal ?? 0, comment.userUid ?? '', comment.nickname ?? '',
      comment.avatar ?? '', comment.createTime ?? 0, comment.ipLabel ?? '',
      comment.isAuthor ? 1 : 0, Date.now(),
    )
  }

  /** @param {string} awemeId - video id. @param {string} [parentCid] - '' for main comments. */
  comments(awemeId, parentCid = '') {
    return this.db.prepare(
      'SELECT * FROM comments WHERE aweme_id = ? AND parent_cid = ? ORDER BY digg_count DESC, create_time ASC',
    ).all(awemeId, parentCid)
  }

  /** @param {string} awemeId - video id. @returns {Array<object>} main and nested comments. */
  allComments(awemeId) {
    return this.db.prepare(`
      SELECT * FROM comments WHERE aweme_id = ?
      ORDER BY CASE WHEN parent_cid = '' THEN 0 ELSE 1 END, digg_count DESC, create_time ASC
    `).all(awemeId)
  }

  /** @param {string} awemeId - video id. @param {{days: number, intervalMinutes: number,
   *   note?: string, nextDueAt: number}} watch - watch configuration. */
  upsertWatch(awemeId, watch) {
    this.db.prepare(`
      INSERT INTO watches (aweme_id, added_at, days, hourly_days, interval_minutes, note, active, next_due_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, ?)
      ON CONFLICT(aweme_id) DO UPDATE SET
        days = excluded.days,
        hourly_days = excluded.hourly_days,
        interval_minutes = excluded.interval_minutes,
        note = excluded.note,
        active = 1,
        completed_at = NULL,
        next_due_at = excluded.next_due_at
    `).run(awemeId, Date.now(), watch.days, watch.hourlyDays, watch.intervalMinutes, watch.note ?? '', watch.nextDueAt)
  }

  /** @param {string} awemeId - video id. @returns {object|undefined} watch row. */
  getWatch(awemeId) {
    return this.db.prepare('SELECT * FROM watches WHERE aweme_id = ?').get(awemeId)
  }

  /** @param {number} now - current epoch ms. */
  dueWatches(now) {
    return this.db.prepare(
      'SELECT * FROM watches WHERE active = 1 AND next_due_at <= ? ORDER BY next_due_at ASC',
    ).all(now)
  }

  /** @param {string} awemeId - video id. @param {number} nextDueAt - epoch ms. */
  markCollected(awemeId, nextDueAt) {
    this.db.prepare(
      'UPDATE watches SET last_collect_at = ?, next_due_at = ?, last_error = NULL WHERE aweme_id = ?',
    ).run(Date.now(), nextDueAt, awemeId)
  }

  /** @param {string} awemeId - video id. @param {string} message - failure detail. @param {number} nextDueAt - retry time. */
  markFailed(awemeId, message, nextDueAt) {
    this.db.prepare(
      'UPDATE watches SET last_collect_at = ?, next_due_at = ?, last_error = ? WHERE aweme_id = ?',
    ).run(Date.now(), nextDueAt, String(message).slice(0, 500), awemeId)
  }

  /** @param {string} awemeId - video id. */
  completeWatch(awemeId) {
    this.db.prepare(
      'UPDATE watches SET active = 0, completed_at = ? WHERE aweme_id = ?',
    ).run(Date.now(), awemeId)
  }

  /** @param {string} awemeId - video id. @param {number} days - watch horizon in days. */
  setWatchDays(awemeId, days) {
    this.db.prepare(`
      UPDATE watches SET days = ?,
        hourly_days = CASE WHEN hourly_days > ? THEN ? ELSE hourly_days END
      WHERE aweme_id = ?
    `).run(days, days, days, awemeId)
  }

  /**
   * @param {string} awemeId - video id.
   * @param {number} days - total days.
   * @param {number} hourlyDays - hourly phase days.
   * @param {number} intervalMinutes - hourly phase interval.
   */
  setWatchSchedule(awemeId, days, hourlyDays, intervalMinutes) {
    this.db.prepare(
      'UPDATE watches SET days = ?, hourly_days = ?, interval_minutes = ? WHERE aweme_id = ?',
    ).run(days, hourlyDays, intervalMinutes, awemeId)
  }

  /** @param {string} awemeId - video id. @param {boolean} active - desired state. */
  setWatchActive(awemeId, active) {
    this.db.prepare(
      'UPDATE watches SET active = ?, completed_at = CASE WHEN ? = 1 THEN NULL ELSE completed_at END WHERE aweme_id = ?',
    ).run(active ? 1 : 0, active ? 1 : 0, awemeId)
  }

  /** @param {string} awemeId - video id. */
  removeWatch(awemeId) {
    this.db.prepare('DELETE FROM watches WHERE aweme_id = ?').run(awemeId)
  }

  /** @returns {Array<object>} watches joined with video metadata and sample counts. */
  listWatches() {
    const rows = this.db.prepare(`
      SELECT w.*, v.description, v.nickname, v.cover_url, v.create_time, v.follower_count,
        (SELECT COUNT(*) FROM snapshots s WHERE s.aweme_id = w.aweme_id) AS sample_count
      FROM watches w LEFT JOIN videos v ON v.aweme_id = w.aweme_id
      ORDER BY w.active DESC, w.added_at DESC
    `).all()
    return rows
  }

  /**
   * @param {'keyword'|'link'|'batch'} kind - history kind.
   * @param {string} title - query/file label.
   * @param {object} detail - rerun payload.
   * @param {number} resultCount - result count.
   */
  insertHistory(kind, title, detail, resultCount) {
    this.db.prepare(
      'INSERT INTO history (kind, title, detail, result_count, created_at) VALUES (?, ?, ?, ?, ?)',
    ).run(kind, String(title).slice(0, 300), JSON.stringify(detail ?? {}), Number(resultCount) || 0, Date.now())
    this.db.prepare(`
      DELETE FROM history WHERE id NOT IN (
        SELECT id FROM history ORDER BY created_at DESC, id DESC LIMIT 300
      )
    `).run()
  }

  /** @param {number} limit - rows to return. @returns {Array<object>} newest first. */
  listHistory(limit = 30) {
    const rows = this.db.prepare(
      'SELECT * FROM history ORDER BY created_at DESC, id DESC LIMIT ?',
    ).all(Math.max(1, Math.min(100, Number(limit) || 30)))
    return rows.map(row => {
      let detail = {}
      try { detail = JSON.parse(row.detail) } catch { detail = {} }
      return {
        id: row.id,
        kind: row.kind,
        title: row.title,
        detail,
        resultCount: Number(row.result_count ?? 0),
        createdAt: row.created_at,
      }
    })
  }

  clearHistory() {
    this.db.prepare('DELETE FROM history').run()
  }

  /**
   * Store one compressed CSV snapshot for the UI history.
   * @param {{kind: string, title: string, summary: string, filename: string,
   *   size: number, blob: Buffer|Uint8Array, createdAt?: number}} entry - export row.
   * @returns {number} inserted row id.
   */
  insertExportHistory(entry) {
    const info = this.db.prepare(`
      INSERT INTO export_history (kind, title, summary, filename, size, blob, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      entry.kind, entry.title, entry.summary, entry.filename,
      Number(entry.size) || 0, entry.blob, entry.createdAt ?? Date.now(),
    )
    this.pruneExportHistory()
    return Number(info.lastInsertRowid)
  }

  /** Keep the newest 120 snapshots and at most ~200 MB of compressed data. */
  pruneExportHistory() {
    const maxRecords = 120
    const maxBytes = 200 * 1024 * 1024
    this.db.prepare(`
      DELETE FROM export_history WHERE id NOT IN (
        SELECT id FROM export_history ORDER BY created_at DESC, id DESC LIMIT ?
      )
    `).run(maxRecords)
    const rows = this.db.prepare(
      'SELECT id, length(blob) AS sz FROM export_history ORDER BY created_at DESC, id DESC',
    ).all()
    let total = 0
    const remove = []
    for (const row of rows) {
      total += Number(row.sz ?? 0)
      if (total > maxBytes) remove.push(row.id)
    }
    if (remove.length > 0) {
      const del = this.db.prepare('DELETE FROM export_history WHERE id = ?')
      for (const id of remove) del.run(id)
    }
  }

  /**
   * @param {string[]} kinds - kind filter.
   * @param {number} [limit] - newest rows.
   * @returns {Array<object>} history metadata without the CSV blob.
   */
  listExportHistory(kinds, limit = 50) {
    const list = Array.isArray(kinds) ? kinds.filter(kind => String(kind) !== '') : []
    if (list.length === 0) return []
    const placeholders = list.map(() => '?').join(',')
    const rows = this.db.prepare(`
      SELECT id, kind, title, summary, filename, size, created_at
      FROM export_history WHERE kind IN (${placeholders})
      ORDER BY created_at DESC, id DESC LIMIT ?
    `).all(...list, Math.max(1, Math.min(100, Number(limit) || 50)))
    return rows.map(row => ({
      id: Number(row.id),
      kind: row.kind,
      title: row.title,
      summary: row.summary,
      filename: row.filename,
      size: Number(row.size ?? 0),
      createdAt: Number(row.created_at),
    }))
  }

  /** @param {number} id - history row id. @returns {object|null} full row with blob. */
  getExportHistory(id) {
    const row = this.db.prepare('SELECT * FROM export_history WHERE id = ?').get(Number(id) || 0)
    if (row === undefined) return null
    return {
      id: Number(row.id),
      kind: row.kind,
      title: row.title,
      summary: row.summary ?? '',
      filename: row.filename,
      size: Number(row.size ?? 0),
      blob: row.blob,
      createdAt: Number(row.created_at),
    }
  }

  /** @param {string[]} kinds - kind filter. @returns {number} deleted rows. */
  clearExportHistory(kinds) {
    const list = Array.isArray(kinds) ? kinds.filter(kind => String(kind) !== '') : []
    if (list.length === 0) return 0
    const placeholders = list.map(() => '?').join(',')
    const info = this.db.prepare(`DELETE FROM export_history WHERE kind IN (${placeholders})`).run(...list)
    return Number(info.changes ?? 0)
  }

  /** @param {'search'|'video'|'comment'|'author'} kind - key role. */
  noteKeyCall(kind) {
    this.db.prepare(`
      INSERT INTO key_usage (kind, calls, last_used_at) VALUES (?, 1, ?)
      ON CONFLICT(kind) DO UPDATE SET calls = key_usage.calls + 1, last_used_at = excluded.last_used_at
    `).run(kind, Date.now())
  }

  /** @param {'search'|'video'|'comment'|'author'} kind - key role. @param {number} remaining - gateway balance. */
  setKeyRemaining(kind, remaining) {
    this.db.prepare(`
      INSERT INTO key_usage (kind, calls, last_remaining, last_checked_at) VALUES (?, 0, ?, ?)
      ON CONFLICT(kind) DO UPDATE SET last_remaining = excluded.last_remaining, last_checked_at = excluded.last_checked_at
    `).run(kind, Math.max(0, Math.round(Number(remaining) || 0)), Date.now())
  }

  /** @returns {Record<string, {calls: number, last_used_at: number|null,
   *   last_remaining: number|null, last_checked_at: number|null}>} usage rows by key role. */
  keyUsage() {
    const rows = this.db.prepare('SELECT * FROM key_usage').all()
    const result = {}
    for (const row of rows) {
      result[row.kind] = {
        calls: Number(row.calls ?? 0),
        last_used_at: row.last_used_at ?? null,
        last_remaining: row.last_remaining === null ? null : Number(row.last_remaining),
        last_checked_at: row.last_checked_at ?? null,
      }
    }
    return result
  }

  /** @returns {{videos: number, snapshots: number, comments: number, searches: number, watches: number}} */
  counts() {
    const one = sql => Number(this.db.prepare(sql).get()?.n ?? 0)
    return {
      videos: one('SELECT COUNT(*) AS n FROM videos'),
      snapshots: one('SELECT COUNT(*) AS n FROM snapshots'),
      comments: one('SELECT COUNT(*) AS n FROM comments'),
      authors: one('SELECT COUNT(*) AS n FROM authors'),
      searches: one('SELECT COUNT(*) AS n FROM searches'),
      watches: one('SELECT COUNT(*) AS n FROM watches'),
    }
  }
}
