var GATEWAY_REQUEST_TIMEOUT_MS_DEFAULT = 12e4;
function isGatewayMode(c) {
  return !!c.gatewayUrl?.trim();
}
var NetworkPharmacologySourceUnavailableError = class extends Error {
  constructor(state, source, message) {
    super(message);
    this.state = state;
    this.name = "NetworkPharmacologySourceUnavailableError";
    this.source = source;
  }
  state;
  source;
};
var NetworkPharmacologyError = class extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
    this.name = "NetworkPharmacologyError";
  }
  code;
};
var TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME = "taolu_network_pharmacology_feasibility";
var TAOLU_NETWORK_PHARMACOLOGY_META_VERSION = 1;
import { z } from "zod";
var WIRE_BOUNDS = { nameSources: 4, sourceName: 32, path: 256, sha256: 64, timestamp: 64, sourceFiles: 8, query: 200, sampleTargets: 20, targetSources: 4, cellChars: 360, matchCellChars: 4096, sharedStrings: 262144, inflatedEntryBytes: 64 * 1024 * 1024, columns: 64, limitations: 16, limitationChars: 1024, errorCode: 64, errorMessage: 1024, pendingCallIds: 32 };
var CONFIG_CEILINGS = { maxFileBytes: 64 * 1024 * 1024, maxRows: 2e6, maxQueryChars: WIRE_BOUNDS.query, maxMatches: 50, requestTimeoutMs: 12e4 };
var nameSourceHitSchema = z.object({ source: z.enum(["TCMSP", "HERB", "SymMap", "BATMAN-TCM"]), matched: z.boolean(), hasIngredientColumn: z.boolean(), hasTargetColumn: z.boolean() }).strict();
var targetSourceHitSchema = z.object({ source: z.enum(["TCMSP", "HERB", "SymMap", "BATMAN-TCM"]), targetCount: z.number().int().nonnegative(), sampleTargets: z.array(z.string().max(WIRE_BOUNDS.cellChars)).max(WIRE_BOUNDS.sampleTargets) }).strict();
var ctdHitSchema = z.object({ matched: z.boolean(), targetCount: z.number().int().nonnegative(), sampleTargets: z.array(z.string().max(WIRE_BOUNDS.cellChars)).max(WIRE_BOUNDS.sampleTargets) }).strict();
var metaSchema = z.object({ tool: z.literal(TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME), metaVersion: z.literal(TAOLU_NETWORK_PHARMACOLOGY_META_VERSION), query: z.string().min(1).max(WIRE_BOUNDS.query), nameLevel: z.object({ sources: z.array(nameSourceHitSchema).max(WIRE_BOUNDS.nameSources) }).strict(), targetLevel: z.object({ sources: z.array(targetSourceHitSchema).max(WIRE_BOUNDS.targetSources), ctd: ctdHitSchema }).strict(), limitations: z.array(z.string().min(1).max(WIRE_BOUNDS.limitationChars)).min(1).max(WIRE_BOUNDS.limitations), retrievedAt: z.string().min(1).max(WIRE_BOUNDS.timestamp) }).strict();
var durableStatusSchema = z.enum(["completed", "failed", "cancelled", "running"]);
var presentedStatusSchema = z.enum(["completed", "failed", "cancelled", "running", "interrupted"]);
var runSchema = z.object({ callId: z.string().max(WIRE_BOUNDS.errorCode), input: z.object({ query: z.string().max(WIRE_BOUNDS.query) }).strict(), status: durableStatusSchema, startedAt: z.number(), completedAt: z.number().optional(), result: metaSchema.optional(), error: z.object({ name: z.string().max(WIRE_BOUNDS.errorCode).optional(), code: z.string().max(WIRE_BOUNDS.errorCode), message: z.string().max(WIRE_BOUNDS.errorMessage) }).strict().optional() }).strict();
var presentedRunSchema = runSchema.extend({ status: presentedStatusSchema });
var projectionSchema = z.object({ tool: z.literal(TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME), metaVersion: z.literal(TAOLU_NETWORK_PHARMACOLOGY_META_VERSION), latest: presentedRunSchema.nullable(), pending: z.number().int().nonnegative().max(WIRE_BOUNDS.pendingCallIds), settled: z.number().int().nonnegative() }).strict();
var projectionStateSchema = z.object({ latest: runSchema.nullable(), pendingCallIds: z.array(z.string().max(WIRE_BOUNDS.errorCode)).max(WIRE_BOUNDS.pendingCallIds), settled: z.number().int().nonnegative() }).strict();
function buildNetworkPharmacologyResult(evidence, config) {
  return { query: evidence.query, metaVersion: TAOLU_NETWORK_PHARMACOLOGY_META_VERSION, tool: TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME, nameLevel: { sources: evidence.sources.map((scan) => ({ source: scan.source, matched: scan.matchedRowCount > 0, hasIngredientColumn: scan.hasIngredientColumn, hasTargetColumn: scan.hasTargetColumn })) }, targetLevel: { sources: evidence.targetSources.map((scan) => ({ source: scan.source, targetCount: scan.targetValues.length, sampleTargets: scan.targetValues.map((target) => target.slice(0, WIRE_BOUNDS.cellChars)) })), ctd: evidence.ctd }, limitations: limitationsFor(evidence, config), sourceFiles: evidence.sourceFiles, retrievedAt: evidence.retrievedAt };
}
function limitationsFor(evidence, config) {
  const limitations = ["药名命中只说明该名称出现在对应来源的行中，不构成靶点证据；药名命中与靶点证据必须分开陈述。", "未命中只说明本次检索的已配置来源没有该名称的精确记录，不构成现实中不存在的结论。", "网络药理学是机制类研究方向的预检，本结果不构成研究方向可行性的结论。", "本工具的 CTD 靶点证据来自部署方由 CTD-Drug-Target.csv 预建的 compound_cache.json 索引，本版本不直接扫描 CTD 原始 CSV。"];
  for (const scan of evidence.sources) {
    if (scan.matchedRowCount === 0 || scan.hasTargetColumn) continue;
    limitations.push(scan.hasIngredientColumn ? `命中来源「${scan.source}」（${scan.file}）不含靶点列，仅有成分清单，药名命中无法提供靶点证据。` : `命中来源「${scan.source}」（${scan.file}）不含成分列与靶点列，药名命中无法提供靶点证据。`);
  }
  if (evidence.truncatedSources.rows.length > 0) {
    limitations.push(`受 maxRows=${String(config.maxRows)} 限制，来源 ${evidence.truncatedSources.rows.join("、")} 仅读取了前 ${String(config.maxRows)} 行，命中统计限于该范围。`);
  }
  if (evidence.truncatedSources.matches.length > 0) {
    limitations.push(`来源 ${evidence.truncatedSources.matches.join("、")} 的命中行数超过 maxMatches=${String(config.maxMatches)}，仅保留前 ${String(config.maxMatches)} 个命中行号。`);
  }
  if (evidence.cacheEntriesTruncated) {
    limitations.push(`受 maxRows=${String(config.maxRows)} 限制，compound_cache.json 仅读取前 ${String(config.maxRows)} 条索引。`);
  }
  return limitations.slice(0, WIRE_BOUNDS.limitations).map((line) => line.slice(0, WIRE_BOUNDS.limitationChars));
}
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { inflateRawSync } from "node:zlib";
function pathFailureReason(error) {
  const code = error?.code;
  return code === "ENOENT" ? "does not exist" : `cannot be read (${code ?? String(error)})`;
}
function readBoundedFile(filePath, maxFileBytes, source) {
  let handle;
  try {
    handle = assertOpen(filePath, source);
  } catch (error) {
    throw new NetworkPharmacologySourceUnavailableError("SOURCE_MISSING", source, `the ${source} source ${pathFailureReason(error)}: ${filePath}`);
  }
  try {
    let stats;
    try {
      stats = fstatSync(handle);
    } catch (error) {
      throw new NetworkPharmacologySourceUnavailableError("READ_ERROR", source, `the ${source} source cannot be inspected: ${String(error)}`);
    }
    const { modifiedMs, byteSize } = assertStampWithinBound(stats, maxFileBytes, source, filePath);
    const bytes = Buffer.alloc(byteSize);
    let read = 0;
    while (read < byteSize) {
      const chunk = readSync(handle, bytes, read, byteSize - read, read);
      if (chunk === 0) break;
      read += chunk;
    }
    if (read !== byteSize) {
      throw new NetworkPharmacologySourceUnavailableError("READ_ERROR", source, `the ${source} source could not be read completely (${String(read)} of ${String(byteSize)} bytes)`);
    }
    return { bytes, modifiedMs, byteSize, sha256: createHash("sha256").update(bytes).digest("hex") };
  } finally {
    closeSync(handle);
  }
}
function assertOpen(filePath, source) {
  try {
    return openSync(filePath, "r");
  } catch (error) {
    throw new NetworkPharmacologySourceUnavailableError("SOURCE_MISSING", source, `the ${source} source ${pathFailureReason(error)}: ${filePath}`);
  }
}
function assertStampWithinBound(stats, maxFileBytes, source, filePath) {
  if (!stats.isFile()) {
    throw new NetworkPharmacologySourceUnavailableError("SOURCE_MISSING", source, `the ${source} source is not a file: ${filePath}`);
  }
  if (stats.size > maxFileBytes) {
    throw new NetworkPharmacologySourceUnavailableError("READ_ERROR", source, `the ${source} source is ${String(stats.size)} bytes, over the configured ${String(maxFileBytes)}-byte bound: ${filePath}`);
  }
  return { modifiedMs: stats.mtimeMs, byteSize: stats.size };
}
function readZipDirectory(bytes, source) {
  const eocd = findEndOfCentralDirectory(bytes, source);
  const entryCount = eocd.readUInt16LE(10);
  const directoryOffset = eocd.readUInt32LE(16);
  const entries = new Map();
  let cursor = directoryOffset;
  for (let index = 0; index < entryCount; index += 1) {
    if (cursor + 46 > bytes.length || bytes.readUInt32LE(cursor) !== 33639248) {
      throw new NetworkPharmacologySourceUnavailableError("PARSE_ERROR", source, "the workbook container carries a truncated central directory");
    }
    const nameLength = bytes.readUInt16LE(cursor + 28);
    const extraLength = bytes.readUInt16LE(cursor + 30);
    const commentLength = bytes.readUInt16LE(cursor + 32);
    const name = bytes.toString("utf8", cursor + 46, cursor + 46 + nameLength);
    entries.set(name, { method: bytes.readUInt16LE(cursor + 10), compressedSize: bytes.readUInt32LE(cursor + 20), localHeaderOffset: bytes.readUInt32LE(cursor + 42) });
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}
function findEndOfCentralDirectory(bytes, source) {
  const lowest = Math.max(0, bytes.length - 22 - 65536);
  for (let cursor = bytes.length - 22; cursor >= lowest; cursor -= 1) {
    if (bytes.readUInt32LE(cursor) === 101010256) return bytes.subarray(cursor, cursor + 22);
  }
  throw new NetworkPharmacologySourceUnavailableError("PARSE_ERROR", source, "the configured file is not a workbook container");
}
function extractZipEntry(bytes, entries, name, source) {
  const entry = entries.get(name);
  if (entry === void 0) {
    throw new NetworkPharmacologySourceUnavailableError("PARSE_ERROR", source, `the workbook container does not carry the required part ${name}`);
  }
  const header = entry.localHeaderOffset;
  if (header + 30 > bytes.length || bytes.readUInt32LE(header) !== 67324752) {
    throw new NetworkPharmacologySourceUnavailableError("PARSE_ERROR", source, `the workbook part ${name} has an unusable local header`);
  }
  const nameLength = bytes.readUInt16LE(header + 26);
  const extraLength = bytes.readUInt16LE(header + 28);
  const start = header + 30 + nameLength + extraLength;
  const end = start + entry.compressedSize;
  if (end > bytes.length) {
    throw new NetworkPharmacologySourceUnavailableError("PARSE_ERROR", source, `the workbook part ${name} is truncated`);
  }
  const stored = bytes.subarray(start, end);
  if (entry.method === 0) return Buffer.from(stored);
  if (entry.method !== 8) {
    throw new NetworkPharmacologySourceUnavailableError("PARSE_ERROR", source, `the workbook part ${name} uses an unsupported compression method ${String(entry.method)}`);
  }
  try {
    return inflateRawSync(stored, { maxOutputLength: WIRE_BOUNDS.inflatedEntryBytes });
  } catch {
    throw new NetworkPharmacologySourceUnavailableError("PARSE_ERROR", source, `the workbook part ${name} is not unpackable or inflates over the ${String(WIRE_BOUNDS.inflatedEntryBytes)}-byte protocol bound`);
  }
}
function decodeXmlEntities(value) {
  return value.replace(/&#x([0-9A-Fa-f]+);/gu, (_, hex) => safeFromCodePoint(Number.parseInt(hex, 16))).replace(/&#(\d+);/gu, (_, dec) => safeFromCodePoint(Number.parseInt(dec, 10))).replace(/&quot;/gu, '"').replace(/&apos;/gu, "'").replace(/&lt;/gu, "<").replace(/&gt;/gu, ">").replace(/&amp;/gu, "&");
}
function safeFromCodePoint(codePoint) {
  return Number.isSafeInteger(codePoint) && codePoint >= 0 && codePoint <= 1114111 ? String.fromCodePoint(codePoint) : "";
}
function xmlAttribute(attributes, name) {
  const match = new RegExp(`(?:^|\\s)${name}="([^"]*)"`, "u").exec(attributes);
  return match?.[1];
}
function concatTextNodes(fragment, maxChars) {
  const pieces = [];
  let total = 0;
  for (const match of fragment.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gu)) {
    const piece = decodeXmlEntities(match[1] ?? "");
    pieces.push(piece.slice(0, Math.max(0, maxChars - total)));
    total += piece.length;
    if (total >= maxChars) break;
  }
  return pieces.join("");
}
function readFirstWorksheet(bytes, maxRows, source) {
  const entries = readZipDirectory(bytes, source);
  const workbookXml = extractZipEntry(bytes, entries, "xl/workbook.xml", source).toString("utf8");
  const relsXml = extractZipEntry(bytes, entries, "xl/_rels/workbook.xml.rels", source).toString("utf8");
  const sheetName = firstSheetName(workbookXml, source);
  const sheetPart = firstSheetPart(workbookXml, relsXml, source);
  const shared = readSharedStrings(bytes, entries, source);
  const sheetXml = extractZipEntry(bytes, entries, sheetPart, source).toString("utf8");
  const { rows, rowsTruncated } = readSheetRows(sheetXml, shared, maxRows);
  if (rows.length === 0) {
    throw new NetworkPharmacologySourceUnavailableError("PARSE_ERROR", source, "the workbook carries no readable rows");
  }
  return { sheetName, rows, rowsTruncated };
}
function firstSheetName(workbookXml, source) {
  for (const match of workbookXml.matchAll(/<sheet\b([^>]*)\/?>/gu)) {
    const name = xmlAttribute(match[1] ?? "", "name");
    if (name !== void 0) return decodeXmlEntities(name);
  }
  throw new NetworkPharmacologySourceUnavailableError("PARSE_ERROR", source, "the workbook declares no worksheet");
}
function firstSheetPart(workbookXml, relsXml, source) {
  const first = workbookXml.match(/<sheet\b[^>]*\br:id="([^"]+)"/u);
  const relationshipId = first?.[1];
  if (relationshipId === void 0) {
    throw new NetworkPharmacologySourceUnavailableError("PARSE_ERROR", source, "the workbook declares no worksheet relationship id");
  }
  for (const match of relsXml.matchAll(/<Relationship\b([^>]*)\/?>/gu)) {
    const attributes = match[1] ?? "";
    if (xmlAttribute(attributes, "Id") !== relationshipId) continue;
    const target = xmlAttribute(attributes, "Target");
    if (target === void 0) break;
    return target.startsWith("/") ? target.slice(1) : target.startsWith("xl/") ? target : `xl/${target}`;
  }
  throw new NetworkPharmacologySourceUnavailableError("PARSE_ERROR", source, `the workbook carries no relationship for ${relationshipId}`);
}
function readSharedStrings(bytes, entries, source) {
  const part = entries.get("xl/sharedStrings.xml");
  if (part === void 0) return [];
  const xml = extractZipEntry(bytes, entries, "xl/sharedStrings.xml", source).toString("utf8");
  const shared = [];
  for (const match of xml.matchAll(/<si\b[^>]*(?:\/>|>([\s\S]*?)<\/si>)/gu)) {
    if (shared.length >= WIRE_BOUNDS.sharedStrings) break;
    shared.push(concatTextNodes(match[1] ?? "", WIRE_BOUNDS.matchCellChars));
  }
  return shared;
}
function columnIndex(reference) {
  if (reference === void 0) return -1;
  const letters = /^[A-Za-z]+/u.exec(reference)?.[0] ?? "";
  let index = 0;
  for (const character of letters) index = index * 26 + (character.charCodeAt(0) - 64);
  return index - 1;
}
function readSheetRows(sheetXml, shared, maxRows) {
  const rows = [];
  let truncated = false;
  for (const match of sheetXml.matchAll(/<row\b([^>]*)(?:\/>|>([\s\S]*?)<\/row>)/gu)) {
    const rowNumber = Number.parseInt(xmlAttribute(match[1] ?? "", "r") ?? "", 10);
    const cells = readRowCells(match[2] ?? "", shared);
    if (Number.isSafeInteger(rowNumber) && rowNumber > 0) {
      if (rows.length >= maxRows) {
        truncated = true;
        break;
      }
      rows.push({ rowNumber, cells });
    }
  }
  return { rows, rowsTruncated: truncated };
}
function readRowCells(rowBody, shared) {
  const cells = [];
  for (const match of rowBody.matchAll(/<c\b([^>]*)(?:\/>|>([\s\S]*?)<\/c>)/gu)) {
    const attributes = match[1] ?? "";
    const column = columnIndex(xmlAttribute(attributes, "r"));
    if (column < 0 || column >= WIRE_BOUNDS.columns) continue;
    const body = match[2] ?? "";
    const type = xmlAttribute(attributes, "t");
    const text = resolveCellText(body, type, shared);
    cells[column] = text.slice(0, WIRE_BOUNDS.matchCellChars);
  }
  return cells;
}
function resolveCellText(body, type, shared) {
  if (type === "inlineStr") return concatTextNodes(body, WIRE_BOUNDS.matchCellChars);
  const raw = /<v>([\s\S]*?)<\/v>/u.exec(body)?.[1];
  if (raw === void 0) return "";
  if (type === "s") {
    const index = Number.parseInt(raw, 10);
    return Number.isSafeInteger(index) ? shared[index] ?? "" : "";
  }
  return decodeXmlEntities(raw);
}
function readCompoundCache(bytes, maxEntries, source) {
  let parsed;
  try {
    parsed = JSON.parse(bytes.toString("utf8"));
  } catch {
    throw new NetworkPharmacologySourceUnavailableError("PARSE_ERROR", source, `the ${source} cache is not readable as JSON`);
  }
  if (!Array.isArray(parsed)) {
    throw new NetworkPharmacologySourceUnavailableError("PARSE_ERROR", source, `the ${source} cache is not an entry array`);
  }
  const entries = [];
  for (const [index, item] of parsed.entries()) {
    if (entries.length >= maxEntries) return { entries, entriesTruncated: true };
    const entry = readCacheEntry(item, index + 1, source);
    if (entry !== void 0) entries.push(entry);
  }
  return { entries, entriesTruncated: false };
}
function readCacheEntry(item, rowNumber, source) {
  if (typeof item !== "object" || item === null) {
    throw new NetworkPharmacologySourceUnavailableError("PARSE_ERROR", source, `the ${source} cache entry ${String(rowNumber)} is not an object`);
  }
  const record = item;
  const chemicalNameZh = record["chemical_name"];
  const groups = record["targets"];
  if (typeof chemicalNameZh !== "string" || !Array.isArray(groups)) {
    throw new NetworkPharmacologySourceUnavailableError("PARSE_ERROR", source, `the ${source} cache entry ${String(rowNumber)} does not carry a name and a target list`);
  }
  const genes = [];
  let chemicalNameEn;
  for (const group of groups) {
    if (typeof group !== "object" || group === null) {
      throw new NetworkPharmacologySourceUnavailableError("PARSE_ERROR", source, `the ${source} cache entry ${String(rowNumber)} carries an unusable target group`);
    }
    const groupRecord = group;
    const english = groupRecord["chemicalName"];
    if (chemicalNameEn === void 0 && typeof english === "string") chemicalNameEn = english;
    const symbols = groupRecord["targets"];
    if (!Array.isArray(symbols)) continue;
    for (const symbol of symbols) {
      if (typeof symbol !== "object" || symbol === null) continue;
      const gene = symbol["geneSymbol"];
      if (typeof gene === "string" && gene.trim() !== "" && !genes.includes(gene)) genes.push(gene);
    }
  }
  if (chemicalNameZh.trim() === "" && chemicalNameEn === void 0) return void 0;
  return { rowNumber, chemicalNameZh, ...chemicalNameEn === void 0 ? {} : { chemicalNameEn }, genes };
}
var NETWORK_PHARMACOLOGY_SOURCES = [{ source: "TCMSP", filenamePart: "TCMSP", ingredientColumnCandidates: [], targetColumnCandidates: ["Targets", "Target", "靶点", "GeneSymbol"] }, { source: "HERB", filenamePart: "HERB", ingredientColumnCandidates: [], targetColumnCandidates: ["Targets", "Target", "靶点", "GeneSymbol"] }, { source: "SymMap", filenamePart: "SymMap", ingredientColumnCandidates: [], targetColumnCandidates: ["Targets", "Target", "靶点", "GeneSymbol"] }, { source: "BATMAN-TCM", filenamePart: "BATMAN", ingredientColumnCandidates: ["Ingredients"], targetColumnCandidates: ["Targets", "Target", "靶点", "GeneSymbol"] }];
var CTD_SOURCE = "CTD";
var CTD_CACHE_PATH = "cache/compound_cache.json";
function secondPrecisionTimestamp(ms) {
  return new Date(Math.floor(ms / 1e3) * 1e3).toISOString();
}
function normalize(value) {
  return value.normalize("NFKC").toLocaleLowerCase("en-US").replace(/[\s_-]+/gu, "");
}
function tokensOf(value) {
  return value.split(/[;；|、,，/]+/u).map((token) => token.trim()).filter((token) => token !== "");
}
function rowMatches(cells, expected) {
  return cells.some((cell) => cell.length > 0 && tokensOf(cell).some((token) => normalize(token) === expected));
}
function isRecordedValue(value) {
  return value.trim() !== "" && !/^n\/?a$/iu.test(value.trim());
}
function collectTargets(cells, targetColumns, seen) {
  for (const index of targetColumns) {
    for (const token of tokensOf(cells[index] ?? "")) {
      if (isRecordedValue(token)) seen.add(token);
    }
  }
}
function candidateHeaderIndexes(header, candidates) {
  const expected = new Set(candidates.map(normalize));
  const indexes = [];
  for (const [index, cell] of header.entries()) {
    if (cell.length > 0 && expected.has(normalize(cell))) indexes.push(index);
  }
  return indexes;
}
function runNetworkPharmacologyScan(query, config, signal) {
  assertNotAborted(signal);
  const expected = normalize(query);
  const sources = [];
  const sourceFiles = [];
  const truncatedRows = [];
  const truncatedMatches = [];
  for (const declaration of NETWORK_PHARMACOLOGY_SOURCES) {
    assertNotAborted(signal);
    const { filePath, fileName } = locateWorkbook(config.dataRoot, declaration.filenamePart, declaration.source);
    const read = readBoundedFile(filePath, config.maxFileBytes, declaration.source);
    const worksheet = readFirstWorksheet(read.bytes, config.maxRows, declaration.source);
    const scan = scanWorksheet(worksheet, declaration, fileName, expected, config);
    sources.push(scan);
    if (worksheet.rowsTruncated) truncatedRows.push(declaration.source);
    if (scan.matchesTruncated) truncatedMatches.push(declaration.source);
    sourceFiles.push({ source: declaration.source, path: fileName, sha256: read.sha256, modifiedAt: secondPrecisionTimestamp(read.modifiedMs) });
  }
  assertNotAborted(signal);
  const cachePath = join(config.dataRoot, CTD_CACHE_PATH);
  const cacheRead = readBoundedFile(cachePath, config.maxFileBytes, CTD_SOURCE);
  const cache = readCompoundCache(cacheRead.bytes, config.maxRows, CTD_SOURCE);
  sourceFiles.push({ source: CTD_SOURCE, path: CTD_CACHE_PATH, sha256: cacheRead.sha256, modifiedAt: secondPrecisionTimestamp(cacheRead.modifiedMs) });
  const ctd = lookupCache(cache.entries, expected);
  return { query, sources, targetSources: collectTargetScans(sources), ctd, sourceFiles, truncatedSources: { rows: truncatedRows, matches: truncatedMatches }, cacheEntriesTruncated: cache.entriesTruncated, retrievedAt: secondPrecisionTimestamp(Date.now()) };
}
function locateWorkbook(dataRoot, filenamePart, source) {
  let entries;
  try {
    entries = readdirSync(dataRoot);
  } catch {
    throw new NetworkPharmacologySourceUnavailableError("SOURCE_MISSING", "dataRoot", `the configured network-pharmacology directory is not available: ${dataRoot}`);
  }
  const part = filenamePart.toLocaleLowerCase("en-US");
  const workbook = entries.filter((name) => name.toLocaleLowerCase("en-US").endsWith(".xlsx")).sort((left, right) => left.localeCompare(right, "en-US")).find((name) => name.toLocaleLowerCase("en-US").includes(part));
  if (workbook === void 0) {
    throw new NetworkPharmacologySourceUnavailableError("SOURCE_MISSING", source, `the network-pharmacology source is not available: ${source} (no workbook named for ${filenamePart} in ${dataRoot})`);
  }
  return { filePath: join(dataRoot, workbook), fileName: workbook };
}
function scanWorksheet(worksheet, declaration, fileName, expected, config) {
  const [header] = worksheet.rows;
  const headerCells = header?.cells ?? [];
  const ingredientColumns = candidateHeaderIndexes(headerCells, declaration.ingredientColumnCandidates);
  const targetColumns = candidateHeaderIndexes(headerCells, declaration.targetColumnCandidates);
  const seenTargets = new Set();
  let matchedRowCount = 0;
  const matchedRows = [];
  for (const row of worksheet.rows.slice(1)) {
    if (!rowMatches(row.cells, expected)) continue;
    matchedRowCount += 1;
    if (matchedRows.length < config.maxMatches) matchedRows.push(row.rowNumber);
    collectTargets(row.cells, targetColumns, seenTargets);
  }
  return { source: declaration.source, file: fileName, matchedRowCount, matchedRows, matchesTruncated: matchedRowCount > matchedRows.length, hasIngredientColumn: ingredientColumns.length > 0, hasTargetColumn: targetColumns.length > 0, targetValues: [...seenTargets].slice(0, WIRE_BOUNDS.sampleTargets) };
}
function collectTargetScans(sources) {
  return sources.filter((scan) => scan.hasTargetColumn);
}
function lookupCache(entries, expected) {
  for (const entry of entries) {
    const zh = normalize(entry.chemicalNameZh);
    const en = entry.chemicalNameEn === void 0 ? "" : normalize(entry.chemicalNameEn);
    if (zh !== expected && en !== expected) continue;
    return { matched: true, targetCount: entry.genes.length, sampleTargets: entry.genes.slice(0, WIRE_BOUNDS.sampleTargets).map((gene) => gene.slice(0, WIRE_BOUNDS.cellChars)) };
  }
  return { matched: false, targetCount: 0, sampleTargets: [] };
}
function assertNotAborted(signal) {
  if (signal.aborted) throw new DOMException("the network pharmacology pre-check was cancelled", "AbortError");
}
async function runNetworkPharmacologyFeasibility(request, config, signal) {
  if (typeof request !== "string") {
    return { kind: "failure", code: "INVALID_INPUT", source: "query", message: "the query must be a string" };
  }
  const query = request.trim();
  if (query.length === 0) {
    return { kind: "failure", code: "INVALID_INPUT", source: "query", message: "the query must be a non-empty string" };
  }
  if (query.length > config.maxQueryChars) {
    return { kind: "failure", code: "INVALID_INPUT", source: "query", message: `the query must be at most ${String(config.maxQueryChars)} characters, got ${String(query.length)}` };
  }
  if (signal.aborted) throw abortError();
  if (isGatewayMode(config)) return runViaGateway(query, config, signal);
  try {
    const evidence = runNetworkPharmacologyScan(query, config, signal);
    return { kind: "settled", result: buildNetworkPharmacologyResult(evidence, config) };
  } catch (error) {
    if (error instanceof NetworkPharmacologySourceUnavailableError) {
      return { kind: "failure", code: error.state, source: error.source, message: error.message };
    }
    if (error instanceof NetworkPharmacologyError) {
      return { kind: "failure", code: error.code, source: "query", message: error.message };
    }
    throw error;
  }
}
function abortError() {
  return new DOMException("the network pharmacology pre-check was cancelled", "AbortError");
}
async function runViaGateway(query, config, signal) {
  const controller = new AbortController();
  const timeoutMs = config.gatewayRequestTimeoutMs ?? GATEWAY_REQUEST_TIMEOUT_MS_DEFAULT;
  const timer = setTimeout(() => {
    controller.abort();
  }, timeoutMs);
  const abortWithCaller = () => {
    controller.abort();
  };
  signal.addEventListener("abort", abortWithCaller, { once: true });
  try {
    const response = await fetch(`${config.gatewayUrl}/api/netpharm/search?q=${encodeURIComponent(query)}`, { signal: controller.signal });
    if (!response.ok) {
      return { kind: "failure", code: "GATEWAY_ERROR", source: "gateway", message: `the gateway answered HTTP ${String(response.status)} for the netpharm search` };
    }
    return { kind: "settled", result: await response.json() };
  } catch (error) {
    if (signal.aborted) throw abortError();
    const reason = error instanceof DOMException && error.name === "AbortError" ? `the gateway request did not complete within ${String(timeoutMs)}ms` : error instanceof Error ? error.message : String(error);
    return { kind: "failure", code: "GATEWAY_ERROR", source: "gateway", message: reason };
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abortWithCaller);
  }
}
export { runNetworkPharmacologyFeasibility };
