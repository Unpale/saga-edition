/**
 * How a sheet with tabs scrolls. In a window with room the top of the sheet stays in view and each tab scrolls under it. In one
 * where that would leave the tab less than about half of the window, all of the sheet scrolls, and the row of tabs stays at its top.
 */

/** The share of the window the open tab must have for the top to stay put. */
const ROOM = 0.45;

export const ScrollingSheet = Base => class extends Base {
  #watch = null;

  /** The parts above the tabs' contents, and what they lie in. */
  get #layout() {
    const content = this.element?.querySelector(".window-content"), nav = content?.querySelector(":scope > nav.sheet-tabs");
    return nav ? { content, nav, above: [...content.children].slice(0, [...content.children].indexOf(nav)) } : null;
  }

  #fit() {
    const l = this.#layout;
    if ( !l || !l.content.clientHeight ) return;
    const top = l.above.reduce((sum, el) => sum + el.offsetHeight, l.nav.offsetHeight);
    l.content.classList.toggle("scrolls-whole", (l.content.clientHeight - top) < (l.content.clientHeight * ROOM));
  }

  /** @override */
  async _onRender(context, options) {
    await super._onRender(context, options);
    const l = this.#layout;
    this.#watch?.disconnect();
    if ( !l ) return;
    this.#watch = new ResizeObserver(() => this.#fit());
    for ( const el of [l.content, l.nav, ...l.above] ) this.#watch.observe(el);
    this.#fit();
  }

  /** A sheet drawn again stays where it was scrolled to. @override */
  _replaceHTML(result, content, options) {
    const top = content.scrollTop;
    super._replaceHTML(result, content, options);
    if ( top ) content.scrollTop = top;
  }

  /** Another tab is seen from its beginning: no farther down than where the tabs stick. @override */
  changeTab(...args) {
    super.changeTab(...args);
    const l = this.#layout;
    if ( l?.content.classList.contains("scrolls-whole") ) l.content.scrollTop = Math.min(l.content.scrollTop, l.above.reduce((sum, el) => sum + el.offsetHeight, 0));
  }

  /** @override */
  _onClose(options) {
    this.#watch?.disconnect();
    super._onClose(options);
  }
};
