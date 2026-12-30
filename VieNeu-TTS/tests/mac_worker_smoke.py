"""Run against a dedicated local test listener with idle=3, queue=4. Never use production."""

from concurrent.futures import ThreadPoolExecutor
import base64
import http.client
import io
import json
import subprocess
import sys
import time
import wave


def run(pid, port):
    assert port != 8000

    def children():
        return subprocess.run(
            ["pgrep", "-P", str(pid)], capture_output=True
        ).stdout.split()

    def request(path, body=None, mime="application/json", expected=200):
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=100)
        conn.request(
            "GET" if body is None else "POST", path, body, {"Content-Type": mime}
        )
        res = conn.getresponse()
        data = res.read()
        conn.close()
        assert res.status == expected, (res.status, data[:250])
        return data

    def speak(n=1, expected=200, **options):
        args = dict(
            input="Hôm nay trời đẹp, chúng ta cùng đi dạo quanh hồ và nghe tiếng chim hót. "
            * n
        )
        return request(
            "/v1/audio/speech", json.dumps({**args, **options}), expected=expected
        )

    def wait(predicate, seconds=10):
        deadline = time.monotonic() + seconds
        while not predicate():
            assert time.monotonic() < deadline
            time.sleep(0.1)

    wait(lambda: not children())
    for path in ["/health", "/v1/models", "/v1/voices", "/openapi.json"]:
        json.loads(request(path))
    speak(voice="MissingVoice", expected=400)
    assert not children()
    print("metadata and invalid request stayed cold", flush=True)
    with ThreadPoolExecutor(5) as pool:
        first = pool.submit(speak, 10)
        wait(lambda: json.loads(request("/health"))["active"] == 1)
        queued = [pool.submit(speak) for _ in range(4)]
        wait(lambda: json.loads(request("/health"))["waiting"] == 4)
        speak(expected=429)
        worker = children()
        time.sleep(4.3)
        assert worker and worker == children() and not first.done()
        for response in [first, *queued]:
            assert response.result().startswith(b"RIFF")
    print("long stream, four queued and overflow passed", flush=True)
    for rate in (8000, 16000, 24000, 48000):
        sse = speak(
            sample_rate=rate,
            stream_format="sse",
            response_format="pcm",
            voice="Minh Quân",
        )
        events = [json.loads(line[6:]) for line in sse.splitlines() if line]
        assert events[-1]["type"] == "speech.audio.done"
        pcm = b"".join(base64.b64decode(e["audio"]) for e in events[:-1])
        assert len(pcm) == 2 * events[-1]["usage"]["output_samples"] > 2000
    print("SSE, voice alias and resampling passed", flush=True)
    f = io.BytesIO()
    with wave.open(f, "wb") as w:
        w.setparams((1, 2, 48000, 0, "NONE", "NONE"))
        w.writeframes(pcm)
    form = (
        b'--abc\r\nContent-Disposition: form-data; name="name"\r\n\r\nTestLocal\r\n--abc\r\nContent-Disposition: form-data; name="file"; filename="ref.wav"\r\nContent-Type: audio/wav\r\n\r\n'
        + f.getvalue()
        + b"\r\n--abc--\r\n"
    )
    request("/v1/voices", form, "multipart/form-data; boundary=abc")
    wait(lambda: not children())
    assert b"TestLocal" in request("/v1/voices") and not children()
    assert len(speak(voice="TestLocal")) > 10000 and children() != worker
    wait(lambda: not children())
    print("clone, idle exit, restore, reload and second exit passed", flush=True)


if __name__ == "__main__":
    run(int(sys.argv[1]), int(sys.argv[2]))
