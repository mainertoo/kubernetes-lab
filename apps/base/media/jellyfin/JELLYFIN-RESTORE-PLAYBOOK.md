# Jellyfin restore playbook

Jellyfin's config volume (PVC `jellyfin` in namespace `media`, 150Gi cephfs)
is backed up daily by kopiur. The objects are in
[`jellyfin-kopiur.yaml`](jellyfin-kopiur.yaml); retention is 7 daily, 4 weekly
and 12 monthly backups. The general guide, with the reasons behind each step,
is [`docs/kopiur-backups.md`](../../../../docs/kopiur-backups.md).

This page replaced the VolSync + Restic playbook on 2026-12-12. The steps are
the general kopiur procedures with Jellyfin's names filled in. They were
tested on production with other apps (newest backup: `memos`, 2026-11-28;
older backup: three volumes, 2026-12-10), not yet with Jellyfin itself.

## Before you start

```bash
# Backups that exist, newest last
kubectl -n media get snapshots.kopiur.home-operations.com \
  --sort-by=.metadata.creationTimestamp | grep jellyfin
# The repository must be Ready
kubectl get clusterrepository volsync
```

Media files are not on this volume. They are on the QNAP shares and are not
touched by any step here.

## Restore to the newest backup

Jellyfin is down from the first command until the restore finishes. A 150Gi
cephfs volume takes a while; watch the Restore rather than guess.

```bash
kubectl -n media scale deploy jellyfin --replicas=0
kubectl -n media delete pvc jellyfin
flux reconcile kustomization jellyfin          # Flux recreates the PVC from git
kubectl -n media get restores.kopiur.home-operations.com,pvc -w
kubectl -n media scale deploy jellyfin --replicas=1
```

The new PVC names the Restore `jellyfin`, kopiur fills it from the newest
backup, and the PVC binds when the restore has finished.

To keep the current data until the restore is checked, set the old volume to
`Retain` before deleting the PVC, and back to `Delete` (or remove the PV) when
you are satisfied:

```bash
PV=$(kubectl -n media get pvc jellyfin -o jsonpath='{.spec.volumeName}')
kubectl patch pv "$PV" -p '{"spec":{"persistentVolumeReclaimPolicy":"Retain"}}'
```

If the PVC stays `Pending`, the Restore found no backup or failed. That is
intended (an empty volume would hide the problem). Fix the cause, then delete
the PVC again; a failed Restore is retried only for a new PVC.

## Restore an older backup

The Restore in git always takes the newest backup. For an older one, restore
it into a second volume, look at it, and copy it over the live volume.

1. Pick the backup: a `Snapshot` name from the list above, named
   `jellyfin-<YYYYMMDDHHMMSS>` (or `jellyfin-adopted-...` for a backup that
   VolSync made before the move to kopiur).
2. Create the second volume. These objects are applied by hand, so the repo
   rule against `kubectl apply` needs the owner's approval first.

   ```yaml
   apiVersion: kopiur.home-operations.com/v1alpha1
   kind: Restore
   metadata:
     name: jellyfin-restore
     namespace: media
   spec:
     mover:
       securityContext:
         runAsUser: 1000
         runAsGroup: 1000
       podSecurityContext:
         fsGroup: 1000
     credentialProjection:
       enabled: true
     source:
       snapshotRef:
         name: <Snapshot name from step 1>
     target:
       populator: {}
     policy:
       onMissingSnapshot: Fail
       waitTimeout: 10m
   ---
   apiVersion: v1
   kind: PersistentVolumeClaim
   metadata:
     name: jellyfin-restore
     namespace: media
   spec:
     accessModes: [ReadWriteMany]
     storageClassName: cephfs
     dataSourceRef:
       apiGroup: kopiur.home-operations.com
       kind: Restore
       name: jellyfin-restore
     resources:
       requests:
         storage: 150Gi
   ```

3. Wait for PVC `jellyfin-restore` to be `Bound`, then check its contents
   (the database under `data/`, a plausible total size) from a throwaway pod
   that mounts it read-only.
4. Copy it over the live volume with Jellyfin stopped.
   [`jellyfin-restore-rsync.yaml`](jellyfin-restore-rsync.yaml) is a Job that
   mounts `jellyfin-restore` and `jellyfin` and runs `rsync --delete` from the
   first to the second. It overwrites the live data.

   ```bash
   kubectl -n media scale deploy jellyfin --replicas=0
   kubectl -n media apply -f apps/base/media/jellyfin/jellyfin-restore-rsync.yaml
   kubectl -n media wait --for=condition=complete job/jellyfin-restore-rsync --timeout=2h
   kubectl -n media logs job/jellyfin-restore-rsync | tail
   kubectl -n media scale deploy jellyfin --replicas=1
   ```

5. Check Jellyfin (libraries visible, media plays, no database migration
   errors in `kubectl -n media logs deploy/jellyfin`), then clean up:

   ```bash
   kubectl -n media delete job jellyfin-restore-rsync
   kubectl -n media delete pvc jellyfin-restore
   kubectl -n media delete restores.kopiur.home-operations.com jellyfin-restore
   ```

## If backups are failing

See "Check that backups run" and "Things that have gone wrong" in
[`docs/kopiur-backups.md`](../../../../docs/kopiur-backups.md). The alerts are
`KopiurBackupStale`, `KopiurLastBackupFailed` and `KopiurSnapshotFailed`.
