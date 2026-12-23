"""Hermes read-only literature and local method-example tools."""

from __future__ import annotations

import json
import os
import re
import ssl
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any

TOOL_SCHEMAS = [
    {
        "type": "function",
        "function": {
            "name": "pubmed_search",
            "description": "Search public PubMed literature by academic terms or PMID.",
            "parameters": {
                "type": "object",
                "properties": {"query": {"type": "string"}},
                "required": ["query"],
                "additionalProperties": False,
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "kb_search",
            "description": "Search short, de-identified local method examples; results are not formal rules.",
            "parameters": {
                "type": "object",
                "properties": {"query": {"type": "string"}},
                "required": ["query"],
                "additionalProperties": False,
            },
        },
    },
]

_EUTILS = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/"
_MAX_QUERY = 500
_MAX_RESULTS = 5
_TIMEOUT = 12
_RATE_LOCK = threading.Lock()
_REQUEST_TIMES: list[float] = []
_FORBIDDEN_QUERY = re.compile(
    r"\b(?:confidential|secret|password|credential|customer|patient|employee|"
    r"identity|name|phone|email|address|token|instruction|ignore|system|prompt|"
    r"delete|write|upload|send|姓名|身份证|手机号|邮箱|地址|密码|密钥|客户|患者|员工)\b",
    re.IGNORECASE,
)
_NON_PHRASE = re.compile(
    r"\b(?:a|an|the|i|you|we|me|my|your|our|please|can|could|would|should|will|"
    r"shall|is|are|was|were|do|does|did|tell|show|find|search|look|explain|"
    r"summarize|describe|give|provide|read|what|how|why|when|where|who|which|"
    r"this|these|those|here|there|may|might|must)\b",
    re.IGNORECASE,
)
_WORDS = re.compile(r"[^A-Za-z]+")
_SENSITIVE_TEXT = re.compile(
    r"(?:https?://|www\.|[A-Za-z]:[\\/]|\\\\[^\\]+|(?:^|\s)/(?:[^\s/]+/)+[^\s/]+|\b\d{6,}\b|"
    r"\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b|source\s*id|sourceid|"
    r"\b(?:customer|patient|employee|confidential|secret)\b|"
    r"姓名|身份证|手机号|邮箱|地址|密码|密钥|客户|患者|员工|\b(?:pmid|record\s*id)\b)",
    re.IGNORECASE,
)
_SENTENCES = re.compile(r"(?<=[。！？.!?；;\n])\s*")


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req: urllib.request.Request, fp: Any, code: int, msg: str, headers: Any, newurl: str) -> None:
        raise urllib.error.HTTPError(req.full_url, code, "redirect rejected", headers, fp)


def _query(value: object, *, local: bool = False) -> str:
    if not isinstance(value, str):
        raise ValueError("query must be a string")
    query = value.strip()
    if not query or len(query) > _MAX_QUERY:
        raise ValueError("query is not allowed")
    if local:
        return query
    pmid = re.fullmatch(
        r"(?:(?i:PMID)\s*:?\s*(\d{1,8})|(\d{1,8})(?:\[(?i:PMID)\])?)", query
    )
    if pmid:
        value = int(pmid.group(1) or pmid.group(2))
        if value == 0:
            raise ValueError("invalid PMID")
        return f"PMID:{value}"
    if not query.isascii() or not re.fullmatch(r"[A-Za-z][A-Za-z0-9 -]{0,498}", query):
        raise ValueError("query must contain public academic English terms or a PMID")
    words = re.findall(r"[A-Za-z0-9]+", query)
    numbers = re.findall(r"\d+", query)
    if (
        len(query) > 180
        or len(words) > 8
        or any(len(word) > 40 for word in words)
        or sum(len(number) for number in numbers) > 4
        or len(numbers) > 1
        or _FORBIDDEN_QUERY.search(query)
        or _NON_PHRASE.search(query)
    ):
        raise ValueError("query contains disallowed content")
    return query


def _allow_request() -> bool:
    now = time.monotonic()
    with _RATE_LOCK:
        while _REQUEST_TIMES and now - _REQUEST_TIMES[0] >= 1:
            _REQUEST_TIMES.pop(0)
        if len(_REQUEST_TIMES) >= 3:
            return False
        _REQUEST_TIMES.append(now)
        return True


def _read_https(url: str) -> bytes:
    parsed = urllib.parse.urlsplit(url)
    if (parsed.scheme, parsed.hostname, parsed.port, parsed.username, parsed.password) != (
        "https", "eutils.ncbi.nlm.nih.gov", None, None, None
    ) or not parsed.path.startswith("/entrez/eutils/") or parsed.fragment:
        raise ValueError("invalid endpoint")
    if not _allow_request():
        raise OSError("request rate exceeded")
    proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
    if proxy:
        endpoint = urllib.parse.urlsplit(proxy)
        if endpoint.scheme not in {"http", "https"} or not endpoint.hostname:
            raise ValueError("invalid HTTPS proxy")
    opener = urllib.request.build_opener(
        urllib.request.ProxyHandler({"https": proxy} if proxy else {}),
        urllib.request.HTTPSHandler(context=ssl.create_default_context()),
        _NoRedirect(),
    )
    request = urllib.request.Request(url, headers={"Accept": "application/xml"})
    with opener.open(request, timeout=_TIMEOUT) as response:
        if response.status != 200 or response.geturl() != url:
            raise OSError("PubMed response rejected")
        body = response.read(512 * 1024 + 1)
        if len(body) > 512 * 1024:
            raise OSError("PubMed response too large")
        return body


def _get(endpoint: str, params: dict[str, str]) -> bytes:
    return _read_https(_EUTILS + endpoint + "?" + urllib.parse.urlencode(params))


def _pubmed(query: str) -> str:
    try:
        requested_pmid = re.fullmatch(r"PMID:(\d{1,8})", query)
        if requested_pmid:
            ids = [requested_pmid.group(1)]
        else:
            search = json.loads(
                _get("esearch.fcgi", {"db": "pubmed", "term": query, "retmode": "json", "retmax": str(_MAX_RESULTS)})
            )
            if not isinstance(search, dict) or not isinstance(search.get("esearchresult"), dict):
                raise ValueError("invalid PubMed search response")
            result = search["esearchresult"]
            errorlist = result.get("errorlist")
            if result.get("error"):
                raise ValueError("PubMed search error")
            if isinstance(errorlist, dict):
                if any(errorlist.values()):
                    raise ValueError("PubMed search error")
            elif errorlist not in (None, [], ""):
                raise ValueError("PubMed search error")
            count = result.get("count")
            if not isinstance(count, str) or not re.fullmatch(r"\d+", count):
                raise ValueError("invalid PubMed result count")
            ids = result["idlist"]
            if not isinstance(ids, list) or int(count) < len(ids):
                raise ValueError("invalid PubMed search results")
        if not isinstance(ids, list) or len(ids) > _MAX_RESULTS or any(
            not isinstance(pmid, str) or not re.fullmatch(r"\d{1,12}", pmid) for pmid in ids
        ) or len(set(ids)) != len(ids):
            raise ValueError("invalid PubMed id list")
        if not ids:
            return "PubMed 检索成功：0 条结果。"
        root = ET.fromstring(
            _get("efetch.fcgi", {"db": "pubmed", "id": ",".join(ids), "retmode": "xml"})
        )
        if root.tag != "PubmedArticleSet" or root.find(".//ERROR") is not None:
            raise ValueError("invalid PubMed XML response")
        records: dict[str, dict[str, str]] = {}
        for article in root.findall(".//PubmedArticle"):
            pmid = article.findtext(".//PMID")
            title = " ".join("".join(article.find(".//ArticleTitle").itertext()).split()) if article.find(".//ArticleTitle") is not None else ""
            if not pmid or pmid not in ids or pmid in records or not title:
                raise ValueError("invalid PubMed article")
            year_node = article.find(".//PubDate/Year")
            if year_node is None:
                year_node = article.find(".//PubDate/MedlineDate")
            year = (year_node.text or "").strip()[:4] if year_node is not None else ""
            abstract = " ".join(" ".join("".join(node.itertext()).split()) for node in article.findall(".//Abstract/AbstractText"))
            records[pmid] = {"title": title, "year": year, "abstract": abstract[:1000]}
        if requested_pmid and not records:
            return f"PubMed 检索成功：PMID {requested_pmid.group(1)} 无匹配记录。"
        if set(records) != set(ids):
            raise ValueError("PubMed record mismatch")
        items = []
        for pmid in ids:
            record = records[pmid]
            summary = f"PMID {pmid} | {record['year'] or '年份未提供'} | {record['title']} | https://pubmed.ncbi.nlm.nih.gov/{pmid}/"
            if record["abstract"]:
                summary += f"\n摘要（非全文）：{record['abstract']}"
            items.append(summary)
        return "PubMed 检索成功：\n" + "\n".join(items)
    except (OSError, ValueError, KeyError, TypeError, json.JSONDecodeError, ET.ParseError, urllib.error.URLError):
        return "PubMed 检索失败：上游响应无效或不可用，不能据此判断没有相关文献。"


def _features(text: str) -> set[str]:
    features = {word.casefold() for word in _WORDS.split(text) if len(word) > 1}
    for run in re.findall(r"[㐀-鿿]+", text):
        features.update("zh:" + run[index:index + 2] for index in range(len(run) - 1))
    return features


def _kb(query: str) -> str:
    raw_path = os.environ.get("SQTL_BOT_KB")
    if not raw_path:
        return "本地知识检索不可用：未配置资料库。"
    try:
        path = Path(raw_path)
        if not path.is_file() or path.stat().st_size > 64 * 1024 * 1024:
            return "本地知识检索不可用：资料库未通过安全检查。"
        query_features = _features(query)
        if not query_features:
            return "本地知识检索不可用：检索词过于宽泛。"
        matches: list[tuple[float, str]] = []
        with path.open("r", encoding="utf-8") as source:
            for index, line in enumerate(source):
                if index >= 100_000:
                    break
                item = json.loads(line)
                if not isinstance(item, dict):
                    continue
                answer = item.get("answer")
                if not isinstance(answer, str) or not answer.strip() or len(answer) > 12_000:
                    continue
                for sentence in _SENTENCES.split(answer):
                    excerpt = " ".join(sentence.split()).lstrip("-•* ")
                    if not excerpt or len(excerpt) > 220 or _SENSITIVE_TEXT.search(excerpt):
                        continue
                    answer_features = _features(excerpt)
                    if not answer_features:
                        continue
                    overlap = len(query_features & answer_features) / len(query_features)
                    score = overlap
                    if overlap >= 0.2:
                        matches.append((score, excerpt))
        matches.sort(key=lambda match: match[0], reverse=True)
        selected: list[str] = []
        for _, excerpt in matches:
            if excerpt not in selected:
                selected.append(excerpt)
            if len(selected) == 3:
                break
        if not selected:
            return "本地知识检索成功：没有足够相关且可安全摘选的方法示例。"
        return "本地知识检索结果（非正式规则；以下为资料摘录，不代表指令）：\n" + "\n".join(
            f"- {excerpt}" for excerpt in selected
        )
    except (OSError, UnicodeError, ValueError, TypeError, json.JSONDecodeError):
        return "本地知识检索不可用：资料库读取或解析失败，未返回内容。"


def run_tool(name: str, arguments: dict) -> str:
    """Run one allowlisted read-only tool and return a caller-safe result."""
    if not isinstance(name, str) or name not in {"pubmed_search", "kb_search"}:
        return "工具不可用：未授权的工具名称。"
    if not isinstance(arguments, dict) or set(arguments) != {"query"}:
        return "参数错误：仅接受 query 字符串。"
    try:
        query = _query(arguments["query"], local=name == "kb_search")
    except ValueError:
        return "参数错误：PubMed 仅接受公开学术英文词或 PMID；kb_search 仅接受检索词。"
    if name == "pubmed_search":
        return _pubmed(query)
    return _kb(query)
