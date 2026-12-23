var TAOLU_COHORT_TOOL_NAME = "taolu_cohort_variable_search";
var TAOLU_COHORT_META_VERSION = 1;
var CHARLS_DICTIONARY_FILE = "CHARLS.csv";
var CLHLS_DICTIONARY_FILE = "CLHLS.xlsx";
var TaoluCohortError = class extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
    this.name = "TaoluCohortError";
  }
  code;
};
function isGatewayMode(c) {
  return !!c.gatewayUrl?.trim();
}
function normalizeTerm(value) {
  return value.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim();
}
function searchDictionaries(keyword, charls, clhls, maxMatches) {
  const wanted = normalizeTerm(keyword);
  if (wanted === "") return { matches: [], totalMatches: 0, truncated: false };
  const matches = [];
  let totalMatches = 0;
  for (const dictionary of [charls, clhls]) {
    for (const entry of dictionary.entries) {
      if (!normalizeTerm(entry.variable).includes(wanted) && !normalizeTerm(entry.meaning).includes(wanted)) continue;
      totalMatches += 1;
      if (matches.length < maxMatches) {
        matches.push({ queue: dictionary.queue, variable: entry.variable, meaning: entry.meaning, file: dictionary.file, sha256: dictionary.sha256, rowNumber: entry.rowNumber });
      }
    }
  }
  return { matches, totalMatches, truncated: totalMatches > matches.length };
}
import { z } from "zod";
var WIRE_BOUNDS = { pendingCallIds: 32, matches: 64, limitations: 16, sources: 2, file: 256, sha256: 64, variable: 128, meaning: 512, queue: 16, encoding: 16, requestField: 512, errorCode: 64, errorMessage: 2048, timestamp: 64 };
var CONFIG_CEILINGS = { maxFileBytes: 64 * 1024 * 1024, maxRecords: 1e5, maxQueryChars: WIRE_BOUNDS.requestField, maxMatches: WIRE_BOUNDS.matches };
function boundedString(max) {
  return z.string().max(max);
}
var queueSchema = z.enum(["CHARLS", "CLHLS"]);
var encodingSchema = z.enum(["gbk", "utf-8"]);
var sourceSchema = z.object({ queue: queueSchema, file: boundedString(WIRE_BOUNDS.file), sha256: boundedString(WIRE_BOUNDS.sha256), byteSize: z.number().int().nonnegative(), encoding: encodingSchema, modifiedAt: boundedString(WIRE_BOUNDS.timestamp), records: z.number().int().nonnegative(), recordsTruncated: z.boolean() }).strict();
var hitSchema = z.object({ queue: queueSchema, variable: boundedString(WIRE_BOUNDS.variable), meaning: boundedString(WIRE_BOUNDS.meaning), file: boundedString(WIRE_BOUNDS.file), sha256: boundedString(WIRE_BOUNDS.sha256), rowNumber: z.number().int().positive() }).strict();
var settledStatusSchema = z.enum(["completed", "no_match", "failed", "cancelled"]);
var durableStatusSchema = z.enum(["completed", "no_match", "failed", "cancelled", "running"]);
var presentedStatusSchema = z.enum(["completed", "no_match", "failed", "cancelled", "running", "interrupted"]);
var runSchema = z.object({ callId: boundedString(WIRE_BOUNDS.errorCode), input: z.object({ keyword: boundedString(WIRE_BOUNDS.requestField) }).strict(), status: durableStatusSchema, startedAt: z.number(), completedAt: z.number().optional(), conclusion: boundedString(WIRE_BOUNDS.errorMessage).optional(), limitations: z.array(boundedString(WIRE_BOUNDS.errorMessage)).max(WIRE_BOUNDS.limitations).optional(), hits: z.array(hitSchema).max(WIRE_BOUNDS.matches).optional(), sources: z.array(sourceSchema).length(WIRE_BOUNDS.sources).optional(), totalMatches: z.number().int().nonnegative().optional(), truncated: z.boolean().optional(), error: z.object({ name: boundedString(WIRE_BOUNDS.errorCode).optional(), code: boundedString(WIRE_BOUNDS.errorCode), message: boundedString(WIRE_BOUNDS.errorMessage) }).strict().optional() }).strict();
var presentedRunSchema = runSchema.extend({ status: presentedStatusSchema });
var projectionSchema = z.object({ tool: z.literal(TAOLU_COHORT_TOOL_NAME), metaVersion: z.literal(TAOLU_COHORT_META_VERSION), latest: presentedRunSchema.nullable(), pending: z.number().int().nonnegative().max(WIRE_BOUNDS.pendingCallIds), settled: z.number().int().nonnegative() }).strict();
var projectionStateSchema = z.object({ latest: runSchema.nullable(), pendingCallIds: z.array(boundedString(WIRE_BOUNDS.errorCode)).max(WIRE_BOUNDS.pendingCallIds), settled: z.number().int().nonnegative() }).strict();
var resultMetaSchema = z.object({ tool: z.literal(TAOLU_COHORT_TOOL_NAME), metaVersion: z.literal(TAOLU_COHORT_META_VERSION), status: settledStatusSchema, conclusion: boundedString(WIRE_BOUNDS.errorMessage), limitations: z.array(boundedString(WIRE_BOUNDS.errorMessage)).max(WIRE_BOUNDS.limitations), hits: z.array(hitSchema).max(WIRE_BOUNDS.matches).optional(), sources: z.array(sourceSchema).length(WIRE_BOUNDS.sources), totalMatches: z.number().int().nonnegative(), truncated: z.boolean() }).strict();
var CHARLS_LICENSE_LIMITATION = "CHARLS 数据许可明文禁止商业用途与再分发；本平台用于售前（商业）场景，数据所有方已决定自担风险继续（REQ-W3-002）。这不是法律结论。";
var CLHLS_EVIDENCE_LIMITATION = "CLHLS：证据矩阵列 0/901 全空、无已登记证据（W0-B）——该队列暂无已核验证据，仅有变量字典。";
var DICTIONARY_ONLY_LIMITATION = "本结果仅描述变量字典：命中说明字典收录该关键词，未命中仅说明字典无命中，不构成现实中该变量不存在的结论。";
async function runSearch(keyword, deps, signal) {
  const { config } = deps;
  const trimmed = keyword.trim();
  if (trimmed.length === 0) return failure("INVALID_INPUT", "the keyword must be a non-empty string");
  if (trimmed.length > config.maxQueryChars) {
    return failure("INVALID_INPUT", `the keyword must be at most ${String(config.maxQueryChars)} characters`);
  }
  if (signal.aborted) throw abortError();
  if (isGatewayMode(config)) return runGatewaySearch(trimmed, config, signal);
  let charls;
  let clhls;
  try {
    const reads = await deps.readDictionaries(readPolicy(config));
    charls = reads.charls;
    clhls = reads.clhls;
  } catch (error) {
    return fromThrown(error);
  }
  if (signal.aborted) throw abortError();
  const search = searchDictionaries(trimmed, charls, clhls, config.maxMatches);
  return { kind: "settled", result: { status: search.matches.length > 0 ? "completed" : "no_match", metaVersion: TAOLU_COHORT_META_VERSION, tool: TAOLU_COHORT_TOOL_NAME, conclusion: conclusion(trimmed, search.totalMatches, charls, clhls), limitations: limitations(search, config.maxMatches, charls, clhls), ...search.matches.length === 0 ? {} : { hits: search.matches }, sources: [sourceOf(charls), sourceOf(clhls)], totalMatches: search.totalMatches, truncated: search.truncated } };
}
async function runGatewaySearch(keyword, config, signal) {
  const controller = new AbortController();
  let timedOut = false;
  const timeoutMs = config.gatewayRequestTimeoutMs ?? 6e4;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const forwardAbort = () => controller.abort();
  signal.addEventListener("abort", forwardAbort);
  const url = `${config.gatewayUrl}/api/cohort/search?q=${encodeURIComponent(keyword)}`;
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      return failure("GATEWAY_ERROR", `the gateway answered ${String(response.status)} for ${url}`);
    }
    return { kind: "settled", result: await response.json() };
  } catch (error) {
    if (signal.aborted) throw abortError();
    if (timedOut) {
      return failure("GATEWAY_ERROR", `the gateway request for ${url} exceeded ${String(timeoutMs)} ms`);
    }
    const message = error instanceof Error ? error.message : String(error);
    return failure("GATEWAY_ERROR", `the gateway request for ${url} failed: ${message}`);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", forwardAbort);
  }
}
function readPolicy(config) {
  return { dataDir: config.dataDir, maxFileBytes: config.maxFileBytes, maxRecords: config.maxRecords };
}
function failure(code, message) {
  return { kind: "failure", code, message };
}
function fromThrown(error) {
  if (error instanceof TaoluCohortError) return failure(error.code, error.message);
  const message = error instanceof Error ? error.message : String(error);
  return failure("INVALID_SOURCE", message);
}
function abortError() {
  return new DOMException("the cohort dictionary search call was cancelled", "AbortError");
}
function dictionarySizes(charls, clhls) {
  return `CHARLS ${String(charls.records)} 条、CLHLS ${String(clhls.records)} 条`;
}
function conclusion(keyword, totalMatches, charls, clhls) {
  const searched = `已在 CHARLS 与 CLHLS 变量字典（${dictionarySizes(charls, clhls)}）中检索关键词「${keyword}」`;
  if (totalMatches === 0) return `${searched}，无命中。这只说明两份字典没有收录该关键词，不构成该变量不存在的结论。`;
  return `${searched}，共命中 ${String(totalMatches)} 个变量。`;
}
function limitations(search, maxMatches, charls, clhls) {
  return [CHARLS_LICENSE_LIMITATION, CLHLS_EVIDENCE_LIMITATION, DICTIONARY_ONLY_LIMITATION, ...search.truncated ? [`命中数超过单次报告上限（${String(maxMatches)}），仅返回前 ${String(search.matches.length)} 条；totalMatches ${String(search.totalMatches)} 为字典内全部命中数。`] : [], ...charls.recordsTruncated || clhls.recordsTruncated ? ["配置的 maxRecords 低于字典实际条数，仅保留每份字典的前若干条；本结果的检索范围因此小于完整字典。"] : []];
}
function sourceOf(read) {
  return { queue: read.queue, file: read.file, sha256: read.sha256, byteSize: read.byteSize, encoding: read.encoding, modifiedAt: read.modifiedAt, records: read.records, recordsTruncated: read.recordsTruncated };
}
import { createHash } from "node:crypto";
import { closeSync, fstatSync, openSync, readSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import readXlsxFile from "read-excel-file/node";
var CHARLS_HEADER = ["列名", "含义"];
var CLHLS_HEADER = ["Variable", "Label"];
var UTF8_BOM = Buffer.from([239, 187, 191]);
function assertWithinByteBound(byteSize, file, maxFileBytes) {
  if (byteSize <= maxFileBytes) return;
  throw new TaoluCohortError("SOURCE_OVER_BOUND", `the configured ${file} dictionary is ${String(byteSize)} bytes, over the configured ${String(maxFileBytes)}-byte bound`);
}
function sourceFailureReason(error) {
  const code = error?.code;
  return code === "ENOENT" ? "does not exist" : `cannot be read (${code ?? String(error)})`;
}
function readSourceBytes(path, file, maxFileBytes) {
  let handle;
  try {
    handle = openSync(path, "r");
  } catch (error) {
    throw new TaoluCohortError("SOURCE_MISSING", `the configured ${file} dictionary ${sourceFailureReason(error)}: ${file}`);
  }
  try {
    const stats = fstatSync(handle);
    if (!stats.isFile()) {
      throw new TaoluCohortError("SOURCE_MISSING", `the configured ${file} dictionary is not a file: ${file}`);
    }
    const byteSize = stats.size;
    assertWithinByteBound(byteSize, file, maxFileBytes);
    const bytes = Buffer.alloc(byteSize);
    let read = 0;
    while (read < byteSize) {
      const chunk = readSync(handle, bytes, read, byteSize - read, read);
      if (chunk === 0) break;
      read += chunk;
    }
    if (read !== byteSize) {
      throw new TaoluCohortError("INVALID_SOURCE", `the configured ${file} dictionary could not be read completely (${String(read)} of ${String(byteSize)} bytes)`);
    }
    return { bytes, modifiedMs: stats.mtimeMs, byteSize };
  } finally {
    closeSync(handle);
  }
}
function sha256Hex(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}
function decodeDictionaryText(bytes, file) {
  if (bytes.subarray(0, UTF8_BOM.length).equals(UTF8_BOM)) {
    try {
      const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(UTF8_BOM.length));
      return { text, encoding: "utf-8" };
    } catch {
      throw new TaoluCohortError("INVALID_SOURCE", `the configured ${file} dictionary declares a UTF-8 byte-order mark but its text does not decode as UTF-8`);
    }
  }
  let decoder;
  try {
    decoder = new TextDecoder("gbk");
  } catch {
    throw new TaoluCohortError("INVALID_SOURCE", `the configured ${file} dictionary is GBK and this Node build cannot decode GBK (full ICU required)`);
  }
  return { text: decoder.decode(bytes), encoding: "gbk" };
}
function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  const endField = () => {
    row.push(field);
    field = "";
  };
  const endRow = () => {
    endField();
    rows.push(row);
    row = [];
  };
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += character;
      }
      continue;
    }
    if (character === '"' && field === "") {
      quoted = true;
    } else if (character === ",") {
      endField();
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && text[index + 1] === "\n") index += 1;
      endRow();
    } else {
      field += character;
    }
  }
  if (field !== "" || row.length > 0) endRow();
  return rows;
}
function readCharlsDictionary(policy) {
  return readCsvDictionary(policy, "CHARLS", CHARLS_DICTIONARY_FILE, CHARLS_HEADER);
}
function readClhlsDictionary(policy) {
  return readXlsxDictionary(policy, "CLHLS", CLHLS_DICTIONARY_FILE, CLHLS_HEADER);
}
function readCsvDictionary(policy, queue, file, header) {
  const path = join(policy.dataDir, file);
  const source = readSourceBytes(path, file, policy.maxFileBytes);
  const { text, encoding } = decodeDictionaryText(source.bytes, file);
  const rows = parseCsvRows(text);
  const first = rows[0];
  if (first === void 0 || first.length < header.length || header.some((name, index) => (first[index] ?? "").trim() !== name)) {
    throw new TaoluCohortError("INVALID_SOURCE", `the configured ${file} dictionary header is ${JSON.stringify(first ?? null)}, expected ${JSON.stringify(header)}`);
  }
  const entries = [];
  for (const [rowIndex, fields] of rows.entries()) {
    if (rowIndex === 0) continue;
    if (!fields.some((field) => field.trim() !== "")) continue;
    if (fields.length !== 2) {
      throw new TaoluCohortError("INVALID_SOURCE", `the configured ${file} dictionary row ${String(rowIndex + 1)} has ${String(fields.length)} fields, expected exactly 2`);
    }
    const variable = fields[0]?.trim() ?? "";
    const meaning = fields[1]?.trim() ?? "";
    if (variable === "" || meaning === "") {
      throw new TaoluCohortError("INVALID_SOURCE", `the configured ${file} dictionary row ${String(rowIndex + 1)} has an empty variable name or meaning`);
    }
    entries.push({ variable, meaning, rowNumber: rowIndex + 1 });
  }
  return buildRead(queue, file, source, encoding, entries, policy.maxRecords);
}
async function readXlsxDictionary(policy, queue, file, header) {
  const path = join(policy.dataDir, file);
  const source = readSourceBytes(path, file, policy.maxFileBytes);
  let sheets;
  try {
    sheets = await readXlsxFile(source.bytes, { trim: true });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new TaoluCohortError("INVALID_SOURCE", `the configured ${file} dictionary is not readable as a workbook: ${reason}`);
  }
  const first = sheets[0];
  if (first === void 0) {
    throw new TaoluCohortError("EMPTY_SOURCE", `the configured ${file} dictionary holds no worksheet`);
  }
  const headerRow = first.data[0]?.map(cellText);
  if (headerRow === void 0 || header.length !== 2 || (headerRow[0] ?? "").trim() !== header[0] || (headerRow[1] ?? "").trim() !== header[1]) {
    throw new TaoluCohortError("INVALID_SOURCE", `the configured ${file} dictionary header is ${JSON.stringify(headerRow ?? null)}, expected ${JSON.stringify(header)}`);
  }
  const entries = [];
  for (const [rowIndex, cells] of first.data.entries()) {
    if (rowIndex === 0) continue;
    const fields = cells.map(cellText);
    if (!fields.some((field) => field.trim() !== "")) continue;
    if (fields.length < 2) {
      throw new TaoluCohortError("INVALID_SOURCE", `the configured ${file} dictionary row ${String(rowIndex + 1)} has ${String(fields.length)} columns, expected at least 2`);
    }
    const variable = (fields[0] ?? "").trim();
    const meaning = (fields[1] ?? "").trim();
    if (variable === "" || meaning === "") {
      throw new TaoluCohortError("INVALID_SOURCE", `the configured ${file} dictionary row ${String(rowIndex + 1)} has an empty variable name or meaning`);
    }
    entries.push({ variable, meaning, rowNumber: rowIndex + 1 });
  }
  return buildRead(queue, file, source, "utf-8", entries, policy.maxRecords);
}
function buildRead(queue, file, source, encoding, entries, maxRecords) {
  const retained = entries.slice(0, maxRecords);
  return { queue, file, sha256: sha256Hex(source.bytes), byteSize: source.byteSize, encoding, modifiedAt: new Date(Math.floor(source.modifiedMs / 1e3) * 1e3).toISOString(), records: retained.length, recordsTruncated: entries.length > maxRecords, entries: retained };
}
function cellText(value) {
  if (value === null || value === void 0) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") return String(value);
  const date = value;
  return date instanceof Date ? date.toISOString() : String(date);
}
export { readCharlsDictionary, readClhlsDictionary, runSearch };
