---
name: mealie
description: Plan meals and put them into the homelab Mealie (mealie.lab.mainertoo.com) — design a meal plan to calorie/macro targets, write the recipes (ingredients, steps, per-serving macros), add the dated meal-plan entries, and push the ingredients to the Mealie shopping list. Also list/show/delete recipes and show the current plan with macro totals per day. Use whenever the user asks for a meal plan, "plan next week's dinners", "add this recipe to Mealie", macros for the week, or a grocery list from the plan. Wraps scripts/mealie/mealie.py in the kubernetes-lab repo; handles API-token auth from a SOPS secret automatically.
---

# Mealie

A helper CLI (`mealie.py`, in `scripts/mealie/` of the kubernetes-lab repo) for the
homelab **Mealie** (`https://mealie.lab.mainertoo.com`, group `Home`, household
`Family`). Mealie owns recipes, the meal plan and the shopping list; Home
Assistant shows the plan on the family wall and voice adds to the list
"Shopping list".

**Two lists, kept apart (owner, 2026-12-28):** "Shopping list" is the wall's
**Grocery** tab, the default one, and holds only one-off items added by hand,
by voice or from the wall. Ingredients of planned recipes go to the **"Meal
Plan"** list (the wall's Meal Plan tab; the wall's Meals page sends there too).
`shopping-add` defaults to "Meal Plan"; never add recipe ingredients to
"Shopping list".

## Auth
Uses `MEALIE_URL` / `MEALIE_API_TOKEN` from the environment, else
`sops -d scripts/mealie/credentials.sops.yaml` (a personal API token, header
`Authorization: Bearer`). Never print the token. If it is missing, point the
user at `scripts/mealie/README.md`.

## Workflow for a meal plan
1. **Get the brief** if it was not given: dates, which meals (dinner only, or
   breakfast/lunch/snacks too), how many people eat, daily calorie and protein
   targets (per person), dislikes/allergies, cooking time on weeknights, and
   whether leftovers should cover lunches. Ask only for what is missing.
2. **Look at what exists**: `mealie.py recipes` and `mealie.py plan --from … --to …`.
   Reuse recipes already in Mealie by name instead of writing duplicates.
3. **Write the plan file** (format below) outside the public repo:
   `~/mealie-plans/<start-date>.yaml`.
4. **Work out the macros from the ingredients**, per serving: sum each
   ingredient's calories/protein/carbs/fat/fiber for the whole recipe, divide by
   `servings`. They are estimates from standard food data; say so. Never invent
   a round number to hit a target — change the recipe or the portion instead.
5. `mealie.py check FILE` — validates the file and prints macros per day. Compare
   the day totals with the targets and adjust until they fit.
6. Show the user the plan and day totals, get their OK, then
   `mealie.py apply FILE --yes`.
7. If they want the groceries: `mealie.py shopping-add --from … --to … --yes` (goes to the Meal Plan list).
8. Give each new recipe a picture (see "Recipe pictures").

## Plan file
```yaml
recipes:
  - name: Chicken Burrito Bowl          # identity: same name = update, not duplicate
    description: One-pan weeknight bowl.
    servings: 4                         # required; macros are per serving
    prep_time: 15 minutes
    cook_time: 25 minutes
    total_time: 40 minutes
    categories: [Dinner]                # created if missing
    tags: [high-protein, meal-prep]     # created if missing
    source_url: https://example.com/x   # optional
    ingredients:
      - {qty: 600, unit: g, food: chicken breast, note: diced}
      - {qty: 1, unit: can, food: black beans, note: drained, section: Bowl}
      - salt and pepper to taste        # plain string = free-text line
    steps:
      - Cook the rice.
      - {title: Chicken, text: Sear the chicken 6 minutes.}
    nutrition: {calories: 520, protein: 45, carbs: 50, fat: 14, fiber: 6}
    notes:
      - {title: Storage, text: Keeps 4 days in the fridge.}
plan:
  - {date: 2026-12-21, type: dinner, recipe: Chicken Burrito Bowl}
  - {date: 2026-12-22, type: lunch, recipe: Chicken Burrito Bowl, scale: 0.5}
  - {date: 2026-12-22, type: dinner, title: Eating out}       # no recipe
```
- **`unit`** must be one Mealie knows (`mealie.py units`): name, plural or
  abbreviation — g, kg, ml, l, cup, tbsp, tsp, oz, lb, can, clove, pinch, … An
  unknown unit stops `apply` before anything is written. For countable things
  ("2 eggs") leave `unit` out.
- **`food`** is matched against Mealie's catalogue (about 2,700 foods; names,
  plurals, aliases). Use the plain singular name (`chicken breast`, `olive oil`)
  and check with `mealie.py foods --search …` when unsure: a matching food gets
  the right shopping-list aisle label. A food that does not exist is created,
  and `check` lists those first — fix typos there instead of creating junk.
  Preparation goes in `note`, not in the food name.
- **`nutrition`** keys: `calories` (kcal), `protein`, `carbs`, `fat`, `fiber`,
  `sugar`, `saturated_fat`, `unsaturated_fat`, `trans_fat` (grams), `sodium`,
  `cholesterol` (mg). All per serving.
- **`type`**: breakfast, lunch, dinner, side, snack, drink, dessert.
- **`recipe`** in `plan` is a recipe in the same file or one already in Mealie
  (name or slug). `scale` multiplies the recipe (and its macros in the totals).

## Commands
```
mealie.py whoami
mealie.py recipes [--search TEXT]
mealie.py recipe SLUG_OR_NAME [--json]
mealie.py units
mealie.py foods --search TEXT
mealie.py check FILE                         # no writes
mealie.py apply FILE [--replace] --yes
mealie.py plan [--from D] [--to D]           # default: today + 6 days
mealie.py plan-clear --from D --to D --yes
mealie.py shopping [--list NAME]
mealie.py shopping-add [--from D] [--to D] [--list NAME] --yes   # default list: Meal Plan
mealie.py image SLUG_OR_NAME FILE --yes       # .jpg/.jpeg/.png/.webp
mealie.py recipe-rm SLUG_OR_NAME --yes
```

## Recipe pictures
The family wall (HA `wall_themes`) shows the picture of the planned dinner, read
without a login from `/api/media/recipes/<recipe id>/images/min-original.webp`,
so give every planned recipe one: `mealie.py image SLUG FILE --yes`.
- A recipe written here has no photo of its own. Use a freely licensed stock
  photo (Wikimedia Commons search API; landscape, at least 1000 px wide), look
  at it before uploading, and download about 1280 px wide. Never take photos
  from recipe sites or blogs.
- Keep the files in `~/mealie-plans/images/<slug>.jpg` and put the credit
  (author, licence, source page) in the recipe's `notes` in the plan file, saying
  it is a stock photo and not the exact dish.
- `apply` never touches the picture; `image` replaces it.

## What `apply` does
- Validates the whole file first; on any problem nothing is written.
- Recipes are matched by exact name. A new one is created with nutrition shown;
  an existing one is **overwritten** by the file's fields (ingredients, steps,
  macros, times, notes; categories/tags only if the key is present). Hand edits
  made in the Mealie UI to those fields are lost, so read the recipe first
  (`recipe NAME`) before re-applying an old file.
- Plan entries already present (same date, type and recipe/title) are kept, so
  re-running is safe. Other entries on those days stay unless `--replace`, which
  first removes **every** existing entry on the file's dates.

## Safety
**Writes (apply / plan-clear / shopping-add / image / recipe-rm) are DRY-RUN unless
`--yes`.** Show the user the dry run and get their OK first.
- `shopping-add` is **not** idempotent: each run adds the quantities again, on
  the same list the family and the voice assistant use. Run it once per plan.
  Do not clear or delete items on that list unless asked.
- `recipe-rm` also removes the recipe from every meal-plan entry.
- The day totals count one serving of each entry (times `scale`) — per person,
  not per household.
- Macros shown in Mealie are whatever the file said; Mealie does not compute them.
