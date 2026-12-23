FROM node:20-slim

# Install ffmpeg for video processing
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install production dependencies (devDependencies like electron are omitted)
COPY package*.json ./
RUN npm install --omit=dev

# Copy application source
COPY . .

# Create runtime directories
RUN mkdir -p uploads output temp

EXPOSE 8085

CMD ["node", "server.js"]
