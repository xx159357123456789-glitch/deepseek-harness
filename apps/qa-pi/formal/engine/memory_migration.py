"""Idempotent migration of reviewed QA memory assets into the isolated loopback Hindsight service and engine run directories.

The migration reads a reviewed package (JSONL, one asset per line), refuses
any record still carrying host paths, local accounts, or credential-shaped
text, then writes Hindsight experience banks with deterministic document
ids and merges records into the target run directory's role-assets.json.
Re-running with the same package performs no new writes.

Subcommands:
  migrate     apply a reviewed package to one user run directory
  verify      run candidate.run_turn with a scripted proposal and prove recall
  count       report per-bank valid memory counts
  serve-stub  test-only loopback Hindsight stand-in with deterministic recall
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

DEFAULT_BASE = "http://127.0.0.1:18889"
MANIFEST = "role-assets.json"
CHANGELOG = "role-changes.jsonl"
GENERAL_BANK = "方案答疑通用带教"
SOURCE_DEFAULT_BANK = "onboarding-memory-local"
ALLOWED_HOSTS = {"127.0.0.1", "localhost", "::1"}
FORBIDDEN_STUB_PORTS = {5433, 5434}
ASSET_ID = re.compile(r"^[0-9a-z][0-9a-z-]{0,31}$")
DOCUMENT_KEY = re.compile(r"^onboarding-[0-9a-f]{32}$")
CONTENT_LIMIT = 6000
SCOPE_LIMIT = 300
CONDITIONS_LIMIT = 2000
EXPERIENCE_SCOPE = "方案答疑经历"
EXPERIENCE_TITLE = "历史经历"

SCRUB_PATTERNS = (
    ("local-account", re.compile(r"xiaozhan", re.IGNORECASE)),
    ("windows-path", re.compile(r"(?i)(?<![A-Za-z0-9])[A-Z]:(?:\\|/)")),
    ("unc-path", re.compile(r"\\\\[^\\\s]+(?:\\[^\\\s]+)+")),
    ("unix-path", re.compile(r"(?i)/(?:users|home|var|opt|etc|tmp)/")),
    ("credential-text", re.compile(r"(?i)\b(app_token|api_key|access_token|refresh_token|client_secret|password|bearer)\b")),
    ("phone-number", re.compile(r"(?<!\d)1[3-9]\d{9}(?!\d)")),
    ("email", re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")),
)


def fail(message: str) -> None:
    raise SystemExit(f"memory-migration: {message}")


def base_url(override: str | None) -> str:
    raw = override or os.environ.get("TEAM_HINDSIGHT_BASE_URL") or DEFAULT_BASE
    parsed = urllib.parse.urlsplit(raw)
    if parsed.scheme != "http" or parsed.hostname not in ALLOWED_HOSTS or parsed.username or parsed.password:
        fail("Hindsight 地址必须是本机 HTTP 回环地址；未发送任何内容。")
    if parsed.path or parsed.query or parsed.fragment:
        fail("Hindsight 地址只能包含本机地址和端口。")
    if parsed.port in FORBIDDEN_STUB_PORTS:
        fail(f"端口 {parsed.port} 是本地记忆数据库端口，禁止作为 Hindsight 服务地址。")
    return raw.rstrip("/")


def request(method: str, base: str, path: str, payload: dict[str, Any] | None = None, bank_id: str | None = None) -> dict[str, Any]:
    url = f"{base}/v1/default" + (f"/banks/{urllib.parse.quote(bank_id, safe='')}" if bank_id is not None else "") + path
    body = None if payload is None else json.dumps(payload, ensure_ascii=False).encode("utf-8")
    headers = {"Content-Type": "application/json"}
    api_key = os.environ.get("SQTL_MEMORY_API_KEY")
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    http_request = urllib.request.Request(url, data=body, headers=headers, method=method)
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), urllib.request.HTTPRedirectHandler())
    try:
        with opener.open(http_request, timeout=60) as response:
            raw = response.read()
    except urllib.error.HTTPError as error:
        fail(f"本机 Hindsight 请求失败，HTTP {error.code}。")
    except (urllib.error.URLError, TimeoutError, OSError) as error:
        fail(f"无法连接本机 Hindsight 服务：{error}")
    if not raw:
        return {}
    try:
        result = json.loads(raw)
    except json.JSONDecodeError:
        fail("本机 Hindsight 返回了无法识别的响应。")
    if not isinstance(result, dict):
        fail("本机 Hindsight 响应格式异常。")
    return result


def bank_id_for(bank: str) -> str:
    scope = hashlib.sha256(" ".join(bank.split()).casefold().encode("utf-8")).hexdigest()[:16]
    return f"onboarding-project-{scope}"


def document_key(bank: str, memory_id: str) -> str:
    scope = bank_id_for(bank)[len("onboarding-project-"):]
    return f"onboarding-{scope}{hashlib.sha256(f'{bank}/{memory_id}'.encode()).hexdigest()[:16]}"


def scrub_guard(value: str, where: str) -> None:
    for name, pattern in SCRUB_PATTERNS:
        if pattern.search(value):
            fail(f"{where} 含有禁止迁移内容（{name}），整包拒绝写入。")


def bounded(value: Any, field: str, limit: int, where: str) -> str:
    if not isinstance(value, str) or not value.strip():
        fail(f"{where} 缺少 {field}。")
    if len(value) > limit:
        fail(f"{where} 的 {field} 超过 {limit} 字上限。")
    return value.strip()


def load_package(path: Path) -> list[dict[str, Any]]:
    if not path.is_file():
        fail(f"迁移包不存在：{path}")
    rows = []
    seen_ids: set[str] = set()
    for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        if not line.strip():
            continue
        where = f"迁移包第 {number} 行"
        try:
            row = json.loads(line)
        except json.JSONDecodeError:
            fail(f"{where} 不是 JSON。")
        if not isinstance(row, dict) or row.get("kind") not in {"method", "knowledge", "experience"}:
            fail(f"{where} 的 kind 必须是 method、knowledge 或 experience。")
        asset_id = row.get("asset_id")
        if not isinstance(asset_id, str) or ASSET_ID.fullmatch(asset_id) is None:
            fail(f"{where} 的 asset_id 只允许小写字母、数字和连字符（1-32 字）。")
        if asset_id in seen_ids:
            fail(f"{where} 的 asset_id 重复。")
        seen_ids.add(asset_id)
        if row["kind"] == "experience":
            bank = bounded(row.get("hindsight_bank"), "hindsight_bank", 200, where)
            entries = row.get("entries")
            if not isinstance(entries, list) or not entries:
                fail(f"{where} 的 experience 条目为空。")
            checked_entries = []
            for entry in entries:
                if not isinstance(entry, dict):
                    fail(f"{where} 的条目不是对象。")
                memory_id = bounded(entry.get("memory_id"), "memory_id", 80, where)
                content = bounded(entry.get("content"), "content", CONTENT_LIMIT, where)
                scrub_guard(content, where)
                checked_entries.append({"memory_id": memory_id, "content": content})
            rows.append({"kind": "experience", "asset_id": asset_id, "hindsight_bank": bank, "entries": checked_entries})
            continue
        title = bounded(row.get("title"), "title", SCOPE_LIMIT, where)
        scope = bounded(row.get("scope"), "scope", SCOPE_LIMIT, where)
        content = bounded(row.get("content"), "content", CONTENT_LIMIT, where)
        conditions = row.get("conditions", "")
        if not isinstance(conditions, str) or len(conditions) > CONDITIONS_LIMIT:
            fail(f"{where} 的 conditions 超过 {CONDITIONS_LIMIT} 字上限。")
        scrub_guard(" ".join((title, scope, conditions, content)), where)
        rows.append({"kind": row["kind"], "asset_id": asset_id, "title": title, "scope": scope, "conditions": conditions.strip(), "content": content})
    if not rows:
        fail("迁移包没有任何条目。")
    return rows


def run_dir_for(data_dir: Path, user_id: str) -> Path:
    if not isinstance(user_id, str) or not user_id.strip():
        fail("user-id 不能为空。")
    run = (data_dir / hashlib.sha256(user_id.encode("utf-8")).hexdigest()).resolve()
    if run.parent != data_dir.resolve() or len(run.name) != 64 or any(char not in "0123456789abcdef" for char in run.name):
        fail("run 目录必须是 data-dir 下的 64 位小写十六进制身份目录。")
    return run


def load_manifest(run: Path) -> dict[str, Any]:
    path = run / MANIFEST
    if not path.exists():
        return {"version": 1, "records": []}
    data = json.loads(path.read_text(encoding="utf-8"))
    if data.get("version") != 1 or not isinstance(data.get("records"), list):
        fail(f"{path} 不是有效的角色资产清单。")
    return data


def save_json(path: Path, value: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    temporary.replace(path)


def asset_body(row: dict[str, Any]) -> str:
    return "\n".join([f"# {row['title']}", "", f"范围：{row['scope']}\n条件：{row['conditions']}", "", row["content"], ""])


def asset_relpath(kind: str, asset_id: str) -> str:
    if kind == "method":
        return f"skills/{asset_id}/SKILL.md"
    return f"knowledge/{asset_id}.md"


def migrate(args: argparse.Namespace) -> None:
    rows = load_package(Path(args.package))
    base = base_url(args.base)
    run = run_dir_for(Path(args.data_dir).resolve(), args.user_id)
    run.mkdir(parents=True, exist_ok=True)
    manifest = load_manifest(run)
    records = manifest["records"]
    by_id = {record.get("id"): record for record in records if isinstance(record, dict)}
    applied_banks = applied_assets = skipped = 0
    for row in rows:
        if row["kind"] != "experience":
            existing = by_id.get(row["asset_id"])
            if existing is not None:
                if existing.get("kind") != row["kind"]:
                    fail(f"资产 {row['asset_id']} 已存在但种类不同，拒绝覆盖。")
                rel = asset_relpath(row["kind"], row["asset_id"])
                path = run / rel
                body = asset_body(row)
                if path.is_file() and path.read_text(encoding="utf-8") == body:
                    skipped += 1
                    continue
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(body, encoding="utf-8", newline="\n")
                applied_assets += 1
                continue
            rel = asset_relpath(row["kind"], row["asset_id"])
            path = run / rel
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(asset_body(row), encoding="utf-8", newline="\n")
            records.append({
                "id": row["asset_id"], "kind": row["kind"], "scope": row["scope"], "title": row["title"],
                "version": 1, "active": True, "file": rel, "conditions": row["conditions"],
            })
            applied_assets += 1
            continue
        bank = row["hindsight_bank"]
        bank_id = bank_id_for(bank)
        existing = by_id.get(row["asset_id"])
        if existing is not None and existing.get("kind") != "experience":
            fail(f"资产 {row['asset_id']} 已存在但种类不同，拒绝覆盖。")
        wrote = False
        for entry in row["entries"]:
            key = document_key(bank, entry["memory_id"])
            query = urllib.parse.urlencode({"document_id": key, "state": "valid", "limit": 1, "offset": 0})
            found = request("GET", base, f"/memories/list?{query}", bank_id=bank_id)
            items = found.get("items", found.get("memories", found.get("results", [])))
            if isinstance(items, list) and items:
                skipped += 1
                continue
            result = request("POST", base, "/memories", {"items": [{"content": entry["content"], "document_id": key}], "async": False}, bank_id)
            if result.get("success") is not True:
                fail(f"Hindsight 未确认写入 bank {bank_id} 的条目 {entry['memory_id']}。")
            wrote = True
        if existing is None:
            records.append({
                "id": row["asset_id"], "kind": "experience", "scope": EXPERIENCE_SCOPE, "title": EXPERIENCE_TITLE,
                "version": 1, "active": True, "hindsight_bank": bank,
            })
            applied_banks += 1
        elif wrote:
            applied_banks += 1
    manifest_changed = applied_banks or applied_assets
    if manifest_changed:
        save_json(run / MANIFEST, manifest)
        with (run / CHANGELOG).open("a", encoding="utf-8") as stream:
            stream.write(json.dumps({
                "type": "migration", "package": Path(args.package).name,
                "applied_experiences": applied_banks, "applied_assets": applied_assets, "skipped_existing": skipped,
            }, ensure_ascii=False) + "\n")
    print(json.dumps({
        "run_dir": str(run), "applied_experiences": applied_banks, "applied_assets": applied_assets,
        "skipped_existing": skipped, "records": len(records),
    }, ensure_ascii=False))


def verify(args: argparse.Namespace) -> None:
    data_dir = Path(os.environ.get("TEAM_ENGINE_DATA_DIR", "")).resolve()
    if not data_dir.is_dir():
        fail("TEAM_ENGINE_DATA_DIR 无效。")
    run = run_dir_for(data_dir, args.user_id)
    if args.run_dir:
        run = Path(args.run_dir).resolve()
    os.environ.setdefault("TEAM_HINDSIGHT_BASE_URL", args.base or DEFAULT_BASE)
    if os.environ.get("TEAM_HINDSIGHT_BASE_URL") != DEFAULT_BASE:
        fail("candidate 引擎要求 TEAM_HINDSIGHT_BASE_URL 必须是 http://127.0.0.1:18889。")
    os.environ.setdefault("HINDSIGHT_BASE_URL", DEFAULT_BASE)
    os.environ.setdefault("NO_PROXY", "localhost,127.0.0.1")
    os.environ.setdefault("no_proxy", "localhost,127.0.0.1")
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import candidate

    manifest = load_manifest(run)
    active_ids = {record.get("id") for record in manifest["records"] if record.get("active") is True}
    use_id = args.use_asset_id
    if use_id and use_id not in active_ids:
        fail(f"--use-asset-id {use_id} 不在有效资产中。")
    if not use_id:
        use_id = next((record["id"] for record in manifest["records"] if record.get("kind") == "method" and record.get("active") is True), None)

    def complete(messages, tools, **options):
        proposal = {
            "blocked_role_change": False, "support_skills": [], "needs_recall": bool(args.query),
            "recall_query": args.query or "", "use_asset_ids": [use_id] if use_id else [],
            "apply_change_indices": [], "changes": [],
        }
        return {"choices": [{"finish_reason": "stop", "message": {"content": json.dumps(proposal, ensure_ascii=False)}}]}

    captured: dict[str, str] = {}

    def respond(prompt, history):
        captured["prompt"] = prompt
        return "已结合当前有效资产与历史经历完成本轮作答（迁移验证固定答复）。"

    result = candidate.run_turn(run, args.question, args.session, complete, respond=respond)
    prompt = captured.get("prompt", "")
    evidence = result.get("evidence", {})
    recalled = evidence.get("hindsight_results", 0)
    checks: dict[str, bool] = {
        "recall_nonzero": recalled >= 1 if not args.expect_zero else recalled == 0,
        "expect_text": not args.expect or args.expect in prompt,
        "method_loaded": not use_id or any(row.get("id") == use_id and row.get("kind") == "method" for row in evidence.get("loaded_assets", [])),
        "no_teach_markers": all(marker not in prompt for marker in ("教你：", "【项目：", "[experience:", "onboarding-")),
        "no_scrub_hits": not any(pattern.search(prompt) for _, pattern in SCRUB_PATTERNS),
    }
    verdict = {
        "run_dir": str(run), "recall_results": recalled, "loaded_assets": evidence.get("loaded_assets", []),
        "hindsight_recalled": evidence.get("hindsight_recalled", []), "checks": checks,
        "prompt_chars": len(prompt), "passed": all(checks.values()),
    }
    print(json.dumps(verdict, ensure_ascii=False))
    if not verdict["passed"]:
        raise SystemExit(1)


def count(args: argparse.Namespace) -> None:
    base = base_url(args.base)
    listing = request("GET", base, "/banks")
    banks = listing.get("banks", [])
    report = []
    for bank in banks:
        name = bank.get("name") if isinstance(bank, dict) else str(bank)
        if not name:
            continue
        found = request("GET", base, "/memories/list?state=valid&limit=1", bank_id=name)
        report.append({"bank": name, "valid_memories": found.get("total", len(found.get("items", [])))})
    print(json.dumps({"banks": report, "total_banks": len(report)}, ensure_ascii=False))


class StubState:
    def __init__(self, store: Path):
        self.store = store
        self.store.mkdir(parents=True, exist_ok=True)

    def bank_file(self, bank_id: str) -> Path:
        safe = hashlib.sha256(bank_id.encode()).hexdigest()[:32]
        return self.store / f"{safe}.json"

    def load(self, bank_id: str) -> dict[str, str]:
        path = self.bank_file(bank_id)
        if not path.is_file():
            return {}
        return json.loads(path.read_text(encoding="utf-8")).get("memories", {})

    def save(self, bank_id: str, memories: dict[str, str]) -> None:
        temporary = self.bank_file(bank_id).with_suffix(".tmp")
        temporary.write_text(json.dumps({"bank_id": bank_id, "memories": memories}, ensure_ascii=False), encoding="utf-8")
        temporary.replace(self.bank_file(bank_id))


def make_stub_handler(state: StubState):
    class Handler(BaseHTTPRequestHandler):
        server_version = "SQTL-Memory-Migration-Stub"
        sys_version = ""

        def log_message(self, format, *args):
            return

        def send_json(self, status, value):
            body = json.dumps(value, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def path_bank(self) -> tuple[str, str]:
            match = re.fullmatch(r"/v1/default/banks/([^/]+)(/memories(/recall|/list)?|/memories/.+)?", urllib.parse.unquote(self.path.split("?", 1)[0]))
            if match is None:
                return "", ""
            return match.group(1), (match.group(2) or "")

        def do_GET(self):
            if self.path.split("?", 1)[0] == "/v1/default/banks":
                banks = []
                for path in sorted(state.store.glob("*.json")):
                    data = json.loads(path.read_text(encoding="utf-8"))
                    banks.append({"name": data.get("bank_id", path.stem), "valid_memories": len(data.get("memories", {}))})
                return self.send_json(200, {"banks": banks, "total": len(banks), "limit": 100, "offset": 0})
            bank_id, sub = self.path_bank()
            if not bank_id:
                if self.path == "/health":
                    return self.send_json(200, {"status": "healthy", "database": "connected"})
                return self.send_json(404, {"detail": "not found"})
            memories = state.load(bank_id)
            if sub == "/memories/list":
                query = urllib.parse.parse_qs(self.path.split("?", 1)[1]) if "?" in self.path else {}
                wanted = (query.get("document_id") or [None])[0]
                items = [{"id": hashlib.sha256(key.encode()).hexdigest()[:16], "document_id": key, "text": text, "state": "valid"}
                         for key, text in memories.items() if wanted is None or key == wanted]
                return self.send_json(200, {"items": items, "total": len(items)})
            return self.send_json(404, {"detail": "not found"})

        def do_POST(self):
            bank_id, sub = self.path_bank()
            length = int(self.headers.get("Content-Length", "-1"))
            if length < 0 or length > 4 * 1024 * 1024:
                return self.send_json(400, {"detail": "invalid size"})
            payload = json.loads(self.rfile.read(length).decode("utf-8") or "{}")
            if sub == "/memories":
                memories = state.load(bank_id)
                for item in payload.get("items", []):
                    memories[item["document_id"]] = item["content"]
                state.save(bank_id, memories)
                return self.send_json(200, {"success": True})
            if sub == "/memories/recall":
                query = payload.get("query", "")
                memories = state.load(bank_id)
                grams = {query[index:index + 2] for index in range(len(query) - 1)} if len(query) > 1 else {query}
                scored = []
                for key, text in memories.items():
                    score = sum(1 for gram in grams if gram in text)
                    if score:
                        scored.append((score, key, text))
                scored.sort(reverse=True)
                results = [{"id": hashlib.sha256(key.encode()).hexdigest()[:16], "document_id": key, "text": text, "score": score}
                           for score, key, text in scored[:5]]
                return self.send_json(200, {"results": results})
            return self.send_json(404, {"detail": "not found"})

        def do_PATCH(self):
            return self.send_json(200, {"state": "invalidated"})

    return Handler


def serve_stub(args: argparse.Namespace) -> None:
    if args.port in FORBIDDEN_STUB_PORTS:
        fail(f"端口 {args.port} 是本地记忆数据库端口，替身服务禁止占用。")
    state = StubState(Path(args.store).resolve())
    ThreadingHTTPServer.allow_reuse_address = False
    server = ThreadingHTTPServer(("127.0.0.1", args.port), make_stub_handler(state))
    print(f"STUB_PORT={server.server_address[1]}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="审查后的答疑记忆迁移与召回验证工具")
    sub = parser.add_subparsers(dest="command", required=True)

    migrate_parser = sub.add_parser("migrate", help="写入审查包到指定用户运行目录")
    migrate_parser.add_argument("--package", required=True)
    migrate_parser.add_argument("--data-dir", required=True)
    migrate_parser.add_argument("--user-id", required=True)
    migrate_parser.add_argument("--base", default=None)
    migrate_parser.set_defaults(func=migrate)

    verify_parser = sub.add_parser("verify", help="用固定提案运行 candidate.run_turn 并验证召回")
    verify_parser.add_argument("--user-id", required=True)
    verify_parser.add_argument("--run-dir", default=None)
    verify_parser.add_argument("--question", default="请结合历史经历说明这一口径怎么用")
    verify_parser.add_argument("--session", default="migration-verify")
    verify_parser.add_argument("--query", default="对接分析 置换口径 PSM 承接")
    verify_parser.add_argument("--expect", default=None, help="要求出现在系统提示中的召回片段")
    verify_parser.add_argument("--expect-zero", action="store_true", help="要求本轮没有任何召回（隔离性检查）")
    verify_parser.add_argument("--use-asset-id", default=None)
    verify_parser.add_argument("--base", default=None, help="只允许回环地址；引擎仍要求 18889")
    verify_parser.set_defaults(func=verify)

    count_parser = sub.add_parser("count", help="报告每个库的有效记忆条数")
    count_parser.add_argument("--base", default=None)
    count_parser.set_defaults(func=count)

    stub_parser = sub.add_parser("serve-stub", help="仅限测试的回环 Hindsight 替身")
    stub_parser.add_argument("--port", type=int, required=True)
    stub_parser.add_argument("--store", required=True)
    stub_parser.set_defaults(func=serve_stub)
    return parser.parse_args(argv)


def main() -> None:
    args = parse_args(sys.argv[1:])
    args.func(args)


if __name__ == "__main__":
    main()
