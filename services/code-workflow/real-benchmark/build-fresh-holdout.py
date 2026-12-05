import argparse
import csv
import hashlib
import io
import json
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen


SOURCE = "usgs-comcat"
ORIGIN = "https://earthquake.usgs.gov/fdsnws/event/1/query"


def encoded(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def digest(value):
    return hashlib.sha256(value).hexdigest()


def build(root, old_manifest):
    seen = {record for line in old_manifest.read_text(encoding="utf-8").splitlines()
            for record in json.loads(line)["provenance"]["records"]}
    request = ORIGIN + "?" + urlencode({"format": "csv", "orderby": "time-asc", "minmagnitude": "4.8", "eventtype": "earthquake",
                                        "starttime": "2025-02-01", "endtime": "2025-03-01"})
    with urlopen(Request(request, headers={"User-Agent": "StratInfer-Workflow-Holdout/1"}), timeout=45) as response:
        raw = response.read(2_000_001)
    if not raw or len(raw) > 2_000_000:
        raise ValueError("Invalid upstream snapshot size")
    root.joinpath("raw").mkdir(parents=True, exist_ok=True)
    name = "usgs-2025-02.csv"
    root.joinpath("raw", name).write_bytes(raw)
    upstream = {name: digest(raw)}
    revision = digest(encoded(sorted(upstream.items())))
    workspace = root / "fresh" / "workspace" / SOURCE
    workspace.mkdir(parents=True, exist_ok=False)
    root.joinpath("fresh", "snapshot.json").write_bytes(encoded({"source": SOURCE, "origin": ORIGIN,
                                                               "files": upstream, "urls": {name: request}}) + b"\n")
    entries = []
    for row in csv.DictReader(io.StringIO(raw.decode("utf-8"))):
        if row["id"] not in seen and row["mag"] and row["type"] == "earthquake":
            seen.add(row["id"])
            value = (Decimal(row["mag"]) * 100).quantize(Decimal(1), rounding=ROUND_HALF_UP)
            entries.append((row["id"], int(value)))
    manifest = []
    for start in range(0, len(entries) - 7, 8):
        sample = entries[start:start + 8]
        ids, values = (list(column) for column in zip(*sample))
        ordered = sorted(values)
        lower, upper = ordered[2], ordered[5]
        if lower == upper:
            continue
        index = len(manifest) + 1
        path = f"series-{index:04d}.json"
        body = encoded({"values": values, "lower": lower, "upper": upper, "eventIds": ids})
        workspace.joinpath(path).write_bytes(body)
        task = (f"Compare two thresholds on the real observations in input.path. The array values is already in hundredths. "
                f"Compute distribution once at threshold {lower} and once at threshold {upper} using local tools. "
                "Return sampleCount from the result count, aboveLower from the first atOrAbove and aboveUpper from the second atOrAbove. "
                "Both thresholds are inclusive; do not estimate or rescale." )
        manifest.append({"id": f"artifact-{index:04d}", "family": "analysis-threshold-comparison", "request": task,
                         "input": {"path": SOURCE + "/" + path},
                         "expected": {"sampleCount": len(values), "aboveLower": sum(value >= lower for value in values),
                                      "aboveUpper": sum(value >= upper for value in values)},
                         "provenance": {"kind": "public-snapshot", "source": SOURCE, "origin": ORIGIN, "revision": revision,
                                        "path": path, "sha256": digest(body), "record": ids[0], "records": ids}})
        if index == 6:
            break
    if len(manifest) != 6 or any(item["expected"]["aboveLower"] <= item["expected"]["aboveUpper"] for item in manifest):
        raise ValueError("Insufficient cases where the policies differ")
    root.joinpath("fresh", "manifest.jsonl").write_bytes(b"".join(encoded(case) + b"\n" for case in manifest))
    print(json.dumps({"freshCases": len(manifest), "uniqueNewRecords": 48}), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--exclude", type=Path, required=True)
    args = parser.parse_args()
    build(args.output, args.exclude)
