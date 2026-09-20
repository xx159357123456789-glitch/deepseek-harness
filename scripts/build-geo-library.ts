/**
 * Build the Geo dataset library JSONL from the reviewed workbook.
 *
 * Usage: `node --stack-size=4000 --import tsx/esm scripts/build-geo-library.ts <workbook.xlsx> <output.jsonl>`
 *
 * The stack-size flag is required: the workbook is 36 MB and 171,376 rows, and
 * the xlsx reader overflows Node's default stack on it.
 * @module scripts/build-geo-library
 */

import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  buildGeoLibrary,
  readSourceBytes,
  readWorkbookSheet,
  toWorkbookRows,
} from '../packages/taolu/tool-geo-datasets/src/build.ts'

/** Run one build and print its summary line. */
async function main(): Promise<void> {
  const [sourcePath, outputPath] = process.argv.slice(2)
  if (sourcePath === undefined || outputPath === undefined) {
    throw new Error('usage: build-geo-library.ts <workbook.xlsx> <output.jsonl>')
  }
  const source = resolve(sourcePath)
  const output = resolve(outputPath)
  const read = readSourceBytes(source)
  const sheet = await readWorkbookSheet(read.bytes)
  const build = buildGeoLibrary(toWorkbookRows(sheet))
  const lines = build.records.map(record => JSON.stringify(record))
  writeFileSync(output, lines.length === 0 ? '' : `${lines.join('\n')}\n`, 'utf8')
  const summary = [
    `source=${source}`,
    `sha256=${read.sha256}`,
    `rowsRead=${String(build.stats.rowsRead)}`,
    `recordsWritten=${String(build.records.length)}`,
    `blacklistedSkipped=${String(build.stats.blacklisted)}`,
    `unknownVocabulary=${String(build.stats.unknownVocabulary)}`,
    `rowsWithoutGse=${String(build.stats.rowsWithoutGse)}`,
    `groupsTruncated=${String(build.stats.groupsTruncated)}`,
    `output=${output}`,
  ]
  process.stdout.write(`geo-library ${summary.join(' ')}\n`)
}

await main()
