"""Govee H1310 ceiling fan command frames (pure functions, no Home Assistant imports).

Every frame is the plain 20-byte Govee command: the payload, zero-padded to 19 bytes, then
the XOR of those 19 bytes. It is sent base64-encoded inside a LAN API `ptReal` message.
All of these were tested on a real H1310 on 2026-12-21, watched from the room:

    33 36 <light> <on>         light 00 = bottom light, 01 = top ring; on 00/01
    33 31 02 <reverse>         fan direction: 01 reverse, 00 forward
    33 05 15 01 R G B 00 00 00 00 00 <mask lo> <mask hi>
                               colour the zones in the mask: bit 0 = bottom light,
                               bits 1-8 = the top ring's eight sections

Fan on/speed (`33 31 01 0N`) also works, but Matter's percentage reaches all six speeds,
so the integration does not need it. `33 31 00 xx` does NOT stop the fan.
"""

from __future__ import annotations

import base64
import json

BOTTOM = 0
TOP = 1
RING_ZONES = tuple(range(1, 9))  # top ring sections 1-8
ALL_ZONES = (0, *RING_ZONES)


def frame(payload: bytes | list[int]) -> bytes:
    """Pad to 19 bytes and append the XOR checksum."""
    body = bytes(payload)
    if len(body) > 19:
        raise ValueError(f"frame payload is {len(body)} bytes, max 19")
    body = body + bytes(19 - len(body))
    check = 0
    for b in body:
        check ^= b
    return body + bytes([check])


def ptreal_message(frames: list[bytes]) -> bytes:
    """The LAN API message carrying one or more frames."""
    return json.dumps(
        {"msg": {"cmd": "ptReal", "data": {"command": [base64.b64encode(f).decode() for f in frames]}}}
    ).encode()


def light_power(light: int, on: bool) -> bytes:
    if light not in (BOTTOM, TOP):
        raise ValueError(f"light must be {BOTTOM} (bottom) or {TOP} (top), not {light}")
    return frame([0x33, 0x36, light, 0x01 if on else 0x00])


def direction(reverse: bool) -> bytes:
    return frame([0x33, 0x31, 0x02, 0x01 if reverse else 0x00])


def zone_color(rgb: tuple[int, int, int], zones: list[int] | tuple[int, ...]) -> bytes:
    mask = 0
    for z in zones:
        if z not in ALL_ZONES:
            raise ValueError(f"zone {z} out of range 0-8")
        mask |= 1 << z
    if not mask:
        raise ValueError("no zones given")
    r, g, b = (max(0, min(255, int(v))) for v in rgb)
    return frame([0x33, 0x05, 0x15, 0x01, r, g, b, 0, 0, 0, 0, 0, mask & 0xFF, mask >> 8])


def pattern_frames(colors: list[tuple[int, int, int]]) -> list[bytes]:
    """One colour per top-ring section (8 colours), merged so equal colours share a frame."""
    if len(colors) != len(RING_ZONES):
        raise ValueError(f"a ring pattern needs {len(RING_ZONES)} colours, got {len(colors)}")
    groups: dict[tuple[int, int, int], list[int]] = {}
    for zone, rgb in zip(RING_ZONES, colors):
        groups.setdefault(tuple(rgb), []).append(zone)
    return [zone_color(rgb, zones) for rgb, zones in groups.items()]
