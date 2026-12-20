# scripts/mealie

`mealie.py` — recipes, meal plans and shopping lists on the homelab **Mealie**
(`https://mealie.lab.mainertoo.com`). It takes one YAML file with recipes
(ingredients, steps, per-serving macros) and a dated meal plan and puts both
into Mealie. It is also the Claude Code skill `mealie` (`SKILL.md`), symlinked
into `~/.claude/skills`:

```bash
ln -s ~/kubernetes-lab/scripts/mealie ~/.claude/skills/mealie
```

Pure stdlib + `pyyaml`. No other deps.

## Auth

Reads, in order:
1. `MEALIE_URL` / `MEALIE_API_TOKEN` from the environment, else
2. `sops -d scripts/mealie/credentials.sops.yaml` (values under `stringData:`,
   encrypted by the `^scripts/.+\.sops\.ya?ml$` rule in `.sops.yaml`).

The token is never printed.

### Creating or rotating the token

1. In Mealie: avatar (top right) → **Profile** → **API Tokens**
   (`/user/profile/api-tokens`) → name it `claude-mealie-skill` → **Generate**.
   Copy it; it is shown once.
2. `sops scripts/mealie/credentials.sops.yaml`, replace `MEALIE_API_TOKEN`, save.
3. `grep MEALIE_API_TOKEN scripts/mealie/credentials.sops.yaml` must show `ENC[...]`.
4. `scripts/mealie/mealie.py whoami` confirms it works. Delete the old token in
   the same Mealie page.

The token acts as the user who made it. Home Assistant's Mealie integration has
its own separate token.

## Use

```bash
scripts/mealie/mealie.py check plan.yaml          # validate, macros per day
scripts/mealie/mealie.py apply plan.yaml          # dry run
scripts/mealie/mealie.py apply plan.yaml --yes
scripts/mealie/mealie.py plan --from 2026-12-21 --to 2026-12-27
scripts/mealie/mealie.py shopping-add --from 2026-12-21 --to 2026-12-27 --yes
scripts/mealie/mealie.py image chicken-fajita-rice-bowls ./bowl.jpg --yes
```

Every write is a dry run unless `--yes` is passed. The plan file format, all
commands and the things to watch for are in [`SKILL.md`](SKILL.md).
