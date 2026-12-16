import { createLibrary } from './library.mjs';
import { randomUUID } from 'node:crypto';
import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import { createLiveMix, listSoundFiles, renderMix } from './mix.mjs';
import {
  canSetVolume,
  discoverSpeakers,
  playSpeakers,
  setSpeakerVolume,
  speakerAvailable,
  speakerVolumes,
  stopSpeakers,
} from './speakers.mjs';

const audioRoot = resolve(process.env.MOODIST_AUDIO_DIR || '/audio');
const sounds = await listSoundFiles(
  resolve(process.env.MOODIST_PUBLIC_DIR || 'public'),
);
const jobs = new Map();
const streams = new Map();
const outputs = new Map();
const targets = new Map();
await mkdir(audioRoot, { recursive: true });
for (const file of await readdir(audioRoot)) {
  if (!/^[\da-f-]{36}\.(?:mp3|tmp)$/.test(file)) continue;
  const path = join(audioRoot, file);
  try {
    const info = await stat(path);
    if (Date.now() - info.mtimeMs > 9 * 60 * 60_000)
      await rm(path, { force: true });
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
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

function sessionOptions(input, editing = false) {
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
  const master = input.master ?? 1;
  if (!Number.isFinite(master) || master < 0 || master > 1)
    throw new Error('Invalid master level');
  const seen = new Set();
  const layers = input.layers.map(layer => {
    const tone =
      typeof layer?.path === 'string' &&
      /^tones\/(binaural|isochronic)\/(\d{1,4}(?:\.\d{1,3})?)\/(\d{1,2}(?:\.\d{1,3})?)$/.exec(
        layer.path,
      );
    const file =
      tone &&
      +tone[2] >= 20 &&
      +tone[2] <= (tone[1] === 'isochronic' ? 2000 : 1500) &&
      +tone[3] >= 0.1 &&
      +tone[3] <= 40
        ? layer.path
        : layer && sounds.get(layer.path);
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
    const pan = layer.pan ?? 0,
      motion = layer.motion ?? 'manual';
    if (
      !Number.isInteger(pan) ||
      Math.abs(pan) > 100 ||
      !['manual', 'shift', 'random'].includes(motion)
    )
      throw new Error('Invalid pan settings');
    seen.add(file);
    return {
      file,
      path: layer.path,
      volume: layer.volume,
      swell: layer.swell,
      ...(pan ? { pan } : {}),
      ...(motion !== 'manual' ? { motion } : {}),
    };
  });
  if (!editing && !layers.some(layer => layer.volume * master > 0))
    throw new Error('Raise the mix volume');
  const routes = Object.fromEntries(
    ids.map(id => [id, input.routes?.[id] ?? 'both']),
  );
  if (
    !Object.values(routes).every(side =>
      ['both', 'left', 'right'].includes(side),
    )
  )
    throw new Error('Invalid speaker channel');
  return {
    routes,
    countdown,
    fade,
    master,
    ids: [...new Set(ids)],
    mix: layers.map(({ file, ...layer }) => layer),
    layers: layers.map(layer => ({ ...layer, volume: layer.volume * master })),
  };
}

async function startSession(job, speakers, options) {
  const groups = [...new Set(Object.values(job.routes))].map((side, i) => {
    const id = i ? randomUUID() : job.id;
    return {
      id,
      side,
      speakers: speakers.filter(s => job.routes[s.id] === side),
      output: join(audioRoot, id + '.mp3'),
      temporary: join(audioRoot, id + '.tmp'),
    };
  });
  outputs.set(job.id, groups);
  const duration = options.countdown + options.fade;
  const play = async live =>
    (
      await Promise.all(
        groups.map(g =>
          playSpeakers(g.speakers, g.id, g.output, duration, live),
        ),
      )
    ).flat();
  let attemptedPlayback = false;
  try {
    let failed = speakers;
    if (speakers.every(s => s.via !== 'airplay')) {
      for (const g of groups)
        streams.set(
          g.id,
          createLiveMix({ ...options, side: g.side, seed: job.seed }),
        );
      attemptedPlayback = true;
      failed = await play(true);
      if (job.cancelled) return;
      const ready = await Promise.race([
        Promise.all(groups.map(g => streams.get(g.id).firstAudio)).then(
          values => values.every(Boolean),
        ),
        delay(4500, false, { ref: false }),
      ]);
      if (ready && failed.length < speakers.length) job.mode = 'live';
      else {
        closeStreams(job);
        failed = speakers;
      }
    }
    if (failed.length === speakers.length) {
      if (job.cancelled) return;
      job.mode = 'file';
      for (const g of groups) {
        await renderMix({
          ...options,
          seed: job.seed,
          side: g.side,
          output: g.temporary,
        });
        if (job.cancelled) return;
        await rename(g.temporary, g.output);
      }
      attemptedPlayback = true;
      failed = await play(false);
    }
    if (job.cancelled) return;
    if (failed.length === speakers.length) {
      throw new Error(
        `Playback failed on ${failed.map(speaker => speaker.name).join(', ')}`,
      );
    }
    if (failed.length) {
      job.warning = `Could not start: ${failed.map(speaker => speaker.name).join(', ')}.`;
      targets.set(
        job.id,
        speakers.filter(speaker => !failed.includes(speaker)),
      );
    }
    job.status = 'playing';
    job.fadeAt = Date.now() + options.countdown * 1000;
    job.endsAt = job.fadeAt + options.fade * 1000;
  } catch (error) {
    if (job.cancelled) return;
    job.status = 'failed';
    job.error = attemptedPlayback
      ? 'Could not start the selected speakers. Check that they are online and can reach Moodist.'
      : 'Could not render this mix. Check the Moodist server log.';
    console.error(error.message);
  } finally {
    if (job.cancelled && attemptedPlayback) await stopOutputs(job);
    await Promise.all(groups.map(g => rm(g.temporary, { force: true })));
    const retain =
      Math.max(0, (job.endsAt ?? Date.now()) - Date.now()) + 10 * 60_000;
    setTimeout(() => {
      jobs.delete(job.id);
      targets.delete(job.id);
      closeStreams(job);
      outputs.delete(job.id);
      for (const g of groups) rm(g.output, { force: true }).catch(console.warn);
    }, retain).unref();
  }
}

function closeStreams(job) {
  for (const g of outputs.get(job.id) ?? []) {
    streams.get(g.id)?.stop();
    streams.delete(g.id);
  }
}
async function stopOutputs(job) {
  return (
    await Promise.all(
      (outputs.get(job.id) ?? []).map(g =>
        stopSpeakers(g.speakers, g.id).catch(() => g.speakers),
      ),
    )
  ).flat();
}
function sameOrigin(request) {
  const origin = request.headers.origin;
  return (
    request.headers['sec-fetch-site'] !== 'cross-site' &&
    (!origin ||
      ['http://', 'https://'].some(
        scheme => origin === scheme + request.headers.host,
      ))
  );
}

function active(job) {
  return (
    job.status === 'preparing' ||
    (job.status === 'playing' && job.endsAt > Date.now())
  );
}

async function volumeControl(request, response, speakers) {
  if (request.method === 'GET') {
    try {
      reply(response, 200, { volumes: await speakerVolumes(speakers) });
    } catch {
      reply(response, 502, { error: 'Could not read the speaker volume.' });
    }
    return;
  }
  if (!sameOrigin(request)) {
    reply(response, 403, {
      error: 'Open the Moodist site directly to control a speaker',
    });
    return;
  }
  let input;
  try {
    input = await readJson(request);
  } catch {
    reply(response, 400, { error: 'Invalid volume request.' });
    return;
  }
  const speaker = speakers.find(
    speaker => speaker.id === input?.speaker && canSetVolume(speaker),
  );
  if (
    !speaker ||
    !Number.isInteger(input.level) ||
    input.level < 0 ||
    input.level > 100
  ) {
    reply(response, 400, {
      error: 'Choose a supported speaker and a volume from 0 to 100.',
    });
    return;
  }
  try {
    reply(response, 200, await setSpeakerVolume(speaker, input.level));
  } catch {
    reply(response, 502, {
      error: 'The speaker did not accept the volume change.',
    });
  }
  return;
}

const library = await createLibrary(audioRoot, sounds, reply, sameOrigin);
const server = createServer(async (request, response) => {
  const [path, query] = (request.url || '').split('?', 2);
  const method = request.method;
  if (path === '/api/sleep/library' || path.startsWith('/api/sleep/library/'))
    return library(request, response, path, query);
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
  const live = /^\/api\/sleep\/live\/([\da-f-]{36})\.mp3$/.exec(path || '');
  if (live && (method === 'GET' || method === 'HEAD')) {
    if (!streams.get(live[1])?.add(response, method === 'HEAD')) {
      response.writeHead(410).end();
    }
    return;
  }
  if (
    path === '/api/sleep/speakers/volumes' &&
    (method === 'GET' || method === 'POST')
  ) {
    const ids = new URLSearchParams(query).getAll('speaker');
    if (!ids.length || ids.length > 12) {
      reply(response, 400, { error: 'Choose up to 12 speakers.' });
      return;
    }
    const speakers = await discoverSpeakers();
    await volumeControl(
      request,
      response,
      [...new Set(ids)].map(id => speakers.get(id)).filter(Boolean),
    );
    return;
  }
  if (method === 'GET' && path === '/api/sleep/sessions') {
    reply(response, 200, { sessions: [...jobs.values()].filter(active) });
    return;
  }
  if (method === 'POST' && path === '/api/sleep/sessions') {
    if (!sameOrigin(request)) {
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
      names: speakers.map(s => s.name),
      routes: options.routes,
      seed: Math.random() * 1000,
      revision: 0,
      layers: options.mix,
      master: options.master,
      countdown: options.countdown,
      fade: options.fade,
      speakers: options.ids,
      status: 'preparing',
    };
    jobs.set(job.id, job);
    targets.set(job.id, speakers);
    reply(response, 202, job);
    startSession(job, speakers, options).catch(error =>
      console.error(error.message),
    );
    return;
  }
  const match = /^\/api\/sleep\/sessions\/([\da-f-]{36})(\/volumes)?$/.exec(
    path || '',
  );
  const job = match && jobs.get(match[1]);
  if (job && match[2] && (method === 'GET' || method === 'POST')) {
    if (job.status !== 'playing' || !active(job)) {
      reply(response, 409, { error: 'This speaker session has ended.' });
      return;
    }
    await volumeControl(request, response, targets.get(job.id));
    return;
  }
  if (job && !match[2] && (method === 'DELETE' || method === 'PATCH')) {
    if (!sameOrigin(request))
      return reply(response, 403, { error: 'Open Moodist directly.' });
    if (!active(job))
      return reply(response, 409, { error: 'This session has ended.' });
    if (method === 'DELETE') {
      job.cancelled = true;
      job.status = 'finished';
      closeStreams(job);
      const failed = await stopOutputs(job);
      return reply(response, 200, {
        ...job,
        warning: failed.length
          ? 'Check the speaker. Stop could not be confirmed.'
          : undefined,
      });
    }
    try {
      const input = await readJson(request);
      if (input.revision !== job.revision || job.status !== 'playing')
        return reply(response, 409, {
          error: 'Session changed. Refreshing mix…',
        });
      const countdown = (job.fadeAt - Date.now()) / 1000;
      if (countdown <= 0)
        return reply(response, 409, { error: 'The mix is fading out.' });
      const options = sessionOptions(
        {
          speakers: job.speakers,
          countdown: job.countdown,
          fade: job.fade,
          layers: input.layers,
          master: input.master,
        },
        true,
      );
      if (
        job.mode !== 'live' ||
        !outputs
          .get(job.id)
          ?.every(g =>
            streams
              .get(g.id)
              ?.update({
                ...options,
                countdown,
                side: g.side,
                seed: job.seed,
                offset: job.countdown - countdown,
              }),
          )
      )
        return reply(response, 409, {
          error: 'Stop and resend this file mix to change sounds.',
        });
      job.layers = options.mix;
      job.master = options.master;
      job.revision++;
      return reply(response, 200, job);
    } catch (error) {
      return reply(response, 400, { error: error.message });
    }
  }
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
