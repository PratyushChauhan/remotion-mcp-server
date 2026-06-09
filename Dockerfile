FROM node:20-slim

# Install ffmpeg for Remotion rendering
RUN apt-get update && apt-get install -y ffmpeg && rm -rf /var/lib/apt/lists/*

# Install Remotion CLI globally
RUN npm install -g @remotion/cli

WORKDIR /app

# Install deps
COPY package*.json ./
RUN npm ci --only=production

# Copy built app
COPY . .
RUN npm run build

# Data volumes
ENV REMOTION_WORKSPACE=/data/workspaces
ENV REMOTION_OUTPUT=/data/output
RUN mkdir -p /data/workspaces /data/output

VOLUME ["/data"]
EXPOSE 3000

CMD ["node", "dist/index.js"]
