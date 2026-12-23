import { createHash } from "node:crypto";
var TAOLU_MIMIC_TOOL_NAME = "taolu_mimic_cohort_feasibility";
var TAOLU_MIMIC_META_VERSION = 1;
var MIMIC_COHORT_COUNT_THRESHOLD = 1e3;
var MAX_CRITERIA_COUNT = 32;
var MAX_CODES_PER_CRITERION = 128;
var MAX_AVAILABILITY_FIELDS = 16;
var SOURCE_FIELD_MAX_CHARS = 2e3;
var TaoluMimicError = class extends Error {
  code;
  constructor(code, message) {
    super(message);
    this.name = "TaoluMimicError";
    this.code = code;
  }
};
function mimicAbortError() {
  return new DOMException("the MIMIC cohort feasibility call was cancelled", "AbortError");
}
function deriveCohortCountVerdict(finalCount) {
  const threshold = { operator: "gt", value: MIMIC_COHORT_COUNT_THRESHOLD };
  if (typeof finalCount !== "number" || !Number.isFinite(finalCount) || !Number.isInteger(finalCount) || finalCount < 0) {
    return { threshold, verdict: "unable_to_determine" };
  }
  return { finalCount, threshold, verdict: finalCount > MIMIC_COHORT_COUNT_THRESHOLD ? "met" : "not_met" };
}
function cohortDefinitionHash(definition) {
  const normalized = parseCohortDefinitionInput(definition);
  const canonical = { basePopulation: normalized.basePopulation, criteria: normalized.criteria.map((criterion) => {
    switch (criterion.kind) {
      case "diagnosis":
      case "procedure":
      case "comorbidity":
        return { id: criterion.id, kind: criterion.kind, mode: criterion.mode, label: criterion.label, codes: [...criterion.codes].sort(compareCohortCodes).map((code) => ({ system: code.system, code: code.code, label: code.label, version: code.version })) };
      case "age":
        return { id: criterion.id, kind: criterion.kind, min: criterion.min, max: criterion.max };
      case "first_admission":
        return { id: criterion.id, kind: criterion.kind, value: criterion.value };
      case "min_admission_hours":
        return { id: criterion.id, kind: criterion.kind, hours: criterion.hours };
    }
  }) };
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}
function parseCohortDefinitionInput(value) {
  const object = exactObject(value, "cohortDefinition", ["id", "basePopulation", "criteria"]);
  const id = trimmedText(object.id, "cohortDefinition.id", 1, 128);
  const basePopulation = object.basePopulation;
  if (basePopulation !== "icu" && basePopulation !== "hospital") {
    throw invalidInput('cohortDefinition.basePopulation must be "icu" or "hospital"');
  }
  if (!Array.isArray(object.criteria)) throw invalidInput("cohortDefinition.criteria must be an array");
  if (object.criteria.length > MAX_CRITERIA_COUNT) {
    throw invalidInput(`cohortDefinition.criteria must hold at most ${String(MAX_CRITERIA_COUNT)} criteria`);
  }
  const criteria = object.criteria.map((candidate, index) => parseCriterion(candidate, `criteria[${String(index)}]`));
  return { id, basePopulation, criteria };
}
var CRITERION_KEYS = { diagnosis: ["kind", "id", "mode", "label", "codes"], procedure: ["kind", "id", "mode", "label", "codes"], comorbidity: ["kind", "id", "mode", "label", "codes"], age: ["kind", "id", "min", "max"], first_admission: ["kind", "id", "value"], min_admission_hours: ["kind", "id", "hours"] };
var CRITERION_KINDS = Object.keys(CRITERION_KEYS);
function isCriterionKind(kind) {
  return CRITERION_KINDS.includes(kind);
}
function parseCriterion(value, path) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw invalidInput(`${path} must be an object`);
  }
  const kind = value.kind;
  if (typeof kind !== "string" || !isCriterionKind(kind)) {
    throw invalidInput(`${path}.kind must be one of ${CRITERION_KINDS.join(", ")}`);
  }
  const object = exactObject(value, path, CRITERION_KEYS[kind]);
  const id = trimmedText(object.id, `${path}.id`, 1, 128);
  switch (kind) {
    case "diagnosis":
    case "procedure":
    case "comorbidity": {
      const mode = object.mode;
      if (mode !== "include" && mode !== "exclude") {
        throw invalidInput(`${path}.mode must be "include" or "exclude"`);
      }
      const label = trimmedText(object.label, `${path}.label`, 1, 500);
      if (!Array.isArray(object.codes)) throw invalidInput(`${path}.codes must be an array`);
      if (object.codes.length < 1 || object.codes.length > MAX_CODES_PER_CRITERION) {
        throw invalidInput(`${path}.codes must hold between 1 and ${String(MAX_CODES_PER_CRITERION)} codes`);
      }
      const codes = object.codes.map((candidate, index) => parseCode(candidate, `${path}.codes[${String(index)}]`));
      return { kind, id, mode, label, codes };
    }
    case "age": {
      const min = boundedInteger(object.min, `${path}.min`, 0, 120);
      const max = boundedInteger(object.max, `${path}.max`, 0, 120);
      if (min > max) throw invalidInput(`${path}.min must not exceed max`);
      return { kind, id, min, max };
    }
    case "first_admission": {
      if (typeof object.value !== "boolean") throw invalidInput(`${path}.value must be a boolean`);
      return { kind, id, value: object.value };
    }
    case "min_admission_hours": {
      const hours = object.hours;
      if (typeof hours !== "number" || !Number.isFinite(hours) || hours < 0 || hours > 24 * 365) {
        throw invalidInput(`${path}.hours must be a finite number between 0 and ${String(24 * 365)}`);
      }
      return { kind, id, hours };
    }
  }
}
function parseCode(value, path) {
  const object = exactObject(value, path, ["system", "code", "label", "version"]);
  if (object.system !== "icd9" && object.system !== "icd10") {
    throw invalidInput(`${path}.system must be "icd9" or "icd10"`);
  }
  return { system: object.system, code: trimmedText(object.code, `${path}.code`, 1, 32), label: trimmedText(object.label, `${path}.label`, 1, 500), version: trimmedText(object.version, `${path}.version`, 1, 128) };
}
function exactObject(value, path, keys) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw invalidInput(`${path} must be an object`);
  }
  const record = value;
  const actualKeys = Object.keys(record);
  if (actualKeys.length !== keys.length || actualKeys.some((key) => !keys.includes(key))) {
    throw invalidInput(`${path} must hold exactly the keys ${keys.join(", ")}`);
  }
  return record;
}
function trimmedText(value, path, min, max) {
  if (typeof value !== "string") throw invalidInput(`${path} must be a string`);
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) {
    throw invalidInput(`${path} must be a string of ${String(min)}..${String(max)} characters after trimming`);
  }
  return trimmed;
}
function boundedInteger(value, path, min, max) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw invalidInput(`${path} must be an integer between ${String(min)} and ${String(max)}`);
  }
  return value;
}
function invalidInput(message) {
  return new TaoluMimicError("INVALID_INPUT", `invalid cohort definition: ${message}`);
}
function compareCohortCodes(left, right) {
  return left.system.localeCompare(right.system) || left.code.localeCompare(right.code) || left.version.localeCompare(right.version) || left.label.localeCompare(right.label);
}
function requiredSourceFields(definition) {
  const confirmed = parseCohortDefinitionInput(definition);
  const fields = [];
  if (confirmed.basePopulation === "icu") {
    fields.push({ schema: "mimiciv_icu", table: "icustays", column: null }, { schema: "mimiciv_icu", table: "icustays", column: "intime" }, { schema: "mimiciv_icu", table: "icustays", column: "outtime" });
  } else {
    fields.push({ schema: "mimiciv_hosp", table: "admissions", column: null }, { schema: "mimiciv_hosp", table: "admissions", column: "admittime" }, { schema: "mimiciv_hosp", table: "admissions", column: "dischtime" });
  }
  for (const criterion of confirmed.criteria) {
    switch (criterion.kind) {
      case "diagnosis":
      case "comorbidity":
        fields.push({ schema: "mimiciv_hosp", table: "diagnoses_icd", column: "icd_code" }, { schema: "mimiciv_hosp", table: "diagnoses_icd", column: "icd_version" });
        break;
      case "procedure":
        fields.push({ schema: "mimiciv_hosp", table: "procedures_icd", column: "icd_code" }, { schema: "mimiciv_hosp", table: "procedures_icd", column: "icd_version" });
        break;
      case "age":
        fields.push({ schema: "mimiciv_hosp", table: "patients", column: "anchor_age" });
        break;
      case "first_admission":
        break;
      case "min_admission_hours":
        break;
    }
  }
  const deduped = new Map();
  for (const field of fields) {
    const key = `${field.schema}.${field.table}.${field.column ?? ""}`;
    if (!deduped.has(key)) deduped.set(key, field);
  }
  if (deduped.size > MAX_AVAILABILITY_FIELDS) {
    throw new TaoluMimicError("INVALID_RESULT", `the definition requires ${String(deduped.size)} source fields, above the probe bound of ${String(MAX_AVAILABILITY_FIELDS)}`);
  }
  return [...deduped.values()];
}
function buildFieldAvailabilityProbes(fields) {
  return fields.map((field) => {
    if (field.column === null) {
      return { field, text: "SELECT (to_regclass($1) IS NOT NULL) AS present", values: [`${field.schema}.${field.table}`] };
    }
    return { field, text: "SELECT COUNT(*)::bigint AS present FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2 AND column_name = $3", values: [field.schema, field.table, field.column] };
  });
}
function decodeFieldAvailability(probe, rows) {
  if (!Array.isArray(rows) || rows.length !== 1) throw invalidResult(probe);
  const row = rows[0];
  if (row === null || typeof row !== "object" || Array.isArray(row)) throw invalidResult(probe);
  const record = row;
  if (Object.keys(record).length !== 1 || !("present" in record)) throw invalidResult(probe);
  const present = decodePresentFlag(record.present);
  if (present === void 0) throw invalidResult(probe);
  return { schema: probe.field.schema, table: probe.field.table, column: probe.field.column, available: present };
}
function decodePresentFlag(value) {
  if (value === true || value === "t" || value === "true" || value === 1 || value === "1") return true;
  if (value === false || value === "f" || value === "false" || value === 0 || value === "0") return false;
  return void 0;
}
function invalidResult(probe) {
  return new TaoluMimicError("INVALID_RESULT", `availability probe for ${probe.field.schema}.${probe.field.table} returned an unreadable answer`);
}
function unexecutedFunnelSteps(identities) {
  return identities.map((identity) => ({ criterionId: identity.criterionId, label: identity.label, executed: false }));
}
function aggregateFunnelRows(identities, rows) {
  if (!Array.isArray(rows) || rows.length !== identities.length) throw invalidResult2();
  const counts = new Map();
  for (const row of rows) {
    if (!isExactAggregateRow(row)) throw invalidResult2();
    const index = aggregateInteger(row.step_index);
    const count = aggregateInteger(row.cohort_count);
    if (index === void 0 || count === void 0 || index < 0 || index >= identities.length || counts.has(index)) {
      throw invalidResult2();
    }
    counts.set(index, count);
  }
  return identities.map((identity, index) => {
    const count = counts.get(index);
    const priorCount = index === 0 ? void 0 : counts.get(index - 1);
    if (count === void 0) throw invalidResult2();
    if (priorCount !== void 0 && count > priorCount) throw invalidResult2();
    return { criterionId: identity.criterionId, label: identity.label, executed: true, count, excluded: priorCount === void 0 ? 0 : priorCount - count };
  });
}
function parseMimicCohortCountResult(definition, value) {
  const confirmedDefinition = parseCohortDefinitionInput(definition);
  const result = exactObject2(value, ["source", "observedAt", "funnel", "finalCount", "definitionHash"]);
  const source = exactObject2(result.source, ["id", "locator", "version"]);
  const rawFunnel = result.funnel;
  if (!isNonEmptyText(source.id) || !isNonEmptyText(source.locator) || !isNonEmptyText(source.version) || !isTimestamp(result.observedAt) || typeof result.finalCount !== "number" || !Number.isSafeInteger(result.finalCount) || result.finalCount < 0 || typeof result.definitionHash !== "string" || result.definitionHash.length === 0 || !Array.isArray(rawFunnel)) {
    throw invalidResult2();
  }
  const expectedSteps = [{ criterionId: "base_population", label: confirmedDefinition.basePopulation === "icu" ? "ICU population" : "Hospital population" }, ...confirmedDefinition.criteria.map((criterion) => ({ criterionId: criterion.id, label: "label" in criterion ? criterion.label : criterion.kind }))];
  if (rawFunnel.length !== expectedSteps.length) throw invalidResult2();
  const funnelRows = rawFunnel;
  const funnel = funnelRows.map((rawStep, index) => {
    const expected = expectedSteps[index];
    const previous = index === 0 ? void 0 : funnelRows[index - 1];
    if (!isExecutedStepObject(rawStep) || expected === void 0 || rawStep.criterionId !== expected.criterionId || rawStep.label !== expected.label || !isAggregateCount(rawStep.count) || !isAggregateCount(rawStep.excluded) || (previous === void 0 ? rawStep.excluded !== 0 : rawStep.count > previousCount(previous) || rawStep.excluded !== previousCount(previous) - rawStep.count)) {
      throw invalidResult2();
    }
    return { criterionId: rawStep.criterionId, label: rawStep.label, executed: true, count: rawStep.count, excluded: rawStep.excluded };
  });
  if (funnel.at(-1)?.count !== result.finalCount) throw invalidResult2();
  return { source: { id: source.id, locator: source.locator, version: source.version }, observedAt: result.observedAt, funnel, finalCount: result.finalCount, definitionHash: result.definitionHash };
}
function previousCount(previous) {
  if (!isExecutedStepObject(previous)) throw invalidResult2();
  return previous.count;
}
var EXECUTED_STEP_KEYS = ["criterionId", "label", "executed", "count", "excluded"];
function isExecutedStepObject(value) {
  const record = isExactObject(value, EXECUTED_STEP_KEYS);
  return record !== void 0 && record.executed === true;
}
function isExactObject(value, keys) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return void 0;
  const record = value;
  const actualKeys = Object.keys(record);
  if (actualKeys.length !== keys.length || actualKeys.some((key) => !keys.includes(key))) return void 0;
  return record;
}
function exactObject2(value, keys) {
  const record = isExactObject(value, keys);
  if (record === void 0) throw invalidResult2();
  return record;
}
function isExactAggregateRow(value) {
  const record = isExactObject(value, ["step_index", "cohort_count"]);
  return record !== void 0;
}
function isNonEmptyText(value) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 2e3;
}
function isTimestamp(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/u.test(value) && Number.isFinite(Date.parse(value));
}
function isAggregateCount(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
function aggregateInteger(value) {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value >= 0 ? value : void 0;
  }
  if (typeof value !== "string" || !/^\d+$/u.test(value)) return void 0;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : void 0;
}
function invalidResult2() {
  return new TaoluMimicError("INVALID_RESULT", "MIMIC cohort count returned an invalid aggregate result");
}
var MIMIC_ICD_TABLES = { diagnosis: "mimiciv_hosp.diagnoses_icd", comorbidity: "mimiciv_hosp.diagnoses_icd", procedure: "mimiciv_hosp.procedures_icd" };
function resolveMimicIcdCode(code) {
  if (!/^[A-Za-z0-9.]+$/u.test(code.code)) {
    throw invalidDefinition();
  }
  const normalizedCode = code.code.replaceAll(".", "").toUpperCase();
  if (normalizedCode.length === 0 || normalizedCode.length > 16) {
    throw invalidDefinition();
  }
  return { system: code.system, databaseVersion: code.system === "icd9" ? 9 : 10, code: normalizedCode, sourceVersion: code.version };
}
function buildMimicCohortCountQuery(value) {
  const plan = buildCohortQueryPlan(value);
  const countRows = plan.funnelSteps.map((_, index) => `SELECT ${String(index)}::integer AS step_index, COUNT(DISTINCT subject_id)::bigint AS cohort_count
FROM step_${String(index)}`);
  return { text: `WITH
${plan.ctes.join(",\n")}
${countRows.join("\nUNION ALL\n")}
ORDER BY step_index`, values: plan.values, definitionHash: plan.definitionHash, funnelSteps: plan.funnelSteps };
}
function buildCohortQueryPlan(value) {
  const definition = parseCohortDefinitionInput(value);
  const parameters = new SqlParameterBuilder();
  const funnelSteps = [{ criterionId: "base_population", label: definition.basePopulation === "icu" ? "ICU population" : "Hospital population" }, ...definition.criteria.map((criterion) => ({ criterionId: criterion.id, label: "label" in criterion ? criterion.label : criterion.kind }))];
  const ctes = [`base_population AS (
${basePopulationSql(definition.basePopulation)}
)`, "step_0 AS (SELECT * FROM base_population)"];
  let previousStep = "step_0";
  for (let index = 0; index < definition.criteria.length; index += 1) {
    const criterion = definition.criteria[index];
    if (criterion === void 0) throw invalidDefinition();
    const nextStep = `step_${String(index + 1)}`;
    const predicate = criterionPredicate(criterion, parameters, definition.basePopulation);
    ctes.push(`${nextStep} AS (
  SELECT *
  FROM ${previousStep} AS bp
  WHERE ${predicate}
)`);
    previousStep = nextStep;
  }
  return { ctes, values: parameters.values(), definitionHash: cohortDefinitionHash(definition), funnelSteps };
}
function basePopulationSql(basePopulation) {
  if (basePopulation === "icu") {
    return ["  SELECT i.subject_id, i.hadm_id, i.stay_id,", "    i.intime AS index_time, i.outtime AS end_time", "  FROM mimiciv_icu.icustays AS i"].join("\n");
  }
  return ["  SELECT a.subject_id, a.hadm_id, NULL::bigint AS stay_id,", "    a.admittime AS index_time, a.dischtime AS end_time", "  FROM mimiciv_hosp.admissions AS a"].join("\n");
}
function criterionPredicate(criterion, parameters, basePopulation) {
  switch (criterion.kind) {
    case "diagnosis":
    case "comorbidity":
    case "procedure":
      return codedCriterionPredicate(criterion, parameters);
    case "age": {
      const min = parameters.add(criterion.min);
      const max = parameters.add(criterion.max);
      return ["EXISTS (", "  SELECT 1 FROM mimiciv_hosp.patients AS p", "  WHERE p.subject_id = bp.subject_id", `    AND p.anchor_age BETWEEN ${min} AND ${max}`, ")"].join("\n");
    }
    case "first_admission":
      return criterion.value ? firstAdmissionPredicate(basePopulation) : `NOT (${firstAdmissionPredicate(basePopulation)})`;
    case "min_admission_hours": {
      const hours = parameters.add(criterion.hours);
      return `bp.end_time IS NOT NULL AND EXTRACT(EPOCH FROM (bp.end_time - bp.index_time)) / 3600.0 >= ${hours}`;
    }
  }
}
function codedCriterionPredicate(criterion, parameters) {
  const table = MIMIC_ICD_TABLES[criterion.kind];
  const groups = new Map();
  for (const code of criterion.codes) {
    const resolved = resolveMimicIcdCode(code);
    const codes = groups.get(resolved.databaseVersion) ?? [];
    codes.push(resolved.code);
    groups.set(resolved.databaseVersion, codes);
  }
  if (groups.size === 0) throw invalidDefinition();
  const codePredicates = [...groups.entries()].sort(([left], [right]) => left - right).map(([databaseVersion, codes]) => {
    const parameter = parameters.add([...new Set(codes)].sort());
    return `(source_code.icd_version = ${String(databaseVersion)} AND source_code.icd_code = ANY(${parameter}::text[]))`;
  });
  const matches = codePredicates.length === 1 ? codePredicates[0] : `(${codePredicates.join(" OR ")})`;
  const membership = ["EXISTS (", `  SELECT 1 FROM ${table} AS source_code`, "  WHERE source_code.subject_id = bp.subject_id", "    AND source_code.hadm_id = bp.hadm_id", `    AND ${matches}`, ")"].join("\n");
  return criterion.mode === "include" ? membership : `NOT (${membership})`;
}
function firstAdmissionPredicate(basePopulation) {
  if (basePopulation === "icu") {
    return ["NOT EXISTS (", "  SELECT 1 FROM mimiciv_icu.icustays AS prior_stay", "  WHERE prior_stay.subject_id = bp.subject_id", "    AND (prior_stay.intime < bp.index_time", "      OR (prior_stay.intime = bp.index_time AND prior_stay.stay_id < bp.stay_id))", ")"].join("\n");
  }
  return ["NOT EXISTS (", "  SELECT 1 FROM mimiciv_hosp.admissions AS prior_admission", "  WHERE prior_admission.subject_id = bp.subject_id", "    AND (prior_admission.admittime < bp.index_time", "      OR (prior_admission.admittime = bp.index_time AND prior_admission.hadm_id < bp.hadm_id))", ")"].join("\n");
}
var SqlParameterBuilder = class {
  entries = [];
  add(value) {
    this.entries.push(value);
    return `$${String(this.entries.length)}`;
  }
  values() {
    return Object.freeze([...this.entries]);
  }
};
function invalidDefinition() {
  return new TaoluMimicError("INVALID_INPUT", "cohort definition cannot be converted into a safe query");
}
import { createHash as createHash2, createHmac, pbkdf2Sync, randomBytes } from "node:crypto";
import { connect as netConnect } from "node:net";
import { connect as tlsConnect } from "node:tls";
function readMimicConnectionConfig(env, prefix, settings) {
  const host = requiredEnv(env, `${prefix}_HOST`);
  const user = requiredEnv(env, `${prefix}_USER`);
  const password = requiredEnv(env, `${prefix}_PASSWORD`);
  const database = requiredEnv(env, `${prefix}_DATABASE`);
  const portRaw = requiredEnv(env, `${prefix}_PORT`);
  if (!/^\d+$/u.test(portRaw)) throw configurationError(`${prefix}_PORT must be a decimal port number`);
  const port = Number(portRaw);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw configurationError(`${prefix}_PORT must be between 1 and 65535`);
  }
  return { host, port, user, password, database, sslMode: settings.sslMode, connectTimeoutMs: settings.connectTimeoutMs, statementTimeoutMs: settings.statementTimeoutMs };
}
function requiredEnv(env, name) {
  const value = env[name]?.trim();
  if (value === void 0 || value === "") throw configurationError(`environment variable ${name} is required`);
  return value;
}
var SCRAM_MECHANISM = "SCRAM-SHA-256";
var MAX_MESSAGE_BYTES = 32 * 1024 * 1024;
var MAX_SCRAM_ITERATIONS = 32768;
var PROTOCOL_VERSION = 196608;
var SSL_REQUEST_CODE = 80877103;
var BackendMessageReader = class {
  buffer = Buffer.alloc(0);
  push(chunk) {
    this.buffer = this.buffer.length === 0 ? Buffer.from(chunk) : Buffer.concat([this.buffer, chunk]);
  }
  next() {
    if (this.buffer.length < 5) return void 0;
    const length = this.buffer.readUInt32BE(1);
    if (length < 4 || length > MAX_MESSAGE_BYTES) {
      throw new TaoluMimicError("SOURCE_UNAVAILABLE", "the PostgreSQL source sent an unreadable message length");
    }
    if (this.buffer.length < length + 1) return void 0;
    const typeByte = this.buffer.at(0);
    if (typeByte === void 0) return void 0;
    const type = String.fromCharCode(typeByte);
    const payload = Buffer.from(this.buffer.subarray(5, length + 1));
    this.buffer = Buffer.from(this.buffer.subarray(length + 1));
    return { type, payload };
  }
  get hasPending() {
    return this.buffer.length > 0;
  }
};
function encodeStartupMessage(user, database) {
  const parameters = [["user", user], ["database", database], ["application_name", "taolu-mimic-readonly"], ["options", "-c default_transaction_read_only=on"]];
  const body = [Buffer.from(UInt32BEBytes(PROTOCOL_VERSION))];
  for (const [name, value] of parameters) {
    body.push(cstring(name), cstring(value));
  }
  body.push(Buffer.from([0]));
  return frameWithoutType(body);
}
function encodeSslRequest() {
  return frameWithoutType([Buffer.from(UInt32BEBytes(SSL_REQUEST_CODE))]);
}
function computeMd5PasswordResponse(password, user, salt) {
  const inner = createHash2("md5").update(`${password}${user}`, "utf8").digest("hex");
  return `md5${createHash2("md5").update(Buffer.concat([Buffer.from(inner, "utf8"), salt])).digest("hex")}`;
}
function createScramClientFirst() {
  const nonce = randomBytes(18).toString("base64");
  return { message: `n,,n=,r=${nonce}`, nonce };
}
function computeScramClientFinal(clientFirstBare, serverFirst, clientNonce, password, salt, iterations) {
  const serverNonce = readScramField(serverFirst, "r");
  if (!serverNonce.startsWith(clientNonce)) {
    throw configurationError("the SCRAM server nonce does not extend the client nonce");
  }
  if (iterations < 1 || iterations > MAX_SCRAM_ITERATIONS) {
    throw configurationError(`the SCRAM iteration count is outside 1..${String(MAX_SCRAM_ITERATIONS)}`);
  }
  const saltedPassword = pbkdf2Sync(Buffer.from(password, "utf8"), salt, iterations, 32, "sha256");
  const clientKey = createHmac("sha256", saltedPassword).update("Client Key").digest();
  const storedKey = createHash2("sha256").update(clientKey).digest();
  const clientFinalWithoutProof = `c=biws,r=${serverNonce}`;
  const authMessage = `${clientFirstBare},${serverFirst},${clientFinalWithoutProof}`;
  const clientSignature = createHmac("sha256", storedKey).update(authMessage).digest();
  const clientProofBytes = [...clientKey].map((byte, index) => byte ^ ([...clientSignature][index] ?? 0));
  const clientProof = Buffer.from(clientProofBytes);
  const serverKey = createHmac("sha256", saltedPassword).update("Server Key").digest();
  const expectedServerSignature = createHmac("sha256", serverKey).update(authMessage).digest();
  return { message: `${clientFinalWithoutProof},p=${clientProof.toString("base64")}`, expectedServerSignature };
}
function verifyScramServerFinal(serverFinal, expectedServerSignature) {
  if (!serverFinal.startsWith("v=") || !Buffer.from(serverFinal.slice(2), "base64").equals(expectedServerSignature)) {
    throw configurationError("the SCRAM server signature does not match");
  }
}
function parseErrorResponse(payload) {
  const fields = new Map();
  let offset = 0;
  while (offset < payload.length) {
    const byte = payload.at(offset);
    if (byte === void 0 || byte === 0) break;
    const fieldCode = String.fromCharCode(byte);
    offset += 1;
    const end = payload.indexOf(0, offset);
    if (end < 0) break;
    fields.set(fieldCode, payload.subarray(offset, end).toString("utf8"));
    offset = end + 1;
  }
  return { severity: fields.get("S") ?? "", code: fields.get("C") ?? "", message: fields.get("M") ?? "" };
}
var MimicReadonlyPgClient = class {
  config;
  deps;
  socket;
  reader = new BackendMessageReader();
  failure;
  dead = false;
  activityWaiters = [];
  constructor(config, deps = {}) {
    this.config = config;
    this.deps = deps;
  }
  async connect(signal) {
    this.checkAlive();
    await this.withConnectTimeout(signal, async () => {
      const socket = await this.openRawSocket();
      socket.on("error", (error) => {
        this.recordFailure(this.mapTransportError(error));
      });
      socket.on("close", () => {
        this.recordFailure(sourceUnavailable("the PostgreSQL connection closed"));
      });
      this.socket = socket;
      try {
        if (this.config.sslMode === "require") {
          const secure = await this.negotiateTls(signal, socket);
          this.socket = secure;
          this.pumpSocket(secure);
        } else {
          this.pumpSocket(socket);
        }
        await this.authenticate(signal);
      } catch (error) {
        await this.close();
        throw error;
      }
    });
  }
  async query(text, values, signal) {
    this.checkAlive();
    if (signal.aborted) throw mimicAbortError();
    const socket = this.socket;
    if (socket === void 0) throw sourceUnavailable("the PostgreSQL client is not connected");
    this.reader = new BackendMessageReader();
    let fieldNames = [];
    const rows = [];
    let failure;
    socket.write(Buffer.concat([encodeParseMessage(text), encodeBindMessage(values), encodeDescribePortalMessage(), encodeExecuteMessage(), encodeSyncMessage()]));
    for (; ; ) {
      const message = await this.nextMessage(signal);
      switch (message.type) {
        case "T":
          fieldNames = decodeRowDescription(message.payload);
          break;
        case "D":
          rows.push(decodeDataRow(fieldNames, message.payload));
          break;
        case "E":
          failure = message;
          break;
        case "C":
        case "1":
        case "2":
        case "n":
        case "S":
        case "N":
        case "K":
          break;
        case "s":
          throw sourceUnavailable("the PostgreSQL statement suspended, which this client does not paginate");
        case "G":
        case "H":
        case "W":
          throw sourceUnavailable("the PostgreSQL statement requested copy mode, which this client does not support");
        case "Z":
          if (failure !== void 0) throw this.queryError(failure);
          return rows;
        default:
          throw sourceUnavailable(`the PostgreSQL source sent unexpected message type ${JSON.stringify(message.type)}`);
      }
    }
  }
  close() {
    this.dead = true;
    this.failure = void 0;
    this.socket?.destroy();
    this.socket = void 0;
    this.wakeWaiters();
    return Promise.resolve();
  }
  async openRawSocket() {
    if (this.deps.openSocket !== void 0) {
      const socket = await this.deps.openSocket(this.config);
      if (this.dead) {
        socket.destroy();
        throw this.failure ?? sourceUnavailable("the PostgreSQL connection was abandoned");
      }
      return socket;
    }
    return await new Promise((resolve, reject) => {
      const socket = netConnect({ host: this.config.host, port: this.config.port });
      socket.once("connect", () => {
        resolve(socket);
      });
      socket.once("error", (error) => {
        reject(this.mapTransportError(error));
      });
    });
  }
  async negotiateTls(signal, plainSocket) {
    plainSocket.write(encodeSslRequest());
    const reply = await this.readPlainBytes(signal, plainSocket);
    if (reply.length < 1 || reply[0] !== 83) {
      throw configurationError("the PostgreSQL source refused SSL, which this deployment requires");
    }
    const upgrade = this.deps.upgradeTls ?? (async (socket, cfg) => await new Promise((resolve, reject) => {
      const secure = tlsConnect({ socket, servername: cfg.host, rejectUnauthorized: false }, () => {
        resolve(secure);
      });
      secure.once("error", reject);
    }));
    return await upgrade(plainSocket, this.config);
  }
  readPlainBytes(signal, socket) {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (bytes) => {
        if (settled) return;
        settled = true;
        socket.off("data", onData);
        socket.off("close", onClose);
        signal.removeEventListener("abort", onAbort);
        resolve(bytes);
      };
      const onData = (data) => {
        finish(data);
      };
      const onClose = () => {
        finish(Buffer.alloc(0));
      };
      const onAbort = () => {
        finish(Buffer.alloc(0));
      };
      socket.once("data", onData);
      socket.once("close", onClose);
      if (signal.aborted) {
        finish(Buffer.alloc(0));
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });
    });
  }
  pumpSocket(socket) {
    socket.on("data", (chunk) => {
      this.reader.push(chunk);
      this.wakeWaiters();
    });
    socket.on("error", (error) => {
      this.recordFailure(this.mapTransportError(error));
      this.wakeWaiters();
    });
    socket.on("close", () => {
      this.recordFailure(sourceUnavailable("the PostgreSQL connection closed"));
      this.wakeWaiters();
    });
  }
  async authenticate(signal) {
    const socket = this.socket;
    if (socket === void 0) throw sourceUnavailable("the PostgreSQL client is not connected");
    socket.write(encodeStartupMessage(this.config.user, this.config.database));
    for (; ; ) {
      const message = await this.nextMessage(signal);
      if (message.type === "E") throw this.authError(message);
      if (message.type === "Z") {
        throw configurationError("the PostgreSQL source accepted the session without authentication");
      }
      if (message.type !== "R") continue;
      const code = message.payload.length >= 4 ? message.payload.readUInt32BE(0) : void 0;
      if (code === 0) {
        await this.awaitReady(signal);
        return;
      }
      if (code === 3) {
        socket.write(passwordMessage(this.config.password));
        continue;
      }
      if (code === 5) {
        const salt = message.payload.subarray(4, 8);
        if (salt.length !== 4) throw configurationError("the MD5 authentication challenge is malformed");
        socket.write(passwordMessage(computeMd5PasswordResponse(this.config.password, this.config.user, salt)));
        continue;
      }
      if (code === 10) {
        await this.authenticateScram(signal, socket, message.payload);
        continue;
      }
      throw configurationError(`the PostgreSQL source requested unsupported authentication code ${String(code)}`);
    }
  }
  async authenticateScram(signal, socket, authPayload) {
    const mechanismsPayload = authPayload.subarray(4);
    const mechanisms = [];
    let offset = 0;
    while (offset < mechanismsPayload.length) {
      const end = mechanismsPayload.indexOf(0, offset);
      if (end < 0) throw configurationError("the SCRAM mechanism list is malformed");
      const name = mechanismsPayload.subarray(offset, end).toString("utf8");
      if (name !== "") mechanisms.push(name);
      offset = end + 1;
    }
    if (!mechanisms.includes(SCRAM_MECHANISM)) {
      throw configurationError("the PostgreSQL source offers no SCRAM-SHA-256 authentication");
    }
    const clientFirst = createScramClientFirst();
    socket.write(saslInitialResponseMessage(SCRAM_MECHANISM, clientFirst.message));
    const continueMessage = await this.nextMessage(signal);
    if (continueMessage.type === "E") throw this.authError(continueMessage);
    if (continueMessage.type !== "R" || continueMessage.payload.length < 4 || continueMessage.payload.readUInt32BE(0) !== 11) {
      throw configurationError("the SCRAM exchange did not continue as expected");
    }
    const serverFirst = continueMessage.payload.subarray(4).toString("utf8");
    const clientFinal = computeScramClientFinal(clientFirst.message.slice(3), serverFirst, clientFirst.nonce, this.config.password, Buffer.from(readScramField(serverFirst, "s"), "base64"), Number(readScramField(serverFirst, "i")));
    socket.write(saslResponseMessage(clientFinal.message));
    const serverFinalMessage = await this.nextMessage(signal);
    if (serverFinalMessage.type === "E") throw this.authError(serverFinalMessage);
    if (serverFinalMessage.type !== "R" || serverFinalMessage.payload.length < 4 || serverFinalMessage.payload.readUInt32BE(0) !== 12) {
      throw configurationError("the SCRAM exchange did not finish as expected");
    }
    verifyScramServerFinal(serverFinalMessage.payload.subarray(4).toString("utf8"), clientFinal.expectedServerSignature);
  }
  async awaitReady(signal) {
    for (; ; ) {
      const message = await this.nextMessage(signal);
      if (message.type === "Z") return;
      if (message.type === "E") throw this.authError(message);
    }
  }
  async nextMessage(signal) {
    for (; ; ) {
      const message = this.reader.next();
      if (message !== void 0) return message;
      if (signal.aborted) {
        await this.close();
        throw mimicAbortError();
      }
      if (this.failure !== void 0) {
        const failure = this.failure;
        this.failure = void 0;
        await this.close();
        throw failure;
      }
      const socket = this.socket;
      if (socket === void 0 || this.dead) {
        throw sourceUnavailable("the PostgreSQL connection closed before the statement finished");
      }
      await this.waitForActivity(signal);
    }
  }
  waitForActivity(signal) {
    return new Promise((resolve) => {
      const wake = () => {
        signal.removeEventListener("abort", onAbort);
        resolve();
      };
      const onAbort = () => {
        wake();
      };
      signal.addEventListener("abort", onAbort, { once: true });
      this.activityWaiters.push(wake);
    });
  }
  wakeWaiters() {
    const current = this.activityWaiters;
    this.activityWaiters = [];
    for (const wake of current) wake();
  }
  async withConnectTimeout(signal, body) {
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        void this.close();
        reject(new TaoluMimicError("SOURCE_UNAVAILABLE", "the PostgreSQL connection attempt timed out"));
      }, this.config.connectTimeoutMs);
    });
    try {
      return await Promise.race([body(), timeout]);
    } finally {
      if (timer !== void 0) clearTimeout(timer);
      if (signal.aborted) await this.close();
    }
  }
  recordFailure(error) {
    if (!this.dead && this.failure === void 0) this.failure = error;
  }
  mapTransportError(error) {
    return sourceUnavailable(`the PostgreSQL connection failed: ${error.message}`);
  }
  queryError(message) {
    const parsed = parseErrorResponse(message.payload);
    if (parsed.code === "57014") {
      return new TaoluMimicError("TIMEOUT", "the MIMIC statement timed out before completion");
    }
    return new TaoluMimicError("SOURCE_UNAVAILABLE", `the MIMIC statement failed (${parsed.code}): ${parsed.message}`);
  }
  authError(message) {
    const parsed = parseErrorResponse(message.payload);
    if (parsed.code === "28P01" || parsed.code === "28000") {
      return configurationError(`the PostgreSQL source rejected the credentials (${parsed.code})`);
    }
    return new TaoluMimicError("SOURCE_UNAVAILABLE", `the PostgreSQL source rejected the session (${parsed.code}): ${parsed.message}`);
  }
  checkAlive() {
    if (this.dead) throw sourceUnavailable("the PostgreSQL client is closed");
  }
};
function readScramField(serverFirst, key) {
  for (const part of serverFirst.split(",")) {
    const equals = part.indexOf("=");
    if (equals > 0 && part.slice(0, equals) === key) return part.slice(equals + 1);
  }
  throw configurationError(`the SCRAM server-first message is missing ${key}`);
}
function passwordMessage(password) {
  return frame("p", [cstring(password)]);
}
function saslInitialResponseMessage(mechanism, clientFirst) {
  const clientFirstBytes = Buffer.from(clientFirst, "utf8");
  const body = [cstring(mechanism), Buffer.from(UInt32BEBytes(clientFirstBytes.length)), clientFirstBytes];
  return frame("p", body);
}
function saslResponseMessage(response) {
  return frame("p", [Buffer.from(response, "utf8")]);
}
function encodeParseMessage(text) {
  return frame("P", [cstring(""), cstring(text), Buffer.from([0, 0])]);
}
function encodeBindMessage(values) {
  const parts = [cstring(""), cstring("")];
  parts.push(Buffer.from([0, 1, 0, 0]));
  const count = Buffer.alloc(2);
  count.writeUInt16BE(values.length);
  parts.push(count);
  for (const value of values) {
    if (value === null || value === void 0) {
      parts.push(Buffer.from([255, 255, 255, 255]));
      continue;
    }
    const bytes = Buffer.from(bindValueText(value), "utf8");
    const length = Buffer.alloc(4);
    length.writeInt32BE(bytes.length);
    parts.push(length, bytes);
  }
  parts.push(Buffer.from([0, 1, 0, 0]));
  return frame("B", parts);
}
function bindValueText(value) {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") return String(value);
  if (Array.isArray(value)) return toPgTextArray(value);
  return JSON.stringify(value);
}
function toPgTextArray(values) {
  const items = values.map((item) => {
    if (item === null || item === void 0) return "NULL";
    const text = bindValueText(item);
    return `"${text.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
  });
  return `{${items.join(",")}}`;
}
function encodeDescribePortalMessage() {
  return frame("D", [Buffer.from("P", "latin1"), cstring("")]);
}
function encodeExecuteMessage() {
  return frame("E", [cstring(""), Buffer.from([0, 0, 0, 0])]);
}
function encodeSyncMessage() {
  return frame("S", []);
}
function decodeRowDescription(payload) {
  if (payload.length < 2) throw sourceUnavailable("the RowDescription message is malformed");
  const count = payload.readUInt16BE(0);
  const names = [];
  let offset = 2;
  for (let index = 0; index < count; index += 1) {
    const end = payload.indexOf(0, offset);
    if (end < 0) throw sourceUnavailable("the RowDescription message is malformed");
    names.push(payload.subarray(offset, end).toString("utf8"));
    offset = end + 1 + 18;
  }
  return names;
}
function decodeDataRow(names, payload) {
  if (payload.length < 2) throw sourceUnavailable("the DataRow message is malformed");
  const columnCount = payload.readUInt16BE(0);
  if (columnCount !== names.length) {
    throw sourceUnavailable("the PostgreSQL row arity does not match its row description");
  }
  const record = {};
  let offset = 2;
  for (let index = 0; index < columnCount; index += 1) {
    const name = names.at(index);
    if (name === void 0) throw sourceUnavailable("the PostgreSQL row column has no declared name");
    const length = payload.readInt32BE(offset);
    offset += 4;
    if (length < 0) {
      record[name] = null;
      continue;
    }
    record[name] = payload.subarray(offset, offset + length).toString("utf8");
    offset += length;
  }
  return record;
}
function cstring(value) {
  return Buffer.from(`${value}\0`, "utf8");
}
function UInt32BEBytes(value) {
  return [value >>> 24 & 255, value >>> 16 & 255, value >>> 8 & 255, value & 255];
}
function frame(type, bodyParts) {
  const bodyLength = bodyParts.reduce((total, part) => total + part.length, 0);
  const header = Buffer.alloc(5);
  header.write(type, 0, "ascii");
  header.writeUInt32BE(bodyLength + 4, 1);
  return Buffer.concat([header, ...bodyParts]);
}
function frameWithoutType(bodyParts) {
  const bodyLength = bodyParts.reduce((total, part) => total + part.length, 0);
  const header = Buffer.alloc(4);
  header.writeUInt32BE(bodyLength + 4, 0);
  return Buffer.concat([header, ...bodyParts]);
}
function sourceUnavailable(message) {
  return new TaoluMimicError("SOURCE_UNAVAILABLE", message);
}
function configurationError(message) {
  return new TaoluMimicError("CONFIGURATION", `MIMIC database configuration is unusable: ${message}`);
}
import { z } from "zod";
var WIRE_BOUNDS = { cohortId: 128, criterionId: 128, criterionLabel: 500, sourceField: SOURCE_FIELD_MAX_CHARS, resultLine: 2e3, funnelSteps: MAX_CRITERIA_COUNT + 1, limitations: 8, timestamp: 64, errorCode: 64, errorMessage: 2048, pendingCallIds: 32 };
var sourceSnapshotSchema = z.object({ id: z.string().max(WIRE_BOUNDS.sourceField), locator: z.string().max(WIRE_BOUNDS.sourceField), version: z.string().max(WIRE_BOUNDS.sourceField) }).strict();
var funnelStepSchema = z.discriminatedUnion("executed", [z.object({ criterionId: z.string().max(WIRE_BOUNDS.criterionId), label: z.string().max(WIRE_BOUNDS.criterionLabel), executed: z.literal(true), count: z.number().int().nonnegative(), excluded: z.number().int().nonnegative() }).strict(), z.object({ criterionId: z.string().max(WIRE_BOUNDS.criterionId), label: z.string().max(WIRE_BOUNDS.criterionLabel), executed: z.literal(false) }).strict()]);
var mimicStatusSchema = z.enum(["observed", "incomplete_source"]);
var verdictSchema = z.enum(["met", "not_met", "unable_to_determine"]);
var thresholdSchema = z.object({ operator: z.literal("gt"), value: z.literal(MIMIC_COHORT_COUNT_THRESHOLD) }).strict();
var mimicMetaSchema = z.object({ status: mimicStatusSchema, metaVersion: z.literal(TAOLU_MIMIC_META_VERSION), tool: z.literal(TAOLU_MIMIC_TOOL_NAME), cohortId: z.string().min(1).max(WIRE_BOUNDS.cohortId), basePopulation: z.enum(["icu", "hospital"]), conclusion: z.string().min(1).max(WIRE_BOUNDS.resultLine), source: sourceSnapshotSchema, observedAt: z.string().min(1).max(WIRE_BOUNDS.timestamp), funnel: z.array(funnelStepSchema).min(1).max(WIRE_BOUNDS.funnelSteps), finalCount: z.number().int().nonnegative().optional(), verdict: verdictSchema, threshold: thresholdSchema, limitations: z.array(z.string().min(1).max(WIRE_BOUNDS.resultLine)).min(1).max(WIRE_BOUNDS.limitations) }).strict();
var durableStatusSchema = z.enum(["completed", "unavailable", "legacy", "failed", "cancelled", "running"]);
var presentedStatusSchema = z.enum(["completed", "unavailable", "legacy", "failed", "cancelled", "running", "interrupted"]);
var runSchema = z.object({ callId: z.string().max(WIRE_BOUNDS.cohortId), input: z.object({ cohortId: z.string().max(WIRE_BOUNDS.cohortId), basePopulation: z.string().max(WIRE_BOUNDS.cohortId), criteriaCount: z.number().int().nonnegative().max(MAX_CRITERIA_COUNT) }).strict(), status: durableStatusSchema, startedAt: z.number(), completedAt: z.number().optional(), result: mimicMetaSchema.optional(), error: z.object({ name: z.string().max(WIRE_BOUNDS.errorCode).optional(), code: z.string().max(WIRE_BOUNDS.errorCode), message: z.string().max(WIRE_BOUNDS.errorMessage) }).strict().optional() }).strict();
var presentedRunSchema = runSchema.extend({ status: presentedStatusSchema });
var projectionSchema = z.object({ tool: z.literal(TAOLU_MIMIC_TOOL_NAME), metaVersion: z.literal(TAOLU_MIMIC_META_VERSION), latest: presentedRunSchema.nullable(), pending: z.number().int().nonnegative().max(WIRE_BOUNDS.pendingCallIds), settled: z.number().int().nonnegative() }).strict();
var projectionStateSchema = z.object({ latest: runSchema.nullable(), pendingCallIds: z.array(z.string().max(WIRE_BOUNDS.cohortId)).max(WIRE_BOUNDS.pendingCallIds), settled: z.number().int().nonnegative() }).strict();
async function runFeasibility(args, deps, signal) {
  if (signal.aborted) throw mimicAbortError();
  const definition = parseCohortDefinitionInput({ id: args.cohortId, basePopulation: args.basePopulation, criteria: args.criteria });
  if ((deps.config.gatewayUrl ?? "").trim() !== "") {
    return await runViaGateway(definition, deps.config, signal);
  }
  const definitionHash = cohortDefinitionHash(definition);
  const knowledgeBase = await deps.readKnowledgeBase(knowledgePolicy(deps.config));
  const connection = readMimicConnectionConfig(deps.env, deps.config.connectionEnvPrefix, { sslMode: deps.config.sslMode, connectTimeoutMs: deps.config.connectTimeoutMs, statementTimeoutMs: deps.config.statementTimeoutMs });
  return await deps.withSource(connection, signal, async (source) => await runAgainstSource(definition, definitionHash, knowledgeBase, deps, source, signal));
}
async function runViaGateway(definition, config, signal) {
  const controller = new AbortController();
  const timeoutMs = config.gatewayRequestTimeoutMs ?? 6e4;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const forwardAbort = () => controller.abort();
  signal.addEventListener("abort", forwardAbort);
  try {
    const url = `${(config.gatewayUrl ?? "").trim().replace(/\/+$/u, "")}/api/mimic/check`;
    let response;
    try {
      response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: definition.id, basePopulation: definition.basePopulation, criteria: definition.criteria }), signal: controller.signal });
    } catch (error) {
      if (signal.aborted) throw mimicAbortError();
      if (controller.signal.aborted) {
        throw new TaoluMimicError("GATEWAY_ERROR", `the MIMIC feasibility gateway did not answer within ${String(timeoutMs)}ms`);
      }
      throw new TaoluMimicError("GATEWAY_ERROR", `the MIMIC feasibility gateway request failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    const payload = await response.json().catch(() => void 0);
    if (!response.ok) {
      const code = isGatewayErrorBody(payload) && payload.code !== "" ? payload.code : `HTTP_${String(response.status)}`;
      const detail = isGatewayErrorBody(payload) ? payload.error : response.statusText;
      throw new TaoluMimicError("GATEWAY_ERROR", `${code}: ${detail}`);
    }
    return payload;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", forwardAbort);
  }
}
function isGatewayErrorBody(value) {
  return typeof value === "object" && value !== null && typeof value.error === "string" && typeof value.code === "string";
}
async function runAgainstSource(definition, definitionHash, knowledgeBase, deps, source, signal) {
  const availability = [];
  for (const probe of buildFieldAvailabilityProbes(requiredSourceFields(definition))) {
    if (signal.aborted) throw mimicAbortError();
    const rows2 = await source.query(probe.text, probe.values);
    availability.push(decodeFieldAvailability(probe, rows2));
  }
  const observedAt = deps.now().toISOString();
  const missingFields = availability.filter((field) => !field.available);
  if (missingFields.length > 0) {
    const missingNames = missingFields.map((field) => field.column === null ? `${field.schema}.${field.table}` : `${field.schema}.${field.table}.${field.column}`).join("、");
    return { status: "incomplete_source", metaVersion: TAOLU_MIMIC_META_VERSION, tool: TAOLU_MIMIC_TOOL_NAME, conclusion: `配置的 MIMIC 来源缺少本人群定义所依赖的字段（${missingNames}），本次未执行漏斗计数，无法判断可行性。`, limitations: ["字段缺失属于显式降级：漏斗未执行，不存在任何本步或后续步骤的计数。", "漏斗计数是数据库聚合结果，不等于合格样本量。", "本结果不含任何患者级数据行，仅包含字段可用性与知识库来源信息。"], cohortId: definition.id, basePopulation: definition.basePopulation, definitionHash, source: sourceSnapshot(deps.config), knowledgeBase, fieldAvailability: availability, funnel: unexecutedFunnelSteps(funnelIdentities(definition)), verdict: "unable_to_determine", threshold: { operator: "gt", value: 1e3 }, observedAt, provenance: provenanceOf(definition.id, deps.config, observedAt) };
  }
  const query = buildMimicCohortCountQuery(definition);
  const rows = await source.query(query.text, query.values);
  const executedSteps = aggregateFunnelRows(query.funnelSteps, rows);
  const observedFinalCount = executedSteps.at(-1)?.count ?? 0;
  const countResult = parseMimicCohortCountResult(definition, { source: sourceSnapshot(deps.config), observedAt, funnel: executedSteps, finalCount: observedFinalCount, definitionHash });
  const verdict = deriveCohortCountVerdict(countResult.finalCount);
  const verdictText = verdict.verdict === "met" ? `超过 ${String(MIMIC_COHORT_COUNT_THRESHOLD)}，判定为可行` : `未超过 ${String(MIMIC_COHORT_COUNT_THRESHOLD)}，判定为暂不可行（${String(countResult.finalCount)} 例）`;
  return { status: "observed", metaVersion: TAOLU_MIMIC_META_VERSION, tool: TAOLU_MIMIC_TOOL_NAME, conclusion: `在声明的 MIMIC 来源上完成逐步骤漏斗计数：最终 ${String(countResult.finalCount)} 例，${verdictText}。报告计数不等于合格样本量。`, limitations: ["漏斗计数是只读聚合查询的瞬时结果，不等于研究可用的合格样本量；缺失值处理与分析变量需在后续分析阶段确认。", "字段可用性仅确认表与列存在，不承诺该字段在本队列中的数据完整性。", "本结果不含任何患者级数据行，仅包含计数、字段可用性与知识库来源信息。"], cohortId: definition.id, basePopulation: definition.basePopulation, definitionHash, source: countResult.source, knowledgeBase, fieldAvailability: availability, funnel: countResult.funnel, finalCount: countResult.finalCount, verdict: verdict.verdict, threshold: verdict.threshold, observedAt, provenance: provenanceOf(definition.id, deps.config, observedAt) };
}
function funnelIdentities(definition) {
  return [{ criterionId: "base_population", label: definition.basePopulation === "icu" ? "ICU population" : "Hospital population" }, ...definition.criteria.map((criterion) => ({ criterionId: criterion.id, label: "label" in criterion ? criterion.label : criterion.kind }))];
}
function sourceSnapshot(config) {
  return { id: config.sourceId, locator: config.sourceLocator, version: config.sourceVersion };
}
function provenanceOf(cohortId, config, observedAt) {
  return { sourceId: config.sourceId, query: cohortId, queriedAt: observedAt, dataVersion: config.sourceVersion, toolName: TAOLU_MIMIC_TOOL_NAME };
}
function knowledgePolicy(config) {
  return { icdCodesPath: config.icdCodesPath, sqlTemplateDir: config.sqlTemplateDir, maxIcdCodesBytes: config.maxIcdCodesBytes, maxIcdDiseaseNames: config.maxIcdDiseaseNames, maxSqlTemplateFiles: config.maxSqlTemplateFiles, maxSqlTemplateBytes: config.maxSqlTemplateBytes };
}
import { createHash as createHash3 } from "node:crypto";
import { readFile, readdir, stat } from "node:fs/promises";
import { basename, join } from "node:path";
async function readKnowledgeBaseSnapshot(policy) {
  const icd = await readIcdCodes(policy);
  const templates = await readSqlTemplates(policy);
  return { entries: [icd.entry, ...templates], icdDiseaseNames: icd.diseaseNames.names, icdDiseaseNamesTruncated: icd.diseaseNames.truncated, icdCodeEntryCount: icd.codeEntryCount };
}
async function readIcdCodes(policy) {
  const raw = await readBoundedFile(policy.icdCodesPath, policy.maxIcdCodesBytes, "icd_codes");
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new TaoluMimicError("KNOWLEDGE_BASE_UNAVAILABLE", `the configured ICD code list ${policy.icdCodesPath} is not valid JSON`);
  }
  if (!Array.isArray(parsed)) {
    throw new TaoluMimicError("KNOWLEDGE_BASE_UNAVAILABLE", `the configured ICD code list ${policy.icdCodesPath} is not an array of disease entries`);
  }
  const names = [];
  let codeEntryCount = 0;
  for (const disease of parsed) {
    const entry = diseaseEntries(disease);
    if (entry === void 0) {
      throw new TaoluMimicError("KNOWLEDGE_BASE_UNAVAILABLE", `the configured ICD code list ${policy.icdCodesPath} carries a malformed disease entry`);
    }
    if (names.length < policy.maxIcdDiseaseNames) names.push(entry.name);
    codeEntryCount += entry.codeCount;
  }
  return { entry: { kind: "icd_codes", name: basename(policy.icdCodesPath), sha256: sha256Hex(raw), bytes: Buffer.byteLength(raw) }, diseaseNames: { names, truncated: parsed.length > policy.maxIcdDiseaseNames }, codeEntryCount };
}
async function readSqlTemplates(policy) {
  let names;
  try {
    names = await readdir(policy.sqlTemplateDir);
  } catch {
    throw new TaoluMimicError("KNOWLEDGE_BASE_UNAVAILABLE", `the configured SQL template directory ${policy.sqlTemplateDir} is not readable`);
  }
  const templateNames = names.filter((name) => name.endsWith(".sql")).sort();
  if (templateNames.length > policy.maxSqlTemplateFiles) {
    throw new TaoluMimicError("SOURCE_OVER_BOUND", `the configured SQL template directory holds ${String(templateNames.length)} templates, above the bound of ${String(policy.maxSqlTemplateFiles)}`);
  }
  const entries = [];
  for (const name of templateNames) {
    const path = join(policy.sqlTemplateDir, name);
    const raw = await readBoundedFile(path, policy.maxSqlTemplateBytes, `SQL template ${name}`);
    entries.push({ kind: "sql_template", name, sha256: sha256Hex(raw), bytes: Buffer.byteLength(raw) });
  }
  return entries;
}
async function readBoundedFile(path, maxBytes, label) {
  let size;
  try {
    size = (await stat(path)).size;
  } catch {
    throw new TaoluMimicError("KNOWLEDGE_BASE_UNAVAILABLE", `the configured ${label} ${path} is not readable`);
  }
  if (size > maxBytes) {
    throw new TaoluMimicError("SOURCE_OVER_BOUND", `the configured ${label} ${path} holds ${String(size)} bytes, above the bound of ${String(maxBytes)}`);
  }
  return await readFile(path, "utf8");
}
function diseaseEntries(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return void 0;
  const record = value;
  if (typeof record.disease_name !== "string" || record.disease_name.trim() === "") return void 0;
  if (!Array.isArray(record.icd_codes)) return void 0;
  for (const code of record.icd_codes) {
    if (code === null || typeof code !== "object" || Array.isArray(code)) return void 0;
    const codeRecord = code;
    const usable = typeof codeRecord.code === "string" ? codeRecord.code.trim() !== "" : typeof codeRecord.code === "number" && Number.isSafeInteger(codeRecord.code);
    if (!usable) return void 0;
  }
  return { name: record.disease_name, codeCount: record.icd_codes.length };
}
function sha256Hex(content) {
  return createHash3("sha256").update(content, "utf8").digest("hex");
}
async function openMimicReadOnlySource(config, signal, deps) {
  const client = new MimicReadonlyPgClient(config, deps);
  await client.connect(signal);
  try {
    await client.query("BEGIN TRANSACTION READ ONLY", [], signal);
    await client.query("SELECT set_config('statement_timeout', $1, true)", [`${String(config.statementTimeoutMs)}ms`], signal);
  } catch (error) {
    await client.close();
    throw error;
  }
  return { async query(text, values) {
    return await client.query(text, values, signal);
  }, async close() {
    await client.close();
  } };
}
async function withMimicReadOnlySource(config, signal, body, deps) {
  const source = await openMimicReadOnlySource(config, signal, deps);
  try {
    return await body(source);
  } finally {
    await source.close();
  }
}
export { readKnowledgeBaseSnapshot, runFeasibility, withMimicReadOnlySource };
