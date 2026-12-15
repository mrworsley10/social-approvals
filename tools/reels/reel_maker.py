"""The Doodle Knot reel maker.

Usage: python3 reel_maker.py SPEC.json PHOTO_DIR OUT.mp4 [--music PATH] [--stills DIR]

SPEC.json (all text is shown on screen, keep it short):
{
  "speed": 1.0,                      # >1 = faster (shorter scenes), <1 = slower
  "hook":  {"lines": ["STOCKING", "FILLER"], "pill": "EMERGENCY?", "emojis": ["🚨", "🧦"],
            "sub": "Don't get your tinsel in a tangle...", "dur": 2.2},
  "scenes": [ {"file": "<Drive file id>", "name": "<file name, for people>",
               "head": "COSY HATS", "head2": "", "sub": "Soft, snug & seriously giftable",
               "emoji": "❄️", "dur": 2.0}, ... ],      # 3 to 8 scenes
  "end":   {"lines": ["STOCKING", "FILLERS"], "pill": "SORTED", "emoji": "🎁",
            "tagline": "Pop in & say hello", "dur": 3.4},
  "music": {"file": "<Drive file id or empty>", "name": "<track file name>", "volume": 0.8},
  "brand": "doodleknot" or "spoonbook"   (any "doodleknot-..." name also gets the Doodle Knot brand look)   # look and end-card details; default doodleknot
}
PHOTO_DIR holds each scene photo as <Drive file id>.<ext> (png/jpg/jpeg/webp).
The brand's name, address/strapline and website are always on the end card.
Files are kept under ~2.95 MB (Drive upload limit) automatically; reels up to ~20 s fit without any squeezing. Output: 1080x1920 H.264 + AAC, 30 fps.
"""
import subprocess, sys, math, json, os, glob, argparse
from PIL import Image, ImageDraw, ImageFont, ImageFilter

W, H, FPS = 1080, 1920, 30
CREAM = (243, 230, 216); WOOD = (168, 106, 54); INK = (30, 35, 40); WALL = (78, 114, 148); WHITE = (255, 255, 255)
F_BLACK = "/usr/share/fonts/opentype/inter/InterDisplay-Black.otf"
F_SEMI = "/usr/share/fonts/opentype/inter/Inter-SemiBold.otf"
F_BOLD = "/usr/share/fonts/opentype/inter/Inter-Bold.otf"
F_EMOJI = "/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf"
for _f in (F_BLACK, F_SEMI, F_BOLD):
    if not os.path.exists(_f):  # fall back to any bold sans
        F_BLACK = F_SEMI = F_BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"; break

LORA = "/usr/share/fonts/truetype/google-fonts/Lora-Variable.ttf"
STRIPE = (238, 222, 205, 255)
SHADE = (30, 35, 40); TINT = 0.45; TAG_EMOJI = "🐾"; SUBC = (255, 255, 255); EDGE = None
BRAND_TXT = ("The Doodle Knot", "83 Witton Street, Northwich", "thedoodleknot.co.uk")
HEROS_CN = "/usr/share/texmf/fonts/opentype/public/tex-gyre/texgyreheroscn-bold.otf"
def use_brand(name):
    """Switch colours, fonts and end-card text for a brand."""
    global CREAM, WOOD, INK, WALL, WHITE, STRIPE, F_BLACK, BRAND_TXT, SHADE, TAG_EMOJI, SUBC, EDGE, TINT
    if not name or str(name).startswith("doodleknot"):  # every Doodle Knot reel uses the brand look
        # The Doodle Knot: website/shop colours - powder blue, black and white, tall condensed capitals.
        CREAM = (191, 219, 236); INK = (22, 22, 22); WOOD = (22, 22, 22); WHITE = (255, 255, 255)
        WALL = (22, 22, 22); STRIPE = (180, 210, 230, 255); SHADE = (18, 22, 28); SUBC = (255, 255, 255)
        if os.path.exists(HEROS_CN): F_BLACK = HEROS_CN
        BRAND_TXT = ("THE DOODLE KNOT", "83 Witton Street, Northwich", "thedoodleknot.co.uk")
    elif name == "spoonbook":
        CREAM = (31, 26, 23); INK = (244, 235, 221); WOOD = (232, 169, 58); WHITE = (31, 26, 23)
        WALL = (232, 169, 58); STRIPE = (39, 33, 29, 255)
        SHADE = (31, 26, 23); TAG_EMOJI = "🥄"; SUBC = (244, 235, 221); EDGE = (90, 72, 50)
        if os.path.exists(LORA): F_BLACK = LORA
        BRAND_TXT = ("Spoonbook", "Every family recipe, one shared cookbook", "spoonbook.co.uk")

_fc = {}
def font(path, size):
    k = (path, size)
    if k not in _fc:
        ft = ImageFont.truetype(path, size)
        if "Variable" in path:
            try: ft.set_variation_by_axes([700])
            except Exception: pass
        _fc[k] = ft
    return _fc[k]

_ec = {}
def emoji(ch, size):
    k = (ch, size)
    if k not in _ec:
        try:
            f = ImageFont.truetype(F_EMOJI, 109)
            im = Image.new("RGBA", (200, 200), (0, 0, 0, 0))
            ImageDraw.Draw(im).text((10, 10), ch, font=f, embedded_color=True)
            bb = im.getbbox()
            if not bb: raise ValueError
            im = im.crop(bb); r = size / max(im.size)
            _ec[k] = im.resize((max(1, int(im.width * r)), max(1, int(im.height * r))), Image.LANCZOS)
        except Exception:
            _ec[k] = None
    return _ec[k]

def ease_out(t): t = max(0, min(1, t)); return 1 - (1 - t) ** 3
def ease_back(t):
    t = max(0, min(1, t)); c1 = 1.70158; c3 = c1 + 1
    return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2

def text_layer(text, path, size, fill, max_w=None):
    f = font(path, size)
    l, t, r, b = f.getbbox(text or " ")
    im = Image.new("RGBA", (max(1, r - l + 8), max(1, b - t + 8)), (0, 0, 0, 0))
    ImageDraw.Draw(im).text((4 - l, 4 - t), text, font=f, fill=fill)
    if max_w and im.width > max_w:
        k = max_w / im.width; im = im.resize((int(im.width * k), max(1, int(im.height * k))), Image.LANCZOS)
    return im

def paste_center(base, layer, cx, cy, scale=1.0, alpha=1.0):
    if layer is None or scale <= 0.01 or alpha <= 0.01: return
    if abs(scale - 1) > 0.001:
        layer = layer.resize((max(1, int(layer.width * scale)), max(1, int(layer.height * scale))), Image.BILINEAR)
    if alpha < 0.999:
        a = layer.getchannel("A").point(lambda v: int(v * alpha)); layer = layer.copy(); layer.putalpha(a)
    base.alpha_composite(layer, (int(cx - layer.width / 2), int(cy - layer.height / 2)))

def pill(text, size, bg, fg, pad=(44, 22), max_w=W - 80):
    t = text_layer(text, F_BLACK, size, fg)
    im = Image.new("RGBA", (t.width + pad[0] * 2, t.height + pad[1] * 2), (0, 0, 0, 0))
    ImageDraw.Draw(im).rounded_rectangle([0, 0, im.width - 1, im.height - 1], radius=im.height // 2, fill=bg)
    im.alpha_composite(t, (pad[0], pad[1]))
    if im.width > max_w: im = im.resize((max_w, int(im.height * max_w / im.width)), Image.LANCZOS)
    return im

def big_line(text, size, color):
    return text_layer(text, F_BLACK, size, color, max_w=W - 110)

# ---------- photo scenes ----------
CARD = 940
_masks = {}
def card_assets(cw, ch):
    """Rounded mask and soft shadow for a card of this size (cached)."""
    k = (cw, ch)
    if k not in _masks:
        m = Image.new("L", (cw, ch), 0); ImageDraw.Draw(m).rounded_rectangle([0, 0, cw - 1, ch - 1], radius=46, fill=255)
        sh = Image.new("RGBA", (cw + 80, ch + 80), (0, 0, 0, 0))
        ImageDraw.Draw(sh).rounded_rectangle([40, 50, cw + 40, ch + 50], radius=50, fill=(0, 0, 0, 110))
        _masks[k] = (m, sh.filter(ImageFilter.GaussianBlur(22)))
    return _masks[k]
_ph = {}
def photo_assets(path):
    """Square photos get a 940px square card; portrait ones (e.g. 4:5 app screenshots) a taller card, uncropped up to 4:5."""
    if path in _ph: return _ph[path]
    src = Image.open(path).convert("RGB")
    r = min(1.25, max(1.0, src.height / src.width))
    tw = src.width; th = int(round(tw * r))
    if th > src.height: th = src.height; tw = int(round(th / r))
    src = src.crop(((src.width - tw) // 2, (src.height - th) // 2, (src.width - tw) // 2 + tw, (src.height - th) // 2 + th))
    if src.width > 1600: src = src.resize((1600, int(1600 * r)), Image.LANCZOS)
    cw = CARD if r <= 1.05 else 860; ch = int(round(cw * r))
    bg = src.resize((H, int(H * r)), Image.LANCZOS).crop(((H - W) // 2, 0, (H - W) // 2 + W, H)).filter(ImageFilter.GaussianBlur(38))
    bg = Image.blend(bg, Image.new("RGB", bg.size, SHADE), TINT).convert("RGBA")
    _ph[path] = (src, bg, cw, ch, r); return _ph[path]

def photo_frame(sc, t, dur):
    src, bg, cw_, ch_, r = photo_assets(sc["_path"])
    mask, shadow = card_assets(cw_, ch_)
    fr = bg.copy(); p = t / dur; z = 1.0 + (0.10 if r <= 1.05 else 0.04) * p
    w = src.width / z; h = src.height / z
    ox = (src.width - w) / 2 + (src.width * 0.02) * (p - 0.5) * (1 if r <= 1.05 else 0.3)
    oy = (src.height - h) / 2 - (src.height * 0.015) * p * (1 if r <= 1.05 else 0.3)
    crop = src.crop((int(ox), int(oy), int(ox + w), int(oy + h))).resize((cw_, ch_), Image.BILINEAR).convert("RGBA")
    crop.putalpha(mask)
    if EDGE:
        ImageDraw.Draw(crop).rounded_rectangle([1, 1, cw_ - 2, ch_ - 2], radius=46, outline=EDGE + (255,), width=4)
    e = ease_out(t / 0.28); card_y = 600 + ch_ / 2 + (1 - e) * 70
    paste_center(fr, shadow, W / 2, card_y + 10, alpha=e)
    paste_center(fr, crop, W / 2, card_y, scale=0.94 + 0.06 * e, alpha=e)
    CARDH = ch_
    head, head2 = sc.get("head") or "", sc.get("head2") or ""
    last = 320
    if head:
        hp = pill(head, 78, WOOD, WHITE); y1 = 250 if head2 else 320
        paste_center(fr, hp, W / 2, y1, scale=ease_back((t - 0.08) / 0.32)); last = y1
        if head2:
            last = y1 + hp.height + 14
            paste_center(fr, pill(head2, 78, WOOD, WHITE), W / 2, last, scale=ease_back((t - 0.22) / 0.32))
        sub_y = last + hp.height / 2 + 58
    else:
        sub_y = 330
    if sc.get("sub"):
        a = ease_out((t - 0.35) / 0.3)
        paste_center(fr, text_layer(sc["sub"], F_BOLD, 50, SUBC, max_w=W - 120), W / 2, sub_y + (1 - a) * 16, alpha=a)
    if sc.get("emoji"):
        paste_center(fr, emoji(sc["emoji"], 150), W - 170, card_y + CARDH / 2 - 40, scale=ease_back((t - 0.5) / 0.35))
    return fr

def stripes(fr, t):
    d = ImageDraw.Draw(fr)
    for i in range(-4, 14):
        x = i * 180 + (t * 60) % 180
        d.polygon([(x, 0), (x + 70, 0), (x - 500, H), (x - 570, H)], fill=STRIPE)

def hook_frame(hk, t, dur):
    fr = Image.new("RGBA", (W, H), CREAM + (255,)); stripes(fr, t)
    lines = hk.get("lines") or []; n = len(lines)
    size = 170 if n <= 2 else 140
    y = 870 - (n - 1) * size * 0.5 - (60 if hk.get("pill") else 0)
    for i, ln in enumerate(lines):
        paste_center(fr, big_line(ln, size, INK), W / 2, y + i * size, scale=ease_back((t - 0.06 * i) / 0.35))
    py = y + n * size + 20
    if hk.get("pill"):
        paste_center(fr, pill(hk["pill"], 120, WOOD, WHITE, pad=(50, 26)), W / 2, py, scale=ease_back((t - 0.18) / 0.35)); py += 110
    em = hk.get("emojis") or []; wob = math.sin(t * 14) * 0.06
    if len(em) > 0: paste_center(fr, emoji(em[0], 150), 210, y - size * 1.1, scale=ease_back((t - 0.35) / 0.3) * (1 + wob))
    if len(em) > 1: paste_center(fr, emoji(em[1], 170), W - 210, y - size * 1.1, scale=ease_back((t - 0.45) / 0.3) * (1 - wob))
    if hk.get("sub"):
        a = ease_out((t - 0.6) / 0.35)
        paste_center(fr, text_layer(hk["sub"], F_BOLD, 52, WALL, max_w=W - 120), W / 2, py + 80 + (1 - a) * 20, alpha=a)
    return fr

def end_frame(en, t, dur):
    fr = Image.new("RGBA", (W, H), CREAM + (255,))
    lines = en.get("lines") or ["SEE YOU", "SOON"]
    y = 420
    for i, ln in enumerate(lines[:3]):
        paste_center(fr, big_line(ln, 150, INK), W / 2, y + i * 150, scale=ease_back((t - 0.15 * i) / 0.35))
    py = y + len(lines[:3]) * 150 + 20
    if en.get("pill"):
        pl = pill(en["pill"], 110, WOOD, WHITE, pad=(56, 24))
        paste_center(fr, pl, W / 2, py, scale=ease_back((t - 0.3) / 0.35))
        if en.get("emoji"): paste_center(fr, emoji(en["emoji"], 120), W / 2 + pl.width / 2 + 80, py, scale=ease_back((t - 0.5) / 0.3))
    a = ease_out((t - 0.75) / 0.4); y0 = py + 270 + (1 - a) * 24
    if a > 0: fr.alpha_composite(Image.new("RGBA", (520, 6), WOOD + (int(255 * a),)), ((W - 520) // 2, int(y0 - 70)))
    paste_center(fr, text_layer(BRAND_TXT[0], F_BLACK, 92, WALL, max_w=W - 120), W / 2, y0, alpha=a)
    paste_center(fr, text_layer(BRAND_TXT[1], F_SEMI, 50, INK, max_w=W - 120), W / 2, y0 + 105, alpha=a)
    paste_center(fr, text_layer(BRAND_TXT[2], F_BOLD, 54, WOOD), W / 2, y0 + 180, alpha=a)
    if en.get("tagline", "Pop in & say hello"):
        b = ease_out((t - 1.2) / 0.4)
        tl = text_layer(en.get("tagline", "Pop in & say hello"), F_BOLD, 50, INK, max_w=W - 220)
        paste_center(fr, tl, W / 2 - 30, y0 + 300, alpha=b)
        paste_center(fr, emoji(TAG_EMOJI, 60), W / 2 + tl.width / 2 + 10, y0 + 300, scale=b)
    return fr

def find_photo(photo_dir, fid):
    for ext in ("png", "jpg", "jpeg", "webp", "PNG", "JPG", "JPEG"):
        p = os.path.join(photo_dir, f"{fid}.{ext}")
        if os.path.exists(p): return p
    hits = glob.glob(os.path.join(photo_dir, fid + ".*"))
    if hits: return hits[0]
    raise SystemExit(f"Missing photo for scene file id {fid} in {photo_dir}")

def main():
    ap = argparse.ArgumentParser(); ap.add_argument("spec"); ap.add_argument("photo_dir"); ap.add_argument("out")
    ap.add_argument("--music"); ap.add_argument("--stills"); a = ap.parse_args()
    spec = json.load(open(a.spec)); use_brand(spec.get("brand") or "doodleknot")
    sp = max(0.5, min(2.0, float(spec.get("speed") or 1.0)))
    plan = []
    hk = spec.get("hook")
    if hk: plan.append((float(hk.get("dur") or 2.2) / sp, lambda t, d, hk=hk: hook_frame(hk, t, d)))
    for sc in spec["scenes"]:
        sc["_path"] = find_photo(a.photo_dir, sc["file"])
        plan.append((float(sc.get("dur") or 1.9) / sp, lambda t, d, sc=sc: photo_frame(sc, t, d)))
    en = spec.get("end") or {}
    plan.append((max(2.8, float(en.get("dur") or 3.4) / sp), lambda t, d, en=en: end_frame(en, t, d)))
    total = sum(int(round(d * FPS)) for d, _ in plan) / FPS
    vol = float((spec.get("music") or {}).get("volume") or 0.8)
    if a.music:
        audio_in = ["-stream_loop", "-1", "-i", a.music]
        af = ["-af", f"volume={vol},afade=t=in:d=0.4,afade=t=out:st={max(0, total - 1.5):.2f}:d=1.5"]
    else:
        audio_in = ["-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=44100"]; af = []
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
           *audio_in, "-map", "0:v", "-map", "1:a", *af,
           "-c:v", "libx264", "-preset", "slow", "-crf", "23", "-pix_fmt", "yuv420p", "-profile:v", "high", "-movflags", "+faststart",
           "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-t", f"{total:.2f}", a.out]
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE); n = 0
    if a.stills: os.makedirs(a.stills, exist_ok=True)
    for dur, fn in plan:
        frames = int(round(dur * FPS))
        for i in range(frames):
            fr = fn(i / FPS, dur).convert("RGB"); p.stdin.write(fr.tobytes()); n += 1
            if a.stills and i == int(frames * 0.7): fr.resize((360, 640)).save(os.path.join(a.stills, f"still_{n:04d}.jpg"), quality=80)
    p.stdin.close(); rc = p.wait()
    if rc: raise SystemExit("ffmpeg failed")
    # Google Drive uploads from Claude are capped at about 3.1 MB per file. "slow" + CRF 23 looks as good as the old
    # settings at ~10% smaller; if a long reel is still too big, squeeze it to fit with a two-pass encode at a target size.
    LIMIT = 2_950_000
    if os.path.getsize(a.out) > LIMIT:
        vbr = max(600, int(LIMIT * 8 / total / 1000) - 128 - 40)
        tmp = a.out + ".fit.mp4"; log = a.out + ".2pass"
        base = ["ffmpeg", "-y", "-loglevel", "error", "-i", a.out, "-c:v", "libx264", "-preset", "slow", "-b:v", f"{vbr}k",
                "-pix_fmt", "yuv420p", "-profile:v", "high", "-passlogfile", log]
        subprocess.run(base + ["-pass", "1", "-an", "-f", "mp4", os.devnull], check=True)
        subprocess.run(base + ["-pass", "2", "-c:a", "copy", "-movflags", "+faststart", tmp], check=True)
        os.replace(tmp, a.out)
        for f in glob.glob(log + "*"): os.remove(f)
    print(json.dumps({"out": a.out, "seconds": round(n / FPS, 2), "frames": n, "music": bool(a.music), "bytes": os.path.getsize(a.out)}))

if __name__ == "__main__":
    main()
