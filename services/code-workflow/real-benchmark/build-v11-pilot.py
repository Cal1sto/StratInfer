import argparse
import hashlib
import json
import lzma
from pathlib import Path


ROLES = {"os": 8, "calculation": 8, "agent": 6, "analysis": 6, "security": 4, "research": 3, "coding": 3}
ARMS = ("workflow", "mcp", "sequential")


def encoded(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def digest(value):
    return hashlib.sha256(value).hexdigest()


def rows(path):
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]


def write_rows(path, records):
    path.write_bytes(b"".join(encoded(item) + b"\n" for item in records))


def pin(root, corpus, domain, target):
    if domain == "coding":
        return
    source = corpus / domain / "snapshot.json"
    seal = json.loads(source.read_text(encoding="utf-8"))
    for name, checksum in seal["files"].items():
        if Path(name).name != name or not name:
            raise ValueError("Invalid upstream snapshot filename")
        snapshot = corpus.joinpath("raw", name).read_bytes()
        if digest(snapshot) != checksum:
            raise ValueError("The original upstream snapshot changed")
        root.joinpath("raw", name).write_bytes(snapshot)
    target.joinpath("snapshot.json").write_bytes(source.read_bytes())


def select(corpus, previous, root):
    summary = {}
    for domain, size in ROLES.items():
        target = root / domain
        target.mkdir()
        pin(root, corpus, domain, target)
        manifest = {row["id"]: row for row in rows(corpus / domain / "manifest.jsonl")}
        historical = {}
        for arm in ARMS:
            receipts = previous / domain / f"{arm}.jsonl"
            historical[arm] = {row["id"]: row["ok"] for row in rows(receipts) if "id" in row} if receipts.exists() else {}
        ranked = sorted(manifest, key=lambda identifier: digest(f"v11-diagnosis:{domain}:{identifier}".encode()))
        selected = ["artifact-0006", "artifact-0009", "artifact-0011"] if domain == "calculation" else []

        for family in sorted({item["family"] for item in manifest.values()}):
            candidates = [identifier for identifier in ranked if manifest[identifier]["family"] == family]
            failures = [identifier for identifier in candidates if identifier not in selected and any(known.get(identifier) is False for known in historical.values())]
            if failures and len(selected) < size:
                selected.append(failures[0])
        for arm in ARMS:
            failed = [identifier for identifier in ranked if historical[arm].get(identifier) is False and identifier not in selected]
            selected.extend(failed[:min(2, size - len(selected))])
        selected.extend([identifier for identifier in ranked if identifier not in selected][:size - len(selected)])
        if len(set(selected)) != size:
            raise ValueError("Incomplete pilot selection")
        write_rows(target / "manifest.jsonl", [manifest[identifier] for identifier in selected])
        summary[domain] = {"cases": size, "historical": {arm: {"matched": sum(identifier in evidence for identifier in selected),
                       "exact": sum(evidence.get(identifier) is True for identifier in selected)} for arm, evidence in historical.items()}}
    return summary


def new_packages(corpus, root):
    source = "debian-bookworm"
    target = root / "unseen-os"
    content = target / "workspace" / source
    content.mkdir(parents=True)
    pin(root, corpus, "os", target)
    upstream = json.loads((target / "snapshot.json").read_text(encoding="utf-8"))
    revision = digest(encoded(sorted(upstream["files"].items())))
    known = {record for domain in ("agent", "os") for item in rows(corpus / domain / "manifest.jsonl") for record in item["provenance"]["records"]}
    records = {"all": [], "amd64": []}
    debian_index = lzma.decompress(corpus.joinpath("raw", "debian.xz").read_bytes()).decode("utf-8")
    keep = {"Package", "Version", "Architecture", "Installed-Size", "Depends", "Pre-Depends"}
    for paragraph in debian_index.split("\n\n"):
        fields = {}
        for line in paragraph.splitlines():
            key, colon, value = line.partition(":")
            if colon and key in keep:
                fields[key] = value.strip()
        package, arch, size = fields.get("Package", ""), fields.get("Architecture", ""), fields.get("Installed-Size", "")
        if not package or package in known or arch not in records or not size.isdecimal() or not fields.get("Version"):
            continue
        known.add(package)
        text = "\n".join(f"{field}: {fields[field]}" for field in sorted(fields)) + "\n"
        records[arch].append((package, int(size), text))
    manifest = []
    comparison = iter(records["amd64"])
    for primary_id, primary_size, primary in records["all"]:
        comparison_id, comparison_size, compared = next(comparison)
        if primary_size == comparison_size:
            continue
        index = len(manifest) + 1
        path = f"pair-{index:04d}.json"
        artifact = encoded({"primary": primary, "comparison": compared})
        content.joinpath(path).write_bytes(artifact)
        request = ("Compare two real Debian package control paragraphs contained as text fields primary and comparison in the JSON at input.path. "
                   "Parse each paragraph with local tools. Return primaryArchitecture and comparisonArchitecture from the respective package metadata, "
                   "and sizeDeltaKiB from comparison.installedKiB minus primary.installedKiB. Do not install anything or guess a value.")
        manifest.append({"id": f"artifact-{index:04d}", "family": "os-package-comparison", "request": request,
                         "input": {"path": f"{source}/{path}"},
                         "expected": {"primaryArchitecture": "all", "comparisonArchitecture": "amd64", "sizeDeltaKiB": comparison_size - primary_size},
                         "provenance": {"kind": "public-snapshot", "source": source, "origin": upstream["origin"], "revision": revision,
                                        "path": path, "sha256": digest(artifact), "record": primary_id, "records": [primary_id, comparison_id]}})
        if index == 6:
            break
    if len(manifest) != 6:
        raise ValueError("Too few independent package pairs")
    write_rows(target / "manifest.jsonl", manifest)
    return {"cases": len(manifest), "uniquePreviouslyUnseenPackageIds": len(manifest) * 2}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--corpus", type=Path, required=True)
    parser.add_argument("--previous", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=False)
    (args.output / "raw").mkdir()
    summary = select(args.corpus, args.previous, args.output)
    summary["unseen-os"] = new_packages(args.corpus, args.output)
    args.output.joinpath("selection.json").write_bytes(encoded(summary) + b"\n")
    print(json.dumps(summary), flush=True)
