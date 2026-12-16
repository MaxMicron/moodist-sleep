import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const script = fileURLToPath(new URL('./lan-speakers.py', import.meta.url));
const audioBase = process.env.MOODIST_MEDIA_BASE_URL?.replace(/\/+$/, '');
const homeAssistant = process.env.HA_URL?.replace(/\/+$/, '');
const token = process.env.HA_TOKEN;
const scanLan = process.env.MOODIST_LAN_DISCOVERY === '1';
const configured = JSON.parse(process.env.MOODIST_SPEAKERS || '[]');

for (const speaker of configured) {
  if (
    !/^media_player\.[a-z0-9_]+$/.test(speaker.id) ||
    typeof speaker.name !== 'string' ||
    !speaker.name.trim() ||
    !['home-assistant', 'music-assistant'].includes(speaker.via)
  )
    throw new Error('Invalid speaker in MOODIST_SPEAKERS');
}
if ((configured.length || scanLan || (homeAssistant && token)) && !audioBase) {
  throw new Error('Set MOODIST_MEDIA_BASE_URL for speaker playback');
}

async function helper(args) {
  const { stdout, stderr } = await run('python3', [script, ...args], {
    timeout: 28_000,
  });
  if (stderr.trim()) console.warn(stderr.trim());
  return JSON.parse(stdout);
}

async function ha(path, options = {}) {
  const response = await fetch(`${homeAssistant}/api/${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Home Assistant returned HTTP ${response.status}`);
  }
  return response.json();
}

async function discoverHa() {
  if (!homeAssistant || !token) return [];
  const states = await ha('states');
  return states
    .filter(
      ({ entity_id, state, attributes }) =>
        entity_id.startsWith('media_player.') &&
        state !== 'unavailable' &&
        state !== 'unknown' &&
        attributes.supported_features & 512 &&
        attributes.device_class !== 'tv',
    )
    .map(({ entity_id, attributes }) => ({
      id: entity_id,
      name: attributes.friendly_name || entity_id,
      via: 'home-assistant',
      group: (attributes.group_members?.length || 0) > 1,
    }));
}

let known = new Map();
let scannedAt = 0;
let scan;

export async function discoverSpeakers() {
  if (Date.now() - scannedAt < 8_000) return known;
  if (!scan) {
    scan = (async () => {
      const discovered = await Promise.allSettled([
        scanLan ? helper(['discover']) : [],
        discoverHa(),
      ]);
      const entries = [...configured];
      for (const result of discovered) {
        if (result.status === 'fulfilled') entries.push(...result.value);
        else console.warn('Speaker discovery:', result.reason.message);
      }
      const merged = new Map(entries.map(speaker => [speaker.id, speaker]));
      for (const speaker of configured) {
        merged.set(speaker.id, { ...merged.get(speaker.id), ...speaker });
      }
      const playableNames = new Set(
        [...merged.values()]
          .filter(speaker => speaker.available !== false)
          .map(speaker => speaker.name.trim().toLowerCase()),
      );
      known = new Map(
        [...merged].filter(
          ([, speaker]) =>
            speaker.available !== false ||
            !playableNames.has(speaker.name.trim().toLowerCase()),
        ),
      );
      scannedAt = Date.now();
      return known;
    })().finally(() => {
      scan = undefined;
    });
  }
  return scan;
}

export async function playSpeakers(speakers, id) {
  const url = `${audioBase}/sleep-audio/${id}.mp3`;
  const native = speakers.filter(speaker =>
    ['cast', 'sonos'].includes(speaker.via),
  );
  const bridged = speakers.filter(speaker => !native.includes(speaker));
  const bridgePlay = bridged.map(async speaker => {
    try {
      const musicAssistant = speaker.via === 'music-assistant';
      await ha(
        musicAssistant
          ? 'services/music_assistant/play_media'
          : 'services/media_player/play_media',
        {
          method: 'POST',
          body: JSON.stringify(
            musicAssistant
              ? {
                  entity_id: speaker.id,
                  media_id: url,
                  media_type: 'track',
                  enqueue: 'replace',
                  radio_mode: false,
                }
              : {
                  entity_id: speaker.id,
                  media_content_id: url,
                  media_content_type: 'audio/mpeg',
                },
          ),
        },
      );
      return [];
    } catch (error) {
      console.warn('Speaker playback:', speaker.name, error.message);
      return [speaker.id];
    }
  });
  const nativePlay = native.length
    ? helper(['play', JSON.stringify(native), url]).catch(error => {
        console.warn('LAN speaker playback:', error.message);
        return native.map(speaker => speaker.id);
      })
    : [];
  const failed = (await Promise.all([nativePlay, ...bridgePlay])).flat();
  return speakers
    .filter(speaker => failed.includes(speaker.id))
    .map(speaker => speaker.name);
}
