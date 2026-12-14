// Pack detail: the stage itself is the big live preview — the song playing now is re-edited
// with the pack the moment this opens (styleStore.setPreview). Leaving without choosing
// clears the preview (App.open / close).
import { catalog, LEVEL_TEXT } from '../style/catalog';
import type { Pack, StyleProfile } from '../style/profile';
import { resolveProfile } from '../style/profile';
import { styleStore } from '../style/store';
import { registerOverlay, type App, type Overlay } from './app';
import { button, h, icon, setText } from './dom';
import { SERIF } from './fontFaces';
import { L, lang, t, type StringKey } from './i18n';
import { posterEl } from './poster';

export function ingredientRows(profile: StyleProfile): { label: StringKey; values: string[] }[] {
  const l = lang();
  const names = (kind: keyof typeof catalog, pool: 'auto' | string[]) =>
    pool === 'auto' ? [] : pool.map((id) => (catalog[kind] as { id: string; name: { en: string; tr: string } }[]).find((x) => x.id === id)?.name[l] ?? id);
  const level = (v: string) => (v === 'auto' ? [] : [LEVEL_TEXT[v]?.[l] ?? v]);
  const rows: { label: StringKey; values: string[] }[] = [
    { label: 'detail.family', values: profile.kit === 'auto' ? [] : names('families', [profile.kit]) },
    { label: 'detail.type', values: names('systems', profile.typeSystems) },
    { label: 'detail.scenes', values: names('scenes', profile.scenes) },
    { label: 'detail.look', values: names('looks', profile.looks) },
    { label: 'detail.camera', values: names('camera', profile.camera) },
    { label: 'detail.motion', values: level(profile.motion) },
    { label: 'detail.decor', values: level(profile.decor) },
    { label: 'detail.polarity', values: level(profile.polarity) },
    { label: 'detail.palette', values: typeof profile.palette === 'string' ? [] : profile.palette },
  ];
  return rows;
}

function createDetail(app: App, id?: string): Overlay {
  const pack: Pack | undefined = (id && styleStore.pack(id)) || styleStore.pack(styleStore.activePackId()) || styleStore.pack('auto');
  if (!pack) return { el: h('div') };
  styleStore.setPreview(pack);
  const profile = resolveProfile(pack.profile);

  const live = h('span', { class: 'ui-live-song' });
  const liveRow = h('div', { class: 'ui-live' }, h('i', { class: 'ui-live-dot' }), live);

  const rows = ingredientRows(profile);
  const anyNarrowed = rows.some((r) => r.values.length);
  const tags = h('dl', { class: 'ui-ingredients' });
  for (const r of rows) {
    if (!r.values.length) continue;
    tags.append(
      h('dt', null, t(r.label)),
      h('dd', null, r.values.map((v) => (r.label === 'detail.palette'
        ? h('span', { class: 'ui-tag ui-tag-color' }, h('i', { style: `background:${v}` }), v)
        : h('span', { class: 'ui-tag' }, v)))),
    );
  }

  const useSong = button(t('detail.useSong'), {
    kind: 'secondary', icon: 'pin',
    onClick: () => { styleStore.pinPack(pack.id); app.toast(t('toast.pinned', { name: L(pack.name) })); app.close(); },
  });
  const useAll = button(t('detail.useAll'), {
    kind: 'primary',
    onClick: () => {
      styleStore.choosePack(pack.id);
      if (styleStore.pinnedPack() && styleStore.pinnedPack() !== pack.id) styleStore.pinPack(null);
      app.toast(t('toast.chosen', { name: L(pack.name) }));
      app.close();
    },
  });
  const custom = button(t('detail.customize'), { kind: 'plain', icon: 'sliders', onClick: () => app.open('customize', pack.id) });

  const sheet = h('aside', { class: 'ui-sheet ui-glass-strong' },
    h('div', { class: 'ui-sheet-top' },
      h('button', { class: 'ui-back', onclick: () => app.back() }, icon('back', 14), t('detail.back')),
      h('button', { class: 'ui-icon-btn', 'aria-label': t('common.close'), onclick: () => app.close() }, icon('close', 14)),
    ),
    h('div', { class: 'ui-sheet-scroll' },
      posterEl(pack, 'hero'),
      h('h1', { class: 'ui-pack-title', style: `font-family:${SERIF}` }, L(pack.name)),
      h('p', { class: 'ui-pack-tag' }, L(pack.tagline)),
      liveRow,
      anyNarrowed ? tags : h('p', { class: 'ui-muted' }, t('detail.autoAll')),
    ),
    h('div', { class: 'ui-sheet-actions ui-stack' }, h('div', { class: 'ui-row' }, custom, h('span', { class: 'ui-grow' }), useSong), useAll),
  );

  const frame = h('div', { class: 'ui-preview-frame' }, h('span', { class: 'ui-preview-badge' }, t('detail.previewBadge'), ' · ', L(pack.name)));
  const el = h('div', { class: 'ui-overlay ui-side', role: 'dialog', 'aria-label': L(pack.name) }, frame, sheet);

  const tick = () => {
    const np = app.ctx.nowPlaying();
    setText(live, np ? `${t('detail.preview')} — ${np.title}` : t('detail.previewIdle'));
    liveRow.classList.toggle('idle', !np);
  };
  tick();
  requestAnimationFrame(() => useAll.focus());

  return {
    el,
    previews: true,
    tick,
    arg: () => pack.id,
    onKey(e) {
      if (e.key === 'Enter' && document.activeElement?.tagName !== 'BUTTON') { useAll.click(); return true; }
      return false;
    },
  };
}

registerOverlay('detail', createDetail);
