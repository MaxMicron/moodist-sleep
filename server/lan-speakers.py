"""Discover and control local speakers using their supported protocols."""

import json
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from threading import Lock
from uuid import UUID

import pychromecast
import soco
from pychromecast.discovery import CastBrowser, SimpleCastListener
from zeroconf import IPVersion, ServiceBrowser, Zeroconf

AIRPLAY_SERVICE = "_airplay._tcp.local."


def discover_cast():
    with Zeroconf(ip_version=IPVersion.V4Only) as zeroconf:
        browser = CastBrowser(SimpleCastListener(), zeroconf)
        browser.start_discovery()
        try:
            time.sleep(3)
            devices = list(browser.devices.values())
            return [
                {
                    "id": f"cast:{device.uuid}",
                    "name": device.friendly_name,
                    "via": "cast",
                    "host": device.host,
                    "port": device.port,
                    "model": device.model_name,
                    "group": device.cast_type == "group" or device.model_name == "Google Cast Group",
                }
                for device in devices
            ]
        finally:
            browser.stop_discovery()


def discover_sonos():
    found = []
    for speaker in soco.discover(timeout=3) or ():
        try:
            found.append({
                "id": f"sonos:{speaker.uid}",
                "name": speaker.player_name,
                "via": "sonos",
                "host": speaker.ip_address,
            })
        except Exception as error:
            print(f"Sonos player unavailable: {error}", file=sys.stderr)
    return found


def discover_airplay():
    found = {}
    with Zeroconf(ip_version=IPVersion.V4Only) as zeroconf:
        def update(zeroconf, service_type, name, state_change):
            found[name] = {
                "id": f"airplay:{name}",
                "name": name.removesuffix("." + AIRPLAY_SERVICE),
                "via": "airplay",
                "available": False,
            }

        browser = ServiceBrowser(zeroconf, AIRPLAY_SERVICE, handlers=[update])
        try:
            time.sleep(3)
        finally:
            browser.cancel()
    return list(found.values())


def discover():
    results = []
    with ThreadPoolExecutor(max_workers=3) as pool:
        futures = [pool.submit(scan) for scan in (discover_cast, discover_sonos, discover_airplay)]
        for future in futures:
            try:
                results.extend(future.result())
            except Exception as error:
                print(f"Speaker discovery failed: {error}", file=sys.stderr)
    return results


def play(devices, url):
    sonos_rooms = set()
    lock = Lock()

    def dispatch(device):
        try:
            if device["via"] == "sonos":
                speaker = soco.SoCo(device["host"]).group.coordinator
                with lock:
                    if speaker.uid in sonos_rooms:
                        return None
                    speaker.play_uri(url, title="Moodist")
                    sonos_rooms.add(speaker.uid)
            else:
                cast = pychromecast.get_chromecast_from_host(
                    (device["host"], device["port"], UUID(device["id"].split(":", 1)[1]),
                     device["model"], device["name"]),
                    tries=2, timeout=5,
                )
                try:
                    cast.wait(timeout=8)
                    cast.media_controller.play_media(url, "audio/mpeg", title="Moodist")
                    deadline = time.monotonic() + 12
                    while time.monotonic() < deadline:
                        status = cast.media_controller.status
                        if status.content_id == url and status.player_state in ("PLAYING", "BUFFERING"):
                            break
                        time.sleep(0.25)
                    else:
                        raise RuntimeError("Google Cast did not start the stream")
                finally:
                    cast.disconnect()
        except Exception as error:
            print(f"Playback failed for {device['name']}: {error}", file=sys.stderr)
            return device["id"]
        return None

    with ThreadPoolExecutor(max_workers=12) as pool:
        return [device_id for device_id in pool.map(dispatch, devices) if device_id]


if __name__ == "__main__":
    if sys.argv[1] == "discover":
        print(json.dumps(discover()))
    else:
        devices = json.loads(sys.argv[2])
        print(json.dumps(play(devices, sys.argv[3])))
