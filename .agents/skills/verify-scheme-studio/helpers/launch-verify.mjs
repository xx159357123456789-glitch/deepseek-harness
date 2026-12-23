// 售前方案台验证启动器（verify-scheme-studio 技能专用辅助，非业务代码）。
// 与生产启动（node scheme-studio/serve.mjs，用户入口 8143）的三点差别：
//   1. 隔离：默认端口 63443（避开 8143/61435/62462/3195/4273/4300/8443）、独立数据目录
//      <repo>/.verify-data（可整体删除）。数据集 SQLite 指向目录内全新空库
//      （dataset-library.mjs 建表 IF NOT EXISTS），绝不指向/复制 scheme-studio/data/dataset-preferred.sqlite。
//   2. 离线：注入 llmFactory 离线桩（chat 一律抛错——geo-survey 按产品降级逻辑走单轮本地索引
//      检索 mode:'fallback'，其余 AI 端点诚实报错）；PubMed / FAERS / 在线数据集核验 / 飞书台账
//      刷新四路外呼全部换成拒网桩；MIMIC 凭据清空（数据查询降级 DB_NOT_CONFIGURED）、对照代理
//      关闭。精选库与 GEO 全量索引按产品默认路径只读加载（强制删除环境变量覆盖）。
//   3. 留痕：启动成功后写 <dataDir>/instance.json（port/pid/数据目录/启动时间）——doctor.mjs
//      据此把「我们的验证实例」与「8143 用户入口 / 冒名服务」区分开。
// 用法（工作目录任意，路径按脚本定位仓库根）：
//   node D:/sqtl/.agents/skills/verify-scheme-studio/helpers/launch-verify.mjs            # 复用现有验证数据
//   node D:/sqtl/.agents/skills/verify-scheme-studio/helpers/launch-verify.mjs --fresh    # 先清空验证数据目录
// 环境变量：SQTL_VERIFY_PORT（默认 63443，占用时换邻近端口并记录，不杀占用进程）、
//           SQTL_VERIFY_DATA（默认 <repo>/.verify-data，必须在仓库根下且不得进入 scheme-studio/）。
// 就绪信号（stdout）：SQTL-VERIFY READY http://127.0.0.1:<port>/
// 收尾：Ctrl+C 或按端口认领 PID 杀（不按进程名杀）。SIGINT/SIGTERM 优雅关闭。

import {resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {rm, mkdir, writeFile} from 'node:fs/promises';

const helpersDir = fileURLToPath(new URL('.', import.meta.url));
const repoRoot = resolve(helpersDir, '..', '..', '..', '..'); // helpers → verify-scheme-studio → skills → .agents → D:/sqtl
const fresh = process.argv.includes('--fresh');
const port = Number(process.env.SQTL_VERIFY_PORT || 63443);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('SQTL-VERIFY ERROR: SQTL_VERIFY_PORT must be an integer 1..65535.');
  process.exit(1);
}
const FORBIDDEN_PORTS = [8143, 61435, 62462, 3195, 4273, 4300, 8443];
if (FORBIDDEN_PORTS.includes(port)) {
  console.error(`SQTL-VERIFY ERROR: port ${port} is reserved (user entry 8143 / other live services). Pick a neighbor port.`);
  process.exit(1);
}
const dataDirectory = resolve(process.env.SQTL_VERIFY_DATA || `${repoRoot}${sep}.verify-data`);
const schemeStudioDir = resolve(repoRoot, 'scheme-studio') + sep;
if (!dataDirectory.startsWith(repoRoot + sep) || dataDirectory.startsWith(schemeStudioDir)) {
  console.error(`SQTL-VERIFY ERROR: data dir must live under the repo root (${repoRoot}) but never inside scheme-studio/ (protects scheme-studio/data/dataset-preferred.sqlite).`);
  process.exit(1);
}
const datasetDbPath = resolve(dataDirectory, 'dataset-verify.sqlite');
const productDbPath = resolve(repoRoot, 'scheme-studio', 'data', 'dataset-preferred.sqlite');
if (datasetDbPath === productDbPath) {
  console.error('SQTL-VERIFY ERROR: refusing to point the dataset library at the product database.');
  process.exit(1);
}

// 环境卫生：只影响本进程。产品默认资产路径（精选库 D:/sqtl/assets/GEO/curated-library.jsonl、
// GEO 全量索引 D:/claude/taolu/assets/GEO/geo-datasets.jsonl、暴露标准件）只读加载；
// MIMIC 凭据清空 → 数据查询按产品降级回 DB_NOT_CONFIGURED，不碰内网 PG；
// 台账刷新整机关闭（刷新按钮回 403，不碰飞书）。
delete process.env.GEO_LIBRARY_PATH;
delete process.env.CURATED_LIBRARY_PATH;
delete process.env.EXPOSURE_BLOCKS_PATH;
delete process.env.MIMIC_ORIGINAL_UPSTREAM;
delete process.env.MIMIC_PG_HOST;
delete process.env.MIMIC_PG_DATABASE;
delete process.env.MIMIC_PG_USER;
delete process.env.MIMIC_PG_USERNAME;
delete process.env.MIMIC_PG_PASSWORD;
delete process.env.FAERS_ADAPTER_BASE;
delete process.env.ADMISSION_STRICT;
process.env.LEDGER_SYNC_DISABLED = '1';

const OFFLINE_MODEL_MSG = '验证实例已禁用模型调用（verify-scheme-studio 离线桩）';
const refuseFetch = (label) => async (url) => {
  throw new Error(`验证实例已禁用外网请求（${label}）：${String(url).slice(0, 120)}`);
};

const {createApp} = await import(`file://${resolve(repoRoot, 'scheme-studio', 'serve.mjs').replace(/\\/g, '/')}`);

if (fresh) {
  await rm(dataDirectory, {recursive: true, force: true, maxRetries: 4, retryDelay: 200});
  console.error(`SQTL-VERIFY: cleared ${dataDirectory}`);
}
await mkdir(resolve(dataDirectory, 'output'), {recursive: true});

// createApp(opts) 直接返回 http.Server（serve.mjs 契约，非 {server} 包装）。
const server = createApp({
  outputDir: resolve(dataDirectory, 'output'),
  datasetLibraryPath: datasetDbPath,
  llmFactory: () => ({chat: async () => { throw new Error(OFFLINE_MODEL_MSG); }}),
  pubmedFetchImpl: refuseFetch('NCBI/PubMed'),
  faersForwardFetchImpl: refuseFetch('FAERS 内网后端'),
  verifyDataset: async () => { throw new Error('验证实例已禁用在线数据集核验（verify-scheme-studio：仅本地离线路径）'); },
  ledgerSync: async () => { throw new Error('验证实例已禁用台账刷新（verify-scheme-studio）'); },
  resultsDir: resolve(dataDirectory, 'mimic-results'),
  mimicProxyQuiet: true,
});

server.on('error', (error) => {
  if (error && error.code === 'EADDRINUSE') {
    console.error(`SQTL-VERIFY ERROR: port ${port} is in use — do NOT kill the occupier. Set SQTL_VERIFY_PORT to a neighbor port and record the change.`);
  } else {
    console.error(`SQTL-VERIFY ERROR: cannot start verify instance: ${error && error.message}`);
  }
  process.exit(1);
});

server.listen(port, '127.0.0.1', async () => {
  await writeFile(
    resolve(dataDirectory, 'instance.json'),
    JSON.stringify({port, pid: process.pid, dataDir: dataDirectory, startedAt: new Date().toISOString()}, null, 2),
  );
  console.log(`SQTL-VERIFY READY http://127.0.0.1:${port}/`);
  console.error(`SQTL-VERIFY: data dir ${dataDirectory}; dataset db ${datasetDbPath} (fresh empty); offline stubs on (model/PubMed/FAERS/dataset-review/ledger-sync); user entry 8143 untouched.`);
});

let closing = false;
const shutdown = () => {
  if (closing) return;
  closing = true;
  try {
    server.close();
    server.closeAllConnections?.();
  } catch {}
  process.exit(0);
};
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, shutdown);
