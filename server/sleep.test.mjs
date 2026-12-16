import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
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

test('renders stereo layers with a timed fade and sends the MP3 to both integrations', async t => {
  const calls = [];
  const homeAssistant = createServer(async (request, response) => {
    if (request.url === '/api/states') {
      response.end(
        JSON.stringify([
          {
            entity_id: 'media_player.discovered',
            state: 'idle',
            attributes: { friendly_name: 'Kitchen', supported_features: 512 },
          },
          {
            entity_id: 'media_player.offline',
            state: 'unavailable',
            attributes: { supported_features: 512 },
          },
        ]),
      );
      return;
    }
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    calls.push({
      url: request.url,
      authorization: request.headers.authorization,
      body: JSON.parse(Buffer.concat(chunks)),
    });
    response.end('[]');
  });
  await new Promise(resolve => homeAssistant.listen(0, '127.0.0.1', resolve));
  t.after(() => homeAssistant.close());

  const audioDir = await mkdtemp(join(tmpdir(), 'moodist-test-'));
  const testPort = createServer();
  await new Promise(resolve => testPort.listen(0, '127.0.0.1', resolve));
  const { port } = testPort.address();
  await new Promise(resolve => testPort.close(resolve));
  const base = `http://127.0.0.1:${port}`;
  const players = [
    { id: 'media_player.sonos', name: 'Sonos', via: 'home-assistant' },
    { id: 'media_player.homepod', name: 'HomePod', via: 'music-assistant' },
  ];
  const server = spawn(process.execPath, ['server/sleep.mjs'], {
    stdio: ['ignore', 'ignore', 'inherit'],
    env: {
      ...process.env,
      MOODIST_API_PORT: String(port),
      MOODIST_LAN_DISCOVERY: '0',
      MOODIST_AUDIO_DIR: audioDir,
      MOODIST_MEDIA_BASE_URL: base,
      MOODIST_SPEAKERS: JSON.stringify(players),
      HA_URL: `http://127.0.0.1:${homeAssistant.address().port}`,
      HA_TOKEN: 'test-token',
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
  assert.equal(
    speakers.find(speaker => speaker.id === 'media_player.discovered').name,
    'Kitchen',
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
    players.map(player => player.id),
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
  assert.equal(calls.length, 2);
  for (const player of players) {
    const index = calls.findIndex(call => call.body.entity_id === player.id);
    const call = calls[index];
    assert.equal(call.authorization, 'Bearer test-token');
    assert.equal(call.body.entity_id, player.id);
    const native = player.via === 'home-assistant';
    assert.equal(
      call.url,
      native
        ? '/api/services/media_player/play_media'
        : '/api/services/music_assistant/play_media',
    );
    assert.equal(
      native ? call.body.media_content_id : call.body.media_id,
      `${base}/sleep-audio/${id}.mp3`,
    );
  }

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
});
