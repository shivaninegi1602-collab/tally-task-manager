# Build the client bundle with the dev dependencies.
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

# Runtime: Node 24 runs the TypeScript server directly via type stripping.
FROM node:24-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4173 \
    TALLY_DATA_FILE=/data/tally.json
COPY package.json ./
COPY --from=build /app/dist ./dist
COPY --from=build /app/server ./server
COPY --from=build /app/src/lib ./src/lib
EXPOSE 4173
VOLUME ["/data"]
CMD ["node", "server/index.ts", "--static"]
