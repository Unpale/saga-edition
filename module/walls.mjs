/**
 * The cover setting on a wall. An ordinary wall is a barrier if it blocks movement. A wall can instead be
 * marked as a low object (cover, but shot over by anyone next to it) or as a narrow opening (improved cover).
 * The choice is kept on the wall itself, in its flags, and is read by module/cover.mjs.
 */

import { SAGA } from "./config.mjs";

const ID = "saga-edition";

export function configureCover() {
  Hooks.on("renderWallConfig", onRenderWallConfig);
}

/** Add the cover choice to a wall's settings window. Its name makes it part of the form, so it saves with the rest. */
function onRenderWallConfig(app, element) {
  const body = element.querySelector(".standard-form.scrollable") ?? element.querySelector(".standard-form");
  if ( !body || body.querySelector(".saga-wall-cover") ) return;
  const current = app.document.flags?.[ID]?.cover ?? "";
  const L = key => game.i18n.localize(`SAGA.Cover.wall.${key}`);
  const group = document.createElement("fieldset");
  group.className = "saga-wall-cover";
  group.innerHTML = `<legend>${L("title")}</legend>
    <div class="form-group">
      <label>${L("label")}</label>
      <div class="form-fields"><select name="flags.${ID}.cover">
        ${SAGA.wallCover.map(kind => `<option value="${kind}"${kind === current ? " selected" : ""}>${L(kind || "ordinary")}</option>`).join("")}
      </select></div>
      <p class="hint">${L("hint")}</p>
    </div>`;
  body.append(group);
}
