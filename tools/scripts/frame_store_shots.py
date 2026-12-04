"""Frame raw emulator screenshots into Google Play store images (1080x1920) with a Hebrew caption.

Usage: python3 tools/scripts/frame_store_shots.py <shots dir> <fonts dir> <out dir>
The shots dir holds the PNGs from tools/scripts/store-shots.sh; the fonts dir holds Rubik woff2 files
(npm @fontsource/rubik). Each entry below = raw shot name, title, subtitle.
"""
import base64
import pathlib
import sys

from playwright.sync_api import sync_playwright

SHOTS = [
    ("st_worlds", "טריוויה לכל המשפחה", "מעל 14,000 שאלות ב־15 עולמות ידע"),
    ("st_map_space", "מפה מאוירת לכל עולם", "עולים שלבים, אוספים כוכבים ותיבות אוצר"),
    ("old_question", "שאלות עם תמונות והסברים", "לומדים משהו חדש בכל סיבוב"),
    ("st_album", "360 מדבקות ב־30 אלבומים", "פותחים חבילות ומשלימים אוספים"),
    ("st_family_room", "חדר משפחה עד 6 שחקנים", "כל אחד משחק בטלפון שלו"),
    ("st_streak", "פרס על כל יום של משחק", "יהלומים וחבילות ביום 7, 14, 21 ו־30"),
    ("st_map_hanukkah", "עולמות מיוחדים לחגים", "עכשיו: עולם חנוכה עם מטבעות כפולים"),
]

PAGE = """<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><style>
@font-face{{font-family:R;font-weight:800;src:url(data:font/woff2;base64,{f800})}}
@font-face{{font-family:R;font-weight:600;src:url(data:font/woff2;base64,{f600})}}
html,body{{margin:0;width:1080px;height:1920px;overflow:hidden}}
body{{background:radial-gradient(120% 70% at 50% 0%,#8b4dff 0%,#5a2fd6 45%,#2a1673 100%);font-family:R,sans-serif;color:#fff;text-align:center}}
h1{{margin:96px 40px 0;font-size:84px;font-weight:800;line-height:1.08;text-shadow:0 6px 0 rgba(0,0,0,.25)}}
p{{margin:22px 40px 0;font-size:44px;font-weight:600;color:#ffe27a}}
.phone{{position:absolute;left:130px;top:360px;width:820px;height:1680px;border-radius:72px;background:#14102b;padding:18px;box-sizing:border-box;box-shadow:0 30px 80px rgba(0,0,0,.45)}}
.phone img{{width:100%;border-radius:56px;display:block}}
</style></head><body><h1>{title}</h1><p>{sub}</p><div class="phone"><img src="data:image/png;base64,{img}"></div></body></html>"""


def main(shots: str, fonts: str, out: str) -> None:
    sd, fd, od = pathlib.Path(shots), pathlib.Path(fonts), pathlib.Path(out)
    od.mkdir(parents=True, exist_ok=True)
    f800 = base64.b64encode((fd / "rubik-hebrew-800-normal.woff2").read_bytes()).decode()
    f600 = base64.b64encode((fd / "rubik-hebrew-600-normal.woff2").read_bytes()).decode()
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page(viewport={"width": 1080, "height": 1920})
        for i, (name, title, sub) in enumerate(SHOTS, 1):
            src = sd / f"{name}.png"
            if not src.exists():
                print("missing", src)
                continue
            img = base64.b64encode(src.read_bytes()).decode()
            pg.set_content(PAGE.format(f800=f800, f600=f600, title=title, sub=sub, img=img))
            pg.wait_for_timeout(300)
            pg.screenshot(path=str(od / f"shot_{i}.png"))
            print("framed", name, "->", f"shot_{i}.png")
        b.close()


if __name__ == "__main__":
    main(*sys.argv[1:4])
