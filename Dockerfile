FROM node:22-alpine

WORKDIR /app

COPY package.json server.js gdrive-sync.js ./
COPY public ./public

ENV PORT=3456
ENV DATA_DIR=/app/data

RUN mkdir -p /app/data/uploads

VOLUME ["/app/data"]
EXPOSE 3456

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3456/api/health || exit 1

CMD ["node", "server.js"]
