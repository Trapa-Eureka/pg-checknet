"""Reference scorer. The SQL compiler must agree with this file."""
import re

EDGE = r"[^A-Za-z0-9_]"
LATIN_EDGE = r"[^A-Za-z0-9_À-ÖØ-öø-ÿ]"
# Plain letter -> the same letter with the accents used in Spanish, both cases.
ACCENTS = {"a": "aáÁ", "e": "eéÉ", "i": "iíÍ", "n": "nñÑ", "o": "oóÓ", "u": "uúÚüÜ"}


def latin_pattern(word):
    return "".join(f"[{ACCENTS[c]}]" if c in ACCENTS else c for c in word)


def compile_feature(feature):
    """Return a function text -> bool.

    Matching never depends on the database locale: case is ignored for A-Z only,
    and word edges are spelled out.
    """
    kind = feature["type"]
    if kind == "substring":
        values = feature["values"]
        return lambda t: any(v in t for v in values)
    if kind == "word":
        rx = re.compile(rf"(?:^|{EDGE}){feature['value']}(?:\Z|{EDGE})", re.I | re.A)
    elif kind == "latin-word":
        rx = re.compile(rf"(?:^|{LATIN_EDGE}){latin_pattern(feature['value'])}(?:\Z|{LATIN_EDGE})", re.I | re.A)
    else:
        rx = re.compile(feature["pattern"], re.A)
    return lambda t: rx.search(t) is not None


def featurize(features, texts):
    compiled = [compile_feature(f) for f in features]
    return [[1.0 if c(t) else 0.0 for c in compiled] for t in texts]


def score_row(model, x):
    """Raw score (logit). At or above model['threshold'] means spam."""
    for layer in model["layers"]:
        out = []
        for weights, bias in zip(layer["weights"], layer["bias"]):
            z = bias
            for w, v in zip(weights, x):
                z += w * v
            out.append(max(0.0, z) if layer["activation"] == "relu" else z)
        x = out
    return x[0]


def score(model, text):
    return score_row(model, featurize(model["features"], [text])[0])
