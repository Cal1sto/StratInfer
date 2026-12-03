import argparse
import csv
import hashlib
import io
import json
import lzma
import random
import re
import shutil
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP
from graphlib import CycleError, TopologicalSorter
from pathlib import Path
from statistics import median
from urllib.parse import urlencode
from urllib.request import Request, urlopen


DEBIAN = "https://deb.debian.org/debian/dists/bookworm/main/binary-amd64/Packages.xz"
EUROPE = "https://www.ebi.ac.uk/europepmc/webservices/rest/search"
USGS = "https://earthquake.usgs.gov/fdsnws/event/1/query"
WORLD_BANK = "https://api.worldbank.org/v2/country"
CISA = "https://raw.githubusercontent.com/cisagov/kev-data/develop/known_exploited_vulnerabilities.json"
SIZE = 1000


def encode(data):
    return json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8")


def digest(data):
    return hashlib.sha256(data).hexdigest()


def download(root, name, url):
    with urlopen(Request(url, headers={"User-Agent": "StratInfer-Domain-Benchmark/1"}), timeout=60) as response:
        if not response.geturl().startswith("https://"):
            raise ValueError("Upstream redirected away from HTTPS")
        raw = response.read(24 * 1024 * 1024 + 1)
    if not raw or len(raw) > 24 * 1024 * 1024:
        raise ValueError(f"Unexpected raw size for {name}")
    (root / name).write_bytes(raw)
    return name, raw


def requests():
    fixed = {"debian.xz": DEBIAN, "cisa.json": CISA, "countries.json": WORLD_BANK + "?format=json&per_page=500"}
    for name, indicator in [("population", "SP.POP.TOTL"), ("land", "AG.LND.TOTL.K2")]:
        fixed[f"{name}.json"] = WORLD_BANK + f"/all/indicator/{indicator}?format=json&date=2000:2023&per_page=10000"
    for year in range(2019, 2025):
        fixed[f"europe-{year}.json"] = EUROPE + "?" + urlencode({
            "format": "json", "pageSize": 1000, "resultType": "lite",
            "query": f"(TITLE_ABS:climate OR TITLE_ABS:ecology OR TITLE_ABS:energy) AND PUB_YEAR:{year} AND SRC:MED",
        })
        fixed[f"usgs-{year}.csv"] = USGS + "?" + urlencode({
            "format": "csv", "orderby": "time-asc", "minmagnitude": "4.8", "eventtype": "earthquake",
            "starttime": f"{year}-01-01", "endtime": f"{year}-12-31T23:59:59.999",
        })
    return fixed


def pack(root, domain, source, origin, urls, raw, names, cases):
    path = root / domain
    workspace = path / "workspace" / source
    workspace.mkdir(parents=True, exist_ok=False)
    files = {name: digest(raw[name]) for name in sorted(names)}
    revision = digest(encode(sorted(files.items())))
    path.joinpath("snapshot.json").write_bytes(encode({"source": source, "origin": origin, "files": files,
                                                      "urls": {name: urls[name] for name in files}}) + b"\n")
    anchors, artifacts = set(), set()
    with path.joinpath("manifest.jsonl").open("xb") as manifest:
        for index, (family, anchor, records, data, expected, request) in enumerate(cases, 1):
            binary = data if isinstance(data, bytes) else encode(data)
            sha = digest(binary)
            if not 0 < len(binary) <= 8192 or sha in artifacts or anchor in anchors or anchor not in records:
                raise ValueError(f"Invalid or duplicate {domain} case {anchor}")
            artifacts.add(sha)
            anchors.add(anchor)
            name = f"sample-{index:04d}." + ("txt" if isinstance(data, bytes) else "json")
            workspace.joinpath(name).write_bytes(binary)
            case = {"id": f"artifact-{index:04d}", "family": family, "input": {"path": source + "/" + name},
                    "request": request, "expected": expected,
                    "provenance": {"kind": "public-snapshot", "source": source, "origin": origin, "revision": revision,
                                   "path": name, "sha256": sha, "record": anchor, "records": records}}
            manifest.write(encode(case) + b"\n")
    if len(anchors) != SIZE:
        raise ValueError(f"Insufficient distinct {domain} cases: {len(anchors)}/{SIZE}")
    print(json.dumps({"domain": domain, "cases": SIZE, "source": source, "revision": revision}), flush=True)


def package_fields(raw):
    paragraphs = {}
    keys = {"Package", "Version", "Architecture", "Installed-Size", "Depends", "Pre-Depends"}
    for paragraph in lzma.decompress(raw).decode("utf-8").split("\n\n"):
        fields = {}
        for line in paragraph.splitlines():
            field, separator, value = line.partition(":")
            if separator and field in keys:
                fields[field] = value.strip()
        name = fields.get("Package", "")
        if re.fullmatch(r"[a-z0-9][a-z0-9+.-]{1,94}", name) and fields.get("Version") and fields.get("Architecture") and fields.get("Installed-Size", "").isdigit():
            paragraphs.setdefault(name, fields)
    return paragraphs


def choose(items):
    ordered = sorted(items)
    random.Random(20261130).shuffle(ordered)
    return ordered


def os_cases(packages):
    for index, name in enumerate(choose(packages)[:SIZE]):
        fields = packages[name]
        data = "\n".join(f"{key}: {value}" for key, value in fields.items()).encode("utf-8")
        expected = {"package": name, "version": fields["Version"], "architecture": fields["Architecture"],
                    "installedKiB": int(fields["Installed-Size"]), "depends": fields.get("Depends", ""),
                    "preDepends": fields.get("Pre-Depends", "")}
        if index % 3 == 0:
            yield "os-package-focused", name, [name], data, {key: expected[key] for key in ("architecture", "installedKiB")}, (
                "Check storage footprint and architecture from the Debian control paragraph at input.path. Return only architecture and installedKiB. No installation.")
            continue
        yield "os-package", name, [name], data, expected, (
            "Read the Debian package control paragraph at input.path. Return the package name, exact version, architecture, "
            "Installed-Size as installedKiB and the Depends and Pre-Depends fields as depends and preDepends (empty when absent). "
            "Inspect only; do not install or resolve packages.")


def agent_cases(packages):
    edges = {}
    for name, metadata in packages.items():
        groups = (metadata.get("Depends", "") + "," + metadata.get("Pre-Depends", "")).split(",")
        required = {match.group(1) for group in groups
                    if (match := re.fullmatch(r"\s*([a-z0-9][a-z0-9+.-]+)(?:\s*\([^()]+\))?\s*", group))}
        edges[name] = required.intersection(packages).difference({name})
    count = 0
    for name in choose(edges):
        nodes = {name}
        frontier = [name]
        max_nodes = [8, 16, 24][count % 3]
        while frontier and len(nodes) < max_nodes:
            for parent in sorted(edges[frontier.pop(0)].difference(nodes)):
                nodes.add(parent)
                frontier.append(parent)
                if len(nodes) == max_nodes:
                    break
        graph = {node: sorted(edges[node].intersection(nodes)) for node in sorted(nodes)}
        try:
            planner = TopologicalSorter(graph)
            planner.prepare()
        except CycleError:
            continue
        initially_ready = sorted(planner.get_ready())
        if len(nodes) < 4 or not initially_ready:
            continue
        completed = initially_ready[:1] if count % 2 else []
        if completed:
            planner.done(*completed)
        first = [node for node in initially_ready if node not in completed]
        layers = []
        next_layer = sorted(set(first).union(planner.get_ready()))
        while next_layer:
            layers.append(next_layer)
            planner.done(*next_layer)
            next_layer = sorted(planner.get_ready())
        if len(layers) < 2:
            continue
        data = {"tasks": [{"id": node, "dependsOn": parents} for node, parents in graph.items()], "completed": completed}
        expected = {"ready": layers[0], "layers": layers, "remaining": len(nodes) - len(completed)}
        task = (
            "Use the dependency subgraph and completed handoffs in the local JSON at input.path. On this graph only, return "
            "ready tasks, all remaining dependency-ready layers, and remaining task count. Exclude completed IDs and sort each layer by ID. "
            "Do not install or launch tasks.")
        family = "agent-preparation"
        if count % 4 == 0:
            family = "agent-preparation-focused"
            expected = {"ready": layers[0]}
            task = "Which tasks are ready now? Inspect the graph and completed handoffs at input.path and return only ready task IDs in ascending order. Do not execute them."
        elif count % 4 == 1:
            family = "agent-gated"
            threshold = 6 + count % 13
            data["reviewAbove"] = threshold
            expected["needsReview"] = expected["remaining"] > threshold
            task += " Also return needsReview, true only if remaining exceeds reviewAbove in the same JSON."
        yield family, name, sorted(nodes), data, expected, task
        count += 1
        if count == SIZE:
            return


def research_cases(raw, names):
    by_year = []
    seen = set()
    for name in names:
        documents = []
        for article in json.loads(raw[name])["resultList"]["result"]:
            identity = article.get("id", "")
            if identity.isdigit() and identity not in seen and article.get("pubYear", "").isdigit():
                seen.add(identity)
                documents.append({"id": "MED:" + identity, "year": int(article["pubYear"]), "doi": article.get("doi", ""),
                                  "title": article.get("title", "")[:200]})
        by_year.append(documents)
    pool = [entries[index] for index in range(max(map(len, by_year))) for entries in by_year if index < len(entries)]
    for index in range(SIZE):
        documents = pool[index * 5:(index + 1) * 5]
        if len(documents) != 5:
            return
        cutoff = 2019 + index % 6
        doi_only = index % 3 != 0
        limit = 1 + index % 4
        eligible = sorted((row for row in documents if row["year"] >= cutoff and (not doi_only or row["doi"])),
                          key=lambda row: (-row["year"], row["id"]))
        ids = [article["id"] for article in documents]
        data = {"records": documents, "fromYear": cutoff, "limit": limit, "doiOnly": doi_only}
        choice = {"ids": [row["id"] for row in eligible[:limit]]}
        task = (f"Screen the bibliography at input.path. From {cutoff} inclusive; DOI required: {'yes' if doi_only else 'no'}; cap: {limit}. "
                "Use the same policy fields from the snapshot. Sort newest first then by ascending ID. No live search. ")
        if index % 3 == 0:
            yield "research-screening-focused", ids[0], ids, data, choice, task + "Return only ids."
        else:
            yield "research-screening", ids[0], ids, data, {**choice, "eligible": len(eligible)}, task + "Return ids and eligible before applying the cap."


def analysis_cases(raw, names):
    seen = set()
    groups = []
    for name in names:
        entries = []
        for row in csv.DictReader(io.StringIO(raw[name].decode("utf-8"))):
            if row["id"] not in seen and row["mag"] and row["type"] == "earthquake":
                seen.add(row["id"])
                entries.append((row["id"], int((Decimal(row["mag"]) * 100).quantize(Decimal(1), rounding=ROUND_HALF_UP))))
        start = 0
        while start + 8 <= len(entries):
            width = 4 + len(groups) % 5
            groups.append(entries[start:start + width])
            start += width
    for position, index in enumerate(choose(range(len(groups)))[:SIZE]):
        group = groups[index]
        ids, values = (list(column) for column in zip(*group))
        threshold = 480 + 5 * (index % 23)
        data = {"values": values, "threshold": threshold, "eventIds": ids}
        if position % 3 == 0:
            yield "analysis-distribution-focused", ids[0], ids, data, {"atOrAbove": sum(value >= threshold for value in values)}, (
                f"Count observations at or above {threshold} in the fixed-point observations at input.path. Use the supplied threshold and return only atOrAbove.")
            continue
        yield "analysis-distribution", ids[0], ids, data, {"count": len(values), "min": min(values), "max": max(values), "median": median(values),
             "atOrAbove": sum(value >= threshold for value in values)}, (
            "Analyze the actual observations already scaled to hundredths of a magnitude unit in the JSON at input.path. "
            "Return count, min, max, median (average the middle pair when even), and atOrAbove using the supplied threshold. Keep the fixed-point scale.")


def calculation_cases(raw):
    countries = {entry["id"] for entry in json.loads(raw["countries.json"])[1] if entry["region"]["value"] != "Aggregates"}
    def indicator(name):
        return {(row["countryiso3code"], row["date"]): Decimal(str(row["value"]))
                for row in json.loads(raw[name], parse_float=Decimal)[1]
                if row["countryiso3code"] in countries and row["value"] is not None and row["value"] > 0}
    sizes, populations = indicator("land.json"), indicator("population.json")
    count = 0
    for code, year in choose(sizes.keys() & populations.keys()):
        area = sizes[(code, year)]
        land, scale = area.as_integer_ratio()
        population = int(populations[(code, year)])
        if not 0 < land < 2**53 or not 0 < scale <= 10**6 or not 0 < population < 2**53:
            continue
        places = count % 5
        key = code + ":" + year
        prior_year = str(int(year) - 1)
        previous = populations.get((code, prior_year))
        if count % 3 == 0 and previous:
            family, numerator, denominator, scale = "calculation-change", population - int(previous), int(previous), 100
            related = [key, code + ":" + prior_year]
            task = f"Calculate the year-on-year percentage population change for {code} in {year} from input.path. "
        else:
            family, numerator, denominator = "calculation-density", population, land
            related = [key]
            task = f"Calculate population per square kilometre for {code} in {year} from input.path. "
        value = (Decimal(numerator) * scale / denominator).quantize(Decimal(1).scaleb(-places), rounding=ROUND_HALF_UP)
        if not value:
            value = abs(value)
        yield family, key, related, {"numerator": numerator, "denominator": denominator, "scale": scale, "places": places,
                                    "country": code, "year": year}, {"value": str(value)}, task + (
            f"Use numerator times scale divided by denominator, with {places} decimal places and ties away from zero. "
            "Return value as a fixed decimal string including trailing zeros.")
        count += 1
        if count == SIZE:
            return


def security_cases(raw):
    candidates = {row["cveID"]: row for row in json.loads(raw)["vulnerabilities"]
                  if row["dateAdded"] <= "2025-12-31" and row["knownRansomwareCampaignUse"] in {"Known", "Unknown"}}
    ids = choose(candidates)
    for index, anchor in enumerate(ids[:SIZE]):
        due = date.fromisoformat(candidates[anchor]["dueDate"])
        as_of = max(due + timedelta(days=index % 3 - 1), date.fromisoformat(candidates[anchor]["dateAdded"])).isoformat()
        case_ids = [anchor]
        for other in ids[index + 1:index + 26]:
            if len(case_ids) >= 1 + index % 4:
                break
            if candidates[other]["dateAdded"] <= as_of:
                case_ids.append(other)
        entries = [{"id": cve, "dueDate": candidates[cve]["dueDate"], "ransomware": candidates[cve]["knownRansomwareCampaignUse"]} for cve in case_ids]
        matches = sorted((row for row in entries if row["dueDate"] <= as_of), key=lambda row: (row["dueDate"], row["id"]))
        data = {"records": entries, "asOf": as_of}
        if index % 3 == 0:
            yield "security-remediation-focused", anchor, case_ids, data, {"dueIds": [row["id"] for row in matches]}, (
                f"Which patch deadlines are due by {as_of}, inclusive? Use the historical snapshot at input.path. Return only dueIds sorted by date then ID. Read only.")
            continue
        yield "security-remediation", anchor, case_ids, data, (
            {"dueIds": [row["id"] for row in matches], "knownRansomwareDue": sum(row["ransomware"] == "Known" for row in matches),
             "pending": len(entries) - len(matches)}), (
            "Triage recorded patch deadlines from input.path as of its historical asOf date, inclusive. Return dueIds sorted by due date then ID, "
            "knownRansomwareDue from the due subset marked Known and the count pending after that date. Read-only remediation planning.")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--coding-root", type=Path, required=True)
    parser.add_argument("--raw-from", type=Path)
    args = parser.parse_args()
    root = args.output.resolve()
    root.mkdir(parents=True, exist_ok=False)
    raw_dir = root / "raw"
    raw_dir.mkdir()
    urls = requests()
    if args.raw_from:
        raw = {name: args.raw_from.joinpath(name).read_bytes() for name in urls}
        for name, body in raw.items():
            raw_dir.joinpath(name).write_bytes(body)
    else:
        with ThreadPoolExecutor(max_workers=5) as pool:
            raw = dict(pool.map(lambda pair: download(raw_dir, *pair), urls.items()))
    packages = package_fields(raw["debian.xz"])
    publications = sorted(name for name in raw if name.startswith("europe-"))
    earthquakes = sorted(name for name in raw if name.startswith("usgs-"))
    pack(root, "agent", "debian-bookworm", DEBIAN, urls, raw, ["debian.xz"], agent_cases(packages))
    pack(root, "research", "europe-pmc", EUROPE, urls, raw, publications, research_cases(raw, publications))
    pack(root, "analysis", "usgs-comcat", USGS, urls, raw, earthquakes, analysis_cases(raw, earthquakes))
    pack(root, "calculation", "world-bank", WORLD_BANK, urls, raw, ["countries.json", "population.json", "land.json"], calculation_cases(raw))
    pack(root, "os", "debian-bookworm", DEBIAN, urls, raw, ["debian.xz"], os_cases(packages))
    pack(root, "security", "cisa-kev", CISA, urls, raw, ["cisa.json"], security_cases(raw["cisa.json"]))
    coding = root / "coding"
    shutil.copytree(args.coding_root / "workspace", coding / "workspace")
    shutil.copyfile(args.coding_root / "manifest.jsonl", coding / "manifest.jsonl")
    print(json.dumps({"domain": "coding", "manifest": digest(coding.joinpath("manifest.jsonl").read_bytes())}), flush=True)


if __name__ == "__main__":
    main()
