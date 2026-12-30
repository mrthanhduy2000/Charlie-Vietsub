#!/bin/bash
# Optional Apple Silicon preference for an installer-owned base. No downloads.
set -eu
root="${DPD_VIENEU_DIR:-$HOME/VieNeu-TTS}"
flag="$root/.charlie-shared-prepack"
if [[ "$(uname -m)" != arm64 || "$(sw_vers -productVersion | cut -d. -f1)" -lt 14 ]]; then
    echo "Tùy chọn này dành cho Mac Apple Silicon chạy macOS 14 trở lên."
    exit 1
fi
if [[ -L "$root" || -e "$root/.git" || ! -f "$root/.dichphude-vieneu" || -L "$root/.dichphude-vieneu" ||
      ! -f "$root/.dichphude-ext" || -L "$root/.dichphude-ext" || -L "$flag" ||
      ( -e "$flag" && ! -f "$flag" ) ]]; then
    echo "Không tìm thấy dịch vụ giọng do bộ cài Charlie quản lý. Giữ nguyên cấu hình."
    exit 1
fi
echo "Charlie Vietsub • Thử nghiệm giảm RAM trên Apple Silicon"
echo "Chế độ này có thể làm thay đổi khoảng nghỉ hoặc tốc độ tạo câu dài."
if [[ -f "$flag" ]]; then echo "Hiện đang bật."; else echo "Hiện đang tắt."; fi
read -r -p "Nhập 1 để bật, 0 để tắt, hoặc Enter để giữ nguyên. " choice
case "$choice" in
    1) if [[ ! -f "$flag" ]]; then (umask 077; set -C; : > "$flag"); fi ;;
    0) rm -f -- "$flag" ;;
    *) exit 0 ;;
esac
echo "Đã lưu. Thay đổi có hiệu lực ở lần khởi động dịch vụ giọng tiếp theo, thường khi đăng nhập lại."
