FROM node:24-bookworm-slim
WORKDIR /lab
COPY src ./src
USER node
EXPOSE 8080
CMD ["node", "src/server.js"]
