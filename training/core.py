"""Turn labelled texts into a model. Needs only numpy and scikit-learn, no network."""
import re

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.neural_network import MLPClassifier

from langs import candidates, patterns, to_feature
from model import featurize, score_row

HIDDEN = 8


def dedup_key(text):
    """Same text apart from case, digits and spacing."""
    return re.sub(r"\s+", " ", re.sub(r"[0-9０-９]", "0", text.lower())).strip()


def chi2(a, b, n1, n0):
    """a, b: spam and ham texts that contain the feature."""
    c, d = n1 - a, n0 - b
    denom = (a + b) * (c + d) * (a + c) * (b + d)
    return (n1 + n0) * (a * d - b * c) ** 2 / denom if denom else 0.0


def pick(texts, y, lang, count, groups=None):
    """Choose the pieces of text that say most about the label.

    groups: texts made from one template share a group and count once, so a
    template cannot push its own accidental words into the model.
    """
    groups = list(range(len(texts))) if groups is None else groups
    docs, spam, ham = {}, set(), set()
    for t, label, g in zip(texts, y, groups):
        (spam if label else ham).add(g)
        for key in candidates(re.sub(r"https?://\S+|\S+[.]\S+/\S*|www[.]\S+", " ", t), lang):
            docs.setdefault(key, set()).add(g)
    n1, n0 = len(spam), len(ham)
    ranked = sorted(
        (k for k, d in docs.items() if len(d) >= 3),
        key=lambda k: (-chi2(len(docs[k] & spam), len(docs[k] & ham), n1, n0), -len(k[1]), k),
    )
    chosen, normal = [], 0
    for key in ranked:
        d = docs[key]
        is_normal = len(d & spam) * n0 < len(d & ham) * n1
        # Mostly look for signs of spam. Keep a few signs of normal text.
        if is_normal and normal >= count // 6:
            continue
        # Skip a piece that nearly always appears together with a chosen one.
        if any((key[1] in c[1] or c[1] in key[1]) and len(d & docs[c]) > 0.6 * len(d | docs[c]) for c in chosen):
            continue
        chosen.append(key)
        normal += is_normal
        if len(chosen) == count:
            break
    return [to_feature(k, lang) for k in chosen] + patterns(lang)


def fit(name, texts, y, lang, groups=None, words=64, linear=False, seed=1, alpha=0.05):
    y = np.asarray(y)
    features = pick(texts, y, lang, words, groups)
    x = np.array(featurize(features, texts))
    # Give both classes the same total weight by repeating the smaller one.
    small = int(y.sum() * 2 < len(y))
    times = max(1, round((y != small).sum() / max(1, (y == small).sum())))
    idx = np.concatenate([np.arange(len(y))] + [np.flatnonzero(y == small)] * (times - 1))
    if linear:
        est = LogisticRegression(max_iter=3000).fit(x[idx], y[idx])
        layers = [("linear", est.coef_, est.intercept_)]
    else:
        est = MLPClassifier((HIDDEN,), alpha=alpha, max_iter=500, random_state=seed).fit(x[idx], y[idx])
        layers = [("relu", est.coefs_[0].T, est.intercepts_[0]), ("linear", est.coefs_[1].T, est.intercepts_[1])]
    return {
        "format": 1, "name": name, "features": features,
        "layers": [{"activation": a, "weights": np.round(w, 4).tolist(), "bias": np.round(b, 4).tolist()} for a, w, b in layers],
        "threshold": 0.0,
    }


def scores(model, texts):
    return np.array([score_row(model, row) for row in featurize(model["features"], texts)])


def set_threshold(model, ham_texts, max_rate):
    """Lowest threshold that wrongly rejects at most max_rate of these normal texts."""
    s = np.sort(scores(model, ham_texts))[::-1]
    if len(s):
        model["threshold"] = round(float(max(0.0, s[min(len(s) - 1, int(max_rate * len(s)))] + 1e-3)), 4)
    return model
