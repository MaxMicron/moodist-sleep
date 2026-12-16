# Moodist+Sleep for Unraid

This is an independent fork of [Moodist by MAZE](https://github.com/remvze/moodist), maintained by Mark Seaton. The beta template is prepared for review. A template in GitHub does not mean the image is public or the app is listed yet. Use the [source build](README.md#self-host-on-unraid-or-another-linux-docker-host) until publication.

## Installation settings

Use a trusted LAN. Anyone who can reach this service can control playback, upload audio and download the custom library. Do not forward its ports to the internet. Restrict the web bind address to your LAN interface on a multi-network host.

| Setting | Value |
| --- | --- |
| Container | Moodist-Sleep, Linux x86-64, host networking, no privileged access |
| Audio | Map a dedicated persistent directory such as `/mnt/user/appdata/moodist-sleep/audio` to `/audio` read/write |
| Media URL | Enter the actual LAN URL speakers can reach, for example `http://192.168.1.10:8080` |
| Web UI | TCP 8080 by default. If busy, change the web port, media URL and WebUI link together |
| Internal API | Loopback TCP 18090. If busy, change both the port and upstream, keeping the upstream on 127.0.0.1 |

Use **Send to speaker** with Sonos, Google Cast or compatible AirPlay receivers. Discovery needs local multicast connectivity. A password-protected receiver may reject playback. Independent receivers can drift. For a synchronized pair, use a native speaker group where supported.

Before upgrading an existing source installation, download a custom sound ZIP, finish playback and stop the old container. Reuse the same audio directory. Never run two instances against one directory. Browser settings are tied to the original site address. Updates interrupt active mixes.

## Maintainer release checklist

1. Confirm the bundled audio can be redistributed in the image. The MIT licence covers code. Upstream identifies [Pixabay](https://pixabay.com/service/license-summary/) and [CC0](https://creativecommons.org/publicdomain/zero/1.0/) but does not map each recording to its source. Obtain and retain source URLs, author information and licences for the recordings, including the alarm. Review embedded music or third-party material separately. Replace or exclude anything without sufficient permission. Do not distribute the recordings as a standalone collection.
2. Keep the upstream copyright notice and this fork's credits. Check that GitHub Issues is enabled and the icon and support links work publicly.
3. Run `python3 templates/check.py` and `node --test server/*.test.mjs` with Node 24, FFmpeg, ffprobe and Python 3. The [container workflow](.github/workflows/build_docker.yml) checks pushes to main and manual runs without releasing. It builds for linux/amd64 and tests the local image before publishing on version tags.
4. After review, push an unused tag such as `v1.0.0-beta.1` to this fork. The workflow publishes the version and `ghcr.io/maxmicron/moodist-sleep:beta` using GitHub's built-in token. Stable version tags such as `v1.0.0` update `latest` instead. For a stable listing, change the template channel, beta markers and validator together.
5. Set the [package](https://github.com/MaxMicron/moodist-sleep/pkgs/container/moodist-sleep) visibility to public. Confirm an anonymous pull from a clean machine. Install the [template](templates/moodist-sleep.xml) with a fresh directory. Check the UI, upload and ZIP restore, speaker discovery, playback, remote edits and timer fade. Recreate the container and check that the uploads remain.
6. Sign into the [Community Apps portal](https://ca.unraid.net/submit) and enter `https://github.com/MaxMicron/moodist-sleep`. Run Validate and Scan. Check duplicate matches, the rendered listing, icon, beta label, host mode and storage fields. Resolve issues before submitting for moderation. Repeat validation after XML changes.
7. Monitor [support reports](https://github.com/MaxMicron/moodist-sleep/issues) and maintain compatibility with Unraid. Keep support reports free of private recordings and LAN details.

[Unraid submission guide](https://ca.unraid.net/submit/help) · [Repository profile](ca_profile.xml) · [Changelog](CHANGELOG.md)
