#!/bin/bash
set -eu
unset CDPATH
cd -P -- "$(/usr/bin/dirname "$0")"
if [[ ! -f ./extension/manifest.json || ! -f ./install-mac.sh || -L ./install-mac.sh ]]; then
    echo "Hãy giải nén toàn bộ gói Charlie Vietsub trước khi cài."
    exit 1
fi
unset DPD_UNINSTALL
export DPD_SRC="$PWD"
exec /bin/bash "$DPD_SRC/install-mac.sh"
