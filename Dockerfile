FROM node:26-alpine

RUN echo "os-refresh 2026-11-28" && apk upgrade --no-cache

WORKDIR /app

COPY package.json server.js ./
COPY index.html article.html admin.html ./
COPY assets ./assets

# مجلدات قابلة للكتابة لمستخدم التطبيق: صور مرفوعة وإعدادات إعلانات
RUN mkdir -p /app/uploads /app/data && chown -R node:node /app/uploads /app/data

ENV NODE_ENV=production
ENV PORT=3000

EXPOSE 3000

USER node

CMD ["node", "server.js"]
