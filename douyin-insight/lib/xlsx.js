/**
 * Minimal XLSX writer for one sheet: inline strings, numbers, a bold header row,
 * frozen header and sized columns, packaged in a hand-rolled ZIP container. It
 * keeps the plugin dependency-free (no SheetJS/ExcelJS) while giving users a real
 * .xlsx instead of a CSV that Excel has to re-parse.
 */

import { deflateRawSync } from 'node:zlib'
import { parseCsv } from './import.js'

const XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
/** Cells matching this stay numeric; long ids (aweme_id) fall through to text. */
const NUMBER_CELL = /^-?(?:0|[1-9]\d{0,10})(?:\.\d+)?$/

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let index = 0; index < 256; index++) {
    let value = index
    for (let bit = 0; bit < 8; bit++) value = (value & 1) === 1 ? 0xEDB88320 ^ (value >>> 1) : value >>> 1
    table[index] = value >>> 0
  }
  return table
})()

/** @param {Buffer} buffer - bytes. @returns {number} CRC-32 checksum. */
function crc32(buffer) {
  let crc = 0xFFFFFFFF
  for (let index = 0; index < buffer.length; index++) crc = CRC_TABLE[(crc ^ buffer[index]) & 0xFF] ^ (crc >>> 8)
  return (crc ^ 0xFFFFFFFF) >>> 0
}

/** @param {unknown} value - cell text. @returns {string} XML-safe text. */
function escapeXml(value) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** @param {number} index - zero-based column. @returns {string} A, B, … AA. */
function columnName(index) {
  let name = ''
  let n = index + 1
  while (n > 0) {
    const rest = (n - 1) % 26
    name = String.fromCharCode(65 + rest) + name
    n = Math.floor((n - 1) / 26)
  }
  return name
}

/** @param {string[][]} rows - sheet values, first row is the header. @returns {string} sheet XML. */
function sheetXml(rows) {
  const body = rows.map((row, rowIndex) => {
    const cells = row.map((value, column) => {
      const ref = `${columnName(column)}${rowIndex + 1}`
      const style = rowIndex === 0 ? ' s="1"' : ''
      const text = value === null || value === undefined ? '' : String(value)
      if (text === '') return `<c r="${ref}"${style}/>`
      if (NUMBER_CELL.test(text)) return `<c r="${ref}"${style}><v>${text}</v></c>`
      return `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${escapeXml(text)}</t></is></c>`
    }).join('')
    return `<row r="${rowIndex + 1}">${cells}</row>`
  }).join('')

  const widths = []
  for (const row of rows.slice(0, 200)) {
    row.forEach((value, index) => {
      widths[index] = Math.max(widths[index] ?? 0, String(value ?? '').length)
    })
  }
  const cols = widths.length === 0
    ? ''
    : `<cols>${widths.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${Math.min(52, Math.max(9, width + 2))}" customWidth="1"/>`).join('')}</cols>`
  const lastRow = Math.max(1, rows.length)
  const lastColumn = Math.max(0, (rows[0] ?? []).length - 1)
  return `${XML_DECL}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`
    + `<dimension ref="A1:${columnName(lastColumn)}${lastRow}"/>`
    + '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
    + '<sheetFormatPr defaultRowHeight="15"/>'
    + cols
    + `<sheetData>${body}</sheetData></worksheet>`
}


/**
 * @param {string[]} names - sheet tab names, already sanitised and unique.
 * @returns {string} workbook XML listing every sheet in order.
 */
function workbookXml(names) {
  const sheets = names.map((name, index) => `<sheet name="${escapeXml(name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join('')
  return `${XML_DECL}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" `
    + 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
    + `<sheets>${sheets}</sheets></workbook>`
}

/** @param {number} count - worksheet count. @returns {string} [Content_Types].xml. */
function contentTypes(count) {
  const overrides = Array.from({ length: count }, (_, index) =>
    `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')
  return `${XML_DECL}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    + '<Default Extension="xml" ContentType="application/xml"/>'
    + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
    + overrides
    + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
    + '</Types>'
}

const ROOT_RELS = `${XML_DECL}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
  + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
  + '</Relationships>'

/** @param {number} count - worksheet count; styles take the following relationship id. @returns {string} rels XML. */
function workbookRels(count) {
  const rels = Array.from({ length: count }, (_, index) =>
    `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join('')
  return `${XML_DECL}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
    + rels
    + `<Relationship Id="rId${count + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`
    + '</Relationships>'
}

const STYLES = `${XML_DECL}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`
  + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
  + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
  + '<borders count="1"><border/></borders>'
  + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
  + '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
  + '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>'
  + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
  + '</styleSheet>'

/**
 * @param {Array<{name: string, data: Buffer}>} files - archive members.
 * @returns {Buffer} ZIP archive bytes (deflate, UTF-8 names).
 */
function zip(files) {
  const parts = []
  const central = []
  let offset = 0
  for (const file of files) {
    const name = Buffer.from(file.name, 'utf8')
    const data = Buffer.isBuffer(file.data) ? file.data : Buffer.from(file.data, 'utf8')
    const packed = deflateRawSync(data)
    const checksum = crc32(data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6)
    local.writeUInt16LE(8, 8)
    local.writeUInt16LE(0, 10)
    local.writeUInt16LE(0x0021, 12)
    local.writeUInt32LE(checksum, 14)
    local.writeUInt32LE(packed.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(name.length, 26)
    local.writeUInt16LE(0, 28)
    parts.push(local, name, packed)

    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50, 0)
    entry.writeUInt16LE(20, 4)
    entry.writeUInt16LE(20, 6)
    entry.writeUInt16LE(0x0800, 8)
    entry.writeUInt16LE(8, 10)
    entry.writeUInt16LE(0, 12)
    entry.writeUInt16LE(0x0021, 14)
    entry.writeUInt32LE(checksum, 16)
    entry.writeUInt32LE(packed.length, 20)
    entry.writeUInt32LE(data.length, 24)
    entry.writeUInt16LE(name.length, 28)
    entry.writeUInt16LE(0, 30)
    entry.writeUInt16LE(0, 32)
    entry.writeUInt16LE(0, 34)
    entry.writeUInt32LE(0, 36)
    entry.writeUInt32LE(0, 38)
    entry.writeUInt32LE(offset, 42)
    central.push(entry, name)
    offset += local.length + name.length + packed.length
  }
  const directory = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(0, 4)
  end.writeUInt16LE(0, 6)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(offset, 16)
  end.writeUInt16LE(0, 20)
  return Buffer.concat([...parts, directory, end])
}

/** Excel rejects these in a tab name and caps it at 31 characters. */
function safeSheetName(name, fallback) {
  return String(name ?? '').replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || fallback
}

/**
 * @param {Array<{name?: string, rows: string[][]}>} sheets - one entry per tab.
 * @returns {Buffer} .xlsx bytes.
 */
export function sheetsToXlsx(sheets) {
  const list = Array.isArray(sheets) ? sheets.filter(sheet => sheet !== null && typeof sheet === 'object' && Array.isArray(sheet.rows)) : []
  if (list.length === 0) throw new Error('没有可写入的工作表')
  const used = new Set()
  const names = list.map((sheet, index) => {
    const base = safeSheetName(sheet.name, `Sheet${index + 1}`)
    let name = base
    let suffix = 2
    while (used.has(name)) name = `${base.slice(0, 28)}(${suffix++})`
    used.add(name)
    return name
  })
  const count = list.length
  const files = [
    { name: '[Content_Types].xml', data: contentTypes(count) },
    { name: '_rels/.rels', data: ROOT_RELS },
    { name: 'xl/workbook.xml', data: workbookXml(names) },
    { name: 'xl/_rels/workbook.xml.rels', data: workbookRels(count) },
    { name: 'xl/styles.xml', data: STYLES },
  ]
  list.forEach((sheet, index) => {
    files.push({ name: `xl/worksheets/sheet${index + 1}.xml`, data: sheetXml(sheet.rows) })
  })
  return zip(files)
}

/**
 * @param {string[][]} rows - sheet values; the first row is the header.
 * @param {string} [sheetName] - sheet tab name.
 * @returns {Buffer} .xlsx bytes.
 */
export function sheetToXlsx(rows, sheetName = '数据') {
  return sheetsToXlsx([{ name: sheetName, rows }])
}

/**
 * @param {{name?: string, csv: string}[]} sheets - exported CSV text per tab.
 * @returns {Buffer} .xlsx bytes.
 */
export function csvSheetsToXlsx(sheets) {
  return sheetsToXlsx((Array.isArray(sheets) ? sheets : []).map(sheet => ({ name: sheet?.name, rows: csvRows(sheet?.csv) })))
}

/** @param {string} csvText - exported CSV text. @returns {Buffer} .xlsx bytes. */
export function csvToXlsx(csvText) {
  return sheetToXlsx(csvRows(csvText))
}

/** @param {string} csvText - exported CSV text. @returns {string[][]} parsed rows. */
function csvRows(csvText) {
  const rows = parseCsv(String(csvText ?? ''))
  if (rows.length > 0 && rows[rows.length - 1].length === 1 && rows[rows.length - 1][0] === '') rows.pop()
  return rows
}

/** @param {string} filename - requested download name. @returns {string} the same name with .xlsx. */
export function xlsxName(filename) {
  const text = String(filename ?? '').trim() || 'douyin-export'
  return `${text.replace(/\.(csv|xlsx)$/i, '')}.xlsx`
}
