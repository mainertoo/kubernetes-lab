#!/usr/bin/env python3
"""posts-check.py — what happened on the threads I posted in, outside my own repos.

Covers every GitHub issue, PR and discussion that involves the user (author,
commenter, mention) in repos they do not own, plus their Home Assistant
Community forum topics. Stateless: "new" means "in the last --days days".

Each thread lands in one bucket:
  NEEDS YOU    someone else spoke last, after you, and either mentioned you,
               asked a question, or it is your own open thread
  WAITING      the same, but that reply is older than the window (one line each)
  FOLLOWED UP  others posted, or it was closed/merged, inside the window,
               and nothing is waiting on you
  QUIET        nothing in the window (listed only with --all)

Needs: network. GitHub token from GH_TOKEN / GITHUB_TOKEN / `gh auth token` if there
is one (without it: --user required, discussions skipped, 60 requests/hour).
The token is only sent to api.github.com and never printed.

  scripts/posts-check/posts-check.py                  # last 7 days
  scripts/posts-check/posts-check.py --days 1 --all
  scripts/posts-check/posts-check.py --json
  scripts/posts-check/posts-check.py --days 1 --notify mobile_app_darcy_s_iphone

--notify sends one HA push (only when something NEEDS YOU or was FOLLOWED UP),
with the HA URL + token from HASS_URL/HASS_TOKEN or the SOPS file
scripts/home-assistant/credentials.sops.yaml (needs sops + the age key).

Runs daily from cron on hermes-ops (host-only, not in git):
  0 8 * * * git -C ~/kubernetes-lab fetch -q origin master && git -C ~/kubernetes-lab show
    origin/master:scripts/posts-check/posts-check.py | python3 - --days 1
    --notify mobile_app_darcy_s_iphone >> ~/.cache/posts-check.log 2>&1
(run from origin/master, so it doesn't matter which branch the checkout is on).
"""
import argparse
import datetime as dt
import json
import os
import re
import subprocess
import sys
import urllib.parse
import urllib.request

FORUM = "https://community.home-assistant.io"
BOTS = re.compile(r"(\[bot\]$|^github-actions$|^renovate|^dependabot|^stale|^codecov|^coderabbit)", re.I)


API = "https://api.github.com"


def _token():
    for k in ("GH_TOKEN", "GITHUB_TOKEN"):
        if os.environ.get(k):
            return os.environ[k]
    try:
        return subprocess.run(["gh", "auth", "token"], capture_output=True, text=True,
                              timeout=10).stdout.strip() or None
    except (OSError, subprocess.SubprocessError):
        return None


TOKEN = _token()


def _get(url, data=None):
    h = {"Accept": "application/vnd.github+json", "User-Agent": "posts-check"}
    if TOKEN:
        h["Authorization"] = f"Bearer {TOKEN}"
    req = urllib.request.Request(url, data=json.dumps(data).encode() if data else None, headers=h)
    with urllib.request.urlopen(req, timeout=30) as r:
        nxt = re.search(r'<([^>]+)>; rel="next"', r.headers.get("Link", ""))
        return json.load(r), (nxt.group(1) if nxt else None)


def gh_api(path):
    return _get(f"{API}/{path}")[0]


def gh_pages(path, key=None):
    """REST list endpoint, all pages (key: the list field of a search response)."""
    out, url = [], f"{API}/{path}"
    while url:
        body, url = _get(url)
        out += body[key] if key else body
    return out


def graphql(query, **variables):
    if not TOKEN:
        return None  # GitHub's GraphQL API needs a token
    return _get(f"{API}/graphql", {"query": query, "variables": variables})[0]


def ts(s):
    return dt.datetime.fromisoformat(s.replace("Z", "+00:00"))


def classify(me, author, is_open, events, since, closed_at, closed_by):
    """events: list of (time, login, body), oldest first. Returns (bucket, why)."""
    events = [e for e in events if not BOTS.search(e[1] or "")]
    mine = [e for e in events if e[1] == me]
    last_mine = mine[-1][0] if mine else None
    after = [e for e in events if e[1] != me and (last_mine is None or e[0] > last_mine)]
    recent_others = [e for e in events if e[1] != me and e[0] >= since]
    closed_recent = closed_at and closed_at >= since
    why = []
    if after and is_open:
        last = after[-1]
        mention = any(f"@{me}".lower() in (b or "").lower() for _, _, b in after)
        question = "?" in (last[2] or "")
        if mention or question or author == me:
            if last[0] < since:
                return "WAITING", [f"{last[1]} replied {last[0]:%m-%d}, still unanswered"]
            why.append(f"{last[1]} replied {last[0]:%m-%d}"
                       + (" and mentioned you" if mention else "")
                       + (", asks a question" if question and not mention else ""))
            return "NEEDS YOU", why
    if after and not is_open and closed_recent and any(f"@{me}".lower() in (b or "").lower() for _, _, b in after):
        why.append("mentioned you before closing (no reply from you)")
    if recent_others:
        who = sorted({e[1] for e in recent_others})
        why.insert(0, f"{len(recent_others)} new from {', '.join(who)}")
    if closed_recent:
        why.append(f"closed {closed_at:%m-%d}" + (f" by {closed_by}" if closed_by else ""))
    return ("FOLLOWED UP" if why else "QUIET"), why


def github(me, since, lookback):
    q = f"involves:{me} -user:{me} updated:>={lookback:%Y-%m-%d}"
    items = gh_pages(f"search/issues?per_page=100&q={urllib.parse.quote(q)}", key="items")
    rows = []
    for it in items:
        repo = it["repository_url"].split("/repos/")[1]
        n = it["number"]
        is_pr = "pull_request" in it
        events = [(ts(c["created_at"]), c["user"]["login"], c["body"])
                  for c in gh_pages(f"repos/{repo}/issues/{n}/comments?per_page=100")]
        if is_pr:
            events += [(ts(r["submitted_at"]), r["user"]["login"], r.get("body") or "")
                       for r in gh_pages(f"repos/{repo}/pulls/{n}/reviews?per_page=100")
                       if r.get("submitted_at")]
            events += [(ts(c["created_at"]), c["user"]["login"], c["body"])
                       for c in gh_pages(f"repos/{repo}/pulls/{n}/comments?per_page=100")]
        events.append((ts(it["created_at"]), it["user"]["login"], it.get("body") or ""))
        events.sort(key=lambda e: e[0])
        closed_at = ts(it["closed_at"]) if it.get("closed_at") else None
        closed_by = None
        if closed_at and closed_at >= since:
            closed_by = (gh_api(f"repos/{repo}/issues/{n}").get("closed_by") or {}).get("login")
        state = it["state"]
        if is_pr and it["pull_request"].get("merged_at"):
            state = "merged"
        bucket, why = classify(me, it["user"]["login"], it["state"] == "open",
                               events, since, closed_at, closed_by)
        rows.append(dict(bucket=bucket, where=f"{repo}#{n}", kind="PR" if is_pr else "issue",
                         state=state, title=it["title"], url=it["html_url"], why=why,
                         updated=it["updated_at"][:10]))
    # Discussions are not in search/issues.
    dq = """query($q:String!){search(query:$q,type:DISCUSSION,first:50){nodes{... on Discussion{
      title url closed repository{nameWithOwner} number createdAt author{login} body
      comments(last:50){nodes{createdAt author{login} body replies(last:20){nodes{createdAt author{login} body}}}}}}}}"""
    d = graphql(dq, q=f"involves:{me} -user:{me} updated:>={lookback:%Y-%m-%d}")
    if d is None:
        print("(no GitHub token: discussions skipped)", file=sys.stderr)
    for node in (d or {"data": {"search": {"nodes": []}}})["data"]["search"]["nodes"]:
        if not node:
            continue
        ev = [(ts(node["createdAt"]), (node["author"] or {}).get("login"), node["body"])]
        for c in node["comments"]["nodes"]:
            ev.append((ts(c["createdAt"]), (c["author"] or {}).get("login"), c["body"]))
            ev += [(ts(r["createdAt"]), (r["author"] or {}).get("login"), r["body"]) for r in c["replies"]["nodes"]]
        ev.sort(key=lambda e: e[0])
        bucket, why = classify(me, ev[0][1], not node["closed"], ev, since, None, None)
        rows.append(dict(bucket=bucket, where=f"{node['repository']['nameWithOwner']}#{node['number']}",
                         kind="discussion", state="closed" if node["closed"] else "open",
                         title=node["title"], url=node["url"], why=why, updated=ev[-1][0].strftime("%Y-%m-%d")))
    return rows


def forum(user, since):
    def get(path):
        req = urllib.request.Request(FORUM + path, headers={"User-Agent": "posts-check", "Accept": "application/json"})
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.load(r)
    # The user's profile is hidden, but search by user still works.
    topics = {}
    for page in (1, 2):
        res = get(f"/search.json?page={page}&q={urllib.parse.quote(f'@{user} order:latest')}")
        for t in res.get("topics", []):
            topics[t["id"]] = t
        if not res.get("grouped_search_result", {}).get("more_full_page_results"):
            break
    rows = []
    for tid, t in topics.items():
        if ts(t["last_posted_at"]) < since - dt.timedelta(days=180):
            continue
        posts = get(f"/t/{tid}/posts.json?post_ids[]=0").get("post_stream", {}).get("posts") or []
        full = get(f"/t/{tid}.json")
        stream = full["post_stream"]["stream"]
        if len(stream) > len(full["post_stream"]["posts"]):
            tail = "&".join(f"post_ids[]={p}" for p in stream[-20:])
            posts = get(f"/t/{tid}/posts.json?{tail}")["post_stream"]["posts"]
        else:
            posts = full["post_stream"]["posts"]
        ev = [(ts(p["created_at"]), p["username"], p.get("cooked", "")) for p in posts]
        author = full["details"]["created_by"]["username"]
        bucket, why = classify(user, author, not full.get("closed"), ev, since, None, None)
        rows.append(dict(bucket=bucket, where=f"HA forum t/{tid}", kind="forum",
                         state="closed" if full.get("closed") else "open", title=t["title"],
                         url=f"{FORUM}/t/{t['slug']}/{tid}", why=why, updated=t["last_posted_at"][:10]))
    return rows


def ha_notify(service, rows, days):
    import pathlib
    import yaml  # PyYAML, only needed for the SOPS fallback
    url, token = os.environ.get("HASS_URL"), os.environ.get("HASS_TOKEN")
    if not (url and token):
        cred = pathlib.Path.home() / "kubernetes-lab/scripts/home-assistant/credentials.sops.yaml"
        data = yaml.safe_load(subprocess.run(["sops", "-d", str(cred)], check=True,
                                             capture_output=True, text=True).stdout)["stringData"]
        url, token = data["HASS_URL"], data["HASS_TOKEN"]
    need = [r for r in rows if r["bucket"] == "NEEDS YOU"]
    fup = [r for r in rows if r["bucket"] == "FOLLOWED UP"]
    if not (need or fup):
        print("(nothing new: no notification sent)")
        return
    lines = [f"Reply? {r['where']}: {r['why'][0]}" for r in need]
    lines += [f"{r['where']}: {'; '.join(r['why'])}" for r in fup]
    first = (need or fup)[0]["url"]
    body = {"title": f"Posts: {len(need)} need you, {len(fup)} followed up",
            "message": "\n".join(lines)[:900],
            "data": {"url": first, "clickAction": first}}
    req = urllib.request.Request(f"{url.rstrip('/')}/api/services/notify/{service.removeprefix('notify.')}",
                                 data=json.dumps(body).encode(), method="POST",
                                 headers={"Authorization": f"Bearer {token}",
                                          "Content-Type": "application/json"})
    urllib.request.urlopen(req, timeout=30).read()
    print(f"(notification sent to notify.{service.removeprefix('notify.')})")


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--days", type=int, default=7, help="window for 'new' activity (default 7)")
    ap.add_argument("--lookback", type=int, default=365, help="threads updated within N days (default 365)")
    ap.add_argument("--user", help="GitHub login (default: gh's)")
    ap.add_argument("--forum-user", help="HA forum username (default: same)")
    ap.add_argument("--no-forum", action="store_true")
    ap.add_argument("--all", action="store_true", help="also list QUIET threads")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--notify", metavar="SERVICE",
                    help="HA notify service for a push when something needs you or was followed up")
    a = ap.parse_args()
    if not a.user and not TOKEN:
        ap.error("no GitHub token (GH_TOKEN, GITHUB_TOKEN or gh): pass --user")
    me = a.user or gh_api("user")["login"]
    now = dt.datetime.now(dt.timezone.utc)
    since = now - dt.timedelta(days=a.days)
    rows = github(me, since, now - dt.timedelta(days=a.lookback))
    if not a.no_forum:
        try:
            rows += forum(a.forum_user or me, since)
        except Exception as e:  # forum is best-effort
            print(f"(forum check failed: {e})", file=sys.stderr)
    order = {"NEEDS YOU": 0, "WAITING": 1, "FOLLOWED UP": 2, "QUIET": 3}
    rows.sort(key=lambda r: (order[r["bucket"]], r["updated"]), reverse=False)
    if a.json:
        print(json.dumps(rows, indent=1))
    else:
        report(me, a, rows)
    if a.notify:
        ha_notify(a.notify, rows, a.days)


def report(me, a, rows):
    print(f"Posts check for {me}: last {a.days} day(s), {len(rows)} threads")
    for b in ("NEEDS YOU", "WAITING", "FOLLOWED UP", "QUIET"):
        sel = [r for r in rows if r["bucket"] == b]
        if b == "QUIET" and not a.all:
            print(f"\nQUIET: {len(sel)} thread(s) (--all to list)")
            continue
        if b == "WAITING":
            print(f"\nWAITING ON YOU (older): {len(sel)}")
            for r in sorted(sel, key=lambda r: r["updated"], reverse=True):
                print(f"  {r['where']}: {r['why'][0]}  {r['url']}")
            continue
        print(f"\n{b}: {len(sel)}")
        for r in sorted(sel, key=lambda r: r["updated"], reverse=True):
            print(f"  [{r['state']}] {r['where']} ({r['kind']}) {r['title'][:80]}")
            for w in r["why"]:
                print(f"      - {w}")
            print(f"      {r['url']}")


if __name__ == "__main__":
    main()
