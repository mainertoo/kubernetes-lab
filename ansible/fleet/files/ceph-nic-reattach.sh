#!/bin/bash
# Managed by ansible/fleet/playbooks/pve_usb_ceph_nic_reattach.yml
#
# Put the USB Ceph NIC back into its bridge when it (re)appears.
#
# pve-ugreen, pve-s13 and pve-mac reach the Ceph public network
# (192.168.99.0/24) through a USB NIC that is the only port of vmbr9. ifupdown2
# does not react to hotplug. When the NIC shows up after networking.service has
# run (cold boot: pve-s13, pve-ugreen; 16 minutes late on pve-mac, 2026-12-11)
# or drops off the bus and comes back (pve-ugreen 2026-11-24, nine days without
# Ceph), the netdev stays admin-DOWN and outside the bridge until someone runs
# `ifreload -a`.
#
# Started by udev (99-usb-ceph-nic-reattach.rules) through
# ceph-nic-reattach.service every time the NIC appears. Safe to run by hand:
# on a healthy host it reports "nothing to do".
#
# The NIC name is read from the bridge's bridge-ports line, so this file is the
# same on every host. Override with CEPH_BRIDGE / CEPH_NIC for a test.
set -u
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

BRIDGE="${CEPH_BRIDGE:-vmbr9}"
NIC="${CEPH_NIC:-$(awk -v b="$BRIDGE" '$1=="iface" && $2==b {f=1; next} $1=="iface" {f=0} f && $1=="bridge-ports" {print $2; exit}' /etc/network/interfaces)}"
log() { logger -t ceph-nic-reattach -- "$*"; echo "$*"; }

if [ -z "$NIC" ]; then
    log "FAILED: no bridge-ports found for ${BRIDGE} in /etc/network/interfaces"
    exit 1
fi

attached() {
    [ "$(basename "$(readlink "/sys/class/net/${NIC}/master" 2>/dev/null)" 2>/dev/null)" = "${BRIDGE}" ] \
        && [ "$(cat "/sys/class/net/${BRIDGE}/carrier" 2>/dev/null)" = "1" ]
}

# The adapter enumerates twice within ~10 s (cdc_ncm first, then r8152), so let
# it settle, then keep checking for a minute in case it bounces again.
for attempt in 1 2 3 4 5 6; do
    sleep 10
    if [ ! -e "/sys/class/net/${NIC}" ]; then
        log "attempt ${attempt}: ${NIC} not present yet"
        continue
    fi
    if attached; then
        log "attempt ${attempt}: ${NIC} is in ${BRIDGE} with carrier, nothing to do"
        exit 0
    fi
    log "attempt ${attempt}: ${NIC} not attached to ${BRIDGE}, bringing it up and running ifreload -a"
    ip link set "${NIC}" up
    sleep 3
    ifreload -a
    sleep 3
    if attached; then
        log "attempt ${attempt}: ${NIC} re-attached to ${BRIDGE}"
        exit 0
    fi
done

log "FAILED: ${NIC} is still not attached to ${BRIDGE} after 6 attempts"
exit 1
