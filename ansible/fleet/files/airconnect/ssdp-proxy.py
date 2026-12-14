#!/usr/bin/env python3
"""SSDP proxy: make the Homewerks bathroom fans discoverable on the server VLAN.

The fans' UPnP stack (MUZO/LinkPlay, "Linux/4.9.118") ignores M-SEARCH from any
address outside its own subnet, so Music Assistant (192.168.90.165, VLAN 90) can't
discover them as DLNA renderers, even with multicast relayed. This proxy runs on
CT 703, which has a leg in both VLANs:

  * every SEARCH_INTERVAL s it M-SEARCHes on eth0 (VLAN 20), where the fans DO answer,
    and keeps the latest response per USN for the fans listed in FAN_UUIDS. The search
    goes to the multicast group AND unicast to each FAN_IPS address: a fan's Wi-Fi
    multicast reception can silently die (Main Bathroom, 2026-12-14: no reply to
    multicast M-SEARCH or mDNS from 08:05 until a power cycle) while it still answers
    unicast M-SEARCH, so without the unicast probe it would age out of Music Assistant;
  * it answers M-SEARCH arriving on eth1 (VLAN 90) with those responses, unchanged
    (LOCATION still points at the fan, so the control point talks to the fan directly);
  * it multicasts ssdp:alive NOTIFYs for them on eth1 every NOTIFY_INTERVAL s, and
    ssdp:byebye when a fan stops answering or the proxy stops.

Discovery only: it never carries control or audio traffic. Stdlib only.
"""
import email.utils
import select
import signal
import socket
import struct
import sys
import time

IOT_IP = "192.168.20.12"      # eth0
SRV_IP = "192.168.90.5"       # eth1
GROUP = ("239.255.255.250", 1900)
FAN_UUIDS = {                 # match by device UUID, not IP (survives re-addressing)
    "uuid:FF97F005-02B7-64F3-EA80-52EDFF97F005",  # Master Bathroom
    "uuid:FF97F005-9B08-61C8-C523-47B5FF97F005",  # Main Bathroom
}
# Unicast M-SEARCH targets (UniFi fixed-IP reservations; also nftables set fans4).
# Matching stays by UUID above, so a wrong IP here only costs the unicast fallback.
FAN_IPS = ("192.168.20.70", "192.168.20.247")
SEARCH_INTERVAL = 60
NOTIFY_INTERVAL = 60
MAX_AGE = 300                 # what we advertise; a dead fan ages out of MA in 5 min
STALE_AFTER = 3 * SEARCH_INTERVAL

def log(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)

def parse(data):
    lines = data.decode(errors="ignore").split("\r\n")
    hdr = {}
    for l in lines[1:]:
        k, _, v = l.partition(":")
        if k:
            hdr[k.strip().upper()] = v.strip()
    return lines[0], hdr

# devices[usn] = {"st":..., "location":..., "server":..., "seen": t}
devices = {}

def search_iot(sock):
    for st in ("ssdp:all",):
        msg = ("M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\n"
               'MAN: "ssdp:discover"\r\nMX: 2\r\nST: %s\r\n\r\n' % st).encode()
        sock.sendto(msg, GROUP)
        for ip in FAN_IPS:
            try:
                sock.sendto(msg, (ip, GROUP[1]))
            except OSError as e:  # e.g. no route while the fan is off; keep going
                log("unicast M-SEARCH to", ip, "failed:", e)

def handle_iot_response(data, addr):
    first, h = parse(data)
    if not first.startswith("HTTP/1.1 200"):
        return
    usn = h.get("USN", "")
    if usn.split("::")[0] not in FAN_UUIDS or "LOCATION" not in h:
        return
    new = usn not in devices
    devices[usn] = {"st": h.get("ST", ""), "location": h["LOCATION"],
                    "server": h.get("SERVER", "Linux UPnP/1.0"), "seen": time.time()}
    if new:
        log("learned", addr[0], usn)

def response_for(usn, d):
    return ("HTTP/1.1 200 OK\r\nCACHE-CONTROL: max-age=%d\r\nDATE: %s\r\nEXT:\r\n"
            "LOCATION: %s\r\nSERVER: %s\r\nST: %s\r\nUSN: %s\r\n\r\n" % (
                MAX_AGE, email.utils.formatdate(usegmt=True), d["location"],
                d["server"], d["st"], usn)).encode()

def notify(sock, usn, d, nts):
    extra = ("CACHE-CONTROL: max-age=%d\r\nLOCATION: %s\r\nSERVER: %s\r\n" % (
        MAX_AGE, d["location"], d["server"])) if nts == "ssdp:alive" else ""
    msg = ("NOTIFY * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\n%sNT: %s\r\nNTS: %s\r\n"
           "USN: %s\r\n\r\n" % (extra, d["st"], nts, usn)).encode()
    sock.sendto(msg, GROUP)

def handle_msearch(sock, data, addr):
    first, h = parse(data)
    if not first.startswith("M-SEARCH"):
        return
    st = h.get("ST", "")
    for usn, d in list(devices.items()):
        if st in ("ssdp:all", d["st"]) or (st.startswith("uuid:") and usn.startswith(st)):
            sock.sendto(response_for(usn, d), addr)

def main():
    # eth0: our own M-SEARCHes and the fans' unicast replies.
    iot = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
    iot.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_IF, socket.inet_aton(IOT_IP))
    iot.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 2)
    iot.bind((IOT_IP, 0))
    # eth1: listen for M-SEARCH on the group (shared port 1900 with airupnp on eth0).
    lst = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
    lst.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    lst.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEPORT, 1)
    lst.bind(("239.255.255.250", 1900))
    lst.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP,
                   struct.pack("4s4s", socket.inet_aton(GROUP[0]), socket.inet_aton(SRV_IP)))
    lst.setsockopt(socket.IPPROTO_IP, socket.IP_PKTINFO, 1)
    # eth1: sender for NOTIFYs and M-SEARCH replies (source 192.168.90.5).
    out = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
    out.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_IF, socket.inet_aton(SRV_IP))
    out.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 2)
    out.bind((SRV_IP, 0))

    def bye(*_):
        for usn, d in list(devices.items()):
            notify(out, usn, d, "ssdp:byebye")
        log("byebye sent, exiting")
        sys.exit(0)
    signal.signal(signal.SIGTERM, bye)
    signal.signal(signal.SIGINT, bye)

    log("started")
    next_search = next_notify = 0.0
    while True:
        now = time.time()
        if now >= next_search:
            search_iot(iot)
            next_search = now + SEARCH_INTERVAL
            for usn, d in list(devices.items()):
                if now - d["seen"] > STALE_AFTER:
                    notify(out, usn, d, "ssdp:byebye")
                    del devices[usn]
                    log("expired", usn)
        if now >= next_notify and devices:
            for usn, d in devices.items():
                notify(out, usn, d, "ssdp:alive")
            next_notify = now + NOTIFY_INTERVAL
        r, _, _ = select.select([iot, lst], [], [], 1.0)
        for s in r:
            if s is iot:
                data, addr = iot.recvfrom(4096)
                handle_iot_response(data, addr)
            else:
                data, anc, _, addr = lst.recvmsg(4096, socket.CMSG_SPACE(12))
                # only answer searches that arrived on eth1 (server VLAN)
                ifaddr = None
                for lvl, typ, cd in anc:
                    if lvl == socket.IPPROTO_IP and typ == socket.IP_PKTINFO:
                        ifaddr = socket.inet_ntoa(cd[4:8])
                if ifaddr == SRV_IP or addr[0].startswith("192.168.90."):
                    handle_msearch(out, data, addr)

if __name__ == "__main__":
    main()
