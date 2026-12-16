import { randomUUID } from 'node:crypto';
import { mkdir, readdir, rename, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';

import { listSoundFiles, renderMix } from './mix.mjs';

const audioRoot = resolve(process.env.MOODIST_AUDIO_DIR || '/audio');
const audioBase = process.env.MOODIST_MEDIA_BASE_URL;
const homeAssistant = process.env.HA_URL?.replace(/\/+$/, '');
const token = process.env.HA_TOKEN;
const speakerList = JSON.parse(process.env.MOODIST_SPEAKERS || '[]');
const speakers = new Map();
for (const speaker of speakerList) {
  if (
    !/^media_player\.[a-z0-9_]+$/.test(speaker.id) ||
    typeof speaker.name !== 'string' ||
    !speaker.name.trim() ||
    !['home-assistant', 'music-assistant'].includes(speaker.via)
  ) {
    throw new Error('Invalid speaker in MOODIST_SPEAKERS');
  }
  speakers.set(speaker.id, speaker);
}
if (speakers.size && (!audioBase || !homeAssistant || !token)) {
  throw new Error(
    'Set MOODIST_MEDIA_BASE_URL, HA_URL and HA_TOKEN for speaker playback',
  );
}

const sounds = await listSoundFiles(
  resolve(process.env.MOODIST_PUBLIC_DIR || 'public'),
);
const jobs = new Map();
await mkdir(audioRoot, { recursive: true });
for (const file of await readdir(audioRoot)) {
  if (/^[\da-f-]{36}\.(?:mp3|tmp)$/.test(file)) {
    await rm(join(audioRoot, file), { force: true });
  }
}

function reply(response, status, body) {
  response.writeHead(status, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  });
  response.end(JSON.stringify(body));
}

async function readJson(request) {
  if (request.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw new Error('Expected JSON');
  }
  let body = '';
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    body += chunk.toString();
    if (body.length > 16_384) {
      // Leave the socket open long enough to return a validation error.
      break;
    }
  }
  if (body.length > 16_384) throw new Error('Request too large');
  return JSON.parse(body);
}

function sessionOptions(input) {
  if (!input || !speakers.has(input.speaker))
    throw new Error('Choose a configured speaker');
  const { countdown, fade } = input;
  if (
    !Number.isInteger(countdown) ||
    countdown < 1 ||
    countdown > 28_800 ||
    !Number.isInteger(fade) ||
    fade < 0 ||
    fade > 600
  ) {
    throw new Error('Set a timer up to 8 hours and a fade up to 10 minutes');
  }
  if (
    !Array.isArray(input.layers) ||
    input.layers.length < 1 ||
    input.layers.length > 84
  ) {
    throw new Error('Select at least one ambient sound');
  }
  const seen = new Set();
  const layers = input.layers.map(layer => {
    const file = layer && sounds.get(layer.path);
    if (
      !file ||
      seen.has(file) ||
      !Number.isFinite(layer.volume) ||
      layer.volume < 0 ||
      layer.volume > 1 ||
      typeof layer.swell !== 'boolean'
    ) {
      throw new Error('Invalid sound layer');
    }
    seen.add(file);
    return { file, volume: layer.volume, swell: layer.swell };
  });
  if (!layers.some(layer => layer.volume > 0))
    throw new Error('Raise the mix volume');
  return { countdown, fade, layers };
}

async function callService(service, data) {
  const response = await fetch(`${homeAssistant}/api/services/${service}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(30_000),
  });
  await response.body?.cancel();
  if (!response.ok)
    throw new Error(`Home Assistant returned HTTP ${response.status}`);
}

async function startSession(job, speaker, options) {
  const temporary = join(audioRoot, `${job.id}.tmp`);
  const output = join(audioRoot, `${job.id}.mp3`);
  let rendered = false;
  try {
    await renderMix({ ...options, output: temporary });
    await rename(temporary, output);
    rendered = true;
    const url = `${audioBase.replace(/\/+$/, '')}/sleep-audio/${job.id}.mp3`;
    if (speaker.via === 'music-assistant') {
      await callService('music_assistant/play_media', {
        entity_id: speaker.id,
        media_id: url,
        media_type: 'track',
        enqueue: 'replace',
        radio_mode: false,
      });
    } else {
      await callService('media_player/play_media', {
        entity_id: speaker.id,
        media_content_id: url,
        media_content_type: 'audio/mpeg',
      });
    }
    job.status = 'playing';
    job.fadeAt = Date.now() + options.countdown * 1000;
    job.endsAt = job.fadeAt + options.fade * 1000;
  } catch (error) {
    job.status = 'failed';
    job.error = rendered
      ? 'Could not start the speaker. Check Home Assistant and the speaker settings.'
      : 'Could not render this mix. Check the Moodist server log.';
    console.error(
      rendered ? 'Speaker request failed' : 'Mix render failed',
      error.message,
    );
  } finally {
    await rm(temporary, { force: true });
    // Retain completed audio briefly for late range requests and receiver buffering.
    const delay =
      Math.max(0, (job.endsAt ?? Date.now()) - Date.now()) + 10 * 60_000;
    setTimeout(() => {
      jobs.delete(job.id);
      rm(output, { force: true }).catch(error =>
        console.error('Audio cleanup failed', error.message),
      );
    }, delay).unref();
  }
}

function active(job) {
  return (
    job.status === 'preparing' ||
    (job.status === 'playing' && job.endsAt > Date.now())
  );
}

const server = createServer(async (request, response) => {
  const path = request.url;
  const method = request.method;
  if (method === 'GET' && path === '/api/sleep/speakers') {
    reply(response, 200, {
      speakers: [...speakers.values()].map(({ id, name }) => ({ id, name })),
    });
    return;
  }
  if (method === 'POST' && path === '/api/sleep/sessions') {
    // This control API is served behind Caddy on the same origin as Moodist.
    const origin = request.headers.origin;
    if (
      request.headers['sec-fetch-site'] === 'cross-site' ||
      (origin &&
        !['http://', 'https://'].some(
          scheme => origin === scheme + request.headers.host,
        ))
    ) {
      reply(response, 403, {
        error: 'Open the Moodist site directly to control a speaker',
      });
      return;
    }
    let input;
    let options;
    try {
      input = await readJson(request);
      options = sessionOptions(input);
    } catch (error) {
      reply(response, 400, { error: error.message });
      return;
    }
    const pending = [...jobs.values()].filter(active);
    if (
      pending.length >= 3 ||
      jobs.size >= 12 ||
      pending.some(job => job.speaker === input.speaker)
    ) {
      reply(response, 409, {
        error: 'This speaker or the mixer is busy with another sleep session',
      });
      return;
    }
    const speaker = speakers.get(input.speaker);
    const job = { id: randomUUID(), speaker: speaker.id, status: 'preparing' };
    jobs.set(job.id, job);
    reply(response, 202, job);
    startSession(job, speaker, options).catch(error =>
      console.error(error.message),
    );
    return;
  }
  const match = /^\/api\/sleep\/sessions\/([\da-f-]{36})$/.exec(path || '');
  const job = match && jobs.get(match[1]);
  if (method === 'GET' && job) {
    reply(response, 200, {
      ...job,
      status:
        job.status === 'playing' && !active(job) ? 'finished' : job.status,
    });
    return;
  }
  reply(response, 404, { error: 'Sleep session unavailable' });
});

server.listen(Number(process.env.MOODIST_API_PORT || 8090), '0.0.0.0');
