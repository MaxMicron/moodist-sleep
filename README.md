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

The speaker popup includes the playback time and fade length. The timer begins when the rendered mix starts playing. You can close Moodist once you see that the mix is preparing. The server mixes the ambient layers, volumes, master volume, and swell settings into one temporary MP3 and sends it to the speakers. Separate radio, lo-fi, and tone tools have their own playback. For the browser timer, use **Menu → Sleep Timer**.

## Self-host on Unraid or another Linux Docker host

Clone the fork, copy `.env.example` to `.env`, and edit `MOODIST_MEDIA_BASE_URL` to use your server's LAN IP and web port. Run `docker compose up --build -d` and open that address. Port 8080 is the default. To enable direct discovery, leave `MOODIST_LAN_DISCOVERY=1` as shown in the example. The containers use host networking so discovery can receive the network's multicast traffic, and the mixer API listens on loopback. Speakers must be able to reach the advertised audio URL. Moodist is intended for a trusted LAN.

| Speakers | Discovery and playback |
| --- | --- |
| Sonos | Direct discovery and playback. Moodist uses the coordinator for rooms already grouped in Sonos. |
| Google Cast, Nest, and Google Home | Direct discovery and playback, including existing Google Cast groups. |
| HomePod and other AirPlay speakers | Detected on the LAN. Set up [Music Assistant’s AirPlay provider](https://www.music-assistant.io/player-support/airplay/) and connect Music Assistant to [Home Assistant](https://www.home-assistant.io/integrations/music_assistant/) to send audio. |
| Amazon Echo | Available through Music Assistant’s [experimental Alexa provider](https://www.music-assistant.io/player-support/alexa/) via Home Assistant. This provider requires a custom Alexa skill and HTTPS. |

To discover bridge players, set `HA_URL` and `HA_TOKEN` in `.env` using a Home Assistant long-lived access token. Keep that token on your server. Moodist adds available Home Assistant audio players that support media playback. For a specific player that needs Music Assistant's queue handling, add its entity to `MOODIST_SPEAKERS` with `via: "music-assistant"`; see the example. Use Music Assistant 2.10.3 or newer for direct audio URLs.

For Music Assistant players, turn off **Autoplay** and **Repeat** on the target queue so it returns to silence at the end. Moodist replaces that speaker's queue with the sleep mix. To stop early, use the speaker controls in Home Assistant, Music Assistant, or the speaker’s own app.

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
