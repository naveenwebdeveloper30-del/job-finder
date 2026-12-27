# JobPilot AI Backend + Playwright Chromium Worker Image
# Keep this image version aligned with server/package-lock.json (playwright 1.66.1).
FROM mcr.microsoft.com/playwright:v1.66.1-noble

WORKDIR /app

COPY package.json package-lock.json ./
COPY server/package.json ./server/
COPY client/package.json ./client/

RUN npm ci --workspace=server --include-workspace-root=false

COPY server ./server
RUN npm run build --workspace=server

# Fail the image build, rather than a user's live session, if Chromium is missing
# or incompatible with the installed Playwright package.
RUN node --input-type=module -e "import('playwright').then(async ({ chromium }) => { const browser = await chromium.launch({ headless: true }); await browser.close(); }).catch((error) => { console.error(error); process.exit(1); })"

ENV NODE_ENV=production
ENV PLAYWRIGHT_HEADLESS=true
ENV ENABLE_MOCK_PORTAL=false
EXPOSE 4000

CMD ["node", "server/dist/index.js"]
