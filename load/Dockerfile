# Standalone container for the PA#5 80-submission load test (zero mounts required; network only)
FROM node:22-alpine

WORKDIR /app
COPY load/load-test.mjs /app/load-test.mjs

USER node

ENTRYPOINT ["node", "/app/load-test.mjs"]

