# Backup Recovery Runbook

> **Update 2026-12-11:** app volume backups (Layer 2) moved from VolSync, pvc-plumber and Kyverno
> policies to kopiur. The current guide is [kopiur-backups.md](kopiur-backups.md). Mentions of VolSync
> elsewhere in this document are history; the bucket and Secret names that contain `volsync` are still in use.

> Recovery procedures for every backup layer documented in `docs/backup-architecture.md`. Read that first if you need context.
>
> Convention: `$` = run on your laptop, `kopia#` = inside the kopia LXC, `pbs#` = on the PBS VM, `pve-X#` = on a Proxmox node, `k8s$` = on a k3s master with kubectl.

---

## 0. Triage — what's broken?

Run this first. It tells you which layers are usable.

```bash
# Layer 1 (PBS reachable + datastore mounted)
$ ssh pbs 'mount | grep pbs-backups; proxmox-backup-manager datastore list'

# Layer 2 (kopiur + Garage healthy)
$ kubectl -n kopiur-system get pods                    # controller + webhook
$ kubectl get clusterrepository volsync                # Ready == the Garage repository is reachable
$ kubectl get snapshots.kopiur.home-operations.com -A --sort-by=.metadata.creationTimestamp | tail

# Layer 3+4+5 (Kopia repo healthy)
$ ssh kopia 'kopia repository status; kopia snapshot list | tail -20'

# Layer 10 (CNPG operator + clusters healthy + recent backups)
$ kubectl -n cnpg-system get pods -l app.kubernetes.io/name=cloudnative-pg
$ kubectl get cluster.postgresql.cnpg.io -A
$ kubectl get scheduledbackup -A
$ kubectl get backup -A --sort-by='.status.startedAt' | tail

# Inventory: latest k3s-pv-index CSV
$ ssh ubuntu@192.168.90.161 'sudo head -20 /var/backups/pv-index-k3s.csv'

# Inventory: latest .meta.txt for an RBD image  (staging moved to local ZFS /zbackup 2026-06-02)
$ ssh pve-ugreen 'ls /zbackup/rbd-backup/ | head; \
  ls /zbackup/rbd-backup/$(ls /zbackup/rbd-backup | head -1)'
```

If Kopia, PBS, kopiur, AND CNPG all pass, you have all backup paths available.

---

## 1. Restore a single PVC — kopiur (Layer 2)

Use this when the cluster is healthy and you want to roll a single PVC back to
a backup in the shared Garage repository. Every backed-up PVC names a kopiur
`Restore` as its `dataSourceRef`, so a PVC is filled from its **newest** backup
whenever it is created.

The full guide, with the manifests, is [`kopiur-backups.md`](kopiur-backups.md).
In short:

### Restore the newest backup (the common case)

```bash
k8s$ kubectl -n <ns> scale deploy <app> --replicas=0
k8s$ kubectl -n <ns> delete pvc <pvc>
k8s$ flux reconcile kustomization <app>      # Flux recreates the PVC from git
k8s$ kubectl -n <ns> get restores.kopiur.home-operations.com,pvc -w
k8s$ kubectl -n <ns> scale deploy <app> --replicas=1
```

The PVC binds when the restore has finished. Nothing to settle afterwards. To
keep the old data until you have checked the result, set the old PV to
`Retain` before deleting the PVC.

### Recreate the PVC EMPTY (skip the restore)

When the backups themselves are bad, the PVC must not name the `Restore`
(setting `onMissingSnapshot: Continue` does not help: a backup exists, so it
would be restored). Remove `dataSourceRef` from the PVC manifest in git,
delete the PVC and reconcile; then put `dataSourceRef` back in git. The PVC is
create-only, so the live one is not touched by that last change. Not tested
as a procedure.

### Restore a specific older backup

The `Restore` in git always takes the newest backup. Restore the older
`Snapshot` into a second PVC next to the live one (`source.snapshotRef`) and
copy what you need: see "Restore an older backup" in
[`kopiur-backups.md`](kopiur-backups.md).

### Side-by-side inspection (don't disturb the live PVC)

The same second-PVC restore, or the Layer 3/4 Kopia path in §2: mount the
Kopia snapshot read-only from the kopia LXC and browse it.

---

## 1b. Restore a CNPG postgres cluster (Layer 10)

For any of the 8 CNPG-managed databases (`joplin-db`, `zilean-db`, ~~`riven-db`~~ *(retired 2026-11-10)*, `dawarich-db`, `authentik-db`, `opencut-cnpg-db`, `sparky-fitness-cnpg-db`, `wiki-js-cnpg-db`).

### Restore the LATEST state

Just delete the Cluster pod — CNPG promotes the standby (single-instance clusters self-heal from WAL on the same PVC). No backup needed. WAL streaming to S3 is for *point-in-time* recovery, not last-write recovery.

```bash
k8s$ kubectl -n <ns> delete pod <cluster>-1
# CNPG auto-creates a replacement on the same PVC; data intact
```

### Restore to a SPECIFIC point in time (within 30-day retention)

Use the [`components/cnpg-cluster/recovery`](../components/cnpg-cluster/recovery/)
Component. It creates a fresh Cluster restored from the S3 base backup + WAL
chain. Full walk-through (per-app and cluster-nuke variants, plus PITR target
patching) lives in [`cnpg-disaster-recovery.md`](cnpg-disaster-recovery.md).

Tested 2026-05-19 against joplin-db: 26 tables / row counts identical / ~2.5 min
recovery time for a 10 GiB cluster.

### Restore the entire 8-app fleet (cluster-nuke scenario)

See [`cnpg-disaster-recovery.md`](cnpg-disaster-recovery.md) §2. Each app's
`db-cnpg.yaml` flips its `components:` reference from `cnpg-cluster` to
`cnpg-cluster/recovery`; Flux reconciles all 8 in parallel.

### Operator-only recovery

The CNPG operator pod itself is stateless. A fresh Flux reconcile of `infrastructure/controllers/cnpg/` re-creates it. The Cluster CRDs in app namespaces survive across operator restarts.

### What you cannot recover from S3 alone

- **Manually-created postgres roles** that aren't captured in `managed.roles`. Sparky-fitness's `sparky_app` IS captured (in `apps/base/sparky-fitness/db-cnpg/sparky-fitness-app-db-secret.sops.yaml` + the patches in `db-cnpg.yaml`). Future apps with similar least-privilege patterns should follow the same.
- **Grants on existing tables** if the cluster is recovered via `bootstrap.initdb` instead of `bootstrap.recovery`. The S3 backup includes grants; initdb does not. Default privileges set via `postInitApplicationSQL` cover only future tables.

---

## 2. Restore a single PVC — fallback: Kopia (Layer 3 or 4)

Use when kopiur/Garage is unavailable, or when you want a backup older than Layer 2 keeps (24 hourly / 7 daily / 4 weekly / 12 monthly).

### 2a. RBD-backed PVC (e.g. most apps)

The RBD images live in the `/mnt/rbd-backup` Kopia source as `<csi-vol-XXX>/<csi-vol-XXX>-YYYY-MM-DD.img` (renamed 2026-05-08; older snapshots are still under the deprecated `/mnt/cephfs` source as `rbd-backup/<csi-vol-XXX>/...`).

1. Identify the csi-vol UUID for the PVC:
   ```bash
   k8s$ kubectl get pv $(kubectl -n <ns> get pvc <pvc> -o jsonpath='{.spec.volumeName}') \
       -o jsonpath='{.spec.csi.volumeAttributes.imageName}'
   # → e.g. csi-vol-fa7e...
   ```
   Or from the inventory CSV:
   ```bash
   $ ssh ubuntu@192.168.90.161 'sudo grep <pvc> /var/backups/rbd-pv-index-k3s.csv'
   ```

2. Mount the desired Kopia snapshot read-only. For 2026-05-08 onward use `/mnt/rbd-backup`; for older points-in-time use `/mnt/cephfs`:
   ```bash
   kopia# mkdir /mnt/restore
   # Recent snapshot (2026-05-08+):
   kopia# kopia snapshot list /mnt/rbd-backup | tail -10        # pick the snapshot ID
   # Older (pre-rename):
   kopia# kopia snapshot list /mnt/cephfs     | tail -10        # pick the snapshot ID (rbd-backup/ subdir)
   kopia# kopia snapshot mount <snapshot-id> /mnt/restore
   ```

3. Find the image. Path differs depending on which source you mounted:
   ```bash
   # If mounted from /mnt/rbd-backup (post-2026-05-08):
   kopia# ls /mnt/restore/csi-vol-fa7e.../
   # If mounted from /mnt/cephfs (pre-rename):
   kopia# ls /mnt/restore/rbd-backup/csi-vol-fa7e.../
   # Either way:
   #   csi-vol-fa7e...-DATE.img
   #   csi-vol-fa7e...-DATE.meta.txt
   kopia# cat /mnt/restore/.../*.meta.txt   # confirm it's the right PVC
   ```

4. Push the image into a fresh Ceph RBD volume on a master VM:
   ```bash
   # SCP the image to a master VM (or a node that has rbd CLI + ceph keyring)
   $ ssh kopia 'cat /mnt/restore/csi-vol-fa7e.../csi-vol-fa7e...-DATE.img' \
     | ssh ubuntu@192.168.90.161 'sudo tee /tmp/restore.img > /dev/null'

   # On the master:
   k8s$ sudo rbd import --image-format 2 /tmp/restore.img k3s-rbd/restore-<pvc>
   ```

5. Stop the app, manually create a PV pointing at `restore-<pvc>`, bind a new PVC, and let the app pick it up. Or use the safer **clone-then-rename** approach:

   ```bash
   k8s$ kubectl -n <ns> scale deploy <app> --replicas=0
   k8s$ # Edit the existing PV to release its claim and remove finalizers (after backing up the spec!)
   k8s$ # Delete the existing PVC
   k8s$ # Apply a new PV pointing at restore-<pvc> and a matching PVC with the same name as before
   k8s$ kubectl -n <ns> scale deploy <app> --replicas=1
   ```

6. Cleanup: unmount kopia, delete the temp `.img`:
   ```bash
   kopia# kopia mount unmount /mnt/restore
   ```

### 2b. CephFS-backed PVC

CephFS PVCs are stored as subvolume directory trees inside `/mnt/cephfs-k3s/volumes/csi/csi-vol-XXX/`. Same pattern, simpler restore — just `cp -a` the contents.

1. Identify subvolume name (CSV inventory or):
   ```bash
   k8s$ kubectl get pv $(kubectl -n <ns> get pvc <pvc> -o jsonpath='{.spec.volumeName}') \
       -o jsonpath='{.spec.csi.volumeAttributes.subvolumeName}'
   ```

2. Mount the kopia snapshot of `/mnt/cephfs-k3s`:
   ```bash
   kopia# kopia snapshot list /mnt/cephfs-k3s
   kopia# kopia snapshot mount <snapshot-id> /mnt/restore
   ```

3. The data is at `/mnt/restore/volumes/csi/<subvolume>/<subvolume>/`. Copy it into a freshly-provisioned PVC:
   ```bash
   k8s$ # Provision a new empty PVC of same size+SC, attach a debug pod
   k8s$ kubectl run rsync-helper -n <ns> --rm -it --image=alpine --overrides='{"spec":{"containers":[{...mount target PVC at /target...}]}}'
   # (or use a Job)
   $ rsync -aHAX <kopia-mounted-source>/ <target-pvc-mount>/
   ```

   Pragmatic shortcut: if kopiur and Garage are healthy, prefer the §1 restore instead.

4. Bind the new PVC to the app, scale up.

---

## 3. Restore a single VM/LXC from PBS (Layer 1)

### From the PBS web UI (preferred)

1. https://pbs:8007 → datastore `pbs-backups` → pick the VM/LXC ID → pick a snapshot timestamp
2. *Restore* button → choose target node + storage
3. Watch task in PBS log

### From the CLI

```bash
# List snapshots for a guest
pbs# proxmox-backup-client snapshot list --repository localhost:pbs-backups vm/<vmid>

# Restore VM
pve-mac# qmrestore pbs-backups:backup/vm/<vmid>/<timestamp> <new-vmid> --storage local-zfs --force 0

# Restore LXC
pve-mac# pct restore <new-vmid> pbs-backups:backup/ct/<lxcid>/<timestamp> --storage local-zfs
```

### File-level extract from a VM backup

```bash
pbs# proxmox-backup-client mount --repository localhost:pbs-backups \
        vm/<vmid>/<timestamp> --keyfile ... root.pxar /mnt/pbs-extract
# read files; umount when done
pbs# proxmox-backup-client unmount /mnt/pbs-extract
```

---

## 4. Cluster-nuke recovery (no k3s, but Proxmox still up)

Order of operations: restore operator-laptop secrets → provision infra → bootstrap → restore PVCs.

0. **Restore operator-laptop secrets from 1Password** — see [`backup-architecture.md` §8b](backup-architecture.md#8b-operator-laptop-secrets-off-cluster-prerequisites) for the full inventory. At minimum, before step 1 you need:
   - `~/.ssh/id_ed25519_k3s` ← 1Password item `id_ed25519_k3s` (private key only; regenerate the `.pub` with `ssh-keygen -y -f ~/.ssh/id_ed25519_k3s > ~/.ssh/id_ed25519_k3s.pub`)
   - `terraform/environments/{production,staging}/terraform.tfvars` ← 1Password secure note `CLAUDE.md` attachments
   - `terraform/environments/{production,staging}/terraform.tfstate` ← 1Password secure note `CLAUDE.md` attachments (skipping this risks cascade-replacement of every VM — see [[feedback_bpg_proxmox_cascade_replacement]])
   - `~/.config/sops/age/keys.txt` ← 1Password (needed at step 3, but stage it now)
1. **Re-provision K3s VMs**: `cd terraform && terraform apply` (rebuilds VMs 661-666).
2. **K3s install**: `ansible-playbook -i ansible/k3s-cluster/inventory/dynamic_terraform_inventory.sh ansible/k3s-cluster/playbooks/k3s_install.yml`.
3. **Bootstrap Flux**:
   ```bash
   k8s$ kubectl create ns flux-system
   # Paste age key from your password manager (1Password — see §8b in backup-architecture.md)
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
4. **Wait for `infrastructure` and `flux-system` Kustomizations to be Ready**:
   ```bash
   k8s$ flux get all -A --no-header | awk '$2=="False"'
   ```
5. **PVC restores happen automatically.** As Flux reconciles `apps/`, every
   backed-up PVC is created with a `dataSourceRef` to its kopiur `Restore`;
   kopiur reconnects to the Garage repository, finds the volume's backups and
   fills the volume before it binds. Nothing to switch on per app, nothing to
   settle. Watch progress:
   ```bash
   k8s$ kubectl get clusterrepository volsync
   k8s$ kubectl get restores.kopiur.home-operations.com -A
   k8s$ kubectl get pvc -A | grep -v Bound
   ```
   A PVC that stays `Pending` with a `Failed` Restore means no backup was
   found for it; that is deliberate (`onMissingSnapshot: Fail`). Tested on
   staging (about 30 minutes from destroyed VMs to restored data); a full
   production rebuild has not been done.
6. **For each CNPG cluster** (8 postgres apps), edit `apps/production/<app>/db-cnpg.yaml` to swap the `components:` reference from `cnpg-cluster` → `cnpg-cluster/recovery`. Full procedure in [`cnpg-disaster-recovery.md`](cnpg-disaster-recovery.md) §2. Flux reconciles all 8 in parallel.
7. **Settle the CNPG clusters**: once their recovery completes, flip each CNPG `components:` reference back to plain `cnpg-cluster` in a follow-up commit. (The PVC restores need no settle step.)

### Concrete PR for a mass-restore

The PVC side needs no pre-staged branch — kopiur restores
every backed-up PVC on the first `apps/` reconcile. Only the CNPG side benefits
from a `dr/cluster-rebuild` branch with the 8 `db-cnpg.yaml` files pre-switched
to `cnpg-cluster/recovery`; merge it on day-1, settle on day-2.

---

## 5. Total Ceph loss recovery (Ceph cluster gone, K3s gone)

Worst-case path. Sequence:

1. **Rebuild Proxmox + Ceph** (Terraform doesn't manage Ceph today; manual). Recreate pools `k3s-rbd`, `k3s-fs-data`, `k3s-fs-metadata`, `ceph-shared`, `ceph-swarm.{meta,data}`.
2. **Re-establish CephFS** with the same `mds_namespace` names (`k3s-fs`, `ceph-swarm`) so existing CSI volume handles validate.
3. **Mount Kopia repo** on a recovery VM (any host with `/mnt/zbackup` available — or a fresh Linux VM with a fresh `kopia repository connect filesystem --path=...`).
4. **Re-import RBD images first** (Layer 3 path). For most-recent state use `/mnt/rbd-backup`; for older point-in-time use `/mnt/cephfs`:
   ```bash
   kopia# kopia snapshot list /mnt/rbd-backup | tail -5         # pick the day you want
   kopia# kopia snapshot mount <id> /mnt/restore
   # For every csi-vol-XXX directory under /mnt/restore/:
   for dir in /mnt/restore/*/; do
       img=$(ls $dir/*.img | head -1)
       name=$(basename $dir)
       cat $dir/*.meta.txt    # confirm namespace + PVC mapping
       rbd import "$img" "k3s-rbd/$name"
   done
   # If using a pre-2026-05-08 snapshot, paths are /mnt/restore/rbd-backup/*/
   ```
5. **Re-import CephFS subvolumes** (Layer 4 path): same idea, `rsync -aHAX` from `/mnt/restore/volumes/csi/<subvol>/<subvol>/` into the freshly-created subvolumes (after `ceph fs subvolume create k3s-fs <name> <group>`).
6. **Reconstruct PV objects** in K8s: for every entry in the `/var/backups/pv-index-k3s.csv` (recovered from the latest PBS backup of master-1's VM disk), create a `PersistentVolume` of type `csi` with `volumeHandle` pointing at the import. Same `claimRef` ns/name lets the existing PVC objects bind.
7. **Re-bootstrap Flux + apps** (steps 3-6 of §4). For apps whose volumes you
   reconstructed by hand from Layer 3/4 Kopia images, the PVC already exists
   and is bound, so kopiur's `Restore` does nothing and the hand-restored data
   stays.

## 6. Loss of QNAP (volume corruption / dead RAID)

Today: catastrophic. PBS backups gone. Garage gone. Layer 2 (kopiur) backups gone. The Kopia repo on zbackup is the only survivor.

After implementing Findings 1+2 and offsite (§11 of architecture doc): zbackup contains a recent snapshot of PBS's content-addressed store and Garage's chunk store. Recovery from there:

1. Stand up new NAS (or reuse repaired QNAP).
2. Restore `/share/CACHEDEV1_DATA/proxmox/proxmox-backup-server/` from a kopia snapshot of `/mnt/qnap_pbs`.
3. Restore `/share/CACHEDEV1_DATA/garage/` from a kopia snapshot of `/mnt/qnap_garage`.
4. Restore `/share/CACHEDEV1_DATA/Container/` from `/mnt/qnap_container` — needed before Garage container can be restarted.
5. Restore `/share/CACHEDEV1_DATA/appdata/` from `/mnt/qnap_appdata` — QNAP service state.
4. Re-export NFS, point PBS and Garage at the restored paths.
5. Walk through §4 (cluster-nuke) using the recovered Garage repos.

---

## 7. Loss of zbackup pool (UGREEN failure)

Backup-of-backup. PBS, Garage, and the live cluster are independent. Direct losses:

- All historical Kopia history (cephfs, cephfs-k3s, qnap_alldata)
- The `rbd-nightly-backup.sh` history beyond today (today's run still lives on cephfs-swarm)

Recovery: replace the disks, recreate the ZFS mirror, `kopia repository create filesystem`, accept that history < `today` is lost. Ongoing Layer 2 data and PBS data are unaffected.

After offsite is implemented: pull the offsite repo back into the rebuilt zbackup with `kopia repository sync-from`.

---

## 8. Loss of Garage S3 (mid-cluster)

**Garage runs as a Docker container natively on the QNAP** (not in K8s). If the container or its data dies, the Layer 2 repository is unreachable; cluster keeps running, just no new backups.

1. Restore Garage's data on the QNAP:
   - If the QNAP filesystem at `/share/CACHEDEV1_DATA/garage/` is intact: restart the Garage container on QNAP (Container Station UI or QNAP CLI) — done.
   - If the data is corrupt/missing: restore from Kopia snapshot of `/mnt/qnap_garage` over NFS to QNAP, then restart container.
2. Verify kopiur reaches the repository again:
   ```bash
   k8s$ kubectl get clusterrepository volsync      # Ready
   ```
3. Backups resume on their schedules. To back up one volume at once, create a
   `Snapshot` naming its policy ([`kopiur-backups.md`](kopiur-backups.md),
   "Back up now"). A `Restore` that failed during the outage is retried only
   for a new PVC.

---

## 9. Verify a backup actually works (do this quarterly)

The only test of a backup is a restore. Run one quarterly. For the **full
cluster-rebuild drill** (cold-swap onto production's own hardware, restore-only),
see [`dr-gameday-runbook.md`](dr-gameday-runbook.md) — the per-layer spot-checks
below are the lighter-weight interim tests.

### kopiur restore

```bash
# Pick a small backed-up app (one with an <app>-kopiur.yaml)
k8s$ kubectl -n <ns> scale deploy <app> --replicas=0
k8s$ kubectl -n <ns> delete pvc <pvc>
k8s$ flux reconcile kustomization <app>    # PVC recreated; kopiur fills it from the newest backup
k8s$ kubectl -n <ns> get pvc <pvc> -w      # should reach Bound
k8s$ kubectl -n <ns> scale deploy <app> --replicas=1
k8s$ kubectl -n <ns> exec -it <pod> -- ls /<data-mount>   # data present?
```

### PBS test restore

```bash
# Restore a small LXC (e.g. adguard, ID 104) to a temporary VMID
pve-mac# pct restore 999 pbs-backups:backup/ct/104/<timestamp> --storage local-zfs --hostname adguard-test
pve-mac# pct start 999
pve-mac# pct enter 999     # validate
pve-mac# pct stop 999 && pct destroy 999 --purge
```

### Kopia repo verify

```bash
kopia# kopia snapshot verify --verify-files-percent=1 --max-failures-per-source=10
# 1% sample verifies blob integrity without scanning all 658 GB.
```

---

## 10. Inventory cheat sheet

When you have an opaque blob name (csi-vol-XXX, an RBD image name, a subvolume name) and need to know what app it belongs to:

```bash
# Source 1: live cluster (if up)
k8s$ kubectl get pv -o json | jq -r '.items[] | select(.spec.csi.volumeAttributes.imageName=="<image>")
        | "\(.spec.claimRef.namespace)/\(.spec.claimRef.name)"'

# Source 2: latest CSV index (preserved in PBS backup of master VM disk)
$ ssh ubuntu@192.168.90.161 'sudo grep <image-or-subvol> /var/backups/pv-index-k3s.csv'

# Source 3: .meta.txt next to the image
# On the live cephfs-swarm filesystem (today's RBD exports only):
kopia# cat /mnt/cephfs/rbd-backup/<csi-vol-XXX>/*.meta.txt
# In Kopia for historical data:
#   post-2026-05-08:  kopia snapshot mount <id-from-/mnt/rbd-backup>     /mnt/restore  (path: /mnt/restore/<csi-vol>/)
#   pre-rename:       kopia snapshot mount <id-from-/mnt/cephfs>         /mnt/restore  (path: /mnt/restore/rbd-backup/<csi-vol>/)
```

The CSV path survives if Ceph is gone; the .meta.txt path survives if PBS is gone. Both surviving in different blast radii is the whole point of having two.

---

## 11. Common pitfalls

- **Deleting the PVC while the app still runs** — the pod keeps the old volume attached and the new PVC cannot be used. Scale the app to 0 first.
- **Expecting the `Restore` in git to fetch an old backup** — it always takes the *newest*. For an older one use a second PVC with `source.snapshotRef` (see §1).
- **A `Restore` that failed is not retried for the same PVC** — fix the cause, then delete the PVC again.
- **Restoring an RBD image into the wrong pool** — `k3s-rbd` is the live pool for production PVCs (`staging-rbd` for staging). The legacy `kube-rbd` pool was removed on 2026-09-15.
- **PBS file-level extract requires the encryption keyfile** if the backup was encrypted. PBS backups here are unencrypted today.
- **Kopia mount on a privileged LXC** is fine; on an unprivileged LXC, FUSE may not work — use `kopia restore` to a target dir instead.
- **`rbd export` from a busy pool can take a long time** — schedule restores during quiet hours, or do `rbd snap create` first and export the snap.
