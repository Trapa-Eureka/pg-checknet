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
    # Korean
    "(광고) 무료 상담! 최대 90% 할인 https://abc12.top/x1", "[국제발신] 500만원 해외결제 완료 문의 070-1234-5678",
    "오늘 점심 같이 먹을래?", "당일대출가능", "카 톡", "무료", "１００％", "3,000만 원",
    # Chinese, simplified and traditional
    "恭喜您中奖了！请点击领取 http://t.cn/Ab3d", "恭喜您中獎了！請點擊領取", "今天中午一起吃饭吗？", "加我微信", "加Ｖ", "回T退订",
    # Japanese
    "お荷物のお届けにあがりましたが不在の為持ち帰りました。ご確認ください https://jp.top/a", "【重要】アカウントを停止しました！", "今日お昼一緒に食べない？", "３億円",
    # Spanish: accents, capitals and words next to accented letters
    "Verifique su cuenta aquí: información de SEGURIDAD", "VERIFICACIÓN", "verificacion", "Verificación.", "enviò", "ñcuenta", "cuentañ", "cuenta", "CUENTA",
    "Estimado cliente, su paquete está retenido. Pague 1,99€", "¿Comemos juntos hoy?", "sesión", "SESIÓN", "se\u0301sion", "¡Última oportunidad!", "número", "NÚMERO",
]

if __name__ == "__main__":
    out = {}
    for name in ("spam-en", "spam-en-linear", "spam-ko", "spam-zh", "spam-ja", "spam-es"):
        model = json.loads((ROOT / f"models/{name}.json").read_text(encoding="utf8"))
        out[name] = [score(model, t[:10_000]) for t in TEXTS]
    path = ROOT / "test/fixtures/parity.json"
    path.write_text(json.dumps({"texts": TEXTS, "scores": out}) + "\n", encoding="utf8")
    print(f"wrote {path} ({len(TEXTS)} texts)")
