FROM node:22-bookworm-slim

# Install GNU g++ (for building engine/runner and compiling submissions) + OpenSSL (for Prisma)
RUN apt-get update && apt-get install -y --no-install-recommends \
    g++ \
    openssl \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install Node dependencies first for faster Docker layer caching
COPY backend/package*.json ./backend/
WORKDIR /app/backend
RUN npm ci

# Copy backend source and C++ sandbox runner
WORKDIR /app
COPY backend ./backend
COPY engine/runner.cpp ./engine/runner.cpp

# Generate Prisma Client for the container platform
WORKDIR /app/backend
RUN DATABASE_URL="postgresql://dummy:dummy@localhost:5432/dummy" npx prisma generate

# Compile engine/runner inside the container and prepare temp workspace
RUN g++ -O2 -Wall /app/engine/runner.cpp -o /app/engine/runner \
    && mkdir -p /app/temp

EXPOSE 3000

CMD ["node", "server.js"]