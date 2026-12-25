/**
 * The sheet of an NPC or a creature: the same actor as a character, laid out for whoever runs many of them at once.
 *
 *     Everything a GM reads in a fight stays in sight above the tabs, as a statistics block does: hit points, the
 *     condition track, the defenses, speed, initiative and Perception. Under it are three tabs: what it does in a
 *     fight, what it carries, and its skills with everything else. The window is narrow, so several stand side by side.
 *
 *     Building one (classes, levels, talents, feats) is done on the full character sheet, which the wrench opens
 *     for the same actor. Nothing is kept here that the character sheet does not have: it is another view.
 */
import { SAGA } from "../config.mjs";
import { SagaActorSheet } from "./actor-sheet.mjs";
import { challengeLevel } from "../npc.mjs";
import { leaderOf } from "../leading.mjs";
import { bondOf } from "../apprentice.mjs";

const part = name => `systems/saga-edition/templates/npc/${name}.hbs`;

export class SagaNpcSheet extends SagaActorSheet {
  static DEFAULT_OPTIONS = {
    classes: ["npc"],
    position: { width: 760, height: 980 },
    actions: { openBuild: SagaNpcSheet.#openBuild, openLeader: SagaNpcSheet.#openLeader }
  };

  static PARTS = {
    header: { template: part("header") },
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    combat: { template: part("combat"), scrollable: [""] },
    gear: { template: part("gear"), scrollable: [""] },
    more: { template: part("more"), scrollable: [""] },
    notes: { template: part("notes"), scrollable: [""] }
  };

  static TABS = {
    primary: {
      initial: "combat",
      labelPrefix: "SAGA.Tab",
      tabs: [
        { id: "combat", icon: "fa-solid fa-crosshairs" },
        { id: "gear", icon: "fa-solid fa-toolbox" },
        { id: "more", icon: "fa-solid fa-list-check" },
        { id: "notes", icon: "fa-solid fa-book-open", label: "SAGA.Notes.title" }
      ]
    }
  };

  /** The full character sheet of the same actor, for building it. */
  static #openBuild() {
    this.build ??= new SagaActorSheet({ document: this.actor });
    return this.build.render({ force: true });
  }

  /** The sheet of whoever this follower follows. */
  static #openLeader() { return leaderOf(this.actor)?.sheet.render({ force: true }); }

  /** @override */
  async _prepareContext(options) {
    if ( this.actor.limited ) return super._prepareContext(options);
    const context = await super._prepareContext(options);
    const actor = this.actor, system = actor.system, rows = context.items ?? {};
    const classes = actor.itemTypes.class.map(c => ({ levels: c.system.levels ?? 0, nonheroic: !!c.system.nonheroic, beast: !!c.system.beast }));
    // A follower: a nonheroic character of its leader's level, with its numbers worked out from theirs.
    const leader = leaderOf(actor), mold = system.isFollower ? actor.itemTypes.followerTemplate.find(t => !t.system.only) : null;
    context.bond = bondOf(actor);
    context.leader = leader ? { name: leader.name, img: leader.img } : null;
    // It acts on its leader's count: it has no Initiative to roll.
    if ( leader ) context.quickRolls = (context.quickRolls ?? []).filter(r => r.key !== "initiative");
    context.fixedHp = system.hasProgression || system.isFollower;
    context.fixedBab = system.hasClasses || (system.isFollower && !!mold);
    context.cl = challengeLevel(system.isFollower ? [{ levels: system.level, nonheroic: true }] : classes, system.clManual);
    context.clTyped = system.clManual ?? "";
    context.hasClasses = classes.length > 0;
    // What it is, in a line: its classes, or what was typed.
    context.kind = [system.speciesName, system.classSummary || (mold ? `${mold.name} ${system.level}` : "")].filter(Boolean).join(" · ");
    // What it can do in a fight beyond its weapons: whatever of its talents, feats, species and powers has a button.
    const clickable = row => row.limit || row.activatable || (row.effects ?? []).length;
    context.fight = [...(rows.talent ?? []), ...(rows.feat ?? []), ...(rows.species ?? [])].filter(clickable);
    context.powers = context.force?.rows ?? [];
    // Its skills, short: the ones it is trained in first, then the rest.
    // Each can be trained, focused and adjusted here: a creature is built on this sheet too.
    const skills = (context.skills ?? []).map(s => ({ key: s.key, label: s.label, total: s.total, trained: !!(s.trained || s.granted),
      own: !!system.skills?.[s.key]?.trained, granted: !!s.granted && !system.skills?.[s.key]?.trained, focus: !!system.skills?.[s.key]?.focus, misc: system.skills?.[s.key]?.misc ?? 0 }));
    context.npcSkills = [...skills.filter(s => s.trained), ...skills.filter(s => !s.trained)];
    // What it knows, as names to open.
    const names = list => (list ?? []).map(row => ({ id: row.id, name: row.name }));
    // Shown even when empty, so the first one can be added from here.
    // What it is comes first: its species, and its classes with how many levels of each. A creature with a level
    // history (built level by level on the full sheet) has its levels counted there, so they are only shown here.
    const classRows = actor.itemTypes.class.map(c => ({ id: c.id, name: c.name, levels: c.system.levels ?? 0, hasLevels: true, locked: !!system.hasProgression }));
    context.known = [...(system.isFollower ? [{ label: "SAGA.Follower.template", type: "followerTemplate", rows: names(actor.itemTypes.followerTemplate) }] : []), { label: "SAGA.Species.title", type: "species", rows: names(actor.itemTypes.species) }, { label: "SAGA.Class.title", type: "class", rows: classRows },
      { label: "SAGA.Feat.title", type: "feat", rows: names(rows.feat) }, { label: "SAGA.Npc.talents", type: "talent", rows: names(rows.talent) },
      { label: "SAGA.Trait.block", type: "trait", rows: names(actor.itemTypes.trait) }, { label: "SAGA.Trait.hazards", type: "hazard", rows: names(actor.itemTypes.hazard) }];
    context.defenseLine = (context.defenses ?? []).map(d => ({ key: d.key, label: d.label, short: `SAGA.Npc.short.${d.key}`, total: d.total, misc: d.misc }));
    context.conditionShort = SAGA.conditionTrack.map((step, index) => ({ index, text: index === 0 ? "0" : (index === SAGA.conditionTrack.length - 1 ? "✖" : String(step.penalty ?? step)), tip: `SAGA.Condition.${index}`, active: index === system.condition, passed: index < system.condition }));
    return context;
  }

  /** @override */
  async _onRender(context, options) {
    await super._onRender(context, options);
    if ( this.actor.limited ) return;
    // A class's levels, typed on its tag.
    for ( const input of this.element.querySelectorAll("input[data-class-levels]") ) input.addEventListener("change", () => {
      const item = this.actor.items.get(input.closest("[data-item-id]")?.dataset.itemId);
      return item?.update({ "system.levels": Math.clamp(Math.trunc(Number(input.value)) || 0, 0, 20) });
    });
    // A weapon's attack, adjusted to what its statistics block prints: a Misc box on its row, the GM's.
    if ( game.user.isGM && this.isEditable ) for ( const row of this.element.querySelectorAll(".attacks .item-row[data-item-id]") ) {
      const item = this.actor.items.get(row.dataset.itemId), button = row.querySelector("[data-action=rollWeaponAttack]");
      if ( (item?.type !== "weapon") || !button || row.querySelector(".attack-misc") ) continue;
      const tip = foundry.utils.escapeHTML(game.i18n.localize("SAGA.Item.AttackMisc"));
      button.insertAdjacentHTML("beforebegin", `<input type="number" class="attack-misc" value="${item.system.attackMisc ?? 0}" aria-label="${tip}" data-tooltip="${tip}">`);
      const input = row.querySelector(".attack-misc");
      input.addEventListener("change", () => item.update({ "system.attackMisc": Math.trunc(Number(input.value)) || 0 }));
      // ... and its damage, beside its damage button.
      const hurts = row.querySelector("[data-action=rollWeaponDamage]"), tip2 = foundry.utils.escapeHTML(game.i18n.localize("SAGA.Item.DamageMisc"));
      if ( hurts && item.system.damage ) {
        hurts.insertAdjacentHTML("beforebegin", `<input type="number" class="attack-misc damage-misc" value="${item.system.damageMisc ?? 0}" aria-label="${tip2}" data-tooltip="${tip2}">`);
        const box = row.querySelector(".damage-misc");
        box.addEventListener("change", () => item.update({ "system.damageMisc": Math.trunc(Number(box.value)) || 0 }));
      }
    }
    // Damage and healing typed as it is said at the table: "-12" takes twelve off, "+5" gives five back.
    const quick = this.element.querySelector("input[data-hp-change]");
    quick?.addEventListener("change", async () => {
      const by = Math.trunc(Number(quick.value));
      quick.value = "";
      if ( !by ) return;
      const hp = this.actor.system.hp;
      if ( by < 0 ) { const { applyDamageTo } = await import("../damage.mjs"); return applyDamageTo(this.actor, -by); }
      return this.actor.update({ "system.hp.value": Math.min(hp.max, hp.value + by) });
    });
  }
}
