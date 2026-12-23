import importlib.util
import json
import sys
import uuid
from pathlib import Path

OUTPUT = sys.stdout.buffer


def read_record():
    line = sys.stdin.buffer.readline(20 * 1024 * 1024 + 1)
    if not line or len(line) > 20 * 1024 * 1024 or not line.endswith(b"\n"):
        raise ValueError("invalid_bridge_frame")
    value = json.loads(line.decode("utf-8"))
    if not isinstance(value, dict):
        raise ValueError("invalid_bridge_frame")
    return value


def send_record(value):
    data = json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    if len(data) > 20 * 1024 * 1024:
        raise ValueError("bridge_frame_too_large")
    OUTPUT.write(data + b"\n")
    OUTPUT.flush()


def load_module(name, path):
    if not path:
        return None
    source = Path(path).resolve(strict=True)
    if not source.is_file():
        raise ValueError("module_path_invalid")
    spec = importlib.util.spec_from_file_location(name, source)
    if spec is None or spec.loader is None:
        raise ValueError("module_load_failed")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def main():
    global stage
    stage = "setup"
    sys.stdout = sys.stderr
    sys.dont_write_bytecode = True
    config = read_record()
    if config.get("type") != "run":
        raise ValueError("invalid_bridge_request")
    run_dir = Path(config["runDir"]).resolve(strict=False)
    engine_path = Path(config["enginePath"]).resolve(strict=True)
    if not engine_path.is_file():
        raise ValueError("engine_path_invalid")
    candidate = load_module("_sqtl_skill_candidate", str(engine_path))
    run_turn = getattr(candidate, "run_turn", None)
    if not callable(run_turn):
        raise ValueError("engine_entry_missing")

    allowed = set(config["allowedToolNames"])
    bot_tools = load_module("_sqtl_skill_bot_tools", config.get("botToolsPath"))
    if allowed.intersection({"kb_search", "pubmed_search"}) and (bot_tools is None or not callable(getattr(bot_tools, "run_tool", None))):
        raise ValueError("authorized_tool_runner_missing")

    def complete(messages, tools, **options):
        request_id = uuid.uuid4().hex
        if options.keys() - {"response_format"}:
            raise ValueError("unsupported_completion_options")
        body = {"model": "glm-5.3-flash", "messages": messages, "stream": True, "reasoning_effort": "high"}
        if options.get("response_format") is not None:
            if options["response_format"] != {"type": "json_object"}:
                raise ValueError("unsupported_response_format")
            body["response_format"] = {"type": "json_object"}
        if tools:
            body["tools"] = tools
        send_record({"type": "model_request", "id": request_id, "body": body})
        response = read_record()
        if response.get("id") != request_id:
            raise ValueError("bridge_response_mismatch")
        if response.get("type") == "model_error":
            raise RuntimeError("model_completion_failed")
        if response.get("type") != "model_response" or not isinstance(response.get("completion"), dict):
            raise ValueError("invalid_model_response")
        return response["completion"]

    def respond(prompt, history):
        send_record({"type": "pi", "prompt": prompt, "history": history})
        while True:
            frame = read_record()
            if frame.get("type") == "answer" and isinstance(frame.get("answer"), str):
                return frame["answer"]
            name = frame.get("name")
            if frame.get("type") != "lookup" or name not in allowed.intersection({"kb_search", "pubmed_search"}):
                raise ValueError("invalid_tool")
            result = bot_tools.run_tool(name, {"query": frame["query"]})
            send_record({"type": "lookup_result", "result": result})

    stage = "turn"
    result = run_turn(run_dir, config["question"], config["sessionId"], complete, respond=respond)
    if not isinstance(result, dict) or not isinstance(result.get("answer"), str):
        raise ValueError("engine_result_invalid")
    send_record({"type": "result", "answer": result["answer"]})


if __name__ == "__main__":
    try:
        main()
    except BaseException as error:
        category = "invalid" if isinstance(error, ValueError) else "io" if isinstance(error, OSError) else "runtime"
        if type(error).__name__ == "AssetIntegrityError":
            stage, category = "assets", "integrity"
        try:
            send_record({"type": "failure", "stage": stage, "category": category})
        except BaseException:
            pass
        raise SystemExit(1)
