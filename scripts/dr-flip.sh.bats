#!/usr/bin/env bats
# BATS test suite for scripts/dr-flip.sh
#
# Run via: bats scripts/dr-flip.sh.bats   (or: npx --yes bats scripts/dr-flip.sh.bats)
# Requires: bats-core, yq (mikefarah), git, bash 3.2+
#
# Every test runs against a throwaway copy of the script, the cnpg-cluster
# components and all db-cnpg.yaml overlays, in its own git repository under
# $BATS_TEST_TMPDIR. The real working tree is never modified. (The earlier
# suite edited the working tree and restored only six of the twelve files.)
#
# Expectations are computed from the overlays as they are, so a lineage bump
# in production does not break the suite.

setup() {
    SRC_ROOT=$(git -C "$BATS_TEST_DIRNAME" rev-parse --show-toplevel)
    REPO="$BATS_TEST_TMPDIR/repo"
    mkdir -p "$REPO/scripts" "$REPO/components"
    cp "$SRC_ROOT/scripts/dr-flip.sh" "$REPO/scripts/"
    cp -R "$SRC_ROOT/components/cnpg-cluster" "$REPO/components/"
    (cd "$SRC_ROOT" && find apps/production -name 'db-cnpg.yaml' -type f) | while IFS= read -r f; do
        mkdir -p "$REPO/$(dirname "$f")"
        cp "$SRC_ROOT/$f" "$REPO/$f"
    done
    git -C "$REPO" init -q
    git -C "$REPO" add -A
    git -C "$REPO" -c user.name=test -c user.email=test@example.invalid commit -q -m base

    SCRIPT="$REPO/scripts/dr-flip.sh"
    JOPLIN="$REPO/apps/production/joplin/db-cnpg.yaml"
    IMMICH="$REPO/apps/production/immich/db-cnpg.yaml"
    DB_COUNT=$(find "$REPO/apps/production" -name 'db-cnpg.yaml' -type f | wc -l | tr -d ' ')
    export BATS_TEST=1
    unset CI
}

lineage()      { yq -r '.spec.postBuild.substitute.CNPG_LINEAGE' "$1"; }
restore_from() { yq -r '.spec.postBuild.substitute.CNPG_RESTORE_FROM_LINEAGE // ""' "$1"; }
dr_allowed()   { yq -r '.spec.postBuild.substitute.DR_MODE_ALLOWED // ""' "$1"; }
mode() {
    if yq -e '.spec.components[] | select(test("/cnpg-cluster/recovery$"))' "$1" >/dev/null 2>&1; then
        echo recovery
    else
        echo initdb
    fi
}
drop_patches() { yq -r '[.spec.patches[]?.patch | select(test("dr-flip: drop bootstrap.initdb"))] | length' "$1"; }
changed_files() { git -C "$REPO" status --short | wc -l | tr -d ' '; }
bump() { echo "v$(( ${1#v} + 1 ))"; }

# ---------- usage + status ----------------------------------------------------

@test "--help prints usage" {
    run "$SCRIPT" --help
    [ "$status" -eq 0 ]
    [[ "$output" == *"dr-flip.sh enable"* ]]
    [[ "$output" == *"dr-flip.sh disable"* ]]
}

@test "no args prints usage and exits 1" {
    run "$SCRIPT"
    [ "$status" -eq 1 ]
}

@test "status lists every database with the banner" {
    run "$SCRIPT" status
    [ "$status" -eq 0 ]
    [[ "$output" == *"Reflects Git working-tree state ONLY"* ]]
    [[ "$output" == *"joplin-db"* ]]
    [[ "$output" == *"immich-cnpg-db"* ]]
    rows=$(printf '%s\n' "$output" | grep -c 'apps/production/')
    [ "$rows" -eq "$DB_COUNT" ]
    [ "$DB_COUNT" -ge 12 ]
}

# ---------- enable ------------------------------------------------------------

@test "enable flips mode, bumps lineage, restores from the old lineage, sets DR_MODE_ALLOWED" {
    before=$(lineage "$JOPLIN")
    run "$SCRIPT" enable joplin-db
    [ "$status" -eq 0 ]
    [ "$(mode "$JOPLIN")" = "recovery" ]
    [ "$(lineage "$JOPLIN")" = "$(bump "$before")" ]
    [ "$(restore_from "$JOPLIN")" = "$before" ]
    [ "$(dr_allowed "$JOPLIN")" = "true" ]
    [ "$(changed_files)" -eq 1 ]
}

@test "enable --restore-from-lineage v0 overrides the source" {
    before=$(lineage "$JOPLIN")
    run "$SCRIPT" enable --restore-from-lineage v0 joplin-db
    [ "$status" -eq 0 ]
    [ "$(lineage "$JOPLIN")" = "$(bump "$before")" ]
    [ "$(restore_from "$JOPLIN")" = "v0" ]
}

@test "enable --restore-from-lineage beyond the overlay is rejected" {
    run "$SCRIPT" enable --restore-from-lineage v11 joplin-db
    [ "$status" -eq 1 ]
    [[ "$output" == *"out of range"* ]]
    [ "$(changed_files)" -eq 0 ]
}

@test "enable --restore-from-lineage v1.5 is rejected" {
    run "$SCRIPT" enable --restore-from-lineage v1.5 joplin-db
    [ "$status" -eq 1 ]
    [ "$(changed_files)" -eq 0 ]
}

@test "the computed restore-from lineage is range-checked too" {
    yq -i '.spec.postBuild.substitute.CNPG_LINEAGE = "v11"' "$JOPLIN"
    git -C "$REPO" commit -q -am "joplin at v11" --author "t <t@example.invalid>" 2>/dev/null \
        || git -C "$REPO" -c user.name=test -c user.email=test@example.invalid commit -q -am "joplin at v11"
    run "$SCRIPT" enable joplin-db
    [ "$status" -eq 1 ]
    [[ "$output" == *"only defines v0..v10"* ]]
    [ "$(changed_files)" -eq 0 ]
}

@test "an unknown database name fails and changes nothing" {
    run "$SCRIPT" enable nonexistent-db
    [ "$status" -eq 1 ]
    [[ "$output" == *"unknown DB"* ]]
    [ "$(changed_files)" -eq 0 ]
}

@test "one unknown name in a list fails the whole call" {
    run "$SCRIPT" enable joplin-db nonexistent-db
    [ "$status" -eq 1 ]
    [ "$(changed_files)" -eq 0 ]
}

@test "enable on a database already in recovery is rejected without the force flag" {
    "$SCRIPT" enable joplin-db
    after_first=$(lineage "$JOPLIN")
    run "$SCRIPT" enable joplin-db
    [ "$status" -eq 1 ]
    [[ "$output" == *"already in recovery mode"* ]]
    [ "$(lineage "$JOPLIN")" = "$after_first" ]
}

@test "enable --force-dr-during-dr bumps again from the current lineage" {
    "$SCRIPT" enable joplin-db
    after_first=$(lineage "$JOPLIN")
    run "$SCRIPT" enable --force-dr-during-dr joplin-db
    [ "$status" -eq 0 ]
    [ "$(lineage "$JOPLIN")" = "$(bump "$after_first")" ]
    [ "$(restore_from "$JOPLIN")" = "$after_first" ]
}

@test "enable --all flips every database" {
    run "$SCRIPT" enable --all
    [ "$status" -eq 0 ]
    [ "$(changed_files)" -eq "$DB_COUNT" ]
    find "$REPO/apps/production" -name 'db-cnpg.yaml' -type f | while IFS= read -r f; do
        [ "$(mode "$f")" = "recovery" ]
        [ "$(dr_allowed "$f")" = "true" ]
    done
}

@test "an overlay that patches bootstrap.initdb gets the removal patch, others do not" {
    run "$SCRIPT" enable immich-cnpg-db joplin-db
    [ "$status" -eq 0 ]
    [ "$(drop_patches "$IMMICH")" -eq 1 ]
    [ "$(drop_patches "$JOPLIN")" -eq 0 ]
    # The original patch is untouched and still carries the SQL.
    yq -e '[.spec.patches[].patch | from_yaml | select(.spec.bootstrap.initdb.postInitApplicationSQL != null)] | length == 1' "$IMMICH"
    # The removal patch is last, so it wins.
    yq -e '.spec.patches[-1].patch | test("dr-flip: drop bootstrap.initdb")' "$IMMICH"
}

@test "the removal patch is not duplicated by a forced second enable" {
    "$SCRIPT" enable immich-cnpg-db
    run "$SCRIPT" enable --force-dr-during-dr immich-cnpg-db
    [ "$status" -eq 0 ]
    [ "$(drop_patches "$IMMICH")" -eq 1 ]
}

# ---------- disable -----------------------------------------------------------

@test "disable restores initdb mode and keeps the lineage values" {
    before=$(lineage "$JOPLIN")
    "$SCRIPT" enable joplin-db
    run "$SCRIPT" disable --no-settle-warning joplin-db
    [ "$status" -eq 0 ]
    [ "$(mode "$JOPLIN")" = "initdb" ]
    [ "$(lineage "$JOPLIN")" = "$(bump "$before")" ]
    [ "$(restore_from "$JOPLIN")" = "$before" ]
    [ "$(dr_allowed "$JOPLIN")" = "" ]
}

@test "enable then disable leaves only the lineage values changed" {
    "$SCRIPT" enable --all
    run "$SCRIPT" disable --no-settle-warning --all
    [ "$status" -eq 0 ]
    [ "$(drop_patches "$IMMICH")" -eq 0 ]
    other=$(git -C "$REPO" diff -U0 -- apps | grep '^[+-]' | grep -v '^+++\|^---' \
        | grep -v 'CNPG_LINEAGE:\|CNPG_RESTORE_FROM_LINEAGE:' | wc -l | tr -d ' ')
    [ "$other" -eq 0 ]
}

@test "--no-settle-warning is refused outside CI and BATS" {
    "$SCRIPT" enable joplin-db
    unset BATS_TEST
    run "$SCRIPT" disable --no-settle-warning joplin-db
    [ "$status" -eq 1 ]
    [[ "$output" == *"restricted to CI/BATS"* ]]
    export BATS_TEST=1
}

@test "disable on a database already in initdb mode is a no-op" {
    run "$SCRIPT" disable --no-settle-warning joplin-db
    [ "$status" -eq 0 ]
    [[ "$output" == *"already in initdb mode"* ]]
    [ "$(changed_files)" -eq 0 ]
}
