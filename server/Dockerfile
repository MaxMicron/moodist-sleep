FROM docker.io/node:24-alpine
RUN apk add --no-cache ffmpeg py3-pip \
    && python3 -m venv /opt/moodist
ENV PATH="/opt/moodist/bin:${PATH}"
WORKDIR /app
COPY server/requirements.txt ./server/
RUN pip install --no-cache-dir -r server/requirements.txt
COPY server/mix.mjs server/sleep.mjs server/speakers.mjs server/lan-speakers.py ./server/
COPY public/sounds ./public/sounds
CMD ["node", "server/sleep.mjs"]
