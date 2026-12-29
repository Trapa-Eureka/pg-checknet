"""Download the SMS Spam Collection (CC BY 4.0) and verify its checksum.

Almeida, T. & Hidalgo, J. (2011). SMS Spam Collection. UCI Machine Learning
Repository. https://doi.org/10.24432/C5CC84
"""
import hashlib
import pathlib
import urllib.request

URL = "https://raw.githubusercontent.com/justmarkham/pycon-2016-tutorial/master/data/sms.tsv"
SHA256 = "7d039a24a6083ed9ef0f806ebad56bbb976e3aeb8de05669173bfdc4996c239d"
OUT = pathlib.Path(__file__).parent / "data" / "sms.tsv"

if __name__ == "__main__":
    raw = urllib.request.urlopen(URL, timeout=60).read()
    digest = hashlib.sha256(raw).hexdigest()
    if digest != SHA256:
        raise SystemExit(f"checksum mismatch: {digest}")
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_bytes(raw)
    print(f"wrote {OUT} ({len(raw)} bytes)")
