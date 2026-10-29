/**
 * Minimal docx fixture writer for the scheme-generation specs.
 *
 * A paragraph is declared as an ARRAY of run texts, so a spec can split one
 * marker across runs exactly the way Word does in the shipped templates. Run
 * texts are XML literals: a spec that needs special characters writes them
 * pre-escaped, mirroring what a real document carries.
 */

import JSZip from 'jszip'

/** Declarative content of one fixture document. */
export interface DocxSpec {
  /** One entry per paragraph; each paragraph is one entry per run. */
  paragraphs: string[][]
  /** Optional comment texts; when present the fixture carries word/comments.xml. */
  comments?: string[]
}

const CONTENT_TYPES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
  + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
  + '<Default Extension="xml" ContentType="application/xml"/>'
  + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
  + '<Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/>'
  + '</Types>'

const RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
  + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
  + '</Relationships>'

/**
 * Render the fixture into real docx bytes.
 * @param spec - paragraphs (as run lists) and optional comments.
 * @returns the zipped document bytes.
 */
export async function buildDocx(spec: DocxSpec): Promise<Buffer> {
  const zip = new JSZip()
  zip.file('[Content_Types].xml', CONTENT_TYPES)
  zip.file('_rels/.rels', RELS)
  const body = spec.paragraphs
    .map(runs => `<w:p>${runs.map(text => `<w:r><w:t xml:space="preserve">${text}</w:t></w:r>`).join('')}</w:p>`)
    .join('')
  zip.file('word/document.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
    + `<w:body>${body}</w:body></w:document>`)
  if (spec.comments !== undefined) {
    const items = spec.comments
      .map((text, index) => `<w:comment w:id="${String(index)}" w:author="fixture"><w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p></w:comment>`)
      .join('')
    zip.file('word/comments.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
      + `${items}</w:comments>`)
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}
