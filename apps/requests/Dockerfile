# The requests service needs nothing beyond Node itself.
FROM node:24-alpine
WORKDIR /app
COPY package.json ./
COPY src ./src
RUN rm -f src/*.test.ts
ENV NODE_ENV=production DATA_DIR=/data
EXPOSE 8080
CMD ["node", "src/main.ts"]
