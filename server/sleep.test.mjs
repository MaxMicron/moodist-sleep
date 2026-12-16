import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

const run = promisify(execFile);

async function until(attempt) {
  for (let i = 0; i < 100; i += 1) {
    const result = await attempt();
    if (result) return result;
    await delay(100);
  }
  throw new Error('Timed out waiting for the session');
}

test('renders an AirPlay mix, streams Sonos live, and changes speaker volume', async t => {
  const audioDir = await mkdtemp(join(tmpdir(), 'moodist-test-'));
  const callsFile = join(audioDir, 'calls.jsonl');
  const previousTrack = join(
    audioDir,
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.mp3',
  );
  await writeFile(previousTrack, 'retained audio');
  const players = [
    { id: 'sonos:room', name: 'Sonos', via: 'sonos' },
    { id: 'airplay:room', name: 'Bedroom', via: 'airplay' },
    { id: 'sonos:kitchen', name: 'Kitchen', via: 'sonos' },
  ];
  const adapter = join(audioDir, 'python3');
  await writeFile(
    adapter,
    `#!${process.execPath}
const fs = require('node:fs');
const [, , , action, payload, media] = process.argv;
if (action === 'discover') {
  console.log(process.env.TEST_SPEAKERS);
} else if (action === 'volumes') {
  console.log(JSON.stringify(JSON.parse(payload).map(({ id, name }) => ({ id, name, level: 33 }))));
} else {
  fs.appendFileSync(process.env.TEST_SPEAKER_CALLS, JSON.stringify({ action, devices: JSON.parse(payload), media }) + String.fromCharCode(10));
  console.log(action === 'airplay' ? 'playing' : action === 'volume' ? JSON.stringify({ level: Number(media) }) : '[]');
}
`,
    { mode: 0o700 },
  );
  const testPort = createServer();
  await new Promise(resolve => testPort.listen(0, '127.0.0.1', resolve));
  const { port } = testPort.address();
  await new Promise(resolve => testPort.close(resolve));
  const base = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ['server/sleep.mjs'], {
    stdio: ['ignore', 'ignore', 'inherit'],
    env: {
      ...process.env,
      MOODIST_API_PORT: String(port),
      MOODIST_AUDIO_DIR: audioDir,
      MOODIST_MEDIA_BASE_URL: base,
      PATH: `${audioDir}:${process.env.PATH}`,
      TEST_SPEAKERS: JSON.stringify(players),
      TEST_SPEAKER_CALLS: callsFile,
    },
  });
  t.after(async () => {
    if (server.exitCode === null) {
      await new Promise(resolve => {
        server.once('exit', resolve);
        server.kill();
      });
    }
    await rm(audioDir, { force: true, recursive: true });
  });

  const config = await until(() =>
    fetch(`${base}/api/sleep/speakers`).catch(() => null),
  );
  const { speakers } = await config.json();
  assert.equal(speakers.length, 3);
  assert.ok(speakers.every(speaker => speaker.available));
  assert.equal(await readFile(previousTrack, 'utf8'), 'retained audio');
  assert.deepEqual(
    await (
      await fetch(`${base}/api/sleep/speakers/volumes?speaker=sonos%3Aroom`)
    ).json(),
    { volumes: [{ id: 'sonos:room', name: 'Sonos', level: 33 }] },
  );

  const start = (speaker, layers, origin = base) =>
    fetch(`${base}/api/sleep/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin },
      body: JSON.stringify({
        ...(Array.isArray(speaker) ? { speakers: speaker } : { speaker }),
        countdown: 2,
        fade: 2,
        layers,
      }),
    });
  const layers = [
    { path: 'sounds/rain/heavy-rain.mp3', volume: 0.5, swell: true },
    { path: 'sounds/rain/light-rain.mp3', volume: 0.3, swell: false },
  ];
  assert.equal(
    (await start(players[0].id, layers, 'https://other.invalid')).status,
    403,
  );
  assert.equal(
    (
      await start(players[0].id, [
        { path: 'sounds/../../server/sleep.mjs', volume: 1, swell: false },
      ])
    ).status,
    400,
  );
  assert.equal((await start('media_player.other', layers)).status, 400);

  const response = await start(
    players.slice(0, 2).map(player => player.id),
    layers,
  );
  assert.equal(response.status, 202);
  const { id } = await response.json();
  assert.equal((await start(players[0].id, layers)).status, 409);
  const job = await until(async () => {
    const status = await fetch(`${base}/api/sleep/sessions/${id}`);
    const result = await status.json();
    return result.status === 'preparing' ? null : result;
  });
  assert.equal(job.status, 'playing');
  const calls = (await readFile(callsFile, 'utf8'))
    .trim()
    .split('\n')
    .map(JSON.parse);
  assert.equal(calls.length, 2);
  const native = calls.find(call => call.action === 'play');
  const airplay = calls.find(call => call.action === 'airplay');
  assert.equal(native.devices[0].id, players[0].id);
  assert.equal(native.media, `${base}/sleep-audio/${id}.mp3`);
  assert.equal(airplay.devices.id, players[1].id);
  assert.equal(airplay.media, join(audioDir, `${id}.mp3`));

  const file = join(audioDir, `${id}.mp3`);
  const { stdout } = await run('ffprobe', [
    '-v',
    'error',
    '-show_entries',
    'stream=channels,duration,codec_name',
    '-of',
    'json',
    file,
  ]);
  const [stream] = JSON.parse(stdout).streams;
  assert.equal(stream.codec_name, 'mp3');
  assert.equal(stream.channels, 2);
  assert.ok(Math.abs(Number(stream.duration) - 4) < 0.1);
  const pcm = await run(
    'ffmpeg',
    ['-v', 'error', '-i', file, '-ac', '1', '-ar', '8000', '-f', 's16le', '-'],
    { encoding: 'buffer' },
  );
  const rms = (startTime, endTime) => {
    let power = 0;
    for (let frame = startTime * 8000; frame < endTime * 8000; frame += 1) {
      power += pcm.stdout.readInt16LE(frame * 2) ** 2;
    }
    return Math.sqrt(power / ((endTime - startTime) * 8000));
  };
  const full = rms(1, 1.5);
  assert.ok(full > 30);
  assert.ok(rms(3.8, 3.95) < full * 0.2);

  const liveJob = await (await start(players[2].id, layers)).json();
  const route = `${base}/api/sleep/live/${liveJob.id}.mp3`;
  const head = await until(async () => {
    const response = await fetch(route, { method: 'HEAD' });
    return response.ok ? response : null;
  });
  assert.equal(head.headers.get('content-type'), 'audio/mpeg');
  const received = await fetch(route);
  const listener = received.body.getReader();
  const first = await listener.read();
  assert.equal(first.done, false);
  assert.ok(first.value.length > 0);
  const sessionPath = `${base}/api/sleep/sessions/${liveJob.id}`;
  const started = await until(async () => {
    const state = await (await fetch(sessionPath)).json();
    return state.status === 'playing' ? state : null;
  });
  assert.equal(started.mode, 'live');
  const volumePath = `${sessionPath}/volumes`;
  assert.deepEqual(await (await fetch(volumePath)).json(), {
    volumes: [{ id: players[2].id, name: 'Kitchen', level: 33 }],
  });
  const change = (speaker, level, origin = base) =>
    fetch(volumePath, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin },
      body: JSON.stringify({ speaker, level }),
    });
  assert.equal((await change(players[0].id, 10)).status, 400);
  assert.equal((await change(players[2].id, 101)).status, 400);
  assert.equal(
    (await change(players[2].id, 10, 'https://other.invalid')).status,
    403,
  );
  assert.deepEqual(await (await change(players[2].id, 27)).json(), {
    level: 27,
  });

  const chunks = [Buffer.from(first.value)];
  for (;;) {
    const chunk = await listener.read();
    if (chunk.done) break;
    chunks.push(Buffer.from(chunk.value));
  }
  const liveFile = join(audioDir, 'live-test.mp3');
  await writeFile(liveFile, Buffer.concat(chunks));
  const probe = await run('ffprobe', [
    '-v',
    'error',
    '-show_entries',
    'format=duration',
    '-of',
    'csv=p=0',
    liveFile,
  ]);
  assert.ok(Math.abs(Number(probe.stdout) - 4) < 0.12);
  assert.equal((await fetch(route)).status, 410);

  await until(
    async () => (await (await fetch(sessionPath)).json()).status === 'finished',
  );
  const other = await (await start(players[2].id, layers)).json();
  assert.ok(other.id, JSON.stringify(other));
  const url = base + '/api/sleep/sessions/' + other.id;
  const streamReader = (
    await fetch(base + '/api/sleep/live/' + other.id + '.mp3')
  ).body.getReader();
  await streamReader.read();
  const shared = async () =>
    (await (await fetch(base + '/api/sleep/sessions')).json()).sessions.find(
      item => item.id === other.id,
    );
  const before = await until(async () => {
    const s = await shared();
    return s?.status === 'playing' ? s : null;
  });
  const noises = ['white', 'pink', 'brown'].map(color => ({
    path: 'sounds/noise/' + color + '-noise.wav',
    volume: 0.2,
    swell: false,
  }));
  const edit = (origin = base) =>
    fetch(url, {
      method: 'PATCH',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        revision: 0,
        layers: noises,
        master: 0.4,
      }),
    });
  assert.equal((await edit('https://other.invalid')).status, 403);
  assert.equal((await edit()).status, 200);
  assert.equal((await edit()).status, 409);
  const after = await shared();
  assert.equal(after.endsAt, before.endsAt);
  assert.deepEqual(after.layers, noises);
  assert.equal(after.master, 0.4);
  await delay(350);
  assert.equal((await streamReader.read()).done, false);
  assert.equal(
    (
      await fetch(url, {
        method: 'DELETE',
        headers: { Origin: 'https://other.invalid' },
      })
    ).status,
    403,
  );
  assert.equal((await fetch(url, { method: 'DELETE' })).status, 200);
  assert.equal(await shared(), undefined);
  assert.equal(
    (await fetch(base + '/api/sleep/live/' + other.id + '.mp3')).status,
    410,
  );
  const ids = [players[0].id, players[2].id];
  const routes = { [ids[0]]: 'left', [ids[1]]: 'right' };
  const pair = await (
    await fetch(base + '/api/sleep/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        speakers: ids,
        routes,
        countdown: 15,
        fade: 1,
        layers,
      }),
    })
  ).json();
  assert.deepEqual(pair.routes, routes);
  const urls = await until(async () => {
    const lines = (await readFile(callsFile, 'utf8'))
      .trim()
      .split('\n')
      .map(JSON.parse)
      .filter(c => c.action === 'play');
    return lines.length >= 5 ? lines.slice(-2).map(c => c.media) : null;
  });
  assert.notEqual(urls[0], urls[1]);
  const readers = await Promise.all(
    urls.map(async u => (await fetch(u)).body.getReader()),
  );
  await Promise.all(readers.map(r => r.read()));
  const pairUrl = base + '/api/sleep/sessions/' + pair.id;
  await until(
    async () => (await (await fetch(pairUrl)).json()).status === 'playing',
  );
  assert.equal(
    (
      await fetch(pairUrl, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          revision: 0,
          layers: [
            { ...layers[0], pan: -100 },
            { ...layers[1], motion: 'shift' },
          ],
        }),
      })
    ).status,
    200,
  );
  assert.equal((await fetch(pairUrl, { method: 'DELETE' })).status, 200);
  for (const u of urls) assert.equal((await fetch(u)).status, 410);
});
