"""Write reference scores for the parity tests. All texts here are made up."""
import json
import pathlib

from model import score

ROOT = pathlib.Path(__file__).resolve().parent.parent
TEXTS = [
    "", " ", "\n", "Are we still on for lunch tomorrow?", "I'll call you later, stuck in traffic",
    "URGENT! You won a £1000 cash prize. Call 09061234567 now to claim",
    "FREE entry! Text WIN to 80085. www.example.com", "free", "FREE", "free\n", "\nfree", "free\n\n",
    "freedom", "free_text", "free2", "2free", "free.", "(free)", "éfree", "freeé", "무료free", "free무료",
    "ﬀree", "ＦＲＥＥ", "mobıle", "MOBİLE", "serviceſ", "\u212Aall", "ur mo\u200bbile", "a\u00a0free\u00a0b",
    "12345", "1234 5", "１２３４５", "٠١٢٣٤", "€5", "$5", "5£", "http://x", "HTTPS://X", "www.", "www,", "wwwx",
    "ABCD", "ABC", "ÀÁÂÃ", "ABC\nD", "!", "¡", "it's a 'quoted' \"text\" with \\ backslash \\m \\b",
    "Robert'); drop table comments;--", "$checknet$ select 1 $checknet$", "%s {} [] ^$ .* |",
    "👍🎉 congrats on the new job!", "line one\r\nline two\r\ncall me", "tab\tfree\ttab",
    "to your now new from per or our for", "Reply STOP to unsubscribe. Mins and txt from our network",
    "x" * 9_990 + " free free", "x" * 20_000 + " URGENT! claim your FREE prize 0906123456",
    "👍" * 9_996 + " free",
]

if __name__ == "__main__":
    out = {}
    for name in ("spam-en", "spam-en-linear"):
        model = json.loads((ROOT / f"models/{name}.json").read_text(encoding="utf8"))
        out[name] = [score(model, t[:10_000]) for t in TEXTS]
    path = ROOT / "test/fixtures/parity.json"
    path.write_text(json.dumps({"texts": TEXTS, "scores": out}) + "\n", encoding="utf8")
    print(f"wrote {path} ({len(TEXTS)} texts)")
