#!/usr/bin/env bash
# 后端部署脚本（T-21）：构建镜像 → 本地起容器 → 健康检查。
# 前置：服务器已装 Docker；域名/证书/备案由运维侧完成（RT-24）。
# 必需环境变量：TOKEN_SECRET（≥16 字符）、TT_APPID、TT_APP_SECRET；本地联调可加 TT_LOGIN_MOCK=1。
set -euo pipefail

IMAGE="${IMAGE:-home-for-dinner-server:local}"
NAME="${NAME:-home-for-dinner-server}"
PORT="${PORT:-8787}"
DATA_DIR="${DATA_DIR:-$(pwd)/server-data}"
: "${TOKEN_SECRET:?必须设置 TOKEN_SECRET（≥16 字符）}"

mkdir -p "$DATA_DIR"
docker build -t "$IMAGE" "$(dirname "$0")"

docker rm -f "$NAME" >/dev/null 2>&1 || true
docker run -d --name "$NAME" \
  --restart unless-stopped \
  -p "${PORT}:8787" \
  -v "${DATA_DIR}:/data" \
  -e TOKEN_SECRET="$TOKEN_SECRET" \
  -e TT_APPID="${TT_APPID:-}" \
  -e TT_APP_SECRET="${TT_APP_SECRET:-}" \
  -e TT_LOGIN_MOCK="${TT_LOGIN_MOCK:-0}" \
  -e TRUST_PROXY="${TRUST_PROXY:-0}" \
  "$IMAGE"

for i in $(seq 1 20); do
  if curl -fsS "http://127.0.0.1:${PORT}/health" >/dev/null; then
    echo "[deploy] OK：http://127.0.0.1:${PORT}/health"
    exit 0
  fi
  sleep 1
done
echo "[deploy] FAIL：健康检查未通过，查看 docker logs ${NAME}" >&2
exit 1
