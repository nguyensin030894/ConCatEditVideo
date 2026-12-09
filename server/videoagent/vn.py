"""VieNeu narration, best of several takes. Driven by video.mjs.
  gen  jobs.json   run with a Python that has `vieneu`
  pick jobs.json   run with a Python that has `faster_whisper` (checks every take),
                   or with --no-asr under any Python with numpy (takes the first one)
Writes <work>/audio/s<n>.mp3 + s<n>.json (on-screen words with timings) and report.txt.
"""
import difflib, hashlib, json, os, re, subprocess, sys, time

sys.stdout.reconfigure(encoding="utf-8")
mode, job_file = sys.argv[1], sys.argv[2]
job = json.load(open(job_file, encoding="utf-8"))
out = os.path.join(os.path.dirname(os.path.abspath(job_file)), "audio")
os.makedirs(out, exist_ok=True)
RESPELL, VARIANTS, SAME = job["respell"], job["variants"], job["same"]


def spoken(text):
    for shown, said in RESPELL.items():
        text = re.sub(rf"(?<!\w){re.escape(shown)}(?!\w)", said, text)
    return text


def norm(word):
    w = re.sub(r"[^\w]", "", word.lower())
    return SAME.get(w, w)


def candidates(text):
    """Every spelling to render for one chunk: the normal one several times, plus alternatives."""
    base = spoken(text)
    todo = [base] * job["takes"]
    for word, alts in VARIANTS.items():
        if word in base:
            for alt in alts:
                todo += [base.replace(word, alt)]
    seen, paths = {}, []
    for s in todo:
        k = seen[s] = seen.get(s, -1) + 1
        key = hashlib.sha1(f"{job['voice']}|{s}".encode("utf-8")).hexdigest()[:16]
        paths.append((s, os.path.join(out, f"take_{key}_{k}.wav")))
    return paths


if mode == "gen":
    from vieneu import Vieneu
    tts = Vieneu()
    voices = [v for _, v in tts.list_preset_voices()]
    if job["voice"] not in voices:
        sys.exit(f"Voice '{job['voice']}' not found. Available: {', '.join(voices)}")
    for n, chunks in enumerate(job["scenes"]):
        for text in chunks:
            for said, path in candidates(text):
                if not os.path.exists(path):
                    tts.save(tts.infer(said, voice=job["voice"]), path)
        print("voiced scene", n, flush=True)
    sys.exit(0)

import numpy as np

use_asr = "--no-asr" not in sys.argv
model = None
if use_asr:
    from faster_whisper import WhisperModel
    for attempt in range(8):  # loading needs ~2 GB and can fail while the PC is busy
        try:
            model = WhisperModel(job["asr_model"], device="cpu", compute_type="int8", local_files_only=True, cpu_threads=2)
            break
        except RuntimeError as e:
            if attempt == 7:
                sys.exit(f"Speech recogniser could not load: {e}")
            print("recogniser: low memory, retrying...", flush=True)
            time.sleep(30)

TRIM = ("silenceremove=start_periods=1:start_threshold=-45dB:stop_periods=-1:stop_threshold=-45dB:"
        f"stop_duration=0.22:stop_silence=0.16,atempo={job['tempo']}")
RAW = ["-f", "f32le", "-ac", "1", "-ar", "48000"]


def ff(args, data=None):
    return subprocess.run(["ffmpeg", "-v", "error", "-y", *args], input=data, check=True, capture_output=True).stdout


def recognise(path, pcm):
    cache = path[:-4] + ".heard.json"
    if os.path.exists(cache):
        return json.load(open(cache, encoding="utf-8"))
    low = np.frombuffer(ff([*RAW, "-i", "-", "-f", "f32le", "-ar", "16000", "-"], pcm), dtype=np.float32).copy()
    for attempt in range(6):
        try:
            segs, _ = model.transcribe(low, language="vi", word_timestamps=True, beam_size=5, condition_on_previous_text=False)
            heard = [[w.word, float(w.start)] for s in segs for w in s.words]
            break
        except RuntimeError:
            if attempt == 5:
                raise
            time.sleep(20)
    json.dump(heard, open(cache, "w", encoding="utf-8"), ensure_ascii=False)
    return heard


report = []
for n, chunks in enumerate(job["scenes"]):
    pcm_all, words, offset = [], [], 0.0
    for c, text in enumerate(chunks):
        said_tokens = spoken(text).split()
        target = [norm(t) for t in said_tokens]
        best = None
        for _, path in candidates(text):
            pcm = ff(["-i", path, "-af", TRIM, *RAW, "-"])
            audio = np.frombuffer(pcm, dtype=np.float32)
            heard = recognise(path, pcm) if model else []
            sm = difflib.SequenceMatcher(a=target, b=[norm(w) for w, _ in heard], autojunk=False)
            # runaway or garbled takes are much longer than the sentence needs
            score = sm.ratio() - max(0.0, len(audio) / 48000 / len(target) - 0.36)
            if best is None or score > best[0]:
                best = (score, audio, heard, sm)
            if not model:
                break
        score, audio, heard, sm = best
        if model:
            flag = "OK " if score >= 0.9 else "CHECK"
            report.append(f"{flag} scene {n}.{c} score {score:.2f}\n    wanted: {text}\n    heard : {''.join(w for w, _ in heard).strip()}")
            print(report[-1], flush=True)
        dur = len(audio) / 48000
        known = {}
        for a, b, size in sm.get_matching_blocks():
            for i in range(size):
                known[a + i] = heard[b + i][1]
        start = np.interp(range(len(said_tokens)), [-1, *sorted(known), len(said_tokens)],
                          [0.0, *[known[i] for i in sorted(known)], dur]).tolist()
        # back to on-screen words; a respelled phrase shares its time span
        shown = text.split()
        times, i, j = [], 0, 0
        while j < len(shown):
            for a, b in RESPELL.items():
                m, k = len(a.split()), len(b.split())
                if re.sub(r"[^\w ]", "", " ".join(shown[j:j + m])) == a:
                    end = start[i + k] if i + k < len(start) else dur
                    times += [start[i] + (end - start[i]) * q / m for q in range(m)]
                    i, j = i + k, j + m
                    break
            else:
                times.append(start[min(i, len(start) - 1)])
                i, j = i + 1, j + 1
        for q, w in enumerate(shown):
            end = times[q + 1] if q + 1 < len(times) else dur
            words.append({"w": w, "t": round(offset + times[q], 3), "d": round(max(0.05, end - times[q]), 3)})
        pcm_all += [audio, np.zeros(int(0.09 * 48000), dtype=np.float32)]
        offset += dur + 0.09
    ff([*RAW, "-i", "-", "-b:a", "192k", os.path.join(out, f"s{n}.mp3")], np.concatenate(pcm_all).astype(np.float32).tobytes())
    json.dump(words, open(os.path.join(out, f"s{n}.json"), "w", encoding="utf-8"), ensure_ascii=False)

open(os.path.join(os.path.dirname(out), "report.txt"), "w", encoding="utf-8").write(
    "\n".join(report) if report else "Narration was NOT checked by speech recognition.\n")
