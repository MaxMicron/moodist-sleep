"""Check the Moodist template against the image and repository before publishing."""
from pathlib import Path
from xml.etree import ElementTree as ET

root = Path(__file__).resolve().parents[1]
profile = ET.parse(root / 'ca_profile.xml').getroot()
template = root / 'templates/moodist-sleep.xml'
app = ET.parse(template).getroot()
assert profile.tag == 'CommunityApplications' and profile.findtext('Profile').strip()
assert app.tag == 'Container' and app.get('version') == '2'
for field in ('Name', 'Overview', 'Project', 'Support', 'Category', 'WebUI', 'Requires'):
    assert app.findtext(field, '').strip(), field
assert app.findtext('Network') == 'host' and app.findtext('Privileged') == 'false'
raw = 'https://raw.githubusercontent.com/MaxMicron/moodist-sleep/main/'
assert app.findtext('TemplateURL') == raw + template.relative_to(root).as_posix()
icon = app.findtext('Icon')
assert icon == profile.findtext('Icon') and icon.startswith(raw)
assert (root / icon[len(raw):]).is_file()
assert (root / 'LICENSE').is_file()
image, tag = app.findtext('Repository').rsplit(':', 1)
assert image == 'ghcr.io/maxmicron/moodist-sleep'
assert tag == 'beta' and app.findtext('Beta') == 'true'
config = {item.get('Target'): item for item in app.findall('Config')}
assert len(config) == len(app.findall('Config'))
assert config['/audio'].get('Mode') == 'rw'
assert config['MOODIST_MEDIA_BASE_URL'].get('Required') == 'true'
assert not config['MOODIST_MEDIA_BASE_URL'].text
port = config['MOODIST_WEB_PORT'].text
assert app.findtext('WebUI') == f'http://[IP]:[PORT:{port}]/'
assert config['MOODIST_API_UPSTREAM'].text == '127.0.0.1:' + config['MOODIST_API_PORT'].text
print('Profile, template, image reference, paths, ports and icon checked.')
