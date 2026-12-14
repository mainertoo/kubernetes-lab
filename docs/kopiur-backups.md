# App volume backups with kopiur

How the PVCs of the apps in this repo are backed up and restored. This is
"Layer 2" in [`backup-architecture.md`](backup-architecture.md). Postgres
databases are not covered here: they use CloudNativePG
([`cnpg-disaster-recovery.md`](cnpg-disaster-recovery.md)).

[kopiur](https://github.com/home-operations/kopiur) replaced VolSync,
pvc-plumber and the Kyverno backup policies in December 2026. The old PVC labels
(`backup`, `backup-engine`) are gone from the manifests and from the live PVCs
(removed 2026-12-11); nothing reads them. The record of the
migration, with every test result, is the wiki page
`backup-and-recovery/kopiur-migration`.

## How it works

| Piece | Where | What it does |
|---|---|---|
| kopiur controller and webhook | `infrastructure/controllers/kopiur/`, namespace `kopiur-system` | Runs backup, restore and maintenance Jobs |
| `ClusterRepository volsync` | `infrastructure/configs/kopiur/production/` | The one Kopia repository: Garage bucket `volsync-kopia` on the QNAP, reached directly at `192.168.1.252:3900` |
| `SnapshotPolicy` + `SnapshotSchedule` | `apps/base/<app>/<app>-kopiur.yaml` | What to back up, how long to keep it, and when |
| `Restore` | same file | Fills the PVC from the newest backup when the PVC is created |
| `Snapshot` | created by the schedule | One object per backup run, in the app's namespace |

The repository and its Secrets keep the name `volsync` because VolSync created
the repository and kopiur continues the same history. Do not rename them.
`flux-system/volsync-garage-base` is unrelated to PVC backups: the CNPG
databases use it.

A backup takes a CSI snapshot of the volume, mounts a copy of it in a mover
Job in the app's namespace and uploads it with Kopia. CephFS volumes mount the
snapshot through the `cephfs-backingsnapshot` storage class (read-only, no
clone). The repository credentials are copied into the namespace for the
length of the Job and removed afterwards.

- **Schedules:** daily volumes run at a minute kopiur picks inside 02:00 to
  03:00 UTC (`H 2 * * *`); hourly volumes run every hour (`H * * * *`).
- **Retention:** 7 daily, 4 weekly, 12 monthly; hourly volumes also keep 24
  hourly.
- **Maintenance:** kopiur runs it, full at 08:00 UTC and quick every six
  hours. Nothing else may run maintenance on this repository.
- **Namespaces:** kopiur only serves namespaces listed in `allowedNamespaces`
  of the `ClusterRepository`.

## Add backups to an app

`scripts/new-app` generates all of this with `--pvc <size> --backup
daily|hourly`. By hand, copy `apps/base/memos/memos-kopiur.yaml` (RBD) or
`apps/base/paperless-ngx/` (CephFS) and change:

1. **`<app>-kopiur.yaml`:** `SnapshotPolicy`, `SnapshotSchedule` and `Restore`,
   added to the app's `kustomization.yaml`. Identity is `<pvc>-backup` @
   namespace, path `/data`.
2. **PVC:** `dataSourceRef` names the `Restore`, and the PVC is create-only
   (`kustomize.toolkit.fluxcd.io/ssa: IfNotPresent`). A bound PVC's
   `dataSourceRef` cannot change, so this has to be there from the first
   commit.
3. **Mover user:** by default the mover runs as root, which needs
   `kopiur.home-operations.com/privileged-movers: "true"` on the Namespace.
   If the app pins a non-root user, give the policy and the Restore that user
   instead (`apps/base/reactive-resume/`).
4. **Allow list:** add the namespace to
   `infrastructure/configs/kopiur/production/clusterrepository-volsync.yaml`.
5. **First deploy:** no backup exists yet, so the Restore starts with
   `onMissingSnapshot: Continue` and `waitTimeout: 2m`; the PVC binds empty
   after two minutes. **After the first backup has Succeeded, change it to
   `Fail` and `10m`.** Left on `Continue`, a rebuild that cannot find the
   backups would start the app on an empty volume.

## Check that backups run

```bash
kubectl get clusterrepository volsync                  # Ready
kubectl get snapshotpolicies.kopiur.home-operations.com -A
kubectl -n <ns> get snapshots.kopiur.home-operations.com --sort-by=.metadata.creationTimestamp
kubectl get restores.kopiur.home-operations.com -A     # Pending is the normal state
```

A `Restore` that has never run shows `Pending` with reason
`AwaitingPvcDataSourceRef`: its PVC already existed when the Restore was
created, and it will only act when the PVC is created again.

Alerts come from the kopiur chart (`KopiurBackupStale`,
`KopiurLastBackupFailed`, `KopiurSnapshotFailed`, `KopiurRestoreFailed`,
`KopiurRepositoryNotReady` and others) and from
`apps/base/kube-prometheus-stack/homelab-prometheusrule.yaml`
(`KopiurControllerDown`, which still fires when the controller itself is gone).

## Back up now

Create a `Snapshot` that names the policy:

```yaml
apiVersion: kopiur.home-operations.com/v1alpha1
kind: Snapshot
metadata:
  name: <app>-manual-<date>
  namespace: <ns>
spec:
  policyRef:
    name: <policy>
```

`keepDaily` keeps the newest backup of a day, so a manual backup replaces that
day's scheduled one.

## Restore a volume to its newest backup

Tested on production with `memos` (2026-11-28), `mealie` (2026-12-13, 33 MB:
app back after 27 seconds) and `jellyfin` (2026-12-13, 22 GB: 9 minutes). The
restored data was identical each time. Expect roughly 2.3 GB per minute.

```bash
kubectl -n <ns> scale deploy <app> --replicas=0
kubectl -n <ns> delete pvc <pvc>
flux reconcile kustomization <app>       # Flux recreates the PVC from git
kubectl -n <ns> get restores.kopiur.home-operations.com,pvc -w
kubectl -n <ns> scale deploy <app> --replicas=1
```

The new PVC names the `Restore`, kopiur fills it from the newest backup, and
the PVC binds when the restore has finished. To keep the old data until the
restore is checked, set the old PV's reclaim policy to `Retain` before
deleting the PVC, and set it back to `Delete` afterwards.

If no backup can be found, a Restore with `onMissingSnapshot: Fail` leaves the
PVC `Pending`. That is intended: an empty volume would hide the problem. A
failed Restore is retried only for a new PVC, so fix the cause, then delete
the PVC again.

## Restore an older backup

The Restore in git always takes the newest backup. For an older one, restore
it into a second volume next to the live one and copy what is needed. Tested
on production 2026-12-10 with the oldest backups of three volumes.

```yaml
apiVersion: kopiur.home-operations.com/v1alpha1
kind: Restore
metadata:
  name: restore-check
  namespace: <ns>
spec:
  mover: {}                      # copy the mover block of the app's own Restore
  credentialProjection:
    enabled: true
  source:
    snapshotRef:
      name: <Snapshot object name>
  target:
    populator: {}
  policy:
    onMissingSnapshot: Fail
    waitTimeout: 10m
---
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: restore-check
  namespace: <ns>
spec:
  accessModes: [ReadWriteOnce]   # as the live PVC
  storageClassName: ceph-rbd     # as the live PVC
  dataSourceRef:
    apiGroup: kopiur.home-operations.com
    kind: Restore
    name: restore-check
  resources:
    requests:
      storage: <size of the live PVC>
```

These are applied by hand, so the repo rule against `kubectl apply` needs the
owner's explicit approval first. Delete both objects when done.

Switching the app itself to an older backup in place (changing the source of
the Restore in git, then deleting the PVC) has not been tested.

## Rebuild of the whole cluster

Nothing has to be switched on. As Flux creates each app's PVC, the PVC names
its `Restore`, kopiur reconnects to the repository, finds the volume's backups
by identity and fills the volume. The full order of operations is in
[`backup-recovery.md`](backup-recovery.md) §4.

- Tested end to end on staging twice (2026-11-27 and 11-28): about 30 minutes
  from destroying the VMs to restored data. Five production volumes were also
  restored on staging from production's repository. A full rebuild of
  production has not been done.
- No app waits for the repository: a `Restore` holds until the repository is
  `Ready`.
- Schedules written with `H` may get a different minute on the new cluster.
- The repository is on the QNAP. If Garage is gone, see
  [`backup-recovery.md`](backup-recovery.md) §8.

## Remove an app's backups

Removing the app's Flux Kustomization prunes its policy, schedule and Restore
with everything else. The backups stay in the repository; nothing deletes them
automatically. Take the namespace off the allow list in the same change.
Deleting old backups from the repository is a separate, deliberate step
(Kopia CLI, then a catalog scan, next section).

## Refresh kopiur's list of backups (catalog scan)

kopiur shows each backup in the repository as a `Snapshot` object. Backups it
makes itself appear at once. Everything else (older backups, and anything
changed with the Kopia CLI) is only read when kopiur scans the repository:
when it first connects, when the `ClusterRepository` spec changes, and after
a backup failure. It does not scan on a timer (`spec.catalog.periodicRefresh`
is off by default).

Ask for a scan after deleting backups with the Kopia CLI, or when an older
backup you expect is not listed:

```bash
kubectl annotate clusterrepository volsync --overwrite \
  kopiur.home-operations.com/catalog-scan-requested-at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

# done when scanRequestHonored shows the new value (about 10 seconds)
kubectl get clusterrepository volsync -o jsonpath='{.status.catalog}{"\n"}'
```

The annotation is not in git, so Flux leaves it alone. A scan only changes
the list: it removes objects whose backup is gone and adds ones it can now
see. The scan itself deletes no backup. One scan lists at most 1,000 backups,
newest first across all volumes, so freed rows can bring older backups of
live volumes into view; their policies adopt them, and from then on the
policy's retention applies to them. Run on production
2026-12-14: 85 stale objects removed, 17 older backups adopted, nothing else
changed.

## Things that have gone wrong

- **PVC stays `Pending` on a new app:** the Restore is waiting for a backup
  that does not exist. A new app needs `onMissingSnapshot: Continue` (see
  above). `mover.inheritSecurityContextFrom: snapshot` also hangs when there
  is no backup.
- **Backup Job fails with permission errors:** the mover user cannot read the
  files. Use the root mover with the namespace annotation, or the app's own
  user.
- **`Snapshot` rejected or never starts in a new namespace:** the namespace is
  missing from `allowedNamespaces`.
- **Backups are slow on a CephFS volume with many files:** expected; `plex`
  takes 10 to 20 minutes, `home-assistant` (RBD, 10 GiB) about 40.
