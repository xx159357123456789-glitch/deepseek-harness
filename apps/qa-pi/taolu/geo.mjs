var TAOLU_GEO_TOOL_NAME = "taolu_geo_feasibility";
var TAOLU_GEO_META_VERSION = 1;
var ALLOWED_OUTBOUND_PREFIXES = ["https://ftp.ncbi.nlm.nih.gov/", "https://www.ncbi.nlm.nih.gov/"];
var GSE_ID_PATTERN = /^GSE\d+$/u;
var GPL_ID_PATTERN = /^GPL\d+$/u;
var SERIES_MATRIX_TABLE_BEGIN = "!series_matrix_table_begin";
var CONTROL_INDICATORS = ["normal", "healthy", "control", "adjacent", "non-tumor", "paracancerous", "正常", "健康", "对照", "癌旁", "癌周", "normal tissue", "healthy individual", "healthy child", "pooled control"];
var MIN_GROUPING_VALUES = 2;
var MAX_GROUPING_VALUES = 20;
var GROUPING_CARDINALITY_ANCHOR = 3;
var STANDING_LIMITATION = "样本结构只说明该 GSE 在所查询的 series matrix 元数据中的分组构成：notFound 只表示所查询地址没有可读的 matrix 文件，不代表数据集不存在；control/disease 角色是关键词启发式判定，不构成临床分组结论。";
var NO_CONTROL_LIMITATION = "未检测到任何对照组分组（分组标签未命中 control 指示词），该数据集是否存在真实对照组须人工核对原数据。";
var NO_GROUPING_LIMITATION = "未能在 characteristics 字段中确定分组字段，样本未给出分组构成。";
var MAX_CACHE_ENTRIES = 16;
import { z } from "zod";
var WIRE_BOUNDS = { gseId: 16, gplId: 16, groupLabel: 512, title: 1024, sourceName: 512, samples: 5e3, url: 2048, timestamp: 64, errorMessage: 1024, limitations: 8, errorCode: 64, pendingCallIds: 32 };
var CONFIG_CEILINGS = { requestTimeoutMs: 12e4, cacheTtlMs: 2592e6, maxSamples: WIRE_BOUNDS.samples, maxMatrixBytes: 64 * 1024 * 1024 };
var groupRoleSchema = z.enum(["control", "disease", ""]);
var groupSummarySchema = z.object({ count: z.number().int().positive(), role: groupRoleSchema }).strict();
var sampleRecordSchema = z.object({ group: z.string().max(WIRE_BOUNDS.groupLabel), role: groupRoleSchema, title: z.string().max(WIRE_BOUNDS.title), sourceName: z.string().max(WIRE_BOUNDS.sourceName) }).strict();
var commonResultFields = { metaVersion: z.literal(TAOLU_GEO_META_VERSION), tool: z.literal(TAOLU_GEO_TOOL_NAME), gseId: z.string().max(WIRE_BOUNDS.gseId), gplId: z.string().max(WIRE_BOUNDS.gplId), sourceUrl: z.string().max(WIRE_BOUNDS.url), retrievedAt: z.string().max(WIRE_BOUNDS.timestamp), conclusion: z.string().min(1).max(WIRE_BOUNDS.errorMessage), limitations: z.array(z.string().min(1).max(WIRE_BOUNDS.errorMessage)).min(1).max(WIRE_BOUNDS.limitations) };
var mappedResultSchema = z.object({ outcome: z.literal("mapped"), ...commonResultFields, totalSamples: z.number().int().positive(), groupingKey: z.string().max(WIRE_BOUNDS.groupLabel), groups: z.record(z.string().max(WIRE_BOUNDS.groupLabel), groupSummarySchema), samples: z.record(z.string().max(WIRE_BOUNDS.gplId), sampleRecordSchema) }).strict().refine((value) => Object.keys(value.samples).length <= WIRE_BOUNDS.samples, { message: `samples carries more than ${String(WIRE_BOUNDS.samples)} entries` });
var unavailableResultSchema = z.object({ outcome: z.enum(["notFound", "networkError", "parseError", "limitExceeded"]), ...commonResultFields, detail: z.string().min(1).max(WIRE_BOUNDS.errorMessage) }).strict();
var resultSchema = z.discriminatedUnion("outcome", [mappedResultSchema, unavailableResultSchema]);
var durableStatusSchema = z.enum(["completed", "unavailable", "failed", "cancelled", "running"]);
var presentedStatusSchema = z.enum(["completed", "unavailable", "failed", "cancelled", "running", "interrupted"]);
var runSchema = z.object({ callId: z.string().max(WIRE_BOUNDS.errorCode), input: z.object({ gseId: z.string().max(WIRE_BOUNDS.gseId), gplId: z.string().max(WIRE_BOUNDS.gplId).optional() }).strict(), status: durableStatusSchema, startedAt: z.number(), completedAt: z.number().optional(), outcome: z.enum(["mapped", "notFound", "networkError", "parseError", "limitExceeded"]).optional(), result: resultSchema.optional(), error: z.object({ name: z.string().max(WIRE_BOUNDS.errorCode).optional(), code: z.string().max(WIRE_BOUNDS.errorCode), message: z.string().max(WIRE_BOUNDS.errorMessage) }).strict().optional() }).strict();
var presentedRunSchema = runSchema.extend({ status: presentedStatusSchema });
var projectionSchema = z.object({ tool: z.literal(TAOLU_GEO_TOOL_NAME), metaVersion: z.literal(TAOLU_GEO_META_VERSION), latest: presentedRunSchema.nullable(), pending: z.number().int().nonnegative().max(WIRE_BOUNDS.pendingCallIds), settled: z.number().int().nonnegative() }).strict();
var projectionStateSchema = z.object({ latest: runSchema.nullable(), pendingCallIds: z.array(z.string().max(WIRE_BOUNDS.errorCode)).max(WIRE_BOUNDS.pendingCallIds), settled: z.number().int().nonnegative() }).strict();
import { createHash } from "node:crypto";
function cacheKeyFor(gseId, gplId) {
  const key = gplId === "" ? gseId : `${gseId}_${gplId}`;
  return createHash("md5").update(key, "utf8").digest("hex");
}
var MappingCache = class {
  constructor(ttlMs) {
    this.ttlMs = ttlMs;
  }
  ttlMs;
  #entries = new Map();
  get(key) {
    const entry = this.#entries.get(key);
    if (entry === void 0) return void 0;
    if (Date.now() - entry.storedAt >= this.ttlMs) {
      this.#entries.delete(key);
      return void 0;
    }
    return entry.result;
  }
  set(key, result) {
    this.#entries.delete(key);
    if (this.#entries.size >= MAX_CACHE_ENTRIES) {
      for (const oldest of this.#entries.keys()) {
        this.#entries.delete(oldest);
        break;
      }
    }
    this.#entries.set(key, { storedAt: Date.now(), result });
  }
};
import { Readable, Transform, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
function buildMatrixUrl(gseId, gplId) {
  const prefix = gseId.slice(0, -3);
  const file = gplId === "" ? `${gseId}_series_matrix.txt.gz` : `${gseId}-${gplId}_series_matrix.txt.gz`;
  return `https://ftp.ncbi.nlm.nih.gov/geo/series/${prefix}nnn/${gseId}/matrix/${file}`;
}
function buildMatrixListUrl(gseId) {
  const prefix = gseId.slice(0, -3);
  return `https://ftp.ncbi.nlm.nih.gov/geo/series/${prefix}nnn/${gseId}/matrix/`;
}
function assertAllowedOutboundUrl(url) {
  for (const prefix of ALLOWED_OUTBOUND_PREFIXES) {
    if (url.startsWith(prefix)) return;
  }
  throw new Error(`outbound URL ${JSON.stringify(url)} is not on the allowlist`);
}
function userAgentFor(config) {
  return `${config.userAgent} (${config.ncbiEmail})`;
}
var TableReached = class extends Error {
  constructor() {
    super("the series-matrix table began");
  }
};
var CompressedOverBound = class extends Error {
  constructor() {
    super("the compressed response exceeded the byte bound");
  }
};
var DecompressedOverBound = class extends Error {
  constructor() {
    super("the inflated response exceeded the byte bound");
  }
};
var ByteCapTransform = class extends Transform {
  constructor(maxBytes) {
    super();
    this.maxBytes = maxBytes;
  }
  maxBytes;
  #total = 0;
  _transform(chunk, _encoding, callback) {
    this.#total += chunk.byteLength;
    if (this.#total > this.maxBytes) {
      callback(new CompressedOverBound());
      return;
    }
    callback(null, chunk);
  }
};
var MetadataLineSink = class extends Writable {
  constructor(maxBytes) {
    super();
    this.maxBytes = maxBytes;
  }
  maxBytes;
  lines = [];
  #buffer = "";
  #decodedBytes = 0;
  _write(chunk, _encoding, callback) {
    this.#decodedBytes += chunk.byteLength;
    if (this.#decodedBytes > this.maxBytes) {
      callback(new DecompressedOverBound());
      return;
    }
    this.#buffer += chunk.toString("utf8");
    let index = this.#buffer.indexOf("\n");
    while (index >= 0) {
      const line = this.#buffer.slice(0, index);
      this.#buffer = this.#buffer.slice(index + 1);
      const stripped = line.replace(/[\r\n]+$/u, "");
      if (stripped.trim().toLowerCase() === SERIES_MATRIX_TABLE_BEGIN) {
        callback(new TableReached());
        return;
      }
      this.lines.push(stripped);
      index = this.#buffer.indexOf("\n");
    }
    callback();
  }
  _final(callback) {
    const line = this.#buffer.replace(/[\r\n]+$/u, "");
    if (line.trim() !== "") this.lines.push(line);
    this.#buffer = "";
    callback();
  }
};
async function readGzipLines(body, url, maxBytes) {
  const sink = new MetadataLineSink(maxBytes);
  try {
    const source = Readable.fromWeb(body);
    await pipeline(source, new ByteCapTransform(maxBytes), createGunzip(), sink);
    return { kind: "lines", lines: sink.lines, url };
  } catch (error) {
    if (error instanceof TableReached) return { kind: "lines", lines: sink.lines, url };
    if (error instanceof CompressedOverBound) {
      return { kind: "limitExceeded", url, detail: `the compressed response exceeded the configured ${String(maxBytes)}-byte bound` };
    }
    if (error instanceof DecompressedOverBound) {
      return { kind: "limitExceeded", url, detail: `the inflated response exceeded the configured ${String(maxBytes)}-byte bound` };
    }
    const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
    const detail = error instanceof Error ? error.message : String(error);
    if (code.startsWith("Z_") || detail.includes("header")) {
      return { kind: "parseError", url, detail: `the response is not a readable gzip matrix: ${detail}` };
    }
    return { kind: "networkError", url, detail: `the response body could not be read: ${detail}` };
  }
}
async function readPlainLines(body, url, maxBytes) {
  const sink = new MetadataLineSink(maxBytes);
  try {
    const source = Readable.fromWeb(body);
    await pipeline(source, new ByteCapTransform(maxBytes), sink);
    return { kind: "lines", lines: sink.lines, url };
  } catch (error) {
    if (error instanceof TableReached) return { kind: "lines", lines: sink.lines, url };
    if (error instanceof CompressedOverBound) {
      return { kind: "limitExceeded", url, detail: `the response exceeded the configured ${String(maxBytes)}-byte bound` };
    }
    const detail = error instanceof Error ? error.message : String(error);
    return { kind: "networkError", url, detail: `the response body could not be read: ${detail}` };
  }
}
async function fetchBounded(fetch2, url, config, signal, readBody) {
  assertAllowedOutboundUrl(url);
  const bound = { signal: AbortSignal.any([signal, AbortSignal.timeout(config.pubmedRequestTimeoutMs ?? config.requestTimeoutMs)]) };
  if (signal.aborted) throw abortError();
  let response;
  try {
    response = await fetch2(url, { headers: { "user-agent": userAgentFor(config) }, signal: bound.signal });
  } catch (error) {
    if (signal.aborted) throw abortError();
    const timedOut = bound.signal.aborted;
    const detail = error instanceof Error ? error.message : String(error);
    return { kind: "networkError", url, detail: timedOut ? `the request did not answer within ${String(config.requestTimeoutMs)}ms` : `the request could not be reached: ${detail}` };
  }
  if (signal.aborted) throw abortError();
  if (response.status === 404) return { kind: "notFound", url, detail: `the source answered HTTP 404 for ${url}` };
  if (!response.ok) return { kind: "networkError", url, detail: `the source answered HTTP ${String(response.status)}` };
  if (response.body === null) return { kind: "networkError", url, detail: "the response carried no body" };
  return await readBody(response.body);
}
async function fetchMatrixLines(fetch2, url, config, signal) {
  return await fetchBounded(fetch2, url, config, signal, (body) => readGzipLines(body, url, config.maxMatrixBytes));
}
async function discoverMultiGplPlatforms(fetch2, gseId, config, signal) {
  const url = buildMatrixListUrl(gseId);
  const outcome = await fetchBounded(fetch2, url, config, signal, (body) => readPlainLines(body, url, config.maxMatrixBytes));
  if (outcome.kind !== "lines") return outcome;
  const pattern = new RegExp(`${gseId}-(GPL\\d+)_series_matrix\\.txt\\.gz`, "gu");
  const platforms = [...outcome.lines.join("\n").matchAll(pattern)].map((match) => match[1]).filter((platform) => platform !== void 0);
  return { kind: "platforms", platforms, url };
}
function abortError() {
  return new DOMException("the GEO sample-structure call was cancelled", "AbortError");
}
function hasControlIndicator(label) {
  const lower = label.toLowerCase();
  return CONTROL_INDICATORS.some((indicator) => lower.includes(indicator));
}
function classifyRole(label) {
  return hasControlIndicator(label) ? "control" : "disease";
}
function determineGroupingKey(parsedRows) {
  const candidates = [];
  for (const row of parsedRows) {
    const key = row[0]?.[0];
    if (key === void 0 || key === "") continue;
    const uniqueValues = new Set(row.map(([, value]) => value).filter((value) => value !== ""));
    const uniqueCount = uniqueValues.size;
    if (uniqueCount < MIN_GROUPING_VALUES || uniqueCount > MAX_GROUPING_VALUES) continue;
    candidates.push({ key, uniqueCount, hasControl: [...uniqueValues].some((value) => hasControlIndicator(value)) });
  }
  if (candidates.length === 0) return "";
  candidates.sort((a, b) => (a.hasControl === b.hasControl ? 0 : a.hasControl ? -1 : 1) || Math.abs(a.uniqueCount - GROUPING_CARDINALITY_ANCHOR) - Math.abs(b.uniqueCount - GROUPING_CARDINALITY_ANCHOR));
  const [best] = candidates;
  return best.key;
}
function extractTagValues(lines, tag) {
  const tagLower = tag.toLowerCase();
  const rows = [];
  for (const line of lines) {
    if (!line.toLowerCase().startsWith(tagLower)) continue;
    const values = line.split("	").slice(1).map((part) => part.trim().replace(/^"+/u, "").replace(/"+$/u, ""));
    if (values.length > 0) rows.push(values);
  }
  return rows;
}
function parseCharacteristicsRow(values) {
  const pairs = [];
  for (const raw of values) {
    const value = raw.trim().replace(/^"+/u, "").replace(/"+$/u, "");
    if (value === "") {
      pairs.push(["", ""]);
      continue;
    }
    const ascii = value.indexOf(":");
    const fullwidth = value.indexOf("：");
    const separatorIndex = ascii >= 0 && (fullwidth < 0 || ascii < fullwidth) ? ascii : fullwidth;
    if (separatorIndex < 0) {
      pairs.push(["", value]);
      continue;
    }
    const separatorLength = separatorIndex === fullwidth && fullwidth !== ascii ? "：".length : 1;
    pairs.push([value.slice(0, separatorIndex).trim(), value.slice(separatorIndex + separatorLength).trim()]);
  }
  return pairs;
}
function extractSampleMapping(lines, maxSamples) {
  const accessionRows = extractTagValues(lines, "!sample_geo_accession");
  const accessionRow = accessionRows[0];
  if (accessionRow === void 0) {
    return { kind: "parseError", detail: "the series matrix carries no sample accession row" };
  }
  const gsmIds = accessionRow;
  if (gsmIds.length > maxSamples) {
    return { kind: "limitExceeded", detail: `the matrix reports ${String(gsmIds.length)} samples, above the configured maxSamples bound of ${String(maxSamples)}` };
  }
  const sampleCount = gsmIds.length;
  const titleRows = extractTagValues(lines, "!sample_title");
  const titles = titleRows[0] ?? Array.from({ length: sampleCount }, () => "");
  const sourceRows = extractTagValues(lines, "!sample_source_name_ch1");
  const sourceNames = sourceRows[0] ?? Array.from({ length: sampleCount }, () => "");
  const characteristicsRows = extractTagValues(lines, "!sample_characteristics_ch1").map((values) => parseCharacteristicsRow(values));
  for (const row of characteristicsRows) {
    if (row.length < sampleCount) row.push(...Array.from({ length: sampleCount - row.length }, () => ["", ""]));
  }
  const sampleLabels = Array.from({ length: sampleCount }, () => ({}));
  for (const row of characteristicsRows) {
    const key = row[0]?.[0];
    if (key === void 0 || key === "") continue;
    for (const [index, [, value]] of row.entries()) {
      const labels = sampleLabels[index] ?? {};
      if (index < sampleCount && value !== "") labels[key] = value;
    }
  }
  const groupingKey = determineGroupingKey(characteristicsRows);
  const samples = {};
  const groupCounts = new Map();
  for (const [index, gsm] of gsmIds.entries()) {
    const label = groupingKey === "" ? "" : sampleLabels[index]?.[groupingKey] ?? "";
    const role = label === "" ? "" : classifyRole(label);
    groupCounts.set(label, (groupCounts.get(label) ?? 0) + 1);
    samples[gsm] = { group: label.slice(0, WIRE_BOUNDS.groupLabel), role, title: (titles[index] ?? "").slice(0, WIRE_BOUNDS.title), sourceName: (sourceNames[index] ?? "").slice(0, WIRE_BOUNDS.sourceName) };
  }
  const groups = {};
  for (const [label, count] of [...groupCounts.entries()].sort((a, b) => b[1] - a[1])) {
    groups[label.slice(0, WIRE_BOUNDS.groupLabel)] = { count, role: label === "" ? "" : classifyRole(label) };
  }
  return { kind: "mapped", mapping: { totalSamples: sampleCount, groupingKey: groupingKey.slice(0, WIRE_BOUNDS.groupLabel), groups, samples } };
}
function failedOutcome(code, message) {
  return { kind: "failure", code, message };
}
function now() {
  return (new Date()).toISOString();
}
async function runViaGateway(request, deps, signal) {
  const { config } = deps;
  const base = config.gatewayUrl ?? "";
  let url = `${base}/api/geo/gse/${encodeURIComponent(request.gseId)}`;
  if (request.gplId !== void 0 && request.gplId !== "") url += `?gplId=${encodeURIComponent(request.gplId)}`;
  const deadline = new AbortController();
  const timer = setTimeout(() => {
    deadline.abort();
  }, config.gatewayRequestTimeoutMs ?? 9e4);
  const forwardAbort = () => {
    deadline.abort();
  };
  signal.addEventListener("abort", forwardAbort, { once: true });
  try {
    const response = await deps.fetch(url, { headers: { accept: "application/json" }, signal: deadline.signal });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      return failedOutcome("GATEWAY_ERROR", `gateway at ${base} answered HTTP ${String(response.status)} for ${url}${detail === "" ? "" : `: ${detail.slice(0, 200)}`}`);
    }
    return { kind: "settled", result: await response.json() };
  } catch (error) {
    if (signal.aborted) throw abortError();
    const reason = error instanceof Error ? error.message : String(error);
    return failedOutcome("GATEWAY_ERROR", `gateway request to ${url} did not complete: ${reason}`);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", forwardAbort);
  }
}
function unavailableResult(gseId, outcome, sourceUrl, detail, retrievedAt) {
  const conclusion = outcome === "notFound" ? `GEO 在 ${sourceUrl} 下没有 series matrix 文件（HTTP 404）。这只说明所配置来源在该地址没有此文件，不代表该数据集不存在、没有样本或不适合研究。` : outcome === "networkError" ? `对 ${sourceUrl} 的请求未完成（${detail}），本次没有样本结构结论。这是可重试的暂时状态，不是「无数据」。` : outcome === "parseError" ? `已取得 ${sourceUrl} 的内容，但无法解析为可读的 series matrix 元数据（${detail}），本次没有样本结构结论。` : `已取得 ${sourceUrl} 的内容，但超出部署配置的上限（${detail}），本次拒绝处理以保护会话。`;
  return { outcome, metaVersion: TAOLU_GEO_META_VERSION, tool: TAOLU_GEO_TOOL_NAME, gseId, gplId: "", sourceUrl, retrievedAt, conclusion, limitations: [STANDING_LIMITATION], detail };
}
function mappedConclusion(result) {
  const groupEntries = Object.entries(result.groups);
  const groupText = groupEntries.map(([name, group]) => `${name === "" ? "（未标注）" : name} ${String(group.count)} 例（${group.role === "" ? "角色未标注" : group.role}）`).join("、");
  const keyText = result.groupingKey === "" ? "未能在 characteristics 中确定分组字段" : `按 characteristics 字段「${result.groupingKey}」分为 ${String(groupEntries.length)} 组`;
  return `${result.gseId} 共 ${String(result.totalSamples)} 个样本，${keyText}：${groupText}。该结构基于 series matrix 元数据，control/disease 为关键词启发式判定。`;
}
function mappedResult(gseId, usedGpl, sourceUrl, mapping, retrievedAt) {
  const result = { outcome: "mapped", metaVersion: TAOLU_GEO_META_VERSION, tool: TAOLU_GEO_TOOL_NAME, gseId, gplId: usedGpl, sourceUrl, retrievedAt, conclusion: "", limitations: [STANDING_LIMITATION], totalSamples: mapping.totalSamples, groupingKey: mapping.groupingKey, groups: mapping.groups, samples: mapping.samples };
  const hasControl = Object.entries(mapping.groups).some(([name, group]) => name !== "" && group.role === "control");
  if (!hasControl) result.limitations.push(NO_CONTROL_LIMITATION);
  if (mapping.groupingKey === "") result.limitations.push(NO_GROUPING_LIMITATION);
  result.conclusion = mappedConclusion(result);
  return result;
}
async function runSampleMapping(request, deps, signal) {
  const { config } = deps;
  const gseId = request.gseId;
  if (!GSE_ID_PATTERN.test(gseId) || gseId.length > WIRE_BOUNDS.gseId) {
    return failedOutcome("INVALID_INPUT", `gseId must match ${String(GSE_ID_PATTERN.source)} and be at most ${String(WIRE_BOUNDS.gseId)} characters, got ${JSON.stringify(gseId.slice(0, 32))}`);
  }
  const requestedGpl = request.gplId ?? "";
  if (request.gplId !== void 0 && (!GPL_ID_PATTERN.test(requestedGpl) || requestedGpl.length > WIRE_BOUNDS.gplId)) {
    return failedOutcome("INVALID_INPUT", `gplId must match ${String(GPL_ID_PATTERN.source)} and be at most ${String(WIRE_BOUNDS.gplId)} characters when provided, got ${JSON.stringify(requestedGpl.slice(0, 32))}`);
  }
  if (signal.aborted) throw abortError();
  if (config.gatewayUrl !== void 0 && config.gatewayUrl !== "") {
    return await runViaGateway(request, deps, signal);
  }
  const cacheKey = cacheKeyFor(gseId, requestedGpl);
  const cached = deps.cache.get(cacheKey);
  if (cached !== void 0) return { kind: "settled", result: cached };
  let fetchOutcome = await fetchMatrixLines(deps.fetch, buildMatrixUrl(gseId, ""), config, signal);
  let usedGpl = "";
  if (fetchOutcome.kind === "notFound" && requestedGpl !== "") {
    fetchOutcome = await fetchMatrixLines(deps.fetch, buildMatrixUrl(gseId, requestedGpl), config, signal);
    if (fetchOutcome.kind === "lines") usedGpl = requestedGpl;
  }
  if (fetchOutcome.kind === "notFound") {
    const discovery = await discoverMultiGplPlatforms(deps.fetch, gseId, config, signal);
    if (discovery.kind === "platforms" && discovery.platforms.length > 0) {
      const ordered = requestedGpl !== "" && discovery.platforms.includes(requestedGpl) ? [requestedGpl] : discovery.platforms;
      for (const pick of ordered) {
        fetchOutcome = await fetchMatrixLines(deps.fetch, buildMatrixUrl(gseId, pick), config, signal);
        if (fetchOutcome.kind === "lines") usedGpl = pick;
        break;
      }
    } else if (discovery.kind !== "platforms") {
      const failureUrl = discovery.kind === "notFound" ? buildMatrixUrl(gseId, requestedGpl) : discovery.url;
      return { kind: "settled", result: unavailableResult(gseId, discovery.kind, failureUrl, discovery.detail, now()) };
    }
  }
  const retrievedAt = now();
  if (fetchOutcome.kind !== "lines") {
    return { kind: "settled", result: unavailableResult(gseId, fetchOutcome.kind, fetchOutcome.url, fetchOutcome.detail, retrievedAt) };
  }
  const extraction = extractSampleMapping(fetchOutcome.lines, config.maxSamples);
  if (extraction.kind === "parseError" || extraction.kind === "limitExceeded") {
    return { kind: "settled", result: unavailableResult(gseId, extraction.kind, fetchOutcome.url, extraction.detail, retrievedAt) };
  }
  const result = mappedResult(gseId, usedGpl, fetchOutcome.url, extraction.mapping, retrievedAt);
  deps.cache.set(cacheKey, result);
  return { kind: "settled", result };
}
var commonSpec = { metaVersion: { type: "integer", required: true, const: TAOLU_GEO_META_VERSION }, tool: { type: "string", required: true, const: TAOLU_GEO_TOOL_NAME }, gseId: { type: "string", required: true }, gplId: { type: "string", required: true }, sourceUrl: { type: "string", required: true }, retrievedAt: { type: "string", required: true }, conclusion: { type: "string", required: true }, limitations: { type: "array", required: true, items: { type: "string" } } };
var mappedSchema = { type: "object", additionalProperties: false, properties: { outcome: { type: "string", required: true, enum: ["mapped"] }, ...commonSpec, totalSamples: { type: "integer", required: true }, groupingKey: { type: "string", required: true }, groups: { type: "object", additionalProperties: true, required: true }, samples: { type: "object", additionalProperties: true, required: true } } };
var unavailableSchema = { type: "object", additionalProperties: false, properties: { outcome: { type: "string", required: true, enum: ["notFound", "networkError", "parseError", "limitExceeded"] }, ...commonSpec, detail: { type: "string", required: true } } };
export { MappingCache, runSampleMapping };
