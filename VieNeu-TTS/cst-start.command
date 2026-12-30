#!/bin/zsh
# Máy chủ giọng đọc VieNeu cho tiện ích "Dịch Phụ Đề & Lồng Tiếng AI".
# Chỉ mở trên máy này (127.0.0.1:8000), máy khác trong mạng không gọi được.
# Nhấp đúp để chạy; đóng cửa sổ Terminal (hoặc Ctrl+C) để tắt.
set -eu
ROOT="${0:A:h}"
cd "$ROOT"
DATA="${VIENEU_HOME:-$HOME/VieNeu-TTS}"
export PYTHONDONTWRITEBYTECODE=1 PYTHONPATH="$ROOT:$ROOT/src"
# Pinned model copy (tools/share/vieneu-model.json): never fetched, never in a cache that gets cleaned
export HF_HOME="$DATA/models/hf" HF_HUB_OFFLINE=1
export HOST=127.0.0.1 PORT=8000 VIENEU_BACKEND=onnx VIENEU_DEVICE=cpu VIENEU_PRECISION=fp32
# Cho tối đa 4 yêu cầu chờ (lồng tiếng + nghe thử + làm nóng giọng) thay vì báo bận ngay
export VIENEU_QUEUE=4 VIENEU_QUEUE_TIMEOUT=20 VIENEU_IDLE_SECONDS=60
echo "Đang khởi động VieNeu (lần đầu khoảng 20 đến 30 giây)..."
exec "$DATA/.venv/bin/python" -m apps.openai_speech
