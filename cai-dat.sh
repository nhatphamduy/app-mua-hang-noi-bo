#!/bin/sh
# Cài app mua hàng cho Mac và Linux. Mở Terminal, gõ "bash " (có dấu cách), kéo file này vào cửa sổ rồi bấm Enter.
# Chạy lại file này bất cứ lúc nào cũng được: phần đã có thì bỏ qua, dữ liệu giữ nguyên.
# Bản trên GitHub không có link danh sách chung. Bản có link do "node server.js make-setup" tạo: chỉ gửi trong công ty.
REPO='https://github.com/nhatphamduy/app-mua-hang-noi-bo'
LINK=''

noi() { printf '%s\n' "$*"; }
dung() { printf '\n%s\n' "$*" >&2; exit 1; }
hoi() {
  printf '%s ' "$1"
  if [ -t 0 ]; then read -r tra_loi || tra_loi=''; else { read -r tra_loi < /dev/tty; } 2>/dev/null || tra_loi=''; fi
}

# Node.js dùng được: từ 22.13 trở lên.
node_tot() { [ -x "$1/node" ] && "$1/node" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)' 2>/dev/null; }

tai() { # tai <địa chỉ> <file>
  if command -v curl >/dev/null 2>&1; then curl -fsSL --retry 2 -o "$2" "$1"
  elif command -v wget >/dev/null 2>&1; then wget -q -O "$2" "$1"
  else dung "Máy chưa có curl hoặc wget để tải file. Hãy cài một trong hai rồi chạy lại."; fi
}
ma_sha() { if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d ' ' -f 1; }

# Node.js riêng của app, đặt cạnh thư mục app: không cần quyền quản trị, không đụng tới Node.js khác trên máy.
tai_node() {
  case "$(uname -m)" in
    x86_64|amd64) chip=x64 ;;
    arm64|aarch64) chip=arm64 ;;
    *) dung "App chưa hỗ trợ loại chip $(uname -m)." ;;
  esac
  # Máy Mac chip Apple mở Terminal bằng Rosetta sẽ báo nhầm là chip Intel.
  if [ "$HE" = darwin ] && [ "$(sysctl -n hw.optional.arm64 2>/dev/null)" = 1 ]; then chip=arm64; fi
  tam=$(mktemp -d "$GOC/.tai-node.XXXXXX") || dung "Không tạo được thư mục tạm trong $GOC."
  # Máy cũ không chạy được bản 24 thì thử bản 22.
  for ban in 24 22; do
    noc="${NODE_DIST:-https://nodejs.org/dist}/latest-v$ban.x"
    tai "$noc/SHASUMS256.txt" "$tam/ma.txt" || continue
    ten=$(sed -n "s/^[0-9a-f]\{64\}  \(node-v[0-9.]*-$HE-$chip\.tar\.gz\)\$/\1/p" "$tam/ma.txt" | head -n 1)
    [ -n "$ten" ] || continue
    tai "$noc/$ten" "$tam/$ten" || continue
    [ "$(ma_sha "$tam/$ten")" = "$(grep -F "  $ten" "$tam/ma.txt" | cut -d ' ' -f 1)" ] || { noi "File Node.js tải về bị lỗi, thử lại."; continue; }
    mkdir "$tam/node-$ban" && tar -xzf "$tam/$ten" -C "$tam/node-$ban" --strip-components=1 || continue
    node_tot "$tam/node-$ban/bin" || continue
    noi "Node.js do file cài App mua hàng tải về. Gỡ app thì thư mục này được xóa theo." > "$tam/node-$ban/cua-app-mua-hang.txt"
    # Bản cũ hỏng hoặc quá cũ thì cất sang bên, không ghi đè.
    [ -e "$NODE_DIR" ] && mv "$NODE_DIR" "$tam/cu"
    mv "$tam/node-$ban" "$NODE_DIR" && break
  done
  [ -n "$tam" ] && rm -rf -- "$tam"
  node_tot "$NODE_DIR/bin" || dung "Chưa tải được Node.js. Kiểm tra mạng rồi chạy lại file này, hoặc tự cài bản LTS tại https://nodejs.org."
}

# Trên Mac, /usr/bin/git có sẵn chỉ là lời nhắc cài khi chưa có bộ công cụ của Apple.
co_git() {
  g=$(command -v git) || return 1
  [ "$HE" = darwin ] && [ "$g" = /usr/bin/git ] && { xcode-select -p >/dev/null 2>&1 || return 1; }
  git --version >/dev/null 2>&1
}
cai_git() {
  if [ "$HE" = darwin ]; then
    noi "Máy chưa có Git. Mac sẽ hiện cửa sổ của Apple để cài bộ công cụ có Git (cần mạng, có thể lâu)."
    hoi "Bấm Enter để mở cửa sổ đó, hoặc gõ k để dừng:"
    case "$tra_loi" in k*|K*) dung "Đã dừng, chưa cài gì thêm." ;; esac
    xcode-select --install 2>/dev/null
    until co_git; do
      hoi "Bấm Install ở cửa sổ đó, chờ cài xong rồi bấm Enter ở đây (gõ k để dừng):"
      case "$tra_loi" in k*|K*) dung "Đã dừng. Cài xong Git thì chạy lại file này." ;; esac
      [ -t 0 ] || [ -r /dev/tty ] || break
    done
  else
    if command -v apt-get >/dev/null 2>&1; then lenh='apt-get install -y git'
    elif command -v dnf >/dev/null 2>&1; then lenh='dnf install -y git'
    elif command -v zypper >/dev/null 2>&1; then lenh='zypper --non-interactive install git'
    elif command -v pacman >/dev/null 2>&1; then lenh='pacman -S --noconfirm git'
    else dung "Máy chưa có Git. Hãy cài Git bằng trình quản lý gói của máy rồi chạy lại file này."; fi
    [ "$(id -u)" = 0 ] || lenh="sudo $lenh"
    noi "Máy chưa có Git. Cần quyền quản trị để cài, bằng lệnh: $lenh"
    hoi "Chạy lệnh này? Gõ c rồi Enter để đồng ý:"
    case "$tra_loi" in c*|C*) ;; *) dung "Chưa cài gì thêm. Tự cài Git rồi chạy lại file này cũng được." ;; esac
    $lenh || case "$lenh" in *apt-get*) ${lenh%%apt-get*}apt-get update && $lenh ;; esac
  fi
  co_git || dung "Chưa cài được Git. Cài xong thì chạy lại file này."
}

loi_tat_mac() {
  noi_dat="$HOME/Applications"
  bieu_tuong="$noi_dat/App mua hang.app"
  mkdir -p "$noi_dat" || return 1
  duong_dan=$(printf '%s' "$APP_DIR/mo-app.sh" | sed 's/[\\"]/\\&/g')
  # osacompile có sẵn trên Mac. Lỗi lúc mở app hiện thành hộp thoại.
  osacompile -o "$bieu_tuong" -e "do shell script \"/bin/sh \" & quoted form of \"$duong_dan\" & \" an\"" || return 1
  printf '%s\n' "$bieu_tuong" > "$APP_DIR/loi-tat.txt"
}
loi_tat_linux() {
  noi_dat="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
  mkdir -p "$noi_dat" || return 1
  f="$noi_dat/app-mua-hang.desktop"
  duong_dan=$(printf '%s' "$APP_DIR/mo-app.sh" | sed 's/[\\"`$]/\\\\&/g; s/%/%%/g')
  printf '%s\n' '[Desktop Entry]' 'Type=Application' 'Name=App mua hàng' 'Comment=Lập phiếu đề nghị mua hàng' \
    "Exec=sh \"$duong_dan\" an" "Icon=$APP_DIR/public/assets/logo.png" 'Terminal=false' 'Categories=Office;' > "$f" || return 1
  printf '%s\n' "$f" > "$APP_DIR/loi-tat.txt"
  man_hinh=$(xdg-user-dir DESKTOP 2>/dev/null)
  if [ -n "$man_hinh" ] && [ -d "$man_hinh" ] && [ "$man_hinh" != "$HOME" ]; then
    cp "$f" "$man_hinh/app-mua-hang.desktop" && chmod +x "$man_hinh/app-mua-hang.desktop" && printf '%s\n' "$man_hinh/app-mua-hang.desktop" >> "$APP_DIR/loi-tat.txt"
    gio set "$man_hinh/app-mua-hang.desktop" metadata::trusted true 2>/dev/null
  fi
  return 0
}

chinh() {
  [ -z "${SUDO_USER:-}" ] || dung "Đừng chạy bằng sudo: app cài riêng cho tài khoản của bạn. Hãy chạy lại, bỏ chữ sudo."
  case "$(uname -s)" in
    Darwin) HE=darwin; mac_dinh="$HOME/Library/Application Support/app-mua-hang" ;;
    Linux) HE=linux; mac_dinh="${XDG_DATA_HOME:-$HOME/.local/share}/app-mua-hang" ;;
    *) dung "File này dành cho Mac và Linux. Trên Windows hãy dùng cai-dat.bat." ;;
  esac
  APP_DIR="${APP_DIR:-$mac_dinh}"
  GOC=$(dirname "$APP_DIR")
  NODE_DIR="$APP_DIR-node"
  mkdir -p "$GOC" || dung "Không tạo được thư mục $GOC."

  noi "Cài App mua hàng vào: $APP_DIR"
  # Chỉ nhận Node.js ở chỗ quen thuộc: bấm biểu tượng thì máy không thấy bản cài bằng nvm hay đường dẫn riêng.
  thu_muc_node=''
  for d in "$NODE_DIR/bin" /usr/local/bin /opt/homebrew/bin /usr/bin; do
    if node_tot "$d" && [ -e "$d/npm" ]; then thu_muc_node="$d"; break; fi
  done
  if [ -z "$thu_muc_node" ]; then
    noi "[1/4] Đang tải Node.js riêng cho app, khoảng 50 MB..."
    tai_node
    thu_muc_node="$NODE_DIR/bin"
  fi
  PATH="$thu_muc_node:$PATH"; export PATH

  if ! co_git; then noi "[2/4] Đang cài Git..."; cai_git; fi

  if [ ! -e "$APP_DIR/.git" ]; then
    [ -z "$(ls -A "$APP_DIR" 2>/dev/null)" ] || dung "Thư mục $APP_DIR đã có thứ khác bên trong. Hãy đổi tên thư mục đó rồi chạy lại."
    noi "[3/4] Đang tải app..."
    GIT_TERMINAL_PROMPT=0 git clone --quiet --branch main "$REPO" "$APP_DIR" || dung "Tải app không thành công. Kiểm tra mạng rồi chạy lại file này."
    da_co=''
  else
    da_co=1
    noi "[3/4] Máy đã có app: lấy bản mới, dữ liệu giữ nguyên..."
    if ! GIT_TERMINAL_PROMPT=0 git -C "$APP_DIR" pull --quiet --ff-only; then
      [ -e "$APP_DIR/mo-app.sh" ] || dung "Không cập nhật được app cũ trong $APP_DIR."
      noi "Chưa lấy được bản mới, dùng tiếp bản đang có."
    fi
  fi
  cd "$APP_DIR" || exit 1
  # App đang chạy thì tắt để mở lại bằng bản mới và nhận link danh sách chung. Bản cũ chưa có lệnh này thì thôi.
  if [ -n "$da_co" ] && grep -q "tat: async" lib/uninstall.js 2>/dev/null; then node lib/uninstall.js tat < /dev/null || exit 1; fi
  if [ ! -e node_modules/exceljs/package.json ]; then
    noi "[4/4] Đang cài thư viện..."
    npm ci --omit=dev --no-audit --no-fund --no-update-notifier --loglevel=error || dung "Cài thư viện không thành công. Kiểm tra mạng rồi chạy lại file này."
  fi
  if [ -n "$LINK" ]; then (umask 077; printf '%s\n' "$LINK" > ket-noi.txt) || dung "Không ghi được link danh sách chung."; fi
  # Lần gỡ trước có giữ dữ liệu thì hỏi để dùng tiếp.
  if [ -e lib/uninstall.js ]; then
    if [ ! -t 0 ] && (: < /dev/tty) 2>/dev/null; then node lib/uninstall.js nhan-lai < /dev/tty; else node lib/uninstall.js nhan-lai; fi
  fi

  noi ""
  if [ "$HE" = darwin ]; then
    if loi_tat_mac; then noi 'Xong. Lần sau mở "App mua hang" trong thư mục Applications của bạn, hoặc tìm bằng Spotlight.'
    else noi "Xong, nhưng chưa tạo được biểu tượng. Lần sau mở app bằng lệnh: sh \"$APP_DIR/mo-app.sh\""; fi
  elif loi_tat_linux; then noi 'Xong. Lần sau mở "App mua hàng" trong danh sách ứng dụng.'
  else noi "Xong, nhưng chưa tạo được biểu tượng. Lần sau mở app bằng lệnh: sh \"$APP_DIR/mo-app.sh\""; fi
  if [ -n "$LINK" ] || grep -q '^[[:space:]]*https://.*/exec?' link-chung.txt 2>/dev/null; then noi "Lần đầu cần mạng khoảng 7 phút để nhận danh sách thiết bị, sau đó tải lại trang."
  elif [ ! -e ket-noi.txt ]; then noi "Muốn dùng danh sách thiết bị chung thì chạy file cài tải từ máy đã nối, hoặc dán link kết nối trong Cài đặt > Danh sách chung."; fi
  noi "Muốn gỡ app: bash \"$APP_DIR/go-app.sh\""
  [ -n "${KHONG_MO:-}" ] || sh "$APP_DIR/mo-app.sh"
}
chinh "$@"
