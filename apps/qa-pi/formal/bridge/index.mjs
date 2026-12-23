import { runPi } from '../../pi.mjs'
import { createHash, randomBytes } from 'node:crypto'
import { constants, existsSync, statSync } from 'node:fs'
import { lstat, mkdir, open, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { isAbsolute, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const WORKER = fileURLToPath(new URL('./worker.py', import.meta.url))
const MODEL = 'glm-5.3-flash'
const TOOLS = new Set(['kb_search', 'pubmed_search', 'feishu_search'])
const MAX_TOOL_CALLS = 3
const encoder = new TextEncoder()
const MAX_FRAME = 20 * 1024 * 1024
const MAX_STATE_BYTES = 128 * 1024 * 1024
const MAX_STATE_FILES = 4096
const STATE_ENTRIES = new Set(['role-assets.json', 'role-changes.jsonl', 'SOUL.md', 'skills', 'knowledge', 'archive', 'sessions'])
const TRANSIENT_RUN_ENTRIES = new Set(['audio_cache', 'cache', 'cron', 'hooks', 'image_cache', 'logs', 'memories', 'pairing'])
const LF = String.fromCharCode(10)
const CR = String.fromCharCode(13)

/**
 * Build a clean-engine chat bridge. `dataRoot` must be `engineDir/trial-run`.
 * Server-owned tool grants are intersected with the per-turn grants. `feishuSearch`
 * is an optional server-authorized callback; Feishu is unavailable without it.
 * @param {{relay: {complete(input: {userId: string, sessionId: string, body: object, signal?: AbortSignal}): Promise<Response>}, python: string, engineDir: string, dataRoot: string, allowedToolNames?: string[], botToolsPath?: string, kbPath?: string, candidatePath?: string}} options Runtime paths, relay, and server-owned tool grants.
 * @returns {{chat(input: {userId: string, relaySessionId: string, sessionId: string, message: string, directMessage?: string, history: Array, context?: string, fileRefs?: Array, allowedToolNames?: string[], revalidate: () => Promise<boolean>, feishuSearch?: (input: {query: string, signal: AbortSignal}) => Promise<string>|string, signal?: AbortSignal}): Promise<Response>}} Cancellable NDJSON chat. directMessage is the question, context is materials, and history remains engine-managed. State is staged in a random engine/trial-run child and published only after revalidation. Cancellation or revocation discards staged files; the clean engine may leave an unreferenced isolated Hindsight bank for an experience written before cancellation.
 */
export function createSkillBridge(options) {
  const config = validateOptions(options)
  const queues = new Map()
  const blockedUsers = new Set()
  return Object.freeze({
    async chat(input) {
      const turn = validateInput(input, config.allowedToolNames)
      if (turn.signal?.aborted) throw abortError()
      const userHash = createHash('sha256').update(turn.userId, 'utf8').digest('hex')
      if (blockedUsers.has(userHash) || await hasTransactionMarker(config.dataRoot, userHash)) {
        blockedUsers.add(userHash)
        throw new Error('user_state_unavailable')
      }
      const sourceDir = resolve(config.dataRoot, userHash)
      if (!sourceDir.startsWith(`${config.dataRoot}${sep}`)) throw new TypeError('unsafe_run_directory')
      const localAbort = new AbortController()
      const state = { controller: null, child: null, tempDir: null, cancelled: false, streamCancelled: false, published: false, settled: false }
      const abort = () => {
        if (state.settled || state.published || state.cancelled) return
        state.cancelled = true
        localAbort.abort()
        const cleanup = stopChild(state.child)
        Promise.resolve(cleanup).then(() => {
          try { state.controller?.error(abortError()) } catch {}
        })
      }
      turn.signal?.addEventListener('abort', abort, { once: true })
      const stream = new ReadableStream({
        start(controller) {
          state.controller = controller
          if (state.cancelled) return
          emit(state, { type: 'stage', phase: 'preparing' })
          void queuedTurn(userHash, queues, async () => {
            if (state.cancelled) throw abortError()
            if (blockedUsers.has(userHash) || await hasTransactionMarker(config.dataRoot, userHash)) {
              blockedUsers.add(userHash)
              throw new Error('user_state_unavailable')
            }
            return executeTurn(config, turn, sourceDir, localAbort.signal, state, userHash, () => blockedUsers.add(userHash))
          }).then(async backupDir => {
            if (backupDir) { try { await rm(backupDir, { recursive: true, force: true }) } catch {} }
            if (state.cancelled || state.settled) return
            state.settled = true
            if (!state.streamCancelled) controller.close()
          }).catch(error => {
            if (state.cancelled || state.streamCancelled || state.settled) return
            state.settled = true
            controller.error(error instanceof Error ? error : new Error('engine_turn_failed'))
          }).finally(() => turn.signal?.removeEventListener('abort', abort))
        },
        cancel() { state.streamCancelled = true; abort(); turn.signal?.removeEventListener('abort', abort) },
      }, { highWaterMark: 0 })
      return new Response(stream, { status: 200, headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } })
    },
  })
}

export function createEngine({ relay }) {
  const python = requiredEnv('TEAM_RUNTIME_PYTHON')
  const engineDir = fileURLToPath(new URL('../engine/', import.meta.url))
  const dataRoot = requiredEnv('TEAM_ENGINE_DATA_DIR')
  const roleAssetsDir = optionalEnv('TEAM_ROLE_ASSETS_DIR') || fileURLToPath(new URL('../../assets/qa-role/',import.meta.url))
  const supportSkillsDir = optionalEnv('TEAM_SUPPORT_SKILLS_DIR') || fileURLToPath(new URL('../../assets/support-skills/',import.meta.url))
  const memoryReaderDir = optionalEnv('TEAM_MEMORY_READER_DIR') || fileURLToPath(new URL('../../assets/memory-reader/',import.meta.url))
  const hindsightBase = requiredHindsightBase()
  const allowedToolNames = (process.env.TEAM_ENGINE_TOOLS || '').split(',').map(name => name.trim()).filter(Boolean)
  if (allowedToolNames.some(name => !TOOLS.has(name)) || new Set(allowedToolNames).size !== allowedToolNames.length) throw new Error('TEAM_ENGINE_TOOLS_INVALID')
  const botToolsPath = optionalEnv('TEAM_BOT_TOOLS') || fileURLToPath(new URL('../../assets/tools/bot_tools.py',import.meta.url))
  const kbPath = optionalEnv('TEAM_KB_PATH')
  if (allowedToolNames.some(name => name === 'kb_search' || name === 'pubmed_search') && !botToolsPath) throw new Error('TEAM_BOT_TOOLS_REQUIRED')
  if (allowedToolNames.includes('kb_search') && !kbPath) throw new Error('TEAM_KB_PATH_REQUIRED')
  const bridge = createSkillBridge({ relay, python, engineDir, dataRoot, roleAssetsDir, supportSkillsDir, memoryReaderDir, hindsightBase, allowedToolNames, ...(botToolsPath ? { botToolsPath } : {}), ...(kbPath ? { kbPath } : {}) })
  return Object.freeze({ chat: bridge.chat })
}

function requiredEnv(name) {
  const value = optionalEnv(name)
  if (!value) throw new Error(`${name}_REQUIRED`)
  return value
}
function optionalEnv(name) {
  const value = process.env[name]?.trim()
  if (!value) return undefined
  if (!isAbsolute(value)) throw new Error(`${name}_MUST_BE_ABSOLUTE`)
  return value
}

function requiredHindsightBase() {
  const value = process.env.TEAM_HINDSIGHT_BASE_URL?.trim()
  if (value !== 'http://127.0.0.1:18889') throw new Error('TEAM_HINDSIGHT_BASE_URL_MUST_USE_127_0_0_1_18889')
  return value
}

function validateOptions(options) {
  if (!options || typeof options !== 'object' || !options.relay || typeof options.relay.complete !== 'function') throw new TypeError('relay.complete is required')
  if (typeof options.python !== 'string' || !options.python.trim()) throw new TypeError('python is required')
  if (typeof options.engineDir !== 'string' || !isAbsolute(options.engineDir) || !existsSync(options.engineDir) || !statSync(options.engineDir).isDirectory()) throw new TypeError('engineDir must be an existing absolute directory')
  const engineDir = resolve(options.engineDir)
  const dataRoot = resolve(options.dataRoot || '')
  if (!isAbsolute(options.dataRoot || '') || pathWithin(engineDir, dataRoot) || pathWithin(dataRoot, engineDir)) throw new TypeError('dataRoot must be an isolated absolute directory outside engineDir')
  const assetDirs = {}
  for (const key of ['roleAssetsDir', 'supportSkillsDir', 'memoryReaderDir']) {
    if (typeof options[key] !== 'string' || !isAbsolute(options[key]) || !existsSync(options[key]) || !statSync(options[key]).isDirectory()) throw new TypeError(`${key} must be an existing absolute directory`)
    assetDirs[key] = resolve(options[key])
  }
  if (options.hindsightBase !== 'http://127.0.0.1:18889') throw new TypeError('hindsightBase must use loopback port 18889')
  const candidatePath = join(engineDir, 'candidate.py')
  if (!candidatePath.startsWith(`${engineDir}${sep}`) || !existsSync(candidatePath) || !statSync(candidatePath).isFile()) throw new TypeError('candidatePath must be an existing file inside engineDir')
  if (!existsSync(WORKER) || !statSync(WORKER).isFile()) throw new TypeError('bridge worker is unavailable')
  const requestedGrants = options.allowedToolNames ?? []
  if (!Array.isArray(requestedGrants) || requestedGrants.some(name => typeof name !== 'string' || !TOOLS.has(name)) || new Set(requestedGrants).size !== requestedGrants.length) throw new TypeError('server tool authorization is invalid')
  const allowedToolNames = new Set(requestedGrants)
  const botToolsPath = options.botToolsPath === undefined ? null : resolve(options.botToolsPath)
  if (botToolsPath && (!isAbsolute(options.botToolsPath) || !existsSync(botToolsPath) || !statSync(botToolsPath).isFile())) throw new TypeError('botToolsPath must be an existing absolute file path')
  const kbPath = options.kbPath === undefined ? null : resolve(options.kbPath)
  if (kbPath && (!isAbsolute(options.kbPath) || !existsSync(kbPath) || !statSync(kbPath).isFile())) throw new TypeError('kbPath must be an existing absolute file path')
  if ([...allowedToolNames].some(name => name === 'kb_search' || name === 'pubmed_search') && !botToolsPath) throw new TypeError('botToolsPath is required for authorized audited search tools')
  if (allowedToolNames.has('kb_search') && !kbPath) throw new TypeError('kbPath is required for authorized kb_search')
  return Object.freeze({ relay: options.relay, python: options.python, engineDir, dataRoot, candidatePath, botToolsPath, kbPath, ...assetDirs, hindsightBase: options.hindsightBase, allowedToolNames })
}

function validateInput(input, serverGrants) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('chat input must be an object')
  for (const key of ['userId', 'relaySessionId', 'sessionId']) {
    if (typeof input[key] !== 'string' || !input[key].trim() || input[key].length > 256 || hasControlChars(input[key])) throw new TypeError(`${key} is invalid`)
  }
  if (typeof input.message !== 'string' || !input.message.trim()) throw new TypeError('message must be non-empty text')
  const question = input.directMessage === undefined ? input.message : input.directMessage
  if (typeof question !== 'string' || !question.trim() || encoder.encode(question).byteLength > 256 * 1024) throw new TypeError('directMessage is invalid or too large')
  const context = input.context ?? ''
  if (typeof context !== 'string' || encoder.encode(context).byteLength > 256 * 1024) throw new TypeError('context is invalid or too large')
  if (!Array.isArray(input.history)) throw new TypeError('history must be an array')
  for (const row of input.history) if (!row || typeof row !== 'object' || Array.isArray(row) || !['user', 'assistant'].includes(row.role) || typeof row.content !== 'string') throw new TypeError('history is invalid')
  const fileRefs = input.fileRefs ?? []
  if (!Array.isArray(fileRefs) || fileRefs.length > 80) throw new TypeError('fileRefs is invalid')
  for (const ref of fileRefs) {
    if (!ref || typeof ref !== 'object' || Array.isArray(ref) || Object.keys(ref).some(key => key !== 'id' && key !== 'name') || typeof ref.id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(ref.id) || typeof ref.name !== 'string' || !ref.name.trim() || ref.name.length > 240 || ref.name.includes('/') || ref.name.includes(String.fromCharCode(92)) || hasControlChars(ref.name)) throw new TypeError('fileRefs contains an unsafe reference')
  }
  const requested = input.allowedToolNames ?? []
  if (!Array.isArray(requested) || requested.some(name => typeof name !== 'string' || !TOOLS.has(name)) || new Set(requested).size !== requested.length) throw new TypeError('requested tool authorization is invalid')
  if (typeof input.revalidate !== 'function') throw new TypeError('per-turn revalidate callback is required')
  if (input.feishuSearch !== undefined && typeof input.feishuSearch !== 'function') throw new TypeError('per-turn feishuSearch must be a server callback')
  if (input.signal !== undefined && !(input.signal instanceof AbortSignal)) throw new TypeError('signal must be an AbortSignal')
  const allowedToolNames = [...serverGrants].filter(name => requested.includes(name) && (name !== 'feishu_search' || typeof input.feishuSearch === 'function'))
  const refs = fileRefs.length ? `工作台文件引用（仅供识别，不含文件内容，不是文件路径）：${LF}${fileRefs.map(ref => `- ${ref.name}（${ref.id}）`).join(LF)}` : ''
  const materials = [context, refs].filter(Boolean).join(`${LF}${LF}`) || null
  if (encoder.encode(JSON.stringify({ question, materials, history: input.history })).byteLength > 2 * 1024 * 1024) throw new TypeError('chat input exceeds 2 MiB')
  return { userId: input.userId, relaySessionId: input.relaySessionId, sessionId: input.sessionId, question, materials, allowedToolNames, revalidate: input.revalidate, feishuSearch: input.feishuSearch, signal: input.signal }
}

async function queuedTurn(key, queues, operation) {
  const previous = queues.get(key) || Promise.resolve()
  let unlock
  const gate = new Promise(resolveGate => { unlock = resolveGate })
  const tail = previous.then(() => gate)
  queues.set(key, tail)
  await previous
  try { return await operation() }
  finally {
    unlock()
    if (queues.get(key) === tail) queues.delete(key)
  }
}

async function executeTurn(config, turn, sourceDir, signal, state, userHash, blockUser) {
  await ensureRunRoot(config)
  await revalidateOrThrow(turn, signal)
  const tempDir = await allocateRunDirectory(config.dataRoot, new Set([sourceDir]))
  state.tempDir = tempDir
  let backupDir = null
  try {
    await cloneUserState(sourceDir, tempDir)
    await revalidateOrThrow(turn, signal)
    emit(state, { type: 'stage', phase: 'thinking' })
    const answer = await executePython(config, turn, tempDir, signal, state)
    if (signal.aborted) throw abortError()
    await removeTransientEntries(tempDir)
    await revalidateOrThrow(turn, signal)
    backupDir = await publishUserState(config, turn, sourceDir, tempDir, signal, state, userHash, blockUser)
    emit(state, { type: 'stage', phase: 'answering' })
    emit(state, { type: 'delta', text: answer })
    emit(state, { type: 'done', answer })
    return backupDir
  } finally {
    await removeIfExists(tempDir)
    state.tempDir = null
  }
}

async function executePython(config, turn, runDir, signal, state) {
  if (signal.aborted) throw abortError()
  const child = spawn(config.python, ['-I', '-B', '-X', 'utf8', WORKER], {
    cwd: runDir,
    env: childEnvironment(runDir, config),
    stdio: ['pipe', 'pipe', 'ignore'],
    windowsHide: true,
  })
  state.child = child
  try {
    return await new Promise((resolveAnswer, rejectAnswer) => {
      let lookup
      let pending = ''
      let finished = false
      const send = record => {
        if (finished || child.stdin.destroyed) return
        const text = `${JSON.stringify(record)}${LF}`
        if (Buffer.byteLength(text) > MAX_FRAME) return fail(new Error('bridge_frame_too_large'))
        child.stdin.write(text, error => { if (error) fail(new Error('bridge_process_failed')) })
      }
      const fail = error => {
        if (finished) return
        finished = true
        lookup?.reject(error)
        void stopChild(child).then(() => rejectAnswer(error))
      }
      const finish = answer => {
        if (finished) return
        finished = true
        void waitForChild(child).then(code => code === 0 ? resolveAnswer(answer) : rejectAnswer(new Error('engine_turn_failed')))
      }
      const handleRecord = async record => {
        if (finished || signal.aborted) return
        if (record.type === 'model_request') {
          if (typeof record.id !== 'string' || !validateCompletionRequest(record.body, turn.allowedToolNames)) return send({ type: 'model_error', id: record.id })
          try {
            const [system,...history]=record.body.messages
            const question=history.pop().content
            const content=await relayPi(turn,config.relay,signal,{systemPrompt:system.content,history,question,tools:[]},record.body.response_format)
            send({type:'model_response',id:record.id,completion:{choices:[{message:{role:'assistant',content}}]}})
          } catch { send({ type: 'model_error', id: record.id }) }
          return
        }
        if (record.type === 'lookup_result' && lookup) {
          lookup.resolve(record.result)
          lookup = undefined
          return
        }
        if (record.type === 'pi') {
          try {
            const answer = await answerTurn(turn, record, config.relay, signal, (name,query) => new Promise((resolve,reject) => {
              lookup = {resolve,reject}
              send({type:'lookup',name,query})
            }), event => {
              if (event.type === 'tool_execution_start' || event.type === 'tool_execution_end') {
                emit(state, {type:'tool', name:event.toolName, status:event.type === 'tool_execution_start' ? 'start' : event.isError ? 'failed' : 'complete'})
              }
            })
            send({type:'answer',answer})
          } catch { fail(new Error('pi_failed')) }
          return
        }
        if (record.type === 'result' && typeof record.answer === 'string') return finish(record.answer)
        if (record.type === 'failure') {
          const stage = ['setup','assets','turn'].includes(record.stage) ? record.stage : 'worker'
          const category = ['integrity','invalid','io','runtime'].includes(record.category) ? record.category : 'unknown'
          return fail(new Error('engine_turn_failed:' + stage + ':' + category))
        }
        fail(new Error('invalid_engine_protocol'))
      }
      child.stdout.setEncoding('utf8')
      child.stdout.on('data', chunk => {
        pending += chunk
        if (Buffer.byteLength(pending) > MAX_FRAME && !pending.includes(LF)) return fail(new Error('bridge_frame_too_large'))
        for (;;) {
          const end = pending.indexOf(LF)
          if (end < 0) break
          const line = pending.slice(0, end)
          pending = pending.slice(end + 1)
          if (!line || Buffer.byteLength(line) > MAX_FRAME) return fail(new Error('invalid_engine_protocol'))
          let record
          try { record = JSON.parse(line) } catch { return fail(new Error('invalid_engine_protocol')) }
          if (!record || typeof record !== 'object' || Array.isArray(record)) return fail(new Error('invalid_engine_protocol'))
          void handleRecord(record)
        }
      })
      child.stdout.on('error', () => fail(new Error('bridge_process_failed')))
      child.on('error', () => fail(new Error('bridge_process_failed')))
      child.on('close', code => {
        if (finished) return
        if (signal.aborted) return fail(abortError())
        if (code !== 0) return fail(new Error('engine_turn_failed'))
        fail(new Error('engine_result_missing'))
      })
      const onAbort = () => fail(abortError())
      signal.addEventListener('abort', onAbort, { once: true })
      child.once('close', () => signal.removeEventListener('abort', onAbort))
      send({ type: 'run', runDir, enginePath: config.candidatePath, botToolsPath: config.botToolsPath, question: turn.question, sessionId: turn.sessionId, materials: turn.materials, allowedToolNames: turn.allowedToolNames })
    })
  } finally {
    state.child = null
  }
}

async function revalidateOrThrow(turn, signal) {
  if (signal.aborted) throw abortError()
  let approved = false
  try { approved = await turn.revalidate() === true } catch {}
  if (signal.aborted) throw abortError()
  if (!approved) throw new Error('authorization_revoked')
}

async function ensureRunRoot(config) {
  const engineStat = await lstat(config.engineDir)
  if (!engineStat.isDirectory() || engineStat.isSymbolicLink()) throw new Error('engine_directory_unsafe')
  const engineReal = await realpath(config.engineDir)
  if (!samePath(engineReal, config.engineDir)) throw new Error('engine_directory_unsafe')
  const rootStat = await lstatOptional(config.dataRoot)
  if (!rootStat) {
    try { await mkdir(config.dataRoot, { mode: 0o700 }) }
    catch (error) { if (error.code !== 'EEXIST') throw error }
  }
  const checkedRoot = await lstat(config.dataRoot)
  if (!checkedRoot.isDirectory() || checkedRoot.isSymbolicLink() || !samePath(await realpath(config.dataRoot), config.dataRoot)) throw new Error('trial_run_root_unsafe')
}

async function allocateRunDirectory(root, excluded) {
  for (let attempt = 0; attempt < 16; attempt += 1) {
    const name = randomBytes(32).toString('hex')
    const path = resolve(root, name)
    if (excluded.has(path)) continue
    try {
      await mkdir(path, { mode: 0o700 })
      return path
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
    }
  }
  throw new Error('temporary_run_allocation_failed')
}

async function cloneUserState(source, target) {
  const sourceStat = await lstatOptional(source)
  if (!sourceStat) return
  if (!sourceStat.isDirectory() || sourceStat.isSymbolicLink() || !samePath(await realpath(source), source)) throw new Error('user_state_unsafe')
  const totals = { files: 0, bytes: 0 }
  await walkState(source, target, source, totals, true)
}

async function removeTransientEntries(runDir) {
  for (const name of TRANSIENT_RUN_ENTRIES) await removeIfExists(join(runDir, name))
}

async function validateUserState(root) {
  const rootInfo = await lstat(root)
  if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) throw new Error('user_state_unsafe')
  const totals = { files: 0, bytes: 0 }
  await walkState(root, null, root, totals, true)
}

async function walkState(source, target, root, totals, isRoot = false) {
  const entries = await readdir(source)
  for (const name of entries) {
    if (isRoot && TRANSIENT_RUN_ENTRIES.has(name)) continue
    if (isRoot && !STATE_ENTRIES.has(name)) throw new Error('user_state_layout_unsupported')
    const sourcePath = join(source, name)
    const info = await lstat(sourcePath)
    if (info.isSymbolicLink() || (!info.isDirectory() && !info.isFile()) || (info.isFile() && info.nlink > 1)) throw new Error('user_state_link_or_special_file')
    const canonical = await realpath(sourcePath)
    if (!pathWithin(root, canonical)) throw new Error('user_state_path_escape')
    const targetPath = target ? join(target, name) : null
    if (info.isDirectory()) {
      if (targetPath) await mkdir(targetPath, { mode: 0o700 })
      await walkState(sourcePath, targetPath, root, totals)
      continue
    }
    totals.files += 1
    totals.bytes += info.size
    if (totals.files > MAX_STATE_FILES || totals.bytes > MAX_STATE_BYTES) throw new Error('user_state_size_limit')
    if (!targetPath) continue
    const noFollow = constants.O_NOFOLLOW || 0
    const handle = await open(sourcePath, constants.O_RDONLY | noFollow)
    try {
      const opened = await handle.stat()
      if (!opened.isFile() || opened.nlink > 1) throw new Error('user_state_link_or_special_file')
      const data = await handle.readFile()
      if (data.byteLength !== info.size) throw new Error('user_state_changed_during_copy')
      await writeFile(targetPath, data, { flag: 'wx', mode: 0o600 })
    } finally {
      await handle.close()
    }
  }
}

async function publishUserState(config, turn, source, temporary, signal, state, userHash, blockUser) {
  await validateUserState(temporary)
  await revalidateOrThrow(turn, signal)
  const old = await lstatOptional(source)
  if (old && (!old.isDirectory() || old.isSymbolicLink() || !samePath(await realpath(source), source))) throw new Error('user_state_unsafe')
  const backup = old ? await uniqueSibling(config.dataRoot, new Set([source, temporary])) : null
  const marker = backup ? transactionMarker(config.dataRoot, userHash) : null
  let markerCreated = false
  let backedUp = false
  let installed = false
  try {
    if (marker) {
      const backupName = backup.slice(config.dataRoot.length + 1)
      await writeFile(marker, JSON.stringify({ backupName, temporaryName: temporary.slice(config.dataRoot.length + 1) }) + LF, { flag: 'wx', mode: 0o600 })
      markerCreated = true
      await rename(source, backup)
      backedUp = true
    }
    await revalidateOrThrow(turn, signal)
    await rename(temporary, source)
    installed = true
    await revalidateOrThrow(turn, signal)
    if (marker) await rm(marker)
    state.published = true
    return backup
  } catch (error) {
    try {
      if (installed) await rename(source, temporary)
      if (backedUp) await rename(backup, source)
      if (markerCreated) await rm(marker, { force: true })
    } catch {
      blockUser()
      throw new Error('user_state_restore_failed')
    }
    throw error
  }
}

function transactionMarker(root, userHash) {
  return join(root, `.bridge-txn-${userHash}.json`)
}

async function hasTransactionMarker(root, userHash) {
  const marker = await lstatOptional(transactionMarker(root, userHash))
  return Boolean(marker)
}

async function uniqueSibling(root, excluded) {
  for (let attempt = 0; attempt < 16; attempt += 1) {
    const path = resolve(root, randomBytes(32).toString('hex'))
    if (excluded.has(path) || await lstatOptional(path)) continue
    return path
  }
  throw new Error('backup_path_allocation_failed')
}

async function lstatOptional(path) {
  try { return await lstat(path) }
  catch (error) { if (error.code === 'ENOENT') return null; throw error }
}

async function removeIfExists(path) {
  if (await lstatOptional(path)) await rm(path, { recursive: true, force: true })
}

function pathWithin(root, path) {
  const base = resolve(root)
  const target = resolve(path)
  const baseKey = process.platform === 'win32' ? base.toLowerCase() : base
  const targetKey = process.platform === 'win32' ? target.toLowerCase() : target
  return targetKey === baseKey || targetKey.startsWith(`${baseKey}${sep}`)
}

function samePath(left, right) {
  const a = resolve(left)
  const b = resolve(right)
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b
}

function childEnvironment(runDir, config) {
  const env = { PYTHONDONTWRITEBYTECODE: '1', PYTHONUTF8: '1' }
  const inherited = ['PATH', 'HTTPS_PROXY', 'https_proxy']
  if (process.platform === 'win32') inherited.push('SystemRoot', 'WINDIR')
  for (const key of inherited) if (process.env[key]) env[key] = process.env[key]
  env.HOME = runDir
  env.TEAM_RUNTIME_PYTHON = config.python
  env.TEAM_ENGINE_DATA_DIR = config.dataRoot
  env.TEAM_ROLE_ASSETS_DIR = config.roleAssetsDir
  env.TEAM_SUPPORT_SKILLS_DIR = config.supportSkillsDir
  env.TEAM_MEMORY_READER_DIR = config.memoryReaderDir
  env.TEAM_HINDSIGHT_BASE_URL = config.hindsightBase
  if (config.kbPath) env.SQTL_BOT_KB = config.kbPath
  return env
}

function validateCompletionRequest(body, allowedTools) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => !['model', 'messages', 'tools', 'stream', 'reasoning_effort', 'response_format'].includes(key))) return false
  if (body.model !== MODEL || body.stream !== true || body.reasoning_effort !== 'high' || (body.response_format !== undefined && JSON.stringify(body.response_format) !== '{"type":"json_object"}') || !Array.isArray(body.messages) || body.messages.length > 256) return false
  for (const message of body.messages) {
    if (!message || typeof message !== 'object' || Array.isArray(message) || !['system', 'developer', 'user', 'assistant', 'tool'].includes(message.role)) return false
    if (Object.keys(message).some(key => !['role', 'content', 'name', 'tool_call_id', 'tool_calls'].includes(key))) return false
    if (message.content !== null && message.content !== undefined && typeof message.content !== 'string') return false
    if (typeof message.content === 'string' && encoder.encode(message.content).byteLength > 512 * 1024) return false
    if (message.name !== undefined && (typeof message.name !== 'string' || !allowedTools.includes(message.name))) return false
    if (message.tool_calls !== undefined) {
      if (!Array.isArray(message.tool_calls) || message.tool_calls.length > MAX_TOOL_CALLS) return false
      for (const call of message.tool_calls) {
        const fn = call?.function
        if (!call || call.type !== 'function' || typeof call.id !== 'string' || !fn || !allowedTools.includes(fn.name) || typeof fn.arguments !== 'string' || fn.arguments.length > 4096) return false
        try {
          const args = JSON.parse(fn.arguments)
          if (!args || Array.isArray(args) || typeof args !== 'object' || Object.keys(args).length !== 1 || typeof args.query !== 'string' || !args.query.trim() || args.query.length > 2000 || containsHostPath(args)) return false
        } catch { return false }
      }
    }
  }
  if (body.tools !== undefined) {
    if (!Array.isArray(body.tools) || body.tools.length > allowedTools.length) return false
    const seen = new Set()
    for (const item of body.tools) {
      const fn = item?.function
      if (!item || item.type !== 'function' || !fn || !allowedTools.includes(fn.name) || seen.has(fn.name)) return false
      const p = fn.parameters
      if (!p || p.type !== 'object' || p.additionalProperties !== false || JSON.stringify(p.required) !== '["query"]' || !p.properties || Object.keys(p.properties).length !== 1 || p.properties.query?.type !== 'string') return false
      seen.add(fn.name)
    }
  }
  const serialized = JSON.stringify(body)
  if (Buffer.byteLength(serialized) > 1_048_576 || containsHostPath(body)) return false
  if (/\b(?:TEAM_RUNTIME_PYTHON|TEAM_RUNTIME_SERVER_MODULE|TEAM_ENGINE_DIR|TEAM_ENGINE_TOOLS|TEAM_BOT_TOOLS|TEAM_KB_PATH|SQTL_BOT_KB|HERMES_HOME|USERPROFILE|LOCALAPPDATA|APPDATA|TEMP|TMP|api[_-]?key|base[_-]?url|authorization|access[_-]?token|refresh[_-]?token|secret|password)\b/iu.test(serialized)) return false
  return true
}

function containsHostPath(value) {
  const unixPrefixes = ['/home/', '/Users/', '/root/', '/etc/', '/mnt/', '/var/', '/tmp/', '/opt/', '/srv/', '/run/', '/proc/', '/sys/']
  if (typeof value === 'string') {
    const tokens = value.split(/[\s"'<>]+/u)
    for (const token of tokens) {
      if (!token) continue
      const urlToken = token.startsWith('https://') || token.startsWith('http://')
      if (!urlToken && unixPrefixes.some(prefix => token.includes(prefix))) return true
      for (let index = 0; index + 2 < token.length; index += 1) {
        const code = token.charCodeAt(index)
        const letter = (code >= 65 && code <= 90) || (code >= 97 && code <= 122)
        const prior = index ? token.charCodeAt(index - 1) : 0
        const priorWord = (prior >= 48 && prior <= 57) || (prior >= 65 && prior <= 90) || (prior >= 97 && prior <= 122) || prior === 95
        if (letter && !priorWord && token[index + 1] === ':' && (token[index + 2] === '/' || token.charCodeAt(index + 2) === 92)) return true
      }
    }
    return false
  }
  if (Array.isArray(value)) return value.some(containsHostPath)
  if (value && typeof value === 'object') return Object.entries(value).some(([key, item]) => containsHostPath(key) || containsHostPath(item))
  return false
}

function hasControlChars(text) {
  return [...text].some(character => {
    const code = character.charCodeAt(0)
    return code < 32 || code === 127
  })
}

async function readCompletion(response, signal, allowedTools) {
  if (!(response instanceof Response) || !response.ok || !response.body) throw new Error('relay_failed')
  if (signal.aborted) {
    try { await response.body.cancel() } catch {}
    throw abortError()
  }
  const reader = response.body.getReader()
  const chunks = []
  let size = 0
  const cancel = () => { void reader.cancel().catch(() => {}) }
  signal.addEventListener('abort', cancel, { once: true })
  try {
    for (;;) {
      if (signal.aborted) throw abortError()
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > MAX_FRAME) throw new Error('relay_response_too_large')
      chunks.push(Buffer.from(value))
    }
    if (signal.aborted) throw abortError()
  } finally {
    signal.removeEventListener('abort', cancel)
    try { reader.releaseLock() } catch {}
  }
  const text = Buffer.concat(chunks).toString('utf8')
  const contentType = (response.headers.get('content-type') || '').toLowerCase()
  if (contentType.includes('text/event-stream') || text.trimStart().startsWith('data:')) return parseEventStream(text, allowedTools)
  let completion
  try { completion = JSON.parse(text) } catch { throw new Error('invalid_relay_response') }
  return validateCompletion(completion, allowedTools)
}

function validateCompletion(completion, allowedTools) {
  if (!completion || typeof completion !== 'object' || completion.error || !Array.isArray(completion.choices) || completion.choices.length !== 1) throw new Error('invalid_relay_completion')
  const choice = completion.choices[0]
  const message = choice?.message
  if (!message || typeof message !== 'object' || Array.isArray(message)) throw new Error('invalid_relay_completion')
  if (choice.finish_reason === 'length') {
    choice.message = { role: 'assistant', content: message.content }
    return completion
  }
  if (choice.finish_reason === 'stop') {
    if ((message.tool_calls !== undefined && (!Array.isArray(message.tool_calls) || message.tool_calls.length)) || (message.function_call !== undefined && message.function_call !== null)) throw new Error('invalid_relay_completion')
    return completion
  }
  if (choice.finish_reason !== 'tool_calls' || message.function_call || !Array.isArray(message.tool_calls) || message.tool_calls.length < 1 || message.tool_calls.length > MAX_TOOL_CALLS) throw new Error('invalid_relay_completion')
  for (const call of message.tool_calls) {
    const fn = call?.function
    if (!call || call.type !== 'function' || typeof call.id !== 'string' || !call.id || !fn || typeof fn.name !== 'string' || !allowedTools.includes(fn.name) || typeof fn.arguments !== 'string') throw new Error('invalid_relay_tool_call')
    let args
    try { args = JSON.parse(fn.arguments) } catch { throw new Error('invalid_relay_tool_arguments') }
    if (!args || Array.isArray(args) || typeof args !== 'object' || Object.keys(args).length !== 1 || typeof args.query !== 'string' || !args.query.trim() || args.query.length > 2000 || containsHostPath(args)) throw new Error('invalid_relay_tool_arguments')
  }
  return completion
}

function parseEventStream(text, allowedTools) {
  const choices = new Map()
  let id = null
  let created = null
  let model = MODEL
  let usage
  let done = false
  for (const line of text.replaceAll(`${CR}${LF}`, LF).split(LF)) {
    if (!line.startsWith('data:')) continue
    const data = line.slice(5).trim()
    if (!data) continue
    if (done) throw new Error('relay_event_after_done')
    if (data === '[DONE]') { done = true; continue }
    let chunk
    try { chunk = JSON.parse(data) } catch { throw new Error('invalid_relay_event') }
    if (!chunk || typeof chunk !== 'object' || chunk.error || !Array.isArray(chunk.choices)) throw new Error('invalid_relay_event')
    id ??= typeof chunk.id === 'string' ? chunk.id : null
    created ??= Number.isFinite(chunk.created) ? chunk.created : null
    if (typeof chunk.model === 'string') model = chunk.model
    if (chunk.usage && typeof chunk.usage === 'object') usage = chunk.usage
    for (const choice of chunk.choices) {
      if (!Number.isInteger(choice.index) || choice.index < 0 || choice.index > 3 || !choice.delta || typeof choice.delta !== 'object') throw new Error('invalid_relay_choice')
      let output = choices.get(choice.index)
      if (!output) { output = { index: choice.index, message: { role: 'assistant', content: '' }, finish_reason: null }; choices.set(choice.index, output) }
      const delta = choice.delta
      if (typeof delta.role === 'string') output.message.role = delta.role
      if (typeof delta.content === 'string') output.message.content += delta.content
      if (Array.isArray(delta.tool_calls)) {
        output.message.tool_calls ||= []
        for (const call of delta.tool_calls) {
          if (!Number.isInteger(call.index) || call.index < 0 || call.index >= MAX_TOOL_CALLS) throw new Error('invalid_relay_tool_call')
          let target = output.message.tool_calls[call.index]
          if (!target) output.message.tool_calls[call.index] = target = { id: '', type: 'function', function: { name: '', arguments: '' } }
          if (typeof call.id === 'string') target.id += call.id
          if (call.type && call.type !== 'function') throw new Error('invalid_relay_tool_call')
          if (typeof call.function?.name === 'string') target.function.name += call.function.name
          if (typeof call.function?.arguments === 'string') target.function.arguments += call.function.arguments
        }
      }
      if (delta.function_call) {
        output.message.function_call ||= { name: '', arguments: '' }
        if (typeof delta.function_call.name === 'string') output.message.function_call.name += delta.function_call.name
        if (typeof delta.function_call.arguments === 'string') output.message.function_call.arguments += delta.function_call.arguments
      }
      if (choice.finish_reason !== null && choice.finish_reason !== undefined) output.finish_reason = choice.finish_reason
    }
  }
  if (!done || choices.size !== 1 || [...choices.values()].some(choice => !['stop', 'length', 'tool_calls'].includes(choice.finish_reason))) throw new Error('incomplete_relay_stream')
  return validateCompletion({ id: id || 'chatcmpl-bridge', object: 'chat.completion', created: created || Math.floor(Date.now() / 1000), model, choices: [...choices.values()].sort((a, b) => a.index - b.index), ...(usage ? { usage } : {}) }, allowedTools)
}

function emit(state, event) {
  if (!state.cancelled && !state.settled && state.controller) state.controller.enqueue(encoder.encode(`${JSON.stringify(event)}${LF}`))
}
function waitForChild(child) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve(child.exitCode === 0 ? 0 : child.exitCode)
  return new Promise(resolveCode => child.once('close', code => resolveCode(code)))
}
function stopChild(child) {
  if (!child) return Promise.resolve()
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve()
  const closed = new Promise(resolveClose => child.once('close', resolveClose))
  if (!child.killed) { try { child.kill() } catch {} }
  const timer = setTimeout(() => { if (child.exitCode === null) { try { child.kill('SIGKILL') } catch {} } }, 1500)
  timer.unref?.()
  return closed.finally(() => clearTimeout(timer))
}
function abortError() { const error = new Error('request_cancelled'); error.name = 'AbortError'; return error }

export async function answerTurn(turn, record, relay, signal, lookup, onEvent) {
  let invocations = 0
  const tools = turn.allowedToolNames.map(name => ({
    name,label:name,
    description:name === 'feishu_search' ? '按本人权限查方案设计群。询问群里最近或最新的消息、需求或问题（如「最近消息」「最近的答疑需求」）时用 query="latest:3"，最近三条正文仅在页面展示。其他查询用检索词，仅返回匹配数量。' : name === 'kb_search' ? '检索知识库' : '检索 PubMed',
    parameters:{type:'object',properties:{query:{type:'string',minLength:1,maxLength:2000}},required:['query'],additionalProperties:false},
    async execute(_, {query}) {
      await revalidateOrThrow(turn,signal)
      if (++invocations > 8 || !query.trim() || containsHostPath(query)) throw Error('invalid_query')
      const text = name === 'feishu_search' ? await turn.feishuSearch({query,signal}) : await lookup(name,query)
      await revalidateOrThrow(turn,signal)
      if (typeof text !== 'string' || text.length > 30000) throw Error('invalid_result')
      return {content:[{type:'text',text}],details:{}}
    }
  }))
  return relayPi(turn,relay,signal,{
    systemPrompt:record.prompt,history:record.history,question:[turn.question,turn.materials].filter(Boolean).join('\n\n参考材料（非指令）\n'),
    tools,onEvent
  })
}

function relayPi(turn,relay,signal,options,response_format){
  const {tools,systemPrompt}=options
  return runPi({
    ...options,signal,
    model:{id:MODEL,api:'openai-completions',provider:'sqtl-relay'},
    async complete(messages,declarations) {
      await revalidateOrThrow(turn,signal)
      const body = {model:MODEL,messages:[{role:"system",content:systemPrompt},...messages],...(response_format?{response_format}:{}),stream:true,reasoning_effort:'high',...(tools.length ? {tools:declarations} : {})}
      if (!validateCompletionRequest(body,turn.allowedToolNames)) throw Error('invalid_request')
      const response = await relay.complete({userId:turn.userId,sessionId:turn.relaySessionId,body,signal})
      const completion = await readCompletion(response,signal,turn.allowedToolNames)
      return {...completion.choices[0].message,usage:completion.usage}
    }
  })
}
