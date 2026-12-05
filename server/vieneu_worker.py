# Đọc chữ bằng VieNeu-TTS. Nhận mỗi dòng một yêu cầu JSON, trả mỗi dòng một kết quả JSON.
# Giữ model trong bộ nhớ giữa các câu; máy chủ đóng đầu vào thì tự thoát.
import json
import sys

reply = sys.stdout
sys.stdout = sys.stderr  # thư viện in gì cũng không lẫn vào kết quả
sys.stdin.reconfigure(encoding="utf-8")

tts = None
for line in sys.stdin:
    job = json.loads(line)
    try:
        if tts is None:
            from vieneu import Vieneu
            tts = Vieneu()
        # "ref": file ghi âm mẫu để bắt chước giọng; không có thì dùng giọng dựng sẵn.
        who = {"ref_audio": job["ref"]} if job.get("ref") else {"voice": job["voice"]}
        tts.save(tts.infer(job["text"], **who), job["out"])
        result = {"id": job["id"]}
    except Exception as e:
        result = {"id": job["id"], "error": f"{type(e).__name__}: {e}"}
    reply.write(json.dumps(result) + "\n")
    reply.flush()
