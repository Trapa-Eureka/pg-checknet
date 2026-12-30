"""Public data for the Korean, Chinese, Japanese and Spanish starter models.

Used for training (the licence allows it in an MIT package, with credit):
  seed/*.txt       written for this project, MIT
  Common Voice     sentences, CC0
  IMC 2025         real reported scam SMS, CC BY 4.0 (Agarwal, Papasavva,
                   Suarez-Tangil and Vasek, "Fishing for Smishing", ACM IMC 2025)
Used only to measure, never for training:
  SpamMessageDataset-CN   real Chinese spam SMS, MIT
  NSMC                    Korean film comments, CC0
  NUS SMS Corpus          real Chinese SMS (Chen and Kan, 2013)
  UD GSD                  Japanese and Spanish web and news text, CC BY-SA 4.0
"""
import csv
import glob
import html
import pathlib
import random
import re
import subprocess
import zipfile

from core import dedup_key

HERE = pathlib.Path(__file__).parent
DATA = HERE / "data"
REPOS = {
    "imc": ("reportsmishing/Smishing-Dataset-IMC25", None),
    "zhspam": ("M-Quadra/SpamMessageDataset-CN", None),
    "nsmc": ("e9t/nsmc", None),
    "nus": ("kite1988/nus-sms-corpus", None),
    "udja": ("UniversalDependencies/UD_Japanese-GSD", None),
    "udes": ("UniversalDependencies/UD_Spanish-GSD", None),
    "cv": ("common-voice/common-voice", [f"server/data/{x}" for x in ("es", "ja", "ko", "zh-CN", "zh-TW")]),
}
IMC_LANGUAGE = {"ko": "Korean", "zh": "Chinese", "ja": "Japanese", "es": "Spanish"}
PHONE = {"ko": "010-1234-5678", "zh": "13812345678", "ja": "090-1234-5678", "es": "600123456"}
SCRIPT = {"ko": (r"[가-힣]", 8), "zh": (r"[一-鿿]", 8), "ja": (r"[ぁ-んァ-ヶ]", 8), "es": (r"[a-záéíóúñ]", 20)}
CV_FILES = {
    "ko": ["ko/sentence-collector.txt"], "ja": ["ja/sentence-collector.txt"], "es": ["es/sentence-collector.txt"],
    "zh": ["zh-CN/sentence-collector.txt", "zh-CN/cn.txt", "zh-TW/sentence-collector.txt", "zh-TW/chatlogs.txt"],
}


def fetch():
    DATA.mkdir(exist_ok=True)
    for name, (repo, only) in REPOS.items():
        if (DATA / name).exists():
            continue
        sparse = ["--filter=blob:none", "--sparse"] if only else []
        subprocess.run(["git", "clone", "-q", "--depth", "1", *sparse, f"https://github.com/{repo}.git", str(DATA / name)], check=True)
        if only:
            subprocess.run(["git", "-C", str(DATA / name), "sparse-checkout", "set", *only], check=True)
        print("fetched", repo)


def _shuffled(items, seed):
    items = sorted(set(items))
    random.Random(seed).shuffle(items)
    return items


def seed_groups(lang, copies=12):
    """[(is_spam, [texts made from one template])]"""
    rnd, slots, rows = random.Random(1), {}, []
    for line in (HERE / "seed" / f"{lang}.txt").read_text(encoding="utf8").splitlines():
        if line.startswith("@"):
            name, values = line[1:].split("=", 1)
            slots[name] = values.split("|")
        elif line and line[0] != "#":
            label, template = line.split("\t")
            made = {re.sub(r"\{(\w+)\}", lambda m: rnd.choice(slots[m[1]]), template) for _ in range(copies)}
            rows.append((label == "spam", sorted(made)))
    return rows


def reported_scams(lang):
    csv.field_size_limit(10**9)
    path = next((DATA / "imc").rglob("final_dataset_output.csv"))
    pattern, least = SCRIPT[lang]
    out = {}
    with open(path, encoding="utf8", errors="replace", newline="") as f:
        for r in csv.DictReader(f):
            if r["language"] != IMC_LANGUAGE[lang]:
                continue
            # The authors replaced private details with tags. Put harmless values back.
            t = r["text"].replace("<URL>", "https://abc12.top/x1").replace("<PHONE_NUMBER>", PHONE[lang])
            t = re.sub(r"<[A-Z_]+>", "", t).strip()
            if len(re.findall(pattern, t)) >= least:
                out.setdefault(dedup_key(re.sub(r"https?\S+", "", t)), t)
    return _shuffled(out.values(), 3)


def chinese_spam():
    return _shuffled((open(f, encoding="utf8", errors="replace").read().strip() for f in glob.glob(str(DATA / "zhspam/spam/*.txt"))), 3)


def common_voice(lang, count=6000):
    lines = set()
    for f in CV_FILES[lang]:
        path = DATA / "cv/server/data" / f
        if path.exists():
            lines |= {x.strip() for x in path.read_text(encoding="utf8").splitlines() if len(x.strip()) > 1}
    return _shuffled(lines, 5)[:count]


EXTRAS = {
    "all": ["https://docs.example.com/a1", "https://github.com/abc/def", "www.example.com", "https://news.example.net/2024/05/story",
            "http://blog.example.org/post.html", "https://youtu.be/aBcD123", "!", "!!", "50%", "100%"],
    "ko": ["010-1234-5678", "02-123-4567", "30,000원", "5만원"], "zh": ["13812345678", "300元", "5万"],
    "ja": ["03-1234-5678", "090-1234-5678", "3,000円", "5万円"], "es": ["600 123 456", "30€", "$200", "500 euros"],
}


def with_extras(texts, lang, share=0.25):
    """Add a link, phone number, price or exclamation mark to some normal texts.

    Without this the models learn that any link means spam.
    """
    rnd, pool = random.Random(6), EXTRAS["all"] + EXTRAS[lang] * 2
    return [" ".join([t, *rnd.sample(pool, rnd.choice((1, 1, 2)))]) if rnd.random() < share else t for t in texts]


def normal_text(lang, count=16000):
    """Real text that the models never see in training."""
    if lang == "ko":
        rows = (DATA / "nsmc/ratings.txt").read_text(encoding="utf8").splitlines()[1:]
        texts = [r.split("\t")[1] for r in rows]
    elif lang == "zh":
        with zipfile.ZipFile(next((DATA / "nus").glob("smsCorpus_zh_xml*.zip"))) as z:
            xml = z.read(next(n for n in z.namelist() if n.endswith(".xml"))).decode("utf8")
        texts = [html.unescape(x) for x in re.findall(r"<text>(.*?)</text>", xml, re.S)]
    else:
        files = sorted((DATA / f"ud{lang}").glob("*.conllu"))
        texts = [x[9:].strip() for f in files for x in f.read_text(encoding="utf8").splitlines() if x.startswith("# text = ")]
    return _shuffled((t for t in texts if len(t) > 1), 4)[:count]
