/**
 * The Concealment behavior of a scene region. The GM draws a region with Foundry's own region tools,
 * adds this behavior, and says what the area is: its kind, whether it conceals totally, and which
 * senses see through it. Whether players see the region drawn is the region's own Visibility setting.
 */
import { SAGA } from "./config.mjs";

export class ConcealmentRegionBehavior extends foundry.data.regionBehaviors.RegionBehaviorType {
  /** @override */
  static LOCALIZATION_PREFIXES = ["SAGA.Concealment.behavior"];

  /** @override */
  static defineSchema() {
    const f = foundry.data.fields;
    return {
      kind: new f.StringField({ required: true, blank: false, initial: "fog",
        choices: Object.fromEntries(Object.keys(SAGA.concealmentKinds).map(key => [key, `SAGA.Concealment.kind.${key}`])) }),
      // Total concealment: no line of sight at all.
      total: new f.BooleanField(),
      // Senses that see through it. Empty: what is usual for its kind.
      ignoredBy: new f.SetField(new f.StringField({ choices: Object.fromEntries(SAGA.senses.map(key => [key, `SAGA.Sense.${key}`])) }))
    };
  }
}

/** Make the behavior known to Foundry. Called once, at init. */
export function registerConcealment() {
  CONFIG.RegionBehavior.dataModels.concealment = ConcealmentRegionBehavior;
  CONFIG.RegionBehavior.typeIcons.concealment = "fa-solid fa-smog";
  game.settings.register("saga-edition", "lightConcealment", {
    name: "SAGA.Settings.lightConcealment.name",
    hint: "SAGA.Settings.lightConcealment.hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: true
  });
}
