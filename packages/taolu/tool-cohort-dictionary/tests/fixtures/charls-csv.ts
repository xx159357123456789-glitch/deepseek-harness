/**
 * CHARLS GBK byte fixtures for this package's specs.
 *
 * Node cannot encode GBK, so the canonical CSV bytes are precomputed through
 * Windows code page 936 and pinned here as hexadecimal. The fixture covers the
 * shapes the source file actually has: a GBK header, CRLF rows, a quoted field
 * with an embedded comma, and a trailing newline.
 *
 * Test-only.
 */

/**
 * One canonical CHARLS.csv as GBK bytes:
 * `列名,含义` / `gender,性别` / `srh,自评健康` /
 * `cesd10,"心理健康(30分,越大越差)"` / `diabe_1,糖尿病(包括血检检测)`, CRLF-joined
 * with a trailing newline.
 */
const CHARLS_CSV_GBK_HEX
  = 'c1d0c3fb2cbaacd2e50d0a67'
  + '656e6465722cd0d4b1f00d0a7372682cd7d4c6c0bda1bfb50d0a6365736431302c22d0c'
  + '4c0edbda1bfb5283330b7d62cd4bdb4f3d4bdb2ee29220d0a64696162655f312cccc7c4'
  + 'f2b2a128b0fcc0a8d1aabcecbcecb2e2290d0a'

/**
 * Build one canonical GBK CHARLS.csv.
 * @returns the file bytes.
 */
export function charlsCsvGbk(): Buffer {
  return Buffer.from(CHARLS_CSV_GBK_HEX, 'hex')
}

/**
 * Build the same CSV content as UTF-8 bytes with a byte-order mark, the shape
 * a re-encoded deployment supplies.
 * @returns the file bytes.
 */
export function charlsCsvUtf8Bom(): Buffer {
  const body = [
    '列名,含义',
    'gender,性别',
    'srh,自评健康',
    'cesd10,"心理健康(30分,越大越差)"',
    'diabe_1,糖尿病(包括血检检测)',
    '',
  ].join('\r\n')
  return Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF]), Buffer.from(body, 'utf8')])
}

/**
 * Build one CHARLS.csv as UTF-8 bytes without a byte-order mark: without the
 * BOM the bytes decode as GBK, so the Chinese header becomes mojibake and the
 * header check must reject the file instead of silently reading it.
 * @returns the file bytes.
 */
export function charlsCsvUtf8NoBom(): Buffer {
  const body = [
    '列名,含义',
    'gender,性别',
    '',
  ].join('\r\n')
  return Buffer.from(body, 'utf8')
}
