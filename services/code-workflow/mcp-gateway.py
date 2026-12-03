import asyncio
import hashlib
import json
import os
import re
import sys
from contextlib import AsyncExitStack
from datetime import timedelta
from pathlib import Path
from urllib.parse import urlsplit

import httpx
from jsonschema.validators import validator_for
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client
from mcp.client.streamable_http import streamable_http_client
from pydantic import AnyUrl
from referencing import Registry


MAX_MESSAGE = 16 * 1024
NAME = re.compile(r"[a-z][a-z0-9_]{0,23}")


def emit(message):
    print(json.dumps(message, ensure_ascii=True, allow_nan=False, separators=(",", ":")), flush=True)


def bounded(value):
    encoded = json.dumps(value, ensure_ascii=False, allow_nan=False).encode("utf-8")
    if len(encoded) > MAX_MESSAGE:
        raise ValueError("MCP result exceeds 16 KiB")
    return value


def whitelist(server, kind):
    options = server.get("allow", {}).get(kind, [])
    if (not isinstance(options, list) or len(options) > 32 or
            any(not isinstance(name, str) or not name or len(name) > 512 for name in options) or
            len(set(options)) != len(options)):
        raise ValueError("Invalid MCP allowlist")
    return options


async def paginate(method, field):
    results = {}
    cursor = None
    seen = set()
    for _ in range(8):
        response = await method(cursor=cursor)
        for item in getattr(response, field):
            key = str(item.uri) if field == "resources" else item.name
            if key in results:
                raise ValueError("Duplicate item in discovery")
            results[key] = item
        cursor = response.nextCursor
        if cursor is None:
            return results
        if cursor in seen:
            raise ValueError("Repeated MCP pagination cursor")
        seen.add(cursor)
    raise ValueError("MCP discovery exceeds eight pages")


async def session_for(stack, server):
    transport = server["transport"]
    if transport == "stdio":
        environ = {key: os.environ[key] for key in server.get("env", []) if key in os.environ}
        config = StdioServerParameters(command=server["command"], args=server.get("args", []),
                                       cwd=server.get("cwd"), env=environ,
                                       encoding="utf-8", encoding_error_handler="strict")
        reader, writer = await stack.enter_async_context(stdio_client(config))
    elif transport == "streamable-http":
        address = urlsplit(server["url"])
        if (not address.hostname or address.username or address.password or address.fragment or address.query or
                not (address.scheme == "https" or (address.scheme == "http" and
                     address.hostname in {"localhost", "127.0.0.1", "::1"}))):
            raise ValueError("MCP HTTP requires HTTPS or loopback HTTP")
        headers = {header: os.environ[key] for header, key in server.get("headersEnv", {}).items()}
        client = await stack.enter_async_context(httpx.AsyncClient(
            headers=headers, timeout=httpx.Timeout(12, read=20), follow_redirects=False, trust_env=False))
        reader, writer, _session_id = await stack.enter_async_context(streamable_http_client(server["url"], http_client=client))
    else:
        raise ValueError("Unsupported MCP transport")
    session = await stack.enter_async_context(ClientSession(reader, writer, read_timeout_seconds=timedelta(seconds=15)))
    await session.initialize()
    return session


def compact_name(server_id, kind, remote):
    label = re.sub(r"[^a-z0-9_]+", "_", remote.lower()).strip("_")[:28] or "item"
    digest = hashlib.sha256(remote.encode("utf-8")).hexdigest()[:8]
    return f"mcp_{server_id}.{kind}_{label}_{digest}"


def text_content(content):
    if any(item.type != "text" for item in content):
        raise ValueError("Binary or embedded MCP content requires an explicit artifact adapter")
    return [item.text for item in content]


async def main(config_path):
    source = Path(config_path).read_bytes()
    if len(source) > 32 * 1024:
        raise ValueError("MCP host config exceeds 32 KiB")
    config = json.loads(source.decode("utf-8-sig"))
    if config.get("version") != 1 or not isinstance(config.get("servers"), list) or not 1 <= len(config["servers"]) <= 8:
        raise ValueError("Expected one to eight configured MCP servers")
    identifiers, routes, catalog = set(), {}, []
    async with AsyncExitStack() as stack:
        for server in config["servers"]:
            server_id = server.get("id", "")
            if not NAME.fullmatch(server_id) or server_id in identifiers:
                raise ValueError("Invalid MCP server ID")
            identifiers.add(server_id)
            allows = {kind: whitelist(server, kind) for kind in ("tools", "resources", "prompts")}
            if not any(allows.values()):
                continue
            session = await session_for(stack, server)
            methods = {"tools": session.list_tools, "resources": session.list_resources, "prompts": session.list_prompts}
            for kind, selected in allows.items():
                if not selected:
                    continue
                discovered = await paginate(methods[kind], kind)
                for remote in selected:
                    if remote not in discovered:
                        raise ValueError(f"Allowlisted MCP item not advertised by {server_id}")
                    item = discovered[remote]
                    operation = compact_name(server_id, kind, remote)
                    validator, keys = None, []
                    if kind == "tools":
                        schema = item.inputSchema
                        validator_type = validator_for(schema)
                        validator_type.check_schema(schema)
                        validator = validator_type(schema, registry=Registry())
                        keys = [key for key in schema.get("properties", {}) if re.fullmatch(r"[a-zA-Z0-9_-]{1,48}", key)][:12]
                    routes[operation] = (session, kind, remote, validator)
                    catalog.append({"id": operation, "server": server_id, "kind": kind, "keys": keys,
                                    "label": re.sub(r"[^a-zA-Z0-9_. -]+", "_", remote)[:96]})
        if len(catalog) > 64:
            raise ValueError("Too many allowlisted MCP operations (maximum 64)")
        emit({"ready": catalog})
        active = set()
        inflight = asyncio.Semaphore(4)

        async def call(request):
            request_id = request["id"]
            try:
                arguments = bounded(request.get("arguments", {}))
                if not isinstance(arguments, dict):
                    raise ValueError("Expected named MCP arguments")
                session, kind, remote, validator = routes[request["op"]]
                async with inflight, asyncio.timeout(15):
                    if kind == "tools":
                        validator.validate(arguments)
                        reply = await session.call_tool(remote, arguments, read_timeout_seconds=timedelta(seconds=12))
                        if reply.isError:
                            raise ValueError("Remote MCP tool returned an error")
                        result = reply.structuredContent if reply.structuredContent is not None else text_content(reply.content)
                    elif kind == "resources":
                        if arguments:
                            raise ValueError("Only fixed, allowlisted resource URIs are supported")
                        reply = await session.read_resource(AnyUrl(remote))
                        result = [{"uri": str(item.uri), "text": item.text} for item in reply.contents if hasattr(item, "text")]
                        if len(result) != len(reply.contents):
                            raise ValueError("Binary MCP resource")
                    else:
                        if any(not isinstance(value, str) for value in arguments.values()):
                            raise ValueError("Prompt arguments must be strings")
                        reply = await session.get_prompt(remote, arguments)
                        result = [{"role": message.role, "data": text_content([message.content])[0]} for message in reply.messages]
                emit({"id": request_id, "result": bounded(result)})
            except Exception as error:
                emit({"id": request_id, "error": type(error).__name__})

        while line := await asyncio.to_thread(sys.stdin.readline, 32 * 1024 + 1):
            if len(line) > 32 * 1024:
                raise ValueError("MCP bridge request exceeds 32 KiB")
            request = json.loads(line)
            if len(active) >= 32:
                emit({"id": request["id"], "error": "QueueFull"})
                continue
            task = asyncio.create_task(call(request))
            active.add(task)
            task.add_done_callback(active.discard)
        await asyncio.gather(*active)


if __name__ == "__main__":
    sys.stdin.reconfigure(encoding="utf-8", errors="strict")
    try:
        asyncio.run(main(sys.argv[1]))
    except Exception as failure:
        emit({"fatal": type(failure).__name__})
        sys.exit(1)
