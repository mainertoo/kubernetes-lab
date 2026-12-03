#!/usr/bin/env python3
"""Home Assistant upgrade pre/post check for the update-gh skill. Read-only.

A monthly HA `.0` can remove an API a custom integration still uses. HA then
starts, answers HTTP 200 and stays Ready while that integration loads no
entities (2026-12-02: HA 2026.12.0 vs meross_lan 6.0.2). This prints what is
needed to catch that:

  ha-preflight.py                       # custom integrations, unavailable
                                        # entities per integration, log errors
  ha-preflight.py --save before.json    # same, and keep it as the baseline
  ha-preflight.py --compare before.json # after the upgrade: what got worse
  ha-preflight.py --issues 2026.12      # search each custom integration's
                                        # issue tracker for that HA version

Exit 1 from --compare (or a plain run) when the HA log has "Error adding
entity" / "Error setting up entry" lines, or an integration lost entities.
"""
import argparse
import collections
import json
import pathlib
import re
import subprocess
import sys

NS = "home-assistant"
REPO = pathlib.Path(__file__).resolve().parents[2]
HA_WS = REPO / "scripts" / "home-assistant" / "ha-ws"
LOG_ERRORS = re.compile(
    r"Error adding entity|Error setting up entry|Error while setting up|"
    r"Setup failed for|Unable to prepare setup"
)


def run(cmd, **kw):
    return subprocess.run(cmd, capture_output=True, text=True, **kw)


def ws(command):
    r = run([str(HA_WS), command], cwd=HA_WS.parent)
    if r.returncode != 0:
        sys.exit(f"ha-ws {command} failed: {r.stderr.strip()[:300]}")
    data = json.loads(r.stdout)
    return data.get("result", data) if isinstance(data, dict) else data


def ha_container():
    r = run(["kubectl", "-n", NS, "get", "deploy/home-assistant", "-o",
             "jsonpath={.spec.template.spec.containers[0].name} "
             "{.spec.template.spec.containers[0].image}"])
    if r.returncode != 0:
        sys.exit(f"kubectl failed: {r.stderr.strip()[:300]}")
    name, image = r.stdout.split()
    return name, image


def custom_integrations(container):
    script = (
        "import json,glob\n"
        "for f in sorted(glob.glob('/config/custom_components/*/manifest.json')):\n"
        "    m=json.load(open(f))\n"
        "    print(json.dumps({'domain':m.get('domain'),'version':m.get('version'),"
        "'tracker':m.get('issue_tracker') or m.get('documentation') or ''}))\n"
    )
    r = run(["kubectl", "-n", NS, "exec", "deploy/home-assistant", "-c", container,
             "--", "python3", "-c", script])
    return [json.loads(line) for line in r.stdout.splitlines() if line.startswith("{")]


def log_errors(container):
    r = run(["kubectl", "-n", NS, "logs", "deploy/home-assistant", "-c", container])
    counts = collections.Counter()
    for line in r.stdout.splitlines():
        if LOG_ERRORS.search(line):
            # keep "… platform meross_lan" / "… entry X for tplink", drop timestamps
            key = re.sub(r"\x1b\[[0-9;]*m", "", line)
            key = re.sub(r"^\S+ \S+ ", "", key)
            key = re.sub(r"entity \S+ for", "entity <id> for", key)
            counts[key[:160]] += 1
    return counts


def snapshot():
    container, image = ha_container()
    platform = {e["entity_id"]: e["platform"] for e in ws("config/entity_registry/list")}
    total, unavailable = collections.Counter(), collections.Counter()
    for s in ws("get_states"):
        p = platform.get(s["entity_id"], "(no registry entry)")
        total[p] += 1
        if s["state"] == "unavailable":
            unavailable[p] += 1
    return {
        "image": image,
        "custom": custom_integrations(container),
        "total": dict(total),
        "unavailable": dict(unavailable),
        "log_errors": dict(log_errors(container)),
    }


def show(snap):
    print(f"image: {snap['image']}")
    print("\ncustom integrations (on the config volume, not in git):")
    for c in snap["custom"]:
        print(f"  {c['domain']:<22} {c['version'] or '?':<28} {c['tracker']}")
    print("\nunavailable entities per integration:")
    for p, n in sorted(snap["unavailable"].items(), key=lambda kv: -kv[1]):
        print(f"  {p:<22} {n:>4} of {snap['total'].get(p, 0)}")
    print(f"  {'TOTAL':<22} {sum(snap['unavailable'].values()):>4} of {sum(snap['total'].values())}")
    errs = snap["log_errors"]
    print(f"\nHA log setup errors: {sum(errs.values())}")
    for k, n in sorted(errs.items(), key=lambda kv: -kv[1])[:15]:
        print(f"  {n:>4} x {k}")


def compare(before, after):
    bad = False
    print(f"image: {before['image']}  ->  {after['image']}")
    print("\nintegrations that got worse (entities registered / unavailable):")
    for p in sorted(set(before["total"]) | set(after["total"])):
        bt, at = before["total"].get(p, 0), after["total"].get(p, 0)
        bu, au = before["unavailable"].get(p, 0), after["unavailable"].get(p, 0)
        # entities that failed to add have no state at all, so the total drops
        if at < bt or au > bu:
            bad = True
            print(f"  {p:<22} states {bt} -> {at}   unavailable {bu} -> {au}")
    if not bad:
        print("  none")
    errs = after["log_errors"]
    print(f"\nHA log setup errors now: {sum(errs.values())}")
    for k, n in sorted(errs.items(), key=lambda kv: -kv[1])[:15]:
        print(f"  {n:>4} x {k}")
    return bad or bool(errs)


def issues(version):
    container, _ = ha_container()
    for c in custom_integrations(container):
        m = re.search(r"github\.com/([^/]+/[^/#?]+)", c["tracker"])
        if not m:
            print(f"== {c['domain']} {c['version']}: no GitHub tracker in manifest, check by hand")
            continue
        repo = m.group(1).removesuffix(".git")
        r = run(["gh", "issue", "list", "-R", repo, "--state", "all", "--limit", "8",
                 "--search", f"{version} sort:created-desc",
                 "--json", "number,state,title,createdAt",
                 "--jq", '.[] | "  #\\(.number) \\(.state) \\(.createdAt[0:10]) \\(.title)"'])
        print(f"== {c['domain']} {c['version']} ({repo})")
        print(r.stdout.rstrip() or f"  nothing mentions {version}" if r.returncode == 0
              else f"  gh failed: {r.stderr.strip()[:200]}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--save", metavar="FILE", help="write the snapshot as a baseline")
    ap.add_argument("--compare", metavar="FILE", help="compare the live state with a saved baseline")
    ap.add_argument("--issues", metavar="HA_VERSION", help="search custom integrations' issue trackers, e.g. 2026.12")
    a = ap.parse_args()
    if a.issues:
        issues(a.issues)
        return 0
    snap = snapshot()
    if a.compare:
        return 1 if compare(json.loads(pathlib.Path(a.compare).read_text()), snap) else 0
    show(snap)
    if a.save:
        pathlib.Path(a.save).write_text(json.dumps(snap, indent=1))
        print(f"\nbaseline saved to {a.save}")
    return 1 if snap["log_errors"] else 0


if __name__ == "__main__":
    sys.exit(main())
