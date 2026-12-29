"""Record docs/demo.gif. Every output line comes from really running the command.

Usage: npm run build && DATABASE_URL=postgres://... python scripts/make_demo.py
Needs psql, Pillow and the DejaVu Sans Mono font. Uses a temporary schema.
"""
import os
import pathlib
import subprocess
import tempfile

from PIL import Image, ImageDraw, ImageFont

ROOT = pathlib.Path(__file__).resolve().parent.parent
FONT = os.environ.get("DEMO_FONT", "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf")
COLS, ROWS, SIZE, PAD = 84, 11, 20, 28
BG, FG, DIM, PROMPT, RED, GREEN = "#11151c", "#d7dde6", "#8b96a5", "#6cb6ff", "#ff7b72", "#7ee787"

HAM = "insert into comments (body) values ('See you at lunch tomorrow');"
SPAM = "insert into comments (body) values ('URGENT! Claim your FREE prize now');"
# (prompt, command typed on screen, seconds to hold after the output)
STEPS = [
    ("$ ", "# Compile a trained neural network into one SQL file", 0.6),
    ("$ ", "pg-checknet generate --table comments --column body --mode reject -o net.sql", 0.9),
    ("$ ", "psql -f net.sql", 1.2),
    ("$ ", "psql -v VERBOSITY=terse", 0.4),
    ("shop=> ", HAM, 1.4),
    ("shop=> ", SPAM, 4.5),
]


def record():
    """Run each step and return its output lines."""
    url = os.environ["DATABASE_URL"]
    schema = f"checknet_demo_{os.getpid()}"
    env = {**os.environ, "PGOPTIONS": f"-c search_path={schema}"}

    def sh(args, stdin=None):
        r = subprocess.run(args, env=env, cwd=tmp, input=stdin, text=True, capture_output=True)
        return (r.stdout + r.stderr).strip().splitlines()

    def sql(text):
        return sh(["psql", "-X", url, "-v", "VERBOSITY=terse"], text)

    with tempfile.TemporaryDirectory() as tmp:
        sql(f"create schema {schema}; create table comments (id int generated always as identity, body text);")
        try:
            return [
                [],
                sh(["node", str(ROOT / "dist/cli.js"), *STEPS[1][1].split()[1:]]),
                sh(["psql", "-X", url, "-f", "net.sql"]),
                [],
                sql(HAM),
                sql(SPAM),
            ]
        finally:
            sql(f"drop schema {schema} cascade")


def wrap(spans):
    """Split [(text, color)] into terminal rows of COLS characters."""
    cells = [(ch, color) for text, color in spans for ch in text]
    return [cells[i:i + COLS] for i in range(0, len(cells), COLS)] or [[]]


def main():
    outputs = record()
    for (_, command, _), out in zip(STEPS, outputs):
        print(command, *out, sep="\n  ")
    assert outputs[4] == ["INSERT 0 1"] and "looks_like_spam" in outputs[5][0]

    font = ImageFont.truetype(FONT, SIZE)
    cw, lh = font.getlength("M"), int(SIZE * 1.5)
    size = (int(COLS * cw) + 2 * PAD, ROWS * lh + 2 * PAD)
    frames, durations = [], []

    def draw(rows, cursor, ms):
        img = Image.new("RGB", size, BG)
        d = ImageDraw.Draw(img)
        shown = rows[-ROWS:]
        for y, row in enumerate(shown):
            for x, (ch, color) in enumerate(row):
                d.text((PAD + x * cw, PAD + y * lh), ch, font=font, fill=color)
        if cursor:
            x, y = PAD + len(shown[-1]) * cw, PAD + (len(shown) - 1) * lh
            d.rectangle((x, y + 2, x + cw - 1, y + SIZE + 4), fill=DIM)
        frames.append(img)
        durations.append(ms)

    done = []
    for (prompt, command, hold), out in zip(STEPS, outputs):
        color = DIM if command.startswith("#") else FG
        draw(done + wrap([(prompt, PROMPT)]), True, 350)
        for i in range(3, len(command) + 3, 3):
            draw(done + wrap([(prompt, PROMPT), (command[:i], color)]), True, 50)
        durations[-1] = 350
        done += wrap([(prompt, PROMPT), (command, color)])
        for line in out:
            done += wrap([(line, RED if line.startswith("ERROR") else GREEN)])
        draw(done, False, int(hold * 1000))

    palette = frames[-1].quantize(32)
    frames = [f.quantize(palette=palette, dither=Image.Dither.NONE) for f in frames]
    path = ROOT / "docs/demo.gif"
    frames[0].save(path, save_all=True, append_images=frames[1:], duration=durations, loop=0, optimize=True)
    print(f"{path}: {size[0]}x{size[1]}, {len(frames)} frames, {sum(durations) / 1000:.1f}s, {path.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
