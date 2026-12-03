# Code Workflow: complete built-in reference

Generated from the local registry by `node services/code-workflow/examples/reference.mjs --write`. Do not edit by hand.

See the [handbook](code-workflow-handbook.md) for composition, safety and maintenance, and the [Qwen guide](code-workflow-qwen-guide.md) for model selection and compact drafts.

Inventory: **52 operations (one host-write opt-in), 22 registered recipes, 7 example workflows, 1 schedule**.

Every snippet below was run against a disposable example workspace. Results show the inner `result` value (the schedule shows one slot record). Filenames, inputs and outputs are instructional fixtures, not production measurements. Substitute real inputs when replaying against your own workspace.

To get one matching record without including this entire page in a prompt, or to run it safely:

- `node services/code-workflow/examples/reference.mjs --kind recipe --id docs.review`
- `node services/code-workflow/examples/reference.mjs --kind recipe --id docs.review --run`

Machine-readable copy: [reference.json](../services/code-workflow/examples/reference.json).

## Operations and snippets

### `analysis.distribution`

Summarize fixed-point integer observations with count, min, max, median and number at or above threshold

**Arguments:** `values`: array, required, max length 512; `threshold`: integer, required, min -1000000000, max 1000000000.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"analysis.distribution","args":{"values":[4,8,12,16],"threshold":8}}]}}
```

**Example result:** `{"count":4,"min":4,"max":16,"median":10,"atOrAbove":3}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["analysis.distribution",{"values":[4,8,12,16],"threshold":8}]]}
```

</details>

### `analysis.distribution_file`

Read a local JSON snapshot at path, then run analysis.distribution with its named fields. Omit optional controls to keep the policy from the file. Only override parameters explicitly changed in the request. Summarize fixed-point integer observations with count, min, max, median and number at or above threshold

**Arguments:** `path`: string, required, max length 512; `threshold`: integer, optional, min -1000000000, max 1000000000.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"analysis.distribution_file","args":{"path":"measurements.json","threshold":12}}]}}
```

**Example result:** `{"count":4,"min":4,"max":16,"median":10,"atOrAbove":2}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["analysis.distribution_file",{"path":"measurements.json","threshold":12}]]}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"measurements.json":{"values":[4,8,12,16],"threshold":8}}
```

</details>

### `code.inventory`

Count file extensions from a file inventory

**Arguments:** `files`: array, required, max length 2000.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"code.inventory","args":{"files":["README.md","notes.json","main.js"]}}]}}
```

**Example result:** `{"count":3,"extensions":{"js":1,"json":1,"md":1}}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["code.inventory",{"files":["README.md","notes.json","main.js"]}]]}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"README.md":"# Field notes\n\n## Method\nSee https://example.com/field-notes.\nTODO: check the sample size.\n","notes.json":{"count":2,"tags":["sample"]}}
```

</details>

### `code.todos`

Find TODO, FIXME and HACK markers in source text

**Arguments:** `text`: string, required, max length 131072.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"code.todos","args":{"text":"# Field notes\n\n## Method\nSee https://example.com/field-notes.\nTODO: check the sample size.\n"}}]}}
```

**Example result:** `[{"line":5,"text":"TODO: check the sample size."}]`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["code.todos",{"text":"# Field notes\n\n## Method\nSee https://example.com/field-notes.\nTODO: check the sample size.\n"}]]}
```

</details>

### `data.column`

Extract one field; optionally convert strict numeric cells

**Arguments:** `rows`: array, required, max length 2000; `field`: string, required, max length 96; `numeric`: boolean, optional.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"data.column","args":{"rows":[{"score":"4"},{"score":"8"}],"field":"score","numeric":true}}]}}
```

**Example result:** `[4,8]`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["data.column",{"rows":[{"score":"4"},{"score":"8"}],"field":"score","numeric":true}]]}
```

</details>

### `data.csv`

Parse delimited rows with quoted fields and a header

**Arguments:** `text`: string, required, max length 131072; `separator`: string, optional, allowed `[",",";","\t"]`; `limit`: integer, optional, min 1, max 2000.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"data.csv","args":{"text":"item,score\nblue,4\nblue,8\nred,12\n"}}]}}
```

**Example result:** `{"columns":["item","score"],"rows":[{"item":"blue","score":"4"},{"item":"blue","score":"8"},{"item":"red","score":"12"}]}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["data.csv",{"text":"item,score\nblue,4\nblue,8\nred,12\n"}]]}
```

</details>

### `data.filter`

Keep rows whose selected field equals a JSON value

**Arguments:** `rows`: array, required, max length 2000; `field`: string, required, max length 96; `equals`: json, required.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"data.filter","args":{"rows":[{"item":"blue"},{"item":"red"}],"field":"item","equals":"blue"}}]}}
```

**Example result:** `[{"item":"blue"}]`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["data.filter",{"rows":[{"item":"blue"},{"item":"red"}],"field":"item","equals":"blue"}]]}
```

</details>

### `data.frequency`

Count distinct scalar values without returning rows

**Arguments:** `values`: array, required, max length 2000.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"data.frequency","args":{"values":["blue","blue","red"]}}]}}
```

**Example result:** `[{"value":"blue","count":2},{"value":"red","count":1}]`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["data.frequency",{"values":["blue","blue","red"]}]]}
```

</details>

### `data.json`

Parse JSON text

**Arguments:** `text`: string, required, max length 131072.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"data.json","args":{"text":"{\"count\":2}"}}]}}
```

**Example result:** `{"count":2}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["data.json",{"text":"{\"count\":2}"}]]}
```

</details>

### `data.project`

Keep selected fields from rows

**Arguments:** `rows`: array, required, max length 2000; `fields`: array, required, max length 32.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"data.project","args":{"rows":[{"name":"test","score":8}],"fields":["score"]}}]}}
```

**Example result:** `[{"score":8}]`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["data.project",{"rows":[{"name":"test","score":8}],"fields":["score"]}]]}
```

</details>

### `docs.outline`

Extract Markdown ATX headings outside fenced blocks

**Arguments:** `text`: string, required, max length 131072.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"docs.outline","args":{"text":"# Field notes\n\n## Method\nSee https://example.com/field-notes.\nTODO: check the sample size.\n"}}]}}
```

**Example result:** `[{"line":1,"level":1,"title":"Field notes"},{"line":3,"level":2,"title":"Method"}]`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["docs.outline",{"text":"# Field notes\n\n## Method\nSee https://example.com/field-notes.\nTODO: check the sample size.\n"}]]}
```

</details>

### `docs.references`

Extract at most 60 distinct HTTP(S) URLs; no fetch

**Arguments:** `text`: string, required, max length 131072.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"docs.references","args":{"text":"# Field notes\n\n## Method\nSee https://example.com/field-notes.\nTODO: check the sample size.\n"}}]}}
```

**Example result:** `["https://example.com/field-notes"]`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["docs.references",{"text":"# Field notes\n\n## Method\nSee https://example.com/field-notes.\nTODO: check the sample size.\n"}]]}
```

</details>

### `files.excerpt`

Extract an exact UTF-8 line window as excerpt and report the full file's totalLines

**Arguments:** `path`: string, required, max length 512; `start`: integer, required, min 1, max 200000; `lines`: integer, required, min 1, max 800.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"files.excerpt","args":{"path":"README.md","start":3,"lines":2}}]}}
```

**Example result:** `{"excerpt":"## Method\nSee https://example.com/field-notes.","totalLines":6}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["files.excerpt",{"path":"README.md","start":3,"lines":2}]]}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"README.md":"# Field notes\n\n## Method\nSee https://example.com/field-notes.\nTODO: check the sample size.\n"}
```

</details>

### `files.fingerprint`

SHA-256 and size of a small workspace artifact

**Arguments:** `path`: string, required, max length 512.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"files.fingerprint","args":{"path":"README.md"}}]}}
```

**Example result:** `{"bytes":91,"sha256":"1c473a0c3dd67cba42afd312f77fe2142d08659b4b4c6b1ad19a1ea379b49f18"}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["files.fingerprint",{"path":"README.md"}]]}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"README.md":"# Field notes\n\n## Method\nSee https://example.com/field-notes.\nTODO: check the sample size.\n"}
```

</details>

### `files.list`

List bounded workspace files; optional suffix

**Arguments:** `path`: string, optional, max length 512; `limit`: integer, optional, min 1, max 400; `depth`: integer, optional, min 0, max 8; `suffix`: string, optional, max length 32.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"files.list","args":{"path":".","suffix":".md"}}]}}
```

**Example result:** `{"files":["README.md"],"truncated":false}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["files.list",{"path":".","suffix":".md"}]]}
```

</details>

### `files.measure_text`

Count contiguous Unicode letter/number groups as words; optional first N lines, totalLines always counts the full file

**Arguments:** `path`: string, required, max length 512; `lines`: integer, optional, min 1, max 800.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"files.measure_text","args":{"path":"README.md","lines":3}}]}}
```

**Example result:** `{"words":3,"totalLines":6}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["files.measure_text",{"path":"README.md","lines":3}]]}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"README.md":"# Field notes\n\n## Method\nSee https://example.com/field-notes.\nTODO: check the sample size.\n"}
```

</details>

### `files.provenance`

Original byte count, SHA-256 and full line count of the same UTF-8 file snapshot

**Arguments:** `path`: string, required, max length 512.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"files.provenance","args":{"path":"README.md"}}]}}
```

**Example result:** `{"bytes":91,"sha256":"1c473a0c3dd67cba42afd312f77fe2142d08659b4b4c6b1ad19a1ea379b49f18","totalLines":6}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["files.provenance",{"path":"README.md"}]]}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"README.md":"# Field notes\n\n## Method\nSee https://example.com/field-notes.\nTODO: check the sample size.\n"}
```

</details>

### `files.read`

Read a line window from a UTF-8 workspace file

**Arguments:** `path`: string, required, max length 512; `start`: integer, optional, min 1, max 200000; `lines`: integer, optional, min 1, max 800.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"files.read","args":{"path":"README.md","start":1,"lines":4}}]}}
```

**Example result:** `{"start":1,"totalLines":6,"text":"# Field notes\n\n## Method\nSee https://example.com/field-notes."}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["files.read",{"path":"README.md","start":1,"lines":4}]]}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"README.md":"# Field notes\n\n## Method\nSee https://example.com/field-notes.\nTODO: check the sample size.\n"}
```

</details>

### `files.read_json`

Parse a bounded UTF-8 JSON workspace file and return the decoded value; its fields can be referenced directly

**Arguments:** `path`: string, required, max length 512.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"files.read_json","args":{"path":"notes.json"}}]}}
```

**Example result:** `{"count":2,"tags":["sample"]}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["files.read_json",{"path":"notes.json"}]]}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"notes.json":{"count":2,"tags":["sample"]}}
```

</details>

### `files.search`

Search literal text in bounded UTF-8 workspace files

**Arguments:** `path`: string, optional, max length 512; `query`: string, required, max length 256; `suffix`: string, optional, max length 32; `limit`: integer, optional, min 1, max 100.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"files.search","args":{"path":".","suffix":".md","query":"sample"}}]}}
```

**Example result:** `{"hits":[{"path":"README.md","line":5,"column":17,"snippet":"TODO: check the sample size."}],"truncated":false,"skipped":0}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["files.search",{"path":".","suffix":".md","query":"sample"}]]}
```

</details>

### `files.write_text`

Replace an existing text file only if its expected SHA-256 matches

**Arguments:** `path`: string, required, max length 512; `text`: string, required, max length 131072; `expectedSha256`: string, required, max length 64.

**Host opt-in only.** The standard CLI and MCP facade cannot execute this snippet. The reference runner allows it only against its disposable fixture. For real use, require independent approval of the replacement and its expected digest.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"files.write_text","args":{"path":"scratch.txt","text":"approved revision\n","expectedSha256":"931276c2599cc75eff63cbe7a2980ef11e72341ccdda4fcc8b4ee87fe9c5a254"}}]}}
```

**Example result:** `{"changed":true,"sha256":"ab21c187494a95b42d9a74e4cf29a38a1a31de68ba7240448f7f619296e966b5","bytes":18}`.

<details><summary>Input fixture content or media description</summary>

```json
{"scratch.txt":"approved draft\n"}
```

</details>

### `integrity.sha256`

Compute SHA-256 of UTF-8 text

**Arguments:** `text`: string, required, max length 131072.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"integrity.sha256","args":{"text":"# Field notes\n\n## Method\nSee https://example.com/field-notes.\nTODO: check the sample size.\n"}}]}}
```

**Example result:** `"1c473a0c3dd67cba42afd312f77fe2142d08659b4b4c6b1ad19a1ea379b49f18"`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["integrity.sha256",{"text":"# Field notes\n\n## Method\nSee https://example.com/field-notes.\nTODO: check the sample size.\n"}]]}
```

</details>

### `logic.all`

True if all Boolean conditions hold

**Arguments:** `values`: array, required, max length 2000.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"logic.all","args":{"values":[true,false]}}]}}
```

**Example result:** `false`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["logic.all",{"values":[true,false]}]]}
```

</details>

### `logic.any`

True if at least one Boolean condition holds

**Arguments:** `values`: array, required, max length 2000.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"logic.any","args":{"values":[false,true]}}]}}
```

**Example result:** `true`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["logic.any",{"values":[false,true]}]]}
```

</details>

### `logic.compare`

Compare exact JSON values or order finite numbers

**Arguments:** `left`: json, required; `right`: json, required; `operator`: string, required, allowed `["eq","ne","lt","lte","gt","gte"]`.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"logic.compare","args":{"left":8,"right":12,"operator":"lt"}}]}}
```

**Example result:** `true`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["logic.compare",{"left":8,"right":12,"operator":"lt"}]]}
```

</details>

### `logic.not`

Invert a Boolean condition for an alternate branch

**Arguments:** `value`: boolean, required.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"logic.not","args":{"value":false}}]}}
```

**Example result:** `true`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["logic.not",{"value":false}]]}
```

</details>

### `math.compute`

Evaluate bounded explicit arithmetic; no expression execution

**Arguments:** `left`: number, required; `right`: number, required; `operator`: string, required, allowed `["add","subtract","multiply","divide","power"]`.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"math.compute","args":{"left":7,"right":8,"operator":"add"}}]}}
```

**Example result:** `15`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["math.compute",{"left":7,"right":8,"operator":"add"}]]}
```

</details>

### `math.convert`

Convert length, mass, time or decimal/binary storage units

**Arguments:** `value`: number, required; `from`: string, required, max length 96; `to`: string, required, max length 96.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"math.convert","args":{"value":2,"from":"min","to":"s"}}]}}
```

**Example result:** `120`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["math.convert",{"value":2,"from":"min","to":"s"}]]}
```

</details>

### `math.scaled_ratio`

Return {value} as fixed decimal string for numerator times scale divided by positive denominator, nearest ties away from zero

**Arguments:** `numerator`: integer, required, min -9007199254740991, max 9007199254740991; `denominator`: integer, required, min 1, max 9007199254740991; `scale`: integer, required, min 1, max 1000000; `places`: integer, required, min 0, max 8.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"math.scaled_ratio","args":{"numerator":7,"denominator":8,"scale":100,"places":1}}]}}
```

**Example result:** `{"value":"87.5"}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["math.scaled_ratio",{"numerator":7,"denominator":8,"scale":100,"places":1}]]}
```

</details>

### `math.scaled_ratio_file`

Read a local JSON snapshot at path, then run math.scaled_ratio with its named fields. Omit optional controls to keep the policy from the file. Only override parameters explicitly changed in the request. scale may confirm the stored operand but cannot replace it. Decimal precision is not a scaling factor. Return {value} as fixed decimal string for numerator times scale divided by positive denominator, nearest ties away from zero

**Arguments:** `path`: string, required, max length 512; `scale`: integer, optional, min 1, max 1000000; `places`: integer, optional, min 0, max 8.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"math.scaled_ratio_file","args":{"path":"budget.json","scale":100,"places":2}}]}}
```

**Example result:** `{"value":"87.50"}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["math.scaled_ratio_file",{"path":"budget.json","scale":100,"places":2}]]}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"budget.json":{"numerator":7,"denominator":8,"scale":100,"places":1}}
```

</details>

### `media.inspect`

Read PNG dimensions or a WAV format/data header without decoding

**Arguments:** `path`: string, required, max length 512.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"media.inspect","args":{"path":"cover.png"}}]}}
```

**Example result:** `{"format":"png","width":1,"height":1,"bits":8,"bytes":68}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["media.inspect",{"path":"cover.png"}]]}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"cover.png":{"format":"PNG","width":1,"height":1}}
```

</details>

### `os.debian_metadata`

Inspect one Debian package control paragraph offline, returning package, version, architecture, installedKiB, depends and preDepends

**Arguments:** `text`: string, required, max length 16384.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"os.debian_metadata","args":{"text":"Package: sample\nVersion: 1.2\nArchitecture: amd64\nInstalled-Size: 64\nDepends: base,\n helper\n"}}]}}
```

**Example result:** `{"package":"sample","version":"1.2","architecture":"amd64","installedKiB":64,"depends":"base, helper","preDepends":""}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["os.debian_metadata",{"text":"Package: sample\nVersion: 1.2\nArchitecture: amd64\nInstalled-Size: 64\nDepends: base,\n helper\n"}]]}
```

</details>

### `os.debian_metadata_file`

Read one local UTF-8 control paragraph at path. Inspect one Debian package control paragraph offline, returning package, version, architecture, installedKiB, depends and preDepends

**Arguments:** `path`: string, required, max length 512.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"os.debian_metadata_file","args":{"path":"primary.control"}}]}}
```

**Example result:** `{"package":"sample","version":"1.2","architecture":"amd64","installedKiB":64,"depends":"base, helper","preDepends":""}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["os.debian_metadata_file",{"path":"primary.control"}]]}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"primary.control":"Package: sample\nVersion: 1.2\nArchitecture: amd64\nInstalled-Size: 64\nDepends: base,\n helper\n"}
```

</details>

### `planning.frontier`

Find dependency-ready tasks and sorted remaining layers from a task graph plus completed task IDs

**Arguments:** `tasks`: array, required, max length 128; `completed`: array, required, max length 128.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"planning.frontier","args":{"tasks":[{"id":"spec","dependsOn":[]},{"id":"build","dependsOn":["spec"]},{"id":"review","dependsOn":["build"]}],"completed":["spec"]}}]}}
```

**Example result:** `{"ready":["build"],"layers":[["build"],["review"]],"remaining":2}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["planning.frontier",{"tasks":[{"id":"spec","dependsOn":[]},{"id":"build","dependsOn":["spec"]},{"id":"review","dependsOn":["build"]}],"completed":["spec"]}]]}
```

</details>

### `planning.frontier_file`

Read a local JSON snapshot at path, then run planning.frontier with its named fields. Find dependency-ready tasks and sorted remaining layers from a task graph plus completed task IDs

**Arguments:** `path`: string, required, max length 512.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"planning.frontier_file","args":{"path":"tasks.json"}}]}}
```

**Example result:** `{"ready":["build"],"layers":[["build"],["review"]],"remaining":2}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["planning.frontier_file",{"path":"tasks.json"}]]}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"tasks.json":{"tasks":[{"id":"spec","dependsOn":[]},{"id":"build","dependsOn":["spec"]},{"id":"review","dependsOn":["build"]}],"completed":["spec"]}}
```

</details>

### `planning.frontier_review`

Return the dependency frontier, sorted layers, remaining count and needsReview when remaining exceeds reviewAbove

**Arguments:** `tasks`: array, required, max length 128; `completed`: array, required, max length 128; `reviewAbove`: integer, required, min 0, max 128.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"planning.frontier_review","args":{"tasks":[{"id":"spec","dependsOn":[]},{"id":"build","dependsOn":["spec"]},{"id":"review","dependsOn":["build"]}],"completed":["spec"],"reviewAbove":1}}]}}
```

**Example result:** `{"ready":["build"],"layers":[["build"],["review"]],"remaining":2,"needsReview":true}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["planning.frontier_review",{"tasks":[{"id":"spec","dependsOn":[]},{"id":"build","dependsOn":["spec"]},{"id":"review","dependsOn":["build"]}],"completed":["spec"],"reviewAbove":1}]]}
```

</details>

### `planning.frontier_review_file`

Read a local JSON snapshot at path, then run planning.frontier_review with its named fields. Omit optional controls to keep the policy from the file. Only override parameters explicitly changed in the request. Return the dependency frontier, sorted layers, remaining count and needsReview when remaining exceeds reviewAbove

**Arguments:** `path`: string, required, max length 512; `reviewAbove`: integer, optional, min 0, max 128.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"planning.frontier_review_file","args":{"path":"review.json","reviewAbove":2}}]}}
```

**Example result:** `{"ready":["build"],"layers":[["build"],["review"]],"remaining":2,"needsReview":false}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["planning.frontier_review_file",{"path":"review.json","reviewAbove":2}]]}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"review.json":{"tasks":[{"id":"spec","dependsOn":[]},{"id":"build","dependsOn":["spec"]},{"id":"review","dependsOn":["build"]}],"completed":["spec"],"reviewAbove":1}}
```

</details>

### `planning.order`

Order up to 256 tasks in dependency-ready layers

**Arguments:** `tasks`: array, required, max length 256.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"planning.order","args":{"tasks":[{"id":"spec","dependsOn":[]},{"id":"build","dependsOn":["spec"]},{"id":"review","dependsOn":["build"]}]}}]}}
```

**Example result:** `{"layers":[["spec"],["build"],["review"]]}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["planning.order",{"tasks":[{"id":"spec","dependsOn":[]},{"id":"build","dependsOn":["spec"]},{"id":"review","dependsOn":["build"]}]}]]}
```

</details>

### `quality.binary`

Calculate binary validation metrics from expected and predicted labels

**Arguments:** `expected`: array, required, max length 2000; `predicted`: array, required, max length 2000.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"quality.binary","args":{"expected":[true,false,true],"predicted":[true,false,false]}}]}}
```

**Example result:** `{"truePositive":1,"falsePositive":0,"trueNegative":1,"falseNegative":1,"accuracy":0.6666666666666666,"precision":1,"recall":0.5,"f1":0.6666666666666666}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["quality.binary",{"expected":[true,false,true],"predicted":[true,false,false]}]]}
```

</details>

### `quality.equal`

Compare JSON values for exact structural equality

**Arguments:** `left`: json, required; `right`: json, required.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"quality.equal","args":{"left":{"score":8},"right":{"score":8}}}]}}
```

**Example result:** `true`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["quality.equal",{"left":{"score":8},"right":{"score":8}}]]}
```

</details>

### `quality.require`

Stop the workflow unless the condition holds

**Arguments:** `condition`: boolean, required; `message`: string, required, max length 96.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"quality.require","args":{"condition":true,"message":"Expected the checks to pass"}}]}}
```

**Example result:** `true`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["quality.require",{"condition":true,"message":"Expected the checks to pass"}]]}
```

</details>

### `research.shortlist`

Select article IDs from bibliographic records {id,year,doi}: keep year >= fromYear and optional DOI requirement, sort newest then ID, apply limit

**Arguments:** `records`: array, required, max length 128; `fromYear`: integer, required, min 1500, max 2200; `limit`: integer, required, min 1, max 64; `doiOnly`: boolean, required.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"research.shortlist","args":{"records":[{"id":"A","year":2026,"doi":"10.0/a"},{"id":"B","year":2025,"doi":""}],"fromYear":2025,"limit":5,"doiOnly":true}}]}}
```

**Example result:** `{"ids":["A"],"eligible":1}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["research.shortlist",{"records":[{"id":"A","year":2026,"doi":"10.0/a"},{"id":"B","year":2025,"doi":""}],"fromYear":2025,"limit":5,"doiOnly":true}]]}
```

</details>

### `research.shortlist_file`

Read a local JSON snapshot at path, then run research.shortlist with its named fields. Omit optional controls to keep the policy from the file. Only override parameters explicitly changed in the request. Select article IDs from bibliographic records {id,year,doi}: keep year >= fromYear and optional DOI requirement, sort newest then ID, apply limit

**Arguments:** `path`: string, required, max length 512; `fromYear`: integer, optional, min 1500, max 2200; `limit`: integer, optional, min 1, max 64; `doiOnly`: boolean, optional.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"research.shortlist_file","args":{"path":"studies.json","doiOnly":false}}]}}
```

**Example result:** `{"ids":["A","B"],"eligible":2}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["research.shortlist_file",{"path":"studies.json","doiOnly":false}]]}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"studies.json":{"records":[{"id":"A","year":2026,"doi":"10.0/a"},{"id":"B","year":2025,"doi":""}],"fromYear":2025,"limit":5,"doiOnly":true}}
```

</details>

### `security.remediation_file`

Read a local JSON snapshot at path, then run security.remediation_queue with its named fields. Omit optional controls to keep the policy from the file. Only override parameters explicitly changed in the request. Order recorded patch deadlines as of an ISO date; include records due on that day; read-only defensive triage

**Arguments:** `path`: string, required, max length 512; `asOf`: string, optional, max length 10.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"security.remediation_file","args":{"path":"deadlines.json"}}]}}
```

**Example result:** `{"dueIds":["CVE-2099-1000"],"knownRansomwareDue":1,"pending":1}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["security.remediation_file",{"path":"deadlines.json"}]]}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"deadlines.json":{"records":[{"id":"CVE-2099-1000","dueDate":"2099-01-03","ransomware":"Known"},{"id":"CVE-2099-2000","dueDate":"2099-01-06","ransomware":"Unknown"}],"asOf":"2099-01-04"}}
```

</details>

### `security.remediation_queue`

Order recorded patch deadlines as of an ISO date; include records due on that day; read-only defensive triage

**Arguments:** `records`: array, required, max length 128; `asOf`: string, required, max length 10.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"security.remediation_queue","args":{"records":[{"id":"CVE-2099-1000","dueDate":"2099-01-03","ransomware":"Known"},{"id":"CVE-2099-2000","dueDate":"2099-01-06","ransomware":"Unknown"}],"asOf":"2099-01-04"}}]}}
```

**Example result:** `{"dueIds":["CVE-2099-1000"],"knownRansomwareDue":1,"pending":1}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["security.remediation_queue",{"records":[{"id":"CVE-2099-1000","dueDate":"2099-01-03","ransomware":"Known"},{"id":"CVE-2099-2000","dueDate":"2099-01-06","ransomware":"Unknown"}],"asOf":"2099-01-04"}]]}
```

</details>

### `stats.describe`

Count, range, mean, median and population standard deviation

**Arguments:** `values`: array, required, max length 2000.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"stats.describe","args":{"values":[4,8,12]}}]}}
```

**Example result:** `{"count":3,"min":4,"max":12,"mean":8,"median":8,"standardDeviation":3.265986323710904}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["stats.describe",{"values":[4,8,12]}]]}
```

</details>

### `text.compare`

Report the first differing line in two strings

**Arguments:** `left`: string, required, max length 131072; `right`: string, required, max length 131072.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"text.compare","args":{"left":"draft\nold","right":"draft\nnew"}}]}}
```

**Example result:** `{"equal":false,"firstDifference":2,"leftLines":2,"rightLines":2}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["text.compare",{"left":"draft\nold","right":"draft\nnew"}]]}
```

</details>

### `text.lines`

Select a line range from text

**Arguments:** `text`: string, required, max length 131072; `start`: integer, required, min 1, max 200000; `count`: integer, required, min 1, max 1000.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"text.lines","args":{"text":"draft\nmethod\nresults","start":2,"count":2}}]}}
```

**Example result:** `"method\nresults"`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["text.lines",{"text":"draft\nmethod\nresults","start":2,"count":2}]]}
```

</details>

### `text.measure`

Count words, lines and UTF-8 bytes

**Arguments:** `text`: string, required, max length 131072.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"text.measure","args":{"text":"# Field notes\n\n## Method\nSee https://example.com/field-notes.\nTODO: check the sample size.\n"}}]}}
```

**Example result:** `{"bytes":91,"lines":6,"words":14}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["text.measure",{"text":"# Field notes\n\n## Method\nSee https://example.com/field-notes.\nTODO: check the sample size.\n"}]]}
```

</details>

### `text.replace`

Replace a literal in memory; never edits a file

**Arguments:** `text`: string, required, max length 131072; `find`: string, required, max length 96; `replacement`: string, required, max length 131072.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"text.replace","args":{"text":"version draft","find":"draft","replacement":"final"}}]}}
```

**Example result:** `"version final"`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["text.replace",{"text":"version draft","find":"draft","replacement":"final"}]]}
```

</details>

### `time.delta`

Difference in seconds between two ISO UTC timestamps

**Arguments:** `start`: string, required, max length 96; `end`: string, required, max length 96.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"time.delta","args":{"start":"2030-01-01T08:00:00Z","end":"2030-01-01T08:00:01.500Z"}}]}}
```

**Example result:** `1.5`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["time.delta",{"start":"2030-01-01T08:00:00Z","end":"2030-01-01T08:00:01.500Z"}]]}
```

</details>

### `time.wait`

Wait for a bounded, cancellable delay

**Arguments:** `milliseconds`: integer, required, min 0, max 60000.

```json
{"action":"run","plan":{"version":1,"steps":[{"id":"result","op":"time.wait","args":{"milliseconds":0}}]}}
```

**Example result:** `true`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["time.wait",{"milliseconds":0}]]}
```

</details>

## Named recipes

### `repo.inventory`

Inventory a bounded repository slice

**Required inputs:** `path`. **Defaults (overridable):** `{"limit":400}`.

**Steps:** `files.list` → `code.inventory`.

```json
{"action":"recipe","name":"repo.inventory","input":{"path":"."}}
```

**Example result:** `{"counts":{"count":13,"extensions":{"control":1,"json":8,"md":1,"png":1,"txt":1,"wav":1}},"partial":false}`.

<details><summary>Expanded workflow with bound input and defaults</summary>

```json
{"action":"run","input":{"limit":400,"path":"."},"plan":{"version":1,"steps":[{"id":"files","op":"files.list","args":{"path":{"$ref":"input.path"},"limit":{"$ref":"input.limit"}}},{"id":"summary","op":"code.inventory","args":{"files":{"$ref":"files.files"}}}],"return":{"counts":{"$ref":"summary"},"partial":{"$ref":"files.truncated"}}}}
```

</details>

<details><summary>Compact Qwen draft</summary>

```json
{"r":"repo.inventory","a":{"path":{"@":"input.path"}}}
```

</details>

### `repo.triage`

Locate source references without shipping whole files

**Required inputs:** `path`, `query`. **Defaults (overridable):** `{"limit":12}`.

**Steps:** `files.search`.

```json
{"action":"recipe","name":"repo.triage","input":{"path":".","query":"sample size"}}
```

**Example result:** `{"hits":[{"path":"README.md","line":5,"column":17,"snippet":"TODO: check the sample size."}],"truncated":false,"skipped":2}`.

<details><summary>Expanded workflow with bound input and defaults</summary>

```json
{"action":"run","input":{"limit":12,"path":".","query":"sample size"},"plan":{"version":1,"steps":[{"id":"matches","op":"files.search","args":{"path":{"$ref":"input.path"},"query":{"$ref":"input.query"},"limit":{"$ref":"input.limit"}}}]}}
```

</details>

<details><summary>Compact Qwen draft</summary>

```json
{"r":"repo.triage","a":{"path":{"@":"input.path"},"query":{"@":"input.query"}}}
```

</details>

### `source.review`

Count source lines and find TODO/FIXME/HACK markers in a window

**Required inputs:** `path`.

**Steps:** `files.read` → `code.todos`.

```json
{"action":"recipe","name":"source.review","input":{"path":"README.md"}}
```

**Example result:** `{"totalLines":6,"markers":[{"line":5,"text":"TODO: check the sample size."}]}`.

<details><summary>Expanded workflow with bound input and defaults</summary>

```json
{"action":"run","input":{"path":"README.md"},"plan":{"version":1,"steps":[{"id":"file","op":"files.read","args":{"path":{"$ref":"input.path"},"lines":600}},{"id":"markers","op":"code.todos","args":{"text":{"$ref":"file.text"}}}],"return":{"totalLines":{"$ref":"file.totalLines"},"markers":{"$ref":"markers"}}}}
```

</details>

<details><summary>Compact Qwen draft</summary>

```json
{"r":"source.review","a":{"path":{"@":"input.path"}}}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"README.md":"# Field notes\n\n## Method\nSee https://example.com/field-notes.\nTODO: check the sample size.\n"}
```

</details>

### `source.window`

Read an exact line window and return the excerpt plus the full-file line count

**Required inputs:** `path`, `start`, `lines`.

**Steps:** `files.excerpt`.

```json
{"action":"recipe","name":"source.window","input":{"path":"README.md","start":3,"lines":2}}
```

**Example result:** `{"excerpt":"## Method\nSee https://example.com/field-notes.","totalLines":6}`.

<details><summary>Expanded workflow with bound input and defaults</summary>

```json
{"action":"run","input":{"path":"README.md","start":3,"lines":2},"plan":{"version":1,"steps":[{"id":"file","op":"files.excerpt","args":{"path":{"$ref":"input.path"},"start":{"$ref":"input.start"},"lines":{"$ref":"input.lines"}}}]}}
```

</details>

<details><summary>Compact Qwen draft</summary>

```json
{"r":"source.window","a":{"path":{"@":"input.path"},"start":{"@":"input.start"},"lines":{"@":"input.lines"}}}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"README.md":"# Field notes\n\n## Method\nSee https://example.com/field-notes.\nTODO: check the sample size.\n"}
```

</details>

### `source.word_count`

Count Unicode words in the first N lines and report the full-file line count

**Required inputs:** `path`, `lines`.

**Steps:** `files.measure_text`.

```json
{"action":"recipe","name":"source.word_count","input":{"path":"README.md","lines":3}}
```

**Example result:** `{"words":3,"totalLines":6}`.

<details><summary>Expanded workflow with bound input and defaults</summary>

```json
{"action":"run","input":{"path":"README.md","lines":3},"plan":{"version":1,"steps":[{"id":"measure","op":"files.measure_text","args":{"path":{"$ref":"input.path"},"lines":{"$ref":"input.lines"}}}]}}
```

</details>

<details><summary>Compact Qwen draft</summary>

```json
{"r":"source.word_count","a":{"path":{"@":"input.path"},"lines":{"@":"input.lines"}}}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"README.md":"# Field notes\n\n## Method\nSee https://example.com/field-notes.\nTODO: check the sample size.\n"}
```

</details>

### `artifact.provenance`

Read original byte count, SHA-256 and total lines from one UTF-8 file snapshot

**Required inputs:** `path`.

**Steps:** `files.provenance`.

```json
{"action":"recipe","name":"artifact.provenance","input":{"path":"README.md"}}
```

**Example result:** `{"bytes":91,"sha256":"1c473a0c3dd67cba42afd312f77fe2142d08659b4b4c6b1ad19a1ea379b49f18","totalLines":6}`.

<details><summary>Expanded workflow with bound input and defaults</summary>

```json
{"action":"run","input":{"path":"README.md"},"plan":{"version":1,"steps":[{"id":"provenance","op":"files.provenance","args":{"path":{"$ref":"input.path"}}}]}}
```

</details>

<details><summary>Compact Qwen draft</summary>

```json
{"r":"artifact.provenance","a":{"path":{"@":"input.path"}}}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"README.md":"# Field notes\n\n## Method\nSee https://example.com/field-notes.\nTODO: check the sample size.\n"}
```

</details>

### `docs.review`

Markdown outline and links from the first 600 lines

**Required inputs:** `path`.

**Steps:** `files.read` → `docs.outline` → `docs.references`.

```json
{"action":"recipe","name":"docs.review","input":{"path":"README.md"}}
```

**Example result:** `{"headings":[{"line":1,"level":1,"title":"Field notes"},{"line":3,"level":2,"title":"Method"}],"urls":["https://example.com/field-notes"],"totalLines":6}`.

<details><summary>Expanded workflow with bound input and defaults</summary>

```json
{"action":"run","input":{"path":"README.md"},"plan":{"version":1,"steps":[{"id":"file","op":"files.read","args":{"path":{"$ref":"input.path"},"lines":600}},{"id":"heading","op":"docs.outline","args":{"text":{"$ref":"file.text"}}},{"id":"links","op":"docs.references","args":{"text":{"$ref":"file.text"}}}],"return":{"headings":{"$ref":"heading"},"urls":{"$ref":"links"},"totalLines":{"$ref":"file.totalLines"}}}}
```

</details>

<details><summary>Compact Qwen draft</summary>

```json
{"r":"docs.review","a":{"path":{"@":"input.path"}}}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"README.md":"# Field notes\n\n## Method\nSee https://example.com/field-notes.\nTODO: check the sample size.\n"}
```

</details>

### `docs.references`

Extract a URL array from supplied raw text, not a path

**Required inputs:** `text`.

**Steps:** `docs.references`.

```json
{"action":"recipe","name":"docs.references","input":{"text":"# Field notes\n\n## Method\nSee https://example.com/field-notes.\nTODO: check the sample size.\n"}}
```

**Example result:** `["https://example.com/field-notes"]`.

<details><summary>Expanded workflow with bound input and defaults</summary>

```json
{"action":"run","input":{"text":"# Field notes\n\n## Method\nSee https://example.com/field-notes.\nTODO: check the sample size.\n"},"plan":{"version":1,"steps":[{"id":"links","op":"docs.references","args":{"text":{"$ref":"input.text"}}}]}}
```

</details>

<details><summary>Compact Qwen draft</summary>

```json
{"r":"docs.references","a":{"text":{"@":"input.text"}}}
```

</details>

### `csv.summary`

Compute column statistics from local CSV text

**Required inputs:** `text`, `field`.

**Steps:** `data.csv` → `data.column` → `stats.describe`.

```json
{"action":"recipe","name":"csv.summary","input":{"text":"item,score\nblue,4\nblue,8\nred,12\n","field":"score"}}
```

**Example result:** `{"count":3,"min":4,"max":12,"mean":8,"median":8,"standardDeviation":3.265986323710904}`.

<details><summary>Expanded workflow with bound input and defaults</summary>

```json
{"action":"run","input":{"text":"item,score\nblue,4\nblue,8\nred,12\n","field":"score"},"plan":{"version":1,"steps":[{"id":"table","op":"data.csv","args":{"text":{"$ref":"input.text"}}},{"id":"column","op":"data.column","args":{"rows":{"$ref":"table.rows"},"field":{"$ref":"input.field"},"numeric":true}},{"id":"stats","op":"stats.describe","args":{"values":{"$ref":"column"}}}]}}
```

</details>

<details><summary>Compact Qwen draft</summary>

```json
{"r":"csv.summary","a":{"text":{"@":"input.text"},"field":{"@":"input.field"}}}
```

</details>

### `csv.frequency`

Count categorical values from local CSV text

**Required inputs:** `text`, `field`.

**Steps:** `data.csv` → `data.column` → `data.frequency`.

```json
{"action":"recipe","name":"csv.frequency","input":{"text":"item,score\nblue,4\nblue,8\nred,12\n","field":"item"}}
```

**Example result:** `[{"value":"blue","count":2},{"value":"red","count":1}]`.

<details><summary>Expanded workflow with bound input and defaults</summary>

```json
{"action":"run","input":{"text":"item,score\nblue,4\nblue,8\nred,12\n","field":"item"},"plan":{"version":1,"steps":[{"id":"table","op":"data.csv","args":{"text":{"$ref":"input.text"}}},{"id":"column","op":"data.column","args":{"rows":{"$ref":"table.rows"},"field":{"$ref":"input.field"}}},{"id":"frequency","op":"data.frequency","args":{"values":{"$ref":"column"}}}]}}
```

</details>

<details><summary>Compact Qwen draft</summary>

```json
{"r":"csv.frequency","a":{"text":{"@":"input.text"},"field":{"@":"input.field"}}}
```

</details>

### `media.inspect`

Inspect local PCM/float WAV or PNG metadata

**Required inputs:** `path`.

**Steps:** `media.inspect`.

```json
{"action":"recipe","name":"media.inspect","input":{"path":"cover.png"}}
```

**Example result:** `{"format":"png","width":1,"height":1,"bits":8,"bytes":68}`.

<details><summary>Expanded workflow with bound input and defaults</summary>

```json
{"action":"run","input":{"path":"cover.png"},"plan":{"version":1,"steps":[{"id":"metadata","op":"media.inspect","args":{"path":{"$ref":"input.path"}}}]}}
```

</details>

<details><summary>Compact Qwen draft</summary>

```json
{"r":"media.inspect","a":{"path":{"@":"input.path"}}}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"cover.png":{"format":"PNG","width":1,"height":1}}
```

</details>

### `media.duration`

Return only the duration number in seconds for a local PCM/float WAV

**Required inputs:** `path`.

**Steps:** `media.inspect`.

```json
{"action":"recipe","name":"media.duration","input":{"path":"sample.wav"}}
```

**Example result:** `1`.

<details><summary>Expanded workflow with bound input and defaults</summary>

```json
{"action":"run","input":{"path":"sample.wav"},"plan":{"version":1,"steps":[{"id":"metadata","op":"media.inspect","args":{"path":{"$ref":"input.path"}}}],"return":{"$ref":"metadata.seconds"}}}
```

</details>

<details><summary>Compact Qwen draft</summary>

```json
{"r":"media.duration","a":{"path":{"@":"input.path"}}}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"sample.wav":{"format":"PCM WAV","seconds":1}}
```

</details>

### `tasks.order`

Create dependency-ready batches for agent handoffs

**Required inputs:** `tasks`.

**Steps:** `planning.order`.

```json
{"action":"recipe","name":"tasks.order","input":{"tasks":[{"id":"spec","dependsOn":[]},{"id":"build","dependsOn":["spec"]},{"id":"review","dependsOn":["build"]}]}}
```

**Example result:** `{"layers":[["spec"],["build"],["review"]]}`.

<details><summary>Expanded workflow with bound input and defaults</summary>

```json
{"action":"run","input":{"tasks":[{"id":"spec","dependsOn":[]},{"id":"build","dependsOn":["spec"]},{"id":"review","dependsOn":["build"]}]},"plan":{"version":1,"steps":[{"id":"layers","op":"planning.order","args":{"tasks":{"$ref":"input.tasks"}}}]}}
```

</details>

<details><summary>Compact Qwen draft</summary>

```json
{"r":"tasks.order","a":{"tasks":{"@":"input.tasks"}}}
```

</details>

### `eval.binary`

Score binary predictions without sending examples to the agent

**Required inputs:** `expected`, `predicted`.

**Steps:** `quality.binary`.

```json
{"action":"recipe","name":"eval.binary","input":{"expected":[true,false,true],"predicted":[true,false,false]}}
```

**Example result:** `{"truePositive":1,"falsePositive":0,"trueNegative":1,"falseNegative":1,"accuracy":0.6666666666666666,"precision":1,"recall":0.5,"f1":0.6666666666666666}`.

<details><summary>Expanded workflow with bound input and defaults</summary>

```json
{"action":"run","input":{"expected":[true,false,true],"predicted":[true,false,false]},"plan":{"version":1,"steps":[{"id":"metrics","op":"quality.binary","args":{"expected":{"$ref":"input.expected"},"predicted":{"$ref":"input.predicted"}}}]}}
```

</details>

<details><summary>Compact Qwen draft</summary>

```json
{"r":"eval.binary","a":{"expected":{"@":"input.expected"},"predicted":{"@":"input.predicted"}}}
```

</details>

### `quality.verify`

Compare a workspace artifact against a known SHA-256

**Required inputs:** `path`, `sha256`.

**Steps:** `files.fingerprint` → `quality.equal` → `quality.require`.

```json
{"action":"recipe","name":"quality.verify","input":{"path":"README.md","sha256":"1c473a0c3dd67cba42afd312f77fe2142d08659b4b4c6b1ad19a1ea379b49f18"}}
```

**Example result:** `{"verified":true,"artifact":{"bytes":91,"sha256":"1c473a0c3dd67cba42afd312f77fe2142d08659b4b4c6b1ad19a1ea379b49f18"}}`.

<details><summary>Expanded workflow with bound input and defaults</summary>

```json
{"action":"run","input":{"path":"README.md","sha256":"1c473a0c3dd67cba42afd312f77fe2142d08659b4b4c6b1ad19a1ea379b49f18"},"plan":{"version":1,"steps":[{"id":"artifact","op":"files.fingerprint","args":{"path":{"$ref":"input.path"}}},{"id":"match","op":"quality.equal","args":{"left":{"$ref":"artifact.sha256"},"right":{"$ref":"input.sha256"}}},{"id":"gate","op":"quality.require","args":{"condition":{"$ref":"match"},"message":"Artifact checksum does not match"}}],"return":{"verified":{"$ref":"gate"},"artifact":{"$ref":"artifact"}}}}
```

</details>

<details><summary>Compact Qwen draft</summary>

```json
{"r":"quality.verify","a":{"path":{"@":"input.path"},"sha256":{"@":"input.sha256"}}}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"README.md":"# Field notes\n\n## Method\nSee https://example.com/field-notes.\nTODO: check the sample size.\n"}
```

</details>

### `agent.prepare`

Read the local snapshot and return {"ready":"array","layers":"array","remaining":"integer"} using planning.frontier_file

**Required inputs:** `path`.

**Steps:** `planning.frontier_file`.

```json
{"action":"recipe","name":"agent.prepare","input":{"path":"tasks.json"}}
```

**Example result:** `{"ready":["build"],"layers":[["build"],["review"]],"remaining":2}`.

<details><summary>Expanded workflow with bound input and defaults</summary>

```json
{"action":"run","input":{"path":"tasks.json"},"plan":{"version":1,"steps":[{"id":"result","op":"planning.frontier_file","args":{"path":{"$ref":"input.path"}}}]}}
```

</details>

<details><summary>Compact Qwen draft</summary>

```json
{"r":"agent.prepare","a":{"path":{"@":"input.path"}}}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"tasks.json":{"tasks":[{"id":"spec","dependsOn":[]},{"id":"build","dependsOn":["spec"]},{"id":"review","dependsOn":["build"]}],"completed":["spec"]}}
```

</details>

### `research.screen_file`

Read the local snapshot and return {"ids":"array","eligible":"integer"} using research.shortlist_file; omit controls to preserve the file policy

**Required inputs:** `path`. **Optional operation inputs:** `fromYear`, `limit`, `doiOnly`.

**Steps:** `research.shortlist_file`.

```json
{"action":"recipe","name":"research.screen_file","input":{"path":"studies.json","doiOnly":false}}
```

**Example result:** `{"ids":["A","B"],"eligible":2}`.

<details><summary>Expanded workflow with bound input and defaults</summary>

```json
{"action":"run","input":{"path":"studies.json","doiOnly":false},"plan":{"version":1,"steps":[{"id":"result","op":"research.shortlist_file","args":{"path":{"$ref":"input.path"},"doiOnly":{"$ref":"input.doiOnly"}}}]}}
```

</details>

<details><summary>Compact Qwen draft</summary>

```json
{"r":"research.screen_file","a":{"path":{"@":"input.path"},"doiOnly":{"@":"input.doiOnly"}}}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"studies.json":{"records":[{"id":"A","year":2026,"doi":"10.0/a"},{"id":"B","year":2025,"doi":""}],"fromYear":2025,"limit":5,"doiOnly":true}}
```

</details>

### `analysis.summarize_file`

Read the local snapshot and return {"count":"integer","min":"integer","max":"integer","median":"number","atOrAbove":"integer"} using analysis.distribution_file; omit controls to preserve the file policy

**Required inputs:** `path`. **Optional operation inputs:** `threshold`.

**Steps:** `analysis.distribution_file`.

```json
{"action":"recipe","name":"analysis.summarize_file","input":{"path":"measurements.json"}}
```

**Example result:** `{"count":4,"min":4,"max":16,"median":10,"atOrAbove":3}`.

<details><summary>Expanded workflow with bound input and defaults</summary>

```json
{"action":"run","input":{"path":"measurements.json"},"plan":{"version":1,"steps":[{"id":"result","op":"analysis.distribution_file","args":{"path":{"$ref":"input.path"}}}]}}
```

</details>

<details><summary>Compact Qwen draft</summary>

```json
{"r":"analysis.summarize_file","a":{"path":{"@":"input.path"}}}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"measurements.json":{"values":[4,8,12,16],"threshold":8}}
```

</details>

### `math.ratio_file`

Read the local snapshot and return {"value":"string"} using math.scaled_ratio_file; omit controls to preserve the file policy; scale asserts the stored operand, never infer it from decimal places

**Required inputs:** `path`. **Optional operation inputs:** `scale`, `places`.

**Steps:** `math.scaled_ratio_file`.

```json
{"action":"recipe","name":"math.ratio_file","input":{"path":"budget.json","places":2}}
```

**Example result:** `{"value":"87.50"}`.

<details><summary>Expanded workflow with bound input and defaults</summary>

```json
{"action":"run","input":{"path":"budget.json","places":2},"plan":{"version":1,"steps":[{"id":"result","op":"math.scaled_ratio_file","args":{"path":{"$ref":"input.path"},"places":{"$ref":"input.places"}}}]}}
```

</details>

<details><summary>Compact Qwen draft</summary>

```json
{"r":"math.ratio_file","a":{"path":{"@":"input.path"},"places":{"@":"input.places"}}}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"budget.json":{"numerator":7,"denominator":8,"scale":100,"places":1}}
```

</details>

### `os.inspect_package`

Read the local snapshot and return {"package":"string","version":"string","architecture":"string","installedKiB":"integer","depends":"string","preDepends":"string"} using os.debian_metadata_file

**Required inputs:** `path`.

**Steps:** `os.debian_metadata_file`.

```json
{"action":"recipe","name":"os.inspect_package","input":{"path":"primary.control"}}
```

**Example result:** `{"package":"sample","version":"1.2","architecture":"amd64","installedKiB":64,"depends":"base, helper","preDepends":""}`.

<details><summary>Expanded workflow with bound input and defaults</summary>

```json
{"action":"run","input":{"path":"primary.control"},"plan":{"version":1,"steps":[{"id":"result","op":"os.debian_metadata_file","args":{"path":{"$ref":"input.path"}}}]}}
```

</details>

<details><summary>Compact Qwen draft</summary>

```json
{"r":"os.inspect_package","a":{"path":{"@":"input.path"}}}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"primary.control":"Package: sample\nVersion: 1.2\nArchitecture: amd64\nInstalled-Size: 64\nDepends: base,\n helper\n"}
```

</details>

### `security.review_deadlines`

Read the local snapshot and return {"dueIds":"array","knownRansomwareDue":"integer","pending":"integer"} using security.remediation_file; omit controls to preserve the file policy

**Required inputs:** `path`. **Optional operation inputs:** `asOf`.

**Steps:** `security.remediation_file`.

```json
{"action":"recipe","name":"security.review_deadlines","input":{"path":"deadlines.json"}}
```

**Example result:** `{"dueIds":["CVE-2099-1000"],"knownRansomwareDue":1,"pending":1}`.

<details><summary>Expanded workflow with bound input and defaults</summary>

```json
{"action":"run","input":{"path":"deadlines.json"},"plan":{"version":1,"steps":[{"id":"result","op":"security.remediation_file","args":{"path":{"$ref":"input.path"}}}]}}
```

</details>

<details><summary>Compact Qwen draft</summary>

```json
{"r":"security.review_deadlines","a":{"path":{"@":"input.path"}}}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"deadlines.json":{"records":[{"id":"CVE-2099-1000","dueDate":"2099-01-03","ransomware":"Known"},{"id":"CVE-2099-2000","dueDate":"2099-01-06","ransomware":"Unknown"}],"asOf":"2099-01-04"}}
```

</details>

### `agent.prepare_and_gate`

Read the local snapshot and return {"ready":"array","layers":"array","remaining":"integer","needsReview":"boolean"} using planning.frontier_review_file; omit controls to preserve the file policy

**Required inputs:** `path`. **Optional operation inputs:** `reviewAbove`.

**Steps:** `planning.frontier_review_file`.

```json
{"action":"recipe","name":"agent.prepare_and_gate","input":{"path":"review.json","reviewAbove":2}}
```

**Example result:** `{"ready":["build"],"layers":[["build"],["review"]],"remaining":2,"needsReview":false}`.

<details><summary>Expanded workflow with bound input and defaults</summary>

```json
{"action":"run","input":{"path":"review.json","reviewAbove":2},"plan":{"version":1,"steps":[{"id":"result","op":"planning.frontier_review_file","args":{"path":{"$ref":"input.path"},"reviewAbove":{"$ref":"input.reviewAbove"}}}]}}
```

</details>

<details><summary>Compact Qwen draft</summary>

```json
{"r":"agent.prepare_and_gate","a":{"path":{"@":"input.path"},"reviewAbove":{"@":"input.reviewAbove"}}}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"review.json":{"tasks":[{"id":"spec","dependsOn":[]},{"id":"build","dependsOn":["spec"]},{"id":"review","dependsOn":["build"]}],"completed":["spec"],"reviewAbove":1}}
```

</details>

## Complete workflow examples

### `agent.handoff`

Prepare a dependency-ready handoff; report whether it is safe to dispatch without review. Do not start any agent.

**Role:** agent. This graph is not a registered recipe; submit the complete request.

```json
{
  "action": "run",
  "input": {
    "path": "review.json",
    "reviewAbove": 2
  },
  "plan": {
    "version": 1,
    "steps": [
      {
        "id": "frontier",
        "op": "planning.frontier_review_file",
        "args": {
          "path": {
            "$ref": "input.path"
          },
          "reviewAbove": {
            "$ref": "input.reviewAbove"
          }
        }
      },
      {
        "id": "ready",
        "op": "logic.not",
        "args": {
          "value": {
            "$ref": "frontier.needsReview"
          }
        }
      },
      {
        "id": "has_work",
        "op": "logic.compare",
        "args": {
          "left": {
            "$ref": "frontier.remaining"
          },
          "right": 0,
          "operator": "gt"
        }
      },
      {
        "id": "handoff",
        "op": "logic.all",
        "args": {
          "values": [
            {
              "$ref": "ready"
            },
            {
              "$ref": "has_work"
            }
          ]
        }
      }
    ],
    "return": {
      "ready": {
        "$ref": "frontier.ready"
      },
      "remaining": {
        "$ref": "frontier.remaining"
      },
      "allowHandoff": {
        "$ref": "handoff"
      }
    }
  }
}
```

**Example result:** `{"ready":["build"],"remaining":2,"allowHandoff":true}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["planning.frontier_review_file",{"path":{"@":"input.path"},"reviewAbove":{"@":"input.reviewAbove"}}],["logic.not",{"value":{"@":"1.needsReview"}}],["logic.compare",{"left":{"@":"1.remaining"},"right":0,"operator":"gt"}],["logic.all",{"values":[{"@":"2"},{"@":"3"}]}]],"o":{"ready":{"@":"1.ready"},"remaining":{"@":"1.remaining"},"allowHandoff":{"@":"4"}}}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"review.json":{"tasks":[{"id":"spec","dependsOn":[]},{"id":"build","dependsOn":["spec"]},{"id":"review","dependsOn":["build"]}],"completed":["spec"],"reviewAbove":1}}
```

</details>

### `research.screen_policies`

Read a local export once and compare strict DOI and relaxed screening on the same records.

**Role:** research. This graph is not a registered recipe; submit the complete request.

```json
{
  "action": "run",
  "input": {
    "path": "studies.json"
  },
  "plan": {
    "version": 1,
    "steps": [
      {
        "id": "data",
        "op": "files.read_json",
        "args": {
          "path": {
            "$ref": "input.path"
          }
        }
      },
      {
        "id": "strict",
        "op": "research.shortlist",
        "args": {
          "records": {
            "$ref": "data.records"
          },
          "fromYear": {
            "$ref": "data.fromYear"
          },
          "limit": {
            "$ref": "data.limit"
          },
          "doiOnly": true
        }
      },
      {
        "id": "relaxed",
        "op": "research.shortlist",
        "args": {
          "records": {
            "$ref": "data.records"
          },
          "fromYear": {
            "$ref": "data.fromYear"
          },
          "limit": {
            "$ref": "data.limit"
          },
          "doiOnly": false
        }
      }
    ],
    "return": {
      "strictIds": {
        "$ref": "strict.ids"
      },
      "strictCount": {
        "$ref": "strict.eligible"
      },
      "relaxedCount": {
        "$ref": "relaxed.eligible"
      }
    }
  }
}
```

**Example result:** `{"strictIds":["A"],"strictCount":1,"relaxedCount":2}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["files.read_json",{"path":{"@":"input.path"}}],["research.shortlist",{"records":{"@":"1.records"},"fromYear":{"@":"1.fromYear"},"limit":{"@":"1.limit"},"doiOnly":true}],["research.shortlist",{"records":{"@":"1.records"},"fromYear":{"@":"1.fromYear"},"limit":{"@":"1.limit"},"doiOnly":false}]],"o":{"strictIds":{"@":"2.ids"},"strictCount":{"@":"2.eligible"},"relaxedCount":{"@":"3.eligible"}}}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"studies.json":{"records":[{"id":"A","year":2026,"doi":"10.0/a"},{"id":"B","year":2025,"doi":""}],"fromYear":2025,"limit":5,"doiOnly":true}}
```

</details>

### `analysis.compare_thresholds`

Parse a snapshot once and compare two thresholds over the same integer observations.

**Role:** analysis. This graph is not a registered recipe; submit the complete request.

```json
{
  "action": "run",
  "input": {
    "path": "measurements.json",
    "upper": 12
  },
  "plan": {
    "version": 1,
    "steps": [
      {
        "id": "data",
        "op": "files.read_json",
        "args": {
          "path": {
            "$ref": "input.path"
          }
        }
      },
      {
        "id": "base",
        "op": "analysis.distribution",
        "args": {
          "values": {
            "$ref": "data.values"
          },
          "threshold": {
            "$ref": "data.threshold"
          }
        }
      },
      {
        "id": "upper",
        "op": "analysis.distribution",
        "args": {
          "values": {
            "$ref": "data.values"
          },
          "threshold": {
            "$ref": "input.upper"
          }
        }
      }
    ],
    "return": {
      "count": {
        "$ref": "base.count"
      },
      "median": {
        "$ref": "base.median"
      },
      "atBase": {
        "$ref": "base.atOrAbove"
      },
      "atUpper": {
        "$ref": "upper.atOrAbove"
      }
    }
  }
}
```

**Example result:** `{"count":4,"median":10,"atBase":3,"atUpper":2}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["files.read_json",{"path":{"@":"input.path"}}],["analysis.distribution",{"values":{"@":"1.values"},"threshold":{"@":"1.threshold"}}],["analysis.distribution",{"values":{"@":"1.values"},"threshold":{"@":"input.upper"}}]],"o":{"count":{"@":"2.count"},"median":{"@":"2.median"},"atBase":{"@":"2.atOrAbove"},"atUpper":{"@":"3.atOrAbove"}}}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"measurements.json":{"values":[4,8,12,16],"threshold":8}}
```

</details>

### `calculation.verify_ratio`

Calculate fixed-decimal percent with an asserted source scale, and compare the exact formatted result.

**Role:** calculation. This graph is not a registered recipe; submit the complete request.

```json
{
  "action": "run",
  "input": {
    "path": "budget.json",
    "scale": 100,
    "places": 2,
    "expected": "87.50"
  },
  "plan": {
    "version": 1,
    "steps": [
      {
        "id": "ratio",
        "op": "math.scaled_ratio_file",
        "args": {
          "path": {
            "$ref": "input.path"
          },
          "scale": {
            "$ref": "input.scale"
          },
          "places": {
            "$ref": "input.places"
          }
        }
      },
      {
        "id": "matches",
        "op": "quality.equal",
        "args": {
          "left": {
            "$ref": "ratio.value"
          },
          "right": {
            "$ref": "input.expected"
          }
        }
      }
    ],
    "return": {
      "value": {
        "$ref": "ratio.value"
      },
      "matches": {
        "$ref": "matches"
      }
    }
  }
}
```

**Example result:** `{"value":"87.50","matches":true}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["math.scaled_ratio_file",{"path":{"@":"input.path"},"scale":{"@":"input.scale"},"places":{"@":"input.places"}}],["quality.equal",{"left":{"@":"1.value"},"right":{"@":"input.expected"}}]],"o":{"value":{"@":"1.value"},"matches":{"@":"2"}}}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"budget.json":{"numerator":7,"denominator":8,"scale":100,"places":1}}
```

</details>

### `os.compare_packages`

Compare two local Debian control records without installing packages or executing shell commands.

**Role:** os. This graph is not a registered recipe; submit the complete request.

```json
{
  "action": "run",
  "input": {
    "path": "packages.json"
  },
  "plan": {
    "version": 1,
    "steps": [
      {
        "id": "data",
        "op": "files.read_json",
        "args": {
          "path": {
            "$ref": "input.path"
          }
        }
      },
      {
        "id": "primary",
        "op": "os.debian_metadata",
        "args": {
          "text": {
            "$ref": "data.primary"
          }
        }
      },
      {
        "id": "comparison",
        "op": "os.debian_metadata",
        "args": {
          "text": {
            "$ref": "data.comparison"
          }
        }
      },
      {
        "id": "delta",
        "op": "math.compute",
        "args": {
          "left": {
            "$ref": "comparison.installedKiB"
          },
          "right": {
            "$ref": "primary.installedKiB"
          },
          "operator": "subtract"
        }
      }
    ],
    "return": {
      "primaryArch": {
        "$ref": "primary.architecture"
      },
      "comparisonArch": {
        "$ref": "comparison.architecture"
      },
      "deltaKiB": {
        "$ref": "delta"
      }
    }
  }
}
```

**Example result:** `{"primaryArch":"amd64","comparisonArch":"arm64","deltaKiB":16}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["files.read_json",{"path":{"@":"input.path"}}],["os.debian_metadata",{"text":{"@":"1.primary"}}],["os.debian_metadata",{"text":{"@":"1.comparison"}}],["math.compute",{"left":{"@":"3.installedKiB"},"right":{"@":"2.installedKiB"},"operator":"subtract"}]],"o":{"primaryArch":{"@":"2.architecture"},"comparisonArch":{"@":"3.architecture"},"deltaKiB":{"@":"4"}}}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"packages.json":{"primary":"Package: sample\nVersion: 1.2\nArchitecture: amd64\nInstalled-Size: 64\nDepends: base,\n helper\n","comparison":"Package: sample\nVersion: 1.2\nArchitecture: arm64\nInstalled-Size: 80\nDepends: base,\n helper\n"}}
```

</details>

### `security.deadline_gate`

Flag an existing patch queue for review; skip the report if no record marked Known is due.

**Role:** security. This graph is not a registered recipe; submit the complete request.

```json
{
  "action": "run",
  "input": {
    "path": "deadlines.json"
  },
  "plan": {
    "version": 1,
    "steps": [
      {
        "id": "queue",
        "op": "security.remediation_file",
        "args": {
          "path": {
            "$ref": "input.path"
          }
        }
      },
      {
        "id": "escalate",
        "op": "logic.compare",
        "args": {
          "left": {
            "$ref": "queue.knownRansomwareDue"
          },
          "right": 0,
          "operator": "gt"
        }
      },
      {
        "id": "report",
        "op": "data.frequency",
        "args": {
          "values": {
            "$ref": "queue.dueIds"
          }
        },
        "when": {
          "$ref": "escalate"
        }
      }
    ],
    "return": {
      "escalate": {
        "$ref": "escalate"
      },
      "pending": {
        "$ref": "queue.pending"
      },
      "report": {
        "$ref": "report"
      }
    }
  }
}
```

**Example result:** `{"escalate":true,"pending":1,"report":[{"value":"CVE-2099-1000","count":1}]}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["security.remediation_file",{"path":{"@":"input.path"}}],["logic.compare",{"left":{"@":"1.knownRansomwareDue"},"right":0,"operator":"gt"}],["data.frequency",{"values":{"@":"1.dueIds"}},{"@":"2"}]],"o":{"escalate":{"@":"2"},"pending":{"@":"1.pending"},"report":{"@":"3"}}}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"deadlines.json":{"records":[{"id":"CVE-2099-1000","dueDate":"2099-01-03","ransomware":"Known"},{"id":"CVE-2099-2000","dueDate":"2099-01-06","ransomware":"Unknown"}],"asOf":"2099-01-04"}}
```

</details>

### `coding.inspect_verified_source`

Gate a source review on the approved SHA-256. Use a fixed workspace snapshot so the checked file cannot change before the line-window read.

**Role:** coding. This graph is not a registered recipe; submit the complete request.

```json
{
  "action": "run",
  "input": {
    "path": "README.md",
    "sha256": "1c473a0c3dd67cba42afd312f77fe2142d08659b4b4c6b1ad19a1ea379b49f18"
  },
  "plan": {
    "version": 1,
    "steps": [
      {
        "id": "artifact",
        "op": "files.provenance",
        "args": {
          "path": {
            "$ref": "input.path"
          }
        }
      },
      {
        "id": "matches",
        "op": "quality.equal",
        "args": {
          "left": {
            "$ref": "artifact.sha256"
          },
          "right": {
            "$ref": "input.sha256"
          }
        }
      },
      {
        "id": "gate",
        "op": "quality.require",
        "args": {
          "condition": {
            "$ref": "matches"
          },
          "message": "Approved source digest did not match"
        }
      },
      {
        "id": "file",
        "op": "files.read",
        "args": {
          "path": {
            "$ref": "input.path"
          },
          "lines": 100
        },
        "when": {
          "$ref": "gate"
        }
      },
      {
        "id": "markers",
        "op": "code.todos",
        "args": {
          "text": {
            "$ref": "file.text"
          }
        }
      }
    ],
    "return": {
      "sha256": {
        "$ref": "artifact.sha256"
      },
      "totalLines": {
        "$ref": "artifact.totalLines"
      },
      "markers": {
        "$ref": "markers"
      }
    }
  }
}
```

**Example result:** `{"sha256":"1c473a0c3dd67cba42afd312f77fe2142d08659b4b4c6b1ad19a1ea379b49f18","totalLines":6,"markers":[{"line":5,"text":"TODO: check the sample size."}]}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["files.provenance",{"path":{"@":"input.path"}}],["quality.equal",{"left":{"@":"1.sha256"},"right":{"@":"input.sha256"}}],["quality.require",{"condition":{"@":"2"},"message":"Approved source digest did not match"}],["files.read",{"path":{"@":"input.path"},"lines":100},{"@":"3"}],["code.todos",{"text":{"@":"4.text"}}]],"o":{"sha256":{"@":"1.sha256"},"totalLines":{"@":"1.totalLines"},"markers":{"@":"5"}}}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"README.md":"# Field notes\n\n## Method\nSee https://example.com/field-notes.\nTODO: check the sample size.\n"}
```

</details>

## Existing schedule

### `repo-review`

Recurring README check with a word threshold, a conditional outline and UTC bounds.

```json
{
  "version": 1,
  "schedules": [
    {
      "id": "repo-review",
      "at": "2030-01-01T08:00:00Z",
      "everyMs": 900000,
      "until": "2030-01-01T18:00:00Z",
      "input": {
        "path": "README.md",
        "minimumWords": 50
      },
      "plan": {
        "version": 1,
        "steps": [
          {
            "id": "source",
            "op": "files.read",
            "args": {
              "path": {
                "$ref": "input.path"
              },
              "lines": 250
            }
          },
          {
            "id": "size",
            "op": "text.measure",
            "args": {
              "text": {
                "$ref": "source.text"
              }
            }
          },
          {
            "id": "ready",
            "op": "logic.compare",
            "args": {
              "operator": "gte",
              "left": {
                "$ref": "size.words"
              },
              "right": {
                "$ref": "input.minimumWords"
              }
            }
          },
          {
            "id": "outline",
            "op": "docs.outline",
            "when": {
              "$ref": "ready"
            },
            "afterMs": 100,
            "args": {
              "text": {
                "$ref": "source.text"
              }
            }
          }
        ],
        "return": {
          "ready": {
            "$ref": "ready"
          },
          "words": {
            "$ref": "size.words"
          },
          "headings": {
            "$ref": "outline"
          }
        }
      }
    }
  ]
}
```

**Example result:** `{"id":"repo-review","slot":1893484800000,"scheduledFor":"2030-01-01T08:00:00.000Z","status":"completed","result":{"ready":false,"words":14,"headings":null}}`.

<details><summary>Compact Qwen draft</summary>

```json
{"s":[["files.read",{"path":{"@":"input.path"},"lines":250}],["text.measure",{"text":{"@":"1.text"}}],["logic.compare",{"operator":"gte","left":{"@":"2.words"},"right":{"@":"input.minimumWords"}}],["docs.outline",{"text":{"@":"1.text"}},{"@":"3"},100]],"o":{"ready":{"@":"3"},"words":{"@":"2.words"},"headings":{"@":"4"}},"schedule":{"id":"repo-review","at":"2030-01-01T08:00:00Z","everyMs":900000,"until":"2030-01-01T18:00:00Z"}}
```

</details>

<details><summary>Input fixture content or media description</summary>

```json
{"README.md":"# Field notes\n\n## Method\nSee https://example.com/field-notes.\nTODO: check the sample size.\n"}
```

</details>
