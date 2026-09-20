/**
 * Fixture stand-in for qa-service's `src/docx.ts`: the export name and the
 * return reading are the real service's, while the bytes it reads are a plain
 * text protocol a spec can author directly — `#comment author=… context=…`
 * opens one comment whose following non-empty lines are its text, `#extra
 * label=…` opens one extra block the same way, and every other non-empty line
 * is a body paragraph.
 */

import { readFileSync } from 'node:fs'

/** One comment block's header line. */
const COMMENT_HEADER = /^#comment\s+author=(.+?)\s+context=(.*)$/

/** One extra block's header line. */
const EXTRA_HEADER = /^#extra\s+label=(.+)$/

/**
 * Return the scripted docx reading for one file.
 * @param path - the file path the caller supplied.
 * @returns the parsed paragraphs, comments, and extras.
 */
export function readDocx(path: string): {
  paragraphs: string[]
  comments: { id: string, author: string, text: string, context: string }[]
  extras: { label: string, paragraphs: string[] }[]
} {
  const lines = readFileSync(path, 'utf8').split(/\r?\n/)
  const paragraphs: string[] = []
  const comments: { id: string, author: string, text: string, context: string }[] = []
  const extras: { label: string, paragraphs: string[] }[] = []
  let comment: { author: string, context: string, text: string } | undefined
  let extra: { label: string, paragraphs: string[] } | undefined
  const flush = (): void => {
    if (comment !== undefined) {
      comments.push({ id: String(comments.length + 1), author: comment.author, text: comment.text, context: comment.context })
      comment = undefined
    }
    if (extra !== undefined) {
      extras.push({ label: extra.label, paragraphs: extra.paragraphs })
      extra = undefined
    }
  }
  for (const line of lines) {
    const commentHeader = COMMENT_HEADER.exec(line)
    if (commentHeader !== null) {
      flush()
      comment = { author: commentHeader[1] ?? '', context: commentHeader[2] ?? '', text: '' }
      continue
    }
    const extraHeader = EXTRA_HEADER.exec(line)
    if (extraHeader !== null) {
      flush()
      extra = { label: extraHeader[1] ?? '', paragraphs: [] }
      continue
    }
    if (line.trim() === '') continue
    if (comment !== undefined) {
      comment.text = comment.text === '' ? line : `${comment.text}\n${line}`
      continue
    }
    if (extra !== undefined) {
      extra.paragraphs.push(line)
      continue
    }
    paragraphs.push(line)
  }
  flush()
  return { paragraphs, comments, extras }
}
