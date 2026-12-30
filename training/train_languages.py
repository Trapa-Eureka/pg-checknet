"""Train the Korean, Chinese, Japanese and Spanish starter models.

  python training/train_languages.py --fetch      download the public data first
  python training/train_languages.py ko ja        only these languages
"""
import argparse
import json
import pathlib

from core import fit, scores, set_threshold
import sources

ROOT = pathlib.Path(__file__).resolve().parent.parent
MAX_WRONG = 0.005
CREDIT = "Seed examples (MIT); Common Voice sentences (CC0); Agarwal et al., Fishing for Smishing, ACM IMC 2025 (CC BY 4.0)"


def build(lang, seeds, linear=False, skip=()):
    """Train on everything except the seed templates in skip."""
    texts, y, groups = [], [], []

    def add(items, label, group):
        texts.extend(items)
        y.extend([label] * len(items))
        groups.extend([group] * len(items))

    for i, (spam, made) in enumerate(seeds):
        if i not in skip:
            add(made, int(spam), f"seed{i}")
    if lang in ("es", "ja"):
        scams = sources.reported_scams(lang)
        for i, t in enumerate(scams[: len(scams) // 2]):
            add([t], 1, f"scam{i}")
    for i, t in enumerate(sources.with_extras(sources.common_voice(lang), lang)):
        add([t], 0, f"voice{i}")
    return fit(f"spam-{lang}" + ("-linear" if linear else ""), texts, y, lang, groups=groups, linear=linear)


def real_scams(lang):
    """Real scam messages kept out of training."""
    scams = sources.reported_scams(lang)
    if lang in ("es", "ja"):
        return scams[len(scams) // 2:]
    return scams + (sources.chinese_spam() if lang == "zh" else [])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("languages", nargs="*", default=[])
    ap.add_argument("--fetch", action="store_true")
    ap.add_argument("--out", type=pathlib.Path, default=ROOT / "models")
    args = ap.parse_args()
    if args.fetch:
        sources.fetch()
    print("| Model | Real scams caught | Real normal text wrongly rejected | The same text with a link, phone or price | Normal notices wrongly rejected |\n| --- | --- | --- | --- | --- |")
    for lang in args.languages or ["ko", "zh", "ja", "es"]:
        seeds, scams, normal = sources.seed_groups(lang), real_scams(lang), sources.normal_text(lang)
        half = len(normal) // 2
        for linear in (False, True):
            model = set_threshold(build(lang, seeds, linear), normal[:half], MAX_WRONG)
            t = model["threshold"]
            caught, wrong = scores(model, scams) >= t, scores(model, normal[half:]) >= t
            extra = scores(model, sources.with_extras(normal[half:], lang, 1.0)) >= t
            # Everyday notices (codes, deliveries, bookings) from templates left out of training.
            bad = total = 0
            for fold in range(5):
                skip = {i for i in range(len(seeds)) if i % 5 == fold}
                m = build(lang, seeds, linear, skip)
                held = [made for i, (spam, made) in enumerate(seeds) if i in skip and not spam]
                bad += sum((scores(m, made) >= t).mean() for made in held)
                total += len(held)
            print(f"| {model['name']} | {caught.sum()} of {len(caught)} ({100 * caught.mean():.0f}%) | {100 * wrong.mean():.2f}% of {len(wrong):,} | {100 * extra.mean():.1f}% | {100 * bad / total:.0f}% of {total} templates |", flush=True)
            if not linear:
                model["metadata"] = {"language": lang, "starter": True, "data": CREDIT, "test": {
                    "scams_caught": int(caught.sum()), "scams": len(caught), "normal_rejected": int(wrong.sum()), "normal": len(wrong)}}
                (args.out / f"spam-{lang}.json").write_text(json.dumps(model, ensure_ascii=False) + "\n", encoding="utf8")


if __name__ == "__main__":
    main()
