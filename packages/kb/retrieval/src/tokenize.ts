/**
 * Query and index tokenizer for the KB full-text search.
 *
 * The FTS5 `trigram` tokenizer (the availability probe lives in
 * {@link ./fts-availability.ts}) indexes and matches 3+ character sequences.
 * CJK text has no whitespace word boundaries, so both indexing and matching
 * use a sliding 3-character window; ASCII words are kept whole (lowercased by
 * the tokenizer). Query terms shorter than 3 characters cannot traverse the
 * trigram index and travel separately as LIKE terms the caller matches
 * against candidate rows in JS.
 * @module tokenizer
 */

/** The maximum CJK run length that stays a plain LIKE term. */
export const MIN_TRIGRAM_QUERY_LENGTH = 3

/** A parsed search query: an FTS5 MATCH expression plus LIKE fallback terms. */
export interface KbParsedQuery {
  /**
   * The FTS5 MATCH expression — quoted phrase terms joined by OR. Empty when
   * every term is a LIKE term.
   */
  readonly match: string
  /** Lowercased substrings a candidate row must be scanned for in JS. */
  readonly likeTerms: readonly string[]
}

/** Whether the character is CJK unified ideograph or common CJK punctuation range. */
function isCjk(char: string): boolean {
  const code = char.codePointAt(0) ?? 0
  return (code >= 0x4e00 && code <= 0x9fff) || (code >= 0x3400 && code <= 0x4dbf)
}

/** Whether the character is an ASCII word character (letter, digit, connector). */
function isAsciiWord(char: string): boolean {
  return /[A-Za-z0-9]/.test(char)
}

/** The 3-character sliding windows over one CJK run, in order. */
function cjkTrigrams(run: string): string[] {
  const grams: string[] = []
  for (let i = 0; i + MIN_TRIGRAM_QUERY_LENGTH <= run.length; i++) {
    grams.push(run.slice(i, i + MIN_TRIGRAM_QUERY_LENGTH))
  }
  return grams
}

/** Strip FTS5 phrase syntax characters; phrase queries are double-quoted. */
function quotePhrase(term: string): string {
  return `"${term.replaceAll('"', ' ')}"`
}

/**
 * Split one query into trigram phrase terms and LIKE fallback terms. The two
 * output sets are OR-complementary: either a phrase term matches the index or
 * a LIKE term matches a candidate row. Deduplicated, order-preserving.
 * @param query - raw user query text (any mix of CJK and ASCII).
 * @returns the MATCH expression (possibly empty) and the LIKE terms.
 */
export function parseQuery(query: string): KbParsedQuery {
  const phrases = new Set<string>()
  const likeTerms = new Set<string>()
  // Tokenize into runs of CJK, ASCII words, and everything else (separator).
  let current = ''
  let currentKind: 'cjk' | 'ascii' | 'other' = 'other'
  const flush = (): void => {
    if (current === '' || currentKind === 'other') return
    if (currentKind === 'ascii') {
      const word = current.toLowerCase()
      if (word.length >= MIN_TRIGRAM_QUERY_LENGTH) phrases.add(quotePhrase(word))
      else likeTerms.add(word)
      return
    }
    if (current.length >= MIN_TRIGRAM_QUERY_LENGTH) {
      for (const gram of cjkTrigrams(current)) phrases.add(quotePhrase(gram))
    } else {
      likeTerms.add(current)
    }
  }
  for (const char of query) {
    const kind = isCjk(char) ? 'cjk' : isAsciiWord(char) ? 'ascii' : 'other'
    if (kind !== currentKind) {
      flush()
      current = ''
      currentKind = kind
    }
    if (kind !== 'other') current += char
  }
  flush()
  return {
    match: [...phrases].join(' OR '),
    likeTerms: [...likeTerms],
  }
}

/**
 * Tokenize document text for indexing. The trigram tokenizer in the virtual
 * table does its own sliding window over CJK runs and lowercases ASCII, so
 * indexing needs no pre-tokenization — this function exists for tests to
 * assert the *effective* index terms a document contributes (the same window
 * the tokenizer applies) and for the fallback path if trigram ever becomes
 * unavailable.
 * @param text - document text.
 * @returns the effective 3-character grams and lowercase ASCII words.
 */
export function tokenizeDocument(text: string): { grams: readonly string[]; words: readonly string[] } {
  const grams: string[] = []
  const words: string[] = []
  let current = ''
  let currentKind: 'cjk' | 'ascii' | 'other' = 'other'
  const flush = (): void => {
    if (current === '' || currentKind === 'other') return
    if (currentKind === 'ascii') words.push(current.toLowerCase())
    else grams.push(...cjkTrigrams(current))
  }
  for (const char of text) {
    const kind = isCjk(char) ? 'cjk' : isAsciiWord(char) ? 'ascii' : 'other'
    if (kind !== currentKind) {
      flush()
      current = ''
      currentKind = kind
    }
    if (kind !== 'other') current += char
  }
  flush()
  return { grams, words }
}
