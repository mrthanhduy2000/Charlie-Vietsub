"""Local-only speech audit using an installed VieNeu app, without an HTTP listener."""
import asyncio
import base64
import fcntl
import json
import logging
import os
import sys
from pathlib import Path

# The OS releases this lock even after a crash. Acquire before loading ONNX.
lock_file = Path(__file__).resolve().parents[1] / "tests" / "harness" / "lab-data" / "vieneu-writer.lock"
writer_lock = lock_file.open("a")
try:
    fcntl.flock(writer_lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
except BlockingIOError:
    sys.exit("A local VieNeu audit is already running.")

out = sys.stdout
sys.stdout = sys.stderr
root = Path(os.environ.get("VIENEU_HOME", Path.home() / "VieNeu-TTS")).resolve()
os.environ.update(HF_HOME=str(root / "models" / "hf"), HF_HUB_OFFLINE="1", VIENEU_BACKEND="onnx",
                  VIENEU_DEVICE="cpu", VIENEU_PRECISION="fp32", VIENEU_MAX_STREAMS="1",
                  VIENEU_QUEUE="4", VIENEU_QUEUE_TIMEOUT="20", VIENEU_LAZY="0")
source = Path(__file__).resolve().parents[1] / "VieNeu-TTS"
sys.path[:0] = [str(source), str(source / "src")]
import httpx
from apps.openai_speech import app

def send(data):
    print(json.dumps(data, separators=(",", ":")), file=out, flush=True)

async def main():
    logging.disable(logging.INFO)
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://127.0.0.1") as client:
            send({"ready": True})
            for line in sys.stdin:
                try:
                    msg = json.loads(line)
                    route = msg["route"]
                    if route in ("/v1/models", "/health"):
                        response = await client.get(route)
                    elif route == "/v1/audio/speech":
                        response = await client.post(route, json=msg["body"])
                    else:
                        raise ValueError("unsupported request")
                    send({"status": response.status_code, "data": base64.b64encode(response.content).decode("ascii")})
                except Exception as error:
                    send({"error": type(error).__name__})

if __name__ == "__main__":
    asyncio.run(main())
