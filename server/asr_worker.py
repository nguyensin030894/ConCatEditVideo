# Nghe âm thanh (float32 mono 16 kHz) bằng faster-whisper, in ra JSON các từ kèm mốc thời gian.
import json
import os
import sys
from pathlib import Path

reply = sys.stdout
sys.stdout = sys.stderr  # thư viện in gì cũng không lẫn vào kết quả

# Windows: thư viện CUDA cài qua pip nằm trong site-packages/nvidia/*/bin.
for site in map(Path, sys.path):
    for folder in (site / "nvidia").glob("*/bin"):
        os.environ["PATH"] = str(folder) + os.pathsep + os.environ.get("PATH", "")
        os.add_dll_directory(str(folder))

import ctranslate2
import numpy as np
from faster_whisper import WhisperModel

MODEL = "mobiuslabsgmbh/faster-whisper-large-v3-turbo"
audio = np.fromfile(sys.argv[1], dtype=np.float32)


def listen(device, compute):
    model = WhisperModel(MODEL, device=device, compute_type=compute)
    segments, info = model.transcribe(
        audio, beam_size=5, vad_filter=True, vad_parameters={"min_silence_duration_ms": 300},
        word_timestamps=True, condition_on_previous_text=False,
    )
    words = []
    for segment in segments:
        first = len(words)
        for w in segment.words or []:
            text = w.word.strip()
            if not text:
                continue
            # Mảnh không có dấu cách phía trước (dấu câu, "%"...) dính vào từ trước.
            if len(words) > first and not w.word.startswith(" "):
                words[-1][1] = float(w.end)
                words[-1][2] += text
            else:
                words.append([float(w.start), float(w.end), "".join(text.split()), 0])
        if len(words) > first:
            words[-1][3] = 1  # hết một câu
    return {"words": words, "language": info.language}


tries = [("cuda", "float16"), ("cuda", "int8_float16")] if ctranslate2.get_cuda_device_count() else []
for device, compute in tries + [("cpu", "int8")]:
    try:
        result = listen(device, compute)
        break
    except Exception as e:  # card đồ họa thiếu bộ nhớ hoặc thiếu thư viện: thử cách tiếp theo
        print(f"{device}/{compute}: {type(e).__name__}: {e}")
        if device == "cpu":
            raise
reply.write(json.dumps(result))
