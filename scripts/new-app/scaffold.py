#!/usr/bin/env python3
"""
scaffold.py — generate a convention-correct app deployment for the kubernetes-lab
(Hephaestus) GitOps repo.

Encodes the repo's institutional patterns so a new app is right the first time:
  - the TWO-kustomization split (apps/base/<app> + apps/production/<app> Flux CR)
  - kopiur backups and restore-on-create for the config PVC (--backup daily|hourly)
  - Gatus internal + external endpoints via components/gatus/{internal,external}
  - SOPS decryption wiring on the Flux Kustomization
  - bjw-s app-template HelmRelease, IngressRoute, Homepage annotations

It writes the common single-controller / single-container case. For special cases
(multi-container pods, CNPG databases, GPU nodeSelectors, advancedMounts) generate
the skeleton then hand-tune the release — see SKILL.md for canonical examples.

Run from the repo root (or pass --repo). Nothing is committed; you review + PR.
"""
from __future__ import annotations
import argparse
import re
import subprocess
import sys
from pathlib import Path
from string import Template

AGE_RECIPIENT = "age1znqy83dnxfsdg88ahwxgt2dmazcj5aandmyg5fxty0nheup0jums6grjvk"

# ---------------------------------------------------------------------------
# Templates ($-substitution; literal { } in YAML pass through untouched)
# ---------------------------------------------------------------------------
NAMESPACE = Template("""apiVersion: v1
kind: Namespace
metadata:
  name: ${app}
  annotations:
    # Never let a kustomization edit delete the namespace (and everything in it).
    kustomize.toolkit.fluxcd.io/prune: disabled
${ns_extra}""")

NS_PRIVILEGED_MOVERS = Template("""    # Lets kopiur run its backup and restore jobs for this namespace as
    # root (${app}-kopiur.yaml explains why).
    kopiur.home-operations.com/privileged-movers: "true"
""")

PVC = Template("""apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: ${pvc_name}
  namespace: ${app}
${annotations}spec:
  accessModes:
    - ReadWriteOnce
  storageClassName: ${pvc_class}
${datasource}  resources:
    requests:
      storage: ${pvc_size}
""")

PVC_CREATE_ONLY = """  annotations:
    # Create-only: Flux creates this PVC when it is missing and never
    # updates it, because dataSourceRef cannot change on a bound PVC. To
    # change anything else here later (the size, for example), patch the
    # live PVC by hand as well; Flux will not carry the edit over.
    kustomize.toolkit.fluxcd.io/ssa: IfNotPresent
"""

PVC_DATASOURCE = Template("""  # Restore-on-create: when this PVC is created (first deploy, cluster
  # rebuild, or after the volume was deleted), kopiur fills it from the
  # newest backup before the app can mount it, through the Restore of the
  # same name in ${app}-kopiur.yaml.
  dataSourceRef:
    apiGroup: kopiur.home-operations.com
    kind: Restore
    name: ${pvc_name}
""")

# Backups by kopiur. The conventions (identity, path, retention, root mover,
# credential projection) are the ones every migrated app uses; see the wiki
# page backup-and-recovery/kopiur-migration.
KOPIUR = Template("""# Backups and restore-on-create of the ${pvc_name} volume by kopiur.
---
apiVersion: kopiur.home-operations.com/v1alpha1
kind: SnapshotPolicy
metadata:
  name: ${pvc_name}
spec:
  # Root mover: it reads the files whoever owns them and records their real
  # owner and mode. Needs the privileged-movers annotation on the namespace.
  # If the app pins a non-root user in its HelmRelease, replace this block
  # with `inheritSecurityContextFrom: {pvcConsumer: {}}` and state that user
  # on the Restore below (apps/base/reactive-resume is the example).
  mover:
    privilegedMode: true
    securityContext:
      runAsUser: 0
      runAsGroup: 0
      runAsNonRoot: false
  credentialProjection:
    enabled: true
  repository:
    kind: ClusterRepository
    name: volsync
  # Pinned so the history stays in one place whatever happens to the object
  # names. Do not change once backups exist.
  identity:
    username: ${pvc_name}-backup
    hostname: ${ns}
  copyMethod: Snapshot
  volumeSnapshotClassName: ${snapclass}
${staging}  sources:
    - pvc:
        name: ${pvc_name}
      sourcePathOverride: /data
  retention:
${keep_hourly}    keepDaily: 7
    keepWeekly: 4
    keepMonthly: 12
---
apiVersion: kopiur.home-operations.com/v1alpha1
kind: SnapshotSchedule
metadata:
  name: ${pvc_name}
spec:
  policyRef:
    name: ${pvc_name}
  schedule:
    # kopiur picks the minute from the name (H).
    cron: "${cron}"
    # First backup as soon as the schedule exists.
    runOnCreate: true
---
# Fills the PVC when the PVC is created (it is named as the PVC's
# dataSourceRef). It does nothing while the PVC exists.
apiVersion: kopiur.home-operations.com/v1alpha1
kind: Restore
metadata:
  name: ${pvc_name}
spec:
  # The user is written out: inheriting it from the backup holds forever
  # when no backup exists yet.
  mover:
    privilegedMode: true
    securityContext:
      runAsUser: 0
      runAsGroup: 0
      runAsNonRoot: false
  credentialProjection:
    enabled: true
  source:
    fromPolicy:
      name: ${pvc_name}
  target:
    populator: {}
  policy:
    # TODO after the first backup has Succeeded: change to `Fail` and
    # waitTimeout to 10m. `Continue` hands a brand-new app an empty volume
    # (after waitTimeout) because it has no backup yet; left in place it
    # would also start the app empty after a rebuild if the backups could
    # not be found, and that would hide the problem.
    onMissingSnapshot: Continue
    waitTimeout: 2m
""")

KOPIUR_CEPHFS_STAGING = """  # Shallow snapshot: the temporary volume the mover reads is a read-only
  # view of the CephFS snapshot, not a full clone.
  staging:
    storageClassName: cephfs-backingsnapshot
    accessModes: [ReadOnlyMany]
"""

SNAPCLASS = {"ceph-rbd": "ceph-rbd-snapclass", "cephfs": "cephfs-snapclass"}
ALLOW_LIST = "infrastructure/configs/kopiur/production/clusterrepository-volsync.yaml"


def allow_namespace(repo: Path, ns: str) -> str:
    """Add ns to the ClusterRepository's allowedNamespaces list (kept sorted).

    kopiur's webhook rejects a SnapshotPolicy in a namespace that is not listed.
    """
    path = repo / ALLOW_LIST
    if not path.exists():
        return f"NOT FOUND ({ALLOW_LIST}) - add `{ns}` to allowedNamespaces by hand"
    lines = path.read_text().split("\n")
    try:
        start = next(i for i, l in enumerate(lines) if l.strip() == "allowedNamespaces:")
    except StopIteration:
        return f"allowedNamespaces not found - add `{ns}` by hand"
    i = start + 1
    while i < len(lines) and not lines[i].lstrip().startswith("- "):
        i += 1
    first = i
    while i < len(lines) and lines[i].lstrip().startswith("- "):
        i += 1
    names = [l.split("- ", 1)[1].strip() for l in lines[first:i]]
    if ns in names:
        return "already listed"
    indent = lines[first][: len(lines[first]) - len(lines[first].lstrip())]
    # kopiur-system stays first; the app namespaces after it are alphabetical.
    pos = first + 1
    while pos < i and names[pos - first] < ns:
        pos += 1
    lines.insert(pos, f"{indent}- {ns}")
    path.write_text("\n".join(lines))
    return "added"


SECRET_STUB = Template("""# STUB — fill in real values then encrypt:
#   sops --encrypt --in-place apps/base/${rel}/${app}-secret.sops.yaml
# (or open in VS Code, which auto-encrypts *.sops.yaml on save)
# Verify it shows ENC[ before committing — a .sops.yaml suffix does NOT
# guarantee encryption.
apiVersion: v1
kind: Secret
metadata:
  name: ${app}-secret
  namespace: ${app}
type: Opaque
stringData:
  EXAMPLE_KEY: "changeme"
""")

RELEASE = Template("""apiVersion: helm.toolkit.fluxcd.io/v2
kind: HelmRelease
metadata:
  name: ${app}
  namespace: ${app}
spec:
  interval: 30m
  chartRef:
    kind: OCIRepository
    name: app-template
    namespace: flux-system

  maxHistory: 2

  install:
    createNamespace: false
    remediation:
      retries: 3

  upgrade:
    cleanupOnFail: true
    remediation:
      retries: 3

  uninstall:
    keepHistory: false

  values:
    controllers:
      ${app}:
        containers:
          app:
            image:
              repository: ${image}
              tag: ${tag}
            env:
              - name: TZ
                value: America/Los_Angeles
${envfrom}            # NOTE: health probes are disabled by default — the generic / path
            # may not return 200. Enable a real readiness/liveness check once
            # you know the app's health endpoint.
            probes:
              liveness: { enabled: false }
              readiness: { enabled: false }
              startup: { enabled: false }

    service:
      app:
        controller: ${app}
        ports:
          http:
            port: ${port}
${persistence}""")

PERSISTENCE = Template("""
    persistence:
      config:
        existingClaim: ${pvc_name}
        globalMounts:
          - path: ${mount_path}
""")

ENVFROM = """            envFrom:
              - secretRef:
                  name: ${app}-secret
"""

INGRESSROUTE = Template("""apiVersion: traefik.io/v1alpha1
kind: IngressRoute
metadata:
  name: ${app}-ingressroute
  namespace: ${app}
  annotations:
    gethomepage.dev/href: "https://${internal_host}"
    gethomepage.dev/enabled: "true"
    gethomepage.dev/name: "${title}"
    gethomepage.dev/description: "${title}"
    gethomepage.dev/app: ${app}
    gethomepage.dev/group: "${hp_group}"
    gethomepage.dev/icon: "${hp_icon}"
spec:
  entryPoints:
    - websecure
    - web
  routes:
    - match: Host(`${internal_host}`)
      kind: Rule
${middlewares}      services:
        - name: ${app}
          port: ${port}
          scheme: http
  tls: {}
""")

MIDDLEWARES = """      middlewares:
        - name: authentik-sso
          namespace: traefik-system
"""

BASE_KUSTOMIZATION = Template("""apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
namespace: ${app}
resources:
${resources}""")

WRAPPER = Template("""---
# Flux Kustomization for the ${app} app.
# The gatus/internal + gatus/external components establish both health-check
# endpoints declaratively (auto-discovered ConfigMaps labelled gatus.io/enabled).
#
# yaml-language-server: $$schema=https://kube-schemas.pages.dev/kustomize.toolkit.fluxcd.io/kustomization_v1.json
apiVersion: kustomize.toolkit.fluxcd.io/v1
kind: Kustomization
metadata:
  name: &app ${app}
  namespace: flux-system
spec:
  interval: 1h
  path: ./apps/base/${rel}
  targetNamespace: ${app}
  prune: true
  retryInterval: 2m
  timeout: 5m
  wait: false
  decryption:
    provider: sops
    secretRef:
      name: sops-age
  sourceRef:
    kind: GitRepository
    name: flux-system
    namespace: flux-system
  components:
    - ${comp_prefix}/components/gatus/internal
    - ${comp_prefix}/components/gatus/external
  postBuild:
    substitute:
      APP: *app
      SUBDOMAIN: ${subdomain}
      GATUS_DOMAIN: ${gatus_domain}
      GATUS_PORT: "${port}"
      GATUS_PATH: ${gatus_path}
      GATUS_STATUS_INTERNAL: "${gatus_status_internal}"
""")


def kebab(s: str) -> str:
    return re.sub(r"[^a-z0-9-]", "-", s.lower()).strip("-")


def titleize(app: str) -> str:
    return " ".join(w.capitalize() for w in app.split("-"))


def main() -> int:
    p = argparse.ArgumentParser(description="Scaffold a kubernetes-lab app deployment.")
    p.add_argument("--app", required=True, help="App name (kebab-case)")
    p.add_argument("--image", required=True, help="Container image repository")
    p.add_argument("--tag", required=True, help="Container image tag")
    p.add_argument("--port", required=True, type=int, help="Container/service port")
    p.add_argument("--base-path", default="", help="Sub-path under apps/base, e.g. 'media'")
    p.add_argument("--namespace", default=None, help="Namespace (default: app name)")
    p.add_argument("--internal-host", default=None,
                   help="Internal IngressRoute host (default <app>.lab.mainertoo.com)")
    sso = p.add_mutually_exclusive_group()
    sso.add_argument("--sso", dest="sso", action="store_true", help="Front with Authentik SSO (default)")
    sso.add_argument("--no-sso", dest="sso", action="store_false", help="No SSO middleware")
    p.set_defaults(sso=True)
    # PVC
    p.add_argument("--pvc", action="store_true", help="Create a config PVC")
    p.add_argument("--pvc-name", default=None, help="PVC name (default <app>-config)")
    p.add_argument("--pvc-size", default="1Gi")
    p.add_argument("--pvc-class", default="ceph-rbd")
    p.add_argument("--mount-path", default="/config")
    p.add_argument("--backup", choices=["none", "daily", "hourly"], default="none",
                   help="back the PVC up with kopiur (daily at 02:xx UTC, or hourly) and "
                        "restore it when the PVC is created")
    # Secret
    p.add_argument("--secret", action="store_true", help="Create a SOPS secret stub + wire envFrom")
    # Gatus / external
    p.add_argument("--subdomain", default=None, help="External Gatus subdomain (default app)")
    p.add_argument("--gatus-domain", default="lab.mainertoo.com",
                   help="External Gatus domain (use mainertoo.com for public/Pangolin apps)")
    p.add_argument("--gatus-path", default="/")
    p.add_argument("--gatus-status-internal", default="200")
    # Homepage
    p.add_argument("--hp-group", default="Apps")
    p.add_argument("--hp-icon", default=None, help="Homepage icon (default sh-<app>.png)")
    # plumbing
    p.add_argument("--repo", default=".", help="Repo root (default cwd)")
    p.add_argument("--force", action="store_true", help="Overwrite existing app dir")
    args = p.parse_args()

    app = kebab(args.app)
    ns = args.namespace or app
    rel = f"{kebab(args.base_path)}/{app}" if args.base_path else app
    internal_host = args.internal_host or f"{app}.lab.mainertoo.com"
    subdomain = args.subdomain or app
    pvc_name = args.pvc_name or f"{app}-config"
    hp_icon = args.hp_icon or f"sh-{app}.png"
    title = titleize(app)
    # components/ is at repo root; depth from apps/production/<rel> is 2 + path segs
    comp_prefix = "/".join([".."] * (2 + rel.count("/") + 1))

    repo = Path(args.repo).resolve()
    base_dir = repo / "apps" / "base" / rel
    prod_dir = repo / "apps" / "production" / rel
    prod_list = repo / "apps" / "production" / "kustomization.yaml"

    if base_dir.exists() and not args.force:
        print(f"ERROR: {base_dir} already exists (use --force to overwrite)", file=sys.stderr)
        return 1
    for d in (repo / "apps" / "base", repo / "components" / "gatus" / "internal"):
        if not d.exists():
            print(f"ERROR: {d} not found — run from the kubernetes-lab repo root or pass --repo",
                  file=sys.stderr)
            return 1

    backup = args.backup != "none"
    if backup and not args.pvc:
        print("ERROR: --backup needs --pvc", file=sys.stderr)
        return 1
    if backup and args.pvc_class not in SNAPCLASS:
        print(f"ERROR: --backup supports --pvc-class {' or '.join(SNAPCLASS)} "
              f"(got {args.pvc_class}); write the kopiur objects by hand", file=sys.stderr)
        return 1

    base_dir.mkdir(parents=True, exist_ok=True)
    prod_dir.mkdir(parents=True, exist_ok=True)

    written = []

    # namespace
    (base_dir / f"{app}-namespace.yaml").write_text(NAMESPACE.substitute(
        app=app, ns_extra=NS_PRIVILEGED_MOVERS.substitute(app=app) if backup else ""))
    written.append(f"{app}-namespace.yaml")

    resources = [f"  - {app}-namespace.yaml"]

    # secret stub
    if args.secret:
        (base_dir / f"{app}-secret.sops.yaml").write_text(
            SECRET_STUB.substitute(app=app, rel=rel))
        written.append(f"{app}-secret.sops.yaml  (PLAINTEXT STUB — encrypt before commit)")
        resources.append(f"  - {app}-secret.sops.yaml")

    # pvc
    if args.pvc:
        (base_dir / f"{app}-pvc.yaml").write_text(PVC.substitute(
            app=app, pvc_name=pvc_name, pvc_class=args.pvc_class,
            pvc_size=args.pvc_size,
            annotations=PVC_CREATE_ONLY if backup else "",
            datasource=PVC_DATASOURCE.substitute(app=app, pvc_name=pvc_name) if backup else ""))
        written.append(f"{app}-pvc.yaml")
        resources.append(f"  - {app}-pvc.yaml")
        if backup:
            hourly = args.backup == "hourly"
            (base_dir / f"{app}-kopiur.yaml").write_text(KOPIUR.substitute(
                pvc_name=pvc_name, ns=ns, snapclass=SNAPCLASS[args.pvc_class],
                staging=KOPIUR_CEPHFS_STAGING if args.pvc_class == "cephfs" else "",
                keep_hourly="    keepHourly: 24\n" if hourly else "",
                cron="H * * * *" if hourly else "H 2 * * *"))
            written.append(f"{app}-kopiur.yaml  (backup: {args.backup})")
            resources.append(f"  - {app}-kopiur.yaml")
            allowed = allow_namespace(repo, ns)

    # release
    envfrom = Template(ENVFROM).substitute(app=app) if args.secret else ""
    persistence = PERSISTENCE.substitute(pvc_name=pvc_name, mount_path=args.mount_path) if args.pvc else ""
    (base_dir / f"{app}-release.yaml").write_text(RELEASE.substitute(
        app=app, image=args.image, tag=args.tag, port=args.port,
        envfrom=envfrom, persistence=persistence))
    written.append(f"{app}-release.yaml")
    resources.append(f"  - {app}-release.yaml")

    # ingressroute
    middlewares = MIDDLEWARES if args.sso else ""
    (base_dir / f"{app}-ingressroute.yaml").write_text(INGRESSROUTE.substitute(
        app=app, internal_host=internal_host, title=title, hp_group=args.hp_group,
        hp_icon=hp_icon, port=args.port, middlewares=middlewares))
    written.append(f"{app}-ingressroute.yaml")
    resources.append(f"  - {app}-ingressroute.yaml")

    # base kustomization
    (base_dir / "kustomization.yaml").write_text(BASE_KUSTOMIZATION.substitute(
        app=app, resources="\n".join(resources) + "\n"))
    written.append("kustomization.yaml")

    # production Flux Kustomization wrapper
    (prod_dir / "kustomization.yaml").write_text(WRAPPER.substitute(
        app=app, rel=rel, comp_prefix=comp_prefix, subdomain=subdomain,
        gatus_domain=args.gatus_domain, port=args.port, gatus_path=args.gatus_path,
        gatus_status_internal=args.gatus_status_internal))

    # patch production aggregate list (insert at top of resources:)
    entry = f"  - {rel}/kustomization.yaml"
    txt = prod_list.read_text()
    if entry.strip() not in txt:
        txt = re.sub(r"(resources:\n)", rf"\1{entry}\n", txt, count=1)
        prod_list.write_text(txt)
        patched = "added"
    else:
        patched = "already present"

    # validate base render
    try:
        subprocess.run(["kubectl", "kustomize", str(base_dir)],
                       check=True, capture_output=True, text=True)
        validation = "PASS (kubectl kustomize)"
    except Exception as e:  # noqa: BLE001
        out = getattr(e, "stderr", str(e))
        validation = f"FAILED:\n{out}"

    print("=" * 64)
    print(f"Scaffolded app: {app}")
    print(f"  apps/base/{rel}/         -> {', '.join(written)}")
    print(f"  apps/production/{rel}/kustomization.yaml  (Flux CR + gatus internal+external)")
    print(f"  apps/production/kustomization.yaml         -> entry {patched}")
    if backup:
        print(f"  {ALLOW_LIST}\n"
              f"                                             -> namespace {ns}: {allowed}")
    print(f"  base render validation: {validation}")
    print("=" * 64)
    print("NEXT STEPS:")
    n = 1
    if args.secret:
        print(f"  {n}. Fill apps/base/{rel}/{app}-secret.sops.yaml then encrypt + verify ENC[.")
        n += 1
    if args.gatus_domain == "mainertoo.com":
        print(f"  {n}. Add the Pangolin resource in the VPS UI: {subdomain}.mainertoo.com")
        print(f"     -> target {app}.{ns}.svc.cluster.local:{args.port}")
        n += 1
    if backup:
        print(f"  {n}. After the first backup has Succeeded (kubectl -n {ns} get snapshots.kopiur.home-operations.com),")
        print(f"     change the Restore in {app}-kopiur.yaml to onMissingSnapshot: Fail, waitTimeout: 10m.")
        print(f"     The app's Flux Kustomization is refused once until the allow-list change is applied; it retries.")
        n += 1
    print(f"  {n}. Enable real health probes in {app}-release.yaml once you know the app's path.")
    print(f"  {n + 1}. Commit on a fresh branch from master and open a PR (kube-flux-diff validates).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
