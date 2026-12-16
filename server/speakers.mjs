import { execFile, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const script = fileURLToPath(new URL('./lan-speakers.py', import.meta.url));
const audioBase = process.env.MOODIST_MEDIA_BASE_URL?.replace(/\/+$/, '');

let known = new Map();
let scannedAt = 0;
let scan;

async function helper(args) {
  const { stdout, stderr } = await run('python3', [script, ...args], {
    timeout: 28_000,
  });
  if (stderr.trim()) console.warn(stderr.trim());
  return JSON.parse(stdout);
}

export async function discoverSpeakers() {
  if (Date.now() - scannedAt < 8_000) return known;
  if (!scan) {
    scan = helper(['discover'])
      .then(speakers => {
        known = new Map(speakers.map(speaker => [speaker.id, speaker]));
        scannedAt = Date.now();
        return known;
      })
      .catch(error => {
        console.warn('Speaker discovery:', error.message);
        return new Map();
      })
      .finally(() => {
        scan = undefined;
      });
  }
  return scan;
}

export function speakerAvailable(speaker) {
  return Boolean(speaker && (speaker.via === 'airplay' || audioBase));
}

const players = new Map();
function startAirPlay(speaker, file, duration, id) {
  return new Promise(resolve => {
    const player = spawn(
      'python3',
      [script, 'airplay', JSON.stringify(speaker), file],
      {
        stdio: ['ignore', 'pipe', 'inherit'],
        timeout: (duration + 35) * 1000,
      },
    );
    const key = id + speaker.id;
    players.set(key, player);
    player.once('close', () => players.delete(key));
    const lines = createInterface({ input: player.stdout });
    const connectDeadline = setTimeout(() => {
      player.kill();
      resolve(false);
    }, 22_000);
    lines.on('line', line => {
      if (line !== 'playing') return;
      clearTimeout(connectDeadline);
      resolve(true);
    });
    player.once('error', error => {
      clearTimeout(connectDeadline);
      console.warn('AirPlay:', speaker.name, error.message);
      resolve(false);
    });
    player.once('exit', status => {
      clearTimeout(connectDeadline);
      if (status !== 0)
        console.warn('AirPlay stream ended with an error:', speaker.name);
      resolve(false);
    });
  });
}

export async function playSpeakers(speakers, id, file, duration, live = false) {
  const native = speakers.filter(speaker => speaker.via !== 'airplay');
  const airPlay = speakers.filter(speaker => speaker.via === 'airplay');
  const path = live ? 'api/sleep/live' : 'sleep-audio';
  const url = `${audioBase}/${path}/${id}.mp3`;
  const network = native.length
    ? helper([
        'play',
        JSON.stringify(native),
        url,
        live ? 'live' : 'file',
      ]).catch(error => {
        console.warn('LAN speaker playback:', error.message);
        return native.map(speaker => speaker.id);
      })
    : [];
  const streams = airPlay.map(async speaker =>
    (await startAirPlay(speaker, file, duration, id)) ? [] : [speaker.id],
  );
  const failed = (await Promise.all([network, ...streams])).flat();
  return speakers.filter(speaker => failed.includes(speaker.id));
}

export function canSetVolume(speaker) {
  return speaker.via === 'sonos' || speaker.via === 'cast';
}

export function speakerVolumes(speakers) {
  return helper(['volumes', JSON.stringify(speakers.filter(canSetVolume))]);
}

export function setSpeakerVolume(speaker, level) {
  return helper(['volume', JSON.stringify(speaker), String(level)]);
}

export async function stopSpeakers(speakers, id) {
  for (const speaker of speakers) players.get(id + speaker.id)?.kill();
  const native = speakers.filter(canSetVolume);
  return native.length ? helper(['stop', JSON.stringify(native), id]) : [];
}
