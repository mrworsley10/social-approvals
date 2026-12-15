# Reel tools (for Claude, not part of the app)

- `reel_maker.py`: the brand look (Doodle Knot / Spoonbook), hook and end cards, and photo-card reels.
- `make_reel.py`: reels from **video clips and photos**, plus a before/after wipe reveal. Uses `reel_maker.py`.
  Headlines sit at the very top (y=150 of 1920) so they don't cover faces; labels and emojis sit well above
  the bottom strip that Instagram covers with the caption.
- `example-heidi.json`: the spec used for Heidi's glow-up reel (Dec 2026).

Run: `python3 make_reel.py spec.json media_dir out.mp4 --music track.mp3 --stills stills`
Output is 720x1280, kept under ~2.95 MB so it can be uploaded to Google Drive.

Clips come from the app's clipper (sm_docs `clips/*`, public sm-uploads URLs, then copied into the dog's
Drive folder). Photos and music under 10 MB come from Google Drive. Upload finished reels to Drive
"Reels by Claude" and put them on a draft post in the app.
