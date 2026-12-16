import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { createLiveMix, renderMix } from './mix.mjs';

const run = promisify(execFile);
test('round-trip custom sounds and render stereo generators', async t => {
  const root = await mkdtemp(join(tmpdir(), 'moodist-library-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const restored = join(root, 'restored');
  await mkdir(restored);
  const zip = join(root, 'sounds.zip');
  const library = (dir, ...args) =>
    run('python3', ['server/library.py', dir, ...args]);
  await library(
    root,
    'upload',
    'public/sounds/noise/brown-noise.wav',
    'Test noise',
    'noise',
  );
  const [id] = Object.keys(
    JSON.parse(await readFile(join(root, 'index.json'))),
  );
  await assert.rejects(library(root, 'move', 'unused', '', 'invalid', id));
  await library(root, 'move', 'unused', '', 'tinnitus', id);
  await library(root, 'backup', zip);
  await library(restored, 'restore', zip);
  await library(restored, 'restore', zip);
  const items = JSON.parse(await readFile(join(restored, 'index.json')));
  assert.deepEqual(Object.values(items), [
    { label: 'Test noise', category: 'tinnitus' },
  ]);
  const file = Object.keys(items)[0] + '.mp3';
  const legacy = join(root, 'legacy');
  await mkdir(legacy);
  await run('python3', [
    '-c',
    `import json,sys,zipfile
with zipfile.ZipFile(sys.argv[1],'w') as z:
    z.writestr('moodist-v1.json',json.dumps({sys.argv[2]:'Old upload'}))
    z.write(sys.argv[3],sys.argv[2]+'.mp3')`,
    zip,
    id,
    join(root, file),
  ]);
  await library(legacy, 'restore', zip);
  assert.deepEqual(JSON.parse(await readFile(join(legacy, 'index.json')))[id], {
    label: 'Old upload',
    category: 'nature',
  });
  assert.deepEqual(
    await readFile(join(root, file)),
    await readFile(join(restored, file)),
  );
  await assert.rejects(library(restored, 'restore', join(root, file)));
  for (const kind of ['binaural', 'isochronic']) {
    const output = join(root, kind + '.mp3');
    await renderMix({
      layers: [
        { file: 'tones/' + kind + '/100/10', volume: 0.5, swell: false },
      ],
      countdown: 1,
      fade: 0,
      output,
    });
    const { stdout } = await run(
      'ffmpeg',
      [
        '-v',
        'error',
        '-i',
        output,
        '-ac',
        '2',
        '-ar',
        '8000',
        '-f',
        's16le',
        '-',
      ],
      { encoding: 'buffer' },
    );
    let energy = 0,
      diff = 0;
    for (let i = 0; i < stdout.length; i += 4) {
      const l = stdout.readInt16LE(i),
        r = stdout.readInt16LE(i + 2);
      energy += l * l;
      diff += (l - r) ** 2;
    }
    assert.ok(energy > 1e6);
    assert.equal(diff > energy * 0.5, kind === 'binaural');
  }
});

test('left and right outputs isolate hard-panned sounds and handle motion', async t => {
  const root = await mkdtemp(join(tmpdir(), 'pan-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const [side, pan, motion, audible] of [
    ['left', 100, 'manual', false],
    ['right', 100, 'manual', true],
    ['left', -100, 'manual', true],
    ['right', -100, 'manual', false],
    ['left', 0, 'shift', true],
    ['right', 0, 'random', true],
  ]) {
    const output = join(root, 'pan.mp3');
    await renderMix({
      side,
      layers: [
        {
          path: 'noise',
          file: 'public/sounds/noise/pink-noise.wav',
          pan,
          motion,
          volume: 0.6,
        },
      ],
      countdown: 1,
      fade: 0,
      output,
    });
    const { stdout } = await run(
      'ffmpeg',
      [
        '-v',
        'error',
        '-i',
        output,
        '-ac',
        '1',
        '-ar',
        '8000',
        '-f',
        's16le',
        '-',
      ],
      { encoding: 'buffer' },
    );
    assert.equal(
      stdout.some(x => x !== 0),
      audible,
    );
  }
});

test('live edits accept a fractional countdown with rounding noise', async t => {
  const options = {
    layers: [{ file: 'public/sounds/noise/pink-noise.wav', volume: 0.3, pan: 0 }],
    countdown: 15,
    fade: 1,
  };
  const mix = createLiveMix(options);
  t.after(() => mix.stop());
  const stream = new PassThrough();
  stream.writeHead = stream.flushHeaders = () => {};
  stream.resume();
  mix.add(stream);
  assert.equal(await mix.firstAudio, true);
  // Without rounding, the new encoder timeout would be 45992.00000000001.
  assert.equal(mix.update({ ...options, countdown: 14.992 }), true);
});
