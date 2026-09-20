/**
 * A minimal XLSX writer for this package's specs.
 *
 * The reader under test is `read-excel-file`; this module exists so a spec can
 * produce the exact clinical workbook edge cases the reader must survive — a
 * header-only sheet, an unreadable file, a directory of matched files larger
 * than the record bound — without a second spreadsheet package in the
 * dependency graph. It writes the smallest part set the format needs: the
 * content types, the root and workbook relationships, the workbook, one
 * shared-string table, and one worksheet per sheet.
 *
 * Test-only. The XLSX parsing under test is the library's, not this writer's.
 */

import { deflateRawSync } from 'node:zlib'

/** One worksheet's rows, as the writer accepts them. */
export interface SheetSpec {
  /** Worksheet name. */
  name: string
  /** Rows of cell text; an empty string becomes an absent cell. */
  rows: readonly (readonly string[])[]
}

/** One ZIP entry: its name and bytes. */
interface ZipEntry {
  name: string
  content: Buffer
}

const CRC_TABLE = buildCrcTable()

/** Standard CRC-32 table for the ZIP central directory. */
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
 * Build one ZIP container with deflated entries.
 * @param entries - the entries to store, in order.
 * @returns the complete archive bytes.
 */
function zip(entries: readonly ZipEntry[]): Buffer {
  const chunks: Buffer[] = []
  const directory: Buffer[] = []
  let offset = 0
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8')
    const deflated = deflateRawSync(entry.content)
    const crc = crc32(entry.content)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0, 6)
    local.writeUInt16LE(8, 8)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(deflated.length, 18)
    local.writeUInt32LE(entry.content.length, 22)
    local.writeUInt16LE(name.length, 26)
    chunks.push(local, name, deflated)

    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0, 8)
    central.writeUInt16LE(8, 10)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(deflated.length, 20)
    central.writeUInt32LE(entry.content.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE(offset, 42)
    directory.push(central, name)
    offset += local.length + name.length + deflated.length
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

/** The column letters of a rows-first matrix, from `A`. */
function columnName(index: number): string {
  let value = index
  let name = ''
  do {
    name = String.fromCharCode(65 + (value % 26)) + name
    value = Math.floor(value / 26) - 1
  } while (value >= 0)
  return name
}

/**
 * Build one worksheet part from a sheet's rows.
 * @param sheet - the sheet specification.
 * @param sharedIndex - shared-string index per cell text.
 * @returns the worksheet XML.
 */
function worksheetXml(sheet: SheetSpec, sharedIndex: ReadonlyMap<string, number>): string {
  const rows: string[] = []
  for (const [rowIndex, row] of sheet.rows.entries()) {
    const cells: string[] = []
    for (const [columnIndex, text] of row.entries()) {
      if (text === '') continue
      const index = sharedIndex.get(text)
      const reference = `${columnName(columnIndex)}${String(rowIndex + 1)}`
      cells.push(index === undefined
        ? `<c r="${reference}" t="inlineStr"><is><t>${xmlText(text)}</t></is></c>`
        : `<c r="${reference}" t="s"><v>${String(index)}</v></c>`)
    }
    rows.push(`<row r="${String(rowIndex + 1)}">${cells.join('')}</row>`)
  }
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    + `<sheetData>${rows.join('')}</sheetData></worksheet>`
}

/**
 * Build a complete XLSX workbook with one or more worksheets.
 * @param sheets - the worksheets, in workbook order.
 * @returns the workbook bytes.
 */
export function buildWorkbook(sheets: readonly SheetSpec[]): Buffer {
  const shared: string[] = []
  const sharedIndex = new Map<string, number>()
  for (const sheet of sheets) {
    for (const row of sheet.rows) {
      for (const text of row) {
        if (text === '' || sharedIndex.has(text)) continue
        sharedIndex.set(text, shared.length)
        shared.push(text)
      }
    }
  }
  const entries: ZipEntry[] = [
    {
      name: '[Content_Types].xml',
      content: Buffer.from(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        + '<Default Extension="xml" ContentType="application/xml"/>'
        + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        + '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>'
        + sheets.map((_, index) => `<Override PartName="/xl/worksheets/sheet${String(index + 1)}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')
        + '</Types>',
        'utf8',
      ),
    },
    {
      name: '_rels/.rels',
      content: Buffer.from(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
        + '</Relationships>',
        'utf8',
      ),
    },
    {
      name: 'xl/workbook.xml',
      content: Buffer.from(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        + 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'
        + sheets.map((sheet, index) => `<sheet name="${xmlText(sheet.name)}" sheetId="${String(index + 1)}" r:id="rId${String(index + 1)}"/>`).join('')
        + '</sheets></workbook>',
        'utf8',
      ),
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      content: Buffer.from(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        + sheets.map((_, index) => `<Relationship Id="rId${String(index + 1)}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${String(index + 1)}.xml"/>`).join('')
        + `<Relationship Id="rId${String(sheets.length + 1)}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>`
        + '</Relationships>',
        'utf8',
      ),
    },
    {
      name: 'xl/sharedStrings.xml',
      content: Buffer.from(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        + `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${String(shared.length)}" uniqueCount="${String(shared.length)}">`
        + shared.map(text => `<si><t>${xmlText(text)}</t></si>`).join('')
        + '</sst>',
        'utf8',
      ),
    },
    ...sheets.map((sheet, index) => ({
      name: `xl/worksheets/sheet${String(index + 1)}.xml`,
      content: Buffer.from(worksheetXml(sheet, sharedIndex), 'utf8'),
    })),
  ]
  return zip(entries)
}
