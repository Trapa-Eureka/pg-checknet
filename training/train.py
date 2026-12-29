"""Train the default English spam models and write them to models/.

Same data + same seed + same library versions -> byte-identical output.
"""
import argparse
import json
import pathlib
import re

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import train_test_split
from sklearn.neural_network import MLPClassifier

from model import featurize, score_row

ROOT = pathlib.Path(__file__).resolve().parent.parent
WORDS = 64
HIDDEN = 8
MAX_FALSE_POSITIVE_RATE = 0.005
PATTERNS = [
    ("long_number", r"[0-9]{5,}"),
    ("currency", r"[£$€]"),
    ("link", r"https?://|www[.]"),
    ("exclamation", r"!"),
    ("shouting", r"[A-Z]{4,}"),
]


def load(path):
    """Drop near-duplicates (same text apart from case, digits and spacing), so
    that a spam template cannot sit in both the training and the test set."""
    seen, rows = set(), []
    for line in path.read_text(encoding="utf8").split("\n"):
        if "\t" not in line:
            continue
        label, text = line.rstrip("\r").split("\t", 1)
        key = re.sub(r"\s+", " ", re.sub(r"[0-9]", "0", text.lower())).strip()
        if key not in seen:
            seen.add(key)
            rows.append((text, int(label == "spam")))
    return [r[0] for r in rows], np.array([r[1] for r in rows])


def pick_words(texts, y):
    """Words with the highest chi-squared association with the label."""
    docs = [set(re.findall(r"[a-z0-9_]+", t.lower())) for t in texts]
    counts = {}
    for doc, label in zip(docs, y):
        for word in doc:
            if re.fullmatch(r"[a-z]{2,}", word):
                counts.setdefault(word, [0, 0])[label] += 1
    n1 = int(y.sum())
    n0 = len(y) - n1

    def chi2(c):
        a, b = c[1], c[0]
        c_, d = n1 - a, n0 - b
        denom = (a + b) * (c_ + d) * (a + c_) * (b + d)
        return len(y) * (a * d - b * c_) ** 2 / denom if denom else 0.0

    return sorted(counts, key=lambda w: (-chi2(counts[w]), w))[:WORDS]


def to_model(name, features, estimator):
    r = lambda m: np.round(np.asarray(m, dtype=float), 4).tolist()
    if isinstance(estimator, MLPClassifier):
        (w0, w1), (b0, b1) = estimator.coefs_, estimator.intercepts_
        layers = [
            {"activation": "relu", "weights": r(w0.T), "bias": r(b0)},
            {"activation": "linear", "weights": r(w1.T), "bias": r(b1)},
        ]
    else:
        layers = [{"activation": "linear", "weights": r(estimator.coef_), "bias": r(estimator.intercept_)}]
    return {"format": 1, "name": name, "features": features, "layers": layers, "threshold": 0.0}


def pick_threshold(scores, y):
    """Lowest threshold that keeps the validation false positive rate in budget."""
    ham = np.sort(scores[y == 0])[::-1]
    allowed = int(MAX_FALSE_POSITIVE_RATE * len(ham))
    return round(float(max(0.0, ham[allowed] + 1e-3)), 4)


def evaluate(scores, y, threshold):
    spam = scores >= threshold
    return {
        "caught": int((spam & (y == 1)).sum()), "missed": int((~spam & (y == 1)).sum()),
        "false_positives": int((spam & (y == 0)).sum()), "ham": int((y == 0).sum()),
    }


def run(texts, y, seed):
    idx = np.arange(len(y))
    train, rest = train_test_split(idx, test_size=0.3, random_state=seed, stratify=y)
    val, test = train_test_split(rest, test_size=0.5, random_state=seed, stratify=y[rest])
    features = [{"type": "word", "value": w} for w in pick_words([texts[i] for i in train], y[train])]
    features += [{"type": "regex", "name": n, "pattern": p} for n, p in PATTERNS]
    x = np.array(featurize(features, texts))
    out = {}
    for name, est in (
        ("spam-en", MLPClassifier((HIDDEN,), alpha=0.01, max_iter=600, random_state=seed)),
        ("spam-en-linear", LogisticRegression(max_iter=2000)),
    ):
        model = to_model(name, features, est.fit(x[train], y[train]))
        s = np.array([score_row(model, row) for row in x])
        model["threshold"] = pick_threshold(s[val], y[val])
        out[name] = (model, evaluate(s[test], y[test], model["threshold"]))
    return out, test


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", type=pathlib.Path, default=ROOT / "training/data/sms.tsv")
    ap.add_argument("--out", type=pathlib.Path, default=ROOT / "models")
    ap.add_argument("--seed", type=int, default=1)
    ap.add_argument("--splits", type=int, default=10, help="random splits for the comparison")
    args = ap.parse_args()
    texts, y = load(args.data)
    print(f"{len(y)} messages after removing near-duplicates, {int(y.sum())} spam")

    totals = {}
    for seed in range(args.seed, args.seed + args.splits):
        result, test = run(texts, y, seed)
        if seed == args.seed:
            args.out.mkdir(exist_ok=True)
            for name, (model, metrics) in result.items():
                model["metadata"] = {
                    "language": "en", "seed": seed, "test": metrics,
                    "data": "SMS Spam Collection, Almeida & Hidalgo, CC BY 4.0, doi:10.24432/C5CC84",
                }
                (args.out / f"{name}.json").write_text(json.dumps(model, ensure_ascii=False) + "\n", encoding="utf8")
            dump = [{"text": texts[i], "spam": int(y[i])} for i in sorted(test)]
            (args.data.parent / "test.json").write_text(json.dumps(dump, ensure_ascii=False), encoding="utf8")
        for name, (_, m) in result.items():
            for k, v in m.items():
                totals.setdefault(name, {}).setdefault(k, []).append(v)

    print("| Model | Spam caught | Ham wrongly rejected |\n| --- | --- | --- |")
    for name, t in totals.items():
        c, m, f, h = (np.array(t[k]) for k in ("caught", "missed", "false_positives", "ham"))
        rec, fpr = 100 * c / (c + m), 100 * f / h
        print(f"| {name} | {rec.mean():.1f}% (±{rec.std():.1f}) | {fpr.mean():.2f}% (±{fpr.std():.2f}) |")


if __name__ == "__main__":
    main()
