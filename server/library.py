"""Import bounded local audio and round-trip Moodist's own ZIP format."""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import zipfile

root = Path(sys.argv[1])
action = sys.argv[2]
source = Path(sys.argv[3])
index = root / 'index.json'
items = json.loads(index.read_text()) if index.exists() else {}
limit = 512 * 1024**2
formats = 'mp3,wav,flac,ogg,mov,mp4,m4a,3gp,3g2,mj2,aac,matroska,webm'


def convert(path, output, restore=False):
    # Seekable local input for M4A, with playlist demuxers and network access disabled.
    subprocess.run([
            'ffmpeg', '-nostdin', '-v', 'error', '-xerror', '-protocol_whitelist', 'file',
            '-format_whitelist', 'mp3' if restore else formats, '-i', str(path),
            '-map', '0:a:0', '-map_metadata', '-1', '-vn', '-threads', '2',
            '-ar', '44100', '-ac', '2', '-t', '1801',
            *(['-f', 'null', '-'] if restore else ['-c:a', 'libmp3lame', '-b:a', '256k', str(output)])
        ], check=True, timeout=180)
    duration = float(subprocess.check_output([
        'ffprobe', '-v', 'error', '-f', 'mp3', '-show_entries', 'format=duration',
        '-of', 'csv=p=0', str(output)
    ], timeout=10))
    if not 0.1 <= duration <= 1800.1:
        raise ValueError('Invalid duration')


def digest(path):
    with path.open('rb') as file:
        return hashlib.file_digest(file, 'sha256').hexdigest()


def label(value):
    if not isinstance(value, str) or not value.strip() or len(value)>100 or not value.isprintable():
        raise ValueError('Invalid name')
    return value.strip()


categories = {'nature', 'rain', 'animals', 'urban', 'places', 'transport',
              'noise', 'asmr', 'holiday', 'meditation', 'tinnitus'}


def track(value):
    if isinstance(value, str):
        return {'label': label(value), 'category': 'nature'}
    if not isinstance(value, dict) or value.get('category') not in categories:
        raise ValueError('Invalid category')
    return {'label': label(value['label']), 'category': value['category']}


items = {key: track(value) for key, value in items.items()}
if action == 'backup':
    with zipfile.ZipFile(source, 'w', compression=zipfile.ZIP_STORED) as archive:
        archive.writestr('moodist-v2.json', json.dumps(items))
        for key in items:
            archive.write(root / (key+'.mp3'), key+'.mp3')
    sys.exit()

with tempfile.TemporaryDirectory(dir=root) as temp:
    temp = Path(temp)
    files = {}
    if action == 'move':
        key = sys.argv[6]
        items[key] = track({'label': items[key]['label'], 'category': sys.argv[5]})
    elif action == 'upload':
        metadata = track({'label': sys.argv[4], 'category': sys.argv[5]})
        output = temp / 'audio.mp3'
        convert(source, output)
        key = digest(output)
        files[key] = output
        items.setdefault(key, metadata)
    elif action == 'restore':
        with zipfile.ZipFile(source) as archive:
            entries = archive.infolist()
            if len(entries)>101 or any(e.compress_type != zipfile.ZIP_STORED for e in entries):
                raise ValueError('Invalid archive')
            manifest = 'moodist-v2.json' if 'moodist-v2.json' in archive.namelist() else 'moodist-v1.json'
            if archive.getinfo(manifest).file_size > 180000:
                raise ValueError('Invalid manifest')
            saved = json.loads(archive.read(manifest))
            if not isinstance(saved, dict) or len(saved)+1 != len(entries):
                raise ValueError('Invalid manifest')
            for key, name in saved.items():
                if not re.fullmatch('[a-f0-9]{64}', key):
                    raise ValueError('Invalid ID')
                entry = archive.getinfo(key+'.mp3')
                if entry.file_size > 60*1024**2 or entry.compress_size != entry.file_size:
                    raise ValueError('Invalid track')
                path = temp / (key+'.mp3')
                path.write_bytes(archive.read(entry))
                if digest(path) != key:
                    raise ValueError('Invalid checksum')
                if key not in items:
                    convert(path, path, True)
                    files[key] = path
                    items[key] = track(name)
    else:
        raise ValueError('Unknown action')

    if len(items)>100 or sum((files.get(k) or root/(k+'.mp3')).stat().st_size for k in items)>limit:
        raise ValueError('Library full')
    for key, path in files.items():
        path.replace(root/(key+'.mp3'))
    manifest = temp/'index.json'
    manifest.write_text(json.dumps(items))
    manifest.replace(index)
