FROM mcr.microsoft.com/playwright:v1.60.0-noble
WORKDIR /verify
COPY package.json package-lock.json ./
RUN npm ci
COPY pages.test.js ./
CMD ["node", "--test", "--test-reporter=spec", "pages.test.js"]
