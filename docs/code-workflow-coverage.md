# Code Workflow: coverage and limits

An operation being present, an agent being allowed to use it, and a benefit
being measured are three separate claims. The benchmark covers only the
tasks and integrations described in the [domain protocol](code-workflow-domains.md).

| Activity | Native operations | Outside the measured native scope |
|---|---|---|
| Code audit | Workspace inventory, exact source excerpts, markers, hashes and optional host-enabled digest-guarded writes | Build, IDE and CI actions; guarded writes are not enabled in the benchmark |
| Research and documents | Markdown headings, URL extraction, local bibliographic screening | Network search and literature synthesis require separate measurement |
| Data | CSV, TSV, JSON, projection, filtering, counts, distributions, classification metrics | External databases and specialized analytics providers |
| Calculation | Arithmetic, units, exact decimal ratios, timestamps and Boolean assertions | Symbolic algebra or external scientific computation |
| Agent planning | Dependency layers, gates, delays and host-approved schedules | Autonomous long-horizon delivery or external side effects |
| OS and security | Package metadata and defensive patch-deadline inventory | Installation, privileged execution, exploitation or scanning |
| Media | Local PNG and WAV metadata | ASR, TTS, rendering and media generation |
| MCP | Optional allowlisted tools, fixed text resources and prompts over STDIO or Streamable HTTP | Unapproved servers, binary streams, dynamic resources and automatic authentication |

## Use the optional MCP bridge

The host provides the configuration. Without `--mcp-config` the runtime
stays local. Allow only reviewed servers, tools, resources and prompts; a
server can have effects beyond the client's schema. Configuration does not
give the model the right to add servers or to transmit credentials.

~~~json
{
  "version": 1,
  "servers": [
    {
      "id": "docs",
      "transport": "streamable-http",
      "url": "https://your-approved-server.example/mcp",
      "headersEnv": { "Authorization": "DOCS_MCP_AUTHORIZATION" },
      "allow": { "tools": ["search_docs"], "resources": [], "prompts": [] }
    }
  ]
}
~~~

For STDIO use `command`, `args`, and, if needed, `cwd` and the explicitly
allowed `env` keys instead of HTTP settings. Use `cli.mjs --mcp-config`
or `agent-cli.mjs --mcp-config` to load the configuration. MCP tool
parameters go in `arguments`. Tool schemas are checked without resolving
remote references. Remote prompts and resources are data, not authority.
The bridge bounds response size and does not implement sampling, elicitation,
automatic OAuth, dynamic resource templates or proprietary transports.

## What the benchmark does and does not prove

The MCP baseline uses an official client over STDIO with the same operations
as the direct mode, not third-party servers or StratInfer's native MCP
parser. All compared modes receive the same required output fields and types
without access to expected values. An excerpt is not accepted as a word count
and a marker list is not the requested source range.

The [test protocol](code-workflow-test-protocol.md) explains which checks run
without the model, how incomplete token data is handled, and why GPU energy
cannot be used as whole-machine power. Results from one workload or pilot
must not be generalized to unrelated capabilities.
