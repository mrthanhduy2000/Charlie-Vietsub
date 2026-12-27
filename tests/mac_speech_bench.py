"""Local macOS benchmark. Pass the listener PID and optionally its port."""

import ctypes as c
import http.client
import json
import sys
import threading
import time

lib = c.CDLL("/usr/lib/libSystem.B.dylib")
scale = (c.c_uint * 2)()
lib.mach_timebase_info(scale)
pid = int(sys.argv[1])
port = int(sys.argv[2]) if len(sys.argv) > 2 else 8000
pids = {pid}
cpu = {}
peak = [0, 0]
clock = time.monotonic


def sample():
    mem = [0, 0]
    children = (c.c_int * 64)()
    count = lib.proc_listchildpids(pid, children, c.sizeof(children))
    if count > 0:
        pids.update(x for x in children if x)
    for p in pids.copy():
        r = (c.c_uint64 * 32)()
        if lib.proc_pid_rusage(p, 0, c.byref(r)) == 0:
            cpu[p] = (r[2] + r[3]) * scale[0] / scale[1] / 1e9
            for i in range(2):
                mem[i] += r[9 - i] / 1048576
    for i in range(2):
        peak[i] = max(peak[i], mem[i])
    return [round(x, 2) for x in mem]


def monitor():
    while True:
        sample()
        time.sleep(0.025)


def usage():
    sample()
    return sum(cpu.copy().values())


def idle(seconds):
    start = usage()
    time.sleep(seconds)
    print(
        "idle",
        sample(),
        "cpu%",
        round(100 * (usage() - start) / seconds, 3),
        flush=True,
    )


def request(label, n=1):
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=120)
    payload = dict(
        input=(
            "Hôm nay trời đẹp, chúng ta cùng đi dạo quanh hồ và nghe tiếng chim hót. "
            * n
        ).strip(),
        response_format="pcm",
        voice="Trúc Ly",
    )
    start = usage()
    t = clock()
    conn.request(
        "POST",
        "/v1/audio/speech",
        json.dumps(payload),
        {"Content-Type": "application/json"},
    )
    res = conn.getresponse()
    assert res.status == 200, res.read()
    data = res.read(2)
    first = clock() - t
    assert data
    if label != "abort":
        data += res.read()
        assert len(data) > 9600 and len(data) % 2 == 0 and any(data)
    res.close()
    conn.close()
    elapsed = clock() - t
    print(
        label,
        "ttfa_ms",
        round(first * 1000),
        "audio_s",
        round(len(data) / 96000, 3),
        "rtf",
        round(elapsed * 96000 / len(data), 3) if label != "abort" else "-",
        "cpu%",
        round((usage() - start) * 100 / elapsed),
        "mem",
        sample(),
        "peak",
        [round(x, 2) for x in peak],
        flush=True,
    )
    return data


if __name__ == "__main__":
    threading.Thread(target=monitor, daemon=True).start()
    idle(3)
    request("first")
    for i in range(5):
        request("warm")
    request("long", 10)
    request("abort", 10)
    request("recover")
    idle(5)
