// Pack gallery (⌘K): a poster wall over the stage. Auto first and biggest, then the families,
// the signature packs by theme and the user's own. Type to filter, arrows to move, Return to open.
import { catalog } from '../style/catalog';
import { packGroup, THEME_GROUPS } from '../style/packs';
import type { Pack } from '../style/profile';
import { styleStore } from '../style/store';
import { registerOverlay, type App, type Overlay } from './app';
import { h, icon, toggleClass } from './dom';
import { SERIF } from './fontFaces';
import { L, t } from './i18n';
import { filterPacks, fold, moveFocus, type Dir } from './logic';
import { posterEl } from './poster';

/** words a pack can be found by besides its name: its ingredients in both languages */
export function packSearchText(p: Pack): string {
  const parts: string[] = [];
  const pr = p.profile;
  const add = (kind: keyof typeof catalog, ids: unknown) => {
    if (!Array.isArray(ids)) return;
    for (const id of ids) {
      const it = (catalog[kind] as { id: string; name: { en: string; tr: string } }[]).find((x) => x.id === id);
      if (it) parts.push(it.name.en, it.name.tr);
    }
  };
  add('systems', pr.typeSystems);
  add('scenes', pr.scenes);
  add('looks', pr.looks);
  add('camera', pr.camera);
  if (pr.kit && pr.kit !== 'auto') add('families', [pr.kit]);
  return parts.join(' ');
}

function createGallery(app: App, arg?: string): Overlay {
  const input = h('input', { class: 'ui-search-input', type: 'search', placeholder: t('gallery.search'), spellcheck: false, autocomplete: 'off', 'aria-label': t('gallery.search') });
  const body = h('div', { class: 'ui-gallery-body' });
  const empty = h('div', { class: 'ui-gallery-empty' });
  const el = h('div', { class: 'ui-overlay ui-gallery', role: 'dialog', 'aria-label': t('gallery.title') },
    h('header', { class: 'ui-gallery-head' },
      h('h1', { style: `font-family:${SERIF}` }, t('gallery.title')),
      h('label', { class: 'ui-search' }, icon('search', 14), input),
      h('button', { class: 'ui-icon-btn', 'aria-label': t('common.close'), title: t('common.close') + ' (Esc)', onclick: () => app.close() }, icon('close', 14)),
    ),
    body,
    h('footer', { class: 'ui-gallery-foot' }, t('gallery.hint')),
  );

  let cards: { pack: Pack; el: HTMLElement }[] = [];
  let focus = 0;

  const render = () => {
    const q = input.value;
    const all = styleStore.packs();
    const shown = filterPacks(all, q, packSearchText);
    body.textContent = '';
    cards = [];
    const active = styleStore.activePackId();
    const groups: { key: string; title: string | null; packs: Pack[] }[] = [
      { key: 'auto', title: null, packs: shown.filter((p) => packGroup(p) === 'auto') },
      { key: 'family', title: t('gallery.families'), packs: shown.filter((p) => packGroup(p) === 'family') },
      ...THEME_GROUPS.map((g) => ({ key: g as string, title: t(`gallery.group.${g}`), packs: shown.filter((p) => packGroup(p) === g) })),
      { key: 'custom', title: t('gallery.yours'), packs: shown.filter((p) => packGroup(p) === 'custom') },
    ];
    for (const g of groups) {
      if (!g.packs.length) continue;
      const grid = h('div', { class: `ui-grid ui-grid-${g.key === 'auto' || g.key === 'family' ? g.key : 'theme'}` });
      for (const p of g.packs) {
        const card = h('button', { class: 'ui-card' + (p.id === active ? ' active' : ''), 'aria-label': L(p.name) },
          posterEl(p, g.key === 'auto' ? 'hero' : 'card'),
          h('span', { class: 'ui-card-cap' },
            h('span', { class: 'ui-card-name', style: `font-family:${SERIF}` }, L(p.name)),
            p.id === active ? h('span', { class: 'ui-badge' }, t('gallery.active')) : null,
          ),
          h('span', { class: 'ui-card-tag' }, L(p.tagline)),
        );
        const idx = cards.length;
        card.addEventListener('click', () => app.open('detail', p.id));
        card.addEventListener('mouseenter', () => setFocus(idx, false));
        cards.push({ pack: p, el: card });
        grid.appendChild(card);
      }
      if (g.key === 'auto') grid.appendChild(h('div', { class: 'ui-auto-intro' },
        h('p', { class: 'ui-auto-q', style: `font-family:${SERIF}` }, t('gallery.introTitle')),
        h('p', null, t('gallery.intro'))));
      body.appendChild(h('section', { class: `ui-gallery-sec ui-sec-${g.key}` }, g.title ? h('h2', null, g.title) : null, grid));
    }
    if (!cards.length) {
      empty.textContent = t('gallery.empty', { q });
      body.appendChild(empty);
    }
    const start = arg ? cards.findIndex((c) => c.pack.id === arg) : -1;
    const byName = q ? cards.findIndex((c) => fold(`${c.pack.name.en} ${c.pack.name.tr}`).includes(fold(q.trim()))) : -1;
    setFocus(q ? Math.max(0, byName) : Math.max(0, start), !!arg || byName > 0);
  };

  const setFocus = (i: number, scroll: boolean) => {
    if (!cards.length) { focus = -1; return; }
    focus = Math.max(0, Math.min(cards.length - 1, i));
    cards.forEach((c, k) => toggleClass(c.el, 'focus', k === focus));
    if (scroll) cards[focus].el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };

  input.addEventListener('input', () => { arg = undefined; render(); });
  render();
  requestAnimationFrame(() => input.focus());

  const unsub = styleStore.subscribe(() => {
    // active badge / custom packs changed
    const q = input.value;
    const id = cards[focus]?.pack.id;
    arg = id;
    render();
    input.value = q;
  });

  return {
    el,
    onKey(e) {
      const dirs: Record<string, Dir> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
      const d = dirs[e.key];
      if (d) {
        e.preventDefault();
        const boxes = cards.map((c) => { const r = c.el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
        setFocus(moveFocus(boxes, focus, d), true);
        return true;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        const c = cards[focus];
        if (c) app.open('detail', c.pack.id);
        return true;
      }
      if (document.activeElement !== input && e.key.length === 1 && !e.altKey) input.focus();
      return false;
    },
    back() {
      if (input.value) { input.value = ''; render(); return true; }
      return false;
    },
    arg: () => cards[focus]?.pack.id,
    dispose: () => unsub(),
  };
}

registerOverlay('gallery', createGallery);
