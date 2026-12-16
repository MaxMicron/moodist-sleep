FROM docker.io/node:24-alpine
RUN apk add --no-cache ffmpeg
WORKDIR /app
COPY server/mix.mjs server/sleep.mjs ./server/
COPY public/sounds ./public/sounds
CMD ["node", "server/sleep.mjs"]
