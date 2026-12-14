# Phase B STAGE 2 — zone policies.
#
# UniFi auto-created predefined per-zone-pair defaults when ZBF activated:
#   Internal -> Internal/External/Gateway/Vpn/Dmz = ALLOW  (untouched)
#   Internal -> {IoT,Cameras,Untrusted}           = BLOCK  (we override below)
#   {IoT,Cameras,Untrusted} -> *                  = BLOCK  (we add allows below)
# UniFi ZBF is NOT purely stateful for cross-zone return traffic — an ALLOW only
# permits the forward direction. Without auto_allow_return_traffic, the device's
# REPLY (e.g. IoT->Internal) hits the "Block All" and the connection times out.
# So Internal->{IoT,Untrusted,Cameras} MUST set auto_allow_return_traffic so Home
# Assistant (and any Internal host) can actually talk to segmented devices. This
# only allows ESTABLISHED return traffic — it does NOT let a segmented zone
# initiate new connections into Internal.

# internal_dns (["192.168.1.50", "192.168.1.53"]) is defined in vlans.tf and reused
# here — both AdGuard resolvers live in the Internal zone (.50 on pve-mac, .53 on
# pve-ugreen/off-rack). The .1 gateway resolver is a Gateway-zone host, reached via
# the predefined Gateway UDP allow, so it's not listed here.

# --- Internal (Mgmt/Trusted/K8s/Ceph) may initiate into the segmented zones ---
# (needed for Home Assistant -> IoT control, admin access, camera viewing).
resource "unifi_firewall_zone_policy" "internal_to_iot" {
  name                      = "Internal to IoT"
  action                    = "ALLOW"
  auto_allow_return_traffic = true
  source                    = { zone_id = data.unifi_firewall_zone.internal.id }
  destination               = { zone_id = unifi_firewall_zone.iot.id }
}

resource "unifi_firewall_zone_policy" "internal_to_untrusted" {
  name                      = "Internal to Untrusted"
  action                    = "ALLOW"
  auto_allow_return_traffic = true
  source                    = { zone_id = data.unifi_firewall_zone.internal.id }
  destination               = { zone_id = unifi_firewall_zone.untrusted.id }
}

resource "unifi_firewall_zone_policy" "internal_to_cameras" {
  name                      = "Internal to Cameras"
  action                    = "ALLOW"
  auto_allow_return_traffic = true
  source                    = { zone_id = data.unifi_firewall_zone.internal.id }
  destination               = { zone_id = unifi_firewall_zone.cameras.id }
}

# --- Internet (to External). Cameras intentionally OMITTED -> no internet. ---
resource "unifi_firewall_zone_policy" "iot_to_internet" {
  name        = "IoT to Internet"
  action      = "ALLOW"
  source      = { zone_id = unifi_firewall_zone.iot.id }
  destination = { zone_id = data.unifi_firewall_zone.external.id }
}

resource "unifi_firewall_zone_policy" "untrusted_to_internet" {
  name        = "Untrusted to Internet"
  action      = "ALLOW"
  source      = { zone_id = unifi_firewall_zone.untrusted.id }
  destination = { zone_id = data.unifi_firewall_zone.external.id }
}

# --- DNS to AdGuard (.1.50) so the segmented zones can resolve (DHCP hands out
#     .1.50 as resolver). Narrow allow to that host:53 only. ---
resource "unifi_firewall_zone_policy" "iot_dns" {
  name        = "IoT DNS to AdGuard"
  action      = "ALLOW"
  protocol    = "tcp_udp"
  source      = { zone_id = unifi_firewall_zone.iot.id }
  destination = { zone_id = data.unifi_firewall_zone.internal.id, ips = local.internal_dns, port = "53" }
}

resource "unifi_firewall_zone_policy" "untrusted_dns" {
  name        = "Untrusted DNS to AdGuard"
  action      = "ALLOW"
  protocol    = "tcp_udp"
  source      = { zone_id = unifi_firewall_zone.untrusted.id }
  destination = { zone_id = data.unifi_firewall_zone.internal.id, ips = local.internal_dns, port = "53" }
}

resource "unifi_firewall_zone_policy" "cameras_dns" {
  name        = "Cameras DNS to AdGuard"
  action      = "ALLOW"
  protocol    = "tcp_udp"
  source      = { zone_id = unifi_firewall_zone.cameras.id }
  destination = { zone_id = data.unifi_firewall_zone.internal.id, ips = local.internal_dns, port = "53" }
}

# --- Block segmented zones from the gateway's MANAGEMENT services (router UI / SSH).
#     The predefined "Allow All <zone>->Gateway" (needed for DHCP) otherwise exposes
#     the UDM admin login to Guest/IoT clients. These zones need NO TCP to the
#     gateway (DHCP is UDP; DNS goes to AdGuard in Internal; internet is forwarded),
#     so blocking all TCP to the Gateway zone kills the UI/SSH while leaving DHCP and
#     routing intact. Cameras omitted (UniFi Protect needs gateway access). ---
data "unifi_firewall_zone" "gateway" { name = "Gateway" }

resource "unifi_firewall_zone_policy" "untrusted_block_gw_mgmt" {
  name        = "Untrusted block gateway TCP"
  action      = "BLOCK"
  protocol    = "tcp"
  source      = { zone_id = unifi_firewall_zone.untrusted.id }
  destination = { zone_id = data.unifi_firewall_zone.gateway.id }
}

resource "unifi_firewall_zone_policy" "iot_block_gw_mgmt" {
  name        = "IoT block gateway TCP"
  action      = "BLOCK"
  protocol    = "tcp"
  source      = { zone_id = unifi_firewall_zone.iot.id }
  destination = { zone_id = data.unifi_firewall_zone.gateway.id }
}

# --- IoT (VLAN 20) -> Spoolman, via the Traefik LB in the K8s pool (VLAN 90, Internal
#     zone). The QIDI Max 4 runs Klipper/Moonraker; Moonraker's [spoolman] component
#     connects OUTBOUND from the printer to Spoolman's API to decrement spool weight as
#     a print runs. That direction is IoT->Internal, which the predefined default blocks.
#     Narrow single-host allow, same shape as the DNS rules above — and a single IP, so
#     it sidesteps the provider's no-range/no-CIDR limit that deferred the Kids rule.
#     No auto_allow_return_traffic needed: Traefik's reply is Internal->IoT, already
#     covered by internal_to_iot above (same reason the DNS allows work without it).
#     DNS for spoolman.lab.mainertoo.com already resolves via the iot_dns rule.
resource "unifi_firewall_zone_policy" "iot_to_spoolman" {
  name        = "IoT to Spoolman (Traefik)"
  action      = "ALLOW"
  protocol    = "tcp"
  source      = { zone_id = unifi_firewall_zone.iot.id }
  destination = { zone_id = data.unifi_firewall_zone.internal.id, ips = [local.traefik_lb], port = "443" }
}

# --- Apple home hubs (Apple TV + HomePods) live on IoT so they share one L2 with the
#     Thread border router (MR4U) and matter-server: every border router of a Thread
#     network advertises fc00::/7, so a BR whose LAN can't route back to the Matter
#     controller black-holes replies (measured 2026-09-22 with the hubs on IPv6-less
#     VLAN 10). See wiki apps/home-iot/thread.
#     On IoT, AirPlay/HomeKit flows the hub opens back to phones (timing, remote,
#     handoff) and the Apple TV's Plex/Jellyfin traffic are IoT->Internal and would hit
#     the default block. This restores exactly the access the hubs had as Trusted
#     clients, matched by MAC so it survives re-addressing. Destination is the whole
#     Internal zone because the provider's ips field rejects CIDRs — no wider than the
#     hubs' previous Trusted membership.
resource "unifi_firewall_zone_policy" "apple_hubs_to_internal" {
  name   = "Apple hubs to Internal"
  action = "ALLOW"
  source = {
    zone_id = unifi_firewall_zone.iot.id
    client_macs = [
      "ec:a9:07:2b:52:6b", # Apple TV — Entertainment Room (wired, Mason 16-port p8)
      "04:99:b9:73:c9:65", # HomePod — Kitchen
      "04:99:b9:6a:df:8a", # HomePod — Living Room
      "04:99:b9:74:ff:2e", # HomePod — Living Room 2
    ]
  }
  destination = { zone_id = data.unifi_firewall_zone.internal.id }
}

# --- AirConnect (CT 703, 192.168.20.12) bridges AirPlay 1 to the Homewerks bathroom fan
#     speakers (UPnP). In AirPlay 1 the RECEIVER sends NTP-style timing requests (and
#     resend requests on the control port) to the sender's ephemeral UDP ports — an
#     IoT->Internal flow the default blocks. Without it airupnp logs "NTP not acquired
#     yet", never starts the stream, and the fan plays silence. UDP only (the optional
#     TCP DACP remote-control channel is not needed), matched by the CT's fixed MAC.
#     Destination is the whole Internal zone because the provider's ips field rejects
#     CIDRs and senders are any phone/Mac on Trusted. Wiki smart-home/devices/bathroom-fans-homewerks.
resource "unifi_firewall_zone_policy" "airconnect_to_internal" {
  name     = "AirConnect to Internal (AirPlay timing)"
  action   = "ALLOW"
  protocol = "udp"
  source = {
    zone_id     = unifi_firewall_zone.iot.id
    client_macs = ["bc:24:11:20:07:03"] # CT 703 airconnect @ pve-mammoth
  }
  destination = { zone_id = data.unifi_firewall_zone.internal.id }
}

# --- Homewerks bathroom fans (LinkPlay/MUZO UPnP renderers) -> Music Assistant.
#     MA (hostNetwork, pinned to k3s worker-2 = 192.168.90.165) discovers them as DLNA
#     renderers through ssdp-proxy on CT 703 (eth1 = 192.168.90.5; the fans ignore
#     off-subnet M-SEARCH). The fans then need IoT->Internal to MA only: GENA event
#     callbacks (TCP) and pulling the audio stream (TCP 8097). Matched by
#     the fans' MACs, destination pinned to MA's node IP. Wiki smart-home/devices/bathroom-fans-homewerks.
resource "unifi_firewall_zone_policy" "bathroom_fans_to_music_assistant" {
  name   = "Bathroom fans to Music Assistant (DLNA)"
  action = "ALLOW"
  source = {
    zone_id = unifi_firewall_zone.iot.id
    client_macs = [
      "00:22:6c:0a:b2:ec", # Master Bathroom fan (192.168.20.70)
      "00:22:6c:2c:79:32", # Main Bathroom fan (192.168.20.247)
    ]
  }
  destination = { zone_id = data.unifi_firewall_zone.internal.id, ips = ["192.168.90.165"] }
}

# --- Music Assistant must NOT use the bathroom fans' LinkPlay HTTPS API (TCP 443).
#     MA's WiiM/LinkPlay provider auto-discovers every `_linkplay._tcp` device (it has no
#     per-device exclude; its only setting is extra IPs) and polls the device's HTTPS API.
#     On these Homewerks fans (MUZO Cobblestone module) a hung TLS poll stalls the audio
#     pipeline mid-song (glitch -> silence -> unavailable; proven 2026-12-14 via the MA
#     pod's TCP send queue on :8097). The fans play from MA as plain DLNA players, which
#     never touch 443. REJECT (not BLOCK) so the probe fails at once and the provider
#     logs "not a controllable LinkPlay device" instead of waiting on a timeout.
#     Source = k3s worker-2 (MA + HA, both hostNetwork). Nothing else there uses 443 on
#     the fans: the HACS homewerks_smart_fan integration uses 8899/59152/49152 only.
#     Fan IPs are UniFi fixed-IP reservations. Lets MA's WiiM provider be re-enabled for
#     real WiiM devices. Drop this once MA's WiiM provider can exclude devices.
#     Wiki smart-home/devices/bathroom-fans-homewerks.
resource "unifi_firewall_zone_policy" "music_assistant_reject_fan_linkplay_https" {
  name     = "Reject Music Assistant to bathroom fans HTTPS (LinkPlay)"
  action   = "REJECT"
  protocol = "tcp"
  source = {
    zone_id = data.unifi_firewall_zone.internal.id
    ips     = ["192.168.90.165"] # k3s worker-2 (Music Assistant, hostNetwork)
  }
  destination = {
    zone_id = unifi_firewall_zone.iot.id
    ips = [
      "192.168.20.70",  # Master Bathroom fan (fixed IP)
      "192.168.20.247", # Main Bathroom fan (fixed IP)
    ]
    port = "443"
  }
}

# Internal -> IoT has two custom policies; the reject must be evaluated before the
# broad "Internal to IoT" allow, or the allow matches first and the reject never fires.
resource "unifi_firewall_zone_policy_order" "internal_to_iot" {
  source_zone_id      = data.unifi_firewall_zone.internal.id
  destination_zone_id = unifi_firewall_zone.iot.id
  before_predefined_ids = [
    unifi_firewall_zone_policy.music_assistant_reject_fan_linkplay_https.id,
    unifi_firewall_zone_policy.internal_to_iot.id,
  ]
}

locals {
  # Traefik's MetalLB address (metallb-system/mainertoo-l2-pool 192.168.90.180-.199).
  # Everything on *.lab.mainertoo.com is fronted here, so this one host is all a
  # segmented zone needs to reach an in-cluster service by name over TLS.
  traefik_lb = "192.168.90.180"
}

# --- Kids (VLAN 40) -> MetalLB media pool: DEFERRED to a follow-up. The provider's
#     ips field takes pure IPs only (no range/CIDR), so the .180-.199 pool needs a
#     UniFi address group (unifi_firewall_group + ip_group_id). Add once the exact
#     media LB IPs Kids need are confirmed. Until then Kids->Internal stays blocked.
