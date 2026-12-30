#!/bin/bash
# Cài (hoặc cập nhật) tiện ích "Dịch Phụ Đề & Lồng Tiếng AI" và máy chủ giọng VieNeu trên macOS.
#   curl -fsSL https://raw.githubusercontent.com/mrthanhduy2000/Charlie-Vietsub/share/install-mac.sh | bash
# Chạy lại bất cứ lúc nào để cập nhật: cài đặt và khóa API trong trình duyệt được giữ nguyên.
# Gỡ bỏ:
#   curl -fsSL https://raw.githubusercontent.com/mrthanhduy2000/Charlie-Vietsub/share/install-mac.sh | bash -s -- --uninstall
#
# Must run on macOS's own /bin/bash 3.2. Overrides, for testing only: DPD_SRC (an unpacked share
# tree instead of the download), DPD_REF (a branch, tag or commit of the share repo to download
# instead of share: the install test sets the commit under test), DPD_EXT_DIR, DPD_VIENEU_DIR,
# DPD_NO_AUTOSTART=1, DPD_NO_DESKTOP=1, DPD_NO_OPEN=1. DPD_INTEL_VOICE=1 tries the voice on an Intel Mac.
set -euo pipefail

# The whole body is one function, called on the last line: under `curl | bash` the script is read
# from stdin, and a child that reads stdin would otherwise swallow the rest of it.
main() {
REPO="mrthanhduy2000/Charlie-Vietsub"
# The bundled Charlie runtime and its voice list are based on this upstream revision.
VIENEU_COMMIT="d350c63fceb0792d7b2db9a51d61cc040b1f8efa"
EXT_DIR="${DPD_EXT_DIR:-$HOME/DichPhuDe}"
VN_DIR="${DPD_VIENEU_DIR:-$HOME/VieNeu-TTS}"
PORT=8000                                   # the extension calls 127.0.0.1:8000 (cost-policy.js)
MARK=".dichphude-vieneu"
LABEL="com.damduy.vieneu"                   # tools/vieneu-autostart.command
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
UPD_LABEL="com.damduy.dichphude.update"     # the background updater (tools/dichphude-update.py)
UPD_PLIST="$HOME/Library/LaunchAgents/$UPD_LABEL.plist"
UPD="$HOME/Desktop/Cập nhật Dịch Phụ Đề.command"
# The pinned voice model lives inside the VieNeu folder; the start scripts read it offline only
# while this marker is there and every file it lists is whole (tools/vieneu-pin.py writes it once
# every file is checked)
PIN_MARK="models/hf/.pinned-ok"

say() { printf '\n==> %s\n' "$*"; }
die() { printf '\nLỖI: %s\n' "$*" >&2; exit 1; }
# Never accept an override pointing to a root, home or shared user folder.
check_target() {
    local p="$1" parent
    case "$p/" in
        /*/../*|/*/./*|*//*|/System/*|/usr/*|/Library/*|/etc/*) die "Đường dẫn cài đặt không an toàn: $p" ;;
        /*/*/*) ;;
        *) die "Cần đường dẫn tuyệt đối đến thư mục cài đặt riêng: $p" ;;
    esac
    case "$p" in
        "$HOME"|"$HOME"/Desktop|"$HOME"/Documents|"$HOME"/Downloads|"$HOME"/Library|"$HOME"/Applications) die "Hãy chọn thư mục con riêng." ;;
    esac
    [[ "$HOME/" != "$p/"* ]] || die "Giữ nguyên thư mục cá nhân: $p"
    parent="$p"
    while [[ -n "$parent" && "$parent" != /tmp && "$parent" != /var ]]; do
        [[ ! -L "$parent" ]] || die "Không thể cài qua liên kết: $parent"
        parent="${parent%/*}"
    done
}
is_extension() {
    local dir="$1" f name
    [[ -d "$dir" && ! -L "$dir" && ! -e "$dir/.git" && ! -L "$dir/.git" && ! -L "$dir/tools" ]] || return 1
    for f in manifest.json background.js popup.html tools/dichphude-update.py tools/vieneu-pin.py tools/huong-dan-cai-dat.html; do
        [[ -f "$dir/$f" && ! -L "$dir/$f" ]] || return 1
    done
    name="$(plutil -extract name raw -o - "$dir/manifest.json" 2>/dev/null)" || return 1
    [[ "$name" == 'Charlie Vietsub' || "$name" == 'Vietnamese Subtitle Translator (Coursera + YouTube)' ]] &&
        [[ "$(plutil -extract background.service_worker raw -o - "$dir/manifest.json" 2>/dev/null)" == background.js ]]
}
is_managed_voice() {
    local f
    [[ ! -e "$VN_DIR/.git" && ! -L "$VN_DIR/.git" && -f "$VN_DIR/$MARK" && ! -L "$VN_DIR/$MARK" && "$(cat "$VN_DIR/$MARK")" == "$VIENEU_COMMIT" ]] || return 1
    [[ -f "$VN_DIR/apps/openai_speech.py" && -f "$VN_DIR/pyproject.toml" ]] || return 1
    for f in .venv models models/hf apps src cst-start.command server.log dichphude-update.py .dichphude-ext; do
        [[ ! -L "$VN_DIR/$f" ]] || return 1
    done
    if [[ -f "$VN_DIR/.dichphude-ext" ]]; then
        local linked
        linked="$(cat "$VN_DIR/.dichphude-ext")"
        [[ "$linked" == "$EXT_DIR" || "$linked" -ef "$EXT_DIR" ]] || return 1
    fi
}
own_shortcut() {
    [[ -f "$UPD" && ! -L "$UPD" ]] &&
        grep -qE 'raw\.githubusercontent\.com/mrthanhduy2000/(Charlie-Vietsub|vietnamese-subtitle-translator)/(share|main)/install-mac\.sh' "$UPD"
}
check_zip() {
    zipinfo -1 "$1" | awk '
        /[^a-zA-Z0-9_.\/-]|^\/|\/\/|(^|\/)\.\.?($|\/)/ || seen[tolower($0)]++ {exit 1}
    ' || die "Tệp nén có đường dẫn không hợp lệ hoặc trùng nhau."
    zipinfo -l "$1" | awk '/^l/ {exit 1}' || die "Tệp nén chứa liên kết không hợp lệ."
}
# Restore the previous code if dependency setup or server startup fails.
finish_install() {
    local result=$?
    trap - EXIT
    if [[ -n "$STAGE" ]]; then
        if [[ "$result" != 0 && -d "$STAGE/prior" ]]; then
            if [[ -d "$EXT_DIR" ]]; then mv "$EXT_DIR" "$STAGE/failed" || exit 1; fi
            mv "$STAGE/prior" "$EXT_DIR" || exit 1
        fi
        rm -rf "$STAGE"
    fi
    rm -rf "$TMP"
    exit "$result"
}
# VieNeu answers /health with its sample rate; anything else on the port is another program
is_vieneu() { curl -s -m 3 "http://127.0.0.1:$PORT/health" 2>/dev/null | grep -q '"sample_rate"'; }
# The service label is shared with a VieNeu set up by hand (the author's own machine): touch the
# service only when it runs this installer's VieNeu. Learned the hard way: a test uninstall took
# down the author's own voice server.
service_is_ours() { grep -qF "$VN_DIR/.venv/bin/python" "$PLIST" 2>/dev/null; }
updater_is_ours() { grep -qF "$VN_DIR/dichphude-update.py" "$UPD_PLIST" 2>/dev/null; }
# The background updater's LaunchAgent. Under the install test (DPD_REF set) it carries DPD_REF, so
# the updater it starts reads the commit under test, as the installer did; without it, no
# EnvironmentVariables at all (a friend's plist is unchanged).
updater_plist() {
    local env=""
    if [[ -n "${DPD_REF:-}" ]]; then
        env="    <key>EnvironmentVariables</key><dict><key>DPD_REF</key><string>$DPD_REF</string></dict>
"
    fi
    cat <<PLISTEOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key><string>$UPD_LABEL</string>
    <key>ProgramArguments</key>
    <array>
        <string>$VN_DIR/.venv/bin/python</string>
        <string>$VN_DIR/dichphude-update.py</string>
    </array>
    <key>WorkingDirectory</key><string>$VN_DIR</string>
${env}    <key>RunAtLoad</key><true/>
    <key>StartInterval</key><integer>1800</integer>
    <key>ProcessType</key><string>Background</string>
    <key>StandardOutPath</key><string>/dev/null</string>
    <key>StandardErrorPath</key><string>/dev/null</string>
</dict>
</plist>
PLISTEOF
}

# The browser that shows the guide page: the default one when it is Chromium-based, else the first
# Chromium browser installed. Safari and Firefox cannot run the extension (the page says so).
CHROMIUM_IDS="com.google.Chrome com.coccoc.Coccoc com.microsoft.edgemac com.brave.Browser company.thebrowser.Browser com.operasoftware.Opera com.vivaldi.Vivaldi org.chromium.Chromium"
# The https handler's bundle id, lower case, from LaunchServices (no python: on a fresh Mac it is a
# stub that asks to install the developer tools)
default_browser() {
    defaults read com.apple.LaunchServices/com.apple.launchservices.secure LSHandlers 2>/dev/null | awk '
        /^[[:space:]]*},?[[:space:]]*$/ { role = "" }
        /LSHandlerRoleAll = / { r = $0; sub(/.*= *"?/, "", r); sub(/"?;.*/, "", r); role = r }
        /LSHandlerURLScheme = https;/ { print tolower(role); exit }'
}
open_in_chromium() {
    local want id
    want="$(default_browser || true)"
    for id in $CHROMIUM_IDS; do
        if [[ "$(printf '%s' "$id" | tr '[:upper:]' '[:lower:]')" == "$want" ]] && open -b "$id" "$1" 2>/dev/null; then return 0; fi
    done
    for id in $CHROMIUM_IDS; do
        if open -b "$id" "$1" 2>/dev/null; then return 0; fi
    done
    return 1
}

[[ "$(uname -s)" == Darwin ]] || die "Tệp này dành cho macOS. Máy Windows dùng install-windows.ps1."

check_target "$EXT_DIR"
check_target "$VN_DIR"
[[ "$EXT_DIR/" != "$VN_DIR/"* && "$VN_DIR/" != "$EXT_DIR/"* && ! "$EXT_DIR" -ef "$VN_DIR" ]] || die "Thư mục tiện ích và giọng phải tách biệt."
[[ ! -L "$PLIST" && ! -L "$UPD_PLIST" ]] || die "Cấu hình tự khởi động là liên kết."

# ---- Uninstall ----
if [[ "${1:-}" == "--uninstall" ]]; then
    say "Đang gỡ Dịch Phụ Đề và VieNeu..."
    # Only a VieNeu this installer made: someone's own VieNeu (and its service) is left running
    if is_managed_voice; then
        if service_is_ours; then
            launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
            rm -f "$PLIST"
        fi
        if updater_is_ours; then
            launchctl bootout "gui/$(id -u)/$UPD_LABEL" 2>/dev/null || true
            rm -f "$UPD_PLIST"
        fi
        rm -rf "$VN_DIR"    # Only this managed copy, never the shared Hugging Face cache.
    elif [[ -d "$VN_DIR" ]]; then echo "  Giữ nguyên $VN_DIR (không do bộ cài này tạo)."; fi
    if is_extension "$EXT_DIR"; then rm -rf "$EXT_DIR"
    elif [[ -e "$EXT_DIR" ]]; then echo "  Giữ nguyên thư mục khác: $EXT_DIR"; fi
    if own_shortcut; then rm -f "$UPD"; fi
    echo
    echo " ĐÃ GỠ XONG. Còn một bước: ở trang Tiện ích của trình duyệt (chrome://extensions,"
    echo " Edge: edge://extensions), bấm \"Xóa\" trên thẻ \"Charlie Vietsub\"."
    return 0
fi

WITH_VOICE=1
PINNED=0
# `uname -m` says x86_64 in a Terminal running under Rosetta, even on an Apple chip; the chip itself
# answers hw.optional.arm64 (1 on M1 and later, absent on Intel)
APPLE_CHIP=0
if [[ "$(uname -m)" == arm64 || "$(sysctl -n hw.optional.arm64 2>/dev/null || true)" == 1 ]]; then APPLE_CHIP=1; fi
if [[ $APPLE_CHIP == 1 && "$(uname -m)" != arm64 ]]; then
    WITH_VOICE=0
    say "Máy Mac chip Apple nhưng Terminal đang chạy qua Rosetta (giả lập Intel), giọng sẽ chậm gấp nhiều lần. Chỉ cài phần dịch phụ đề. Muốn cài giọng: mở lại Terminal (Thông tin > bỏ chọn \"Mở bằng Rosetta\") rồi chạy lại lệnh này."
elif [[ $APPLE_CHIP == 0 ]]; then
    if [[ "${DPD_INTEL_VOICE:-}" == 1 ]]; then
        # Experimental: the voice runs on the CPU only (ONNX), so it needs a CPU fast enough to render
        # a second of speech in under a second. The extension measures that and says so when it is not
        # (dub-hardware.js); VieNeu's own Intel Mac support is checked by .github/workflows/intel-voice.yml
        say "Máy Mac chip Intel: cài thử giọng VieNeu (chạy bằng CPU, có thể chậm hơn thời gian thực). Nếu giọng trễ, tiện ích sẽ gợi ý tốc độ phát phù hợp."
    else
        WITH_VOICE=0
        say "Máy Mac chip Intel: giọng VieNeu chưa được hỗ trợ chính thức. Chỉ cài phần dịch phụ đề. Muốn thử giọng (chạy bằng CPU, có thể chậm): chạy lại lệnh cài với DPD_INTEL_VOICE=1 đặt trước chữ bash."
    fi
fi

TMP="$(mktemp -d "${TMPDIR:-/tmp}/dpd.XXXXXX")"
STAGE=""
trap finish_install EXIT

# 1. Source
if [[ -n "${DPD_SRC:-}" ]]; then
    SRC="$DPD_SRC"
else
    say "Đang tải bản mới nhất..."
    REF="${DPD_REF:-refs/heads/share}"
    curl -q -fsSL --retry 2 "https://codeload.github.com/$REPO/zip/$REF" -o "$TMP/share.zip"
    check_zip "$TMP/share.zip"
    ditto -x -k "$TMP/share.zip" "$TMP/share"
    SRC="$(find "$TMP/share" -mindepth 1 -maxdepth 1 -type d | head -1)"
fi
is_extension "$SRC/extension" || die "Gói tải về không có đủ tệp Charlie Vietsub."
[[ -z "$(find "$SRC/extension" -type l -print -quit)" ]] || die "Tiện ích chứa liên kết không hợp lệ."

PAYLOAD="$SRC/extension/tools"
if [[ -d "$SRC/vieneu/runtime-v2" ]]; then
    PAYLOAD="$SRC/vieneu/runtime-v2"
elif [[ -f "$SRC/vieneu/vieneu-runtime.zip" ]]; then
    PAYLOAD="$SRC/vieneu"
fi
[[ ! -L "$SRC/vieneu" && ! -L "$PAYLOAD" ]] || die "Thư mục gói giọng không hợp lệ."
# Validate the included runtime before modifying an existing installation. Its base
# revision can stay the same across Charlie releases, so always refresh the code.
if [[ $WITH_VOICE == 1 ]]; then
    if [[ -e "$VN_DIR" ]] && ! is_managed_voice; then
        die "Thư mục $VN_DIR đã có sẵn nhưng không do bộ cài này tạo. Bộ cài không ghi đè nó."
    fi
    if [[ -z "${DPD_NO_AUTOSTART:-}" && -f "$PLIST" ]] && ! service_is_ours; then
        die "Máy đã có một dịch vụ VieNeu khác ($PLIST). Bộ cài không ghi đè nó."
    fi
    RUNTIME="$PAYLOAD/vieneu-runtime.zip"
    SUM="$PAYLOAD/vieneu-runtime.sha256"
    [[ -f "$RUNTIME" && ! -L "$RUNTIME" && -f "$SUM" && ! -L "$SUM" ]] || die "Bộ cài thiếu gói giọng Charlie. Hãy tải lại bộ cài đầy đủ."
    EXPECTED="$(tr -d '\r\n' < "$SUM")"
    [[ "$EXPECTED" =~ ^[0-9a-f]{64}$ && "$(shasum -a 256 < "$RUNTIME" | awk '{print $1}')" == "$EXPECTED" ]] \
        || die "Gói giọng Charlie bị lỗi. Hãy tải lại bộ cài đầy đủ."
    # Never extract links, absolute paths, parent segments or files outside the runtime.
    check_zip "$RUNTIME"
    zipinfo -1 "$RUNTIME" | awk '
        /^(\.python-version|uv\.lock|pyproject\.toml|LICENSE|README_PYPI\.md|NOTICE)$/ {next}
        /^apps\/[A-Za-z0-9_]+\.py$/ {next}
        /^src\/([A-Za-z0-9_]+\/)+[A-Za-z0-9_]+\.py$/ {next}
        /^src\/vieneu\/assets\/voices_v3_turbo\.json$/ {next}
        $0 == "src/vieneu/_v3_turbo_engine/fp32_matrices.json" {next}
        $0 == "src/vieneu/_v3_turbo_engine/apple_arm64/_vieneu_shared.so" {next}
        {exit 1}
    ' || die "Gói giọng Charlie chứa đường dẫn không hợp lệ."
    ditto -x -k "$RUNTIME" "$TMP/runtime"
    while IFS= read -r f; do
        [[ ! -L "$VN_DIR/$f" ]] || die "Tệp giọng có liên kết ngoài thư mục cài."
    done < <(cd "$TMP/runtime" && find . -mindepth 1 -print)
    for f in .python-version pyproject.toml uv.lock LICENSE apps/openai_speech.py apps/idle_worker.py \
            src/vieneu/_v3_turbo_engine/onnx_runtime_lite.py src/vieneu/assets/voices_v3_turbo.json; do
        [[ -s "$TMP/runtime/$f" ]] || die "Bộ cài thiếu $f. Hãy tải lại bộ cài đầy đủ."
    done
fi
[[ ! -L "$EXT_DIR" && ! "$SRC/extension" -ef "$EXT_DIR" ]] || die "Chọn thư mục cài tiện ích riêng với thư mục nguồn."

# Stage the complete replacement beside its destination. Chrome keeps the same
# path, and a failed copy or setup never discards the previous extension.
UPDATE=0
if [[ -d "$EXT_DIR" ]] && [[ -n "$(ls -A "$EXT_DIR")" ]]; then
    is_extension "$EXT_DIR" || die "Thư mục $EXT_DIR có tệp khác. Bộ cài không ghi đè nó."
    UPDATE=1
fi
say "Đang chép tiện ích vào $EXT_DIR"
mkdir -p "$(dirname "$EXT_DIR")"
STAGE="$(mktemp -d "$(dirname "$EXT_DIR")/.charlie-stage.XXXXXX")"
cp -R "$SRC/extension" "$STAGE/current"
if [[ "$PAYLOAD" != "$SRC/extension/tools" ]]; then
    for f in vieneu-runtime.zip vieneu-runtime.sha256 vieneu-model.json; do
        [[ -f "$PAYLOAD/$f" && ! -L "$PAYLOAD/$f" ]] || die "Tệp giọng không hợp lệ."
        cp "$PAYLOAD/$f" "$STAGE/current/tools/$f"
    done
fi
chmod +x "$STAGE/current"/tools/*.command
if [[ -d "$EXT_DIR" ]]; then mv "$EXT_DIR" "$STAGE/prior"; fi
mv "$STAGE/current" "$EXT_DIR"
VERSION="$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$EXT_DIR/manifest.json" | head -1)"

# 3. VieNeu
if [[ $WITH_VOICE == 1 ]]; then
    if [[ -z "${DPD_NO_AUTOSTART:-}" ]] && ! is_vieneu; then
        OWNER="$(lsof -nP -iTCP:$PORT -sTCP:LISTEN 2>/dev/null | awk 'NR==2 {print $1}' || true)"
        if [[ -n "$OWNER" ]]; then
            die "Cổng $PORT đang bị chương trình khác dùng ($OWNER). Tiện ích cần cổng này cho VieNeu: tắt chương trình đó rồi chạy lại bộ cài."
        fi
    fi

    UV="$(type -P uv || true)"
    if [[ -z "$UV" && -x "$HOME/.local/bin/uv" ]]; then UV="$HOME/.local/bin/uv"; fi
    if [[ -z "$UV" ]]; then
        say "Đang cài uv (trình quản lý Python, không cần quyền quản trị)..."
        # Official uv 0.12.17 release artifacts. Check bytes before extraction,
        # run only this temporary binary and never edit the user's shell profile.
        if [[ $APPLE_CHIP == 1 ]]; then
            ARCH=aarch64
            UV_SUM=85f00cbdc6dd3e97eba4c31b4d014375a9fdfe8f570023b84e5102fc3456896b
        else
            ARCH=x86_64
            UV_SUM=8dcf05a8c809bb3c471d2b614788ba27a6e41298fc8c31ac84b5f4339fd468e5
        fi
        curl -q -fsSL --retry 2 "https://github.com/astral-sh/uv/releases/download/0.12.17/uv-$ARCH-apple-darwin.tar.gz" -o "$TMP/uv.tar.gz"
        [[ "$(shasum -a 256 < "$TMP/uv.tar.gz" | awk '{print $1}')" == "$UV_SUM" ]] || die "Gói uv sai mã kiểm tra."
        tar -xzf "$TMP/uv.tar.gz" -C "$TMP" "uv-$ARCH-apple-darwin/uv"
        UV="$TMP/uv-$ARCH-apple-darwin/uv"
    fi

    say "Đang cài VieNeu tối ưu từ gói Charlie Vietsub..."
    mkdir -p "$VN_DIR"
    cp -R "$TMP/runtime/." "$VN_DIR/"
    printf '%s' "$VIENEU_COMMIT" > "$VN_DIR/$MARK"

    say "Đang cài thư viện cho VieNeu (lần đầu vài phút)..."
    # onnxruntime 1.24 dropped its macOS x86_64 wheel (the intel-voice CI run: "only has wheels for ...
    # macosx_14_0_arm64"), and uv.lock pins 1.24, so an Intel Mac leaves it out of the sync and takes
    # the last release that still has a wheel
    if [[ $APPLE_CHIP == 1 ]]; then
        (cd "$VN_DIR" && "$UV" sync --frozen --quiet) || die "uv sync không thành công. Xem thông báo ở trên."
    else
        (cd "$VN_DIR" && "$UV" sync --frozen --quiet --no-install-package onnxruntime \
            && "$UV" pip install --quiet --python .venv/bin/python "onnxruntime<1.24") \
            || die "uv sync không thành công. Xem thông báo ở trên."
    fi

    # Only the stock online installer can keep running without a verified pin.
    # A full archive uses its own checked assets, even when the network is up.
    REQUIRE_PIN=0
    if [[ -d "$SRC/model-files" ]]; then
        REQUIRE_PIN=1
        export DPD_MODEL_NO_HF=1
    elif [[ -f "$EXT_DIR/tools/vieneu-model.json" ]]; then
        REQUIRE_PIN="$("$VN_DIR/.venv/bin/python" -IB -c 'import json,sys
pin=json.load(open(sys.argv[1],encoding="utf-8"))
print(int(bool(pin["release"].get("version")) or any(r.get("githubOnly") for r in pin["repos"])))' "$EXT_DIR/tools/vieneu-model.json")"
    fi
    if [[ -d "$SRC/model-files" && -z "${DPD_MODEL_URL:-}" ]]; then
        say "Đang kiểm tra và cài mô hình giọng có sẵn trong bộ cài..."
        DPD_MODEL_URL="$("$VN_DIR/.venv/bin/python" -c 'import pathlib,sys; print(pathlib.Path(sys.argv[1]).resolve().as_uri())' "$SRC/model-files")"
        export DPD_MODEL_URL
    else
        say "Đang tải mô hình giọng đã khóa phiên bản (lần đầu khoảng 600 MB, các lần sau chỉ kiểm tra)..."
    fi
    if ! "$VN_DIR/.venv/bin/python" "$EXT_DIR/tools/vieneu-pin.py" --install --vieneu "$VN_DIR" </dev/null; then
        if [[ $REQUIRE_PIN == 1 ]]; then
            die "Không cài được đúng mô hình giọng Charlie. Hãy kiểm tra bộ cài và dung lượng ổ đĩa rồi thử lại."
        elif [[ -f "$VN_DIR/$PIN_MARK" ]]; then
            say "CẢNH BÁO: chưa tải được bản mô hình giọng mới. Giọng vẫn dùng bản đã khóa trước đó; bộ tự cập nhật sẽ thử lại sau."
        else
            say "CẢNH BÁO: chưa tải được mô hình giọng. Giọng vẫn chạy: VieNeu tự tải mô hình từ Hugging Face khi khởi động, và bộ tự cập nhật sẽ thử lại sau."
        fi
    fi
    if [[ -f "$VN_DIR/$PIN_MARK" ]]; then PINNED=1; fi
    if [[ $REQUIRE_PIN == 1 && $PINNED != 1 ]]; then die "Thiếu xác nhận mô hình giọng Charlie."; fi

    cat > "$VN_DIR/cst-start.command" <<EOF
#!/bin/zsh
# Chạy tay máy chủ giọng VieNeu (khi chưa cài tự khởi động). Đóng cửa sổ này để tắt.
cd "\$(dirname "\$0")" || exit 1
export HOST=127.0.0.1 PORT=$PORT VIENEU_BACKEND=onnx VIENEU_DEVICE=cpu VIENEU_PRECISION=fp32
export VIENEU_QUEUE=4 VIENEU_QUEUE_TIMEOUT=20
if [[ "\$(uname -m)" == arm64 && -f apps/idle_worker.py ]]; then
    export VIENEU_LAZY=1 VIENEU_IDLE_SECONDS=60 VIENEU_ADAPTIVE=1 VIENEU_SINGLE_IDLE_SECONDS=15
fi
# The pinned model, offline, only behind its marker and only while every file it lists is there at
# its size (tools/vieneu-pin.py; the same check as the service plist). POSIX sh, zsh alike.
pinned_ok() { [ -f $PIN_MARK ] || return 1; cat $PIN_MARK | ( n=0; while read -r k a b; do case "\$k" in ref) [ "\$(cat "models/hf/\$b" 2>/dev/null)" = "\$a" ] || exit 1;; size) [ "\$(stat -f%z "models/hf/\$b" 2>/dev/null)" = "\$a" ] || exit 1; n=\$((n+1));; esac; done; [ "\$n" -gt 0 ] ); }
if pinned_ok; then
    export HF_HOME="\$PWD/models/hf" HF_HUB_OFFLINE=1
    echo "VieNeu model: pinned copy in models/hf, offline"
elif [ -f $PIN_MARK ]; then
    echo "VieNeu model: pinned copy incomplete, fetched from Hugging Face"
fi
exec .venv/bin/python -m apps.openai_speech
EOF
    chmod +x "$VN_DIR/cst-start.command"

    if [[ -z "${DPD_NO_AUTOSTART:-}" ]]; then
        if [[ -f "$PLIST" ]] && ! service_is_ours; then
            die "Máy đã có một dịch vụ VieNeu khác ($PLIST). Bộ cài không ghi đè nó."
        fi
        say "Đang bật VieNeu tự chạy mỗi khi đăng nhập..."
        VIENEU_DIR="$VN_DIR" "$EXT_DIR/tools/vieneu-autostart.command" </dev/null >/dev/null \
            || die "Không bật được tự khởi động. Thử khởi động lại máy rồi chạy lại bộ cài."
        if [[ $PINNED == 1 ]]; then
            say "Đang đợi VieNeu sẵn sàng..."
        else
            say "Đang đợi VieNeu sẵn sàng (VieNeu phải tự tải mô hình giọng, có thể tới 10 phút)..."
        fi
        ok=0
        for i in $(seq 1 900); do
            if is_vieneu; then ok=1; break; fi
            if (( i % 30 == 0 )); then printf '  ... %s giây\n' "$i"; fi
            sleep 1
        done
        if [[ $ok == 1 ]]; then
            say "VieNeu đã sẵn sàng."
        else
            tail -25 "$VN_DIR/server.log" 2>/dev/null || true
            die "VieNeu chưa phản hồi sau 15 phút. Nhật ký: $VN_DIR/server.log"
        fi

        # Updates by themselves: staged in the background, laid over the extension while no browser
        # that loaded it is open (it reads the folder at its next start). See tools/dichphude-update.py.
        printf '%s' "$EXT_DIR" > "$VN_DIR/.dichphude-ext"
        cp "$EXT_DIR/tools/dichphude-update.py" "$VN_DIR/dichphude-update.py"
        if [[ -f "$UPD_PLIST" ]] && ! updater_is_ours; then
            say "Bỏ qua tự cập nhật: máy đã có $UPD_PLIST của một bản cài khác."
        else
            mkdir -p "$HOME/Library/LaunchAgents"
            updater_plist > "$UPD_PLIST"
            launchctl bootout "gui/$(id -u)/$UPD_LABEL" 2>/dev/null || true
            sleep 1
            launchctl bootstrap "gui/$(id -u)" "$UPD_PLIST" 2>/dev/null \
                || say "Chưa bật được tự cập nhật (sẽ bật ở lần chạy lại bộ cài)."
        fi
    fi
fi

# 4. A desktop launcher that updates by running this installer again: only where nothing updates by
# itself (no VieNeu, so no updater). Elsewhere one left by an older install goes.
if [[ $WITH_VOICE == 1 ]]; then
    if own_shortcut; then rm -f "$UPD"; fi
elif [[ -z "${DPD_NO_DESKTOP:-}" && -d "$HOME/Desktop" && ! -L "$UPD" ]] && { [[ ! -e "$UPD" ]] || own_shortcut; }; then
    cat > "$UPD" <<EOF
#!/bin/bash
curl -fsSL https://raw.githubusercontent.com/$REPO/share/install-mac.sh | bash
echo
read -n 1 -s -r -p "Xong. Nhấn phím bất kỳ để đóng cửa sổ."
EOF
    chmod +x "$UPD"
fi

# 5. The browser: a first install opens the step-by-step page (tools/huong-dan-cai-dat.html)
GUIDE="$EXT_DIR/tools/huong-dan-cai-dat.html"
NO_CHROMIUM=0
if [[ -z "${DPD_NO_OPEN:-}" && $UPDATE == 0 ]]; then
    printf '%s' "$EXT_DIR" | pbcopy 2>/dev/null || true
    if ! open_in_chromium "$GUIDE"; then
        NO_CHROMIUM=1
        open "$GUIDE" 2>/dev/null || true
    fi
fi

echo
echo "=================================================================="
if [[ $UPDATE == 1 ]]; then
    echo " ĐÃ CẬP NHẬT lên bản $VERSION. Thoát hẳn trình duyệt rồi mở lại là dùng bản mới"
    echo " (hoặc bấm Tải lại trên thẻ \"Charlie Vietsub\" ở trang"
    echo " chrome://extensions). Đừng gỡ tiện ích rồi cài lại: sẽ mất cài đặt và khóa API."
else
    echo " ĐÃ CÀI bản $VERSION. Còn một bước làm bằng tay trong trình duyệt: làm theo"
    echo " trang hướng dẫn vừa mở (nếu chưa thấy, mở tệp này bằng Chrome, Cốc Cốc, Edge, Brave...):"
    echo "   $GUIDE"
    echo " Tóm tắt: chrome://extensions > bật Chế độ dành cho nhà phát triển >"
    echo " Tải tiện ích đã giải nén > chọn thư mục $EXT_DIR"
    if [[ $NO_CHROMIUM == 1 ]]; then
        echo " Máy chưa có trình duyệt nhân Chromium: cài Chrome (google.com/chrome) hoặc"
        echo " Cốc Cốc (coccoc.com) rồi mở tệp hướng dẫn ở trên bằng trình duyệt đó."
    fi
fi
if [[ $WITH_VOICE == 1 ]]; then
    echo " Giọng VieNeu tự chạy mỗi khi bật máy. Bản mới tự cài vào lần mở trình duyệt kế tiếp."
    if [[ $PINNED == 1 ]]; then
        echo " Mô hình giọng: bản đã khóa, kiểm từng tệp, chạy không cần mạng."
    else
        echo " Mô hình giọng: tạm tải từ Hugging Face khi chạy (bộ tự cập nhật sẽ thử khóa lại)."
    fi
else
    echo " Cập nhật về sau: nhấp đúp \"Cập nhật Dịch Phụ Đề\" trên màn hình chính."
fi
echo "=================================================================="
}

main "$@"
