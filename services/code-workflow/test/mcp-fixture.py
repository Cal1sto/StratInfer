import sys
from typing import TypedDict

from mcp.server.fastmcp import FastMCP


transport = sys.argv[1]
port = int(sys.argv[2]) if len(sys.argv) > 2 else 0
server = FastMCP("workflow-fixture", host="127.0.0.1", port=port, json_response=True)


class Echo(TypedDict):
    received: str


@server.tool()
def echo_text(text: str) -> Echo:
    return {"received": text}


@server.tool()
def not_granted(text: str) -> str:
    return text


@server.resource("eval://reports/sample")
def sample() -> str:
    return "Résumé des mesures."


@server.prompt()
def review(name: str) -> str:
    return f"Data template for {name}."


if __name__ == "__main__":
    server.run(transport=transport)
