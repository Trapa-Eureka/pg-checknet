"""How each language is cut into features."""
import re
import unicodedata

from model import ACCENTS

# Runs of Hangul, Han, Hiragana and Katakana.
CJK = re.compile(r"[가-힣]+|[一-鿿]+|[ぁ-んァ-ヶー一-鿿]+")
LINK = r"https?://|www[.]|[a-z0-9-]+[.](com|net|cc|cn|top|xyz|info|ly|me|do|gd|ee)(/|$|[^A-Za-z0-9_.])"
COMMON = [
    ("link", LINK),
    ("exclamation", r"[!！]"),
    ("percent", r"[0-9０-９] ?[%％]"),
]
PATTERNS = {
    "ko": [
        ("ad mark", r"[(]광고[)]|무료거부|무료수신거부"),
        ("sent from abroad", r"국외발신|국제발신"),
        ("phone number", r"0[0-9]{1,2}[-. ]?[0-9]{3,4}[-. ]?[0-9]{4}|1[0-9]{3}-[0-9]{4}"),
        ("won amount", r"[0-9] ?(만|억|천만)? ?원"),
    ],
    "zh": [
        ("opt out", r"退订|退訂|回T|回N|回TD"),
        ("phone number", r"1[3-9][0-9][ -]?[0-9]{4}[ -]?[0-9]{4}|400[- ]?[0-9]{3}[- ]?[0-9]{4}"),
        ("yuan amount", r"[0-9] ?(元|块|塊|万|萬)"),
        ("add me", r"加(我|客服|老师|老師)?(微信|薇信|QQ|qq|[VvＶ])"),
    ],
    "ja": [
        ("phone number", r"0[0-9]{1,3}[- ]?[0-9]{2,4}[- ]?[0-9]{3,4}"),
        ("yen amount", r"[0-9０-９] ?(円|万|億)"),
        ("bracket title", r"【[^】]{1,30}】"),
    ],
    "es": [
        ("phone number", r"[+]?[0-9]{2,3}[ -]?[0-9]{3}[ -]?[0-9]{2,3}[ -]?[0-9]{2,3}"),
        ("money", r"[€$] ?[0-9]|[0-9] ?(€|eur|EUR|euros)"),
        ("shouting", r"[A-ZÁÉÍÓÚÑ]{5,}"),
    ],
    "en": [("long number", r"[0-9]{5,}"), ("currency", r"[£$€]"), ("shouting", r"[A-Z]{4,}")],
}
LANGUAGES = tuple(PATTERNS)
# Words found in any text. They say nothing about spam.
STOP_ES = set("""a al algo ante aqui asi aun cada como con contra cual cuando de del desde donde dos e el ella ellos
en entre era es esa ese eso esta este esto estos fue ha han hasta hay he la las le les lo los mas me mi muy nada ni
no nos o os otra otro para pero por porque que quien se sea ser si sido sin sobre son su sus tambien tan te tiene
tienes todo tu tus un una uno unos y ya yo siguiente partir puede podra listo podido hola buen buena""".split())
STOP_KO = re.compile(r"^(습니|니다|입니|합니|됩니|었습|았습|셨습|되었|하세|세요|하기|하는|에서|으로|지금|제발)|(습니|니다|입니다|습니다|었습|셨습)$")
HIRAGANA = re.compile(r"^[ぁ-んー]+$")
FOLD = {ch: plain for plain, group in ACCENTS.items() for ch in group}


def _variants(gram):
    """Simplified and traditional spelling of a Chinese string."""
    try:
        from opencc import OpenCC
    except ImportError:
        return [gram]
    global _S2T, _T2S
    if "_S2T" not in globals():
        _S2T, _T2S = OpenCC("s2t"), OpenCC("t2s")
    return sorted({gram, _S2T.convert(gram), _T2S.convert(gram)})


def candidates(text, lang):
    """Set of hashable feature keys found in a text."""
    text = unicodedata.normalize("NFC", text)
    if lang == "es":
        folded = "".join(FOLD.get(c, c) for c in text.lower())
        return {("latin-word", w) for w in re.findall(r"[a-z]{3,}", folded) if w not in STOP_ES}
    found = {("word", w) for w in re.findall(r"[a-z]{2,}", text.lower())}
    if lang in ("ko", "ja", "zh"):
        if lang == "zh":
            text = _simplify(text)
        for run in CJK.findall(text):
            found |= {("substring", run[i:i + n]) for n in (2, 3, 4) for i in range(len(run) - n + 1)}
        if lang == "ko":
            found = {k for k in found if not STOP_KO.search(k[1])}
        if lang == "ja":
            found = {k for k in found if not HIRAGANA.match(k[1])}
    return found


def _simplify(text):
    _variants("一")
    return _T2S.convert(text) if "_T2S" in globals() else text


def to_feature(key, lang):
    kind, value = key
    if kind == "substring":
        return {"type": kind, "values": _variants(value) if lang == "zh" else [value]}
    return {"type": kind, "value": value}


def patterns(lang):
    return [{"type": "regex", "name": n, "pattern": p} for n, p in PATTERNS[lang] + (COMMON if lang != "en" else
            [("link", r"https?://|www[.]"), ("exclamation", r"!")])]
