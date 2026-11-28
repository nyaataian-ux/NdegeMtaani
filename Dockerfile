# Multi-stage Dockerfile for Google Cloud Run deployment (Node 22 native TypeScript execution)
FROM node:22-slim AS builder
WORKDIR /app

COPY package.json ./
RUN npm install --no-audit --no-fund

COPY . .
RUN npm run build

FROM node:22-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080
ENV MPESA_CALLBACK_URL=https://bet-mtaani.ai.studio/api/payments/callback

COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server.ts ./server.ts
COPY --from=builder /app/server ./server
COPY --from=builder /app/src ./src
COPY --from=builder /app/public ./public

EXPOSE 8080

CMD ["node", "server.ts"]
