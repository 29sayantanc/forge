"""Word timings for a recording, using the Whisper copy in ./lib and the models already in ~/.cache/whisper."""
import json, os, sys, subprocess
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lib"))
src, out, lang, hint = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]

import numpy as np, torch, whisper

def free_vram():
    try:
        r = subprocess.run(["nvidia-smi", "--query-gpu=memory.free", "--format=csv,noheader,nounits"], capture_output=True, text=True, timeout=8)
        return int(r.stdout.split()[0])
    except Exception:
        return 0

cache = os.path.join(os.path.expanduser("~"), ".cache", "whisper")
name = next((n for n in ("small", "base") if os.path.exists(os.path.join(cache, n + ".pt"))), None)
if not name:
    raise SystemExit("No Whisper model found in " + cache)
gpu = torch.cuda.is_available() and free_vram() > 2600   # leave the card alone when ComfyUI is using it
model = whisper.load_model(os.path.join(cache, name + ".pt"), device="cuda" if gpu else "cpu")
if name in whisper._ALIGNMENT_HEADS:
    model.set_alignment_heads(whisper._ALIGNMENT_HEADS[name])
raw = subprocess.run(["ffmpeg", "-v", "error", "-i", src, "-ac", "1", "-ar", "16000", "-f", "s16le", "-"], capture_output=True, check=True).stdout
audio = np.frombuffer(raw, np.int16).astype(np.float32) / 32768.0
r = model.transcribe(audio, language=None if lang == "auto" else lang, word_timestamps=True, initial_prompt=hint[:800] or None, condition_on_previous_text=False, fp16=gpu, verbose=None)
words = [{"w": w["word"].strip(), "t0": round(float(w["start"]), 3), "t1": round(float(w["end"]), 3)} for s in r["segments"] for w in s.get("words", [])]
with open(out, "w", encoding="utf-8") as f:
    json.dump({"words": words, "language": r.get("language"), "text": r["text"].strip(), "model": name, "device": "gpu" if gpu else "cpu", "duration": len(audio) / 16000}, f, ensure_ascii=False)
