#!/bin/sh
# Mở app trên Mac và Linux. Biểu tượng "App mua hàng" gọi file này với chữ "an": lỗi hiện thành hộp thoại vì không có cửa sổ lệnh.
noi() { printf '%s\n' "$*"; }
bao_loi() {
  noi "$1" >&2
  # Trên Mac, biểu tượng app tự hiện chữ lỗi này.
  if [ "$che_do" = an ] && [ "$(uname -s)" = Linux ]; then
    if command -v zenity >/dev/null 2>&1; then zenity --error --no-markup --width=480 --title='App mua hàng' --text="$1"
    elif command -v kdialog >/dev/null 2>&1; then kdialog --title 'App mua hàng' --error "$1"
    elif command -v notify-send >/dev/null 2>&1; then notify-send 'App mua hàng' "$1"
    fi 2>/dev/null
  fi
  exit 1
}
node_tot() { [ -x "$1/node" ] && "$1/node" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)' 2>/dev/null; }

chinh() {
  che_do="${1:-}"
  APP=$(cd "$(dirname "$0")" && pwd) || exit 1
  cd "$APP" || exit 1
  # Bấm từ biểu tượng thì PATH rất ngắn, nên tự thêm các chỗ hay có Node.js. Bản riêng của app đứng đầu.
  PATH="$APP-node/bin:$PATH:/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin"
  tim=''
  cu_ifs=$IFS; IFS=:
  for d in $PATH; do if node_tot "$d"; then tim="$d"; break; fi; done
  IFS=$cu_ifs
  [ -n "$tim" ] || bao_loi "Không thấy Node.js 22.13 trở lên. Hãy chạy lại file cài app (cai-dat.sh), hoặc cài bản LTS tại https://nodejs.org."
  PATH="$tim:$PATH"; export PATH
  if [ ! -e node_modules/exceljs/package.json ]; then
    noi "Lần đầu chạy: đang cài thư viện, cần mạng Internet..."
    npm ci --omit=dev --no-audit --no-fund --no-update-notifier --loglevel=error || bao_loi "Cài thư viện không thành công. Kiểm tra mạng rồi mở lại app."
  fi
  if [ "$che_do" = an ]; then
    loi=$(node launch.js hien 2>&1 >/dev/null) || bao_loi "${loi:-App không mở được. Xem data/khoi-dong.log trong $APP.}"
  else
    node launch.js hien
  fi
}
chinh "$@"
