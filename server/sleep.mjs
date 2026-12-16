import { randomUUID } from 'node:crypto';
import { mkdir, readdir, rename, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';

import { listSoundFiles, renderMix } from './mix.mjs';
import {
  discoverSpeakers,
  playSpeakers,
  speakerAvailable,
} from './speakers.mjs';

const audioRoot = resolve(process.env.MOODIST_AUDIO_DIR || '/audio');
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
  const ids = input?.speakers ?? [input?.speaker];
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    ids.length > 12 ||
    !ids.every(id => typeof id === 'string')
  ) {
    throw new Error('Choose up to 12 available speakers');
  }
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
  return { countdown, fade, layers, ids: [...new Set(ids)] };
}

async function startSession(job, speakers, options) {
  const temporary = join(audioRoot, `${job.id}.tmp`);
  const output = join(audioRoot, `${job.id}.mp3`);
  let rendered = false;
  try {
    await renderMix({ ...options, output: temporary });
    await rename(temporary, output);
    rendered = true;
    const failed = await playSpeakers(
      speakers,
      job.id,
      output,
      options.countdown + options.fade,
    );
    if (failed.length === speakers.length) {
      throw new Error(`Playback failed on ${failed.join(', ')}`);
    }
    if (failed.length) job.warning = `Could not start: ${failed.join(', ')}.`;
    job.status = 'playing';
    job.fadeAt = Date.now() + options.countdown * 1000;
    job.endsAt = job.fadeAt + options.fade * 1000;
  } catch (error) {
    job.status = 'failed';
    job.error = rendered
      ? 'Could not start the selected speakers. Check that they are online and can reach Moodist.'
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
    const speakers = await discoverSpeakers();
    reply(response, 200, {
      speakers: [...speakers.values()].map(speaker => ({
        id: speaker.id,
        name: speaker.name,
        via: speaker.via,
        group: Boolean(speaker.group),
        available: speakerAvailable(speaker),
      })),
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
    const known = await discoverSpeakers();
    const speakers = options.ids.map(id => known.get(id));
    if (speakers.some(speaker => !speakerAvailable(speaker))) {
      reply(response, 400, {
        error: 'A selected speaker is unavailable. Refresh the speaker list.',
      });
      return;
    }
    const pending = [...jobs.values()].filter(active);
    if (
      pending.length >= 3 ||
      jobs.size >= 12 ||
      pending.some(job => job.speakers.some(id => options.ids.includes(id)))
    ) {
      reply(response, 409, {
        error: 'This speaker or the mixer is busy with another sleep session',
      });
      return;
    }
    const job = {
      id: randomUUID(),
      speakers: options.ids,
      status: 'preparing',
    };
    jobs.set(job.id, job);
    reply(response, 202, job);
    startSession(job, speakers, options).catch(error =>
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

server.listen(
  Number(process.env.MOODIST_API_PORT || 8090),
  process.env.MOODIST_API_BIND || '0.0.0.0',
);
