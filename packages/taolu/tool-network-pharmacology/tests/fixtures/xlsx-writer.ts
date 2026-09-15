/**
 * A minimal XLSX writer for this package's specs.
 *
 * The reader under test is this package's own bounded container reader; this
 * module exists so a spec can produce the exact workbook shapes the contract
 * must survive — shared-string and inline cells, numeric cells, a target
 * column beside an ingredient column, a very wide row — without a second
 * spreadsheet package in the dependency graph. It writes the smallest part
 * set the format needs: content types, the root and workbook relationships,
 * the workbook, one shared-string table, and one worksheet.
 *
 * Test-only.
 */

import { deflateRawSync } from 'node:zlib'

/** One worksheet's rows, as the writer accepts them. */
export interface FixtureSheet {
  /** Worksheet name. */
  name: string
  /** Rows of cells; an empty string becomes an absent cell. */
  rows: readonly FixtureCell[][]
}

/** One cell: shared text, a number's stored text, or forced inline text. */
export type FixtureCell = string | number | { inline: string }

/** Whether entries are stored raw or deflated. */
export type FixtureCompression = 'store' | 'deflate'

/** One ZIP entry: its name and bytes. */
interface ZipEntry {
  name: string
  content: Buffer
}

const CRC_TABLE = buildCrcTable()

/** Standard CRC-32 table for the ZIP records. */
function buildCrcTable(): Uint32Array {
  const table = new Uint32Array(256)
  for (let index = 0; index < 256; index++) {
    let value = index
    for (let bit = 0; bit < 8; bit++) value = (value & 1) === 1 ? 0xEDB88320 ^ (value >>> 1) : value >>> 1
    table[index] = value >>> 0
  }
  return table
}

/** CRC-32 of one buffer, as the ZIP format records it. */
function crc32(content: Buffer): number {
  let crc = 0xFFFFFFFF
  for (const byte of content) crc = (CRC_TABLE[(crc ^ byte) & 0xFF] as number) ^ (crc >>> 8)
  return (crc ^ 0xFFFFFFFF) >>> 0
}

/**
 * Build one ZIP container.
 * @param entries - the entries to store, in order.
 * @param compression - whether entry data is stored raw or deflated.
 * @returns the complete archive bytes.
 */
function zip(entries: readonly ZipEntry[], compression: FixtureCompression): Buffer {
  const method = compression === 'deflate' ? 8 : 0
  const chunks: Buffer[] = []
  const directory: Buffer[] = []
  let offset = 0
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8')
    const data = compression === 'deflate' ? deflateRawSync(entry.content) : entry.content
    const crc = crc32(entry.content)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(method, 8)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(entry.content.length, 22)
    local.writeUInt16LE(name.length, 26)
    chunks.push(local, name, data)

    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(method, 10)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(data.length, 20)
    central.writeUInt32LE(entry.content.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE(offset, 42)
    directory.push(central, name)
    offset += local.length + name.length + data.length
  }
  const centralSize = directory.reduce((total, part) => total + part.length, 0)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(centralSize, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...chunks, ...directory, end])
}

/** Escape one XML text node. */
function xmlText(value: string): string {
  return value
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;')
    .replace(/"/gu, '&quot;')
}

/** The A-style column reference of a zero-based column index. */
function columnReference(index: number): string {
  let value = index
  let reference = ''
  do {
    reference = String.fromCharCode(65 + (value % 26)) + reference
    value = Math.floor(value / 26) - 1
  } while (value >= 0)
  return reference
}

/**
 * Build one worksheet part from a sheet's rows.
 * @param sheet - the sheet specification.
 * @param sharedIndex - shared-string index per text, or `undefined` to force inline text.
 * @returns the worksheet XML.
 */
function worksheetXml(sheet: FixtureSheet, sharedIndex: ReadonlyMap<string, number> | undefined): string {
  const rows: string[] = []
  for (const [rowIndex, row] of sheet.rows.entries()) {
    const cells: string[] = []
    for (const [columnIndex, cell] of row.entries()) {
      if (cell === '' || cell === undefined) continue
      const reference = `${columnReference(columnIndex)}${String(rowIndex + 1)}`
      if (typeof cell === 'number') {
        cells.push(`<c r="${reference}" t="n"><v>${String(cell)}</v></c>`)
      } else if (typeof cell === 'string') {
        const index = sharedIndex?.get(cell)
        cells.push(index === undefined
          ? `<c r="${reference}" t="inlineStr"><is><t>${xmlText(cell)}</t></is></c>`
          : `<c r="${reference}" t="s"><v>${String(index)}</v></c>`)
      } else {
        cells.push(`<c r="${reference}" t="inlineStr"><is><t>${xmlText(cell.inline)}</t></is></c>`)
      }
    }
    rows.push(`<row r="${String(rowIndex + 1)}">${cells.join('')}</row>`)
  }
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
    + `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`
    + `<sheetData>${rows.join('')}</sheetData></worksheet>`
}

/**
 * Build a complete XLSX workbook with one worksheet.
 * @param sheet - the worksheet.
 * @param options - `compression` picks stored or deflated entries; `mode: 'inline'` writes every text cell inline and omits the shared-string table.
 * @returns the workbook bytes.
 */
export function buildWorkbookBytes(
  sheet: FixtureSheet,
  options: { compression?: FixtureCompression; mode?: 'shared' | 'inline' } = {},
): Buffer {
  const compression = options.compression ?? 'deflate'
  const mode = options.mode ?? 'shared'
  const shared: string[] = []
  const sharedIndex = new Map<string, number>()
  if (mode === 'shared') {
    for (const row of sheet.rows) {
      for (const cell of row) {
        if (typeof cell !== 'string' || cell === '' || sharedIndex.has(cell)) continue
        sharedIndex.set(cell, shared.length)
        shared.push(cell)
      }
    }
  }
  const entries: ZipEntry[] = [
    {
      name: '[Content_Types].xml',
      content: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
        + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
        + `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>`
        + `<Default Extension="xml" ContentType="application/xml"/>`
        + `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>`
        + `</Types>`,
        'utf8',
      ),
    },
    {
      name: '_rels/.rels',
      content: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
        + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
        + `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>`
        + `</Relationships>`,
        'utf8',
      ),
    },
    {
      name: 'xl/workbook.xml',
      content: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
        + `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" `
        + `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>`
        + `<sheet name="${xmlText(sheet.name)}" sheetId="1" r:id="rId1"/>`
        + `</sheets></workbook>`,
        'utf8',
      ),
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      content: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
        + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
        + `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>`
        + `</Relationships>`,
        'utf8',
      ),
    },
    {
      name: 'xl/worksheets/sheet1.xml',
      content: Buffer.from(worksheetXml(sheet, mode === 'shared' ? sharedIndex : undefined), 'utf8'),
    },
  ]
  if (mode === 'shared') {
    entries.push({
      name: 'xl/sharedStrings.xml',
      content: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
        + `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${String(shared.length)}" uniqueCount="${String(shared.length)}">`
        + shared.map(text => `<si><t>${xmlText(text)}</t></si>`).join('')
        + `</sst>`,
        'utf8',
      ),
    })
  }
  return zip(entries, compression)
}
