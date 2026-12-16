<div align="center">
  <img src="/assets/banner.png" alt="Moodist Logo Banner" />
  <h2>Moodist 🌲</h2>
  <p>Ambient sounds for focus and calm.</p>
  <a href="https://moodist.mvze.net">Visit <strong>Moodist</strong></a> | <a href="https://buymeacoffee.com/remvze">Buy Me a Coffee</a>
  <br/><br/>
  <div>
    <a href="https://gitviews.com/">
      <img src="https://gitviews.com/repo/remvze/moodist.svg" alt="Repo Views" />
    </a>
  </div>
</div>

---

## Features

- 84 curated ambient sounds you can layer into custom soundscapes.
- Smooth fade transitions on play/stop and sleep timer shutdown.
- Shareable mixes via URL with one-click import.
- Presets to save, rename, delete, and instantly reapply mixes.
- Built-in binaural beat and isochronic tone generators.
- Built-in breathing exercise, Pomodoro, countdown, todo, and notepad tools.
- Installable PWA with offline caching.
- Open-source and self-hostable with Docker.
- And much more!

## Sleep timer and speakers

From the main sound mixer, use **Send to speaker** beside Play/Pause. Pick one or more discovered speakers. Give a selection a group name to save it in that browser. A group built in Moodist sends the same mix to multiple outputs, and separate speakers can start at slightly different times. Choose a native speaker group as a single output for synchronized playback when your speaker system supports it.

The speaker popup includes the playback time and fade length. The timer begins when the rendered mix starts playing. You can close Moodist once you see that the mix is preparing. For Sonos and Google Cast, the server can mix your layers and stream the resulting MP3 as it plays, including the fade. AirPlay and devices that do not accept the live stream use a temporary audio file. Choose a Sonos or Google Cast speaker to set its volume before sending a mix, or reopen **Speakers** while it plays. Separate radio, lo-fi, and tone tools have their own playback. For the browser timer, use **Menu → Sleep Timer**.

Any device with access to this server can control active speaker sessions. Keep it on a trusted LAN. Open Moodist to load the playing mix, edit sounds or use **Stop**. Choose among simultaneous sessions in **Speakers**. Live edits restart the sound loops on the existing stream and preserve the fade deadline. Speaker buffering can delay changes. For rendered files, stop and resend. Sessions survive browser closure but end when the container restarts.

## Self-host on Unraid or another Linux Docker host

Moodist runs as one Docker container with the web app, audio renderer, speaker discovery, and playback drivers included. Use host networking on Linux so Moodist can receive local speaker advertisements. Set `MOODIST_MEDIA_BASE_URL` to your server's LAN IP and web port so Sonos and Cast receivers can fetch the generated audio.

```sh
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

To verify your setup, select two ambient sounds, set one minute of playback and a ten-second fade, and send the mix. To stop early, use your speaker's controls. For logs, run `docker logs Moodist`.

## Contributing

Please check [CONTRIBUTING.md](CONTRIBUTING.md) file.

## Support Moodist

Please give a star if you liked this project.

You can also [Buy Me a Coffee](https://buymeacoffee.com/remvze) to help me maintain Moodist.

## License

This project is licensed under the **MIT License** - see the [LICENSE](LICENSE) file for details.

### Third-Party Assets

Some sounds used in this project are sourced from third-party providers and **are subject to different licenses**:

- Sounds licensed under the **Pixabay Content License**: [Pixabay Content License](https://pixabay.com/service/license-summary/)
- Sounds licensed under **CC0**: [Creative Commons Zero License](https://creativecommons.org/publicdomain/zero/1.0/)

### Custom sounds and speaker tones

Expand **Custom sounds** above the sound cards. Upload MP3, WAV, FLAC, Ogg, M4A, AAC or WebM audio, optionally naming a single upload. Imports become 44.1 kHz stereo 256 kbps MP3. Moodist keeps converted tracks and labels under /audio/custom. Mount /audio on persistent storage when replacing the container. Limits are 100 MB and 30 minutes per input, 100 tracks and 512 MiB of converted audio. Keep original recordings separately.

**Download ZIP** saves converted files and labels. **Restore ZIP** accepts the unmodified Moodist archive, verifies hashes and merges by content. It excludes timers, speaker groups, presets and slider positions. Use only on a trusted network. Anyone who can reach Moodist can upload, restore, download and control playback.

In Menu, choose Binaural Beat or Isochronic Tone, set the frequencies, then choose **Send to speaker** or **Apply to speaker mix**. Start and Stop in the tone dialog control the local preview. Use **Speakers** for each remote tone's volume or removal. The server mixes stereo tones with selected sounds into the existing 128 kbps MP3 output. A single room speaker cannot isolate the left and right signals like headphones.

### Stereo mixer

Select an ambient or custom sound. Drag its pan dial up or right to move right, down or left to move left. Arrow keys adjust the balance. L, Both and R instantly set the endpoints or centre. Shift sweeps back and forth once per minute. Random moves irregularly. Swell is independent.

In **Send to speaker**, check speakers, assign Left, Right or Both and save a named group. Left and Right each duplicate that channel to both drivers on their assigned speakers. Both sends stereo. Assignments are saved with the group in this browser and shared with other devices during playback. Stop before changing the output assignments. Choose independently controllable rooms. Existing hardware stereo pairs should use Both. Separate network receivers buffer independently, so tight stereo synchronization is not guaranteed.
