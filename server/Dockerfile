FROM node:24-bookworm AS base       
#? This Dockerfile is based on Debian 12.


ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable && corepack prepare pnpm@10.26.0 --activate


FROM base AS dependencies


WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile \
    && node -e "console.log('GDAL:', require('gdal-async').version)"


FROM dependencies AS builder


COPY . .
RUN pnpm run build




FROM base AS production


ENV NODE_ENV=production
ENV PORT=3000
WORKDIR /app


COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --prod --frozen-lockfile \
    && node -e "console.log('GDAL:', require('gdal-async').version)" \
    && pnpm store prune


COPY --from=builder --chown=node:node /app/dist ./dist
RUN mkdir -p data && chown node:node data


USER node
EXPOSE 3000


CMD ["node", "dist/main.js"]


"""
docker run -it `
  -p 3000:3000 `
  -v .:/app `
  -v /app/node_modules `	
  --name rockefella-server `		 
 server
"""