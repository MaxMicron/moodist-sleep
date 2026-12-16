"""Discover and control speakers on the same LAN."""

import asyncio
import json
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from threading import Lock
from uuid import UUID
from xml.etree import ElementTree

import pyatv
import pychromecast
import requests
import soco
from pyatv.const import Protocol
from pychromecast.discovery import CastBrowser, SimpleCastListener
from zeroconf import IPVersion, Zeroconf

UPNP = "{urn:schemas-upnp-org:device-1-0}"


def discover_cast():
    with Zeroconf(ip_version=IPVersion.V4Only) as zeroconf:
        browser = CastBrowser(SimpleCastListener(), zeroconf)
        browser.start_discovery()
        try:
            time.sleep(3)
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
                for device in list(browser.devices.values())
            ]
        finally:
            browser.stop_discovery()


def sonos_at(address):
    try:
        response = requests.get(f"http://{address}:1400/xml/device_description.xml", timeout=1.5)
        response.raise_for_status()
        device = ElementTree.fromstring(response.content).find(f"{UPNP}device")
        if device is None or "sonos" not in (device.findtext(f"{UPNP}manufacturer") or "").lower():
            return None
        uid = (device.findtext(f"{UPNP}UDN") or "").removeprefix("uuid:")
        name = device.findtext(f"{UPNP}roomName")
        if not uid or not name:
            return None
        return {"id": f"sonos:{uid}", "name": name, "via": "sonos", "host": address}
    except (requests.RequestException, ElementTree.ParseError):
        return None


def discover_sonos():
    return [
        device
        for speaker in soco.discover(timeout=3) or ()
        if (device := sonos_at(speaker.ip_address))
    ]


async def scan_airplay(hosts=None):
    return await pyatv.scan(
        asyncio.get_running_loop(),
        timeout=3,
        hosts=hosts,
        protocol=Protocol.RAOP,
    )


def discover_airplay():
    devices = asyncio.run(scan_airplay())
    return [
        {
            "id": f"airplay:{device.identifier}",
            "name": device.name,
            "via": "airplay",
            "host": str(device.address),
        }
        for device in devices if device.identifier
    ]


def discover():
    results = []
    with ThreadPoolExecutor(max_workers=3) as pool:
        futures = [pool.submit(scan) for scan in (discover_cast, discover_sonos, discover_airplay)]
        for future in futures:
            try:
                results.extend(future.result())
            except Exception as error:
                print(f"Speaker discovery failed: {error}", file=sys.stderr)

    # The Sonos direct HTTP API may be reachable when its SSDP advertisements are not.
    # Reuse the addresses actually discovered by AirPlay instead of scanning the subnet.
    sonos_hosts = {device["host"] for device in results if device["via"] == "sonos"}
    fallback_hosts = {device["host"] for device in results if device["via"] == "airplay"} - sonos_hosts
    with ThreadPoolExecutor(max_workers=12) as pool:
        results.extend(device for device in pool.map(sonos_at, fallback_hosts) if device)
    sonos_hosts.update(device["host"] for device in results if device["via"] == "sonos")
    return [device for device in results if device["via"] != "airplay" or device["host"] not in sonos_hosts]


def open_cast(device):
    cast = pychromecast.get_chromecast_from_host(
        (device["host"], device["port"], UUID(device["id"].split(":", 1)[1]),
         device["model"], device["name"]),
        tries=2, timeout=5,
    )
    try:
        cast.wait(timeout=8)
    except Exception:
        cast.disconnect()
        raise
    return cast


def volume(device, level=None):
    if device["via"] == "sonos":
        speaker = soco.SoCo(device["host"])
        if level is not None:
            speaker.volume = level
        return speaker.volume if level is None else level

    cast = open_cast(device)
    try:
        if level is not None:
            cast.set_volume(level / 100)
            return level
        return round(cast.status.volume_level * 100)
    finally:
        cast.disconnect()


def volumes(devices):
    def get(device):
        try:
            return {"id": device["id"], "name": device["name"], "level": volume(device)}
        except Exception as error:
            print(f"Volume unavailable for {device['name']}: {error}", file=sys.stderr)
            return None

    with ThreadPoolExecutor(max_workers=12) as pool:
        return [entry for entry in pool.map(get, devices) if entry is not None]


def stop(devices, session):
    def dispatch(device):
        try:
            # A room may have moved on to another source.
            marker = session + ".mp3"
            if device["via"] == "sonos":
                speaker = soco.SoCo(device["host"]).group.coordinator
                media = speaker.avTransport.GetMediaInfo([("InstanceID", 0)])
                if marker in (media.get("CurrentURI") or ""):
                    speaker.stop()
            else:
                cast = open_cast(device)
                try:
                    controller = cast.media_controller
                    controller.block_until_active(timeout=5)
                    if marker in (controller.status.content_id or ""):
                        controller.stop()
                        time.sleep(0.3)
                finally:
                    cast.disconnect()
        except Exception as error:
            print(f"Stop failed: {error}", file=sys.stderr)
            return device["id"]

    with ThreadPoolExecutor(max_workers=12) as pool:
        return [item for item in pool.map(dispatch, devices) if item]


def play(devices, url, live):
    sonos_rooms = set()
    lock = Lock()

    def dispatch(device):
        try:
            if device["via"] == "sonos":
                speaker = soco.SoCo(device["host"]).group.coordinator
                with lock:
                    if speaker.uid in sonos_rooms:
                        return None
                    speaker.play_uri(url, title="Moodist", force_radio=live)
                    sonos_rooms.add(speaker.uid)
            else:
                cast = open_cast(device)
                try:
                    cast.media_controller.play_media(
                        url, "audio/mpeg", title="Moodist", stream_type="LIVE" if live else "BUFFERED",
                    )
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


async def stream_airplay(device, file):
    identifier = device["id"].split(":", 1)[1]
    configs = await scan_airplay([device["host"]])
    config = next((item for item in configs if identifier in item.all_identifiers), None)
    if config is None:
        raise RuntimeError("AirPlay receiver is no longer available")
    player = await pyatv.connect(config, asyncio.get_running_loop(), protocol=Protocol.RAOP)
    try:
        stream = asyncio.create_task(player.stream.stream_file(file))
        done, _ = await asyncio.wait([stream], timeout=4)
        if done:
            await stream
        print("playing", flush=True)
        await stream
    finally:
        for task in player.close():
            await task


if __name__ == "__main__":
    if sys.argv[1] == "discover":
        print(json.dumps(discover()))
    elif sys.argv[1] == "stop":
        print(json.dumps(stop(json.loads(sys.argv[2]), sys.argv[3])))
    elif sys.argv[1] == "play":
        print(json.dumps(play(json.loads(sys.argv[2]), sys.argv[3], sys.argv[4] == "live")))
    elif sys.argv[1] == "volumes":
        print(json.dumps(volumes(json.loads(sys.argv[2]))))
    elif sys.argv[1] == "volume":
        print(json.dumps({"level": volume(json.loads(sys.argv[2]), int(sys.argv[3]))}))
    elif sys.argv[1] == "airplay":
        asyncio.run(stream_airplay(json.loads(sys.argv[2]), sys.argv[3]))
