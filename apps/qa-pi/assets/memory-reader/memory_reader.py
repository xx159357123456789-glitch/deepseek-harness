"""Use isolated loopback Hindsight banks for onboarding memory operations."""

from __future__ import annotations

import hashlib
import json
import os
import re
import urllib.error
import urllib.parse
import urllib.request
import uuid

_DEFAULT_BANK_ID = "onboarding-memory-local"
_TEST_BANK_ID = "onboarding-memory-tests"
_ALLOWED_DEFAULT_BANK_IDS = {_DEFAULT_BANK_ID, _TEST_BANK_ID}
_DEFAULT_KEY_SCOPE = "0" * 16
_ALLOWED_HOSTS = {"127.0.0.1", "localhost", "::1"}
_SCOPE_PATTERN = re.compile(r"^【项目：([^】]+)】\s*(.+)$", re.DOTALL)


def _default_bank_id() -> str:
    bank_id = os.environ.get("HINDSIGHT_BANK_ID", _DEFAULT_BANK_ID)
    if bank_id not in _ALLOWED_DEFAULT_BANK_IDS:
        raise RuntimeError("只允许使用预设的本机 onboarding-memory 隔离库。")
    return bank_id


def _scope(text: str, command: str) -> tuple[str | None, str, str, str]:
    content = text.strip()
    if content.startswith(command):
        content = content[len(command) :].lstrip()
    match = _SCOPE_PATTERN.fullmatch(content)
    if match is None:
        if content.startswith("【项目"):
            raise ValueError("项目范围语法为【项目：项目名】正文。")
        return None, content, _default_bank_id(), _DEFAULT_KEY_SCOPE
    project = " ".join(match.group(1).split())
    body = match.group(2).strip()
    if not project or not body:
        raise ValueError("项目名和正文不能为空。")
    scope_id = hashlib.sha256(project.casefold().encode("utf-8")).hexdigest()[:16]
    return project, body, f"onboarding-project-{scope_id}", scope_id


def _bank_for_key(key: str) -> str:
    scope_id = key[len("onboarding-") : len("onboarding-") + 16]
    if scope_id == _DEFAULT_KEY_SCOPE:
        return _default_bank_id()
    return f"onboarding-project-{scope_id}"


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, response, code, message, headers, new_url):
        raise urllib.error.HTTPError(request.full_url, code, "redirect denied", headers, response)


def _base_url() -> str:
    base_url = os.environ.get("HINDSIGHT_BASE_URL", "http://127.0.0.1:8888").rstrip("/")
    parsed = urllib.parse.urlsplit(base_url)
    if parsed.scheme != "http" or parsed.hostname not in _ALLOWED_HOSTS or parsed.username or parsed.password:
        raise RuntimeError("Hindsight 地址必须是本机 HTTP 回环地址；未发送任何内容。")
    if parsed.path or parsed.query or parsed.fragment:
        raise RuntimeError("Hindsight 地址只能包含本机地址和端口；未发送任何内容。")
    return base_url


def _request(
    method: str,
    path: str,
    payload: dict[str, object] | None = None,
    bank_id: str = _DEFAULT_BANK_ID,
) -> object:
    url = f"{_base_url()}/v1/default/banks/{bank_id}{path}"
    body = None if payload is None else json.dumps(payload, ensure_ascii=False).encode("utf-8")
    headers = {"Content-Type": "application/json"}
    api_key = os.environ.get("SQTL_MEMORY_API_KEY")
    if api_key:
        if not api_key.strip():
            raise RuntimeError("本机 Hindsight API 凭据为空。")
        headers["Authorization"] = f"Bearer {api_key}"
    request = urllib.request.Request(
        url,
        data=body,
        headers=headers,
        method=method,
    )
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), _NoRedirect())
    try:
        with opener.open(request, timeout=30) as response:
            raw = response.read()
    except urllib.error.HTTPError as error:
        raise RuntimeError(f"本机 Hindsight 请求失败，HTTP {error.code}。") from None
    except (urllib.error.URLError, TimeoutError, OSError) as error:
        raise RuntimeError("无法连接本机 Hindsight 服务；请先启动本机服务。") from error
    if not raw:
        return {}
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        raise RuntimeError("本机 Hindsight 返回了无法识别的响应。") from None


def teach(text: str) -> str:
    """Store text in its local project bank and return its document revocation key."""
    if not isinstance(text, str) or not text.strip():
        raise ValueError("写入内容不能为空。")
    project, content, bank_id, scope_id = _scope(text, "教你：")
    key = f"onboarding-{scope_id}{uuid.uuid4().hex[:16]}"
    response = _request(
        "POST",
        "/memories",
        {
            "items": [{"content": content, "document_id": key}],
            "async": False,
        },
        bank_id,
    )
    if not isinstance(response, dict) or response.get("success") is not True:
        raise RuntimeError("本机 Hindsight 未确认写入成功。")
    scope_note = f"（项目范围：{project}）" if project else "（未指定项目范围）"
    return f"已写入本机 Hindsight 隔离库{scope_note}。撤销键：{key}"


def recall(query: str) -> str:
    """Recall from exactly the requested local project bank, or the unscoped bank."""
    if not isinstance(query, str) or not query.strip():
        raise ValueError("召回问题不能为空。")
    project, question, bank_id, _ = _scope(query, "回忆：")
    if not question:
        raise ValueError("召回问题不能为空。")
    response = _request("POST", "/memories/recall", {"query": question, "budget": "low"}, bank_id)
    if not isinstance(response, dict) or not isinstance(response.get("results"), list):
        raise RuntimeError("本机 Hindsight 召回响应格式异常。")
    scope_note = f"（项目范围：{project}）" if project else "（未指定项目范围）"
    if not response["results"]:
        return f"本机 Hindsight{scope_note}中没有找到相关记忆。"
    facts = []
    for record in response["results"]:
        if not isinstance(record, dict) or not isinstance(record.get("text"), str):
            continue
        memory_id = record.get("id")
        document_id = record.get("document_id", record.get("documentId"))
        revoke_key = (
            f"（撤销键：{document_id}）"
            if isinstance(document_id, str) and re.fullmatch(r"onboarding-[0-9a-f]{32}", document_id)
            else "（未返回可用撤销键）"
        )
        fact_id = f"；事实编号：{memory_id}" if isinstance(memory_id, str) and memory_id else ""
        facts.append(f"- {record['text']}{revoke_key}{fact_id}")
    if not facts:
        raise RuntimeError("本机 Hindsight 召回结果中没有可显示的事实正文。")
    return f"本机 Hindsight 召回结果{scope_note}：\n" + "\n".join(facts)


def forget(key: str) -> str:
    """Invalidate every active fact written under a returned document key."""
    if not isinstance(key, str) or re.fullmatch(r"onboarding-[0-9a-f]{32}", key) is None:
        raise ValueError("请提供 teach 返回的有效记录键。")
    bank_id = _bank_for_key(key)
    query = urllib.parse.urlencode({"document_id": key, "state": "valid", "limit": 1000, "offset": 0})
    response = _request("GET", f"/memories/list?{query}", bank_id=bank_id)
    if not isinstance(response, dict):
        raise RuntimeError("本机 Hindsight 记忆列表响应格式异常。")
    records = response.get("items", response.get("memories", response.get("results", [])))
    if not isinstance(records, list):
        raise RuntimeError("本机 Hindsight 记忆列表响应格式异常。")
    matches = [
        record
        for record in records
        if isinstance(record, dict)
        and (record.get("document_id") == key or record.get("documentId") == key)
    ]
    if not matches:
        return "没有找到此记录键对应的记忆，未执行撤销。"
    changed = 0
    for record in matches:
        memory_id = record.get("id", record.get("memory_id"))
        if not isinstance(memory_id, str) or not memory_id:
            raise RuntimeError("本机 Hindsight 记录缺少记忆编号，未执行撤销。")
        result = _request(
            "PATCH",
            f"/memories/{urllib.parse.quote(memory_id, safe='')}",
            {"state": "invalidated", "reason": "本机 onboarding-memory 用户请求撤销"},
            bank_id,
        )
        if not isinstance(result, dict) or result.get("state") != "invalidated":
            result = _request("GET", f"/memories/{urllib.parse.quote(memory_id, safe='')}", bank_id=bank_id)
        if not isinstance(result, dict) or result.get("state") != "invalidated":
            raise RuntimeError("本机 Hindsight 未确认该记忆已撤销。")
        changed += 1
    return f"已从本机 Hindsight 召回中撤销 {changed} 条记忆；记录仍可审计恢复。"
