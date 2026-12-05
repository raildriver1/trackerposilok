FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production

COPY package.json ./
COPY src ./src
COPY public ./public

# Браузерный режим (Ozon/WB) в этом образе недоступен.
# Для него используйте официальный образ Playwright:
#   FROM mcr.microsoft.com/playwright:v1.44.0-jammy
EXPOSE 8080

USER node
CMD ["node", "src/server.js"]
