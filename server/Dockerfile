# 自建后端镜像（T-21）：无第三方依赖，单文件 Node 服务 + SQLite 卷
FROM node:22-alpine

ENV NODE_ENV=production \
    PORT=8787 \
    DB_PATH=/data/home-for-dinner.sqlite

WORKDIR /app
COPY src ./src

RUN mkdir -p /data && chown -R node:node /app /data
USER node
VOLUME ["/data"]
EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD wget -qO- "http://127.0.0.1:${PORT}/health" >/dev/null || exit 1

CMD ["node", "src/index.mjs"]
