import { execFile } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

export async function listSoundFiles(publicRoot) {
  const root = join(publicRoot, 'sounds');
  const folders = await readdir(root, { withFileTypes: true });
  const files = await Promise.all(
    folders
      .filter(folder => folder.isDirectory() && folder.name !== 'binaural')
      .map(async ({ name }) => {
        const entries = await readdir(join(root, name), {
          withFileTypes: true,
        });
        return entries
          .filter(entry => entry.isFile() && entry.name.endsWith('.mp3'))
          .map(entry => [
            `sounds/${name}/${entry.name}`,
            join(root, name, entry.name),
          ]);
      }),
  );
  return new Map(files.flat());
}

export async function renderMix({ layers, countdown, fade, output }) {
  const args = ['-nostdin', '-hide_banner', '-loglevel', 'error', '-y'];
  const filters = [];
  const channels = [];
  for (const [index, layer] of layers.entries()) {
    args.push('-stream_loop', '-1', '-i', layer.file);
    const gain = layer.swell
      ? `volume='${layer.volume}*(0.7+0.3*cos(2*PI*t/10))':eval=frame`
      : `volume=${layer.volume}`;
    const channel = `[layer${index}]`;
    filters.push(
      '[' +
        index +
        ':a]aformat=sample_rates=44100:channel_layouts=stereo,' +
        gain +
        channel,
    );
    channels.push(channel);
  }
  const fadeFilter = fade ? `,afade=t=out:st=${countdown}:d=${fade}` : '';
  filters.push(
    channels.join('') +
      'amix=inputs=' +
      channels.length +
      ':normalize=0,alimiter=limit=0.95:level=0:latency=1' +
      fadeFilter +
      '[mix]',
  );
  args.push(
    '-filter_complex_threads',
    '2',
    '-filter_complex',
    filters.join(';'),
    '-map',
    '[mix]',
    '-t',
    String(countdown + fade),
    '-c:a',
    'libmp3lame',
    '-b:a',
    '128k',
    '-f',
    'mp3',
    output,
  );
  await run('ffmpeg', args, { timeout: 20 * 60 * 1000 });
}
