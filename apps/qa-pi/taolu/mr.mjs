import { createHash } from "node:crypto";
import { closeSync, fstatSync, openSync, readSync, statSync } from "node:fs";
import { join } from "node:path";
import readXlsxFile from "read-excel-file/node";
var TAOLU_MR_TOOL_NAME = "taolu_mr_catalog_search";
var TAOLU_MR_META_VERSION = 1;
var CATALOG_FILES = [{ source: "ukb", file: "UKB.xlsx" }, { source: "ebi", file: "EBI.xlsx" }, { source: "finngen", file: "Finngen-R12.xlsx" }];
var REQUIRED_HEADERS = { ukb: ["Phenotype Code", "Phenotype Description", "Sex"], ebi: ["accessionId", "reportedTrait", "efoTraits", "discoverySampleAncestry"], finngen: ["phenocode", "phenotype"] };
var TaoluMrError = class extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
    this.name = "TaoluMrError";
  }
  code;
};
import { z } from "zod";
var WIRE_BOUNDS = { sources: 4, matches: 64, limitations: 16, accession: 128, phenotype: 512, title: 1024, population: 256, file: 128, sha256Hex: 64, requestField: 512, errorCode: 64, errorMessage: 1024, pendingCallIds: 32 };
var CONFIG_CEILINGS = { maxFileBytes: 64 * 1024 * 1024, maxRows: 25e4, maxQueryChars: WIRE_BOUNDS.requestField, maxMatches: WIRE_BOUNDS.matches };
function boundedString(max) {
  return z.string().max(max);
}
var sourceIdSchema = z.enum(["ukb", "ebi", "finngen"]);
var licenseStatusSchema = z.enum(["cc0-agreed", "cc0-not-agreed", "undeclared", "unknown"]);
var licenseTallySchema = z.object({ columnPresent: z.boolean(), agreed: z.number().int().nonnegative().nullable(), notAgreed: z.number().int().nonnegative().nullable(), undeclared: z.number().int().nonnegative().nullable() }).strict();
var sourceStampSchema = z.object({ source: sourceIdSchema, file: boundedString(WIRE_BOUNDS.file), sha256: boundedString(WIRE_BOUNDS.sha256Hex), modifiedAt: boundedString(WIRE_BOUNDS.file), byteSize: z.number().int().nonnegative(), sheet: boundedString(WIRE_BOUNDS.file), totalDataRows: z.number().int().nonnegative(), rowsRead: z.number().int().nonnegative(), rowsTruncated: z.boolean(), rowsWithoutAccession: z.number().int().nonnegative(), license: licenseTallySchema }).strict();
var matchedFieldSchema = z.enum(["accession", "phenotype", "efoTrait"]);
var matchSchema = z.object({ source: sourceIdSchema, file: boundedString(WIRE_BOUNDS.file), sheet: boundedString(WIRE_BOUNDS.file), rowNumber: z.number().int().positive(), accession: boundedString(WIRE_BOUNDS.accession), phenotype: boundedString(WIRE_BOUNDS.phenotype), title: boundedString(WIRE_BOUNDS.title).nullable(), population: boundedString(WIRE_BOUNDS.population).nullable(), sampleSize: z.number().int().nonnegative().nullable(), licenseStatus: licenseStatusSchema, matchedField: matchedFieldSchema }).strict();
var statusSchema = z.enum(["catalog_summary", "matches", "no_match", "need_english_query"]);
var resultSchema = z.object({ status: statusSchema, metaVersion: z.literal(TAOLU_MR_META_VERSION), tool: z.literal(TAOLU_MR_TOOL_NAME), queriedAt: boundedString(WIRE_BOUNDS.file), query: boundedString(WIRE_BOUNDS.requestField).nullable(), conclusion: boundedString(WIRE_BOUNDS.errorMessage), limitations: z.array(boundedString(WIRE_BOUNDS.errorMessage)).max(WIRE_BOUNDS.limitations), sources: z.array(sourceStampSchema).max(WIRE_BOUNDS.sources), matches: z.array(matchSchema).max(WIRE_BOUNDS.matches), matchedTotal: z.number().int().nonnegative(), matchesTruncated: z.boolean() }).strict();
var durableStatusSchema = z.enum(["completed", "no_match", "need_english_query", "failed", "cancelled", "running"]);
var presentedStatusSchema = z.enum(["completed", "no_match", "need_english_query", "failed", "cancelled", "running", "interrupted"]);
var runSchema = z.object({ callId: z.string().max(WIRE_BOUNDS.errorCode), input: z.object({ query: z.string().max(WIRE_BOUNDS.requestField) }).strict(), status: durableStatusSchema, startedAt: z.number(), completedAt: z.number().optional(), result: resultSchema.optional(), error: z.object({ name: z.string().max(WIRE_BOUNDS.errorCode).optional(), code: z.string().max(WIRE_BOUNDS.errorCode), message: z.string().max(WIRE_BOUNDS.errorMessage) }).strict().optional() }).strict();
var presentedRunSchema = runSchema.extend({ status: presentedStatusSchema });
var projectionSchema = z.object({ tool: z.literal(TAOLU_MR_TOOL_NAME), metaVersion: z.literal(TAOLU_MR_META_VERSION), latest: presentedRunSchema.nullable(), pending: z.number().int().nonnegative().max(WIRE_BOUNDS.pendingCallIds), settled: z.number().int().nonnegative() }).strict();
var projectionStateSchema = z.object({ latest: runSchema.nullable(), pendingCallIds: z.array(z.string().max(WIRE_BOUNDS.errorCode)).max(WIRE_BOUNDS.pendingCallIds), settled: z.number().int().nonnegative() }).strict();
var SEARCH_FIELDS = [["phenotype", (row) => row.phenotype], ["efoTrait", (row) => row.efoTrait], ["accession", (row) => row.accession]];
function matchRow(term, row) {
  for (const [field, read] of SEARCH_FIELDS) {
    const value = read(row);
    if (value !== null && value.toLowerCase().includes(term)) return field;
  }
  return void 0;
}
function inspectOne(policy, file) {
  const path = join(policy.catalogDir, file);
  let stats;
  try {
    stats = statSync(path);
  } catch (error) {
    throw new TaoluMrError("SOURCE_MISSING", `the configured MR catalog ${sourceFailureReason(error)}: ${file}`);
  }
  if (!stats.isFile()) {
    throw new TaoluMrError("SOURCE_MISSING", `the configured MR catalog is not a file: ${file}`);
  }
  if (stats.size > policy.maxFileBytes) {
    throw new TaoluMrError("SOURCE_OVER_BOUND", `the configured MR catalog ${file} is ${String(stats.size)} bytes, over the configured ${String(policy.maxFileBytes)}-byte bound`);
  }
}
async function readCatalog(policy) {
  const stamps = [];
  const rows = [];
  for (const { source, file } of CATALOG_FILES) {
    const read = await readCatalogFile(policy, source, file);
    stamps.push(read.stamp);
    rows.push(...read.rows);
  }
  return { stamps, rows };
}
async function readCatalogFile(policy, source, file) {
  inspectOne(policy, file);
  const { bytes, modifiedMs, byteSize } = readSourceBytes(join(policy.catalogDir, file), file, policy.maxFileBytes);
  const sheet = await parseFirstWorksheet(bytes, file);
  const header = (sheet.data[0] ?? []).map((cellValue) => cellText(cellValue));
  const missing = REQUIRED_HEADERS[source].filter((name) => !header.includes(name));
  if (missing.length > 0) {
    throw new TaoluMrError("INVALID_CATALOG", `the configured MR catalog ${file} is missing the required column(s) ${missing.join(", ")}; found: ${header.join(", ")}`);
  }
  const indexOf = (name) => header.indexOf(name);
  const [accessionHeader, phenotypeHeader] = REQUIRED_HEADERS[source];
  const accessionColumn = indexOf(accessionHeader);
  const phenotypeColumn = indexOf(phenotypeHeader);
  const titleColumn = source === "ebi" ? indexOf("title") : -1;
  const ancestryColumn = source === "ebi" ? indexOf("discoverySampleAncestry") : -1;
  const efoColumn = source === "ebi" ? indexOf("efoTraits") : -1;
  const licenseColumn = source === "ebi" ? indexOf("agreedToCc0") : -1;
  const totalDataRows = Math.max(sheet.data.length - 1, 0);
  const examined = sheet.data.slice(1, 1 + policy.maxRows);
  const rows = [];
  let rowsWithoutAccession = 0;
  let agreed = 0;
  let notAgreed = 0;
  let undeclared = 0;
  for (const [index, cells] of examined.entries()) {
    const accession = cellText(cells[accessionColumn] ?? null);
    if (accession === "" || accession === "N/A") {
      rowsWithoutAccession += 1;
      continue;
    }
    let licenseStatus = "unknown";
    if (licenseColumn >= 0) {
      const value = cellText(cells[licenseColumn] ?? null).toLowerCase();
      if (value === "yes") {
        licenseStatus = "cc0-agreed";
        agreed += 1;
      } else if (value === "no") {
        licenseStatus = "cc0-not-agreed";
        notAgreed += 1;
      } else {
        licenseStatus = "undeclared";
        undeclared += 1;
      }
    }
    const population = ancestryColumn >= 0 ? nullIfEmpty(cellText(cells[ancestryColumn] ?? null).slice(0, WIRE_BOUNDS.population)) : null;
    rows.push({ source, file, sheet: sheet.sheet, rowNumber: index + 2, accession: accession.slice(0, WIRE_BOUNDS.accession), phenotype: cellText(cells[phenotypeColumn] ?? null).slice(0, WIRE_BOUNDS.phenotype), title: titleColumn >= 0 ? nullIfEmpty(cellText(cells[titleColumn] ?? null).slice(0, WIRE_BOUNDS.title)) : null, population, sampleSize: leadingSampleSize(population), licenseStatus, efoTrait: efoColumn >= 0 ? nullIfEmpty(cellText(cells[efoColumn] ?? null)) : null });
  }
  return { stamp: { source, file, sha256: createHash("sha256").update(bytes).digest("hex"), modifiedAt: new Date(Math.floor(modifiedMs / 1e3) * 1e3).toISOString().replace(/\.\d{3}Z$/u, "Z"), byteSize, sheet: sheet.sheet, totalDataRows, rowsRead: examined.length, rowsTruncated: totalDataRows > policy.maxRows, rowsWithoutAccession, license: { columnPresent: licenseColumn >= 0, agreed: licenseColumn >= 0 ? agreed : null, notAgreed: licenseColumn >= 0 ? notAgreed : null, undeclared: licenseColumn >= 0 ? undeclared : null } }, rows };
}
function nullIfEmpty(value) {
  return value === "" ? null : value;
}
function leadingSampleSize(population) {
  if (population === null) return null;
  const match = /^([\d,]+)(\s|$)/.exec(population);
  const digits = match?.[1] ?? "";
  if (digits === "") return null;
  const value = Number(digits.replaceAll(",", ""));
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}
function cellText(value) {
  if (value === null) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") return String(value);
  return value instanceof Date ? value.toISOString() : String(value);
}
async function parseFirstWorksheet(bytes, file) {
  const options = { trim: true, sheets: [1] };
  let sheets;
  try {
    sheets = await readXlsxFile(bytes, options);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new TaoluMrError("INVALID_CATALOG", `the configured MR catalog ${file} is not readable as a workbook: ${reason}`);
  }
  const first = sheets[0];
  if (first === void 0) {
    throw new TaoluMrError("INVALID_CATALOG", `the configured MR catalog ${file} holds no worksheet`);
  }
  return { sheet: first.sheet, data: first.data };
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
    throw new TaoluMrError("SOURCE_MISSING", `the configured MR catalog ${sourceFailureReason(error)}: ${file}`);
  }
  try {
    const stats = fstatSync(handle);
    if (!stats.isFile()) {
      throw new TaoluMrError("SOURCE_MISSING", `the configured MR catalog is not a file: ${file}`);
    }
    const byteSize = stats.size;
    if (byteSize > maxFileBytes) {
      throw new TaoluMrError("SOURCE_OVER_BOUND", `the configured MR catalog ${file} is ${String(byteSize)} bytes, over the configured ${String(maxFileBytes)}-byte bound`);
    }
    const bytes = Buffer.alloc(byteSize);
    let read = 0;
    while (read < byteSize) {
      const chunk = readSync(handle, bytes, read, byteSize - read, read);
      if (chunk === 0) break;
      read += chunk;
    }
    if (read !== byteSize) {
      throw new TaoluMrError("INVALID_CATALOG", `the configured MR catalog ${file} could not be read completely (${String(read)} of ${String(byteSize)} bytes)`);
    }
    return { bytes, modifiedMs: stats.mtimeMs, byteSize };
  } finally {
    closeSync(handle);
  }
}
function catalogPolicy(config) {
  return { catalogDir: config.catalogDir, maxFileBytes: config.maxFileBytes, maxRows: config.maxRows };
}
var CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
function containsCjk(query) {
  return CJK.test(query);
}
function normalizeTerm(text) {
  return text.trim().toLowerCase().replaceAll(/\s+/gu, " ");
}
function scanRows(term, rows, maxMatches) {
  const matches = [];
  let matchedTotal = 0;
  for (const row of rows) {
    const matchedField = matchRow(term, row);
    if (matchedField === void 0) continue;
    matchedTotal += 1;
    if (matches.length < maxMatches) {
      matches.push({ source: row.source, file: row.file, sheet: row.sheet, rowNumber: row.rowNumber, accession: row.accession, phenotype: row.phenotype, title: row.title, population: row.population, sampleSize: row.sampleSize, licenseStatus: row.licenseStatus, matchedField });
    }
  }
  return { matches, matchedTotal };
}
function buildResult(input) {
  return { status: input.status, metaVersion: TAOLU_MR_META_VERSION, tool: TAOLU_MR_TOOL_NAME, queriedAt: input.queriedAt, query: input.query, conclusion: conclusion(input), limitations: limitations(input), sources: input.sources, matches: input.matches, matchedTotal: input.matchedTotal, matchesTruncated: input.matchesTruncated };
}
function conclusion(input) {
  switch (input.status) {
    case "catalog_summary":
      return `Three MR outcome catalogs are readable: ${input.sources.map(counted).join("; ")}. Pass an English disease or phenotype keyword to search them for candidate outcome GWAS entries.`;
    case "matches": {
      const reported = input.matchesTruncated ? `; reporting the first ${String(input.matches.length)}` : "";
      return `Found ${String(input.matchedTotal)} candidate outcome GWAS ${input.matchedTotal === 1 ? "entry" : "entries"} matching "${input.query}" across the three catalogs${reported}. A hit is a catalog entry only — see the limitations for what it does not establish.`;
    }
    case "no_match":
      return `No entry in the three catalogs matches "${input.query}". This states only that the catalogs' visible text fields contain no such substring; it is not a claim that no suitable GWAS exists or that an MR study is infeasible.`;
    case "need_english_query":
      return `The query "${input.query}" contains Chinese or other CJK characters, and the three catalogs are English-language sources, so no scan was performed. This is not a finding that the phenotype is missing from the catalogs or that an MR study is infeasible: provide the English disease or phenotype name and call again. The catalogs themselves are loaded, and their row counts are in this result.`;
  }
}
function counted(source) {
  return `${source.file}: ${String(source.totalDataRows)} data rows`;
}
function limitations(input) {
  const lines = ["A catalog hit states only that the catalog lists candidate outcome GWAS entries matching the query. It is not evidence that usable instrumental variables exist, that exposure-outcome sample overlap was assessed, or that any causal claim holds; none of that is established by this search.", licensing(input.sources), "Population and sample size appear only where the catalog carries them: EBI rows carry the raw discovery-ancestry text and a sample size parsed from its leading count; the UKB and Finngen catalogs carry neither column, so both fields are null there instead of assumed."];
  if (input.sources.some((source) => source.rowsTruncated)) {
    lines.push("At least one catalog declares more rows than the configured bound reads; the scan covered the read rows only.");
  }
  if (input.matchesTruncated) {
    lines.push(`More than the configured number of entries matched; only the first ${String(input.matches.length)} are reported.`);
  }
  if (input.status === "no_match") {
    lines.push("Try a broader or differently spelled English term before concluding anything about feasibility.");
  }
  return lines;
}
function licensing(sources) {
  const ebi = sources.find((source) => source.source === "ebi");
  if (ebi === void 0 || !ebi.license.columnPresent) {
    return `The configured EBI.xlsx export does not carry the agreedToCc0 column, so no EBI row's CC0 licensing status could be read from this catalog: every EBI entry reports licenseStatus "unknown" and licensing must be verified against the full GWAS Catalog export before its summary statistics are used. The UKB and Finngen catalogs carry no licensing column at all.`;
  }
  const parts = [];
  if (ebi.license.agreed !== null) parts.push(`${String(ebi.license.agreed)} agreed to CC0`);
  if (ebi.license.notAgreed !== null) parts.push(`${String(ebi.license.notAgreed)} declined`);
  if (ebi.license.undeclared !== null) parts.push(`${String(ebi.license.undeclared)} blank or unparseable`);
  return `Each EBI entry reports its agreedToCc0 value as the catalog stores it; among the rows this read examined, ${parts.join(", ")}. Verify a chosen entry's licensing before using its summary statistics. The UKB and Finngen catalogs carry no licensing column at all.`;
}
async function runCatalogSearch(request, deps, signal) {
  const query = request?.trim() ?? "";
  if (query.length > deps.config.maxQueryChars) {
    return failure("INVALID_INPUT", `the query must be at most ${String(deps.config.maxQueryChars)} characters`);
  }
  assertNotAborted(signal);
  if ((deps.config.gatewayUrl ?? "").trim() !== "") {
    return runGatewaySearch(query, deps.config, signal);
  }
  let catalog;
  try {
    catalog = await deps.readCatalog(catalogPolicy(deps.config));
  } catch (error) {
    return fromThrown(error);
  }
  assertNotAborted(signal);
  const queriedAt = (new Date()).toISOString().replace(/\.\d{3}Z$/u, "Z");
  if (query !== "" && containsCjk(query)) {
    return { kind: "settled", result: buildResult({ status: "need_english_query", query, sources: catalog.stamps, matches: [], matchedTotal: 0, matchesTruncated: false, queriedAt }) };
  }
  if (query === "") {
    return { kind: "settled", result: buildResult({ status: "catalog_summary", query: null, sources: catalog.stamps, matches: [], matchedTotal: 0, matchesTruncated: false, queriedAt }) };
  }
  const { matches, matchedTotal } = scanRows(normalizeTerm(query), catalog.rows, deps.config.maxMatches);
  return { kind: "settled", result: buildResult({ status: matches.length === 0 ? "no_match" : "matches", query, sources: catalog.stamps, matches, matchedTotal, matchesTruncated: matchedTotal > matches.length, queriedAt }) };
}
function failure(code, message) {
  return { kind: "failure", code, message };
}
function fromThrown(error) {
  if (error instanceof TaoluMrError) return failure(error.code, error.message);
  const message = error instanceof Error ? error.message : String(error);
  return failure("INVALID_CATALOG", message);
}
function isRecord(value) {
  return typeof value === "object" && value !== null;
}
var GATEWAY_ERROR_BUDGET = WIRE_BOUNDS.errorMessage;
function gatewayFailureMessage(status, bodyText) {
  let detail = bodyText;
  try {
    const parsed = JSON.parse(bodyText);
    if (isRecord(parsed) && typeof parsed["error"] === "string") {
      const code = typeof parsed["code"] === "string" ? parsed["code"] : "";
      detail = code === "" ? parsed["error"] : `${parsed["error"]} (${code})`;
    }
  } catch {
  }
  return `the gateway responded ${String(status)}: ${detail}`.slice(0, GATEWAY_ERROR_BUDGET);
}
async function runGatewaySearch(query, config, signal) {
  const base = (config.gatewayUrl ?? "").trim().replace(/\/+$/u, "");
  const url = `${base}/api/mr/search?q=${encodeURIComponent(query)}`;
  const timeoutMs = config.gatewayRequestTimeoutMs ?? 15e4;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const forwardAbort = () => controller.abort();
  signal.addEventListener("abort", forwardAbort, { once: true });
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { accept: "application/json" } });
    const bodyText = await response.text();
    if (!response.ok) return failure("GATEWAY_ERROR", gatewayFailureMessage(response.status, bodyText));
    let body = bodyText;
    try {
      body = JSON.parse(bodyText);
    } catch {
    }
    let candidate = body;
    if (isRecord(body)) {
      const { results: _results, totalCatalogRows: _totalCatalogRows, ...rest } = body;
      candidate = rest;
    }
    const parsed = resultSchema.safeParse(candidate);
    if (!parsed.success) {
      return failure("GATEWAY_ERROR", "the gateway response did not carry a readable catalog-search result");
    }
    return { kind: "settled", result: parsed.data };
  } catch (error) {
    if (signal.aborted) throw abortError();
    const message = error instanceof Error ? error.message : String(error);
    return failure("GATEWAY_ERROR", `the gateway request failed: ${message}`.slice(0, GATEWAY_ERROR_BUDGET));
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", forwardAbort);
  }
}
function abortError() {
  return new DOMException("the MR catalog search call was cancelled", "AbortError");
}
function assertNotAborted(signal) {
  if (signal.aborted) throw abortError();
}
export { readCatalog, runCatalogSearch };
