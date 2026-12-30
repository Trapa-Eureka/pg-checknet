"""Train a model on your own CSV. Works with no network.

  python training/train_custom.py --data tickets.csv --lang ko --positive urgent --out urgent-ko.json

The CSV (or .tsv) needs a header line with a text column and a label column.
Rows whose label equals --positive are what the model looks for: spam, urgent
requests, or anything else. All other rows are normal.
"""
import argparse
import csv
import json
import pathlib
import random

from core import dedup_key, fit, scores, set_threshold
from langs import LANGUAGES


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data", type=pathlib.Path, required=True)
    ap.add_argument("--lang", choices=LANGUAGES, required=True)
    ap.add_argument("--out", type=pathlib.Path, required=True)
    ap.add_argument("--text", default="text", help="text column (default: text)")
    ap.add_argument("--label", default="label", help="label column (default: label)")
    ap.add_argument("--positive", default="spam", help="label to look for (default: spam)")
    ap.add_argument("--encoding", default="utf-8-sig", help="for example cp949 for older Korean files")
    ap.add_argument("--max-wrong", type=float, default=0.005, help="share of normal rows it may flag (default: 0.005)")
    ap.add_argument("--linear", action="store_true", help="no hidden layer: faster in the database")
    args = ap.parse_args()

    csv.field_size_limit(10**9)
    with open(args.data, encoding=args.encoding, newline="") as f:
        reader = csv.DictReader(f, delimiter="\t" if args.data.suffix == ".tsv" else ",")
        for column in (args.text, args.label):
            if column not in (reader.fieldnames or []):
                raise SystemExit(f"No column {column!r}. Found: {', '.join(reader.fieldnames or [])}")
        rows = {}
        for r in reader:
            text = (r[args.text] or "").strip()
            if text:
                rows.setdefault(dedup_key(text), (text, int((r[args.label] or "").strip() == args.positive)))
    rows = list(rows.values())
    pos, neg = [t for t, y in rows if y], [t for t, y in rows if not y]
    print(f"{len(pos)} rows labelled {args.positive!r} and {len(neg)} normal rows, after removing near-duplicates")
    if len(pos) < 50 or len(neg) < 50:
        raise SystemExit("Need at least 50 different rows of each kind. A few hundred is much better.")

    rnd = random.Random(1)
    rnd.shuffle(pos)
    rnd.shuffle(neg)
    cut = lambda items: (items[: int(len(items) * 0.7)], items[int(len(items) * 0.7): int(len(items) * 0.85)], items[int(len(items) * 0.85):])
    (p_train, _, p_test), (n_train, n_val, n_test) = cut(pos), cut(neg)
    model = fit(args.out.stem, p_train + n_train, [1] * len(p_train) + [0] * len(n_train), args.lang, linear=args.linear)
    set_threshold(model, n_val, args.max_wrong)
    caught, wrong = scores(model, p_test) >= model["threshold"], scores(model, n_test) >= model["threshold"]
    model["metadata"] = {"language": args.lang, "test": {
        "caught": int(caught.sum()), "positive": len(caught), "normal_rejected": int(wrong.sum()), "normal": len(wrong)}}
    args.out.write_text(json.dumps(model, ensure_ascii=False) + "\n", encoding="utf8")
    print(f"On rows it never saw: caught {caught.sum()} of {len(caught)}, wrongly flagged {wrong.sum()} of {len(wrong)} normal rows")
    print("Looks for:", ", ".join(f.get("name") or f.get("value") or f["values"][0] for f in model["features"][:15]))
    print(f"Wrote {args.out}. Next: pg-checknet generate --table <name> --column <name> --model {args.out}")


if __name__ == "__main__":
    main()
