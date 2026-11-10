FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-fund --no-audit
COPY . .
EXPOSE 5173
# node_modules смонтирован анонимным volume (он переживает пересборку образа),
# поэтому зависимости обновляем при старте — volume всегда соответствует
# package.json (иначе Vite падает на «Failed to resolve import …»).
CMD ["sh", "-c", "npm install --no-fund --no-audit && npm run dev -- --host 0.0.0.0 --port 5173 --strictPort"]
