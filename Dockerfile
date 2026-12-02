FROM node:20-slim

# Install ffmpeg for video processing
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install dependencies (ignore electron postinstall on headless Linux server)
COPY package*.json ./
RUN npm install --omit=dev --ignore-scripts

# Copy application source
COPY . .

# Create runtime directories
RUN mkdir -p uploads output temp

EXPOSE 8085

CMD ["node", "server.js"]
