<div align="center">
  <img src="assets/banner.png" alt="Moodist+Sleep — Ambient sounds for focus, calm and sleep, with the Japanese Temple background" />
</div>

# Moodist+Sleep

Build a sleep mix, send it to your speakers and close your phone or laptop. A single Docker container runs the mixer and sleep timer without Home Assistant or Music Assistant.

**Original project** · [MAZE (@remvze)](https://github.com/remvze) created [Moodist](https://github.com/remvze/moodist), an open-source ambient sound mixer for focus and calm. Thanks to MAZE and the [upstream contributors](https://github.com/remvze/moodist/graphs/contributors) for the app, its design, and the original sound library.

**Independent fork** · [Mark Seaton (@MaxMicron)](https://github.com/MaxMicron) maintains this version. I wanted to fall asleep to a mix on my bedroom speakers without leaving a phone or computer running. With this fork, a home server plays the mix, and any device on the same trusted network can control it.

[Original Moodist website](https://moodist.mvze.net) · [Upstream source](https://github.com/remvze/moodist) · [Install this fork](#self-host-on-unraid-or-another-linux-docker-host)

## Changes by Mark Seaton

[View the fork changelog](CHANGELOG.md#changelog)

- **Speaker playback** — Discover Sonos, Google Cast and compatible AirPlay speakers, save groups and control Sonos or Cast volume.
- **Shared sessions** — Start a mix on one device, edit it from another and let the server handle the countdown and adjustable fade. Supported speakers receive a live mix.
- **Stereo mixer** — Assign left, right or both channels to each speaker. Pan individual sounds manually or use Shift and Random for movement.
- **Sound categories** — Browse ASMR, Holiday, Meditation and Tinnitus. Each sound belongs to one category.
- **Custom sounds** — Choose a category when uploading, move tracks later and keep their categories when backing up or restoring a ZIP.
- **Backgrounds** — Choose from 16 new scenes and the original artwork, or select Automatic to match the mix. The banner above shows Japanese Temple.
- **Tone playback** — Send Moodist’s existing binaural beat and isochronic tone generators to speakers alongside ambient sounds.
- **Self-hosting and performance** — Package the web app, mixer and speaker drivers in one Docker container for Unraid or Linux. Reduce startup downloads by loading fewer icons and caching sounds on demand.

This fork started from [upstream commit 11c0be2](https://github.com/remvze/moodist/commit/11c0be2200116a3635880d600fd6953899cc51a3). [Compare the changes](https://github.com/MaxMicron/moodist-sleep/compare/11c0be2200116a3635880d600fd6953899cc51a3...main).

## Original Moodist features

- 84 curated ambient sounds you can layer into custom soundscapes.
- Smooth fade transitions on play/stop and sleep timer shutdown.
- Shareable mixes via URL with one-click import.
- Presets to save, rename, delete, and instantly reapply mixes.
- Built-in binaural beat and isochronic tone generators.
- Built-in breathing exercise, Pomodoro, countdown, todo, and notepad tools.
- Installable PWA with offline caching.
- Open-source and self-hostable with Docker.

## Personalize your mixer

### Backgrounds

Choose **Background** under the homepage title. Each browser remembers its own choice independently of shared speaker playback. Midnight Cabin is the default. The other options are Kyoto Rain, Moonlit Ocean, Snowy Mountain, Flower Meadow, Inside the Cabin, Christmas Tree, Halloween, Park Bench, Deep in the Woods, River Stream, Tropical Beach, Tropical Forest, Volcano, Arctic, Japanese Temple and the original artwork.

**Automatic** follows your mix. Ocean sounds take priority, followed by rain and thunder. Other matches include River Stream for waterfalls, Inside the Cabin for campfires and Japanese Temple for singing bowls. Unmatched mixes use Midnight Cabin.

### Sound categories

Each built-in sound has one home in the mixer and search. Favourites are shortcuts to those same controls. Look in ASMR for typing and paper, Holiday for fireworks and footsteps in snow, Meditation for singing bowls and wind chimes, and Tinnitus for white, pink and brown noise. Noise contains mechanical and electronic textures. Windshield Wipers is under Transport.

## Sleep timer and speakers

From the main sound mixer, use **Send to speaker** beside Play/Pause. Pick one or more discovered speakers. Give a selection a group name to save it in that browser. Each speaker can receive the left channel, the right channel or both. Separate speakers can start at slightly different times. Choose a native speaker group as a single output for synchronized playback when your speaker system supports it.

The speaker popup includes the playback time and fade length. The timer begins when the rendered mix starts playing. You can close Moodist once you see that the mix is preparing. For Sonos and Google Cast, the server can mix your layers and stream the resulting MP3 as it plays, including the fade. AirPlay and devices that do not accept the live stream use a temporary audio file. Choose a Sonos or Google Cast speaker to set its volume before sending a mix, or reopen **Speakers** while it plays. Radio and lo-fi have separate playback controls. For the browser timer, use **Menu → Sleep Timer**.

Any device with access to this server can control active speaker sessions. Keep it on a trusted LAN. Open Moodist to load the playing mix, edit sounds or use **Stop**. Choose among simultaneous sessions in **Speakers**. Live edits restart the sound loops on the existing stream and preserve the fade deadline. Speaker buffering can delay changes. For rendered files, stop and resend. Sessions survive browser closure but end when the container restarts.

### Custom sounds and speaker tones

Expand **Custom sounds** above the sound cards. Select one category for the upload batch. Each file appears in that category and search. Use **Move uploaded sounds** to change its category later. Older uncategorized backups default to Nature. Upload MP3, WAV, FLAC, Ogg, M4A, AAC or WebM audio, optionally naming a single upload. Imports become 44.1 kHz stereo 256 kbps MP3. Moodist keeps converted tracks and labels under /audio/custom. Mount /audio on persistent storage when replacing the container. Limits are 100 MB and 30 minutes per input, 100 tracks and 512 MiB of converted audio. Keep original recordings separately.

**Download ZIP** saves converted files, labels and category assignments. **Restore ZIP** accepts the unmodified Moodist archive, verifies hashes and merges by content. It excludes timers, speaker groups, presets and slider positions. Use only on a trusted network. Anyone who can reach Moodist can upload, restore, download and control playback.

In Menu, choose Binaural Beat or Isochronic Tone, set the frequencies, then choose **Send to speaker** or **Apply to speaker mix**. Start and Stop in the tone dialog control the local preview. Use **Speakers** for each remote tone's volume or removal. The server mixes stereo tones with selected sounds into the existing 128 kbps MP3 output. A single room speaker cannot isolate the left and right signals like headphones.

### Stereo mixer

Select an ambient or custom sound. Drag its pan dial up or right to move right, down or left to move left. Arrow keys adjust the balance. L, Both and R instantly set the endpoints or centre. Shift sweeps back and forth once per minute. Random moves irregularly. Swell is independent.

In **Send to speaker**, check speakers, assign Left, Right or Both and save a named group. Left and Right each duplicate that channel to both drivers on their assigned speakers. Both sends stereo. Assignments are saved with the group in this browser and shared with other devices during playback. Stop before changing the output assignments. Choose independently controllable rooms. Existing hardware stereo pairs should use Both. Separate network receivers buffer independently, so tight stereo synchronization is not guaranteed.

## Self-host on Unraid or another Linux Docker host

**Unraid beta in preparation.** See the [Community Apps setup and release checklist](UNRAID.md) for template settings, local testing and publication status. Until the beta image is public, use the source build below.

Moodist runs as one Docker container with the web app, audio renderer, speaker discovery, and playback drivers included. Use host networking on Linux so Moodist can receive local speaker advertisements. Set `MOODIST_MEDIA_BASE_URL` to your server's LAN IP and web port so Sonos and Cast receivers can fetch the generated audio.

```sh
git clone https://github.com/MaxMicron/moodist-sleep.git
cd moodist-sleep
docker build -t moodist:local .
docker run -d --name Moodist --restart unless-stopped --network host \
  -e MOODIST_MEDIA_BASE_URL=http://192.168.1.10:8080 \
  -v moodist-audio:/audio moodist:local
```

Change the example IP to your server's address, then open that URL. With Compose, copy `.env.example` to `.env`, edit the IP, and run `docker compose up --build -d`. The default web port is 8080. Set `MOODIST_WEB_PORT` if you need a different one, and use the same port in `MOODIST_MEDIA_BASE_URL`.

| Speakers | Discovery and playback |
| --- | --- |
| Sonos | Moodist sends audio directly using the Sonos LAN API. A Sonos discovered through AirPlay is matched to its local Sonos API where available. |
| Google Cast, Nest, and Google Home | Discovered and played to directly, including pre-existing Cast groups. |
| HomePod and compatible AirPlay speakers | Moodist streams audio directly. Receivers that require account pairing or a password may reject playback. |
| Amazon Echo | Echo devices do not offer a generic LAN audio receiver for this standalone container. |

To verify your setup, select two ambient sounds, set one minute of playback and a ten-second fade, and send the mix. To stop early, select **Stop** in Moodist. For logs, run `docker logs Moodist`.

## Contributing

For changes specific to this fork, see the [contributing guide](CONTRIBUTING.md) and open a pull request against [MaxMicron/moodist-sleep](https://github.com/MaxMicron/moodist-sleep).

## Support the original author

You can [star the original Moodist repository](https://github.com/remvze/moodist) or [support MAZE on Buy Me a Coffee](https://buymeacoffee.com/remvze).

## License

Original code © 2023 MAZE. This fork retains the [MIT License](LICENSE) and the original copyright notice.

### Third-Party Assets

Some sounds used in this project are sourced from third-party providers and **are subject to different licenses**:

- Sounds licensed under the **Pixabay Content License**: [Pixabay Content License](https://pixabay.com/service/license-summary/)
- Sounds licensed under **CC0**: [Creative Commons Zero License](https://creativecommons.org/publicdomain/zero/1.0/)
