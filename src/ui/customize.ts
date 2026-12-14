// Customize sheet: every field is "Auto" or one choice; a click shows it live on the song
// playing now. Save as a custom pack, reset to the base pack, delete a custom pack.
//
// Every field carries a plain-language title + one line on what it changes; every option a
// human name, a short description and (where cheap) a small CSS/SVG picture. Fields are grouped
// (Look & feel / Words / Motion / Extras / Advanced, most impactful first). Only a
// click changes the picture (user, 11 Dec 2026): hovering or arrow keys never do.
import {
  CUSTOMIZE_GROUPS, FIELD_COPY, FIELD_OPTIONS, fontFace, PAPER_SCENES,
  type CatalogItem, type CustomizeFieldId, type TypeSystemItem,
} from '../style/catalog';
import { resolveProfile, type Pack, type StyleProfile } from '../style/profile';
import { styleStore } from '../style/store';
import { registerOverlay, type App, type Overlay } from './app';
import { button, h, icon } from './dom';
import { SERIF } from './fontFaces';
import { L, t } from './i18n';
import { cleanPalette, toCss } from './logic';
import { cameraGlyph, lookSwatch } from './customizeArt';
import { posterEl, sceneSwatch } from './poster';

type PoolField = 'typeSystems' | 'scenes' | 'looks' | 'camera';
const POOL_FIELDS: readonly CustomizeFieldId[] = ['typeSystems', 'scenes', 'looks', 'camera'];

interface Opt {
  key: string;
  name: string;
  desc: string;
  on: boolean;
  art?: Node | null;
  onClick: () => void;
  title?: string;
}

function createCustomize(app: App, id?: string): Overlay {
  const start: Pack = (id && styleStore.pack(id)) || styleStore.pack(styleStore.activePackId()) || styleStore.pack('auto')!;
  const isCustom = !start.builtIn;
  const baseId = isCustom ? start.basedOn ?? 'auto' : start.id;
  let draft: StyleProfile = resolveProfile(start.profile);
  let colors: string[] = Array.isArray(draft.palette) ? [...draft.palette] : ['#e8553a', '#1b1d2a', '#f2e6d0'];
  let advancedOpen = draft.polarity !== 'auto' || draft.palette !== 'auto';

  const asPack = (profile: StyleProfile): Pack => ({ id: '__draft', name: start.name, tagline: start.tagline, profile, builtIn: false, basedOn: baseId });
  const preview = () => styleStore.setPreview(asPack(draft));
  preview();

  const body = h('div', { class: 'ui-sheet-scroll ui-custom' });

  const optEl = (o: Opt, radio: boolean, layout: 'tile' | 'row') => {
    const b = h('button', {
      class: `ui-copt ui-copt-${layout}` + (o.on ? ' on' : ''),
      type: 'button',
      role: radio ? 'radio' : undefined,
      'aria-checked': radio ? String(o.on) : undefined,
      'aria-pressed': radio ? undefined : String(o.on),
      'aria-label': `${o.name} — ${o.desc}`,
      title: o.title ? `${o.desc}\n${o.title}` : o.desc,
      dataset: { k: o.key },
      onclick: () => o.onClick(),
    },
    o.art ? h('span', { class: 'ui-copt-art' }, o.art) : null,
    h('span', { class: 'ui-copt-text' },
      h('span', { class: 'ui-copt-name' }, o.name),
      h('span', { class: 'ui-copt-desc' }, o.desc),
    ),
    h('span', { class: 'ui-copt-check', 'aria-hidden': 'true' }, icon('check', 11)),
    );
    return b;
  };

  const optGroup = (f: CustomizeFieldId, opts: Opt[], radio: boolean, layout: 'tile' | 'row') =>
    h('div', { class: `ui-copts ui-copts-${layout}s`, role: radio ? 'radiogroup' : 'group', 'aria-label': L(FIELD_COPY[f].title) },
      opts.map((o) => optEl(o, radio, layout)));

  const autoArt = () => h('span', { class: 'ui-copt-auto' }, 'A');
  const autoOpt = (f: CustomizeFieldId, on: boolean, art?: Node | null): Opt => ({
    key: `${f}:auto`, name: t('custom.autoTitle'), desc: L(FIELD_COPY[f].auto), on, art,
    onClick: () => set({ [f]: 'auto' } as Partial<StyleProfile>),
  });

  const poolField = (f: PoolField, layout: 'tile' | 'row', art: (it: CatalogItem) => Node | null, title?: (it: CatalogItem) => string) => {
    const pool = draft[f];
    const opts: Opt[] = [autoOpt(f, pool === 'auto', layout === 'tile' ? autoArt() : null)];
    for (const it of FIELD_OPTIONS[f]) {
      opts.push({
        key: `${f}:${it.id}`, name: L(it.name), desc: L(it.desc), on: pool !== 'auto' && pool.includes(it.id), art: art(it),
        title: title?.(it),
        // one click = this one, at once on the playing song (a pool of several never showed which)
        onClick: () => set({ [f]: [it.id] } as Partial<StyleProfile>),
      });
    }
    return optGroup(f, opts, true, layout);
  };

  const levelField = (f: 'motion' | 'decor' | 'polarity') => {
    const opts: Opt[] = [autoOpt(f, draft[f] === 'auto')];
    for (const it of FIELD_OPTIONS[f]) {
      opts.push({
        key: `${f}:${it.id}`, name: L(it.name), desc: L(it.desc), on: draft[f] === it.id,
        onClick: () => set({ [f]: it.id } as Partial<StyleProfile>),
      });
    }
    return optGroup(f, opts, true, 'row');
  };

  const typeSample = (it: CatalogItem) => {
    const s = it as TypeSystemItem;
    const p = fontFace(s.primary.font);
    const a = s.accent ? fontFace(s.accent.font) : undefined;
    const pc = s.primary.case ?? p?.transform ?? 'none';
    const ac = s.accent?.case ?? a?.transform ?? 'none';
    return h('span', { class: 'ui-type-sample', lang: 'en' },
      h('span', { style: `font-family:${p?.css ?? 'serif'};text-transform:${pc === 'uppercase' || pc === 'lowercase' ? pc : 'none'}` }, 'Night'),
      a ? h('span', { class: 'acc', style: `font-family:${a.css};text-transform:${ac === 'uppercase' || ac === 'lowercase' ? ac : 'none'}` }, 'glow') : null,
    );
  };

  const set = (patch: Partial<StyleProfile>) => {
    draft = { ...draft, ...patch };
    preview();
    render();
  };

  const fieldControl = (f: CustomizeFieldId): HTMLElement => {
    const accent = toCss(app.accent);
    switch (f) {
      case 'kit': {
        const opts: Opt[] = [{
          key: 'kit:auto', name: t('custom.autoTitle'), desc: L(FIELD_COPY.kit.auto), on: draft.kit === 'auto',
          art: posterEl(styleStore.pack('auto'), 'thumb'), onClick: () => set({ kit: 'auto' }),
        }];
        for (const it of FIELD_OPTIONS.kit) {
          const kit = it.id as StyleProfile['kit'];
          opts.push({
            key: `kit:${it.id}`, name: L(it.name), desc: L(it.desc), on: draft.kit === kit,
            art: posterEl(styleStore.pack(`family-${it.id}`), 'thumb'), onClick: () => set({ kit }),
          });
        }
        return optGroup('kit', opts, true, 'tile');
      }
      case 'scenes': return poolField('scenes', 'tile', (it) => sceneSwatch(it.id));
      case 'looks': return poolField('looks', 'tile', (it) => lookSwatch(it.id, accent));
      case 'typeSystems': return poolField('typeSystems', 'tile', typeSample, (it) => (it as TypeSystemItem).faces);
      case 'camera': return poolField('camera', 'row', (it) => cameraGlyph(it.id));
      case 'motion': case 'decor': case 'polarity': return levelField(f);
      case 'palette': return paletteControl();
    }
  };

  const footnote = (f: CustomizeFieldId): string | undefined => {
    if (POOL_FIELDS.includes(f)) {
      const pool = draft[f as PoolField];
      // packs saved before one-choice fields may still hold several
      return pool !== 'auto' && pool.length > 1 ? t('custom.poolCount', { n: pool.length }) : t('custom.poolHint');
    }
    if (f === 'polarity' && draft.polarity === 'light' && (draft.scenes === 'auto' || draft.scenes.some((s) => !PAPER_SCENES.includes(s as never)))) return t('custom.paperHint');
    return undefined;
  };

  const fieldEl = (f: CustomizeFieldId) => {
    const copy = FIELD_COPY[f];
    const note = footnote(f);
    return h('section', { class: 'ui-field ui-cfield', 'aria-labelledby': `cf-${f}` },
      h('h3', { id: `cf-${f}` }, L(copy.title)),
      h('p', { class: 'ui-cfield-desc' }, L(copy.desc)),
      fieldControl(f),
      note ? h('p', { class: 'ui-hint-line' }, note) : null,
    );
  };

  const render = () => {
    const scroll = body.scrollTop;
    const focusKey = body.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset?.k : undefined;
    body.textContent = '';
    body.appendChild(h('p', { class: 'ui-custom-intro' }, t('custom.intro')));
    for (const g of CUSTOMIZE_GROUPS) {
      if (g.id === 'advanced') {
        const det = h('details', { class: 'ui-cgroup ui-cgroup-adv', open: advancedOpen },
          h('summary', null, h('h2', null, L(g.title)), h('span', { class: 'ui-cgroup-sub' }, t('custom.advancedHint'))),
          g.fields.map(fieldEl));
        det.addEventListener('toggle', () => { advancedOpen = det.open; });
        body.appendChild(det);
      } else {
        body.appendChild(h('div', { class: 'ui-cgroup' }, h('h2', null, L(g.title)), g.fields.map(fieldEl)));
      }
    }
    body.scrollTop = scroll;
    if (focusKey) {
      const el = body.querySelector<HTMLElement>(`[data-k="${CSS.escape(focusKey)}"]`);
      el?.focus({ preventScroll: true });
    }
  };

  const paletteControl = () => {
    const own = Array.isArray(draft.palette);
    const wrap = h('div', { class: 'ui-palette' });
    const [cover, custom] = FIELD_OPTIONS.palette;
    wrap.appendChild(optGroup('palette', [
      autoOpt('palette', draft.palette === 'auto'),
      { key: 'palette:cover', name: L(cover.name), desc: L(cover.desc), on: draft.palette === 'cover', onClick: () => set({ palette: 'cover' }) },
      {
        key: 'palette:custom', name: L(custom.name), desc: L(custom.desc), on: own,
        art: h('span', { class: 'ui-copt-dots' }, colors.map((c) => h('i', { style: `background:${c}` }))),
        onClick: () => set({ palette: cleanPalette(colors) ?? ['#e8553a'] }),
      },
    ], true, 'row'));
    if (own) {
      const row = h('div', { class: 'ui-swatches' });
      colors.forEach((c, i) => {
        const inp = h('input', { type: 'color', value: c, 'aria-label': `${L(FIELD_COPY.palette.title)} ${i + 1}` });
        inp.addEventListener('change', () => { colors[i] = inp.value; set({ palette: cleanPalette(colors) ?? 'auto' }); });
        const x = h('button', { class: 'ui-swatch-x', 'aria-label': '−', onclick: () => { colors.splice(i, 1); set({ palette: cleanPalette(colors) ?? 'auto' }); } }, icon('close', 10));
        row.appendChild(h('span', { class: 'ui-swatch' }, inp, colors.length > 1 ? x : null));
      });
      if (colors.length < 3) row.appendChild(h('button', { class: 'ui-swatch-add', title: t('custom.addColor'), 'aria-label': t('custom.addColor'), onclick: () => { colors.push('#f2e6d0'); set({ palette: cleanPalette(colors) ?? 'auto' }); } }, icon('plus', 14)));
      wrap.appendChild(row);
    }
    return wrap;
  };

  /** arrow keys move between the options of one field (grid-aware) */
  const onKey = (e: KeyboardEvent): boolean => {
    const cur = document.activeElement as HTMLElement | null;
    if (!cur || !cur.classList.contains('ui-copt') || !body.contains(cur)) return false;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return false;
    const items = [...(cur.parentElement?.children ?? [])] as HTMLElement[];
    const i = items.indexOf(cur);
    const top = items[0]?.offsetTop ?? 0;
    const cols = Math.max(1, items.filter((x) => x.offsetTop === top).length);
    const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' ? -cols : cols;
    e.preventDefault();
    const next = items[i + step];
    if (!next) return true;
    next.focus();
    next.scrollIntoView({ block: 'nearest' });
    return true;
  };

  // ---- actions ---------------------------------------------------------------------------
  const name = h('input', { class: 'ui-text-input', type: 'text', value: isCustom ? L(start.name) : '', placeholder: t('custom.namePlaceholder'), maxlength: 40, spellcheck: false, 'aria-label': t('custom.name') });
  const save = button(isCustom ? t('custom.save') : t('custom.saveAs'), {
    kind: 'primary',
    onClick: () => {
      const n = name.value.trim() || t('custom.namePlaceholder');
      const packId = isCustom ? start.id : `custom-${Date.now().toString(36)}`;
      const base = styleStore.pack(baseId);
      styleStore.saveCustom({
        id: packId, name: { en: n, tr: n },
        tagline: base ? { en: `Based on ${base.name.en}`, tr: `${base.name.tr} temelli` } : { en: 'Custom', tr: 'Özel' },
        profile: draft, builtIn: false, basedOn: baseId,
      });
      styleStore.choosePack(packId);
      app.toast(t('toast.saved', { name: n }));
      app.close();
    },
  });
  const reset = button(t('custom.reset'), { kind: 'plain', onClick: () => {
    const base = styleStore.pack(baseId);
    draft = resolveProfile(base?.profile);
    colors = Array.isArray(draft.palette) ? [...draft.palette] : colors;
    preview();
    render();
  } });
  const actions = h('div', { class: 'ui-sheet-actions ui-custom-actions' });
  const showActions = () => {
    actions.textContent = '';
    actions.append(
      h('div', { class: 'ui-name-row' }, name),
      h('div', { class: 'ui-row' },
        reset,
        isCustom ? button(t('custom.delete'), { kind: 'danger', onClick: confirmDelete }) : null,
        h('span', { class: 'ui-grow' }),
        save,
      ),
    );
  };
  const confirmDelete = () => {
    actions.textContent = '';
    actions.append(
      h('p', { class: 'ui-confirm' }, t('custom.deleteConfirm', { name: L(start.name) })),
      h('div', { class: 'ui-row' },
        h('span', { class: 'ui-grow' }),
        button(t('custom.cancel'), { kind: 'secondary', onClick: showActions }),
        button(t('custom.delete'), { kind: 'danger', onClick: () => { styleStore.deleteCustom(start.id); app.close(); } }),
      ),
    );
  };
  showActions();

  const base = styleStore.pack(baseId);
  const sheet = h('aside', { class: 'ui-sheet ui-sheet-wide ui-glass-strong' },
    h('div', { class: 'ui-sheet-top' },
      h('div', null,
        h('h1', { class: 'ui-sheet-title', style: `font-family:${SERIF}` }, isCustom ? L(start.name) : t('custom.title')),
        h('p', { class: 'ui-muted' }, base && (isCustom || base.id !== 'auto') ? t('custom.basedOn', { name: L(base.name) }) : t('custom.livePreview')),
      ),
      h('button', { class: 'ui-icon-btn', 'aria-label': t('common.close'), title: t('custom.done') + ' (Esc)', onclick: () => app.back() }, icon('close', 14)),
    ),
    body,
    actions,
  );
  render();

  const frame = h('div', { class: 'ui-preview-frame' }, h('span', { class: 'ui-preview-badge' }, t('detail.previewBadge'), ' · ', t('custom.title')));
  const el = h('div', { class: 'ui-overlay ui-side', role: 'dialog', 'aria-label': t('custom.title') }, frame, sheet);
  return { el, previews: true, arg: () => start.id, onKey };
}

registerOverlay('customize', createCustomize);
