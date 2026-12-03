import argparse
import hashlib
import json
import shutil
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen


EUROPE = "https://www.ebi.ac.uk/europepmc/webservices/rest/search"


def encoded(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def digest(value):
    return hashlib.sha256(value).hexdigest()


def lines(path):
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]


def regression(root, old):
    directory = root / "regression"
    material = old / "research"
    shutil.copytree(material, directory, ignore=shutil.ignore_patterns("manifest.jsonl"))
    history = lines(old / "measured" / "research" / "workflow.jsonl")
    targets = []
    for diagnostic, count in [("must be array, not object", 4), ("must be integer, not boolean", 4), ("must be array", 3)]:
        failing = [row for row in history if not row.get("ok") and diagnostic in row.get("diagnostic", "") and row.get("id") not in targets]
        if diagnostic == "must be array":
            failing = [row for row in failing if "records" in row.get("diagnostic", "")]
        if len(failing) < count:
            raise ValueError(f"Too few regressions for {diagnostic}")
        targets.extend(row["id"] for row in failing[:count])
    targets.extend(row["id"] for row in [row for row in history if row.get("family") == "research-screening-focused" and row.get("ok")][:3])
    cases = {row["id"]: row for row in lines(material / "manifest.jsonl")}
    manifest = [cases[identity] for identity in targets]
    directory.joinpath("manifest.jsonl").write_bytes(b"".join(encoded(item) + b"\n" for item in manifest))
    return len(manifest)


def held_out(root, old):
    captured = root / "raw"
    directory = root / "held-out"
    source = "europe-pmc"
    workspace = directory / "workspace" / source
    workspace.mkdir(parents=True)
    seen = {record for item in lines(old / "research" / "manifest.jsonl") for record in item["provenance"]["records"]}
    pools, files, urls = {}, {}, {}
    for label, query in {"doi": "HAS_DOI:y AND (TITLE_ABS:energy OR TITLE_ABS:ecology)", "no-doi": "NOT HAS_DOI:y"}.items():
        name = f"europe-2025-{label}.json"
        url = EUROPE + "?" + urlencode({"format": "json", "pageSize": 160, "resultType": "lite",
                                         "query": query + " AND PUB_YEAR:2025 AND SRC:MED"})
        with urlopen(Request(url, headers={"User-Agent": "StratInfer-Research-Recovery/1"}), timeout=45) as response:
            raw = response.read(2_000_001)
        if not raw or len(raw) > 2_000_000:
            raise ValueError("Invalid upstream snapshot size")
        captured.joinpath(name).write_bytes(raw)
        files[name], urls[name] = digest(raw), url
        pools[label] = []
        for row in json.loads(raw)["resultList"]["result"]:
            identity = "MED:" + row.get("id", "")
            doi = row.get("doi") or ""
            if identity in seen or not identity[4:].isdigit() or row.get("pubYear", "") != "2025" or bool(doi) != (label == "doi"):
                continue
            seen.add(identity)
            pools[label].append({"id": identity, "year": 2025, "doi": doi, "title": (row.get("title") or "")[:160]})
    revision = digest(encoded(sorted(files.items())))
    directory.joinpath("snapshot.json").write_bytes(encoded({"source": source, "origin": EUROPE, "files": files, "urls": urls}) + b"\n")
    manifest = []
    cursors = {label: 0 for label in pools}
    for index in range(8):
        records = []
        absent = 1 + index % 4
        for label, count in [("no-doi", absent), ("doi", 6 - absent)]:
            start = cursors[label]
            records.extend(pools[label][start:start + count])
            cursors[label] += count
        if len(records) != 6 or sum(not row["doi"] for row in records) != absent:
            raise ValueError("Insufficient novel publication IDs")
        ids = [row["id"] for row in records]
        limit = 1 + index % 4
        strict = sorted(row["id"] for row in records if row["doi"])
        packed = encoded({"records": records, "fromYear": 2025, "limit": limit})
        filename = f"entry-{index + 1:04d}.json"
        workspace.joinpath(filename).write_bytes(packed)
        request = (
            "Compare two bibliographic policies using the JSON at input.path. It holds records, fromYear and limit. "
            "Apply the year threshold and the limit twice: once with doiOnly=true and once with doiOnly=false. "
            "Rank by newest year then ascending ID. Return strictIds from the first shortlist, strictCount from the first policy's eligible count before "
            "the limit, and eligibleWithoutDoi from the second policy's total before the limit (including articles with DOI). Use the tool result fields, not literal IDs."
        )
        manifest.append({"id": f"artifact-{index + 1:04d}", "family": "research-policy-comparison",
                         "input": {"path": source + "/" + filename}, "request": request,
                         "expected": {"strictIds": strict[:limit], "strictCount": len(strict), "eligibleWithoutDoi": len(records)},
                         "provenance": {"kind": "public-snapshot", "source": source, "origin": EUROPE, "revision": revision,
                                        "path": filename, "sha256": digest(packed), "record": ids[0], "records": ids}})
    directory.joinpath("manifest.jsonl").write_bytes(b"".join(encoded(item) + b"\n" for item in manifest))
    return len(manifest)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--original", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    options = parser.parse_args()
    options.output.mkdir(parents=True, exist_ok=False)
    shutil.copytree(options.original / "raw", options.output / "raw")
    known = regression(options.output, options.original)
    novel = held_out(options.output, options.original)
    print(json.dumps({"regression": known, "heldOut": novel}), flush=True)
