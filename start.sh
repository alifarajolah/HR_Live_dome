#!/usr/bin/env bash
# اجرا در Git Bash:  ./start.sh
cd "$(dirname "$0")" || exit 1
url="http://127.0.0.1:${PORT:-3000}"
case "$(uname -s)" in
  MINGW*|MSYS*) (sleep 2; cmd //c start "$url") & ;;
esac
exec node server.js
