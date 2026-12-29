"""Reference scorer. The SQL compiler must agree with this file."""
import re

EDGE = r"[^A-Za-z0-9_]"


def compile_feature(feature):
    """A word matches case-insensitively, with ASCII-only edges, so that the
    result does not depend on the database locale."""
    if feature["type"] == "word":
        return re.compile(rf"(?:^|{EDGE}){feature['value']}(?:\Z|{EDGE})", re.I | re.A)
    return re.compile(feature["pattern"], re.A)


def featurize(features, texts):
    compiled = [compile_feature(f) for f in features]
    return [[1.0 if c.search(t) else 0.0 for c in compiled] for t in texts]


def score_row(model, x):
    """Raw score (logit). Above model['threshold'] means spam."""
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
