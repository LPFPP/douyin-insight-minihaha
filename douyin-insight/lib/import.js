/** Extract Douyin video links/ids from an uploaded .xlsx or .csv workbook. */

import { inflateRawSync } from 'node:zlib'

const MAX_TARGETS = 5000

/** Decode the XML entities Excel emits in shared strings and inline cells. */
function decodeXml(value) {
  return String(value)
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

/** Read one ZIP archive into a name -> Buffer map (deflate and store). */
function unzip(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer)
  let eocd = -1
  for (let index = buf.length - 22; index >= Math.max(0, buf.length - 65557); index--) {
    if (buf.readUInt32LE(index) === 0x06054b50) { eocd = index; break }
  }
  if (eocd < 0) throw new Error('不是有效的 .xlsx 文件（缺少 ZIP 结束记录）')
  const count = buf.readUInt16LE(eocd + 10)
  const directoryOffset = buf.readUInt32LE(eocd + 16)
  const files = new Map()
  let cursor = directoryOffset
  for (let index = 0; index < count; index++) {
    if (cursor + 46 > buf.length || buf.readUInt32LE(cursor) !== 0x02014b50) break
    const method = buf.readUInt16LE(cursor + 10)
    const compressedSize = buf.readUInt32LE(cursor + 20)
    const nameLength = buf.readUInt16LE(cursor + 28)
    const extraLength = buf.readUInt16LE(cursor + 30)
    const commentLength = buf.readUInt16LE(cursor + 32)
    const localOffset = buf.readUInt32LE(cursor + 42)
    const name = buf.toString('utf8', cursor + 46, cursor + 46 + nameLength)
    if (localOffset + 30 <= buf.length && buf.readUInt32LE(localOffset) === 0x04034b50) {
      const localNameLength = buf.readUInt16LE(localOffset + 26)
      const localExtraLength = buf.readUInt16LE(localOffset + 28)
      const dataStart = localOffset + 30 + localNameLength + localExtraLength
      const data = buf.subarray(dataStart, dataStart + compressedSize)
      try {
        const content = method === 0 ? data : method === 8 ? inflateRawSync(data) : null
        if (content !== null) files.set(name, content)
      } catch { /* skip a corrupt member */ }
    }
    cursor += 46 + nameLength + extraLength + commentLength
  }
  return files
}

/** Shared-string table of an xlsx workbook. */
function readSharedStrings(files) {
  const entry = files.get('xl/sharedStrings.xml')
  if (entry === undefined) return []
  const xml = entry.toString('utf8')
  const strings = []
  const item = /<si\b[^>]*>([\s\S]*?)<\/si>/g
  let match
  while ((match = item.exec(xml)) !== null) {
    const texts = []
    const text = /<t\b[^>]*>([\s\S]*?)<\/t>/g
    let part
    while ((part = text.exec(match[1])) !== null) texts.push(decodeXml(part[1]))
    strings.push(texts.join(''))
  }
  return strings
}

/** Concatenate every visible cell value of the workbook. */
function readSheetText(files, sharedStrings) {
  const chunks = []
  for (const [name, entry] of files) {
    if (!/^xl\/worksheets\/sheet\d+\.xml$/.test(name)) continue
    const xml = entry.toString('utf8')
    // Empty cells are self-closing (<c r="D1" s="3"/>); matching only <c>...</c>
    // would let them swallow the next real cell and drop the values after them.
    const cell = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g
    let match
    while ((match = cell.exec(xml)) !== null) {
      const attrs = match[1]
      const body = match[2]
      if (body === undefined) continue
      const type = /\bt="([^"]+)"/.exec(attrs)?.[1] ?? ''
      if (type === 'inlineStr') {
        const text = /<t\b[^>]*>([\s\S]*?)<\/t>/.exec(body)
        if (text !== null) chunks.push(decodeXml(text[1]))
        continue
      }
      const value = /<v>([\s\S]*?)<\/v>/.exec(body)
      if (value === null) continue
      const raw = decodeXml(value[1])
      if (type === 's') {
        const index = Number(raw)
        if (Number.isInteger(index) && sharedStrings[index] !== undefined) chunks.push(sharedStrings[index])
      } else if (type === 'str' || type === '') {
        chunks.push(raw)
      }
    }
  }
  return chunks.join('\n')
}

/** External hyperlink targets in a workbook, which may carry the URL instead of the cell text. */
function readHyperlinks(files) {
  const chunks = []
  for (const [name, entry] of files) {
    if (!/\.rels$/.test(name)) continue
    const xml = entry.toString('utf8')
    const target = /<Relationship\b[^>]*\bTarget="([^"]+)"/g
    let match
    while ((match = target.exec(xml)) !== null) {
      const value = decodeXml(match[1])
      if (/douyin|iesdouyin|amemv/i.test(value)) chunks.push(value)
    }
  }
  return chunks.join('\n')
}

/** Collapse a video URL and its bare aweme id to one stable key. */
function targetKey(target) {
  const text = String(target ?? '')
  const inUrl = /(?:video|note|slides|share\/(?:video|slides))\/(\d{6,25})/.exec(text)
  if (inUrl !== null) return inUrl[1]
  const digits = /^(\d{15,25})$/.exec(text)
  return digits === null ? text : digits[1]
}

/** Pull every URL, video id or standalone aweme id out of arbitrary text. */
export function extractTargets(text) {
  const found = []
  const seen = new Set()
  const push = value => {
    const target = String(value ?? '').trim().replace(/[)"'。，,;；]+$/, '')
    const key = targetKey(target)
    if (target === '' || seen.has(key)) return
    seen.add(key)
    found.push(target)
  }
  const url = /https?:\/\/[^\s"'<>，,]+/g
  let match
  while ((match = url.exec(text)) !== null) {
    if (/douyin\.com|iesdouyin\.com|amemv\.com/i.test(match[0])) push(match[0])
  }
  const video = /(?:video|note|slides|share\/(?:video|slides))\/(\d{6,25})/g
  while ((match = video.exec(text)) !== null) push(match[1])
  // Bare ids are only trusted outside URLs: share links carry unrelated 15-25
  // digit query params (e.g. mid=7504999503997553449) that are not aweme ids.
  const outsideUrls = text.replace(/https?:\/\/[^\s"'<>，,]+/g, ' ')
  const digits = /(?:^|[^0-9A-Za-z_=&#])(\d{15,25})(?![0-9A-Za-z_])/g
  while ((match = digits.exec(outsideUrls)) !== null) push(match[1])
  return found.slice(0, MAX_TARGETS)
}

/** Simple CSV reader: enough for exported sheets, including quoted cells. */
export function parseCsv(text) {
  const rows = []
  let row = []
  let cell = ''
  let quoted = false
  const source = String(text).replace(/^\uFEFF/, '')
  for (let index = 0; index < source.length; index++) {
    const char = source[index]
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') { cell += '"'; index++ } else quoted = false
      } else cell += char
      continue
    }
    if (char === '"') { quoted = true; continue }
    if (char === ',') { row.push(cell); cell = ''; continue }
    if (char === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; continue }
    if (char === '\r') continue
    cell += char
  }
  row.push(cell)
  rows.push(row)
  return rows
}

/** Parse an xlsx workbook buffer and return its cells plus hyperlink targets. */
export function parseXlsx(buffer) {
  const files = unzip(buffer)
  const sharedStrings = readSharedStrings(files)
  return `${readSheetText(files, sharedStrings)}\n${readHyperlinks(files)}`
}

/**
 * Parse one uploaded workbook.
 * @param {Buffer|Uint8Array} buffer - file bytes.
 * @param {string} filename - original file name.
 * @returns {{targets: string[], count: number, source: 'xlsx'|'csv'}} extracted links.
 */
export function importVideoFile(buffer, filename) {
  const name = String(filename ?? '').toLowerCase()
  const bytes = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer)
  const isZip = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04
  let text
  let source
  if (isZip || name.endsWith('.xlsx')) {
    text = parseXlsx(bytes)
    source = 'xlsx'
  } else if (name.endsWith('.xls')) {
    throw new Error('暂不支持旧版 .xls，请在 Excel/WPS 中另存为 .xlsx 或 .csv')
  } else {
    text = bytes.toString('utf8')
    source = 'csv'
  }
  const targets = extractTargets(text)
  if (targets.length === 0) throw new Error('文件里没有找到抖音视频链接或 aweme_id')
  return { targets, count: targets.length, source }
}

export { MAX_TARGETS }
