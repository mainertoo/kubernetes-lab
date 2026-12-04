# Backup System — Complete Reference

> **Update 2026-11-12 (Kyverno 1.20, CEL policies):** the legacy `volsync-pvc-backup-restore-kopia`
> ClusterPolicy referenced in this document was replaced and no longer exists; Kyverno 1.20 does not run
> legacy policies. Its job is now done by `volsync-pvc-backup-objects` (GeneratingPolicy: Secret/RS/RD),
> `volsync-pvc-restore-datasource` (MutatingPolicy: restore-on-rebuild `dataSourceRef`) and
> `volsync-pvc-restore-checks` (ValidatingPolicy, Audit), all under
> `infrastructure/controllers/kyverno/policies-cel/`. Labels and generated objects are unchanged.
> Details: [label-driven-backups.md](label-driven-backups.md#kyverno-policies-cel-kyverno-120).

> Self-contained reference for the homelab backup system. Designed to survive the loss of any host: every custom script, cron entry, and config file is reproduced verbatim below. Drop into wiki-js as one page, or split by `## ` heading if your wiki prefers smaller pages.
>
> Companion files in this repo: `docs/backup-architecture.md` (longer prose form) and `docs/backup-recovery.md` (procedure-only).
>
> Last full audit: **2026-05-07**. F1 + F2 implemented **2026-05-08**. Same-day follow-up: rbd-backup source rename + QNAP Container/appdata gap-fill + CephFS legacy-data cleanup. Re-audit annually or after any major change.

---

## Table of contents

1. [Overview](#1-overview)
2. [Hardware & networks](#2-hardware--networks)
3. [Storage pools and capacities](#3-storage-pools-and-capacities)
4. [The five backup layers](#4-the-five-backup-layers)
5. [Schedule timeline (24 h)](#5-schedule-timeline-24-h)
6. [Custom scripts (full source)](#6-custom-scripts-full-source)
7. [Cron entries (verbatim, by host)](#7-cron-entries-verbatim-by-host)
8. [Configuration files (verbatim)](#8-configuration-files-verbatim)
9. [Critical findings & gaps](#9-critical-findings--gaps)
10. [Recommendations (prioritized)](#10-recommendations-prioritized)
11. [Offsite DR comparison](#11-offsite-dr-comparison)
12. [Recovery runbook](#12-recovery-runbook)
13. [Inventory cheat sheet](#13-inventory-cheat-sheet)
14. [Common pitfalls](#14-common-pitfalls)

---

## 1. Overview

Nine independent backup layers (5 original + F1/F2 + Container/appdata gap-fill), each with its own schedule and target:

| # | What | Tool | Source → Target |
|---|---|---|---|
| 1 | VMs + LXCs | PVE vzdump → PBS | All guests except PBS itself → `pbs-backups` datastore (NFS to QNAP) |
| 2 | K8s app PVCs (live) | volsync (Kopia), label-driven | PVC snapshot → shared Kopia repo in Garage S3 (Docker container on QNAP) |
| 3 | Ceph RBD images | `rbd-nightly-backup.sh` → Kopia | `rbd export` → **local ZFS staging `/zbackup/rbd-backup`** → Kopia source `/mnt/rbd-backup` (mp6) → zbackup ZFS |
| 4 | Ceph FS subvolumes | Kopia (kernel mount) | CephFS `k3s-fs` → Kopia source `/mnt/cephfs-k3s` → zbackup ZFS |
| 5 | QNAP `/QNAS` subtree | Kopia (NFS mount) | QNAP `/share/CACHEDEV1_DATA/QNAS` → Kopia source `/mnt/qnap_alldata` → zbackup ZFS |
| 6 | **PBS datastore mirror** (F1) | Kopia (NFS RO mount) | QNAP `/proxmox/proxmox-backup-server` → Kopia source `/mnt/qnap_pbs` → zbackup ZFS |
| 7 | **Garage S3 mirror** (F2) | Kopia (NFS RO mount + subdir bind) | QNAP `/share/CACHEDEV1_DATA/garage` → Kopia source `/mnt/qnap_garage` → zbackup ZFS |
| 8 | **QNAP Container Station mirror** | Kopia (NFS RO mount + subdir bind) | QNAP `/share/CACHEDEV1_DATA/Container` → Kopia source `/mnt/qnap_container` → zbackup ZFS |
| 9 | **QNAP appdata mirror** | Kopia (NFS RO mount + subdir bind) | QNAP `/share/CACHEDEV1_DATA/appdata` → Kopia source `/mnt/qnap_appdata` → zbackup ZFS |

> **Note on the deprecated `/mnt/cephfs` source**: Layer 3 was previously snapshotted via `/mnt/cephfs` (a wider source containing both rbd-backup + legacy docker-swarm content). On 2026-05-08 the cron switched to `/mnt/rbd-backup` and the `/mnt/cephfs` source stopped receiving new snapshots. Existing `/mnt/cephfs` snapshots remain in the repo as historical RBD restore points and will age out per the global retention policy (~12 months for monthlies, 3 years for annuals).

> **2026-06-02 hardening — Layer 3 staging moved off CephFS onto local ZFS.** `rbd-nightly-backup.sh` previously wrote exports to the CephFS `ceph-swarm` pool at `/mnt/pve/cephfs-swarm/rbd-backup/`, and the kopia-lxc `mp6` bind-mounted that cephfs subdir. On **2026-06-02** a failing OSD (osd.4 on pve-zermatt) stalled pve-ugreen's **kernel CephFS client** mid-backup and wedged the host (uninterruptible D-state on the cephfs mount → `pvestatd`/`pmxcfs` pile-up → full freeze, power-cycle required). Fix: the export now writes to the **local ZFS `/zbackup/rbd-backup`** and the cron was staggered `30 1` → `0 0`. On **2026-06-05** the kopia `mp6` bind was repointed `/mnt/pve/cephfs-swarm/rbd-backup` → **`/zbackup/rbd-backup`** (`pct set 111 -mp6 /zbackup/rbd-backup,mp=/mnt/rbd-backup,ro=0` + `pct reboot 111`), a verifying kopia snapshot ran clean against the new path, and the stale cephfs copy was deleted (~180 GiB reclaimed). The nightly RBD chain (export **and** kopia archive) is now entirely off the kernel CephFS path. osd.4 was also replaced (Samsung), removing the original trigger.

Plus two parallel **inventory mechanisms** (so blob names like `csi-vol-fa7e…` can be traced back to the originating PVC during recovery):

- `rbd-nightly-backup.sh` writes `<image>-YYYY-MM-DD.meta.txt` next to each RBD export → captured by Layer 4 Kopia run.
- `k3s-pv-index.sh` writes RBD + CephFS PV CSV indexes to `/var/backups/` inside each k3s master VM → captured by Layer 1 PBS backup at 02:00.

**Critical gaps** identified 2026-05-07, **fixed 2026-05-08**:

1. ✅ **PBS data (~2.0 TB)** — added Kopia source `/mnt/qnap_pbs` (RO NFSv4 from QNAP `/proxmox/proxmox-backup-server`), daily 04:45 UTC.
2. ✅ **Garage S3 data (~168 GB)** — added Kopia source `/mnt/qnap_garage` (RO NFSv3 via QNAP volume root, bound from `/mnt/qnap_root/garage`), daily 05:30 UTC.
3. ✅ **QNAP Container Station data (~23 GB)** — added Kopia source `/mnt/qnap_container` (covers Garage Docker container's image+config — needed to rebuild Garage from scratch), daily 06:00 UTC.
4. ✅ **QNAP appdata (~2 GB)** — added Kopia source `/mnt/qnap_appdata`, daily 06:15 UTC.

Plus a same-day follow-up cleanup (see [§9](#9-critical-findings--gaps)):
5. ✅ **Renamed Layer 3 source**: `/mnt/cephfs` → `/mnt/rbd-backup` for clarity (the cephfs swarm pool was being used purely as RBD-export staging).
6. ✅ **Deleted ~122 GB of legacy docker-swarm data** from CephFS that had been getting re-snapshotted daily.
7. ✅ **Added `/volumes/_deleting/` ignore rule** on `/mnt/cephfs-k3s` (silences ~750 fatal-error log lines per run from CSI tombstones).

See [§9 Critical findings](#9-critical-findings--gaps) for what was done.

---

## 2. Hardware & networks

```
                     ┌─────────────────────────────────────────────────────┐
                     │              Management LAN 192.168.1.0/24           │
                     └────────┬───────────┬───────────┬─────────────┬──────┘
                              │           │           │             │
       ┌──────────────────────┼───────────┼───────────┼─────────────┼─────────────┐
       │                      │           │           │             │             │
  ┌────┴─────┐         ┌──────┴──┐  ┌─────┴───┐  ┌────┴─────┐  ┌────┴─────┐  ┌────┴─────┐
  │ pve-     │  TB4    │ pve-    │  │ pve-    │  │ pve-mac  │  │ pve-     │  │  qnas    │
  │ mammoth  │ <-----> │ whistler│  │ zermatt │  │  .250    │  │ ugreen   │  │  .252    │
  │  .109    │         │  .107   │  │  .108   │  │          │  │  .251    │  │ TS-X32   │
  │ k3s-m1   │         │ k3s-m2  │  │ k3s-m3  │  │ pbs(VM)  │  │ kopia-lxc│  │ 6×14TB   │
  │ k3s-w1   │         │ k3s-w2  │  │ k3s-w3  │  │  →.245   │  │ Win11    │  │ +2×2TB   │
  │ plex(LXC)│         │         │  │         │  │ adguard  │  │ zwave    │  │ cache    │
  │ ceph 0,3 │         │ ceph 2,5│  │ ceph 1,4│  │ tailscale│  │ ZFS pool │  │ Garage   │
  │          │         │         │  │         │  │          │  │ "zbackup"│  │ container│
  └──────────┘         └─────────┘  └─────────┘  └──────────┘  │ 2×24TB   │  │ NFS-bk   │
                                                               │ mirror   │  └──────────┘
                                                               └──────────┘

  Ceph public/cluster network 192.168.99.0/24 (Thunderbolt 4 mesh, mons on .12/.13/.14)
  K3s LAN 192.168.90.0/24 (k3s-master-{1,2,3} = .161/.162/.163, workers .164/.165/.166)
```

### Hosts

| Host | SSH name | IP | Role |
|---|---|---|---|
| Proxmox node 1 | `pve-mammoth` | 192.168.1.109 | Ceph OSD 0,3 / k3s-master-1 + worker-1 / plex LXC |
| Proxmox node 2 | `pve-whistler` | 192.168.1.107 | Ceph OSD 2,5 / k3s-master-2 + worker-2 |
| Proxmox node 3 | `pve-zermatt` | 192.168.1.108 | Ceph OSD 1,4 / k3s-master-3 + worker-3 |
| Mac mini Proxmox | `pve-mac` | 192.168.1.250 | Hosts PBS VM + adguard + tailscale LXCs |
| UGREEN NAS Proxmox | `pve-ugreen` | 192.168.1.251 | ZFS `zbackup` pool, kopia-lxc, zwave-js |
| QNAP TS-X32 | `qnas` | 192.168.1.252 | NFS exports, Garage S3 backend |
| PBS VM | `pbs` | 192.168.1.245 | Proxmox Backup Server |
| Kopia LXC | `kopia` | DHCP on vmbr0 | All Kopia snapshot jobs |
| K3s masters | `ubuntu@192.168.90.16{1,2,3}` | — | Run `k3s-pv-index.sh` cron |

---

## 3. Storage pools and capacities

| Pool | Type | Where | Capacity | Used (audit date) |
|---|---|---|---|---|
| Ceph cluster | 6 × 2 TB NVMe | mammoth/whistler/zermatt | 11 TiB raw | 2.8 TiB (25.78%) |
| `zbackup` | ZFS mirror, 2 × 24 TB SATA | pve-ugreen | 21.8 TiB | 658 GB (3%) |
| QNAP main | RAID-? on 6 × 14 TB + 2 × 2 TB cache | qnas | 71.9 TiB | 31.5 TiB (44%) |

### Ceph pools

| Pool | Used | Purpose |
|---|---|---|
| `ceph-shared` | 699 GiB | Shared RWX images (legacy docker-swarm era; cephfs-swarm) |
| `ceph-swarm.meta` / `.data` | 484 MiB / ~97 GiB | Old cephfs (was docker-swarm). **No longer RBD backup staging** — that moved to local ZFS `/zbackup/rbd-backup` on 2026-06-02 (see Layer 3 note); the stale `/mnt/pve/cephfs-swarm/rbd-backup/` copy was deleted 2026-06-05 (~180 GiB reclaimed). |
| `k3s-fs-metadata` / `k3s-fs-data` | 3.0 GiB / 1.7 TiB | Live CephFS PVCs for k3s |
| `k3s-rbd` | 129 GiB (68 GiB stored) | Live RBD PVCs for k3s |
| ~~`kube-rbd`~~ | — | **Removed 2026-09-15** (legacy, empty, unreferenced) |
| `.mgr` | 6.3 MiB | Ceph metadata |

### Filesystem mounts (key ones)

| Source | Mount point | Where |
|---|---|---|
| `192.168.99.12/13/14:/` (mds_namespace=ceph-swarm) | `/mnt/pve/cephfs-swarm` (host) → `/mnt/cephfs` (kopia-lxc, mp0; deprecated as Kopia source). **mp6 (`/mnt/rbd-backup`) repointed off this pool on 2026-06-05** — now binds local ZFS `/zbackup/rbd-backup`, see next row | All PVE hosts + kopia-lxc |
| `zbackup/rbd-backup` (local ZFS, pve-ugreen) | `/zbackup/rbd-backup` (host) → `/mnt/rbd-backup` (kopia-lxc, **mp6**, RW) | pve-ugreen + kopia-lxc — Layer 3 RBD export staging since 2026-06-02 |
| `192.168.99.11/12/13:/` (mds_namespace=k3s-fs) | `/mnt/cephfs-k3s` | kopia-lxc (kernel ceph client; bind via mp2) |
| `192.168.1.252:/QNAS` | `/mnt/pve/tank` (host) → `/mnt/qnap_alldata` (in kopia-lxc) | All PVE hosts + kopia-lxc |
| `192.168.1.252:/pve-ha` | `/mnt/pve/shared-nfs` | All PVE hosts (PVE shared storage class) |
| `192.168.1.252:/proxmox/proxmox-backup-server` | `/mnt/pbs-backups` (PBS VM, RW) / `/mnt/qnap_pbs` (pve-ugreen + kopia-lxc mp4, RO) | F1 mirror added 2026-05-08 |
| `192.168.1.252:/share/CACHEDEV1_DATA/CACHEDEV1_DATA` (NFSv3, volume root) | `/mnt/qnap_root` (pve-ugreen, RO) → kopia-lxc bind mounts: mp5 `/garage` → `/mnt/qnap_garage`, mp7 `/Container` → `/mnt/qnap_container`, mp8 `/appdata` → `/mnt/qnap_appdata` (all RO) | Volume-root mount serves F2 + Container + appdata; added 2026-05-08 |
| `zbackup` (ZFS) | `/zbackup` (host) → `/mnt/zbackup` (in kopia-lxc) | pve-ugreen, kopia-lxc |

---

## 4. The ten backup layers

### Layer 1 — VM/LXC backups (vzdump → PBS → QNAP)

```
[every guest in cluster]                            [pve-mac VM]              [QNAP NFS]
       │                                                  │                          │
       │ vzdump @ 02:00 daily                             │                          │
       │ (configured in /etc/pve/jobs.cfg)                │                          │
       └─────────► snapshot mode, exclude=299 ───────────►│ ────── NFS mount ───────►│
                                                          │   192.168.1.252:/proxmox/proxmox-backup-server
                                                          │ Verify: monthly | Prune: daily
                                                          │ Keep last/daily/weekly/monthly = 17/7/8/2
```

- Job source of truth: `/etc/pve/jobs.cfg` (cluster-wide, on the corosync filesystem)
- Trigger: `pvescheduler.service` (the legacy `/etc/pve/vzdump.cron` is empty)
- PBS VM is `pve-mac:299`, root disk on `shared-nfs` NFS, 2 cores / 4 GB
- PBS datastore: `/mnt/pbs-backups`, 32 TB used / 41 TB free
- Verify job `v-e00654e0-3168` runs monthly with `ignore-verified: true`
- No `sync.cfg` (no peer PBS to push to)

### Layer 2 — K8s app PVCs (volsync, label-driven Kopia → Garage S3)

**Label-driven, Kopia engine.** No per-app Kustomize Components (the old `components/volsync-v2/*` were removed in PR #558; Restic was fully removed earlier). An app opts in by labelling its PVC; a Kyverno ClusterPolicy generates everything else.

```
[K8s PVC, e.g. media/jellyfin]
  metadata.labels:
    backup: daily              # or hourly
    backup-engine: kopia
        │
        │ Kyverno ClusterPolicy/volsync-pvc-backup-restore-kopia
        │   (synchronize: true, generateExisting: true)
        ▼
  - Secret/volsync-<pvc>             (KOPIA_REPOSITORY + KOPIA_PASSWORD +
                                      KOPIA_S3_* + AWS_*)
  - ReplicationSource/<pvc>-backup
      trigger.schedule:  <min> 2 * * *  (daily)  or  <min> * * * *  (hourly)
                         <min> = length(namespace) % 60
      kopia.copyMethod:  Snapshot
      kopia.repository:  volsync-<pvc>   (in-cluster Secret name, NOT a
                                          per-app bucket — see below)
      kopia.{hostname, username, sourcePathOverride}:
                         <ns> / <pvc>-backup / /data    (Kopia source identity)
      kopia.storageClassName / accessModes — point-in-time copy:
        ceph-rbd PVC → ceph-rbd + ReadWriteOnce       (RBD copy-on-write clone)
        cephfs   PVC → cephfs-backingsnapshot + ReadOnlyMany
                       (ceph-csi shallow snapshot mount; Phase 2,
                        2026-05-22 — zero-copy, no subvolume clone)
  - ReplicationDestination/<pvc>-backup
      consumed by the dataSourceRef populator on a fresh PVC create
        │
        ▼
  kopia push to:  s3://garage.lab.mainertoo.com/volsync-kopia/   (ONE shared bucket)
        │   each app = distinct Kopia source identity <pvc>-backup@<ns>:/data
        │   Kopia (concurrent multi-writer) deduplicates blobs across every app
        ▼
[Garage S3 — Docker container running natively on QNAP]
   ingress: garage.lab.mainertoo.com + garageui.lab.mainertoo.com → 192.168.90.180
   data on local QNAP filesystem: /share/CACHEDEV1_DATA/garage/{data,meta,config}
```

- **Generator policy**: `infrastructure/controllers/kyverno/policies/volsync-pvc-backup-restore-kopia.yaml`. Companion `volsync-pvc-engine-required.yaml` rejects a PVC with `backup:` but no `backup-engine: kopia`. Jitter policy `kyverno-volsync-jitter.yaml` adds a random sleep initContainer to mover Jobs (180s normal, widened during fleet operations).
- **Restore is automatic** on a fresh PVC: the mutate rule injects `spec.dataSourceRef → ReplicationDestination/<pvc>-backup`, the populator pulls the latest Kopia snapshot as the PVC binds. Escape hatch annotation `volsync.backup/skip-restore: "true"` (+ `volsync.backup/skip-restore-reason`) keeps the PVC empty.
- **Shared cluster credential**: `Secret/flux-system/volsync-kopia-shared-base` holds `KOPIA_PASSWORD` + AWS keys. The per-PVC `Secret/volsync-<pvc>` is a scoped copy plus the hardcoded `KOPIA_REPOSITORY` / `KOPIA_S3_*`.
- **Retention + repo maintenance** is central, not per-RS. A `KopiaMaintenance/volsync-kopia-shared` resource in `volsync-system` schedules `kopia maintenance` (quick + full) against the shared repo daily at **09:00 UTC** — compacts index blobs, GCs unreferenced contents, advances epochs. One CR covers the whole 70-PVC fleet. Manifest: `infrastructure/controllers/volsync/app/volsync-kopia-maintenance.yaml` (+ its own repo Secret). Ad-hoc runs via `kubectl create job <name> --from=cronjob/kopia-maint-<...>` — NOT `spec.trigger.manual`, which collides with the defaulted top-level `spec.schedule`.
- Helm chart: `oci://ghcr.io/home-operations/charts-mirror/volsync` 0.15.0. Restore oracle: `pvc-plumber` (Kopia, HTTP) in `volsync-system`.
- ~70 ReplicationSources active across the fleet (heaviest namespace: `media`).
- **In-cluster Postgres apps are excluded** — they use CNPG (Layer 10). CNPG-managed PVCs (`cnpg.io/cluster` label or `app.kubernetes.io/managed-by: cnpg|cloudnative-pg`) are skipped by the policy. Their legacy raw-PVC volsync sources + 88 GiB of data PVCs were removed during the Phase 5 decommission (PRs #305–#313, 2026-05-09–10).
- App-author how-to: `docs/label-driven-backups.md`. Operator view of the policies: `infrastructure/controllers/kyverno/policies/README.md`.
- `dumb` is now an ordinary label-driven cephfs app — was the canary for the cephfs `backingSnapshot` Phase-2 fix; hand-written setup retired in PR #571 once the Kyverno policy itself does the shallow-mount path. Same Kopia source identity preserved, no history lost. **Caveat:** a `/.kopiaignore` at the PVC root excludes `data/neutarr/*/.cache/` (ephemeral poetry cache whose `root:root 0700` leaf dirs the gid-1000 mover can't read — caused ~44 `permission denied` fatal errors → failed backups until added 2026-06-02). That ignore file is PVC-resident, **not** GitOps-managed: re-add it after a bare PVC restore. See `docs/label-driven-backups.md` §"Special case — `dumb`".

### Layer 3 — Ceph RBD nightly export

```
[k3s-rbd Ceph pool, ~148 RBD images]
        │
        │ /usr/local/sbin/rbd-nightly-backup.sh on pve-ugreen, cron 0 0 * * *  (was 30 1 until 2026-06-02)
        │
For each image:
  1. mkdir /zbackup/rbd-backup/<image>/                    ← local ZFS (was /mnt/pve/cephfs-swarm/rbd-backup until 2026-06-02)
  2. find . -mindepth 1 -maxdepth 1 -exec rm -rf {} +     ← clears prior run
  3. rbd export k3s-rbd/<image> <image>-YYYY-MM-DD.img.tmp
  4. mv tmp → final
  5. emit <image>-YYYY-MM-DD.meta.txt    (namespace, PVC name, size, Flux SHA, etc.)
        │
        ▼
[local ZFS at /zbackup/rbd-backup/]   ← Kopia source /mnt/rbd-backup (mp6 bind, RW) snapshots this at 02:45
```

Pattern is intentional: the staging dir holds only the latest export, Kopia provides historical retention. Since 2026-12-04 the script lists the pool **before** clearing the prior run and aborts with the previous export intact if Ceph is unreachable or lists nothing. The `rbd export` still **reads** Ceph (k3s-rbd pool) but now **writes** to local ZFS, so the heavy nightly write no longer traverses pve-ugreen's kernel CephFS mount (the 2026-06-02 wedge path). See [§6 source](#6a-rbd-nightly-backupsh) for the full script.

### Layer 4 — CephFS Kopia snapshots

```
[CephFS k3s-fs]   (live PVCs)              [CephFS ceph-swarm]   (legacy docker-swarm; rbd staging moved to /zbackup 2026-06-02)
        │                                            │
        │  kernel ceph mount                         │  bind-mount via LXC mp0
        │  /mnt/cephfs-k3s                           │  /mnt/cephfs
        ▼                                            ▼
                          [kopia-lxc, LXC 111 on pve-ugreen]
                            cron 45 2 * * *  → kopia snapshot create /mnt/rbd-backup --parallel=4   (was /mnt/cephfs before 2026-05-08 rename)
                            cron 10 3 * * *  → kopia snapshot create /mnt/cephfs-k3s --parallel=4
                                                │
                                                ▼
                          /mnt/zbackup/kopia-repo  (filesystem repo, BLAKE2B-256 / AES256-GCM)
                            global retention: 48 hourly / 7 daily / 4 weekly / 24 monthly / 3 annual
```

`/mnt/cephfs-k3s` ignore rule added 2026-05-07: `kopia policy set --add-ignore "/volumes/_deleting/" /mnt/cephfs-k3s` — silences ~745 fatal-error messages per run from CSI tombstones being garbage-collected during the scan.

### Layer 5 — QNAP `/QNAS` subtree → Kopia

```
QNAP   /share/CACHEDEV1_DATA/   (31 TB used)
  ├── QNAS/         ────────► /QNAS NFS export ────► Kopia /mnt/qnap_alldata (29 TB src, 279 GB stored) ─► zbackup
  │     ├── data/        (29 TB — bulk excluded by .kopiaignore: media, torrents, usenet)
  │     ├── backup/      (86 GB)
  │     └── ...
  ├── proxmox/      ────────► /proxmox NFS ──► PBS (RW) + Kopia /mnt/qnap_pbs (RO) ─► zbackup ✅ F1 (~2.0 TB)
  ├── garage/       ────────► (volume-root NFSv3) ──► Kopia /mnt/qnap_garage (RO) ─► zbackup ✅ F2 (~168 GB; Docker-on-QNAP)
  ├── Container/    ────────► (volume-root NFSv3) ──► Kopia /mnt/qnap_container (RO) ─► zbackup ✅ (~23 GB; Garage container + Portainer)
  ├── appdata/      ────────► (volume-root NFSv3) ──► Kopia /mnt/qnap_appdata (RO) ─► zbackup ✅ (~2 GB; QNAP service state)
  ├── pve-ha/       ────────► /pve-ha NFS, "shared-nfs" PVE storage (~63 GB; VM disks already covered by vzdump→PBS)
  ├── TimeMachine/  ────────► (not backed up; Mac can recreate)
  └── Public/       ────────► (not backed up; almost empty, 3 MB)
```

> **Note on QNAP `du` reliability**: The QNAP-side `du -sh /share/CACHEDEV1_DATA/<dir>` consistently under-reports vs NFS-side reads (likely permission-restricted user namespace on QNAP). `pve-ha` showed as 52 KB locally but 63 GB via NFS. Same issue caused the original PBS dataset estimate of 301 GB (true value: 2.0 TB). When sizing things from QNAP, **always walk from NFS-side as root**.

Cron on kopia-lxc covering QNAP layers (and the related rbd-backup + cephfs-k3s for context):

```cron
30 3 * * * kopia snapshot create /mnt/qnap_alldata    # Layer 5: /QNAS subtree
45 4 * * * kopia snapshot create /mnt/qnap_pbs        # F1
30 5 * * * kopia snapshot create /mnt/qnap_garage     # F2
0  6 * * * kopia snapshot create /mnt/qnap_container  # Container Station (added 2026-05-08)
15 6 * * * kopia snapshot create /mnt/qnap_appdata    # appdata (added 2026-05-08)
```

### Layer 10 — K8s Postgres (CNPG WAL streaming + base backups → Garage S3)

```
[8 in-cluster postgres apps]                joplin / zilean / dawarich / authentik (riven retired 2026-11-10)
                                            opencut / sparky-fitness / wiki-js
        │
        │ App's HelmRelease connects to Service <APP>-rw of its Cluster.
        │ CNPG operator runs in cnpg-system namespace.
        ▼
[CloudNativePG Cluster CRDs, one per app]
   apps/production/<app>/db-cnpg.yaml (Flux Kustomization)
   components/cnpg-cluster/{base,initdb,recovery}/ (overlay pattern post-2026-05-20)
   - 1 instance, ceph-rbd PVC (5–50 GiB)
   - plugin-barman-cloud (barman-cloud.cloudnative-pg.io) streams WAL continuously
   - ScheduledBackup runs base backup daily (staggered slots 04:30–08:00 UTC)
   - serverName lineage-suffixed (<app>-v1, <app>-v2, ...); bumped on every DR
        │
        ▼ (continuous WAL + daily base)
[Garage S3 — Docker container on QNAP]
   bucket: volsync (re-used)
   prefix:  cnpg/<app>/<app>-v<N>/{base,wals,server-status}/   (post-refactor)
   prefix:  cnpg/<app>/<app>/{base,wals,server-status}/        (v0, pre-refactor, escape hatch)
   retention: 30 days per cluster (CNPG-managed prune)
```

**Per-app CNPG Cluster details (live 2026-05-10):**

| Namespace | Cluster name | Postgres image | Storage | Backup slot (UTC) |
|---|---|---|---|---|
| `joplin` | `joplin-db` | postgres 16.10 | 2 GiB ceph-rbd | 04:30 |
| `media` | `zilean-db` | postgres 16.10 | 5 GiB ceph-rbd | 05:15 |
| `media` | ~~`riven-db`~~ | postgres 17.5 | 2 GiB ceph-rbd | ~~05:45~~ retired 2026-11-10 |
| `dawarich` | `dawarich-db` | postgis 17/3.5 | 50 GiB ceph-rbd | 06:00 |
| `authentik` | `authentik-db` | postgres 17.5 | 5 GiB ceph-rbd | 06:30 |
| `opencut` | `opencut-cnpg-db` | postgres 17.5 | 5 GiB ceph-rbd | 07:00 |
| `sparky-fitness` | `sparky-fitness-cnpg-db` | postgres 15.14 | 5 GiB ceph-rbd | 07:30 |
| `wiki-js` | `wiki-js-cnpg-db` | postgres 15.14 | 5 GiB ceph-rbd | 08:00 |

**Why CNPG instead of raw-PVC volsync** (root motivation for the 2026-05-09–10 migration): app-consistent base backups + continuous WAL → point-in-time recovery within 30 days. Crash-consistent volsync raw-PVC could only restore "last snapshot moment" and risked `pg_resetwal`-class corruption.

**Operator + Component**:
- Operator HelmRelease: `infrastructure/controllers/cnpg/`
- Reusable Component: `components/cnpg-cluster/`
- Component substitutes: `APP`, `APP_NAMESPACE`, `CNPG_DB_NAME`, `CNPG_DB_OWNER`, `CNPG_IMAGE`, `CNPG_STORAGE_SIZE`, `CNPG_BACKUP_SCHEDULE`, etc. — see `components/cnpg-cluster/README.md`.
- S3 credentials: per-app `<APP>-cnpg-s3` Secret derived from the master `volsync-kopia-shared-base` SOPS Secret in flux-system.

**Special apps with extra GitOps capture**:
- **dawarich**: postgis 17/3.5 + `tiger`+`topology` schemas. Migration required pre-installing extensions as superuser (peer-auth via kubectl exec) and `pg_dump --extension=plpgsql --exclude-schema=tiger,topology`. See `feedback_cnpg_postgis_migration.md`.
- **sparky-fitness**: two-role pattern (`sparky` owner + `sparky_app` least-privilege). The `sparky_app` role + grants are captured in GitOps via `apps/base/sparky-fitness/db-cnpg/` SOPS secret + Cluster `managed.roles` patch + `bootstrap.initdb.postInitApplicationSQL` (PRs #296 #297 #298).
- **riven**: cached `settings.json` in PVC after cutover required a one-shot fixup Job. See `feedback_apps_cache_db_config_in_pvc.md`.

**Recovery**: see [`docs/cnpg-disaster-recovery.md`](cnpg-disaster-recovery.md) for the full runbook. Cluster-nuke restoration is a single operator action with `./scripts/dr-flip.sh enable --all`. See also `docs/backup-recovery.md` §1b for the broader context.

### Cluster-nuke recovery recipe (cheat sheet)

```bash
# 1. Restore SOPS-age key from 1Password (manual)
# 2. Check `flux version --client` matches the version in clusters/production/flux-system/gotk-components.yaml
#    (an older CLI makes bootstrap commit a Flux DOWNGRADE), then
#    flux bootstrap (rebuilds infrastructure incl. CNPG operator + barman plugin)
# 3. PVCs auto-restore from Kopia via label-driven Kyverno admission (Layer 2)
# 4. Flip all 8 CNPG DBs to recovery mode in one command:
./scripts/dr-flip.sh enable --restore-from-lineage v0 --all
git add apps/production/ && git commit -m "dr(cnpg-cluster-nuke): all 8 → recovery" && git push
# 5. Wait ~5-15 min for all 8 to reach `Cluster in healthy state`
# 6. Per-cluster: run §1b settle checklist in docs/cnpg-disaster-recovery.md
# 7. Settle: ./scripts/dr-flip.sh disable --i-verified-post-recovery-base-backup --all
```

Total operator effort: 2 PRs (flip + settle). Matches the volsync/Kopia
cluster-nuke ergonomics on the PVC side.

---

## 5. Schedule timeline (24 h)

```
00:00 ──────── rbd-nightly-backup.sh on pve-ugreen  → /zbackup/rbd-backup/   (was 01:30 → cephfs-swarm until 2026-06-02)
01:05/07/09 ── k3s-pv-index.sh on master-1/2/3  → /var/backups/*.csv
02:00 ──────── PVE vzdump (all guests except 299)  → PBS → QNAP
02:45 ──────── kopia snapshot /mnt/rbd-backup  → zbackup    (was /mnt/cephfs before 2026-05-08 rename)
03:00 ──────── /var/tmp/vzdumptmp* cleanup on pve-ugreen
03:10 ──────── kopia snapshot /mnt/cephfs-k3s  → zbackup
03:30 ──────── kopia snapshot /mnt/qnap_alldata  → zbackup
04:30 ──────── CNPG ScheduledBackup: joplin-db                → Garage S3 (Layer 10, added 2026-05-08)
04:45 ──────── kopia snapshot /mnt/qnap_pbs    → zbackup    (F1, added 2026-05-08)
05:15 ──────── CNPG ScheduledBackup: zilean-db                → Garage S3 (added 2026-05-09)
05:30 ──────── kopia snapshot /mnt/qnap_garage → zbackup    (F2, added 2026-05-08)
05:45 ──────── (riven-db retired 2026-11-10)
06:00 ──────── CNPG ScheduledBackup: dawarich-db (postgis)    → Garage S3 (added 2026-05-09)
06:00 ──────── kopia snapshot /mnt/qnap_container → zbackup (added 2026-05-08)
06:15 ──────── kopia snapshot /mnt/qnap_appdata → zbackup   (added 2026-05-08)
06:30 ──────── CNPG ScheduledBackup: authentik-db             → Garage S3 (added 2026-05-09)
07:00 ──────── CNPG ScheduledBackup: opencut-cnpg-db          → Garage S3 (added 2026-05-09)
07:30 ──────── CNPG ScheduledBackup: sparky-fitness-cnpg-db   → Garage S3 (added 2026-05-09)
08:00 ──────── CNPG ScheduledBackup: wiki-js-cnpg-db          → Garage S3 (added 2026-05-09)
02:MM UTC ──── volsync (Layer 2) — daily backup RSes fire across 02:00–02:59 UTC, spread by `length(ns) % 60`
hourly ─────── volsync (Layer 2) — top of each hour for PVCs labelled `backup: hourly` (same minute-spread)
09:00 UTC ──── KopiaMaintenance — `kopia maintenance` (quick + full) against the shared volsync-kopia repo
continuous ──  CNPG WAL streaming (all 8 clusters)            → Garage S3 (Layer 10)
daily ──────── PBS GC + prune (keep 17/7/8/2 last/daily/weekly/monthly)
monthly ────── PBS verify job v-e00654e0-3168 (ignore-verified=true)
```

Window 01:30–08:00 is the densest. Each consumer reads what the prior step wrote (rbd-export → cephfs settle → kopia pulls), serialized by clock. CNPG base backups are interleaved at 30-min slots between Kopia jobs; each is a small (5–50 MB compressed) S3 push.

---

## 6. Custom scripts (full source)

### 6a. `rbd-nightly-backup.sh`

**Lives at**: `/usr/local/sbin/rbd-nightly-backup.sh` on `pve-ugreen`
**Cron**: `0 0 * * * /usr/local/sbin/rbd-nightly-backup.sh >> /var/log/rbd-nightly-backup.log 2>&1`  *(was `30 1` until 2026-06-02)*
**Dependencies**: `rbd`, `kubectl`, `jq`, `stat`, `base64` (all present on a default Proxmox install + jq from apt)
**Required state on host**:

- `/zbackup` ZFS pool mounted (local export staging since 2026-06-02) — script aborts if not mounted
- `/etc/ceph/ceph.conf` + ceph keyring readable (so `rbd ls` and `rbd export` work)
- `/root/.kube/config` = **read-only ServiceAccount token kubeconfig** (`kube-system/pve-ugreen-backup-reader`, RBAC in `infrastructure/controllers/pve-ugreen-backup-reader/`), server `https://192.168.90.160:6443` (VIP). Replaced a copied cluster-admin K3s kubeconfig on 2026-11-13: that copy went stale after the K3s cert rotation. The token is not tied to K3s certs. If kubectl fails, the script still exports but writes `unknown` metadata.

```bash
#!/bin/bash
set -euo pipefail

# Make sure cron can find binaries like kubectl, jq, rbd, stat, etc.
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

# RBD pool to back up
POOL="k3s-rbd"

# Local ZFS target root (redirected off kernel cephfs 2026-06-02 to avoid client D-state wedge)
ZFS_TARGET_ROOT="/zbackup"

# Where RBD exports will be written
BACKUP_ROOT="${ZFS_TARGET_ROOT}/rbd-backup"

# Explicit kubeconfig for the k3s cluster
KUBECONFIG="/root/.kube/config"
KCTL="kubectl --kubeconfig=${KUBECONFIG}"

echo "[RBD BACKUP] Starting backup for pool ${POOL} at $(date)"

# --- Ensure local ZFS target is mounted ---
if ! mountpoint -q "${ZFS_TARGET_ROOT}"; then
  echo "[RBD BACKUP] ERROR: ${ZFS_TARGET_ROOT} is not mounted. Aborting." >&2
  exit 1
fi

mkdir -p "${BACKUP_ROOT}"

# --- List all RBD images BEFORE touching the previous export (2026-12-04) ---
# Until 2026-12-04 this script cleared ${BACKUP_ROOT} first and listed second.
# When pve-ugreen lost its Ceph network (USB NIC fell off vmbr9, 2026-11-24)
# `rbd ls` timed out every night AFTER the wipe, leaving an empty directory
# that Kopia then snapshotted "successfully" for nine days. Now: if Ceph cannot
# be listed, or lists nothing, keep the previous export and exit non-zero.
if ! IMAGES=$(timeout 120 rbd ls "${POOL}"); then
  echo "[RBD BACKUP] ERROR: 'rbd ls ${POOL}' failed or timed out. Keeping previous export. Aborting." >&2
  exit 1
fi
if [[ -z "${IMAGES}" ]]; then
  echo "[RBD BACKUP] ERROR: no RBD images listed in pool ${POOL}. Keeping previous export. Aborting." >&2
  exit 1
fi

# --- Clear previous backup contents (only keep latest run on pve-ugreen) ---
echo "[RBD BACKUP] Clearing previous contents of ${BACKUP_ROOT}"
find "${BACKUP_ROOT}" -mindepth 1 -maxdepth 1 -exec rm -rf {} + || true

# --- Fetch PV list once for efficiency ---
echo "[RBD BACKUP] Fetching PV list via kubectl..."
PV_JSON=$(${KCTL} get pv -o json 2>/dev/null || echo '{"items":[]}')

# --- Fetch Flux Git SHA (apps Kustomization) once ---
# Kustomization is `apps-production` (was `apps` until 2026-11-13, which didn't exist,
# so every .meta.txt before then has flux_last_applied_revision=unknown).
FLUX_REV=$(${KCTL} -n flux-system get kustomization apps-production -o jsonpath='{.status.lastAppliedRevision}' 2>/dev/null || echo "unknown")

# Loop over each RBD image
for IMG in ${IMAGES}; do
  IMG_DIR="${BACKUP_ROOT}/${IMG}"
  mkdir -p "${IMG_DIR}"

  DATE=$(date +"%Y-%m-%d")
  OUT="${IMG_DIR}/${IMG}-${DATE}.img"
  TMP="${OUT}.tmp"
  META="${IMG_DIR}/${IMG}-${DATE}.meta.txt"

  echo "[RBD BACKUP] Exporting ${POOL}/${IMG} -> ${OUT}"

  if rbd export "${POOL}/${IMG}" "${TMP}"; then
    mv "${TMP}" "${OUT}"
    echo "[RBD BACKUP] Completed export for ${IMG}"
  else
    echo "[RBD BACKUP] ERROR exporting ${IMG}" >&2
    rm -f "${TMP}" || true
    continue
  fi

  # --- Base metadata ---
  {
    echo "backup_timestamp=$(date --iso-8601=seconds)"
    echo "pool=${POOL}"
    echo "image=${IMG}"
    echo "export_path=${OUT}"
    echo "export_size_bytes=$(stat -c%s "${OUT}")"
    echo "flux_last_applied_revision=${FLUX_REV}"
    echo
  } > "${META}"

  # --- Find matching PV for this image ---
  # Strategy:
  #   1) If .spec.csi.volumeAttributes.imageName == IMG, use that.
  #   2) Else, strip "csi-vol-" -> UUID and match volumeHandle suffix.
  MATCH_B64=$(
    echo "${PV_JSON}" | jq -r --arg IMG "${IMG}" '
      .items[]
      | ($IMG | sub("^csi-vol-"; "")) as $uuid
      | select(
          ((.spec.csi.volumeAttributes.imageName? // "") == $IMG)
          or (((.spec.csi.volumeHandle // "") | endswith($uuid)))
        )
      | @base64
    ' 2>/dev/null || true
  )

  if [[ -n "${MATCH_B64}" ]]; then
    MATCH=$(echo "${MATCH_B64}" | base64 -d)

    PV_NAME=$(echo "${MATCH}" | jq -r '.metadata.name')
    PVC_NS=$(echo "${MATCH}" | jq -r '.spec.claimRef.namespace')
    PVC_NAME=$(echo "${MATCH}" | jq -r '.spec.claimRef.name')
    SC_NAME=$(echo "${MATCH}" | jq -r '.spec.storageClassName')
    VOL_HANDLE=$(echo "${MATCH}" | jq -r '.spec.csi.volumeHandle')

    {
      echo "pv_name=${PV_NAME}"
      echo "pvc_namespace=${PVC_NS}"
      echo "pvc_name=${PVC_NAME}"
      echo "storage_class=${SC_NAME}"
      echo "volume_handle=${VOL_HANDLE}"
    } >> "${META}"

    # --- Generic app/component derived from PVC ---
    {
      echo "app=${PVC_NS:-unknown}"
      echo "component=${PVC_NAME:-unknown}"
    } >> "${META}"

    # --- Try to capture HelmRelease info in this namespace (if any) ---
    HR_JSON=$(${KCTL} -n "${PVC_NS}" get helmrelease -o json 2>/dev/null || echo '{"items":[]}')
    HR_COUNT=$(echo "${HR_JSON}" | jq '.items | length')

    if [[ "${HR_COUNT}" -gt 0 ]]; then
      HR_NAME=$(echo "${HR_JSON}" | jq -r '.items[0].metadata.name')
      HR_LAST_APPLIED=$(echo "${HR_JSON}" | jq -r '.items[0].status.lastAppliedRevision // empty')
      HR_CHART_VERSION=$(echo "${HR_JSON}" | jq -r '.items[0].status.history[-1].chartVersion // empty')

      {
        echo "helmrelease_name=${HR_NAME}"
        echo "helmrelease_last_applied_revision=${HR_LAST_APPLIED}"
        echo "helmrelease_chart_version=${HR_CHART_VERSION}"
      } >> "${META}"
    fi

    # (A legacy branch that read a postgres password Secret into ${META} was
    #  removed on 2026-11-13. It hadn't fired since authentik moved to CNPG,
    #  and the read-only SA can't read Secrets.)

    echo "# PV/PVC mapping found for image=${IMG}" >> "${META}"
  else
    echo "# No PV/PVC mapping found for image=${IMG}" >> "${META}"
  fi

  echo "[RBD BACKUP] Wrote metadata: ${META}"
done

echo "[RBD BACKUP] Finished backup run at $(date)"
```

> **Security note (resolved 2026-11-13):** the script used to write a Postgres password from a Secret into `.meta.txt` in plaintext. That branch was removed when pve-ugreen moved to a read-only SA that cannot read Secrets. Older `.meta.txt` copies in the Kopia history may still contain the old password.

### 6b. `k3s-pv-index.sh`

**Lives at**: `/usr/local/sbin/k3s-pv-index.sh` on each k3s master VM (`mainertoo-k3s-master-1`, `-2`, `-3`)
**Cron** (root, staggered to avoid all three writing simultaneously):

```
# master-1
5 1 * * * /usr/local/sbin/k3s-pv-index.sh >/var/log/k3s-pv-index.log 2>&1
# master-2
7 1 * * * /usr/local/sbin/k3s-pv-index.sh >/var/log/k3s-pv-index.log 2>&1
# master-3
9 1 * * * /usr/local/sbin/k3s-pv-index.sh >/var/log/k3s-pv-index.log 2>&1
```

**Output**: 3 CSVs in `/var/backups/` inside the master VM. Captured on the next vzdump run (02:00) into PBS.

```bash
#!/bin/bash
set -euo pipefail

# Make sure cron can find kubectl, jq, etc.
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

# Output directory INSIDE the VM
INDEX_DIR="/var/backups"

# Output files
RBD_FILE="${INDEX_DIR}/rbd-pv-index-k3s.csv"
CEPHFS_FILE="${INDEX_DIR}/cephfs-pv-index-k3s.csv"
COMBINED_FILE="${INDEX_DIR}/pv-index-k3s.csv"

# k3s kubeconfig (root can read this)
KUBECONFIG="/etc/rancher/k3s/k3s.yaml"
KCTL="kubectl --kubeconfig=${KUBECONFIG}"

mkdir -p "${INDEX_DIR}"

TMP_RBD="$(mktemp)"
TMP_CEPHFS="$(mktemp)"
TMP_ALL="$(mktemp)"
trap 'rm -f "$TMP_RBD" "$TMP_CEPHFS" "$TMP_ALL"' EXIT

HOST="$(hostname)"
TS="$(date --iso-8601=seconds)"

# Best-effort node UUID (matches what dmidecode calls system-uuid)
NODE_UUID="unknown"
if [[ -r /sys/class/dmi/id/product_uuid ]]; then
  NODE_UUID="$(cat /sys/class/dmi/id/product_uuid | tr '[:lower:]' '[:upper:]' || true)"
fi
if [[ -z "${NODE_UUID}" ]]; then
  NODE_UUID="unknown"
fi

# Grab PVs once
PV_JSON="$(${KCTL} get pv -o json)"

########################################
# RBD inventory
########################################
{
  echo "# RBD PV index for k3s cluster"
  echo "# Host: ${HOST}"
  echo "# Node UUID: ${NODE_UUID}"
  echo "# Generated: ${TS}"
  echo "#"
  echo "# Columns:"
  echo "# node_hostname,node_uuid,type,pvc_namespace,pvc_name,pv_name,storage_class,volume_handle,image_name,volume_name"
  echo

  echo "${PV_JSON}" | jq -r --arg host "${HOST}" --arg uuid "${NODE_UUID}" '
    .items[]
    | select(.spec.csi.driver == "rbd.csi.ceph.com")
    | [
        $host,
        $uuid,
        "rbd",
        (.spec.claimRef.namespace // ""),
        (.spec.claimRef.name // ""),
        .metadata.name,
        (.spec.storageClassName // ""),
        (.spec.csi.volumeHandle // ""),
        (.spec.csi.volumeAttributes.imageName // ""),
        (.spec.csi.volumeAttributes.volumeName // "")
      ]
    | @csv
  '
} > "${TMP_RBD}"

mv "${TMP_RBD}" "${RBD_FILE}"

########################################
# CephFS inventory (inventory only)
########################################
{
  echo "# CephFS PV index for k3s cluster"
  echo "# Host: ${HOST}"
  echo "# Node UUID: ${NODE_UUID}"
  echo "# Generated: ${TS}"
  echo "#"
  echo "# Columns:"
  echo "# node_hostname,node_uuid,type,pvc_namespace,pvc_name,pv_name,storage_class,volume_handle,subvolume_name,fs_name,subvolume_group"
  echo

  echo "${PV_JSON}" | jq -r --arg host "${HOST}" --arg uuid "${NODE_UUID}" '
    .items[]
    | select(.spec.csi.driver == "cephfs.csi.ceph.com")
    | [
        $host,
        $uuid,
        "cephfs",
        (.spec.claimRef.namespace // ""),
        (.spec.claimRef.name // ""),
        .metadata.name,
        (.spec.storageClassName // ""),
        (.spec.csi.volumeHandle // ""),
        (.spec.csi.volumeAttributes.subvolumeName // ""),
        (.spec.csi.volumeAttributes.fsName // ""),
        (.spec.csi.volumeAttributes.subvolumeGroup // "")
      ]
    | @csv
  '
} > "${TMP_CEPHFS}"

mv "${TMP_CEPHFS}" "${CEPHFS_FILE}"

########################################
# Combined (optional)
########################################
{
  echo "# Combined PV index for k3s cluster (RBD + CephFS)"
  echo "# Host: ${HOST}"
  echo "# Node UUID: ${NODE_UUID}"
  echo "# Generated: ${TS}"
  echo "#"
  echo "# Columns:"
  echo "# node_hostname,node_uuid,type,pvc_namespace,pvc_name,pv_name,storage_class,volume_handle,detail1,detail2,detail3"
  echo

  echo "${PV_JSON}" | jq -r --arg host "${HOST}" --arg uuid "${NODE_UUID}" '
    .items[]
    | if .spec.csi.driver == "rbd.csi.ceph.com" then
        [
          $host,
          $uuid,
          "rbd",
          (.spec.claimRef.namespace // ""),
          (.spec.claimRef.name // ""),
          .metadata.name,
          (.spec.storageClassName // ""),
          (.spec.csi.volumeHandle // ""),
          (.spec.csi.volumeAttributes.imageName // ""),
          (.spec.csi.volumeAttributes.volumeName // ""),
          ""
        ]
      elif .spec.csi.driver == "cephfs.csi.ceph.com" then
        [
          $host,
          $uuid,
          "cephfs",
          (.spec.claimRef.namespace // ""),
          (.spec.claimRef.name // ""),
          .metadata.name,
          (.spec.storageClassName // ""),
          (.spec.csi.volumeHandle // ""),
          (.spec.csi.volumeAttributes.subvolumeName // ""),
          (.spec.csi.volumeAttributes.fsName // ""),
          (.spec.csi.volumeAttributes.subvolumeGroup // "")
        ]
      else
        empty
      end
    | @csv
  '
} > "${TMP_ALL}"

mv "${TMP_ALL}" "${COMBINED_FILE}"

echo "[k3s-pv-index] Wrote:"
echo "  - ${RBD_FILE}"
echo "  - ${CEPHFS_FILE}"
echo "  - ${COMBINED_FILE}"
echo "[k3s-pv-index] Node UUID: ${NODE_UUID}"
```

### 6c. `kopia-snapshot-notify.sh`

**Lives at**: `/usr/local/sbin/kopia-snapshot-notify.sh` inside the `kopia` LXC (CT 111 on `pve-ugreen`)
**Cron**: every Kopia source in the LXC crontab runs through it (see [§7](#7-cron-entries-verbatim-by-host))
**Dependencies**: `kopia`, `jq`, `curl`, `flock`, `timeout`, `find`
**Required state in the LXC**:

- `/etc/kopia-notify/discord-webhook.url` (mode 0600): Discord webhook URL
- `/etc/kopia-notify/healthchecks.map` (mode 0600): one `<source path>=<ping URL>` line per source
- `/root/.config/kopia/repository.config` connected to the filesystem repo at `/mnt/zbackup/kopia-repo`

Two guards wrap the snapshot:

- **Overlap guard (2026-09-01)**: a per-source `flock`. If the previous run of the same source is still going, this run is skipped without pinging Healthchecks.
- **Empty / unreadable source guard (2026-12-04)**: if the source cannot be listed within 60 s or has no entries, no snapshot is taken and the run fails with exit 3 (red Discord embed, Healthchecks `/fail`).

```bash
#!/bin/bash
# Wraps `kopia snapshot create` with a Discord webhook notification + Healthchecks.io heartbeat.
#
# Usage:
#   kopia-snapshot-notify.sh <source_path> [extra-kopia-args...]
#
# Files:
#   /etc/kopia-notify/discord-webhook.url   — Discord webhook URL (mode 0600)
#   /etc/kopia-notify/healthchecks.map      — source-path → ping-URL mapping (mode 0600)
#
# Behavior:
#   - Original kopia output preserved on stdout (cron's >> /var/log/...log captures it)
#   - On success: green Discord embed + healthchecks ping
#   - On error within snapshot but exit=0: amber Discord embed + healthchecks ping (success)
#   - On failure: red Discord embed + healthchecks /fail ping
#   - Exits with kopia's exit code

set -uo pipefail

WEBHOOK_FILE=/etc/kopia-notify/discord-webhook.url
HC_MAP_FILE=/etc/kopia-notify/healthchecks.map
KOPIA=/usr/bin/kopia

if [ $# -lt 1 ]; then
    echo "Usage: $0 <source_path> [extra-kopia-args...]" >&2
    exit 2
fi

SOURCE_PATH="$1"; shift
HOSTNAME_VAL=$(hostname)

# --- Overlap guard (added 2026-09-01) ---------------------------------------
# Without this, a snapshot that overruns its window lets the next night's cron
# start a SECOND snapshot of the same source. On 2026-08-30 a /mnt/cephfs-k3s
# run overran; by 2026-09-01 seven snapshots were running concurrently on this
# 2-core/4GB LXC, none completed, the host hit load 24 with 51% iowait, and
# every Healthchecks.io heartbeat went DOWN.
#
# Take a per-source non-blocking lock. If it is already held, skip this run and
# exit 0 WITHOUT pinging Healthchecks — a genuinely stuck source then shows up
# as a missed heartbeat, which is the correct signal.
LOCK_FILE="/var/lock/kopia-snap$(printf '%s' "$SOURCE_PATH" | tr '/' '-').lock"
exec 9>"$LOCK_FILE" || { echo "ERROR: cannot open lock file $LOCK_FILE" >&2; exit 2; }
if ! flock -n 9; then
    echo "SKIPPED $(date -Is): a snapshot of $SOURCE_PATH is already running (lock $LOCK_FILE held)." >&2
    exit 0
fi
# ---------------------------------------------------------------------------

if [ ! -r "$WEBHOOK_FILE" ]; then
    echo "ERROR: cannot read $WEBHOOK_FILE" >&2
    exit 2
fi
WEBHOOK=$(cat "$WEBHOOK_FILE")

LOG_FILE=$(mktemp /tmp/kopia-snap.XXXXXX.log)
trap 'rm -f "$LOG_FILE"' EXIT

START=$(date +%s)

# --- Empty / unreadable source guard (added 2026-12-04) ----------------------
# From 2026-11-26 to 2026-12-04 /mnt/rbd-backup was an empty directory (the RBD
# export upstream was failing) and kopia happily created nine 0-byte snapshots,
# reported OK to Discord + Healthchecks, and let retention roll real snapshots
# off. A source that cannot be listed within 60 s, or that has no entries, is
# now a FAILURE (exit 3): no snapshot is taken, Discord goes red and
# Healthchecks gets a /fail ping.
FIRST_ENTRY=$(timeout 60 find "$SOURCE_PATH" -mindepth 1 -maxdepth 1 -print -quit 2>"$LOG_FILE")
LS_RC=$?
if [ "$LS_RC" != "0" ]; then
    echo "ERROR: cannot list $SOURCE_PATH (find rc=$LS_RC; 124 = timed out, mount probably hung). Snapshot NOT taken." >> "$LOG_FILE"
    EXIT_CODE=3
elif [ -z "$FIRST_ENTRY" ]; then
    echo "ERROR: $SOURCE_PATH is empty. Refusing to snapshot an empty source. Snapshot NOT taken." >> "$LOG_FILE"
    EXIT_CODE=3
else
    "$KOPIA" snapshot create "$SOURCE_PATH" "$@" > "$LOG_FILE" 2>&1
    EXIT_CODE=$?
fi
# -----------------------------------------------------------------------------

END=$(date +%s)
DURATION=$((END - START))
DURATION_HMS=$(printf '%dh%02dm%02ds' $((DURATION/3600)) $((DURATION%3600/60)) $((DURATION%60)))

cat "$LOG_FILE"

CREATED_LINE=$(grep -E "^Created snapshot" "$LOG_FILE" | tail -1 || true)
SNAP_ID=$(echo "$CREATED_LINE" | sed -nE 's/.*and ID ([a-f0-9]+).*/\1/p')

SNAP_SIZE="(n/a)"; SNAP_FILES="(n/a)"; SNAP_DIRS="(n/a)"; SNAP_ERRORS="0"
if [ "$EXIT_CODE" = "0" ]; then
    LATEST=$("$KOPIA" snapshot list "$SOURCE_PATH" 2>/dev/null | grep -E "^  " | tail -1 || true)
    if [ -n "$LATEST" ]; then
        S=$(echo "$LATEST" | grep -oE '[0-9.]+ [KMGT]?B' | head -1)
        F=$(echo "$LATEST" | grep -oE 'files:[0-9]+' | sed 's/files://')
        D=$(echo "$LATEST" | grep -oE 'dirs:[0-9]+'  | sed 's/dirs://')
        E=$(echo "$LATEST" | grep -oE 'errors:[0-9]+' | sed 's/errors://')
        [ -n "$S" ] && SNAP_SIZE="$S"
        [ -n "$F" ] && SNAP_FILES="$F"
        [ -n "$D" ] && SNAP_DIRS="$D"
        [ -n "$E" ] && SNAP_ERRORS="$E"
    fi
fi

# Choose color/emoji
if [ "$EXIT_CODE" != "0" ]; then
    COLOR=15548997; EMOJI="❌"; STATUS="FAILED"
elif [ "$SNAP_ERRORS" != "0" ]; then
    COLOR=16763904; EMOJI="⚠️"; STATUS="OK with errors"
else
    COLOR=5763719;  EMOJI="✅"; STATUS="OK"
fi

# ===== Discord embed =====
LAST_LINES=""
if [ "$EXIT_CODE" != "0" ]; then
    LAST_LINES=$(tail -10 "$LOG_FILE" | tr '\r' '\n' | tail -10 | head -c 800)
fi

PAYLOAD=$(jq -nc \
    --arg title "$EMOJI Kopia $STATUS — $SOURCE_PATH" \
    --argjson color "$COLOR" \
    --arg source "$SOURCE_PATH" \
    --arg duration "$DURATION_HMS" \
    --arg host "$HOSTNAME_VAL" \
    --arg size "$SNAP_SIZE" \
    --arg files "$SNAP_FILES" \
    --arg dirs "$SNAP_DIRS" \
    --arg errors "$SNAP_ERRORS" \
    --arg snapid "${SNAP_ID:-(none)}" \
    --arg lastlines "$LAST_LINES" \
    --arg exitcode "$EXIT_CODE" \
    '{embeds:[{title:$title, color:$color,
        fields: ([
            {name:"Host", value:$host, inline:true},
            {name:"Source", value:$source, inline:true},
            {name:"Duration", value:$duration, inline:true}
        ] + (if $exitcode == "0" then [
            {name:"Size", value:$size, inline:true},
            {name:"Files", value:$files, inline:true},
            {name:"Dirs", value:$dirs, inline:true},
            {name:"Errors", value:$errors, inline:true},
            {name:"Snapshot ID", value:("`" + $snapid + "`"), inline:false}
        ] else [
            {name:"Exit code", value:$exitcode, inline:true},
            {name:"Last log lines", value:("```\n" + $lastlines + "\n```"), inline:false}
        ] end)),
        timestamp:(now|todate)}]}')

curl -fsS -m 10 -H "Content-Type: application/json" -X POST -d "$PAYLOAD" "$WEBHOOK" >/dev/null \
    || echo "WARN: discord notification failed" >&2

# ===== Healthchecks.io ping =====
if [ -r "$HC_MAP_FILE" ]; then
    HC_URL=$(grep "^${SOURCE_PATH}=" "$HC_MAP_FILE" | head -1 | cut -d= -f2-)
    if [ -n "$HC_URL" ]; then
        if [ "$EXIT_CODE" = "0" ]; then
            curl -fsS -m 10 "$HC_URL" >/dev/null \
                || echo "WARN: healthcheck ping failed" >&2
        else
            curl -fsS -m 10 -X POST --data "exit_code=$EXIT_CODE" "$HC_URL/fail" >/dev/null \
                || echo "WARN: healthcheck fail-ping failed" >&2
        fi
    fi
fi

exit $EXIT_CODE
```

### 6d. USB Ceph NIC re-attach on `pve-ugreen`

`pve-ugreen` reaches the Ceph public network (`192.168.99.0/24`) through a USB 5GbE NIC (`enx803f5dd27d1f`, Realtek `0bda:8157`) that is the only port of `vmbr9`. ifupdown2 does not react to hotplug, so a USB re-enumeration leaves the new netdev down and outside the bridge. A udev rule now starts a oneshot service that puts it back. Verified 2026-12-04 by de-authorizing and re-authorizing the USB device: `vmbr9` had carrier again after 17 s.

**`/etc/udev/rules.d/99-usb-ceph-nic-reattach.rules`**

```
# When the USB Ceph NIC (re)appears, start the service that puts it back in vmbr9.
# Matched by MAC, not KERNEL name: at "add" time the kernel name is still eth0.
# vmbr9 inherits the same MAC, hence the KERNEL exclusion.
ACTION=="add|move", SUBSYSTEM=="net", KERNEL!="vmbr*", ATTR{address}=="80:3f:5d:d2:7d:1f", RUN+="/usr/bin/systemctl --no-block start ceph-nic-reattach.service"
```

**`/etc/systemd/system/ceph-nic-reattach.service`** (no `[Install]` section: it is only ever started by udev or by hand)

```ini
[Unit]
Description=Re-attach USB Ceph NIC to vmbr9 after a USB re-enumeration
After=networking.service

[Service]
Type=oneshot
ExecStart=/usr/local/sbin/ceph-nic-reattach.sh
```

**`/usr/local/sbin/ceph-nic-reattach.sh`** (logs to the journal under the tag `ceph-nic-reattach`)

```bash
#!/bin/bash
# Re-attach the USB 5GbE Ceph NIC to its bridge after a USB re-enumeration.
#
# pve-ugreen reaches the Ceph public network (192.168.99.0/24) through a USB
# NIC that is the only port of vmbr9. ifupdown2 does not react to hotplug: when
# the NIC drops off the bus and comes back (2026-11-24, "Tx status -71") the new
# netdev stays admin-DOWN and outside the bridge, and the host silently loses
# Ceph until someone runs `ifreload -a`. That outage lasted nine days.
#
# Started by udev (99-usb-ceph-nic-reattach.rules) through
# ceph-nic-reattach.service every time the NIC appears. Safe to run by hand.
set -u
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

NIC="${CEPH_NIC:-enx803f5dd27d1f}"
BRIDGE="${CEPH_BRIDGE:-vmbr9}"
log() { logger -t ceph-nic-reattach -- "$*"; echo "$*"; }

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
```

After editing: `systemctl daemon-reload && udevadm control --reload`. Manual run: `systemctl start ceph-nic-reattach.service`.

---

## 7. Cron entries (verbatim, by host)

### `pve-ugreen` (root crontab)

```cron
# nightly ceph-rbd backup to run before Kopia sends it to zbackup
0 0 * * * /usr/local/sbin/rbd-nightly-backup.sh >> /var/log/rbd-nightly-backup.log 2>&1
0 3 * * * rm -rf /var/tmp/vzdumptmp*
```

### `kopia` LXC (root crontab)

```cron
# Layer 3: RBD nightly exports (renamed from /mnt/cephfs to /mnt/rbd-backup on 2026-05-08)
45 2 * * * /usr/local/sbin/kopia-snapshot-notify.sh /mnt/rbd-backup --parallel=4 >> /var/log/kopia-rbd-backup.log 2>&1
# Layer 4: Live CephFS PVCs
10 3 * * * /usr/local/sbin/kopia-snapshot-notify.sh /mnt/cephfs-k3s --parallel=4 >> /var/log/kopia-cephfs-k3s.log 2>&1
# Layer 5: QNAP /QNAS subtree (with .kopiaignore excluding media/torrents/usenet)
30 3 * * * /usr/local/sbin/kopia-snapshot-notify.sh /mnt/qnap_alldata --parallel=8 >> /var/log/kopia-qnap.log 2>&1
# Layer 6: PBS datastore mirror (F1, added 2026-05-08)
45 4 * * * /usr/local/sbin/kopia-snapshot-notify.sh /mnt/qnap_pbs --parallel=4 >> /var/log/kopia-pbs.log 2>&1
# Layer 7: Garage S3 backend mirror (F2, added 2026-05-08)
30 5 * * * /usr/local/sbin/kopia-snapshot-notify.sh /mnt/qnap_garage --parallel=4 >> /var/log/kopia-garage.log 2>&1
# Layer 8: QNAP Container Station data (added 2026-05-08; covers Garage container image+config)
0 6 * * * /usr/local/sbin/kopia-snapshot-notify.sh /mnt/qnap_container --parallel=4 >> /var/log/kopia-container.log 2>&1
# Layer 9: QNAP appdata (added 2026-05-08)
15 6 * * * /usr/local/sbin/kopia-snapshot-notify.sh /mnt/qnap_appdata --parallel=4 >> /var/log/kopia-appdata.log 2>&1
```

> Every source runs through the [`kopia-snapshot-notify.sh`](#6c-kopia-snapshot-notifysh) wrapper (Discord + Healthchecks, overlap guard, empty-source guard). Times are **UTC** inside the LXC.
>
> The old `/mnt/cephfs` cron line was removed when the source was renamed to `/mnt/rbd-backup` on 2026-05-08. Existing `/mnt/cephfs` snapshots in the repo remain (aging out per retention).

### k3s masters (root crontab on each — staggered minutes)

```cron
# master-1 (192.168.90.161)
5 1 * * * /usr/local/sbin/k3s-pv-index.sh >/var/log/k3s-pv-index.log 2>&1

# master-2 (192.168.90.162)
7 1 * * * /usr/local/sbin/k3s-pv-index.sh >/var/log/k3s-pv-index.log 2>&1

# master-3 (192.168.90.163)
9 1 * * * /usr/local/sbin/k3s-pv-index.sh >/var/log/k3s-pv-index.log 2>&1
```

### `pve-mammoth` / `pve-whistler` / `pve-zermatt` / `pve-mac`

Empty (vzdump runs from `pvescheduler.service` reading `/etc/pve/jobs.cfg`, not from cron).

---

## 8. Configuration files (verbatim)

### Kopia LXC mountpoints — `/etc/pve/lxc/111.conf` on `pve-ugreen`

```
arch: amd64
cores: 2
features: nesting=1
hostname: kopia-lxc
memory: 4096
mp0: /mnt/pve/cephfs-swarm,mp=/mnt/cephfs                            # (deprecated as Kopia source 2026-05-08; bind-mount kept for legacy access)
mp1: /zbackup,mp=/mnt/zbackup
mp2: /mnt/pve/cephfs-k3s,mp=/mnt/cephfs-k3s
mp3: /mnt/pve/tank,mp=/mnt/qnap_alldata
mp4: /mnt/qnap_pbs,mp=/mnt/qnap_pbs,ro=1                             # F1 added 2026-05-08
mp5: /mnt/qnap_root/garage,mp=/mnt/qnap_garage,ro=1                  # F2 added 2026-05-08
mp6: /zbackup/rbd-backup,mp=/mnt/rbd-backup,ro=0                     # 2026-06-05: repointed off cephfs-swarm to local ZFS
mp7: /mnt/qnap_root/Container,mp=/mnt/qnap_container,ro=1            # added 2026-05-08
mp8: /mnt/qnap_root/appdata,mp=/mnt/qnap_appdata,ro=1                # added 2026-05-08
net0: name=eth0,bridge=vmbr0,hwaddr=BC:24:11:A2:BB:B1,ip=dhcp,type=veth
onboot: 1
ostype: debian
rootfs: local:111/vm-111-disk-0.raw,size=50G
swap: 0
tags: backup;kopia
unprivileged: 0
```

> Note: `unprivileged: 0` (privileged). Required so the kernel CephFS client and ZFS bind-mount work cleanly.
> mp6 is the only RW bind (`ro=0`) — but Kopia only reads from it. Since 2026-06-05 the mp6 path is the local ZFS `/zbackup/rbd-backup` (no longer a subdir of the mp0 cephfs mount); the Kopia source keeps its clean name (`/mnt/rbd-backup`) so nothing downstream of the bind changed.

### `pve-ugreen` `/etc/fstab` additions (F1 + F2)

```fstab
# F1: PBS datastore mirror to Kopia (RO, audit 2026-05-07, applied 2026-05-08)
192.168.1.252:/proxmox/proxmox-backup-server /mnt/qnap_pbs nfs4 ro,_netdev,vers=4.1,noauto,x-systemd.automount,x-systemd.idle-timeout=600 0 0

# F2: QNAP volume root for Garage backup (RO, applied 2026-05-08)
192.168.1.252:/share/CACHEDEV1_DATA/CACHEDEV1_DATA /mnt/qnap_root nfs ro,_netdev,vers=3,noauto,x-systemd.automount,x-systemd.idle-timeout=600 0 0
```

> Note F2 uses NFSv3 because `/garage` is not in the QNAP's NFSv4 export pseudo-fs. The volume root export (`/share/CACHEDEV1_DATA/CACHEDEV1_DATA`) is wildcard-RO and works over NFSv3. The LXC then bind-mounts only the `garage/` subdirectory.

### Kopia repository — `kopia repository status` on kopia-lxc

```
Description:         Repository in Filesystem: /mnt/zbackup/kopia-repo
Storage type:        filesystem
Storage capacity:    23.8 TB
Storage available:   23.1 TB
Hash:                BLAKE2B-256-128
Encryption:          AES256-GCM-HMAC-SHA256
Splitter:            DYNAMIC-4M-BUZHASH
Format version:      3
Content compression: true
Epoch Manager:       enabled
```

### Kopia global retention policy

```
Annual snapshots:                        3
Monthly snapshots:                      24
Weekly snapshots:                        4
Daily snapshots:                         7
Hourly snapshots:                       48
Latest snapshots:                       10
```

### Kopia per-source ignore rules (post-fix)

```
/mnt/cephfs-k3s     →   ignore:  /volumes/_deleting/    (silences ~750 fatal-error log lines per run from CSI tombstones being garbage-collected)
/mnt/qnap_container →   ignore:  /@Recycle/             (QNAP trash inside Container Station data)
/mnt/qnap_alldata   →   .kopiaignore at /QNAS root:
                                 /data/media/**
                                 /data/torrents/**
                                 /data/usenet/**
                                 /@Recycle/**
                                 /.Recycle/**
                                 /.Trash-*/**
                                 /.streams/**
                                 /.@upload_cache/**
                                 /@Recently-Snapshot/**
```

Apply with:
```bash
kopia policy set --add-ignore "/volumes/_deleting/" /mnt/cephfs-k3s
kopia policy set --add-ignore "/@Recycle/"          /mnt/qnap_container
```

### PBS — `/etc/proxmox-backup/datastore.cfg`

```
datastore: pbs-backups
	gc-schedule daily
	notification-mode notification-system
	path /mnt/pbs-backups
```

### PBS — `/etc/proxmox-backup/prune.cfg`

```
prune: default-pbs-backups-2b425983-d26
	keep-daily 7
	keep-last 17
	keep-monthly 2
	keep-weekly 8
	schedule daily
	store pbs-backups
```

### PBS — verify job (queryable, no cfg file)

```
id: v-e00654e0-3168
store: pbs-backups
schedule: monthly
ignore-verified: 1
outdated-after: 30 days
```

### PBS — `/etc/fstab` (datastore mount)

```
/dev/pbs/root / ext4 errors=remount-ro 0 1
/dev/pbs/swap none swap sw 0 0
proc /proc proc defaults 0 0
192.168.1.252:/proxmox/proxmox-backup-server /mnt/pbs-backups nfs defaults 0 0
```

### PVE backup job — `/etc/pve/jobs.cfg` (cluster-wide)

```
vzdump: backup-f4e795e8-28be
	schedule 02:00
	all 1
	enabled 1
	exclude 299
	fleecing 0
	mode snapshot
	notes-template {{guestname}}
	storage pbs-backups
```

### Volsync ReplicationSource — generated by Kyverno

The `volsync-pvc-backup-restore-kopia` ClusterPolicy generates this shape for every backup-labelled PVC (per-PVC values come from jmesPath context vars over the source PVC):

```yaml
apiVersion: volsync.backube/v1alpha1
kind: ReplicationSource
metadata:
  name: <pvc>-backup
  namespace: <pvc-namespace>
spec:
  sourcePVC: <pvc>
  trigger:
    schedule: "<len(ns)%60> 2 * * *"   # daily — or "<len(ns)%60> * * * *" for hourly
  kopia:
    repository: volsync-<pvc>          # Secret name (also Kyverno-generated)
    copyMethod: Snapshot
    # Point-in-time copy:
    #   ceph-rbd PVC → ceph-rbd + ReadWriteOnce (RBD copy-on-write clone)
    #   cephfs   PVC → cephfs-backingsnapshot + ReadOnlyMany
    #                  (ceph-csi shallow snapshot mount, Phase 2 2026-05-22)
    storageClassName: <pitStorageClass>
    volumeSnapshotClassName: <snapClass>
    accessModes: [<pitAccessMode>]
    cacheCapacity: <volsync.backup/cache-capacity annotation || 5Gi>
    cacheStorageClassName: ceph-rbd
    cacheAccessModes: [ReadWriteOnce]
    moverSecurityContext: { fsGroup: 1000, runAsUser: 1000, runAsGroup: 1000 }
    # Kopia source identity — shared bucket, each app is one identity
    hostname: <namespace>
    username: <pvc>-backup
    sourcePathOverride: /data
    # NOTE: no `retain:` block — retention is central Kopia repo policy +
    # the KopiaMaintenance CRD, not per-RS.
```

### QNAP NFS exports (relevant ones)

```
/share/CACHEDEV1_DATA/CACHEDEV1_DATA      *(ro)  192.168.1.0/24(rw)        # legacy "all data" root export
/share/NFSv=4/ALLDATA                     *(ro)  192.168.1.0/24(rw)        # alias of above via NFSv4 root
/share/CACHEDEV1_DATA/QNAS                  192.168.1.20(rw)               # used by Kopia /mnt/qnap_alldata
/share/CACHEDEV1_DATA/proxmox               192.168.1.20,1.245(rw)         # PBS datastore (NOT Kopia)
/share/CACHEDEV1_DATA/pve-ha                192.168.1.20,1.244,1.253(rw)   # PVE shared-nfs
/share/CACHEDEV1_DATA/Container             192.168.1.0/24(rw)             # docker-swarm era; not in Kopia
```

---

## 9. Critical findings & gaps

### F1 — PBS data: secondary copy via Kopia ✅ implemented 2026-05-08

PBS writes ~2.0 TB to `/share/CACHEDEV1_DATA/proxmox/proxmox-backup-server/` on QNAP (.chunks 2.0 TB / vm 1.2 GB / ct 37 MB; total 2.0 TB measured via NFS walk — note: original audit number of 301 GB came from QNAP-local `du` and was wrong). Kopia's QNAS job mounts `qnas:/QNAS` only and didn't cover this path.

**What was done** (commit on `docs/backup-f1-f2-implemented` branch):

1. On `pve-ugreen` added to `/etc/fstab`:
   ```
   192.168.1.252:/proxmox/proxmox-backup-server /mnt/qnap_pbs nfs4 ro,_netdev,vers=4.1,noauto,x-systemd.automount,x-systemd.idle-timeout=600 0 0
   ```
2. `pct set 111 -mp4 /mnt/qnap_pbs,mp=/mnt/qnap_pbs,ro=1` (hot-added, no restart needed on PVE 9)
3. Cron added to kopia-lxc root crontab:
   ```cron
   45 4 * * * /usr/bin/kopia snapshot create /mnt/qnap_pbs --parallel=4 >> /var/log/kopia-pbs.log 2>&1
   ```
4. Initial seed kicked off in background 2026-05-08 02:33 UTC (~2 TB; ~6-8 h with concurrent jobs running). Validation snapshot of `ct/` succeeded first (37 MB / 1194 files / 3 s).

**Read-only mount everywhere**: any write attempt from kopia returns EROFS — verified during setup. Kopia only reads.

**04:45 UTC chosen** because PBS daily GC + prune typically complete before then, capturing a relatively stable chunk store. PBS may still be writing during the run; Kopia logs read errors for any chunks GC'd mid-walk and continues.

### F2 — Garage S3: secondary copy via Kopia ✅ implemented 2026-05-08

**Important architecture correction from the original audit**: Garage runs as a **Docker container natively on the QNAP**, not in the K8s cluster. Ingress hostnames `garage.lab.mainertoo.com` (S3 API) and `garageui.lab.mainertoo.com` (web UI) both resolve to `192.168.90.180`. Data lives on the QNAP local filesystem at `/share/CACHEDEV1_DATA/garage/{config,data,meta}` (~168 GB). Confirmed by `kubectl get pods -A | grep garage` returning empty plus `ps` on QNAP showing `/garage server`.

**What was done**:

1. The QNAP doesn't expose `/garage` via NFSv4 (not in `showmount -e`). It does expose the volume root `/share/CACHEDEV1_DATA/CACHEDEV1_DATA` via NFSv3 (wildcard RO + 192.168.1.0/24 RW from existing `/etc/exports`).
2. On `pve-ugreen` added to `/etc/fstab`:
   ```
   192.168.1.252:/share/CACHEDEV1_DATA/CACHEDEV1_DATA /mnt/qnap_root nfs ro,_netdev,vers=3,noauto,x-systemd.automount,x-systemd.idle-timeout=600 0 0
   ```
3. `pct set 111 -mp5 /mnt/qnap_root/garage,mp=/mnt/qnap_garage,ro=1` — bind-mounts **only the `garage/` subdir** of the volume root into the LXC, not the whole 31 TB volume.
4. Cron added:
   ```cron
   30 5 * * * /usr/bin/kopia snapshot create /mnt/qnap_garage --parallel=4 >> /var/log/kopia-garage.log 2>&1
   ```
5. Validation snapshot of `garage/config` (1 file, 756 B, 0 s). Initial seed kicked off in background 2026-05-08 03:19 UTC.

**Consistency note**: Garage may write objects during the snapshot. Kopia data on top is content-addressed (each blob lives at a deterministic hashed path), so half-written objects produce a missing-blob symptom rather than a corrupt-blob one. Recoverability remains high. If Garage growth becomes high-churn, consider adding `rclone sync` from the S3 endpoint to a staging dir as a future improvement (cleanly consistent at the S3 object level).

### F3 — Single failure domain on QNAP — partially mitigated

PBS, Garage, K8s NFS-CSI, `pve-ha` shared storage, and Kopia's QNAS source are all on one QNAP. Before F1+F2: Kopia → zbackup escaped this domain only for one of those four. **After F1+F2**: PBS data and Garage data also escape to zbackup. Remaining single-point-of-failure: K8s NFS-CSI provisioner targets and `pve-ha` shared storage (both small/empty today). Full mitigation requires offsite per [§11](#11-offsite-dr-comparison).

### F4 — PostgreSQL backed up via raw-PVC volsync *(severity: MEDIUM)*

`dawarich-db` and `authentik-postgresql` are PostgreSQL data volumes backed up by volsync directly. **Crash-consistent, not app-consistent**. Restore may produce a corrupt database needing `pg_resetwal` or worse.

**Fix shape**: migrate both to CNPG with native logical/physical backup to S3. Separate project. Until then, keep the current backup but add a periodic `pg_dump`-to-volsync sidecar.

### F5 — No PBS sync target; no offsite copy of any layer *(severity: MEDIUM)*

`/etc/proxmox-backup/sync.cfg` is empty. The backup graph terminates at zbackup, in the same physical room and on the same admin credentials as everything else. See [§11](#11-offsite-dr-comparison).

### F6 — PBS prune keeps only 2 monthly snapshots *(severity: LOW)*

A regression detected ≥3 months after introduction has no clean rollback. Recommend `keep-monthly: 6`.

### F7 — Kopia logs unrotated *(severity: LOW)*

`/var/log/kopia-cephfs.log` is 76 MB. Will eventually fill the LXC root.

**Fix**: drop on kopia-lxc:

```
# /etc/logrotate.d/kopia
/var/log/kopia-*.log {
    weekly
    rotate 8
    compress
    missingok
    notifempty
    copytruncate
}
```

### F8 — Kopia maintenance is auto-scheduled; explicit cron is belt-and-braces *(severity: LOW)*

Verified during audit: Kopia 0.22 has auto-maintenance enabled on this repo:

- **Quick cycle**: every 1 h
- **Full cycle**: every 24 h
- **Cleanup-logs**: runs daily ~21:50 UTC (visible in `kopia maintenance info` history)

So this is fine as-is. Optional belt-and-braces explicit weekly cron:

```cron
0 5 * * 0 /usr/bin/kopia maintenance run --full --safety=full >> /var/log/kopia-maint.log 2>&1
```

### F9 — `kube-rbd` pool empty *(severity: trivial)*

Legacy. Removable. No backup impact.

✅ **Resolved 2026-09-15:** verified empty and unreferenced, removed with `pveceph pool destroy kube-rbd`.

### F10 — `mp2` LXC mountpoint not visible on host *(severity: trivial)*

The LXC mounts CephFS k3s-fs directly via the kernel ceph client (privileged container), bypassing the host's `mp2` bind. Harmless today but means the LXC depends on having ceph keyring + connectivity directly inside it. If the LXC ever moves to `unprivileged`, this breaks.

---

## 10. Recommendations (prioritized)

| Priority | Action | Effort | Buys you |
|---|---|---|---|
| ~~P0~~ ✅ | ~~Mirror PBS dir into Kopia (F1)~~ — **done 2026-05-08** | 30 min | A second copy of every VM/LXC backup |
| ~~P0~~ ✅ | ~~Mirror Garage dir into Kopia (F2)~~ — **done 2026-05-08** | 1 hr | A second copy of every volsync repo |
| ~~P0~~ ✅ | ~~Mirror QNAP Container/appdata into Kopia~~ — **done 2026-05-08** | 30 min | Garage container image+config recoverable; QNAP service state preserved |
| ~~P1~~ ✅ | ~~Rename `/mnt/cephfs` source to `/mnt/rbd-backup`~~ — **done 2026-05-08** | 15 min | Source name matches purpose |
| ~~P1~~ ✅ | ~~Clean up legacy ~122 GB on cephfs swarm pool~~ — **done 2026-05-08** | passive (rm) | Stop daily-snapshotting docker-swarm corpse |
| ~~P1~~ ✅ | ~~Add `/volumes/_deleting/` ignore rule on cephfs-k3s~~ — **done 2026-05-08** | 1 min | Silence ~750 fatal-error log lines per run |
| P0 | Stand up an offsite target (see §11) — *waiting on offsite NAS hardware* | 1–8 hr | Real disaster recovery |
| P1 | Bump PBS `keep-monthly` to 6 | 1 min | Longer regression-detection window |
| P1 | Add logrotate for `/var/log/kopia-*.log` | 5 min | Prevent kopia-lxc / filling |
| P1 | Add weekly `kopia maintenance run --full` cron | 5 min | Repo health, faster restores (optional — auto-maintenance verified working) |
| P1 | Add monthly `kopia snapshot verify --verify-files-percent=1` per source | 10 min | Catch repo corruption early |
| P1 | Test-restore a VM and a PVC quarterly (calendar reminder) | 30 min/qtr | Backup is unproven until restored |
| P2 | Migrate `dawarich-db` and `authentik-postgresql` to CNPG | 2–4 hr each | App-consistent DB backups |
| ~~P1~~ ✅ | ~~Replace `db_password=` special-case in `rbd-nightly-backup.sh`~~: **branch removed 2026-11-13** (dead since the CNPG migration; the script now uses a read-only SA with no Secret access) | — | — |
| P2 | Document this audit's findings in CLAUDE.md | 5 min | Continuity for future work |
| ~~P3~~ ✅ | ~~Drop legacy `kube-rbd` Ceph pool~~ — **done 2026-09-15** | 5 min | Cleanup |
| P3 | Garage replication or HA config | half-day | Resilience inside cluster |
| P3 | After ~12 months: remove old `/mnt/cephfs` Kopia source once retention has fully aged out | 1 min | UI cleanliness |

---

## 11. Offsite DR comparison

Three serious paths. Differences:

### Option A — Garage S3 mirror (Garage → Garage)

| Pro | Con |
|---|---|
| Native to volsync's S3 backend | Only covers Layer 2; PBS/Kopia layers still local |
| Kopia data is end-to-end encrypted (offsite host can be untrusted) | Requires running a second Garage cluster (operational complexity) |
| Replication is delta-only (chunks) | If volsync produces broken backups, this faithfully replicates them |
| | Recovery: re-point volsync at offsite endpoint |

### Option B — Ceph RGW S3 mirror

| Pro | Con |
|---|---|
| If you ever phase out Garage, RGW is the natural successor | RGW multisite setup is heavyweight (realm/zonegroup/zone) |
| Lives in the system you already operate | Adds blast-radius surface in same physical cluster |
| | Doesn't solve PBS/Kopia layers either |

### Option C — Kopia repository sync to offsite

| Pro | Con |
|---|---|
| Covers Layers 3+4+5 already; AND once F1+F2 are fixed, it covers ALL layers | Same compromise risk: corrupt local repo → corrupt offsite repo (mitigated by `kopia maintenance run --full --safety=full` weekly + monthly verify) |
| Lowest operational complexity (`kopia repository sync-to` over SFTP) | Bandwidth dominated by content-addressed deltas — small after first seed |
| End-to-end encryption with the Kopia password (offsite host untrusted) | Initial seed of 658 GB → 1+ TB (after F1+F2) takes time over residential upload |
| Recovery: `kopia repository connect sftp ...` from anywhere | |

### Recommendation: **Option C, after fixing F1 + F2**

Reasoning:

1. F1+F2 funnel everything into one Kopia repo on zbackup. After that, you have **one thing** to ship offsite.
2. `kopia repository sync-to` ships only repo deltas, end-to-end encrypted, deduplicated.
3. Target options (cheapest first): Raspberry Pi + 6 TB external HDD at a friend's house over Tailscale. Or B2/Wasabi/R2 (`kopia repository connect s3`).
4. Verify monthly: `kopia repository verify` against the offsite repo. This is what proves you have a real second copy — not just a configured one.
5. Migration path if the offsite host turns out to be S3-shaped (B2/Wasabi/R2): swap "Kopia SFTP repo" → "Kopia S3 repo". Same shape.

---

## 12. Recovery runbook

### 12.0 Triage — what's broken?

```bash
# Layer 1 (PBS reachable + datastore mounted)
$ ssh pbs 'mount | grep pbs-backups; proxmox-backup-manager datastore list'

# Layer 2 (volsync + Garage healthy)
$ ssh pve-ugreen 'kubectl get pods -n volsync-system; kubectl get pods -A | grep garage; kubectl get replicationsources -A | head'

# Layer 3+4+5 (Kopia repo healthy)
$ ssh kopia 'kopia repository status; kopia snapshot list | tail -20'

# Inventory: latest CSV
$ ssh ubuntu@192.168.90.161 'sudo head -20 /var/backups/pv-index-k3s.csv'

# Inventory: latest .meta.txt
$ ssh pve-ugreen 'ls /zbackup/rbd-backup/ | head -1'
```

### 12.1 Restore a single PVC — preferred: label-driven Kopia (Layer 2)

Restore is **automatic**. On a fresh PVC create, the Kyverno mutate rule
injects `spec.dataSourceRef → ReplicationDestination/<pvc>-backup` and the
populator pulls the latest Kopia snapshot from the shared `volsync-kopia` repo
as the PVC binds. There is no Component to switch, no `VOLSYNC_RESTORE_TOKEN`.

Steps:

1. `flux suspend hr -n <ns> <app>` and scale Deployment/StatefulSet to 0.
2. `kubectl -n <ns> delete pvc <pvc>` — Flux will recreate it.
3. `flux resume hr -n <ns> <app>` (or wait for the next reconcile). Watch:
   ```bash
   kubectl -n <ns> get pvc <pvc> -w
   kubectl -n <ns> get replicationdestination <pvc>-backup -w
   ```
4. Once the PVC is `Bound` (populator finished), scale the app back up.

**Restore the PVC EMPTY** (skip auto-restore): add
`volsync.backup/skip-restore: "true"` (+ `volsync.backup/skip-restore-reason`)
to the PVC manifest before recreation. Alerting fires at T+1h (info) /
T+24h (warn) while that annotation is on.

**Restore an OLDER snapshot** (not latest): patch the `ReplicationDestination`
to select an earlier snapshot via Kopia's `restoreAsOf` / `previous` and
trigger it. Verify the exact field names against the volsync Kopia
`ReplicationDestination` spec before patching.

### 12.2 Restore a single PVC — fallback: Kopia (Layer 3 or 4)

#### RBD-backed PVC

```bash
# 1. Identify the csi-vol UUID
k8s$ kubectl get pv $(kubectl -n <ns> get pvc <pvc> -o jsonpath='{.spec.volumeName}') \
     -o jsonpath='{.spec.csi.volumeAttributes.imageName}'
# Or from the inventory CSV:
$ ssh ubuntu@192.168.90.161 'sudo grep <pvc> /var/backups/rbd-pv-index-k3s.csv'

# 2. Mount the desired Kopia snapshot
kopia# kopia snapshot list /mnt/cephfs | tail -10
kopia# kopia snapshot mount <snapshot-id> /mnt/restore

# 3. Find image; verify with .meta.txt
kopia# ls /mnt/restore/rbd-backup/csi-vol-fa7e.../
kopia# cat /mnt/restore/rbd-backup/csi-vol-fa7e.../*.meta.txt

# 4. Push to a new RBD volume on a master VM
$ ssh kopia 'cat /mnt/restore/rbd-backup/csi-vol-fa7e.../csi-vol-fa7e...-2026-05-01.img' \
   | ssh ubuntu@192.168.90.161 'sudo tee /tmp/restore.img > /dev/null'
k8s$ sudo rbd import --image-format 2 /tmp/restore.img k3s-rbd/restore-<pvc>

# 5. Stop app, swap PV/PVC, start app (or use clone-and-rename)
# 6. Cleanup
kopia# kopia mount unmount /mnt/restore
```

#### CephFS-backed PVC

```bash
k8s$ kubectl get pv $(kubectl -n <ns> get pvc <pvc> -o jsonpath='{.spec.volumeName}') \
     -o jsonpath='{.spec.csi.volumeAttributes.subvolumeName}'

kopia# kopia snapshot list /mnt/cephfs-k3s
kopia# kopia snapshot mount <snapshot-id> /mnt/restore

# Data lives at /mnt/restore/volumes/csi/<subvolume>/<subvolume>/
# Provision a fresh empty PVC, attach a debug pod, then:
$ rsync -aHAX <kopia-source>/ <target-pvc-mount>/
```

### 12.3 Restore a single VM/LXC from PBS

Web UI: https://pbs:8007 → datastore `pbs-backups` → pick the VM/LXC ID → pick a snapshot → *Restore*.

CLI:

```bash
pve-mac# qmrestore pbs-backups:backup/vm/<vmid>/<timestamp> <new-vmid> --storage local-zfs --force 0
pve-mac# pct restore <new-vmid> pbs-backups:backup/ct/<lxcid>/<timestamp> --storage local-zfs
```

File-level extract:

```bash
pbs# proxmox-backup-client mount --repository localhost:pbs-backups \
        vm/<vmid>/<timestamp> root.pxar /mnt/pbs-extract
pbs# proxmox-backup-client unmount /mnt/pbs-extract
```

### 12.4 Cluster-nuke recovery (no k3s, but Proxmox up)

1. `cd terraform && terraform apply` — rebuilds VMs 661–666
2. `ansible-playbook -i ansible/k3s-cluster/inventory/dynamic_terraform_inventory.sh ansible/k3s-cluster/playbooks/k3s_install.yml`
3. Bootstrap Flux:
   ```bash
   k8s$ kubectl create ns flux-system
   k8s$ kubectl -n flux-system create secret generic sops-age --from-file=age.agekey=<your-age-key>
   # Flux CLI must match the committed Flux version: bootstrap regenerates
   # gotk-components.yaml from the CLI's own version and commits it, so an
   # older CLI silently downgrades Flux in git (both clusters share the repo).
   k8s$ grep -m1 'app.kubernetes.io/version' clusters/production/flux-system/gotk-components.yaml
   k8s$ flux version --client
   # On mismatch, install the committed version (no "v" prefix), then re-check:
   k8s$ curl -s https://fluxcd.io/install.sh | FLUX_VERSION=<version> bash -s /usr/local/bin
   k8s$ flux bootstrap github --owner=mainertoo --repository=kubernetes-lab \
        --branch=master --path=./clusters/production
   ```
4. Wait for `infrastructure` and `flux-system` Kustomizations to be Ready
5. Apps' PVCs **auto-restore** on first reconcile — the Kyverno mutate rule injects `dataSourceRef → ReplicationDestination/<pvc>-backup` and the populator pulls each app's latest Kopia snapshot from the shared `volsync-kopia` bucket. No per-app Component to switch.
6. Per-CNPG-cluster: flip to recovery via `./scripts/dr-flip.sh enable --all`; once base backups land and clusters are healthy, settle with `./scripts/dr-flip.sh disable --i-verified-post-recovery-base-backup --all`.

### 12.5 Total Ceph loss recovery

Sequence:

1. Rebuild Proxmox + Ceph (manual; not Terraform-managed). Recreate pools `k3s-rbd`, `k3s-fs-{data,metadata}`, `ceph-shared`, `ceph-swarm.{meta,data}`.
2. Re-establish CephFS with the same `mds_namespace` names (`k3s-fs`, `ceph-swarm`) so existing CSI volume handles validate.
3. Mount Kopia repo on a recovery VM.
4. Re-import RBD images:
   ```bash
   kopia# kopia snapshot mount <id> /mnt/restore
   for dir in /mnt/restore/rbd-backup/*/; do
       img=$(ls $dir/*.img | head -1)
       name=$(basename $dir)
       cat $dir/*.meta.txt
       rbd import "$img" "k3s-rbd/$name"
   done
   ```
5. Re-import CephFS subvolumes: `ceph fs subvolume create k3s-fs <name> <group>`, then `rsync -aHAX` from `/mnt/restore/volumes/csi/<subvol>/<subvol>/`.
6. Reconstruct PV objects in K8s using the latest `/var/backups/pv-index-k3s.csv` (recovered from PBS backup of master-1's VM disk).
7. Re-bootstrap Flux + apps (steps 3-6 of 12.4).

### 12.6 Loss of QNAP

Today: catastrophic for PBS + Garage + volsync history.
After F1+F2 fixes: Kopia snapshots of `/mnt/qnap_pbs` and `/mnt/qnap_garage` on zbackup are the source of truth. Procedure:

1. Stand up new NAS / repaired QNAP.
2. Restore `/share/CACHEDEV1_DATA/proxmox/proxmox-backup-server/` from kopia snapshot of `/mnt/qnap_pbs`.
3. Restore `/share/CACHEDEV1_DATA/garage/` from kopia snapshot of `/mnt/qnap_garage`.
4. Re-export NFS, point PBS and Garage at the restored paths.
5. Walk through 12.4 (cluster-nuke).

### 12.7 Loss of zbackup pool

Direct losses: all historical Kopia data **and** the latest `rbd-nightly-backup.sh` staging export (since 2026-06-02 the export writes to `/zbackup/rbd-backup`, which lives on this same pool — so a zbackup loss takes today's RBD export too, not just Kopia history). Live Ceph RBD images themselves are unaffected; re-run `rbd-nightly-backup.sh` after the pool is rebuilt to repopulate staging.

Recovery:

1. Replace disks, recreate ZFS mirror, `kopia repository create filesystem`.
2. After offsite is implemented: pull the offsite repo back with `kopia repository sync-from`.
3. Live cluster + PBS continue unaffected.

### 12.8 Loss of Garage S3

```bash
# 1. Verify the data on QNAP NFS is intact
$ ssh qnas 'ls /share/CACHEDEV1_DATA/garage/'

# 2. Re-deploy Garage HelmRelease (Flux will re-mount the same NFS PVC)

# 3. Verify by listing one app's repo
k8s$ # Run a temporary mover Job pointing at the existing Secret

# 4. Trigger a re-sync
k8s$ kubectl annotate replicationsource <pvc>-backup -n <ns> volsync.backube/triggered=manual
```

### 12.9 Quarterly verification

The only test of a backup is a restore. Each quarter, run:

```bash
# Volsync label-driven restore drill — pick a small backup-labelled app
# (any app with `backup: daily`; avoid `dumb` here only because it's a 24 GB
#  high-file-count PVC — slow drill, not a config caveat: it's label-driven too)
ns=<namespace>; app=<app>; pvc=<pvc>
flux suspend hr -n "$ns" "$app"
kubectl -n "$ns" scale deploy/"$app" --replicas=0
kubectl -n "$ns" delete pvc "$pvc"
flux resume hr -n "$ns" "$app"
kubectl -n "$ns" get pvc "$pvc" -w           # populator restores from Kopia
kubectl -n "$ns" scale deploy/"$app" --replicas=1
# Then exec into the pod and verify the restored data.

# PBS test restore
pve-mac# pct restore 999 pbs-backups:backup/ct/104/<timestamp> --storage local-zfs
pve-mac# pct start 999 && pct enter 999  # validate
pve-mac# pct stop 999 && pct destroy 999 --purge

# Kopia repo verify
kopia# kopia snapshot verify --verify-files-percent=1 --max-failures-per-source=10
```

---

## 13. Inventory cheat sheet

When you have an opaque blob name (`csi-vol-XXX`, an RBD image name, a subvolume name) and need to know what app it belongs to:

```bash
# Source 1: live cluster (if up)
k8s$ kubectl get pv -o json | jq -r '.items[] | select(.spec.csi.volumeAttributes.imageName=="<image>")
        | "\(.spec.claimRef.namespace)/\(.spec.claimRef.name)"'

# Source 2: latest CSV index (preserved in PBS backup of master VM disk)
$ ssh ubuntu@192.168.90.161 'sudo grep <image-or-subvol> /var/backups/pv-index-k3s.csv'

# Source 3: .meta.txt next to the image in cephfs-swarm/Kopia
kopia# cat /mnt/cephfs/rbd-backup/<csi-vol-XXX>/*.meta.txt
# Or via a kopia snapshot mount of /mnt/cephfs first
```

The CSV path survives if Ceph is gone; the `.meta.txt` path survives if PBS is gone. Both surviving in different blast radii is the point of having two.

---

## 14. Common pitfalls

- **Forgetting to `flux suspend hr`** before deleting a PVC for restore — Flux re-creates the resources before volsync can stage the dataSource.
- **Forgetting `backup-engine: kopia` alongside `backup: daily|hourly`** — the companion `volsync-pvc-engine-required` policy denies the PVC. Both labels must be present.
- **Deleting a PVC that still carries `volsync.backup/skip-restore: "true"`** — Flux will recreate it EMPTY, no auto-restore. Remove the annotation first.
- **Editing the `volsync-pvc-backup-restore-kopia` policy's `generate.data` in place** — Kyverno rejects the update. The change requires `kustomize.toolkit.fluxcd.io/force: "Enabled"` to delete+recreate the policy (which cold-starts ~140 movers fleet-wide — widen the jitter first).
- **Restoring an RBD image into the wrong pool** — `k3s-rbd` is the live pool for production PVCs (`staging-rbd` for staging). The legacy `kube-rbd` pool was removed on 2026-09-15.
- **PBS file-level extract requires the encryption keyfile** if the backup was encrypted. PBS backups here are unencrypted today.
- **`kopia-lxc` (CT 111) stuck with `lock: backup`** is a symptom, not the fault. On 2026-11-24 the USB Ceph NIC on `pve-ugreen` dropped off `vmbr9`; the next vzdump hung in `rsync` on the dead CephFS bind mounts and held the lock for nine days, the RBD export wiped its staging dir and then failed every night, and Kopia snapshotted the empty dir as a success. Check `ip -br link show vmbr9` and `dmesg | grep libceph` before `pct unlock`. The NIC now re-attaches itself and both scripts refuse to proceed ([§6a](#6a-rbd-nightly-backupsh), [§6c](#6c-kopia-snapshot-notifysh), [§6d](#6d-usb-ceph-nic-re-attach-on-pve-ugreen)).
- **A kernel CephFS client that was offline for days does not come back when the link does**, even with `recover_session=clean`: the mons refuse the old session (`cephx ... authentication failed: -13`). `umount -f` the mount so hung processes fail with EIO, `umount -l` and `mount` it again on the host, then restart CT 111, whose bind mounts keep the dead superblock until it restarts.
- **Kopia mount on a privileged LXC** is fine; on an unprivileged LXC, FUSE may not work — use `kopia restore` to a target dir instead.
- **`rbd export` from a busy pool can take a long time** — schedule restores during quiet hours, or `rbd snap create` first and export the snap.
- **The k3s-pv-index CSV files only survive in PBS** — if PBS is also gone, you have to fall back to the `.meta.txt` files in Kopia's cephfs snapshots. Both should always be present in normal operation.

---

*Last updated: 2026-05-07. Audit by Claude Code session, captured every host and config.*

---

## Appendix A — Live Kopia state (2026-05-07)

> Reference snapshot of `kopia repository status`, `kopia maintenance info`, and recent `kopia snapshot list` output captured during audit. Future audits should diff against this.

### Repository

```
Description:         Repository in Filesystem: /mnt/zbackup/kopia-repo
Hostname:            kopia-lxc
Username:            root

Storage type:        filesystem
Storage capacity:    23.8 TB
Storage available:   23.1 TB
Storage config:      {
                       "path": "/mnt/zbackup/kopia-repo"
                     }

Hash:                BLAKE2B-256-128
Encryption:          AES256-GCM-HMAC-SHA256
Splitter:            DYNAMIC-4M-BUZHASH
Format version:      3
Content compression: true
Index Format:        v2
Epoch Manager:       enabled
Current Epoch:       83
```

### Maintenance schedule

```
Owner: root@kopia-lxc

Quick Cycle:
  scheduled: true
  interval:  1h0m0s

Full Cycle:
  scheduled: true
  interval:  24h0m0s

Log Retention:
  max count:       10000
  max age of logs: 720h (30 days)
  max total size:  1.1 GB

Object Lock Extension: disabled
```

Daily `cleanup-logs` run completes successfully (verified back to 2026-04-14 in maintenance history).

### Snapshot summary by source (2026-05-07)

| Source | # snapshots | Latest size | Latest timestamp | Notes |
|---|---|---|---|---|
| `/mnt/cephfs` | 16 | 1.0 TB | 2026-05-07 02:45 UTC | History back to 2025-11-30. Includes rbd-backup staging dir (~148 csi-vol exports). |
| `/mnt/cephfs-k3s` | 15 | 557.2 GB | 2026-05-07 03:10 UTC | `errors:751` on latest run (CephFS `_deleting/` tombstones — silenced post-audit by ignore rule) |
| `/mnt/qnap_alldata` | 14 | 279.1 GB | 2026-05-07 03:30 UTC | The "29 TB" total is the *source* size including subdirs not stored after dedup/compression — the encrypted+deduped repr is 279 GB |

### Recent snapshot history (last 3 per source)

```
/mnt/cephfs:
  2026-05-04 02:45 UTC   1 TB    files:279872 dirs:276195    (latest-3,daily-3)
  2026-05-06 02:45 UTC   1 TB    files:279858 dirs:276188    (latest-2,daily-2)
  2026-05-07 02:45 UTC   1 TB    files:279858 dirs:276188    (latest-1,daily-1,weekly-1,monthly-1,annual-1)

/mnt/cephfs-k3s:
  2026-05-04 03:10 UTC   517.1 GB  files:1665091 dirs:1817864          (latest-3,daily-3)
  2026-05-06 03:10 UTC   552.1 GB  files:2139984 dirs:1947996  err:41  (latest-2,hourly-2,daily-2)
  2026-05-07 03:10 UTC   557.2 GB  files:2151006 dirs:1961780  err:751 (latest-1,hourly-1,daily-1,weekly-1,monthly-1,annual-1)

/mnt/qnap_alldata:
  2026-05-05 03:30 UTC   278.6 GB  files:86181 dirs:59344    (latest-3,hourly-3,daily-3)
  2026-05-06 03:30 UTC   279.1 GB  files:86470 dirs:59607    (latest-2,hourly-2,daily-2)
  2026-05-07 03:30 UTC   279.1 GB  files:86533 dirs:59694    (latest-1,hourly-1,daily-1,weekly-1,monthly-1,annual-1)
```

### Per-source ignore rules (post-audit)

```
/mnt/cephfs-k3s   →   /volumes/_deleting/
```

---

## Appendix B — Live K8s / volsync state (2026-05-07)

### ReplicationSource counts (77 total)

| Namespace | Count |
|---|---|
| media | 39 |
| home-assistant | 6 |
| wiki-js | 2 |
| sparky-fitness | 2 |
| dawarich | 2 |
| authentik | 2 |
| (each of the rest) | 1 |
| Other singletons | wallos, vaultwarden, ui-toolkit, tandoor, scrypted, paperless-ngx, open-notebook, memos, mealie, … |

> **Intentionally unbacked PVCs** (not in the counts above — they carry no `backup:` label by design): `pocket-bridge-redis` (open-notebook ns, 1Gi ceph-rbd). The bridge's sidecar Redis holds ephemeral state-machine data (UUID-fenced locks, `embed_pending` timestamps, 30-day-TTL recording IDs). Worst-case data loss = up to 30 days of replay-protection state, mitigated by Pocket's own retry behavior + the bridge's §7.8 startup-recovery scan on the next pod start. See `docs/plans/pocket-to-open-notebook-pipeline.md` D10.

### Sync health (audit time)

- **Failures or never-synced**: none
- **Most recent runs ≤ 1 h**: 76 of 77 ReplicationSources
- **Long-running outlier on most recent run**: `dumb/dumb` took 2 h 51 m (large delta, single occurrence)

### RBD backup staging (`/mnt/pve/cephfs-swarm/rbd-backup/`)

- **148 csi-vol-/csi-snap- directories** present at audit time
- Sample `.meta.txt` (from `csi-snap-d632538c-…`):

```
backup_timestamp=2026-05-07T01:30:06-09:00
pool=k3s-rbd
image=csi-snap-d632538c-2b11-48ed-b2cf-50bcbc702023
export_path=/mnt/pve/cephfs-swarm/rbd-backup/csi-snap-…/csi-snap-…-2026-05-07.img
export_size_bytes=1073741824
flux_last_applied_revision=master@sha1:0f7c0079cf833557db4fa638189bc010dee826e0

# No PV/PVC mapping found for image=csi-snap-d632538c-2b11-48ed-b2cf-50bcbc702023
```

> **Note**: the `# No PV/PVC mapping found` line appears for `csi-snap-` (CSI snapshots, not PVCs). The matching logic in `rbd-nightly-backup.sh` only matches CSI volumes (`csi-vol-…`) against PVs. CSI snapshots have no `claimRef`, so they fall through. Behavior is correct, but it's worth knowing that the `.meta.txt` files for snapshots are intentionally sparse.

---

## Appendix C — Sample of `pv-index-k3s.csv` (master-1, generated 2026-05-08 01:05 UTC)

> First 17 rows for reference. The full file lives in `/var/backups/` on each master VM and is captured into PBS by the 02:00 vzdump.

```csv
# Combined PV index for k3s cluster (RBD + CephFS)
# Host: mainertoo-k3s-master-1
# Node UUID: 96663D46-DEA2-4653-9A2A-6910436D1A3C
# Generated: 2026-05-08T01:05:01+02:00
#
# Columns:
# node_hostname,node_uuid,type,pvc_namespace,pvc_name,pv_name,storage_class,volume_handle,detail1,detail2,detail3

"mainertoo-k3s-master-1","…","cephfs","media","jackett-downloads","pvc-00bdbed2-…","cephfs","…-ad45836b-…","csi-vol-ad45836b-…","k3s-fs",""
"mainertoo-k3s-master-1","…","rbd","media","volsync-src-readmeabook-cache","pvc-02989b58-…","ceph-rbd","…-06c6ab31-…","csi-vol-06c6ab31-…","",""
"mainertoo-k3s-master-1","…","rbd","donetick","donetick","pvc-03b09cb4-…","ceph-rbd","…-89564c0f-…","csi-vol-89564c0f-…","",""
"mainertoo-k3s-master-1","…","cephfs","media","plex","pvc-0467676d-…","cephfs","…-85cdea20-…","csi-vol-85cdea20-…","k3s-fs",""
"mainertoo-k3s-master-1","…","rbd","joplin","joplin","pvc-0c1c4556-…","ceph-rbd","…-2d25f4eb-…","csi-vol-2d25f4eb-…","",""
"mainertoo-k3s-master-1","…","rbd","media","riven-data-pvc","pvc-0cc67548-…","ceph-rbd","…-fd10d8a3-…","csi-vol-fd10d8a3-…","",""
"mainertoo-k3s-master-1","…","rbd","home-assistant","node-red","pvc-0d715e73-…","ceph-rbd","…-1d0c4b09-…","csi-vol-1d0c4b09-…","",""
"mainertoo-k3s-master-1","…","rbd","scrypted","scrypted","pvc-0da25803-…","ceph-rbd","…-d831cd3d-…","csi-vol-d831cd3d-…","",""
"mainertoo-k3s-master-1","…","rbd","homepage","volsync-src-homepage-cache","pvc-0fd7d8de-…","ceph-rbd","…-cbf8d571-…","csi-vol-cbf8d571-…","",""
"mainertoo-k3s-master-1","…","rbd","media","volsync-src-radarr4k-cache","pvc-1695d36d-…","ceph-rbd","…-a2560d7b-…","csi-vol-a2560d7b-…","",""
"mainertoo-k3s-master-1","…","rbd","dawarich","volsync-src-dawarich-media-cache","pvc-195fc442-…","ceph-rbd","…-eed072da-…","csi-vol-eed072da-…","",""
"mainertoo-k3s-master-1","…","rbd","dumbassets","volsync-src-dumbassets-cache","pvc-1bcf5742-…","ceph-rbd","…-039a17d6-…","csi-vol-039a17d6-…","",""
"mainertoo-k3s-master-1","…","rbd","grafana","volsync-src-grafana-cache","pvc-1dcb3cd3-…","ceph-rbd","…-66aa1a6c-…","csi-vol-66aa1a6c-…","",""
"mainertoo-k3s-master-1","…","rbd","media","volsync-src-shared-media-pvc-cache","pvc-208f9edc-…","ceph-rbd","…-4d16a79b-…","csi-vol-4d16a79b-…","",""
"mainertoo-k3s-master-1","…","rbd","authentik","volsync-src-authentik-media-cache","pvc-226a951f-…","ceph-rbd","…-f75811a5-…","csi-vol-f75811a5-…","",""
"mainertoo-k3s-master-1","…","cephfs","media","notifiarr-shared","pvc-24e14b03-…","cephfs","…-426e6b4b-…","csi-vol-426e6b4b-…","k3s-fs",""
"mainertoo-k3s-master-1","…","rbd","media","volsync-src-riven-backend-pvc-cache","pvc-256671e2-…","ceph-rbd","…-3448d72d-…","csi-vol-3448d72d-…","",""
…
```

> The volume_handle / fsid columns are truncated above (`…`) for readability — the live CSV has the full IDs needed for an actual restore mapping.

---

## Appendix D — Live PBS state (2026-05-07)

```
Datastore:    pbs-backups
Path:         /mnt/pbs-backups (NFS to qnas:/proxmox/proxmox-backup-server)
Used:         32 TB / 72 TB available (44%)
PBS uptime:   3d 2h 15m
PBS version:  4.2.0-1
GC schedule:  daily
Prune:        keep-last 17, keep-daily 7, keep-weekly 8, keep-monthly 2
Verify job:   v-e00654e0-3168, schedule monthly, ignore-verified=true
Sync jobs:    none configured
Remote PBS:   none configured
```

---

## Appendix E — How to refresh these appendices

Run during a future audit:

```bash
# Kopia state
ssh kopia '
  echo "=== REPO ===";   kopia repository status
  echo "=== MAINT ==="; kopia maintenance info
  for src in /mnt/cephfs /mnt/cephfs-k3s /mnt/qnap_alldata; do
    echo "=== $src ==="; kopia snapshot list "$src" | tail -3
  done
'

# K8s state
ssh pve-ugreen '
  kubectl --kubeconfig=/root/.kube/config get replicationsources -A --no-headers | wc -l
  kubectl --kubeconfig=/root/.kube/config get replicationsources -A --no-headers | awk "{print \$1}" | sort | uniq -c | sort -rn
  ls /zbackup/rbd-backup/ | wc -l
'

# PBS state
ssh pbs '
  df -h /mnt/pbs-backups
  proxmox-backup-manager datastore list
  proxmox-backup-manager verify-job list
'

# CSV inventory sample
ssh ubuntu@192.168.90.161 'sudo head -25 /var/backups/pv-index-k3s.csv'
```

Replace the dated values in Appendices A–D and bump the "Last updated" line.
