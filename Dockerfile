FROM node:22-bookworm-slim

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

COPY tsconfig.json ./
COPY src ./src
COPY schema ./schema
COPY scripts ./scripts

RUN mkdir -p /app/data/exports
CMD ["npm", "run", "stats"]
