# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Working Preferences

These rules apply to every session. Do not deviate without explicit confirmation.

- **Never apply directly** — all changes go through git commits + Flux reconciliation. Do not run `kubectl apply` unless explicitly asked.
- **Always ask before** modifying Flux `Kustomization` or `GitRepository` source resources.
- **Never delete PVCs, PVs, or storage resources** without explicit confirmation — `prune: true` means deletions cascade instantly.
- **Never modify `clusters/production/`** entrypoint files without explicit confirmation.
- **Prefer `kubectl diff`** before proposing any manifest change.
- **Use `flux reconcile`** to validate changes, not direct applies.
- **Check reconciliation state first** — run `flux get all -A` before diagnosing any cluster issue.
Secrets are SOPS-encrypted — VS Code auto-encrypts any file matching *.sops.yaml on save, so manual sops --encrypt is not needed for those files. However, never write plaintext secret values into any other file type (HelmRelease values, configmaps, kustomization patches, etc.) — only into properly named .sops.yaml files where auto-encryption will apply.
- When in doubt, **ask before acting**. This is a production homelab with real data.
- **`master` is the trunk** — all PRs target `master`. The `main` branch is unused; ignore tooling hints that suggest `main` as the base.

## What this repo is

**Hephaestus** — a GitOps mono-repo for a Kubernetes homelab. Infrastructure is provisioned on Proxmox via Terraform, nodes are bootstrapped with Ansible, and all cluster state is reconciled by Flux CD.

Two real clusters: `production` (3 master + 3 worker, the live homelab serving `*.lab.mainertoo.com` internally and `*.mainertoo.com` externally) and `staging` (1 master + 2 worker testbed for app promotion + K3s upgrade canary, serving `*.staging.mainertoo.com`). Both clusters reconcile their own entrypoint under `clusters/<name>/`. Local kubeconfig: `~/.kube/config` with contexts `production` (default) and `staging` — switch via `kubectl config use-context <name>`.

## Directory layout

```
terraform/
  modules/k3s-cluster/         # Reusable Proxmox VM + cloud-init module
  environments/{production,staging}/   # Per-cluster module call + tfstate (gitignored)
  unifi/                                # UniFi VLANs, WLANs and firewall policies (separate state; run via tf.sh)
ansible/
  k3s-cluster/
    inventory/{production,staging}/    # Per-cluster dynamic inventory + group_vars
    playbooks/                          # K3s install/upgrade/uninstall, kube-vip, MetalLB
  fleet/                                # OS patching and host maintenance for PVE hosts, VMs and LXCs
clusters/{production,staging}/         # Flux entrypoint Kustomizations
infrastructure/
  controllers/                          # Production-side controllers (full set)
  controllers-staging/                  # Staging-side controllers (minimal opt-in)
  configs/cert-manager/{production,staging}/   # Per-cluster issuers + wildcard certs
  repositories/                         # HelmRepository / OCIRepository CRDs
  secrets-prod/                         # SOPS-encrypted Secrets — production only
  secrets-shared/                       # SOPS-encrypted Secrets — both clusters (cert-manager ns + Cloudflare DNS01 token)
apps/
  base/                                 # All app definitions (HelmRelease, IngressRoute, PVC, etc.)
  production/                           # Per-app Flux Kustomization overlays + kustomization.yaml listing active apps
  staging/                              # Same pattern for staging (currently: chaptarr, openemr, openmrs)
components/
  cnpg-cluster/                         # Reusable Kustomize Component for CNPG database clusters
  gatus/                                # Reusable Kustomize Component for Gatus health endpoints
docker/                                 # Build contexts for self-built images (beam, cnpg-timescaledb, qidistudio)
scripts/                                # Operational tooling (dispatcharr, home-assistant, homebox, immich, portainer, proxmox, unifi, …)
  new-app/, wiki/, portainer/, proxmox/, update-gh/, mealie/, home-assistant/ha-automation/   # Claude Code skills (SKILL.md + helper), symlinked into ~/.claude/skills
  desktop-mcp/homelab_mcp.py            # Local MCP server giving Claude Desktop chat/Cowork the wiki, Obsidian vault and Claude Code memory
  lint/check_conventions.py             # Manifest convention checks, run in CI on every PR
  archive/                              # Finished one-off migration scripts, kept for reference
docs/                                   # Architecture, recovery runbooks, plans
```

## Flux reconciliation flow

```
clusters/production/
  infra-repositories.yaml  →  infra-repositories         →  infrastructure/repositories  (HelmRepository / OCIRepository CRDs)
  infra-secrets-prod.yaml  →  infra-secrets-prod         →  infrastructure/secrets-prod  (SOPS secrets, production only)
  infrastructure.yaml      →  infra-controllers          →  infrastructure/controllers   (all controllers)
                           →  infra-secrets              →  infrastructure/secrets-shared
                           →  infra-cert-manager-config  →  infrastructure/configs/cert-manager/production  (dependsOn infra-controllers)
                           →  infra-kopiur-config        →  infrastructure/configs/kopiur/production        (dependsOn infra-controllers; backup repository)
  apps-production.yaml     →  apps-production            →  apps/production/kustomization.yaml
                                  └── refs to apps/production/<app>/  (per-app Flux Kustomization CRDs)
                                          └── path: apps/base/<app>/  (the actual manifests)
```

The middle column is the Flux Kustomization name. Staging mirrors this under `clusters/staging/` with `infrastructure/controllers-staging`, no `infra-secrets-prod`, and an apps Kustomization named `apps` (not `apps-staging`).

Shared media volumes and the `media` Namespace itself live in
`apps/base/media/storage-qnap/` (Flux Kustomization `media-storage-qnap`).
Removing the Namespace from that kustomization would prune the whole namespace.

`prune: true` is set on all Flux Kustomizations — **removing a resource from a kustomization.yaml will delete it from the cluster**, including PVCs and their data.

## Apps pattern

Each app lives under `apps/base/<name>/` and typically contains:
- `kustomization.yaml` — lists all resources and sets the namespace
- `<name>-release.yaml` — `HelmRelease` using `app-template` from bjw-s (`OCIRepository`)
- `<name>-ingressroute.yaml` — Traefik `IngressRoute`
- `<name>-namespace.yaml` — `Namespace` (if the app owns it), always annotated `kustomize.toolkit.fluxcd.io/prune: disabled` so no kustomization edit can delete the namespace; when decommissioning an app, delete its namespace by hand as the last step
- `<name>-secret.sops.yaml` — SOPS-encrypted `Secret` (if needed)
- `<name>-pvc.yaml` — `PersistentVolumeClaim`
- `<name>-kopiur.yaml` — kopiur backup objects, if the volume is backed up (see below)

To activate an app: create a Flux Kustomization overlay in `apps/production/<app>/` (pointing its `path:` at `apps/base/<app>`), then add that overlay to `apps/production/kustomization.yaml`. Commenting an app out there removes its Flux Kustomization, and with `prune: true` that **deletes everything the Kustomization owns, PVCs included** — it is a decommission, not a pause. To pause an app and keep its data, scale it to zero instead.

The bjw-s `app-template` chart is the standard HelmRelease base for all apps. Use the `new-app` skill to scaffold one; `apps/base/reactive-resume/reactive-resume-release.yaml` is a current example. Conventions:
- `chartRef` to the shared `OCIRepository/app-template` in `flux-system` (never `chart.spec` with a HelmRepository), `interval: 30m`, `install.createNamespace: false`, no `upgrade.force`.
- Name the controller after the app. Older releases use `main`; do not rename them (it renames the Deployment and Service).
- `resources:` goes on the container (`controllers.<name>.containers.<name>.resources`). A top-level `values.resources` is silently ignored.
- Pin image tags and chart versions; no `latest` and no `version: "*"`.

These rules are enforced by `python3 scripts/lint/check_conventions.py` (CI job `Conventions`); run it before pushing.

Apps with a CNPG database have two Flux Kustomizations and a three-file overlay: `db-cnpg.yaml` (`<app>-db-cnpg`), `app.yaml` (`<app>`, `dependsOn` the database) and a plain `kustomization.yaml` listing both. Never rename an existing Flux Kustomization (including the older `joplin-db` and `zilean-db`): the rename prunes everything it owns.

### Backing up an app's PVC

Volume backups are done by **kopiur** (Kopia) into one shared repository on Garage S3. Nothing is label-driven any more: each backed-up volume has its own objects in `apps/base/<app>/<app>-kopiur.yaml`, and `apps/base/memos/` is the reference.

- `SnapshotPolicy` + `SnapshotSchedule` (daily at `H 2 * * *`, or `H * * * *` for high-churn data such as passwords). The policy pins `identity` (`<pvc>-backup` @ namespace) and `sourcePathOverride: /data`; never change them once backups exist.
- `Restore`, named as the PVC's `dataSourceRef`, so a PVC that is created (cluster rebuild, deleted volume) is filled from the newest backup before the app mounts it. `onMissingSnapshot: Fail` for every volume that has backups; `Continue` only until a brand-new app has its first one.
- The PVC is create-only for Flux (`kustomize.toolkit.fluxcd.io/ssa: IfNotPresent`): a later edit such as a resize must also be patched on the live PVC by hand.
- The namespace must be listed under `allowedNamespaces` in `infrastructure/configs/kopiur/production/clusterrepository-volsync.yaml`, or kopiur's webhook rejects the policy.
- Mover user: the app's own user if its pod pins one (`inheritSecurityContextFrom: pvcConsumer`), otherwise a root mover plus the Namespace annotation `kopiur.home-operations.com/privileged-movers: "true"`.

The `new-app` skill generates all of this with `--pvc --backup daily|hourly`. The repository is named `volsync` and the Secret `flux-system/volsync-garage-base` still feeds every CNPG database; both names are historical and must stay. VolSync, pvc-plumber and Kyverno were removed in December 2026; history and test results are on the wiki page `backup-and-recovery/kopiur-migration`. The operator guide (add, check, restore) is [`docs/kopiur-backups.md`](docs/kopiur-backups.md).

## Secrets management (SOPS)

All secrets are encrypted with `age`. The `.sops.yaml` at the repo root defines which paths are encrypted and which age key to use. Encrypted files must have the `.sops.yaml` suffix.

To encrypt a new secret:
```bash
sops --encrypt --in-place path/to/secret.sops.yaml
```

To edit an existing encrypted secret:
```bash
sops path/to/secret.sops.yaml
```

Flux decrypts secrets using the `sops-age` Kubernetes Secret in `flux-system`, which must be bootstrapped manually once.

## Storage

- **ceph-rbd** — default `ReadWriteOnce` storage class for stateful apps
- **cephfs** — `ReadWriteMany` storage class (used for shared volumes like symlinks)
- **nfs-qnap-media** — NFS-backed storage from QNAP NAS
- **kopiur** — backup/restore of PVCs (Kopia) to Garage S3, per-volume objects in each app directory. See "Backing up an app's PVC".

## Infrastructure controllers

Key controllers in `infrastructure/controllers/`:
- **traefik-proxy** — ingress, with Authentik middleware and TLS via Let's Encrypt
- **cert-manager** — certificate issuance
- **ceph-csi-rbd / ceph-csi-cephfs** — Ceph storage drivers
- **kopiur** — PVC backup operator (its repository is configured in `infrastructure/configs/kopiur/`)
- **tailscale-operator** — VPN mesh
- **cloudflared / newt** — tunnel ingress
- **intel-gpu** — iGPU passthrough device plugin
- **snapshot-controller** — CSI volume snapshots

## Terraform (Proxmox provisioning)

```bash
cd terraform
terraform init
terraform plan
terraform apply
```

Variables are in `terraform.tfvars`. The dynamic Ansible inventory reads from Terraform state:
```bash
ansible/k3s-cluster/inventory/dynamic_terraform_inventory.sh
```

## Ansible (K3s lifecycle)

Inventory is generated dynamically from Terraform state. SSH key: `~/.ssh/id_ed25519_k3s`.

```bash
# Install K3s
ansible-playbook -i ansible/k3s-cluster/inventory/dynamic_terraform_inventory.sh \
  ansible/k3s-cluster/playbooks/k3s_install.yml

# Upgrade K3s
ansible-playbook -i ansible/k3s-cluster/inventory/dynamic_terraform_inventory.sh \
  ansible/k3s-cluster/playbooks/k3s_upgrade.yml

# Uninstall K3s
ansible-playbook -i ansible/k3s-cluster/inventory/dynamic_terraform_inventory.sh \
  ansible/k3s-cluster/playbooks/k3s_uninstall.yml
```

K3s is installed with embedded etcd HA, with `servicelb` and `traefik` disabled (replaced by MetalLB and the Traefik Helm release).

## CI / GitHub Actions

`.github/workflows/kube-flux-diff.yml` runs on PRs targeting `master` that touch `apps/`, `infrastructure/`, or `components/`. It uses [`flate`](https://github.com/home-operations/flate) (the successor to flux-local) to:
1. **Test** — validate all Kustomizations and HelmReleases render cleanly against `clusters/production`
2. **Diff** — post a comment per cluster showing what the rendered resources would change

PRs must pass this check before merge.

## Dependency management

Renovate (`renovate.json`) auto-updates:
- Helm chart versions in `apps/` and `infrastructure/`
- Container image tags via `repository`/`tag` pattern in YAML
- Any `**/archive/**` path is excluded from Renovate
