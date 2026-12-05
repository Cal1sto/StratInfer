import argparse
import json
import sys
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description="Count exact local Qwen BPE IDs for synthetic tool-wire fixtures.")
    parser.add_argument("--strata-source", type=Path, required=True)
    parser.add_argument("--tokenizer", type=Path, required=True)
    parser.add_argument("--wire", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    sys.path.insert(0, str(args.strata_source.resolve() / "tools"))
    from strata_tokenizer import Tokenizer

    base = args.tokenizer
    vocab = json.loads((base / "vocab.json").read_text(encoding="utf-8"))
    tokens = [""] * len(vocab)
    for token, index in vocab.items():
        tokens[index] = token
    merges = (base / "merges.txt").read_text(encoding="utf-8").split("\n")
    config = json.loads((base / "tokenizer.json").read_text(encoding="utf-8"))
    types = json.loads((base / "token_type.json").read_text(encoding="utf-8"))
    codec = Tokenizer(tokens, merges, types, config.get("pre") or "qwen35", config.get("special_ids") or None)
    with args.wire.open(encoding="utf-8") as wire, args.output.open("x", encoding="utf-8") as output:
        for source in wire:
            record = json.loads(source)
            count = lambda parts: sum(len(codec.encode(part)) for part in parts)
            row = {"id": record["id"], "legacy": count(record["legacy"]), "workflow": count(record["workflow"])}
            output.write(json.dumps(row, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    main()
