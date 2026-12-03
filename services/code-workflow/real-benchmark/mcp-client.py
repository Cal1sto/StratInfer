import asyncio
import json
import sys

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client


def emit(payload):
    print(json.dumps(payload, ensure_ascii=True, separators=(",", ":")), flush=True)


async def main():
    node, server, workspace = sys.argv[1:]
    parameters = StdioServerParameters(command=node, args=[server, workspace])
    async with stdio_client(parameters) as (reader, writer):
        async with ClientSession(reader, writer) as session:
            await session.initialize()
            catalog = await session.list_tools()
            emit({"ready": [tool.name for tool in catalog.tools]})
            active = set()

            async def invoke(request):
                try:
                    json.dumps(request["args"], ensure_ascii=False, allow_nan=False).encode("utf-8")
                    result = await session.call_tool(request["op"].replace(".", "__"), request["args"])
                    value = result.structuredContent or json.loads(result.content[0].text)
                    emit({"id": request["id"], "result": value})
                except Exception as error:
                    emit({"id": request["id"], "error": type(error).__name__})

            while source := await asyncio.to_thread(sys.stdin.readline):
                request = json.loads(source)
                task = asyncio.create_task(invoke(request))
                active.add(task)
                task.add_done_callback(active.discard)
            await asyncio.gather(*active)


if __name__ == "__main__":
    sys.stdin.reconfigure(encoding="utf-8", errors="strict")
    asyncio.run(main())
