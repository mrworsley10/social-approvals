"""Doodle Knot reel maker with video scenes and a before/after wipe.
Uses reel_maker.py (same folder) for the brand look, hook and end card.

python3 make_reel.py spec.json media_dir out.mp4 [--music track.mp3] [--stills dir]
spec: {"hook": {...as reel_maker...}, "scenes": [
    {"type": "video", "file": "bath.mp4", "start": 0, "dur": 2.5, "head": "BATH TIME", "sub": "...", "emoji": ""},
    {"type": "photo", "file": "before.jpg", "dur": 2, "head": "BEFORE", "sub": "...", "focus": 0.4},
    {"type": "wipe", "before": "before.jpg", "after": "after.jpg", "dur": 3.4, "head": "THE BIG REVEAL"}],
  "end": {...as reel_maker...}, "music": {"volume": 0.8}}
Output 720x1280 H.264/AAC, kept under ~2.95 MB for Google Drive.
"""
import argparse, json, os, subprocess, glob, math
from PIL import Image, ImageDraw, ImageFilter
import reel_maker as rm

W, H, FPS = rm.W, rm.H, rm.FPS
OUT_W, OUT_H = 720, 1280
LIMIT = 2_950_000

_shade = None
def top_shade():
    """Dark gradient behind the headline so white pills/text read on any footage."""
    global _shade
    if _shade is None:
        g = Image.new("L", (1, H), 0)
        for y in range(H):
            a = 0
            if y < 640: a = int(150 * (1 - y / 640) ** 1.4)
            elif y > H - 360: a = int(90 * ((y - (H - 360)) / 360) ** 1.6)
            g.putpixel((0, y), a)
        _shade = Image.new("RGBA", (W, H), (0, 0, 0, 255)); _shade.putalpha(g.resize((W, H)))
    return _shade

def cover(img, focus_y=0.45):
    img = img.convert("RGB"); r = max(W / img.width, H / img.height)
    img = img.resize((max(W, int(img.width * r + 0.5)), max(H, int(img.height * r + 0.5))), Image.LANCZOS)
    x = (img.width - W) // 2; y = int((img.height - H) * focus_y)
    return img.crop((x, y, x + W, y + H))

def overlay_text(fr, sc, t):
    fr.alpha_composite(top_shade())
    head, sub = sc.get("head") or "", sc.get("sub") or ""
    y = 150
    if head:
        hp = rm.pill(head, 78, rm.WOOD, rm.WHITE)
        rm.paste_center(fr, hp, W / 2, y, scale=rm.ease_back((t - 0.05) / 0.32)); y += hp.height / 2 + 50
    if sub:
        a = rm.ease_out((t - 0.3) / 0.3)
        rm.paste_center(fr, rm.text_layer(sub, rm.F_BOLD, 52, (255, 255, 255), max_w=W - 120), W / 2, y + (1 - a) * 16, alpha=a)
    if sc.get("emoji"):
        rm.paste_center(fr, rm.emoji(sc["emoji"], 140), W - 150, H - 480, scale=rm.ease_back((t - 0.45) / 0.35))
    return fr

def video_frames(path, start, dur):
    vf = f"fps={FPS},scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H}"
    p = subprocess.Popen(["ffmpeg", "-loglevel", "error", "-ss", str(start), "-t", f"{dur + 0.2:.2f}", "-i", path,
                          "-vf", vf, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], stdout=subprocess.PIPE)
    n = W * H * 3
    while True:
        b = p.stdout.read(n)
        if len(b) < n: break
        yield Image.frombytes("RGB", (W, H), b)
    p.stdout.close(); p.wait()

def video_scene(sc, media):
    dur = float(sc["dur"]); gen = video_frames(os.path.join(media, sc["file"]), float(sc.get("start", 0)), dur); last = None
    for i in range(int(round(dur * FPS))):
        try: last = next(gen)
        except StopIteration: pass
        yield overlay_text(last.convert("RGBA"), sc, i / FPS)

def photo_scene(sc, media):
    dur = float(sc["dur"]); src = Image.open(os.path.join(media, sc["file"])); base = cover(src, sc.get("focus", 0.45))
    big = base.resize((int(W * 1.12), int(H * 1.12)), Image.LANCZOS)
    for i in range(int(round(dur * FPS))):
        t = i / FPS; z = 1.0 + 0.10 * (t / dur); w, h = W * 1.12 / z, H * 1.12 / z
        ox = (big.width - w) / 2; oy = (big.height - h) / 2
        fr = big.crop((int(ox), int(oy), int(ox + w), int(oy + h))).resize((W, H), Image.BILINEAR).convert("RGBA")
        yield overlay_text(fr, sc, t)

def wipe_scene(sc, media):
    dur = float(sc["dur"]); b = cover(Image.open(os.path.join(media, sc["before"])), sc.get("focus", 0.45)).convert("RGBA")
    a = cover(Image.open(os.path.join(media, sc["after"])), sc.get("focus_after", sc.get("focus", 0.45))).convert("RGBA")
    tb = rm.pill("BEFORE", 64, rm.WOOD, rm.WHITE); ta = rm.pill("AFTER", 64, rm.WOOD, rm.WHITE)
    for i in range(int(round(dur * FPS))):
        t = i / FPS; p = rm.ease_out((t - 0.9) / 0.9); x = int(W * (1 - p))   # after slides in from the right
        fr = b.copy()
        if x < W:
            fr.alpha_composite(a.crop((x, 0, W, H)), (x, 0))
            ImageDraw.Draw(fr).rectangle([x - 5, 0, x + 5, H], fill=(255, 255, 255, 255))
        fr = overlay_text(fr, {"head": sc.get("head"), "sub": sc.get("sub")}, t)
        if x > 140: rm.paste_center(fr, tb, min(x, W) / 2, H - 480, alpha=min(1, x / 400))
        if x < W - 140: rm.paste_center(fr, ta, x + (W - x) / 2, H - 480, scale=rm.ease_back((t - 1.2) / 0.35))
        yield fr

def main():
    ap = argparse.ArgumentParser(); ap.add_argument("spec"); ap.add_argument("media"); ap.add_argument("out")
    ap.add_argument("--music"); ap.add_argument("--stills"); a = ap.parse_args()
    spec = json.load(open(a.spec)); rm.use_brand(spec.get("brand") or "doodleknot")
    parts = []
    hk = spec.get("hook")
    if hk:
        d = float(hk.get("dur") or 2.0); parts.append((d, (rm.hook_frame(hk, i / FPS, d) for i in range(int(round(d * FPS))))))
    for sc in spec["scenes"]:
        kind = sc.get("type", "photo")
        gen = video_scene(sc, a.media) if kind == "video" else wipe_scene(sc, a.media) if kind == "wipe" else photo_scene(sc, a.media)
        parts.append((float(sc["dur"]), gen))
    en = spec.get("end") or {}; d = float(en.get("dur") or 3.2)
    parts.append((d, (rm.end_frame(en, i / FPS, d) for i in range(int(round(d * FPS))))))
    total = sum(int(round(d * FPS)) for d, _ in parts) / FPS
    vol = float((spec.get("music") or {}).get("volume") or 0.8)
    audio = ["-stream_loop", "-1", "-i", a.music] if a.music else ["-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=44100"]
    af = ["-af", f"volume={vol},afade=t=in:d=0.4,afade=t=out:st={max(0, total - 2):.2f}:d=2"] if a.music else []
    raw = a.out + ".hq.mp4"
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
           *audio, "-map", "0:v", "-map", "1:a", *af, "-vf", f"scale={OUT_W}:{OUT_H}:flags=lanczos",
           "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-ar", "44100",
           "-t", f"{total:.2f}", raw]
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE); n = 0
    if a.stills: os.makedirs(a.stills, exist_ok=True)
    for idx, (d, gen) in enumerate(parts):
        frames = int(round(d * FPS))
        for i, fr in enumerate(gen):
            if i >= frames: break
            fr = fr.convert("RGB"); p.stdin.write(fr.tobytes()); n += 1
            if a.stills and i == int(frames * 0.75): fr.resize((360, 640)).save(os.path.join(a.stills, f"s{idx:02d}.jpg"), quality=80)
    p.stdin.close()
    if p.wait(): raise SystemExit("ffmpeg failed")
    # fit under the Drive limit with a two-pass encode at the right bitrate
    vbr = max(500, int(LIMIT * 8 / total / 1000) - 96 - 30); log = a.out + ".2pass"
    base = ["ffmpeg", "-y", "-loglevel", "error", "-i", raw, "-c:v", "libx264", "-preset", "slow", "-b:v", f"{vbr}k",
            "-pix_fmt", "yuv420p", "-profile:v", "high", "-passlogfile", log]
    subprocess.run(base + ["-pass", "1", "-an", "-f", "mp4", os.devnull], check=True)
    subprocess.run(base + ["-pass", "2", "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", a.out], check=True)
    for f in glob.glob(log + "*"): os.remove(f)
    print(json.dumps({"out": a.out, "seconds": round(n / FPS, 2), "kbps_video": vbr, "bytes": os.path.getsize(a.out)}))

if __name__ == "__main__":
    main()
