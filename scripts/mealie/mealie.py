#!/usr/bin/env python3
"""mealie.py — recipes, meal plans and shopping lists on the homelab Mealie.

Talks to the Mealie REST API (https://mealie.lab.mainertoo.com) with a personal
API token. Its main job is `apply`: take one YAML file holding recipes (with
ingredients, steps and per-serving macros) plus a dated meal plan, and put both
into Mealie. Running it twice changes nothing the second time.

Auth follows the local-tooling pattern (env vars -> `sops -d` fallback), like
scripts/portainer/portainer.py:
    MEALIE_URL          (default https://mealie.lab.mainertoo.com)
    MEALIE_API_TOKEN    (else read from scripts/mealie/credentials.sops.yaml)
The token is a personal one (Profile -> API Tokens). Never print it.

Writes are DRY-RUN unless --yes is passed.

Examples:
    mealie.py whoami
    mealie.py recipes --search chicken
    mealie.py recipe chicken-burrito-bowl
    mealie.py units
    mealie.py foods --search "greek yogurt"
    mealie.py check plan.yaml                 # validate file, show macros per day
    mealie.py apply plan.yaml                 # dry run
    mealie.py apply plan.yaml --yes
    mealie.py plan --from 2026-12-21 --to 2026-12-27
    mealie.py shopping-add --from 2026-12-21 --to 2026-12-27 --yes
    mealie.py plan-clear --from 2026-12-21 --to 2026-12-27 --yes
    mealie.py recipe-rm chicken-burrito-bowl --yes
    mealie.py image chicken-burrito-bowl ./bowl.jpg --yes

The plan file format is described in scripts/mealie/SKILL.md.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

import yaml

HERE = Path(__file__).resolve().parent
CREDS = HERE / "credentials.sops.yaml"
DEFAULT_URL = "https://mealie.lab.mainertoo.com"
ENTRY_TYPES = ("breakfast", "lunch", "dinner", "side", "snack", "drink", "dessert")
DEFAULT_LIST = "Shopping list"   # the wall's Grocery tab: one-off items only
MEALPLAN_LIST = "Meal Plan"      # planned recipes' ingredients go here, never to Grocery

# Plan-file macro name -> Mealie nutrition field. Values are PER SERVING:
# calories in kcal, sodium and cholesterol in mg, everything else in grams.
NUTRITION = {
    "calories": "calories",
    "protein": "proteinContent",
    "carbs": "carbohydrateContent",
    "fat": "fatContent",
    "fiber": "fiberContent",
    "sugar": "sugarContent",
    "sodium": "sodiumContent",
    "saturated_fat": "saturatedFatContent",
    "unsaturated_fat": "unsaturatedFatContent",
    "trans_fat": "transFatContent",
    "cholesterol": "cholesterolContent",
}
MACROS = ("calories", "protein", "carbs", "fat", "fiber")
RECIPE_KEYS = {"name", "description", "servings", "yield", "prep_time", "cook_time",
               "total_time", "categories", "tags", "ingredients", "steps",
               "nutrition", "notes", "source_url"}
INGREDIENT_KEYS = {"qty", "unit", "food", "note", "section"}
PLAN_KEYS = {"date", "type", "recipe", "scale", "title", "text"}


def die(msg: str):
    sys.exit(f"error: {msg}")


def load_creds() -> tuple[str, str]:
    """Return (base_url, token) from env, falling back to the SOPS secret."""
    url = os.environ.get("MEALIE_URL")
    tok = os.environ.get("MEALIE_API_TOKEN")
    if not tok and CREDS.exists():
        try:
            out = subprocess.run(["sops", "-d", str(CREDS)],
                                 capture_output=True, text=True, check=True).stdout
        except FileNotFoundError:
            die("`sops` not on PATH — install it or set MEALIE_API_TOKEN.")
        except subprocess.CalledProcessError as e:
            die(f"sops -d failed: {e.stderr.strip()}")
        sd = (yaml.safe_load(out) or {}).get("stringData", {})
        url = url or sd.get("MEALIE_URL")
        tok = tok or sd.get("MEALIE_API_TOKEN")
    if not tok:
        die("no MEALIE_API_TOKEN (set env or fill scripts/mealie/credentials.sops.yaml"
            " — see scripts/mealie/README.md).")
    return (url or DEFAULT_URL).rstrip("/"), tok


class Mealie:
    def __init__(self, base_url: str, token: str):
        self.base = base_url
        self.token = token
        self._units = None
        self._foods = None
        self._organizers: dict[str, dict] = {}

    def req(self, method: str, path: str, body=None, params: dict | None = None):
        url = f"{self.base}/api/{path.lstrip('/')}"
        if params:
            url += "?" + urllib.parse.urlencode(params)
        data = json.dumps(body).encode() if body is not None else None
        r = urllib.request.Request(url, data=data, method=method, headers={
            "Authorization": f"Bearer {self.token}",
            "Content-Type": "application/json", "Accept": "application/json"})
        try:
            with urllib.request.urlopen(r, timeout=60) as resp:
                raw = resp.read()
        except urllib.error.HTTPError as e:
            detail = e.read().decode(errors="replace")[:600]
            die(f"{method} {path} -> HTTP {e.code}: {detail}")
        except urllib.error.URLError as e:
            die(f"cannot reach {self.base}: {e.reason}")
        return json.loads(raw) if raw else None

    def upload_image(self, slug: str, path: Path):
        """PUT a local image file as the recipe's picture (multipart form)."""
        ext = path.suffix.lstrip(".").lower()
        boundary = uuid.uuid4().hex
        body = b"".join([
            f'--{boundary}\r\nContent-Disposition: form-data; name="extension"\r\n\r\n'
            f'{ext}\r\n'.encode(),
            f'--{boundary}\r\nContent-Disposition: form-data; name="image"; '
            f'filename="image.{ext}"\r\nContent-Type: application/octet-stream\r\n\r\n'.encode(),
            path.read_bytes(), f"\r\n--{boundary}--\r\n".encode()])
        r = urllib.request.Request(
            f"{self.base}/api/recipes/{slug}/image", data=body, method="PUT", headers={
                "Authorization": f"Bearer {self.token}",
                "Content-Type": f"multipart/form-data; boundary={boundary}"})
        try:
            with urllib.request.urlopen(r, timeout=120) as resp:
                return json.loads(resp.read() or b"null")
        except urllib.error.HTTPError as e:
            die(f"PUT recipes/{slug}/image -> HTTP {e.code}: "
                f"{e.read().decode(errors='replace')[:600]}")

    def all(self, path: str, **params) -> list[dict]:
        return self.req("GET", path, params={"perPage": -1, **params})["items"]

    # ---- catalogues ------------------------------------------------------
    @staticmethod
    def _index(items: list[dict], extra: tuple[str, ...]) -> dict[str, dict]:
        idx: dict[str, dict] = {}
        for it in items:  # exact names win over plurals and aliases
            idx.setdefault(it["name"].strip().lower(), it)
        for it in items:
            for k in extra:
                if it.get(k):
                    idx.setdefault(it[k].strip().lower(), it)
            for a in it.get("aliases") or []:
                if a.get("name"):
                    idx.setdefault(a["name"].strip().lower(), it)
        return idx

    @property
    def units(self) -> dict[str, dict]:
        if self._units is None:
            self._units = self._index(self.all("units"),
                                      ("pluralName", "abbreviation", "pluralAbbreviation"))
        return self._units

    @property
    def foods(self) -> dict[str, dict]:
        if self._foods is None:
            self._foods = self._index(self.all("foods"), ("pluralName",))
        return self._foods

    def organizer(self, kind: str, name: str, create: bool) -> dict | None:
        """kind = 'categories' or 'tags'. Returns {id,name,slug}, creating if asked."""
        if kind not in self._organizers:
            self._organizers[kind] = {o["name"].lower(): o
                                      for o in self.all(f"organizers/{kind}")}
        o = self._organizers[kind].get(name.lower())
        if o is None and create:
            o = self.req("POST", f"organizers/{kind}", {"name": name})
            self._organizers[kind][name.lower()] = o
        return {k: o[k] for k in ("id", "name", "slug")} if o else None

    # ---- recipes ---------------------------------------------------------
    def find_recipe(self, ref: str) -> dict | None:
        """Find a recipe summary by exact slug or exact name (case-insensitive)."""
        want = ref.strip().lower()
        for r in self.all("recipes", search=ref):
            if r["slug"] == want or r["name"].strip().lower() == want:
                return r
        return None

    def shopping_list(self, name: str) -> dict:
        for sl in self.all("households/shopping/lists"):
            if sl["name"].lower() == name.lower():
                return sl
        die(f"no shopping list named {name!r}")


# ---- plan file -----------------------------------------------------------
def num(v) -> str:
    """Mealie stores nutrition as strings; drop a pointless trailing .0."""
    f = float(v)
    return str(int(f)) if f == int(f) else str(round(f, 1))


def load_plan(path: str) -> dict:
    try:
        doc = yaml.safe_load(Path(path).read_text()) or {}
    except (OSError, yaml.YAMLError) as e:
        die(f"cannot read {path}: {e}")
    if not isinstance(doc, dict):
        die(f"{path}: top level must be a mapping with `recipes:` and/or `plan:`")
    errs: list[str] = []
    recipes = doc.get("recipes") or []
    plan = doc.get("plan") or []
    names = set()
    for i, r in enumerate(recipes):
        tag = f"recipes[{i}] {r.get('name', '?')!r}"
        if not r.get("name"):
            errs.append(f"{tag}: missing name")
        if (r.get("name") or "").lower() in names:
            errs.append(f"{tag}: duplicate recipe name")
        names.add((r.get("name") or "").lower())
        for k in set(r) - RECIPE_KEYS:
            errs.append(f"{tag}: unknown key {k!r}")
        if not r.get("servings"):
            errs.append(f"{tag}: servings is required (macros are per serving)")
        for k in (r.get("nutrition") or {}):
            if k not in NUTRITION:
                errs.append(f"{tag}: unknown nutrition key {k!r} (use {', '.join(NUTRITION)})")
        for j, ing in enumerate(r.get("ingredients") or []):
            if isinstance(ing, str):
                continue
            for k in set(ing) - INGREDIENT_KEYS:
                errs.append(f"{tag}: ingredients[{j}] unknown key {k!r}")
            if not ing.get("food") and not ing.get("note"):
                errs.append(f"{tag}: ingredients[{j}] needs food or note")
    for i, e in enumerate(plan):
        tag = f"plan[{i}]"
        for k in set(e) - PLAN_KEYS:
            errs.append(f"{tag}: unknown key {k!r}")
        if isinstance(e.get("date"), dt.date):
            e["date"] = e["date"].isoformat()
        try:
            dt.date.fromisoformat(str(e.get("date")))
        except ValueError:
            errs.append(f"{tag}: date must be YYYY-MM-DD, got {e.get('date')!r}")
        if e.get("type") not in ENTRY_TYPES:
            errs.append(f"{tag}: type must be one of {', '.join(ENTRY_TYPES)}")
        if not e.get("recipe") and not e.get("title"):
            errs.append(f"{tag}: needs recipe or title")
    if errs:
        die("plan file problems:\n  " + "\n  ".join(errs))
    return {"recipes": recipes, "plan": plan}


def build_ingredients(m: Mealie, recipe: dict, create: bool, problems: list[str],
                      new_foods: set[str]) -> list[dict]:
    out = []
    for ing in recipe.get("ingredients") or []:
        if isinstance(ing, str):
            ing = {"note": ing}
        unit = food = None
        if ing.get("unit"):
            unit = m.units.get(str(ing["unit"]).strip().lower())
            if unit is None:
                problems.append(f"{recipe['name']}: unknown unit {ing['unit']!r} "
                                f"(run `mealie.py units`)")
        if ing.get("food"):
            key = str(ing["food"]).strip().lower()
            food = m.foods.get(key)
            if food is None:
                new_foods.add(key)
                if create:
                    food = m.req("POST", "foods", {"name": key})
                    m.foods[key] = food
        out.append({
            "quantity": ing.get("qty") or 0,
            "unit": unit, "food": food,
            "note": str(ing.get("note") or ""),
            "title": ing.get("section"),
            "referenceId": str(uuid.uuid4()),
        })
    return out


def recipe_patch(m: Mealie, r: dict, create: bool, problems: list[str],
                 new_foods: set[str]) -> dict:
    """Build the PATCH body for one plan-file recipe."""
    body = {
        "name": r["name"],
        "description": r.get("description") or "",
        "recipeServings": float(r["servings"]),
        "recipeYield": str(r.get("yield") or ""),
        "prepTime": r.get("prep_time"),
        "performTime": r.get("cook_time"),
        "totalTime": r.get("total_time"),
        "orgURL": r.get("source_url"),
        "recipeIngredient": build_ingredients(m, r, create, problems, new_foods),
        "recipeInstructions": [{"text": s, "title": "", "ingredientReferences": []}
                               if isinstance(s, str) else
                               {"text": s["text"], "title": s.get("title") or "",
                                "ingredientReferences": []}
                               for s in r.get("steps") or []],
        "nutrition": {NUTRITION[k]: num(v)
                      for k, v in (r.get("nutrition") or {}).items() if v is not None},
        "notes": [{"title": n.get("title") or "", "text": n.get("text") or ""}
                  if isinstance(n, dict) else {"title": "", "text": str(n)}
                  for n in r.get("notes") or []],
    }
    for kind, field in (("categories", "recipeCategory"), ("tags", "tags")):
        if r.get(kind) is not None:
            body[field] = [o for o in (m.organizer(kind, n, create) for n in r[kind]) if o]
    return body


def macro_line(nut: dict, scale: float = 1.0) -> str:
    parts = []
    for k, unit in (("calories", " kcal"), ("protein", "g P"), ("carbs", "g C"),
                    ("fat", "g F"), ("fiber", "g fiber")):
        v = nut.get(k)
        if v is not None:
            parts.append(f"{num(float(v) * scale)}{unit}")
    return " · ".join(parts) or "no macros"


def from_mealie_nutrition(n: dict | None) -> dict:
    out = {}
    for short, field in NUTRITION.items():
        v = (n or {}).get(field)
        try:
            if v not in (None, ""):
                out[short] = float(v)
        except ValueError:
            pass
    return out


def print_days(rows: list[tuple[str, str, str, float, dict]]):
    """rows = (date, type, label, scale, per-serving macros). Prints per-day totals."""
    order = {t: i for i, t in enumerate(ENTRY_TYPES)}
    by_day: dict[str, list] = {}
    for row in rows:
        by_day.setdefault(row[0], []).append(row)
    for day in sorted(by_day):
        d = dt.date.fromisoformat(day)
        print(f"\n{day} {d.strftime('%a')}")
        tot = dict.fromkeys(MACROS, 0.0)
        missing = False
        for _, typ, label, scale, nut in sorted(by_day[day], key=lambda x: order[x[1]]):
            sc = f" ×{num(scale)}" if scale != 1 else ""
            print(f"  {typ:<9} {label}{sc}  [{macro_line(nut)}]")
            if not nut:
                missing = True
            for k in MACROS:
                tot[k] += float(nut.get(k) or 0)
        print(f"  {'TOTAL':<9} {macro_line(tot)}  (one serving of each)"
              + ("  ⚠ some entries have no macros" if missing else ""))


# ---- commands ------------------------------------------------------------
def cmd_whoami(m: Mealie, a):
    u = m.req("GET", "users/self")
    about = m.req("GET", "app/about")
    print(f"{m.base}  Mealie {about['version']}")
    print(f"user {u['username']} · group {u['group']} · household {u['household']}"
          f" · admin {u['admin']}")


def cmd_recipes(m: Mealie, a):
    params = {"search": a.search} if a.search else {}
    rs = sorted(m.all("recipes", **params), key=lambda r: r["name"].lower())
    for r in rs:
        tags = ", ".join(t["name"] for t in r.get("tags") or [])
        print(f"{r['slug']:<45} {r['name']}" + (f"  [{tags}]" if tags else ""))
    print(f"{len(rs)} recipe(s)")


def cmd_recipe(m: Mealie, a):
    s = m.find_recipe(a.ref) or die(f"no recipe {a.ref!r}")
    r = m.req("GET", f"recipes/{s['slug']}")
    if a.json:
        print(json.dumps(r, indent=2))
        return
    print(f"{r['name']}  ({r['slug']})\n{m.base}/g/home/r/{r['slug']}")
    print(f"servings {num(r.get('recipeServings') or 0)} · prep {r.get('prepTime')}"
          f" · cook {r.get('performTime')} · total {r.get('totalTime')}")
    print(f"per serving: {macro_line(from_mealie_nutrition(r.get('nutrition')))}")
    print("\nIngredients")
    for i in r["recipeIngredient"]:
        print(f"  - {i.get('display') or i.get('note')}")
    print("\nSteps")
    for n, s in enumerate(r["recipeInstructions"], 1):
        print(f"  {n}. {s['text']}")


def cmd_units(m: Mealie, a):
    for u in sorted(m.all("units"), key=lambda u: u["name"]):
        print(f"{u['name']:<14} {u.get('abbreviation') or ''}")


def cmd_foods(m: Mealie, a):
    fs = m.all("foods", search=a.search)
    for f in fs[:a.limit]:
        print(f"{f['name']:<40} {(f.get('label') or {}).get('name', '')}")
    print(f"{len(fs)} match(es)" + (f", first {a.limit} shown" if len(fs) > a.limit else ""))


def cmd_check(m: Mealie, a):
    doc = load_plan(a.file)
    problems: list[str] = []
    new_foods: set[str] = set()
    for r in doc["recipes"]:
        recipe_patch(m, r, False, problems, new_foods)
    local = {r["name"].lower(): r for r in doc["recipes"]}
    rows = plan_rows(m, doc, local, problems)
    print(f"{len(doc['recipes'])} recipe(s), {len(doc['plan'])} plan entr(ies)")
    for r in doc["recipes"]:
        print(f"  {r['name']}: {num(r['servings'])} servings · "
              f"{macro_line(r.get('nutrition') or {})} per serving")
    print_days(rows)
    if new_foods:
        print(f"\nfoods not in Mealie yet (apply creates them): {', '.join(sorted(new_foods))}")
    if problems:
        die("problems:\n  " + "\n  ".join(problems))
    print("\nfile is valid")


def plan_rows(m: Mealie, doc: dict, local: dict, problems: list[str]) -> list:
    rows = []
    for e in doc["plan"]:
        nut, label = {}, e.get("title") or ""
        if e.get("recipe"):
            lr = local.get(str(e["recipe"]).lower())
            if lr:
                nut, label = dict(lr.get("nutrition") or {}), lr["name"]
            else:
                s = m.find_recipe(str(e["recipe"]))
                if s is None:
                    problems.append(f"plan {e['date']} {e['type']}: recipe "
                                    f"{e['recipe']!r} is neither in the file nor in Mealie")
                    label = f"{e['recipe']} (MISSING)"
                else:
                    full = m.req("GET", f"recipes/{s['slug']}")
                    nut, label = from_mealie_nutrition(full.get("nutrition")), s["name"]
        scale = float(e.get("scale") or 1)
        rows.append((str(e["date"]), e["type"], label, scale,
                     {k: v * scale for k, v in nut.items() if v is not None}))
    return rows


def cmd_apply(m: Mealie, a):
    doc = load_plan(a.file)
    problems: list[str] = []
    new_foods: set[str] = set()
    local = {r["name"].lower(): r for r in doc["recipes"]}
    ids: dict[str, str] = {}

    # Validate everything before the first write.
    for r in doc["recipes"]:
        recipe_patch(m, r, False, problems, new_foods)
    plan_rows(m, doc, local, problems)
    if problems:
        die("nothing written; problems:\n  " + "\n  ".join(problems))
    if new_foods:
        print(f"new foods: {', '.join(sorted(new_foods))}")

    for r in doc["recipes"]:
        existing = m.find_recipe(r["name"])
        verb = "update" if existing else "create"
        print(f"{verb} recipe: {r['name']}  [{macro_line(r.get('nutrition') or {})}]")
        if not a.yes:
            if existing:
                ids[r["name"].lower()] = existing["id"]
            continue
        slug = existing["slug"] if existing else m.req("POST", "recipes", {"name": r["name"]})
        body = recipe_patch(m, r, True, [], set())
        if not existing:
            body["settings"] = {"public": False, "showNutrition": True, "showAssets": False,
                                "landscapeView": False, "disableComments": False,
                                "locked": False}
        out = m.req("PATCH", f"recipes/{slug}", body)
        ids[r["name"].lower()] = out["id"]

    if doc["plan"]:
        dates = sorted(str(e["date"]) for e in doc["plan"])
        current = m.all("households/mealplans", start_date=dates[0], end_date=dates[-1])
        if a.replace:
            wanted_days = set(dates)
            for c in current:
                if c["date"] in wanted_days:
                    print(f"remove existing: {c['date']} {c['entryType']} "
                          f"{(c.get('recipe') or {}).get('name') or c.get('title')}")
                    if a.yes:
                        m.req("DELETE", f"households/mealplans/{c['id']}")
            current = [c for c in current if c["date"] not in wanted_days]
        have = {(c["date"], c["entryType"], c.get("recipeId") or c.get("title") or "")
                for c in current}
        for e in doc["plan"]:
            rid, label = None, e.get("title") or ""
            if e.get("recipe"):
                key = str(e["recipe"]).lower()
                label = local[key]["name"] if key in local else str(e["recipe"])
                rid = ids.get(key)
                if rid is None and key not in local:
                    rid = m.find_recipe(str(e["recipe"]))["id"]
            if (str(e["date"]), e["type"], rid or label) in have:
                print(f"plan keep: {e['date']} {e['type']} {label}")
                continue
            print(f"plan add:  {e['date']} {e['type']} {label}")
            if a.yes:
                m.req("POST", "households/mealplans", {
                    "date": str(e["date"]), "entryType": e["type"],
                    "title": "" if rid else label, "text": e.get("text") or "",
                    "recipeId": rid, "recipeScale": float(e.get("scale") or 1)})
    print("\napplied" if a.yes else "\nDRY RUN — nothing written; re-run with --yes")


def date_range(a) -> tuple[str, str]:
    start = a.start or dt.date.today().isoformat()
    end = a.end or (dt.date.fromisoformat(start) + dt.timedelta(days=6)).isoformat()
    return start, end


def cmd_plan(m: Mealie, a):
    start, end = date_range(a)
    rows, cache = [], {}
    for c in m.all("households/mealplans", start_date=start, end_date=end):
        nut, label = {}, c.get("title") or ""
        rec = c.get("recipe")
        if rec:
            if rec["slug"] not in cache:
                cache[rec["slug"]] = from_mealie_nutrition(
                    m.req("GET", f"recipes/{rec['slug']}").get("nutrition"))
            scale = float(c.get("recipeScale") or 1)
            nut = {k: v * scale for k, v in cache[rec["slug"]].items()}
            label = rec["name"]
        rows.append((c["date"], c["entryType"], label, float(c.get("recipeScale") or 1), nut))
    print(f"meal plan {start} → {end}: {len(rows)} entr(ies)")
    print_days(rows)


def cmd_plan_clear(m: Mealie, a):
    if not (a.start and a.end):
        die("plan-clear needs both --from and --to")
    cur = m.all("households/mealplans", start_date=a.start, end_date=a.end)
    for c in cur:
        print(f"remove: {c['date']} {c['entryType']} "
              f"{(c.get('recipe') or {}).get('name') or c.get('title')}")
        if a.yes:
            m.req("DELETE", f"households/mealplans/{c['id']}")
    print(f"\n{len(cur)} entr(ies) removed" if a.yes
          else f"\nDRY RUN — {len(cur)} entr(ies) would be removed; re-run with --yes")


def cmd_shopping_add(m: Mealie, a):
    start, end = date_range(a)
    sl = m.shopping_list(a.list)
    scale_by_recipe: dict[str, float] = {}
    names: dict[str, str] = {}
    for c in m.all("households/mealplans", start_date=start, end_date=end):
        if c.get("recipe"):
            rid = c["recipe"]["id"]
            scale_by_recipe[rid] = scale_by_recipe.get(rid, 0) + float(c.get("recipeScale") or 1)
            names[rid] = c["recipe"]["name"]
    if not scale_by_recipe:
        die(f"no recipes planned between {start} and {end}")
    for rid, sc in scale_by_recipe.items():
        print(f"add to {sl['name']!r}: {names[rid]} ×{num(sc)}")
    if a.yes:
        m.req("POST", f"households/shopping/lists/{sl['id']}/recipe",
              [{"recipeId": rid, "recipeIncrementQuantity": sc}
               for rid, sc in scale_by_recipe.items()])
        print("\nadded")
    else:
        print("\nDRY RUN — nothing written; re-run with --yes")


def cmd_shopping(m: Mealie, a):
    sl = m.req("GET", f"households/shopping/lists/{m.shopping_list(a.list)['id']}")
    items = sl.get("listItems") or []
    for it in sorted(items, key=lambda i: (i.get("checked"), i.get("display") or "")):
        print(f"  [{'x' if it.get('checked') else ' '}] {it.get('display') or it.get('note')}")
    print(f"{len(items)} item(s) on {sl['name']!r}")


def cmd_image(m: Mealie, a):
    s = m.find_recipe(a.ref) or die(f"no recipe {a.ref!r}")
    f = Path(a.file).expanduser()
    if not f.is_file():
        die(f"no such file: {f}")
    if f.suffix.lower() not in (".jpg", ".jpeg", ".png", ".webp"):
        die("image must be .jpg, .jpeg, .png or .webp")
    had = " (replaces the current picture)" if s.get("image") else ""
    print(f"set picture of {s['name']}: {f.name}, {f.stat().st_size // 1024} KB{had}")
    if not a.yes:
        print("DRY RUN — re-run with --yes")
        return
    m.upload_image(s["slug"], f)
    print(f"uploaded: {m.base}/api/media/recipes/{s['id']}/images/min-original.webp")


def cmd_recipe_rm(m: Mealie, a):
    s = m.find_recipe(a.ref) or die(f"no recipe {a.ref!r}")
    print(f"delete recipe: {s['name']} ({s['slug']}) — also removes it from meal plans")
    if a.yes:
        m.req("DELETE", f"recipes/{s['slug']}")
        print("deleted")
    else:
        print("DRY RUN — re-run with --yes")


def main():
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0],
                                formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)

    def add(name, fn, help_):
        sp = sub.add_parser(name, help=help_)
        sp.set_defaults(fn=fn)
        return sp

    def write(sp):
        sp.add_argument("--yes", action="store_true", help="actually write (default: dry run)")

    def dates(sp):
        sp.add_argument("--from", dest="start", help="YYYY-MM-DD (default today)")
        sp.add_argument("--to", dest="end", help="YYYY-MM-DD (default from + 6 days)")

    add("whoami", cmd_whoami, "check the token and show the user")
    sp = add("recipes", cmd_recipes, "list recipes")
    sp.add_argument("--search")
    sp = add("recipe", cmd_recipe, "show one recipe (slug or exact name)")
    sp.add_argument("ref")
    sp.add_argument("--json", action="store_true")
    add("units", cmd_units, "list the units ingredients may use")
    sp = add("foods", cmd_foods, "search the food catalogue")
    sp.add_argument("--search", required=True)
    sp.add_argument("--limit", type=int, default=30)
    sp = add("check", cmd_check, "validate a plan file and show macros per day (no writes)")
    sp.add_argument("file")
    sp = add("apply", cmd_apply, "create/update the file's recipes and add its meal plan")
    sp.add_argument("file")
    sp.add_argument("--replace", action="store_true",
                    help="first remove every existing plan entry on the file's dates")
    write(sp)
    sp = add("plan", cmd_plan, "show the meal plan with macros per day")
    dates(sp)
    sp = add("plan-clear", cmd_plan_clear, "remove all plan entries in a date range")
    dates(sp)
    write(sp)
    sp = add("shopping", cmd_shopping, "show a shopping list")
    sp.add_argument("--list", default=DEFAULT_LIST)
    sp = add("shopping-add", cmd_shopping_add,
             "add the ingredients of the planned recipes to the Meal Plan list")
    dates(sp)
    sp.add_argument("--list", default=MEALPLAN_LIST)
    write(sp)
    sp = add("image", cmd_image, "set a recipe's picture from a local image file")
    sp.add_argument("ref")
    sp.add_argument("file")
    write(sp)
    sp = add("recipe-rm", cmd_recipe_rm, "delete a recipe")
    sp.add_argument("ref")
    write(sp)

    a = p.parse_args()
    a.fn(Mealie(*load_creds()), a)


if __name__ == "__main__":
    main()
