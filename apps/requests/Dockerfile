# The requests service needs nothing beyond Node itself.
FROM node:24-alpine
WORKDIR /app
COPY package.json ./
COPY src ./src
RUN find src -name '*.test.ts' -delete
ENV NODE_ENV=production DATA_DIR=/data BENCH_DIR=/bench
EXPOSE 8080
CMD ["node", "src/main.ts"]
# The comparison service is a separate container of the same image, with its own volume at /bench:
#   docker run ... node --disable-warning=ExperimentalWarning src/bench/main.ts
