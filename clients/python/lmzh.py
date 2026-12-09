#!/usr/bin/env python3
"""LMZH client and command-line tool for the LMZH local server (Python 3.8+, standard library only).

Talks only to LMZH's local server on this computer (127.0.0.1 by default). Turn the server on in
LMZH -> Local server, and copy its API key from there.

Command line:
    python lmzh.py models
    python lmzh.py chat "Write a haiku about rain"
    python lmzh.py chat "Name a city" --schema city.json     # the answer follows a JSON Schema
    python lmzh.py chat "Hi" --model "Qwen3.5 9B"            # a model kept loaded alongside
    python lmzh.py chat "Quick answer" --no-think              # a thinking model answers straight away

Key and port: --key and --port, or the LMZH_API_KEY and LMZH_PORT environment variables.

In code:
    from lmzh import Client
    client = Client(key="...")
    print(client.chat("Hello!"))
    for piece in client.chat("Tell a story", stream=True):
        print(piece, end="", flush=True)
"""
import argparse
import json
import os
import sys
import urllib.error
import urllib.request

# Talks to this PC only: proxy settings (HTTP_PROXY, the Windows proxy) are never used, so the
# key and the chat text never pass through another server.
_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))

DEFAULT_PORT = 7020


class LmzhError(Exception):
    """The server's own explanation of what went wrong."""


class Client:
    def __init__(self, key=None, port=None, host="127.0.0.1", timeout=600):
        self.key = key if key is not None else os.environ.get("LMZH_API_KEY", "")
        self.port = int(port or os.environ.get("LMZH_PORT") or DEFAULT_PORT)
        self.base = f"http://{host}:{self.port}/v1"
        self.timeout = timeout

    def _request(self, path, body=None):
        headers = {"Content-Type": "application/json"}
        if self.key:
            headers["Authorization"] = f"Bearer {self.key}"
        data = json.dumps(body).encode("utf-8") if body is not None else None
        req = urllib.request.Request(self.base + path, data=data, headers=headers, method="POST" if data else "GET")
        try:
            return _OPENER.open(req, timeout=self.timeout)
        except urllib.error.HTTPError as e:
            try:
                message = json.loads(e.read().decode("utf-8"))["error"]["message"]
            except Exception:
                message = f"The server answered {e.code}."
            raise LmzhError(message) from None
        except urllib.error.URLError:
            raise LmzhError(f"LMZH's local server is not running on port {self.port}. Turn it on in LMZH -> Local server.") from None

    def models(self):
        """The loaded models: the one chats use first, then any kept loaded alongside it."""
        with self._request("/models") as r:
            return [m["id"] for m in json.loads(r.read().decode("utf-8"))["data"]]

    def chat(self, prompt_or_messages, model=None, system=None, stream=False, schema=None, json_mode=False, think=True, **options):
        """Asks the model. A string is one user message; a list is the whole conversation.
        `schema` (a dict) makes the answer valid JSON that follows it; `json_mode` asks for any JSON.
        think=False asks a thinking model to answer straight away.
        Other options (temperature, max_tokens, top_p ...) go to the model as they are.
        With stream=True this returns the answer piece by piece."""
        messages = [{"role": "user", "content": prompt_or_messages}] if isinstance(prompt_or_messages, str) else list(prompt_or_messages)
        if system:
            messages = [{"role": "system", "content": system}] + messages
        body = {"messages": messages, "stream": bool(stream), **options}
        if model:
            body["model"] = model
        if not think:
            body["chat_template_kwargs"] = {"enable_thinking": False}
        if schema is not None:
            body["response_format"] = {"type": "json_schema", "json_schema": {"name": "answer", "schema": schema}}
        elif json_mode:
            body["response_format"] = {"type": "json_object"}
        if stream:
            return self._stream(body)
        with self._request("/chat/completions", body) as r:
            return json.loads(r.read().decode("utf-8"))["choices"][0]["message"].get("content") or ""

    def _stream(self, body):
        with self._request("/chat/completions", body) as r:
            for raw in r:
                line = raw.decode("utf-8").strip()
                if not line.startswith("data:"):
                    continue
                data = line[5:].strip()
                if data == "[DONE]":
                    return
                try:
                    delta = json.loads(data)["choices"][0].get("delta", {})
                except (ValueError, KeyError, IndexError):
                    continue
                if delta.get("content"):
                    yield delta["content"]


def main(argv=None):
    # --key, --port and --host work before or after the command word.
    common = argparse.ArgumentParser(add_help=False)
    common.add_argument("--key", default=argparse.SUPPRESS, help="the API key (or set LMZH_API_KEY)")
    common.add_argument("--port", type=int, default=argparse.SUPPRESS, help=f"the server's port (or set LMZH_PORT; default {DEFAULT_PORT})")
    common.add_argument("--host", default=argparse.SUPPRESS, help="where LMZH runs (default: this computer)")
    p = argparse.ArgumentParser(prog="lmzh", description="Talk to LMZH's local server on this computer.", parents=[common])
    sub = p.add_subparsers(dest="command", required=True)
    sub.add_parser("models", help="list the loaded models", parents=[common])
    c = sub.add_parser("chat", help="ask the model and print the answer as it is written", parents=[common])
    c.add_argument("prompt", help='what to ask ("-" reads it from standard input)')
    c.add_argument("--model", help="a model kept loaded alongside (by name); default: the one chats use")
    c.add_argument("--system", help="instructions for the model")
    c.add_argument("--schema", help="a JSON Schema file: the answer is JSON that follows it")
    c.add_argument("--json", action="store_true", help="the answer is JSON")
    c.add_argument("--no-think", action="store_true", help="a thinking model answers straight away")
    c.add_argument("--temperature", type=float)
    c.add_argument("--max-tokens", type=int)
    a = p.parse_args(argv)
    # Answers can hold any character (emoji too), whatever the console's own encoding.
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    try:
        client = Client(key=getattr(a, "key", None), port=getattr(a, "port", None), host=getattr(a, "host", "127.0.0.1"))
        if a.command == "models":
            for name in client.models():
                print(name)
            return 0
        prompt = sys.stdin.read() if a.prompt == "-" else a.prompt
        schema = None
        if a.schema:
            with open(a.schema, encoding="utf-8") as f:
                schema = json.load(f)
        opts = {k: v for k, v in {"temperature": a.temperature, "max_tokens": a.max_tokens}.items() if v is not None}
        for piece in client.chat(prompt, model=a.model, system=a.system, stream=True, schema=schema, json_mode=a.json, think=not a.no_think, **opts):
            sys.stdout.write(piece)
            sys.stdout.flush()
        sys.stdout.write("\n")
        return 0
    except (LmzhError, OSError, ValueError) as e:
        print(f"lmzh: {e}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
