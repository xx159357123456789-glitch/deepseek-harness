var TAOLU_GBD_TOOL_NAME = "taolu_gbd_feasibility";
var TAOLU_GBD_META_VERSION = 1;
var TaoluGbdError = class extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
    this.name = "TaoluGbdError";
  }
  code;
};
var DEFAULT_GATEWAY_REQUEST_TIMEOUT_MS = 12e4;
function normalizeLabel(value) {
  return value.normalize("NFKC").toLowerCase().replace(/[^\p{Script=Han}\p{Letter}\p{Number}]+/gu, "");
}
function rowKeys(row) {
  const candidates = [{ field: "nameEnAbbreviation", key: normalizeLabel(row.nameEnAbbreviation ?? "") }, { field: "nameZh", key: normalizeLabel(row.nameZh ?? "") }, { field: "nameEn", key: normalizeLabel(row.nameEn ?? "") }, { field: "label", key: normalizeLabel(row.label) }];
  const seen = new Set();
  return candidates.filter((candidate) => {
    if (candidate.key === "" || seen.has(candidate.key)) return false;
    seen.add(candidate.key);
    return true;
  });
}
function matchRows(request, source, rows, maxMatches) {
  const wanted = normalizeLabel(request);
  if (wanted === "") return [];
  const matches = [];
  for (const row of rows) {
    const hit = rowKeys(row).find((candidate) => candidate.key === wanted);
    if (hit === void 0) continue;
    matches.push(sourceRow(row, source, hit.field));
    if (matches.length > maxMatches) {
      throw new TaoluGbdError("MATCH_OVERFLOW", `more than ${String(maxMatches)} workbook rows match this label exactly; name a more specific entry`);
    }
  }
  return matches;
}
function sourceRow(row, source, matchedField) {
  return { workbook: source.workbook, workbookModifiedAt: source.modifiedAt, sheet: source.sheet, rowNumber: row.rowNumber, label: row.label, matchedField, matchType: "exact", cells: row.cells };
}
import { XMLParser } from "fast-xml-parser";
var PUBMED_DATABASE = "pubmed";
var GBD_EVIDENCE_TERM = '(GBD[Title/Abstract] OR "Global Burden of Disease"[Title/Abstract])';
var REQUEST_FIELD = "[Title/Abstract]";
async function verifyWithPubmed(web, topic, config, signal) {
  const expression = searchExpression(topic);
  const requestUrl = searchRequestUrl(config, expression);
  const search = await runStep(web, requestUrl, config, signal, readSearchFields);
  if (search.kind === "failed") {
    return { kind: "unavailable", reason: { code: search.error.code, message: search.error.message } };
  }
  const found = search.value;
  const base = { database: PUBMED_DATABASE, term: expression, requestUrl, articlesRequestUrl: null, searchAttempts: search.attempts, articleAttempts: null, totalCount: found.totalCount ?? null, pmidsTruncated: found.pmidsTruncated, statusCode: search.statusCode };
  if (found.pmids.length === 0) {
    return { kind: "verified", record: { ...base, retrievedAt: (new Date()).toISOString(), articles: [], articlesTruncated: false, readingScope: "search-result-count", unavailableReason: null } };
  }
  const articlesRequestUrl = fetchRequestUrl(config, found.pmids.join(","));
  const fetched = await runStep(web, articlesRequestUrl, config, signal, readArticleFields);
  if (fetched.kind === "failed") {
    return { kind: "verified", record: { ...base, articlesRequestUrl, retrievedAt: (new Date()).toISOString(), articles: [], articlesTruncated: false, readingScope: "search-result-count", unavailableReason: { code: fetched.error.code, message: fetched.error.message } } };
  }
  const articles = fetched.value.articles;
  return { kind: "verified", record: { ...base, articlesRequestUrl, articleAttempts: fetched.attempts, retrievedAt: (new Date()).toISOString(), articles, articlesTruncated: fetched.value.articlesTruncated, readingScope: readingScopeOf(articles), unavailableReason: null } };
}
function readingScopeOf(articles) {
  if (articles.length === 0) return "search-result-count";
  return articles.some((article) => article.abstractRead) ? "titles-abstracts" : "titles-only";
}
function searchExpression(topic) {
  return `"${quoteTopic(topic)}"${REQUEST_FIELD} AND ${GBD_EVIDENCE_TERM}`;
}
function quoteTopic(topic) {
  return topic.replace(/["'“”„‟]/gu, " ").replace(/[[\]()]/gu, " ").replace(/\s+/gu, " ").trim();
}
function searchRequestUrl(config, expression) {
  const url = new URL("esearch.fcgi", baseUrl(config));
  url.searchParams.set("db", PUBMED_DATABASE);
  url.searchParams.set("term", expression);
  url.searchParams.set("retmode", "json");
  url.searchParams.set("retmax", String(config.pubmedMaxArticles));
  url.searchParams.set("sort", "relevance");
  return url.href;
}
function fetchRequestUrl(config, pmids) {
  const url = new URL("efetch.fcgi", baseUrl(config));
  url.searchParams.set("db", PUBMED_DATABASE);
  url.searchParams.set("id", pmids);
  url.searchParams.set("rettype", "abstract");
  url.searchParams.set("retmode", "xml");
  return url.href;
}
function baseUrl(config) {
  return config.pubmedBaseUrl.endsWith("/") ? config.pubmedBaseUrl : `${config.pubmedBaseUrl}/`;
}
async function runStep(web, requestUrl, config, signal, parse) {
  const attempts = config.pubmedMaxRetries + 1;
  let last = new TaoluGbdError("PUBMED_UNAVAILABLE", "no PubMed request was issued");
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const outcome = await attemptRequest(web, requestUrl, config, signal);
    if (outcome.kind === "permanent") return { kind: "failed", error: outcome.error };
    if (outcome.kind === "temporary") {
      last = outcome.error;
      continue;
    }
    const parsed = parseResponse(outcome.result, config, parse);
    if (parsed.kind === "permanent") return { kind: "failed", error: parsed.error };
    if (parsed.kind === "temporary") {
      last = parsed.error;
      continue;
    }
    return { kind: "value", value: parsed.value, attempts: attempt, statusCode: outcome.result.statusCode };
  }
  return { kind: "failed", error: last };
}
function parseResponse(result, config, parse) {
  if (result.statusCode === 429) {
    return { kind: "temporary", error: new TaoluGbdError("PUBMED_RATE_LIMITED", "PubMed answered HTTP 429") };
  }
  if (result.statusCode >= 500) {
    return { kind: "temporary", error: new TaoluGbdError("PUBMED_SERVER_ERROR", `PubMed answered HTTP ${String(result.statusCode)}`) };
  }
  if (result.statusCode < 200 || result.statusCode >= 300) {
    return { kind: "permanent", error: new TaoluGbdError("PUBMED_INVALID_RESPONSE", `PubMed answered HTTP ${String(result.statusCode)}`) };
  }
  if (result.truncated) {
    return { kind: "permanent", error: new TaoluGbdError("PUBMED_RESPONSE_OVER_BOUND", `the web provider capped the PubMed response below the configured ${String(config.pubmedMaxResponseChars)}-character bound`) };
  }
  const body = result.body.content;
  if (body.length > config.pubmedMaxResponseChars) {
    return { kind: "permanent", error: new TaoluGbdError("PUBMED_RESPONSE_OVER_BOUND", `the PubMed response exceeded ${String(config.pubmedMaxResponseChars)} characters`) };
  }
  try {
    return { kind: "value", value: parse(body, config) };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return { kind: "permanent", error: new TaoluGbdError("PUBMED_INVALID_RESPONSE", `the PubMed response is not readable: ${detail}`) };
  }
}
async function attemptRequest(web, requestUrl, config, signal) {
  if (signal.aborted) throw cancelled();
  const bound = { signal: AbortSignal.any([signal, AbortSignal.timeout(config.pubmedRequestTimeoutMs ?? config.requestTimeoutMs)]) };
  let result;
  try {
    result = await web.fetch({ url: requestUrl }, bound.signal);
  } catch (error) {
    if (signal.aborted) throw cancelled();
    const timedOut = bound.signal.aborted;
    const detail = error instanceof Error ? error.message : String(error);
    return { kind: "temporary", error: new TaoluGbdError("PUBMED_UNAVAILABLE", timedOut ? `PubMed did not answer within ${String(config.pubmedRequestTimeoutMs)}ms` : `PubMed could not be reached: ${detail}`) };
  }
  if (signal.aborted) throw cancelled();
  return { kind: "answer", result };
}
function cancelled() {
  return new TaoluGbdError("CANCELLED", "the GBD feasibility call was cancelled");
}
var xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@", isArray: (name) => name === "PubmedArticle" || name === "AbstractText", trimValues: true });
function readSearchFields(body, config) {
  const result = member(readJsonObject(body), "esearchresult", "search response");
  const totalCount = result.count === void 0 ? void 0 : readCount(result.count);
  const ids = Array.isArray(result.idlist) ? result.idlist.filter((id) => typeof id === "string" && id.length > 0) : [];
  return { ...totalCount === void 0 ? {} : { totalCount }, pmids: ids.slice(0, config.pubmedMaxArticles), pmidsTruncated: ids.length > config.pubmedMaxArticles };
}
function readArticleFields(body, config) {
  const document = xml.parse(body);
  if (!isRecord(document)) throw new Error("the response is not an XML document");
  const set = document.PubmedArticleSet;
  if (!isRecord(set)) throw new Error("the response holds no PubmedArticleSet element");
  const raw = set.PubmedArticle;
  const entries = Array.isArray(raw) ? raw : raw === void 0 || raw === null ? [] : [raw];
  const articles = [];
  for (const entry of entries) {
    if (articles.length >= config.pubmedMaxArticles) break;
    const article = readArticle(entry, config);
    if (article !== void 0) articles.push(article);
  }
  return { articles, articlesTruncated: entries.length > config.pubmedMaxArticles };
}
function readArticle(entry, config) {
  if (!isRecord(entry)) return void 0;
  const citation = entry.MedlineCitation;
  if (!isRecord(citation)) return void 0;
  const pmid = elementText(citation.PMID)?.slice(0, 32);
  const article = citation.Article;
  if (pmid === void 0 || pmid === "" || !isRecord(article)) return void 0;
  const title = elementText(article.ArticleTitle)?.slice(0, config.pubmedMaxTitleChars);
  if (title === void 0 || title === "") return void 0;
  const journal = isRecord(article.Journal) ? (elementText(article.Journal.Title) ?? elementText(article.Journal.ISOAbbreviation))?.slice(0, config.pubmedMaxSourceChars) : void 0;
  const publishedAt = publicationDate(article)?.slice(0, 64);
  const abstract = abstractText(article.Abstract)?.slice(0, config.pubmedMaxAbstractChars);
  return { pmid, title, abstract: abstract === void 0 || abstract === "" ? null : abstract, journal: journal ?? null, publishedAt: publishedAt ?? null, abstractRead: abstract !== void 0 && abstract !== "" };
}
function publicationDate(article) {
  const direct = readPubDate(article.PubDate);
  if (direct !== void 0) return direct;
  const issue = isRecord(article.Journal) ? article.Journal.JournalIssue : void 0;
  return readPubDate(issue);
}
function readPubDate(source) {
  if (!isRecord(source)) return void 0;
  const parts = [elementText(source.Year), elementText(source.Month), elementText(source.Day)].filter((part) => part !== void 0 && part !== "");
  return parts.length === 0 ? elementText(source.MedlineDate) : parts.join(" ");
}
function abstractText(source) {
  if (!isRecord(source)) return void 0;
  const raw = source.AbstractText;
  const parts = Array.isArray(raw) ? raw : raw === void 0 || raw === null ? [] : [raw];
  const rendered = [];
  for (const part of parts) {
    const text = elementText(part);
    if (text === void 0 || text === "") continue;
    const label = isRecord(part) ? attribute(part, "Label") : void 0;
    rendered.push(label === void 0 ? text : `${label}: ${text}`);
  }
  return rendered.length === 0 ? void 0 : rendered.join(" ");
}
function elementText(value) {
  if (typeof value === "string") return value.trim() === "" ? void 0 : value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (!isRecord(value)) return void 0;
  const text = value["#text"];
  if (typeof text === "string") return text.trim() === "" ? void 0 : text.trim();
  if (typeof text === "number" || typeof text === "boolean") return String(text);
  return void 0;
}
function attribute(element, name) {
  const value = element[`@${name}`];
  return typeof value === "string" && value.trim() !== "" ? value.trim() : void 0;
}
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function readJsonObject(body) {
  let document;
  try {
    document = JSON.parse(body);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`the response is not JSON (${detail})`, { cause: error });
  }
  if (!isRecord(document)) throw new Error("the response is not a JSON object");
  return document;
}
function member(document, key, label) {
  const value = document[key];
  if (!isRecord(value)) throw new Error(`the ${label} holds no ${key} object`);
  return value;
}
function readCount(value) {
  if (typeof value === "number") return Number.isSafeInteger(value) && value >= 0 ? value : void 0;
  if (typeof value !== "string" || !/^\d+$/u.test(value)) return void 0;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : void 0;
}
import { z } from "zod";
var WIRE_BOUNDS = { pendingCallIds: 32, matches: 16, limitations: 16, queries: 4, pmids: 32, articles: 32, rowCells: 64, workbook: 256, sheet: 128, label: 512, requestField: 512, title: 1024, abstract: 8192, journal: 512, publishedAt: 64, url: 2048, errorCode: 64, errorMessage: 1024, artifactField: 256, timestamp: 64, term: 1024 };
var CONFIG_CEILINGS = { maxWorkbookBytes: 64 * 1024 * 1024, maxWorkbookRows: 1e5, maxRowColumns: 64, maxCellChars: WIRE_BOUNDS.label, maxQueryChars: WIRE_BOUNDS.requestField, maxMatchCandidates: WIRE_BOUNDS.matches, pubmedRequestTimeoutMs: 12e4, pubmedMaxArticles: WIRE_BOUNDS.articles, pubmedMaxTitleChars: WIRE_BOUNDS.title, pubmedMaxAbstractChars: WIRE_BOUNDS.abstract, pubmedMaxSourceChars: WIRE_BOUNDS.journal, pubmedMaxResponseChars: 1024 * 1024 };
function boundedString(max) {
  return z.string().max(max);
}
var readingScopeSchema = z.enum(["titles-abstracts", "titles-only", "search-result-count", "none"]);
var queryReadingScopeSchema = z.enum(["titles-abstracts", "titles-only", "search-result-count"]);
var cellSchema = z.object({ column: boundedString(WIRE_BOUNDS.sheet), value: boundedString(WIRE_BOUNDS.label) }).strict();
var evidenceRowSchema = z.object({ workbook: boundedString(WIRE_BOUNDS.workbook), workbookModifiedAt: boundedString(WIRE_BOUNDS.timestamp), sheet: boundedString(WIRE_BOUNDS.sheet), rowNumber: z.number().int().positive(), label: boundedString(WIRE_BOUNDS.label), matchedField: z.enum(["label", "nameZh", "nameEn", "nameEnAbbreviation"]), matchType: z.literal("exact"), cells: z.array(cellSchema).max(WIRE_BOUNDS.rowCells) }).strict();
var settledStatusSchema = z.enum(["completed", "no_match", "conditional", "failed", "cancelled"]);
var durableStatusSchema = z.enum(["completed", "no_match", "conditional", "failed", "cancelled", "running"]);
var presentedStatusSchema = z.enum(["completed", "no_match", "conditional", "failed", "cancelled", "running", "interrupted"]);
var articleSchema = z.object({ pmid: boundedString(WIRE_BOUNDS.errorCode), title: boundedString(WIRE_BOUNDS.title), abstract: boundedString(WIRE_BOUNDS.abstract).nullable(), journal: boundedString(WIRE_BOUNDS.journal).nullable(), publishedAt: boundedString(WIRE_BOUNDS.publishedAt).nullable(), abstractRead: z.boolean() }).strict();
var queryRecordSchema = z.object({ database: boundedString(WIRE_BOUNDS.errorCode), term: boundedString(WIRE_BOUNDS.term), requestUrl: boundedString(WIRE_BOUNDS.url), articlesRequestUrl: boundedString(WIRE_BOUNDS.url).nullable(), searchAttempts: z.number().int().nonnegative(), articleAttempts: z.number().int().nonnegative().nullable(), totalCount: z.number().int().nonnegative().nullable(), pmidsTruncated: z.boolean(), statusCode: z.number().int(), retrievedAt: boundedString(WIRE_BOUNDS.timestamp), articles: z.array(articleSchema).max(WIRE_BOUNDS.articles), articlesTruncated: z.boolean(), readingScope: queryReadingScopeSchema, unavailableReason: z.object({ code: boundedString(WIRE_BOUNDS.errorCode), message: boundedString(WIRE_BOUNDS.errorMessage) }).strict().nullable() }).strict();
var runSchema = z.object({ callId: boundedString(WIRE_BOUNDS.errorCode), input: z.object({ diseaseOrTopic: boundedString(WIRE_BOUNDS.requestField) }).strict(), status: durableStatusSchema, startedAt: z.number(), completedAt: z.number().optional(), conclusion: boundedString(WIRE_BOUNDS.errorMessage).optional(), limitations: z.array(boundedString(WIRE_BOUNDS.errorMessage)).max(WIRE_BOUNDS.limitations).optional(), sources: z.array(evidenceRowSchema).max(WIRE_BOUNDS.matches).optional(), query: queryRecordSchema.optional(), readingScope: readingScopeSchema, error: z.object({ name: boundedString(WIRE_BOUNDS.errorCode).optional(), code: boundedString(WIRE_BOUNDS.errorCode), message: boundedString(WIRE_BOUNDS.errorMessage) }).strict().optional() }).strict();
var presentedRunSchema = runSchema.extend({ status: presentedStatusSchema });
var projectionSchema = z.object({ tool: z.literal(TAOLU_GBD_TOOL_NAME), metaVersion: z.literal(TAOLU_GBD_META_VERSION), latest: presentedRunSchema.nullable(), pending: z.number().int().nonnegative().max(WIRE_BOUNDS.pendingCallIds), settled: z.number().int().nonnegative() }).strict();
var projectionStateSchema = z.object({ latest: runSchema.nullable(), pendingCallIds: z.array(boundedString(WIRE_BOUNDS.errorCode)).max(WIRE_BOUNDS.pendingCallIds), settled: z.number().int().nonnegative() }).strict();
var resultMetaSchema = z.object({ tool: z.literal(TAOLU_GBD_TOOL_NAME), metaVersion: z.literal(TAOLU_GBD_META_VERSION), status: settledStatusSchema, conclusion: boundedString(WIRE_BOUNDS.errorMessage).optional(), limitations: z.array(boundedString(WIRE_BOUNDS.errorMessage)).max(WIRE_BOUNDS.limitations).optional(), sources: z.array(evidenceRowSchema).max(WIRE_BOUNDS.matches).optional(), query: queryRecordSchema.optional(), readingScope: readingScopeSchema, error: z.object({ code: boundedString(WIRE_BOUNDS.errorCode), message: boundedString(WIRE_BOUNDS.errorMessage) }).strict().optional() }).strict();
async function runFeasibility(request, deps, signal) {
  const { config } = deps;
  const topic = request.trim();
  if (topic.length === 0) return failure("INVALID_INPUT", "the disease or topic must be a non-empty string");
  if (topic.length > config.maxQueryChars) {
    return failure("INVALID_INPUT", `the disease or topic must be at most ${String(config.maxQueryChars)} characters`);
  }
  if (signal.aborted) throw abortError();
  const gatewayUrl = (config.gatewayUrl ?? "").trim();
  if (gatewayUrl !== "") return await runThroughGateway(topic, gatewayUrl, config, signal);
  let workbook;
  try {
    workbook = await deps.readWorkbook(readPolicy(config));
  } catch (error) {
    return fromThrown(error);
  }
  if (signal.aborted) throw abortError();
  let matches;
  try {
    matches = matchRows(topic, { workbook: workbook.workbook, modifiedAt: workbook.modifiedAt, sheet: workbook.sheet }, workbook.rows, config.maxMatchCandidates);
  } catch (error) {
    return fromThrown(error);
  }
  if (matches.length === 0) return { kind: "settled", result: noMatch(topic, workbook) };
  const first = matches[0];
  const verified = await verifyWithPubmed(deps.web, topic, config, signal);
  const baseLimitations = tableLimitations(workbook);
  if (verified.kind === "unavailable") {
    return { kind: "settled", result: tableResult(topic, workbook, matches, first, { status: "conditional", readingScope: "none", queries: [], limitations: [...baseLimitations, `PubMed was unavailable (${verified.reason.code}), so no literature verification was obtained.`] }) };
  }
  const query = verified.record;
  if (query.readingScope === "titles-abstracts") {
    return { kind: "settled", result: tableResult(topic, workbook, matches, first, { status: "completed", readingScope: "titles-abstracts", queries: [query], limitations: baseLimitations }) };
  }
  return { kind: "settled", result: tableResult(topic, workbook, matches, first, { status: "conditional", readingScope: query.readingScope, queries: [query], limitations: [...baseLimitations, unresolvedReadingLimitation(query)] }) };
}
async function runThroughGateway(topic, gatewayUrl, config, signal) {
  const timeoutMs = config.gatewayRequestTimeoutMs ?? DEFAULT_GATEWAY_REQUEST_TIMEOUT_MS;
  const url = `${gatewayUrl.replace(/\/+$/u, "")}/api/gbd/check?q=${encodeURIComponent(topic)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const forwardAbort = () => {
    controller.abort();
  };
  signal.addEventListener("abort", forwardAbort, { once: true });
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (response.status !== 200) {
      const body = await response.json().catch(() => null);
      const reason = body !== null && typeof body === "object" && "error" in body ? String(body.error) : `HTTP ${String(response.status)}`;
      return failure("GATEWAY_ERROR", `the taolu gateway answered ${String(response.status)} for this check: ${reason}`);
    }
    return { kind: "settled", result: await response.json() };
  } catch (error) {
    if (signal.aborted) throw abortError();
    const message = error instanceof Error ? error.message : String(error);
    return failure("GATEWAY_ERROR", `the taolu gateway request did not settle: ${message}`);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", forwardAbort);
  }
}
function readPolicy(config) {
  return { dataPath: config.dataPath, maxWorkbookBytes: config.maxWorkbookBytes, maxWorkbookRows: config.maxWorkbookRows, maxRowColumns: config.maxRowColumns, maxCellChars: config.maxCellChars };
}
function failure(code, message) {
  return { kind: "failure", code, message };
}
function fromThrown(error) {
  if (error instanceof TaoluGbdError) return failure(error.code, error.message);
  const message = error instanceof Error ? error.message : String(error);
  return failure("INVALID_WORKBOOK", message);
}
function abortError() {
  return new DOMException("the GBD feasibility call was cancelled", "AbortError");
}
function tableLimitations(workbook) {
  return [`The configured workbook ${workbook.workbook} (${workbook.sheet}) classifies diseases and risk factors only; it holds no country, year, age, sex, incidence, mortality, or DALY values.`, "Matching is exact after normalization: partial, prefix, and substring labels are not matches.", ...workbook.rowsTruncated ? ["Only the first rows of the worksheet were read; the source declares more rows than the configured bound."] : []];
}
function unresolvedReadingLimitation(query) {
  const reported = query.totalCount === null ? "PubMed reported matching records" : `PubMed reported ${String(query.totalCount)} matching records`;
  if (query.unavailableReason !== null) {
    return `${reported}, but the article request did not settle (${query.unavailableReason.code}), so no article was read.`;
  }
  if (query.readingScope === "titles-only") {
    return "PubMed returned article records without abstracts, so no abstract-level literature verification was obtained.";
  }
  return `${reported} without reading an article, so the count is an index result rather than a literature verification.`;
}
function tableResult(topic, workbook, matches, first, settled) {
  const provenance = ` at ${first.sheet} row ${String(first.rowNumber)} (${first.matchedField})`;
  const abstracts = (settled.queries.at(-1)?.articles ?? []).filter((article) => article.abstractRead).length;
  const conclusion = settled.status === "completed" ? `Workbook ${workbook.workbook} holds an exact match for "${topic}"${provenance}, and PubMed verified ${String(abstracts)} matching ${abstracts === 1 ? "article" : "articles"} for this topic with a GBD title/abstract term.` : `Workbook ${workbook.workbook} holds an exact match for "${topic}"${provenance}. The literature verification is unresolved, so this run does not establish a GBD literature base for the topic.`;
  return { status: settled.status, metaVersion: TAOLU_GBD_META_VERSION, tool: TAOLU_GBD_TOOL_NAME, conclusion, limitations: settled.limitations, matches, ...settled.queries.length === 0 ? {} : { queries: settled.queries }, readingScope: settled.readingScope, provenance: provenanceOf(topic, workbook, settled.queries.at(-1)?.retrievedAt) };
}
function provenanceOf(topic, workbook, queriedAt) {
  return { sourceId: workbook.workbook, query: topic, queriedAt: queriedAt ?? workbook.modifiedAt, dataVersion: workbook.modifiedAt, toolName: TAOLU_GBD_TOOL_NAME };
}
function noMatch(topic, workbook) {
  return { status: "no_match", metaVersion: TAOLU_GBD_META_VERSION, tool: TAOLU_GBD_TOOL_NAME, conclusion: `The configured workbook ${workbook.workbook} has no verified exact match for "${topic}". This states only that this workbook does not list the request as its own entry.`, limitations: [`Workbook ${workbook.workbook} (${workbook.sheet}) holds ${String(workbook.rows.length)} read rows; a different spelling, translation, or a broader or narrower entry may still exist in the sheet.`, "This result makes no claim about global GBD coverage or about any GBD estimate for the topic.", ...tableLimitations(workbook)], readingScope: "none", provenance: provenanceOf(topic, workbook, void 0) };
}
import { closeSync, fstatSync, openSync, readSync, statSync } from "node:fs";
import { basename } from "node:path";
import readXlsxFile from "read-excel-file/node";
var COLUMN_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
function firstWorksheet(sheets, maxRows, maxColumns, maxCellChars) {
  const first = sheets[0];
  if (first === void 0) {
    throw new TaoluGbdError("EMPTY_WORKBOOK", "the configured workbook holds no worksheet");
  }
  const rows = [];
  for (const [index, row] of first.data.entries()) {
    const cells = boundedCells(row, maxColumns, maxCellChars);
    if (cells.length > 0) rows.push({ rowNumber: index + 1, cells });
  }
  return { sheet: first.sheet, sheetNames: sheets.map((sheet) => sheet.sheet), rows: rows.slice(0, maxRows), rowsTruncated: rows.length > maxRows };
}
function boundedCells(row, maxColumns, maxCellChars) {
  const cells = [];
  for (const value of row.slice(0, maxColumns)) cells.push(cellText(value).slice(0, maxCellChars));
  while (cells.length > 0 && cells[cells.length - 1] === "") cells.pop();
  return cells;
}
function cellText(value) {
  if (value === null || value === void 0) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") return String(value);
  const date = value;
  return date instanceof Date ? date.toISOString() : String(date);
}
var OPEN_PARENTHESES = ["（", "("];
var CLOSE_PARENTHESES = ["）", ")"];
var LATIN_LETTER = /[A-Za-z]/;
function splitRowLabel(label) {
  const trimmed = label.trim();
  const close = CLOSE_PARENTHESES.find((candidate) => trimmed.endsWith(candidate));
  if (close === void 0) return { label: trimmed };
  const body = trimmed.slice(0, -close.length);
  const split = splitPoint(body);
  if (split <= 0) return { label: trimmed };
  const nameZh = body.slice(0, split).trim();
  const nameEn = body.slice(split + 1).trim();
  if (!LATIN_LETTER.test(nameEn)) return { label: trimmed };
  const abbreviation = lastAbbreviation(nameEn);
  return { label: trimmed, nameZh, nameEn, ...abbreviation === void 0 || abbreviation === nameEn ? {} : { nameEnAbbreviation: abbreviation } };
}
function splitPoint(body) {
  for (const open of OPEN_PARENTHESES) {
    const index = body.indexOf(open);
    if (index <= 0) continue;
    let chosen = -1;
    for (let cursor = body.indexOf(open); cursor > 0; cursor = body.indexOf(open, cursor + 1)) {
      if (LATIN_LETTER.test(body.slice(0, cursor))) break;
      if (!LATIN_LETTER.test(body.slice(cursor + 1))) continue;
      chosen = cursor;
    }
    if (chosen <= 0) continue;
    return chosen;
  }
  return -1;
}
function lastAbbreviation(value) {
  let found;
  for (const group of value.matchAll(/\(([^()]*)\)/gu)) {
    const text = group[1]?.trim();
    if (text !== void 0 && text !== "") found = text;
  }
  return found;
}
function assertWithinByteBound(byteSize, policy) {
  if (byteSize <= policy.maxWorkbookBytes) return;
  throw new TaoluGbdError("SOURCE_OVER_BOUND", `the configured GBD workbook is ${String(byteSize)} bytes, over the configured ${String(policy.maxWorkbookBytes)}-byte bound`);
}
async function readWorkbook(policy) {
  const { bytes, modifiedMs, byteSize } = readSourceBytes(policy);
  let sheets;
  try {
    sheets = await readXlsxFile(bytes, { trim: true });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new TaoluGbdError("INVALID_WORKBOOK", `the configured workbook is not readable as a workbook: ${reason}`);
  }
  const bounded = firstWorksheet(sheets, policy.maxWorkbookRows, policy.maxRowColumns, policy.maxCellChars);
  return { workbook: basename(policy.dataPath), modifiedAt: new Date(Math.floor(modifiedMs / 1e3) * 1e3).toISOString(), byteSize, sheet: bounded.sheet, sheetNames: bounded.sheetNames, rowsTruncated: bounded.rowsTruncated, rows: bounded.rows.map(({ rowNumber, cells }) => {
    const [label] = cells;
    return { ...splitRowLabel(label), rowNumber, cells: cells.map((value, column) => ({ column: columnLetter(column), value })) };
  }) };
}
function sourceFailureReason(error) {
  const code = error?.code;
  return code === "ENOENT" ? "does not exist" : `cannot be read (${code ?? String(error)})`;
}
function readSourceBytes(policy) {
  let handle;
  try {
    handle = openSync(policy.dataPath, "r");
  } catch (error) {
    throw new TaoluGbdError("SOURCE_MISSING", `the configured GBD workbook ${sourceFailureReason(error)}: ${basename(policy.dataPath)}`);
  }
  try {
    const stats = fstatSync(handle);
    if (!stats.isFile()) {
      throw new TaoluGbdError("SOURCE_MISSING", `the configured GBD workbook is not a file: ${basename(policy.dataPath)}`);
    }
    const byteSize = stats.size;
    assertWithinByteBound(byteSize, policy);
    const bytes = Buffer.alloc(byteSize);
    let read = 0;
    while (read < byteSize) {
      const chunk = readSync(handle, bytes, read, byteSize - read, read);
      if (chunk === 0) break;
      read += chunk;
    }
    if (read !== byteSize) {
      throw new TaoluGbdError("INVALID_WORKBOOK", `the configured GBD workbook could not be read completely (${String(read)} of ${String(byteSize)} bytes)`);
    }
    return { bytes, modifiedMs: stats.mtimeMs, byteSize };
  } finally {
    closeSync(handle);
  }
}
function columnLetter(index) {
  return COLUMN_LETTERS[index] ?? `#${String(index + 1)}`;
}
export { readWorkbook, runFeasibility };
