import { execFile, spawn } from 'node:child_process';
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
          .filter(
            entry =>
              entry.isFile() &&
              (entry.name.endsWith('.mp3') ||
                (name === 'noise' &&
                  /^(white|pink|brown)-noise\.wav$/.test(entry.name))),
          )
          .map(entry => [
            `sounds/${name}/${entry.name}`,
            join(root, name, entry.name),
          ]);
      }),
  );
  return new Map(files.flat());
}

function panFilter(layer, seed, offset) {
  if (!layer.pan && !layer.motion) return '';
  const time = '(t+' + Math.max(0, offset) + ')';
  let balance = String((layer.pan ?? 0) / 100);
  if (layer.motion === 'shift') balance = 'sin(2*PI*' + time + '/60)';
  if (layer.motion === 'random') {
    const phase =
      seed + Array.from(layer.path).reduce((a, c) => a + c.charCodeAt(0), 0);
    balance =
      'sin(1.9*sin(' +
      time +
      '*0.29+' +
      phase +
      ')+sin(' +
      time +
      '*0.73+' +
      phase / 3 +
      '))';
  }
  // Match a stereo panner: move the opposite channel across as it fades.
  const left =
    'if(gte(ld(0),0),val(0)*cos(ld(0)*PI/2),val(0)-val(1)*sin(ld(0)*PI/2))';
  const right =
    'if(lte(ld(0),0),val(1)*cos(ld(0)*PI/2),val(1)+val(0)*sin(ld(0)*PI/2))';
  const init = 'st(0,' + balance + ');';
  return ",aeval='" + init + left + '|' + init + right + "':c=stereo";
}

function mixCommand(
  { layers, countdown, fade, side = 'both', seed = 0, offset = 0 },
  output,
  live = false,
) {
  const args = ['-nostdin', '-hide_banner', '-loglevel', 'error', '-y'];
  const filters = [];
  const channels = [];
  for (const [index, layer] of layers.entries()) {
    if (live) args.push('-re');
    if (layer.file.startsWith('tones/')) {
      const [, kind, base, beat] = layer.file.split('/');
      const sine = f => '0.1*sin(2*PI*' + f + '*t)';
      const pulse = sine(+base) + '*gt(sin(2*PI*' + Number(beat) + '*t)\\,0)';
      const signal =
        kind === 'binaural'
          ? sine(+base - beat / 2) + '|' + sine(+base + beat / 2)
          : pulse + '|' + pulse;
      args.push('-f', 'lavfi', '-i', 'aevalsrc=' + signal + ':s=44100');
    } else args.push('-stream_loop', '-1', '-i', layer.file);
    const gain = layer.swell
      ? `volume='${layer.volume}*(0.7+0.3*cos(2*PI*t/10))':eval=frame`
      : `volume=${layer.volume}`;
    const channel = `[layer${index}]`;
    filters.push(
      '[' +
        index +
        ':a]aformat=sample_rates=44100:channel_layouts=stereo,' +
        gain +
        panFilter(layer, seed, offset) +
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
      (side === 'both'
        ? ''
        : side === 'left'
          ? ',pan=stereo|c0=c0|c1=c0'
          : ',pan=stereo|c0=c1|c1=c1') +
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
  );
  if (live)
    args.push(
      '-reservoir',
      '0',
      '-write_xing',
      '0',
      '-id3v2_version',
      '0',
      '-flush_packets',
      '1',
    );
  return [...args, output];
}

export async function renderMix(options) {
  await run('ffmpeg', mixCommand(options, options.output), {
    timeout: 20 * 60 * 1000,
  });
}

export function createLiveMix(options) {
  const listeners = new Set();
  const history = [];
  const maxBuffer = 64 * 1024;
  let buffered = 0;
  let encoder;
  let closed = false;
  let started = false;
  let markStarted;
  const firstAudio = new Promise(resolve => {
    markStarted = resolve;
  });

  function finish() {
    closed = true;
    markStarted(false);
    for (const listener of listeners) listener.end();
    listeners.clear();
    history.length = 0;
  }

  function add(response, head) {
    if (closed || listeners.size >= 24) return false;
    response.writeHead(200, {
      'Content-Type': 'audio/mpeg',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
    });
    if (head) {
      response.end();
      return true;
    }
    response.flushHeaders();
    listeners.add(response);
    response.once('close', () => listeners.delete(response));
    for (const chunk of history) response.write(chunk);
    if (!encoder) encode(options);
    return true;
  }

  function encode(options) {
    encoder = spawn('ffmpeg', mixCommand(options, 'pipe:1', true), {
      stdio: ['ignore', 'pipe', 'inherit'],
      // Live edits carry fractional seconds. Node requires whole milliseconds.
      timeout: Math.round((options.countdown + options.fade + 30) * 1000),
    });
    const current = encoder;
    encoder.stdout.on('data', chunk => {
      if (closed || current !== encoder) return;
      if (!started) {
        started = true;
        markStarted(true);
      }
      history.push(chunk);
      buffered += chunk.length;
      while (buffered > maxBuffer && history.length > 1) {
        buffered -= history.shift().length;
      }
      for (const listener of listeners) {
        if (listener.writableLength > maxBuffer) listener.destroy();
        else listener.write(chunk);
      }
    });
    encoder.once('close', () => current === encoder && finish());
    encoder.once('error', error => {
      console.error('Live mix failed:', error.message);
      if (current === encoder) finish();
    });
  }

  return {
    add,
    firstAudio,
    update(next) {
      if (closed || !started) return false;
      encoder.kill();
      history.length = 0;
      buffered = 0;
      encode(next);
      return true;
    },
    stop() {
      encoder?.kill();
      finish();
    },
  };
}
