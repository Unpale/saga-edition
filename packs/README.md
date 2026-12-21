# Compendium packs

Each document is a JSON file under `_source/<pack>/`. After changing one, rebuild:

    node packs/build.mjs

The build only adds and updates. It never empties a pack or deletes from it, and it refuses to
overwrite a document that was edited inside Foundry since it last wrote it. Shut the world down
first if Foundry has already opened the pack.

Content is game rules only: numbers, lists and short summaries written for this system. No book
text and no setting lore. Class numbers were checked against https://swse.fandom.com.

What each pack holds, with current counts, is in section 16 of `DEVELOPMENT.md` in the system's root
folder. That file is the handover document for the whole system.

## After regenerating sources

The `gen-*.mjs` scripts in `tools/authoring` write each modifier with its wording only. Run `node tools/authoring/structure.mjs` afterwards to fill in the explicit fields (kind, keep, per, max) the system goes by, then build. The system never reads the wording.

## Order of the one-off tools

After regenerating sources: `structure.mjs`, then `apply-patches.mjs`, then `attack-rules.mjs` (which refines a few of the patched items), then build.

Also one-off, after the above: `natural-weapons.mjs` and `senses.mjs`.
