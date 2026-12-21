FROM mcr.microsoft.com/playwright:v1.60.0-noble
WORKDIR /lab
COPY package.json package-lock.json ./
RUN npm ci
COPY shared ./shared
COPY features ./features
COPY acceptance ./acceptance
COPY implementations/websocket ./implementations/websocket
