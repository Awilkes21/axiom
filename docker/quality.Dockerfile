FROM node:24-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/package*.json ./frontend/
RUN npm ci --prefix frontend --no-audit --no-fund
COPY . .
CMD ["sh", "-ec", "node_modules/.bin/eslint backend/src backend/integration backend/demo frontend/src frontend/tests websocket/src websocket/test websocket/integration && frontend/node_modules/.bin/tsc --noEmit --incremental false -p frontend/tsconfig.json && node --test frontend/tests/*.test.mjs"]
