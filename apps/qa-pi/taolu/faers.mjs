function isGatewayMode(c) {
  return !!c.gatewayUrl?.trim();
}
var FAERS_TOOL_NAME = "taolu_faers_signal_precheck";
var FAERS_META_VERSION = 1;
var FAERS_SOURCE_ID = "faers-postgres";
var FAERS_ENGINE = "faers-postgres";
var FAERS_MODES = ["drug", "disease", "reaction"];
var FaersError = class extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
    this.code = code;
  }
  code;
};
import { z } from "zod";
var WIRE_BOUNDS = { keyword: 500, snapshotText: 2e3, facetValues: 50, label: 500, filterValues: 32, filterValue: 200, sections: 4, conclusion: 2048, limitationLines: 4, limitation: 512, columns: 8, serverVersion: 128, timestamp: 64, errorCode: 64, errorMessage: 1024, pendingCallIds: 32 };
var CONFIG_CEILINGS = { maxRows: WIRE_BOUNDS.facetValues, maxQueryChars: WIRE_BOUNDS.keyword, requestTimeoutMs: 3e5 };
var FAERS_TIMEOUT_CODE = "FAERS_REQUEST_TIMEOUT";
var FAERS_APPLICATION_NAME = "taolu-faers";
var faersSourceSchema = z.object({ id: z.string().max(WIRE_BOUNDS.snapshotText), locator: z.string().max(WIRE_BOUNDS.snapshotText), version: z.string().max(WIRE_BOUNDS.snapshotText) }).strict();
var faersFiltersSchema = z.object({ sex: z.enum(["Female", "Male"]).optional(), ageMin: z.number().int().min(0).max(120).optional(), ageMax: z.number().int().min(0).max(120).optional(), years: z.array(z.string().min(1).max(WIRE_BOUNDS.filterValue)).max(WIRE_BOUNDS.filterValues).optional(), countries: z.array(z.string().min(1).max(WIRE_BOUNDS.filterValue)).max(WIRE_BOUNDS.filterValues).optional(), routes: z.array(z.string().min(1).max(WIRE_BOUNDS.filterValue)).max(WIRE_BOUNDS.filterValues).optional(), doseForms: z.array(z.string().min(1).max(WIRE_BOUNDS.filterValue)).max(WIRE_BOUNDS.filterValues).optional(), indication: z.string().min(1).max(WIRE_BOUNDS.keyword).optional() }).strict();
var faersBucketSchema = z.object({ label: z.string().min(1).max(WIRE_BOUNDS.label), reportCount: z.number().int().nonnegative() }).strict();
var faersSectionSchema = z.object({ kind: z.enum(["reaction_soc", "reaction_pt", "indication", "drug"]), buckets: z.array(faersBucketSchema).max(WIRE_BOUNDS.facetValues) }).strict();
var faersRecordSchema = z.object({ tool: z.literal(FAERS_TOOL_NAME), metaVersion: z.literal(FAERS_META_VERSION), engine: z.literal(FAERS_ENGINE), mode: z.enum(FAERS_MODES), query: z.string().min(1).max(WIRE_BOUNDS.keyword), outcome: z.enum(["completed", "no_match"]), matchedReportCount: z.number().int().nonnegative().nullable(), sections: z.array(faersSectionSchema).max(WIRE_BOUNDS.sections), source: faersSourceSchema, retrievedAt: z.string().min(1).max(WIRE_BOUNDS.timestamp), conclusion: z.string().min(1).max(WIRE_BOUNDS.conclusion), limitations: z.array(z.string().min(1).max(WIRE_BOUNDS.limitation)).min(1).max(WIRE_BOUNDS.limitationLines), provenance: z.object({ sourceId: z.string().max(WIRE_BOUNDS.snapshotText), query: z.string().min(1).max(WIRE_BOUNDS.keyword), queriedAt: z.string().min(1).max(WIRE_BOUNDS.timestamp), dataVersion: z.string().max(WIRE_BOUNDS.serverVersion), toolName: z.string().min(1).max(WIRE_BOUNDS.snapshotText) }).strict() }).strict();
function faersResultMeta(meta) {
  const parsed = faersRecordSchema.safeParse(meta);
  return parsed.success ? parsed.data : void 0;
}
var durableStatusSchema = z.enum(["completed", "no_match", "failed", "cancelled", "running"]);
var presentedStatusSchema = z.enum(["completed", "no_match", "failed", "cancelled", "running", "interrupted"]);
var runSchema = z.object({ callId: z.string().max(WIRE_BOUNDS.errorCode), input: z.object({ mode: z.string().max(WIRE_BOUNDS.label), query: z.string().max(WIRE_BOUNDS.keyword), filters: faersFiltersSchema.optional() }).strict(), status: durableStatusSchema, startedAt: z.number(), completedAt: z.number().optional(), result: faersRecordSchema.optional(), error: z.object({ name: z.string().max(WIRE_BOUNDS.errorCode).optional(), code: z.string().max(WIRE_BOUNDS.errorCode), message: z.string().max(WIRE_BOUNDS.errorMessage) }).strict().optional() }).strict();
var presentedRunSchema = runSchema.extend({ status: presentedStatusSchema });
var projectionSchema = z.object({ tool: z.literal(FAERS_TOOL_NAME), metaVersion: z.literal(FAERS_META_VERSION), latest: presentedRunSchema.nullable(), pending: z.number().int().nonnegative().max(WIRE_BOUNDS.pendingCallIds), settled: z.number().int().nonnegative() }).strict();
var projectionStateSchema = z.object({ latest: runSchema.nullable(), pendingCallIds: z.array(z.string().max(WIRE_BOUNDS.errorCode)).max(WIRE_BOUNDS.pendingCallIds), settled: z.number().int().nonnegative() }).strict();
function parseFaersSourceSnapshot(value) {
  const record = exactObject(value, ["id", "locator", "version"], "FAERS source snapshot");
  return { id: safeReadingText(record.id, "source.id", WIRE_BOUNDS.snapshotText), locator: safeReadingText(record.locator, "source.locator", WIRE_BOUNDS.snapshotText), version: safeReadingText(record.version, "source.version", WIRE_BOUNDS.snapshotText) };
}
function parseFaersKeyword(value, maxChars) {
  if (typeof value !== "string") throw new FaersError("INVALID_INPUT", "the search keyword must be a string");
  const keyword = value.trim();
  if (keyword === "") throw new FaersError("INVALID_INPUT", "the search keyword must not be blank");
  if (keyword.length > maxChars) {
    throw new FaersError("INVALID_INPUT", `the search keyword must be at most ${String(maxChars)} characters`);
  }
  return keyword;
}
function safeReadingText(value, name, maxLength) {
  const text = typeof value === "string" ? value.trim() : "";
  if (text === "" || text.length > maxLength) {
    throw new FaersError("INVALID_RESULT", `FAERS reading field ${name} is invalid`);
  }
  return text;
}
function exactObject(value, keys, name) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new FaersError("INVALID_RESULT", `${name} is invalid`);
  }
  const record = value;
  const actualKeys = Object.keys(record);
  if (actualKeys.length !== keys.length || actualKeys.some((key) => !keys.includes(key))) {
    throw new FaersError("INVALID_RESULT", `${name} has an unexpected key set`);
  }
  return record;
}
function parseFaersReportBuckets(value, name) {
  if (!Array.isArray(value) || value.length > WIRE_BOUNDS.facetValues) {
    throw new FaersError("INVALID_RESULT", `FAERS ${name} buckets are invalid`);
  }
  const result = value.map((entry) => {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
      throw new FaersError("INVALID_RESULT", `FAERS ${name} bucket is invalid`);
    }
    const record = entry;
    const keys = Object.keys(record);
    if (keys.length !== 2 || !keys.includes("label") || !keys.includes("reportCount")) {
      throw new FaersError("INVALID_RESULT", `FAERS ${name} bucket has an unexpected key set`);
    }
    return { label: safeReadingText(record.label, `${name}.label`, WIRE_BOUNDS.label), reportCount: parseFaersReportCount(record.reportCount, `${name}.reportCount`) };
  });
  const labels = new Set(result.map((bucket) => bucket.label.toUpperCase()));
  if (labels.size !== result.length) {
    throw new FaersError("INVALID_RESULT", `FAERS ${name} buckets are duplicated`);
  }
  return result;
}
function parseFaersReportCount(value, name) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new FaersError("INVALID_RESULT", `FAERS ${name} is invalid`);
  }
  return value;
}
function reportCountFromCell(cell, name) {
  if (typeof cell !== "string" || !/^\d{1,15}$/u.test(cell)) {
    throw new FaersError("INVALID_RESULT", `FAERS ${name} is not a usable count`);
  }
  return parseFaersReportCount(Number(cell), name);
}
var REQUIRED_SUFFIXES = ["HOST", "PORT", "USER", "PASSWORD", "DATABASE"];
function resolveFaersConnection(config, env) {
  const prefix = config.connectionEnvPrefix;
  const missing = [];
  for (const suffix of REQUIRED_SUFFIXES) {
    const name = `${prefix}_${suffix}`;
    const value = env[name];
    if (value === void 0 || value === "") missing.push(name);
  }
  if (missing.length > 0) {
    throw new FaersError("CONFIGURATION", `FAERS credential environment variables are not set: ${missing.join(", ")}`);
  }
  const rawPort = env[`${prefix}_PORT`];
  const port = Number(rawPort);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw new FaersError("CONFIGURATION", `FAERS credential environment variable ${prefix}_PORT must be an integer between 1 and 65535`);
  }
  return { host: env[`${prefix}_HOST`], port, user: env[`${prefix}_USER`], password: env[`${prefix}_PASSWORD`], database: env[`${prefix}_DATABASE`] };
}
import { createHash, createHmac, pbkdf2Sync, randomBytes, timingSafeEqual } from "node:crypto";
import * as net from "node:net";
function deadline(signal, timeoutMs) {
  const c = new AbortController();
  const timer = setTimeout(() => c.abort({ timeoutMs }), timeoutMs);
  return { signal: AbortSignal.any([signal, c.signal]), [Symbol.dispose]() {
    clearTimeout(timer);
  } };
}
function timeoutOf({ reason }) {
  return reason?.timeoutMs ? reason : void 0;
}
var MAX_MESSAGE_BYTES = 16 * 1024 * 1024;
var MAX_SCRAM_ITERATIONS = 65536;
var SCRAM_MECHANISM = "SCRAM-SHA-256";
var GS2_HEADER = "n,,";
var PROTOCOL_VERSION_3_0 = 196608;
var MessageStream = class {
  #buffer = Buffer.alloc(0);
  #pending;
  #failure;
  push(chunk) {
    this.#buffer = this.#buffer.length === 0 ? chunk : Buffer.concat([this.#buffer, chunk]);
    this.#drain();
  }
  fail(error) {
    if (this.#failure !== void 0) return;
    this.#failure = error;
    const pending = this.#pending;
    this.#pending = void 0;
    pending?.reject(error);
  }
  async next() {
    const ready = this.#tryParse();
    if (ready !== void 0) return ready;
    if (this.#failure !== void 0) throw this.#failure;
    return await new Promise((resolve, reject) => {
      this.#pending = { resolve, reject };
    });
  }
  #tryParse() {
    if (this.#buffer.length < 5) return void 0;
    const length = this.#buffer.readInt32BE(1);
    if (length < 4 || length > MAX_MESSAGE_BYTES) {
      this.fail(new FaersError("INVALID_RESULT", `FAERS PostgreSQL sent an impossible message length ${String(length)}`));
      return void 0;
    }
    if (this.#buffer.length < 1 + length) return void 0;
    const type = String.fromCharCode(this.#buffer.readUInt8(0));
    const body = Buffer.from(this.#buffer.subarray(5, 1 + length));
    this.#buffer = this.#buffer.subarray(1 + length);
    return { type, body };
  }
  #drain() {
    const ready = this.#tryParse();
    if (ready === void 0) return;
    const pending = this.#pending;
    this.#pending = void 0;
    pending?.resolve(ready);
  }
};
var WireReader = class {
  #body;
  #offset = 0;
  constructor(body) {
    this.#body = body;
  }
  int16() {
    if (this.#offset + 2 > this.#body.length) throw new FaersError("INVALID_RESULT", "FAERS PostgreSQL message ended inside an int16 field");
    const value = this.#body.readInt16BE(this.#offset);
    this.#offset += 2;
    return value;
  }
  int32() {
    if (this.#offset + 4 > this.#body.length) throw new FaersError("INVALID_RESULT", "FAERS PostgreSQL message ended inside an int32 field");
    const value = this.#body.readInt32BE(this.#offset);
    this.#offset += 4;
    return value;
  }
  cstring() {
    const end = this.#body.indexOf(0, this.#offset);
    if (end < 0) throw new FaersError("INVALID_RESULT", "FAERS PostgreSQL message ended inside a text field");
    const text = this.#body.toString("utf8", this.#offset, end);
    this.#offset = end + 1;
    return text;
  }
  fixed(length) {
    if (this.#offset + length > this.#body.length) {
      throw new FaersError("INVALID_RESULT", "FAERS PostgreSQL message ended inside a byte field");
    }
    const bytes = this.#body.subarray(this.#offset, this.#offset + length);
    this.#offset += length;
    return bytes;
  }
  restOfBody() {
    if (this.#offset >= this.#body.length) {
      throw new FaersError("INVALID_RESULT", "FAERS PostgreSQL message ended where payload was required");
    }
    const rest = this.#body.subarray(this.#offset);
    this.#offset = this.#body.length;
    return rest;
  }
};
var ScramSha256 = class {
  clientFirstMessage;
  #clientNonce;
  #password;
  #serverFirstMessage = "";
  #clientFinalWithoutProof = "";
  #authMessage = "";
  #saltedPassword;
  constructor(password) {
    this.#password = password;
    this.#clientNonce = randomBytes(18).toString("base64");
    this.clientFirstMessage = `${GS2_HEADER}n=,r=${this.#clientNonce}`;
  }
  readServerFirst(body) {
    this.#serverFirstMessage = body.toString("utf8");
    const attributes = new Map();
    for (const part of this.#serverFirstMessage.split(",")) {
      const separator = part.indexOf("=");
      if (separator <= 0) throw new FaersError("INVALID_RESULT", "FAERS PostgreSQL SCRAM server-first message is malformed");
      attributes.set(part.slice(0, separator), part.slice(separator + 1));
    }
    const serverNonce = attributes.get("r");
    const saltText = attributes.get("s");
    const iterationsText = attributes.get("i");
    if (serverNonce === void 0 || !serverNonce.startsWith(this.#clientNonce)) {
      throw new FaersError("INVALID_RESULT", "FAERS PostgreSQL SCRAM server nonce does not extend the client nonce");
    }
    if (saltText === void 0 || iterationsText === void 0 || !/^\d{1,5}$/u.test(iterationsText)) {
      throw new FaersError("INVALID_RESULT", "FAERS PostgreSQL SCRAM server-first message is missing its salt or iteration count");
    }
    const salt = Buffer.from(saltText, "base64");
    if (salt.length === 0) throw new FaersError("INVALID_RESULT", "FAERS PostgreSQL SCRAM salt is undecodable");
    const iterations = Number(iterationsText);
    if (iterations < 1 || iterations > MAX_SCRAM_ITERATIONS) {
      throw new FaersError("INVALID_RESULT", `FAERS PostgreSQL SCRAM iteration count ${iterationsText} is outside the accepted range`);
    }
    this.#saltedPassword = pbkdf2Sync(this.#password, salt, iterations, 32, "sha256");
    this.#clientFinalWithoutProof = `c=biws,r=${serverNonce}`;
    this.#authMessage = `${this.clientFirstMessage.slice(GS2_HEADER.length)},${this.#serverFirstMessage},${this.#clientFinalWithoutProof}`;
    const clientKey = this.#hmac(this.#saltedPassword, "Client Key");
    const storedKey = createHash("sha256").update(clientKey).digest();
    const clientSignature = this.#hmac(storedKey, this.#authMessage);
    const proof = Buffer.alloc(clientKey.length);
    for (let index = 0; index < clientKey.length; index += 1) {
      proof[index] = clientKey[index] ^ clientSignature[index];
    }
    return Buffer.from(`${this.#clientFinalWithoutProof},p=${proof.toString("base64")}`, "utf8");
  }
  readServerFinal(body) {
    if (this.#saltedPassword === void 0) {
      throw new FaersError("INVALID_RESULT", "FAERS PostgreSQL SCRAM server-final arrived before the server-first message");
    }
    const serverKey = this.#hmac(this.#saltedPassword, "Server Key");
    const expected = Buffer.from(this.#hmac(serverKey, this.#authMessage).toString("base64"), "utf8");
    const text = body.toString("utf8");
    const actual = Buffer.from(text.startsWith("v=") ? text.slice(2) : "", "utf8");
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      throw new FaersError("INVALID_RESULT", "FAERS PostgreSQL SCRAM server signature does not match");
    }
  }
  #hmac(key, text) {
    return createHmac("sha256", key).update(text, "utf8").digest();
  }
};
var FaersPostgresConnection = class _FaersPostgresConnection {
  #socket;
  #stream;
  #gate;
  #onAbort;
  #secrets;
  serverVersion;
  #closed = false;
  constructor(socket, stream, serverVersion, gate, onAbort, secrets) {
    this.#socket = socket;
    this.#stream = stream;
    this.#gate = gate;
    this.#onAbort = onAbort;
    this.#secrets = secrets;
    this.serverVersion = serverVersion;
  }
  static async connect(config, signal, timeoutMs) {
    const gate = deadline(signal, timeoutMs, FAERS_TIMEOUT_CODE);
    const socket = net.createConnection({ host: config.host, port: config.port });
    socket.setNoDelay(true);
    const stream = new MessageStream();
    let rejectPhase;
    const fail = (error) => {
      stream.fail(error);
      rejectPhase?.(error);
    };
    const onAbort = () => {
      fail(abortFailure(gate.signal.reason));
    };
    gate.signal.addEventListener("abort", onAbort, { once: true });
    if (gate.signal.aborted) onAbort();
    socket.on("data", (chunk) => {
      stream.push(chunk);
    });
    socket.on("error", (error) => {
      fail(new FaersError("SOURCE_UNAVAILABLE", `FAERS PostgreSQL socket error: ${error.message}`));
    });
    socket.on("close", () => {
      fail(new FaersError("SOURCE_UNAVAILABLE", "FAERS PostgreSQL connection closed before the reading settled"));
    });
    try {
      await new Promise((resolve, reject) => {
        rejectPhase = reject;
        socket.once("connect", () => {
          rejectPhase = void 0;
          resolve();
        });
      });
      const serverVersion = await establishSession(socket, stream, config);
      return new _FaersPostgresConnection(socket, stream, serverVersion, gate, onAbort, [config.password]);
    } catch (error) {
      gate.signal.removeEventListener("abort", onAbort);
      gate[Symbol.dispose]();
      socket.destroy();
      throw error;
    }
  }
  async query(text, values) {
    if (this.#closed) throw new FaersError("SOURCE_UNAVAILABLE", "FAERS PostgreSQL connection is already closed");
    this.#write(Buffer.concat([clientMessage("P", Buffer.concat([cstring(""), cstring(text), int16(0)])), clientMessage("B", bindBody(values)), clientMessage("D", Buffer.concat([Buffer.from("P", "latin1"), cstring("")])), clientMessage("E", Buffer.concat([cstring(""), int32(0)])), clientMessage("S", Buffer.alloc(0))]));
    let columns;
    const rows = [];
    for (; ; ) {
      const message = await this.#stream.next();
      switch (message.type) {
        case "T": {
          columns = readRowDescription(message.body);
          break;
        }
        case "D": {
          rows.push(readDataRow(message.body));
          break;
        }
        case "1":
        case "2":
        case "C":
        case "S":
        case "K":
        case "N":
          break;
        case "E":
          throw sourceErrorFrom(message.body, this.#secrets);
        case "Z": {
          if (columns === void 0) {
            throw new FaersError("INVALID_RESULT", "FAERS PostgreSQL query settled without a row description");
          }
          return { columns, rows };
        }
        default:
          throw new FaersError("INVALID_RESULT", `FAERS PostgreSQL sent unexpected message ${JSON.stringify(message.type)} during a query`);
      }
    }
  }
  close() {
    if (this.#closed) return;
    this.#closed = true;
    this.#gate.signal.removeEventListener("abort", this.#onAbort);
    this.#gate[Symbol.dispose]();
    this.#write(clientMessage("X", Buffer.alloc(0)));
    this.#socket.destroy();
  }
  #write(payload) {
    this.#socket.write(payload);
  }
};
async function establishSession(socket, stream, config) {
  write(socket, startupMessage(config.user, config.database));
  let serverVersion = "unknown";
  let authenticated = false;
  let scram;
  for (; ; ) {
    const message = await stream.next();
    switch (message.type) {
      case "R": {
        const reader = new WireReader(message.body);
        const code = reader.int32();
        if (code === 0) {
          authenticated = true;
        } else if (code === 3) {
          write(socket, clientMessage("p", cstring(config.password)));
        } else if (code === 5) {
          const salt = reader.fixed(4);
          write(socket, clientMessage("p", cstring(md5AuthenticationResponse(config.user, config.password, salt))));
        } else if (code === 10) {
          scram = startScram(socket, reader, config.password);
        } else if (code === 11) {
          if (scram === void 0) throw new FaersError("INVALID_RESULT", "FAERS PostgreSQL SASL continue arrived without a SCRAM exchange");
          write(socket, clientMessage("p", scram.readServerFirst(reader.restOfBody())));
        } else if (code === 12) {
          if (scram === void 0) throw new FaersError("INVALID_RESULT", "FAERS PostgreSQL SASL final arrived without a SCRAM exchange");
          scram.readServerFinal(reader.restOfBody());
        } else {
          throw new FaersError("SOURCE_UNAVAILABLE", `FAERS PostgreSQL requested unsupported authentication method ${String(code)}`);
        }
        break;
      }
      case "S": {
        const reader = new WireReader(message.body);
        const name = reader.cstring();
        const value = reader.cstring();
        if (name === "server_version") serverVersion = value.slice(0, WIRE_BOUNDS.serverVersion);
        break;
      }
      case "K":
      case "N":
        break;
      case "E":
        throw sourceErrorFrom(message.body, [config.password]);
      case "Z": {
        if (!authenticated) {
          throw new FaersError("INVALID_RESULT", "FAERS PostgreSQL reported ready before authentication completed");
        }
        return serverVersion;
      }
      default:
        throw new FaersError("INVALID_RESULT", `FAERS PostgreSQL sent unexpected message ${JSON.stringify(message.type)} during startup`);
    }
  }
}
function startScram(socket, reader, password) {
  const scram = new ScramSha256(password);
  const mechanisms = [];
  for (; ; ) {
    try {
      mechanisms.push(reader.cstring());
    } catch {
      break;
    }
  }
  if (!mechanisms.includes(SCRAM_MECHANISM)) {
    throw new FaersError("SOURCE_UNAVAILABLE", `FAERS PostgreSQL offers unsupported SASL mechanisms: ${mechanisms.join(", ") || "none"}`);
  }
  const initial = Buffer.from(scram.clientFirstMessage, "utf8");
  write(socket, clientMessage("p", Buffer.concat([cstring(SCRAM_MECHANISM), int32(initial.length), initial])));
  return scram;
}
function abortFailure(reason) {
  const timeout = timeoutOf({ reason }, FAERS_TIMEOUT_CODE);
  if (timeout !== void 0) {
    return new FaersError("TIMEOUT", `FAERS PostgreSQL call exceeded its ${String(timeout.timeoutMs)}ms deadline`);
  }
  if (reason instanceof Error && reason.name === "AbortError") return reason;
  return new FaersError("SOURCE_UNAVAILABLE", "FAERS PostgreSQL call was aborted before it settled");
}
function sourceErrorFrom(body, secrets) {
  const fields = new Map();
  for (let offset = 0; offset < body.length; ) {
    const code = String.fromCharCode(body.readUInt8(offset));
    offset += 1;
    if (code === "\0") break;
    const end = body.indexOf(0, offset);
    if (end < 0) break;
    fields.set(code, body.toString("utf8", offset, end));
    offset = end + 1;
  }
  const sqlState = fields.get("C");
  let text = fields.get("M") ?? "";
  for (const secret of secrets) {
    if (secret !== "" && text.includes(secret)) text = text.replaceAll(secret, "[redacted]");
  }
  return new FaersError("SOURCE_UNAVAILABLE", `FAERS PostgreSQL answered with an error${sqlState === void 0 ? "" : ` ${sqlState}`}${text === "" ? "" : `: ${text}`}`);
}
function readRowDescription(body) {
  const reader = new WireReader(body);
  const count = reader.int16();
  if (count < 0 || count > WIRE_BOUNDS.columns) {
    throw new FaersError("INVALID_RESULT", `FAERS PostgreSQL declared ${String(count)} columns, outside the accepted range`);
  }
  const columns = [];
  for (let index = 0; index < count; index += 1) {
    columns.push(reader.cstring());
    reader.int32();
    reader.int16();
    reader.int32();
    reader.int16();
    reader.int32();
    reader.int16();
  }
  return columns;
}
function readDataRow(body) {
  const reader = new WireReader(body);
  const count = reader.int16();
  const cells = [];
  for (let index = 0; index < count; index += 1) {
    const length = reader.int32();
    if (length === -1) {
      cells.push(null);
      continue;
    }
    if (length < -1) {
      throw new FaersError("INVALID_RESULT", `FAERS PostgreSQL row cell has impossible length ${String(length)}`);
    }
    const bytes = length === 0 ? Buffer.alloc(0) : reader.fixed(length);
    cells.push(bytes.toString("utf8"));
  }
  return cells;
}
function bindBody(values) {
  const parts = [cstring(""), cstring(""), int16(0), int16(values.length)];
  for (const value of values) {
    if (value === null) {
      parts.push(int32(-1));
      continue;
    }
    const bytes = Buffer.from(value, "utf8");
    parts.push(int32(bytes.length), bytes);
  }
  parts.push(int16(0));
  return Buffer.concat(parts);
}
function md5AuthenticationResponse(user, password, salt) {
  const inner = createHash("md5").update(password + user, "utf8").digest("hex");
  return `md5${createHash("md5").update(inner + salt.toString("latin1"), "latin1").digest("hex")}`;
}
function startupMessage(user, database) {
  const payload = Buffer.concat([int32(PROTOCOL_VERSION_3_0), cstring("user"), cstring(user), cstring("database"), cstring(database), cstring("application_name"), cstring(FAERS_APPLICATION_NAME), cstring("client_encoding"), cstring("UTF8"), Buffer.from([0])]);
  const message = Buffer.allocUnsafe(4 + payload.length);
  message.writeInt32BE(message.length, 0);
  payload.copy(message, 4);
  return message;
}
function clientMessage(type, body) {
  const message = Buffer.allocUnsafe(5 + body.length);
  message.write(type, 0, "latin1");
  message.writeInt32BE(4 + body.length, 1);
  body.copy(message, 5);
  return message;
}
function int16(value) {
  const buffer = Buffer.allocUnsafe(2);
  buffer.writeInt16BE(value, 0);
  return buffer;
}
function int32(value) {
  const buffer = Buffer.allocUnsafe(4);
  buffer.writeInt32BE(value, 0);
  return buffer;
}
function cstring(text) {
  return Buffer.concat([Buffer.from(text, "utf8"), Buffer.from([0])]);
}
function write(socket, payload) {
  socket.write(payload);
}
var LIKE_ESCAPES = [[/\\/gu, "\\\\"], [/%/gu, "\\%"], [/_/gu, "\\_"]];
function escapeLikePattern(fragment) {
  return LIKE_ESCAPES.reduce((text, [pattern, replacement]) => text.replaceAll(pattern, replacement), fragment);
}
function likePattern(keyword) {
  return `%${escapeLikePattern(keyword)}%`;
}
var DRUG_COUNT_SQL = "SELECT COUNT(DISTINCT d.primaryid) AS report_count FROM faers_raw.drug d WHERE d.drugname ILIKE $1";
var DRUG_FILTER_CLAUSE = " AND ($2::text IS NULL OR EXISTS (SELECT 1 FROM faers_raw.demo fs WHERE fs.primaryid = d.primaryid AND fs.sex = $2)) AND (($3::text IS NULL AND $4::text IS NULL) OR EXISTS (SELECT 1 FROM faers_raw.demo fa WHERE fa.primaryid = d.primaryid AND fa.age_in_years ~ '^[0-9]+$' AND ($3::text IS NULL OR CAST(fa.age_in_years AS integer) >= CAST($3 AS integer)) AND ($4::text IS NULL OR CAST(fa.age_in_years AS integer) <= CAST($4 AS integer)))) AND ($5::json IS NULL OR EXISTS (SELECT 1 FROM faers_raw.demo fy WHERE fy.primaryid = d.primaryid AND fy.year IN (SELECT v.value FROM json_array_elements_text($5::json) AS v))) AND ($6::json IS NULL OR EXISTS (SELECT 1 FROM faers_raw.demo fc WHERE fc.primaryid = d.primaryid AND UPPER(fc.reporter_country) IN (SELECT UPPER(v.value) FROM json_array_elements_text($6::json) AS v))) AND ($7::json IS NULL OR UPPER(d.route) IN (SELECT UPPER(v.value) FROM json_array_elements_text($7::json) AS v)) AND ($8::json IS NULL OR UPPER(d.dose_form) IN (SELECT UPPER(v.value) FROM json_array_elements_text($8::json) AS v)) AND ($9::text IS NULL OR EXISTS (SELECT 1 FROM faers_raw.indi fi WHERE fi.primaryid = d.primaryid AND fi.indi_drug_seq = d.drug_seq AND fi.indi_pt ILIKE $9))";
var DRUG_COUNT_FILTERED_SQL = `${DRUG_COUNT_SQL}${DRUG_FILTER_CLAUSE}`;
var REACTION_PT_SQL = "SELECT UPPER(r.meddra_pt) AS label, COUNT(DISTINCT d.primaryid) AS report_count FROM faers_raw.drug d JOIN faers_raw.reac r ON d.primaryid = r.primaryid WHERE d.drugname ILIKE $1 GROUP BY UPPER(r.meddra_pt) ORDER BY report_count DESC, label ASC LIMIT $2";
var REACTION_PT_FILTERED_SQL = "SELECT UPPER(r.meddra_pt) AS label, COUNT(DISTINCT d.primaryid) AS report_count FROM faers_raw.drug d JOIN faers_raw.reac r ON d.primaryid = r.primaryid WHERE d.drugname ILIKE $1" + DRUG_FILTER_CLAUSE + " GROUP BY UPPER(r.meddra_pt) ORDER BY report_count DESC, label ASC LIMIT $10";
var REACTION_SOC_SQL = "SELECT UPPER(m.soc_name) AS label, COUNT(DISTINCT d.primaryid) AS report_count FROM faers_raw.drug d JOIN faers_raw.reac r ON d.primaryid = r.primaryid JOIN faers_raw.meddra_pt2soc m ON r.meddra_pt = m.pt_name WHERE d.drugname ILIKE $1 GROUP BY UPPER(m.soc_name) ORDER BY report_count DESC, label ASC LIMIT $2";
var REACTION_SOC_FILTERED_SQL = "SELECT UPPER(m.soc_name) AS label, COUNT(DISTINCT d.primaryid) AS report_count FROM faers_raw.drug d JOIN faers_raw.reac r ON d.primaryid = r.primaryid JOIN faers_raw.meddra_pt2soc m ON r.meddra_pt = m.pt_name WHERE d.drugname ILIKE $1" + DRUG_FILTER_CLAUSE + " GROUP BY UPPER(m.soc_name) ORDER BY report_count DESC, label ASC LIMIT $10";
var INDICATION_SQL = "SELECT UPPER(i.indi_pt) AS label, COUNT(DISTINCT i.primaryid) AS report_count FROM faers_raw.indi i WHERE i.indi_pt ILIKE $1 GROUP BY UPPER(i.indi_pt) ORDER BY report_count DESC, label ASC LIMIT $2";
var DRUG_BY_PT_SQL = "SELECT UPPER(d.drugname) AS label, COUNT(DISTINCT d.primaryid) AS report_count FROM faers_raw.drug d JOIN faers_raw.reac r ON d.primaryid = r.primaryid WHERE r.meddra_pt ILIKE $1 GROUP BY UPPER(d.drugname) ORDER BY report_count DESC, label ASC LIMIT $2";
function drugFilterValues(filters) {
  if (filters === void 0) return [null, null, null, null, null, null, null, null];
  return [filters.sex ?? null, filters.ageMin === void 0 ? null : String(filters.ageMin), filters.ageMax === void 0 ? null : String(filters.ageMax), filters.years === void 0 ? null : JSON.stringify([...filters.years]), filters.countries === void 0 ? null : JSON.stringify([...filters.countries]), filters.routes === void 0 ? null : JSON.stringify([...filters.routes]), filters.doseForms === void 0 ? null : JSON.stringify([...filters.doseForms]), filters.indication === void 0 ? null : likePattern(filters.indication)];
}
function planFaersStatements(mode, keyword, maxRows, filters) {
  const pattern = likePattern(keyword);
  const boundLimit = String(maxRows);
  switch (mode) {
    case "drug": {
      if (filters === void 0) {
        return [{ sql: { text: DRUG_COUNT_SQL, values: [pattern] }, sectionKind: null }, { sql: { text: REACTION_PT_SQL, values: [pattern, boundLimit] }, sectionKind: "reaction_pt" }, { sql: { text: REACTION_SOC_SQL, values: [pattern, boundLimit] }, sectionKind: "reaction_soc" }];
      }
      const filterValues = drugFilterValues(filters);
      return [{ sql: { text: DRUG_COUNT_FILTERED_SQL, values: [pattern, ...filterValues] }, sectionKind: null }, { sql: { text: REACTION_PT_FILTERED_SQL, values: [pattern, ...filterValues, boundLimit] }, sectionKind: "reaction_pt" }, { sql: { text: REACTION_SOC_FILTERED_SQL, values: [pattern, ...filterValues, boundLimit] }, sectionKind: "reaction_soc" }];
    }
    case "disease":
      return [{ sql: { text: INDICATION_SQL, values: [pattern, boundLimit] }, sectionKind: "indication" }];
    case "reaction":
      return [{ sql: { text: DRUG_BY_PT_SQL, values: [pattern, boundLimit] }, sectionKind: "drug" }];
  }
}
var SECTION_LABELS = { drug: "药品", indication: "适应症", reaction_pt: "不良反应（首选术语 PT）", reaction_soc: "不良反应（系统器官分类 SOC）" };
var REPORT_COUNT_DISCLAIMER = "FAERS 为自发报告数据库：报告数不等于发生率，也不构成因果关系的证据。";
var MATCHING_LIMITATION = "药品名与适应症按模糊匹配，商品名、通用名与拼写变体不会自动归并；重复上报与漏报并存。";
function abortError() {
  return new DOMException("the faers precheck was cancelled", "AbortError");
}
function parseFaersFilters(value, mode) {
  if (value === void 0 || value === null) return void 0;
  const parsed = faersFiltersSchema.safeParse(value);
  if (!parsed.success) {
    throw new FaersError("INVALID_INPUT", `the filters argument is invalid: ${parsed.error.issues[0]?.message ?? "not the filters shape"}`);
  }
  const filters = parsed.data;
  if (Object.values(filters).every((field) => field === void 0)) return void 0;
  if (mode !== "drug") {
    throw new FaersError("INVALID_INPUT", "filters are accepted in drug mode only; disease and reaction take a keyword alone");
  }
  if (filters.ageMin !== void 0 && filters.ageMax !== void 0 && filters.ageMin > filters.ageMax) {
    throw new FaersError("INVALID_INPUT", "filters.ageMin must not exceed filters.ageMax");
  }
  return filters;
}
function fromThrown(error) {
  if (error instanceof DOMException) throw error;
  if (error instanceof FaersError) return { kind: "failure", code: error.code, message: error.message };
  return { kind: "failure", code: "SOURCE_UNAVAILABLE", message: error instanceof Error ? error.message : String(error) };
}
async function runSignalPrecheck(args, config, env, signal) {
  if (signal.aborted) throw abortError();
  try {
    const query = parseFaersKeyword(args.query, config.maxQueryChars);
    if (!FAERS_MODES.includes(args.mode)) {
      throw new FaersError("INVALID_INPUT", `the precheck mode must be one of ${FAERS_MODES.join(", ")}`);
    }
    const filters = parseFaersFilters(args.filters, args.mode);
    if (isGatewayMode(config)) {
      return await runGatewayPrecheck({ mode: args.mode, query, filters }, config, signal);
    }
    const connectionConfig = resolveFaersConnection(config, env);
    const plans = planFaersStatements(args.mode, query, config.maxRows, filters);
    const connection = await FaersPostgresConnection.connect(connectionConfig, signal, config.requestTimeoutMs);
    try {
      const readings = [];
      for (const plan of plans) {
        readings.push({ sectionKind: plan.sectionKind, reading: await connection.query(plan.sql.text, plan.sql.values) });
      }
      return { kind: "settled", record: composeRecord(args.mode, query, config, readings, connectionConfig, connection.serverVersion) };
    } finally {
      connection.close();
    }
  } catch (error) {
    return fromThrown(error);
  }
}
async function gatewayErrorDetail(response) {
  let body;
  try {
    body = await response.text();
  } catch {
    return "unreadable body";
  }
  try {
    const parsed = JSON.parse(body);
    if (parsed !== null && typeof parsed === "object" && typeof parsed.code === "string") {
      const error = typeof parsed.error === "string" ? parsed.error : "";
      return `code ${parsed.code}${error === "" ? "" : `: ${error}`}`;
    }
  } catch {
  }
  return body === "" ? "empty body" : body;
}
async function runGatewayPrecheck(args, config, signal) {
  const controller = new AbortController();
  const onCallerAbort = () => {
    controller.abort(signal.reason);
  };
  signal.addEventListener("abort", onCallerAbort, { once: true });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, config.gatewayRequestTimeoutMs ?? 6e4);
  try {
    const url = `${config.gatewayUrl}/api/faers/search`;
    const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mode: args.mode, query: args.query, ...args.filters === void 0 ? {} : { filters: args.filters } }), signal: controller.signal });
    if (!response.ok) {
      return { kind: "failure", code: "GATEWAY_ERROR", message: `FAERS gateway answered ${String(response.status)} — ${await gatewayErrorDetail(response)}` };
    }
    const record = faersResultMeta(await response.json());
    if (record === void 0) {
      return { kind: "failure", code: "GATEWAY_ERROR", message: "FAERS gateway returned a body that is not a readable FAERS record" };
    }
    return { kind: "settled", record };
  } catch (error) {
    if (timedOut) {
      return { kind: "failure", code: "TIMEOUT", message: `FAERS gateway did not answer within ${String(config.gatewayRequestTimeoutMs ?? 6e4)}ms` };
    }
    if (signal.aborted) throw abortError();
    const message = error instanceof Error ? error.message : String(error);
    return { kind: "failure", code: "GATEWAY_ERROR", message: `FAERS gateway request failed: ${message}` };
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", onCallerAbort);
  }
}
function composeRecord(mode, query, config, readings, connectionConfig, serverVersion) {
  let matchedReportCount = null;
  const sections = [];
  for (const entry of readings) {
    if (entry.sectionKind === null) {
      matchedReportCount = readMatchedCount(entry.reading);
    } else {
      sections.push({ kind: entry.sectionKind, buckets: readBuckets(entry.sectionKind, entry.reading) });
    }
  }
  const hasReading = mode === "drug" ? matchedReportCount !== null && matchedReportCount > 0 : sections.some((section) => section.buckets.length > 0);
  const truncated = sections.some((section) => section.buckets.length === config.maxRows);
  const limitations = buildLimitations(config.maxRows, truncated, hasReading);
  const retrievedAt = (new Date()).toISOString();
  return { tool: FAERS_TOOL_NAME, metaVersion: FAERS_META_VERSION, engine: FAERS_ENGINE, mode, query, outcome: hasReading ? "completed" : "no_match", matchedReportCount, sections, source: parseFaersSourceSnapshot({ id: FAERS_SOURCE_ID, locator: `${connectionConfig.host}:${String(connectionConfig.port)}/${connectionConfig.database}`, version: serverVersion }), retrievedAt, conclusion: buildConclusion(mode, query, matchedReportCount, sections, hasReading), limitations, provenance: { sourceId: FAERS_SOURCE_ID, query, queriedAt: retrievedAt, dataVersion: serverVersion, toolName: FAERS_TOOL_NAME } };
}
function readMatchedCount(reading) {
  if (reading.columns.length !== 1 || reading.columns[0] !== "report_count") {
    throw new FaersError("INVALID_RESULT", "FAERS count statement returned unexpected columns");
  }
  if (reading.rows.length !== 1) {
    throw new FaersError("INVALID_RESULT", "FAERS count statement returned an unexpected row shape");
  }
  const row = reading.rows[0];
  if (row.length !== 1) throw new FaersError("INVALID_RESULT", "FAERS count statement returned an unexpected row shape");
  return reportCountFromCell(row[0], "matchedReportCount");
}
function readBuckets(kind, reading) {
  if (reading.columns.length !== 2 || reading.columns[0] !== "label" || reading.columns[1] !== "report_count") {
    throw new FaersError("INVALID_RESULT", `FAERS ${kind} statement returned unexpected columns`);
  }
  const raw = reading.rows.map((row) => {
    if (row.length !== 2) throw new FaersError("INVALID_RESULT", `FAERS ${kind} statement returned an unexpected row shape`);
    return { label: safeReadingText(row[0], `${kind}.label`, 500), reportCount: reportCountFromCell(row[1], `${kind}.reportCount`) };
  });
  return parseFaersReportBuckets(raw, kind);
}
function buildConclusion(mode, query, matchedReportCount, sections, hasReading) {
  if (!hasReading) {
    return `已连接 FAERS 数据库且查询成功，但没有匹配「${query}」的记录。${REPORT_COUNT_DISCLAIMER}`;
  }
  if (mode === "drug") {
    const facetSummary = sections.map((section) => `${String(section.buckets.length)} 个${SECTION_LABELS[section.kind]}`).join("与");
    return `已连接 FAERS 数据库：药品「${query}」模糊匹配到 ${String(matchedReportCount)} 份报告，并列出报告数最多的 ${facetSummary}。${REPORT_COUNT_DISCLAIMER}`;
  }
  const entries = sections.reduce((total, section) => total + section.buckets.length, 0);
  const subject = mode === "disease" ? "适应症" : "首选术语";
  return `已连接 FAERS 数据库：${subject}「${query}」匹配到 ${String(entries)} 个条目，各条目的报告数见清单。${REPORT_COUNT_DISCLAIMER}`;
}
function buildLimitations(maxRows, truncated, hasReading) {
  const limitations = [REPORT_COUNT_DISCLAIMER, MATCHING_LIMITATION];
  if (truncated) limitations.push(`单个条目清单最多返回 ${String(maxRows)} 行，按报告数降序截取，其余未列出。`);
  if (!hasReading) limitations.push("零匹配说明该关键词在当前数据集中没有命中，不说明该药品或事件不存在。");
  return limitations;
}
export { runSignalPrecheck };
