# LMZH clients and command-line tool

Small, dependency-free clients for LMZH's **local server**, so your own scripts and programs can use
the models LMZH runs. They talk only to LMZH on this computer (`127.0.0.1`), never to the internet.

1. In LMZH, open **Local server** and turn it on.
2. Copy the **API key** shown there, and set it once:
   - Windows (PowerShell): `$env:LMZH_API_KEY = "paste the key"`
   - Linux: `export LMZH_API_KEY="paste the key"`
3. Use either client below. LMZH's port is 7020; if you changed it (or LMZH shows another one because 7020 was taken), set `LMZH_PORT` too (or pass `--port`).

## Python (3.8 or newer, nothing to install)

```
python clients/python/lmzh.py models
python clients/python/lmzh.py chat "Write a haiku about rain"
python clients/python/lmzh.py chat "Name a European capital" --schema city.json
```

```python
from lmzh import Client

client = Client()                       # reads LMZH_API_KEY and LMZH_PORT
print(client.chat("Hello!"))
for piece in client.chat("Tell a short story", stream=True):
    print(piece, end="", flush=True)

city = client.chat("Name a European capital", schema={
    "type": "object",
    "properties": {"city": {"type": "string"}, "country": {"type": "string"}},
    "required": ["city", "country"],
})
```

## JavaScript (Node 18 or newer, nothing to install)

```
node clients/js/lmzh.mjs models
node clients/js/lmzh.mjs chat "Write a haiku about rain"
```

```js
import { Client } from './lmzh.mjs';

const client = new Client();            // reads LMZH_API_KEY and LMZH_PORT
console.log(await client.chat('Hello!'));
for await (const piece of client.stream('Tell a short story')) process.stdout.write(piece);
```

## Options

| Option | What it does |
|---|---|
| `--model NAME` | Use a model kept loaded alongside the main one (Models page, **Also load**). Without it, the model chats use answers. |
| `--system TEXT` | Instructions for the model. |
| `--schema FILE` | The answer is JSON that follows this JSON Schema. |
| `--json` | The answer is JSON. |
| `--no-think` | A thinking model answers straight away (`think=False` in Python, `think: false` in JavaScript). |
| `--temperature N`, `--max-tokens N` | How the model writes. |
| `--key`, `--port`, `--host` | Instead of the environment variables. `--host host.docker.internal` reaches LMZH from a container (needs the key). |

The local server also speaks the common chat-completions format at `http://127.0.0.1:<port>/v1`, so
most tools that let you set a "base URL" and an API key work with it too.
