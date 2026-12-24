# JobPilot AI Backend + Playwright Chromium Worker Image
FROM mcr.microsoft.com/playwright:v1.49.1-jammy

WORKDIR /app

COPY package.json package-lock.json ./
COPY server/package.json ./server/
COPY client/package.json ./client/

RUN npm ci --workspace=server --include-workspace-root=false

COPY server ./server
RUN npm run build --workspace=server

ENV NODE_ENV=production
ENV PLAYWRIGHT_HEADLESS=true
ENV ENABLE_MOCK_PORTAL=false
EXPOSE 4000

CMD ["node", "server/dist/index.js"]
