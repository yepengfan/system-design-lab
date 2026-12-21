FROM node:24-bookworm-slim AS app
WORKDIR /lab
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && mkdir /data && chown node:node /data
COPY shared ./shared
COPY implementations/websocket/src ./implementations/websocket/src
USER node
EXPOSE 8080
CMD ["node", "implementations/websocket/src/server.js"]
