import { execFile } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, open, rm, mkdtemp } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';

export async function createLibrary(audioRoot, sounds, reply, sameOrigin) {
  const root = join(audioRoot, 'custom');
  await mkdir(root, { recursive: true });
  let items = {};
  let busy = false;
  async function refresh() {
    try {
      items = JSON.parse(await readFile(join(root, 'index.json'), 'utf8'));
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
    for (const [id, value] of Object.entries(items)) {
      if (typeof value === 'string')
        items[id] = { label: value, category: 'nature' };
    }
    for (const key of Object.keys(items))
      sounds.set('sounds/custom/' + key + '.mp3', join(root, key + '.mp3'));
  }
  await refresh();
  return async function library(request, response, path, query) {
    const action = path.split('/').at(-1);
    if (action === 'library' && request.method === 'GET')
      return reply(response, 200, { items });
    const backup = action === 'backup' && request.method === 'GET';
    if (
      !backup &&
      !(
        request.method === 'POST' &&
        ['upload', 'restore', 'move'].includes(action) &&
        sameOrigin(request) &&
        request.headers['x-moodist'] === 'library'
      )
    )
      return reply(response, 403, { error: 'Open Moodist directly.' });
    if (busy)
      return reply(response, 409, {
        error: 'Library busy. Try again shortly.',
      });
    busy = true;
    let temp;
    try {
      temp = await mkdtemp(join(root, '.work-'));
      const file = join(temp, 'input');
      const name = (new URLSearchParams(query).get('name') || 'Sound').slice(
        0,
        100,
      );
      if (!backup && action !== 'move') {
        const limit = (action === 'upload' ? 100 : 514) * 1024 ** 2;
        if (Number(request.headers['content-length']) > limit)
          return reply(response, 413, {
            error: 'File exceeds the upload limit.',
          });
        const handle = await open(file, 'wx');
        let size = 0;
        try {
          for await (const chunk of request.iterator({
            destroyOnReturn: false,
          })) {
            size += chunk.length;
            if (size > limit) throw new Error('Too large');
            await handle.writeFile(chunk);
          }
        } finally {
          await handle.close();
        }
      }
      await promisify(execFile)(
        'python3',
        [
          fileURLToPath(new URL('./library.py', import.meta.url)),
          root,
          action,
          file,
          name,
          new URLSearchParams(query).get('category') ?? '',
          new URLSearchParams(query).get('id') ?? '',
        ],
        { timeout: action === 'restore' ? 900000 : 200000 },
      );
      if (backup) {
        response.writeHead(200, {
          'Content-Type': 'application/zip',
          'Content-Disposition': 'attachment; filename="Moodist-sounds.zip"',
          'Cache-Control': 'no-store',
        });
        await pipeline(createReadStream(file), response);
      } else {
        await refresh();
        reply(response, 200, { items });
      }
    } catch (e) {
      console.warn('Custom sounds:', e.message.slice(-300));
      if (!response.headersSent)
        reply(response, 400, {
          error:
            action === 'move'
              ? 'Unable to move this sound.'
              : action === 'restore'
                ? 'Restore failed. Use an unmodified Moodist ZIP and check library space.'
                : 'Could not process file. Check format, duration and library space.',
        });
    } finally {
      busy = false;
      if (temp) await rm(temp, { recursive: true, force: true });
    }
  };
}
