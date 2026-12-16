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

Open **Menu → Sleep Timer**. Choose the playback time and fade in seconds. For example, 30 minutes and a 120-second fade plays at the selected level for 30 minutes, then fades to silence over 2 minutes. A zero-second fade stops immediately. **This device** plays through the browser while the page and audio session are running.

For speaker playback, Moodist renders the selected ambient layers, their volumes, master volume, and swell settings into one temporary MP3. Start the session and wait for **Preparing your mix** before closing the page. The speaker or its audio bridge then plays the finished track from the server. Longer mixes can take a few minutes to prepare. The fade is part of the track and your phone and computer can be off during playback. The server, speaker, and any required bridge stay on. The separate radio, lo-fi, and tone generator tools use their own playback.

## Self-host on Unraid or another Docker host

Clone this fork onto your server and run `docker compose up --build -d` from the repository. Open `http://YOUR-SERVER-IP:8080`. The included Compose configuration runs both the app and the FFmpeg mixer. With no speaker configuration, the browser timer works by itself.

For speakers, copy `.env.example` to `.env` and fill in the settings.

1. Set `HA_URL` to your Home Assistant base URL and `HA_TOKEN` to a Home Assistant long-lived access token. Keep the token in `.env` on your server.
2. Set `MOODIST_MEDIA_BASE_URL` to this Moodist server's LAN URL, including port 8080 for the default Compose setup. Use the server's IP address for Google Cast. The speaker or its bridge must be able to fetch media at that address.
3. In Home Assistant, find each speaker's `media_player.*` entity ID. Set `MOODIST_SPEAKERS` to a JSON list with the ID, the name shown in Moodist, and the integration indicated below. Include only the speakers you have.

| Speaker | Set `via` to | Setup |
| --- | --- | --- |
| Sonos | `home-assistant` | Add the [Sonos integration](https://www.home-assistant.io/integrations/sonos/) and use its media player entity. |
| Google Nest or Chromecast speaker | `home-assistant` | Add the [Google Cast integration](https://www.home-assistant.io/integrations/cast/) and use its media player entity. |
| Apple HomePod | `music-assistant` | Add the [AirPlay provider](https://www.music-assistant.io/player-support/airplay/) in Music Assistant. Add [Music Assistant to Home Assistant](https://www.home-assistant.io/integrations/music_assistant/) and use the Music Assistant media player entity. |
| Amazon Echo | `music-assistant` | Set up the [experimental Alexa provider](https://www.music-assistant.io/player-support/alexa/), including its custom Alexa skill and HTTPS requirements, and use the Music Assistant media player entity in Home Assistant. |

Use Music Assistant 2.10.3 or newer for direct audio URLs. For Music Assistant players, turn off **Autoplay** and **Repeat** on the target queue so it returns to silence at the end. Moodist replaces that speaker's queue with the sleep mix. To stop early, use the speaker controls in Home Assistant, Music Assistant, or the speaker’s own app.

Run `docker compose up --build -d` after editing `.env`. Keep Moodist on your trusted home network. If you set up Alexa, follow its provider instructions to expose the Alexa bridge and required Music Assistant streaming endpoint. Moodist itself can stay on the LAN.

To verify your setup, select two ambient sounds, set a one-minute timer with a ten-second fade, and start it on one speaker. Close the page once the job has been accepted. Listen for both layers, the fade, and silence after the track. For logs, run `docker compose logs sleep moodist`.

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
