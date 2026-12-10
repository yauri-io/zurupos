# Operator console image (SPEC §19.8). Build context: repo root.
FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/operator/package.json apps/operator/
RUN pnpm install --frozen-lockfile --ignore-scripts --filter @zurupos/operator...
COPY apps/operator apps/operator
RUN pnpm --filter @zurupos/operator run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3002
COPY --from=build /repo/apps/operator/.output ./.output
ARG ZURU_VERSION=dev
ENV NUXT_PUBLIC_APP_VERSION=$ZURU_VERSION
USER node
EXPOSE 3002
CMD ["node", ".output/server/index.mjs"]
