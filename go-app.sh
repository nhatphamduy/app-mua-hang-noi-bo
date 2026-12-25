#!/bin/sh
# Gỡ app trên Mac và Linux. App hỏi trước khi xóa, và mặc định giữ lại dữ liệu.
node_tot() { [ -x "$1/node" ] && "$1/node" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)' 2>/dev/null; }

chinh() {
  APP=$(cd "$(dirname "$0")" && pwd) || exit 1
  # Đứng ngoài thư mục app để xóa được nó.
  cd "$HOME" || cd /
  PATH="$APP-node/bin:$PATH:/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin"; export PATH
  cu_ifs=$IFS; IFS=:
  for d in $PATH; do if node_tot "$d"; then IFS=$cu_ifs; exec "$d/node" "$APP/lib/uninstall.js"; fi; done
  IFS=$cu_ifs
  printf '%s\n' "Không thấy Node.js nên không gỡ tự động được, chưa xóa gì." "Tự gỡ: chép thư mục $APP/data ra chỗ khác để giữ dữ liệu, rồi xóa thư mục $APP." >&2
  exit 1
}
chinh "$@"
