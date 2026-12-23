// Stage 1 debug panel: now playing, lyrics + sections, active line/word,
// audio meters, onsets, live BPM, LRC offset. Pure DOM, no framework.

import type { AudioFrame, BeatGrid, LyricsResult, NowPlayingInfo } from '../core/types';
import { SCENES, SCENE_IDS } from '../layers/background/scenes';
import './panel.css';
import { debugControls, visualInfo } from './visualInfo';

/** Background scenes the panel can force: every registered scene (id + meta.label), plus automatic */
/** Stage 5: decor kinds the panel can force (null = automatic, from the schedule) */
const DECOR_BUTTONS: [id: string | null, label: string][] = [
  [null, 'Süs: oto'], ['off', 'kapalı'], ['emoji-pop', 'emoji'], ['emoji-burst', 'patlama'], ['emoji-rain', 'yağmur'],
  ['silhouette', 'silüet'], ['sticker', 'çıkartma'], ['drawing', 'çizim'], ['follower', 'takipçi'], ['doodle', 'el çizimi'], ['dense', 'yoğun'], ['sparse', 'seyrek'],
];

const SCENE_BUTTONS: [id: string | null, label: string][] = [
  [null, 'Otomatik'], ...SCENE_IDS.map((id): [string, string] => [id, SCENES[id].meta.label]),
];

export interface DebugState {
  np: NowPlayingInfo | null;
  position: number; // song seconds (after offset)
  lyrics: LyricsResult | null;
  lyricsStatus: string;
  activeLine: number;
  activeWord: number;
  frame: AudioFrame | null;
  grid: BeatGrid | null;
  /** the grid is half of the estimated tempo (felt tempo of a slow song without drums) */
  tempoHalved?: boolean;
  beatPulse: number; // 0..1, decays after each beat
  onsetPulse: number; // 0..1
  offsetMs: number;
  /** package 8: automatic lyric sync, e.g. "sync +0.32s (conf .8)" */
  syncInfo?: string;
  audioStatus: string;
  devices: { id: string; label: string }[];
  deviceId: string | null;
  /** Stage 2: what the plan / Director chose for the line on screen (one line of text) */
  planInfo?: string;
}

export interface DebugCallbacks {
  onOffsetChange(ms: number): void;
  onDeviceChange(id: string): void;
  onStartAudio(): void;
}

const fmt = (s: number) => {
  if (!isFinite(s)) return '–';
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(2).padStart(5, '0')}`;
};

const SECTION_COLORS: Record<string, string> = {
  intro: '#8a8f98', verse: '#5b8def', chorus: '#ef6b5b', bridge: '#c78bf0', outro: '#8a8f98', instrumental: '#555',
};

export class DebugPanel {
  private root: HTMLElement;
  private el: Record<string, HTMLElement> = {};
  private renderedLyricsKey = '';
  private lineEls: HTMLElement[] = [];
  private lastActiveLine = -1;
  private lastActiveWord = -1;
  private wordEls: HTMLElement[] = [];
  private renderedDevicesKey = '';
  private renderedSwatches = '';

  private cb: DebugCallbacks;

  constructor(parent: HTMLElement, cb: DebugCallbacks) {
    this.cb = cb;
    this.root = document.createElement('div');
    this.root.className = 'dbg';
    this.root.innerHTML = `
      <section class="dbg-np">
        <img class="dbg-cover" alt="" />
        <div>
          <div class="dbg-title">Nothing playing</div>
          <div class="dbg-sub"></div>
          <div class="dbg-pos"></div>
        </div>
      </section>
      <section class="dbg-audio">
        <div class="dbg-row">
          <select class="dbg-device"></select>
          <button class="dbg-start">Start audio</button>
          <span class="dbg-astatus"></span>
        </div>
        <div class="dbg-meters">
          ${['rms', 'bass', 'mid', 'treble'].map((k) => `<div class="dbg-meter"><span>${k}</span><i data-k="${k}"></i></div>`).join('')}
        </div>
        <div class="dbg-row dbg-beat">
          <span class="dbg-dot dbg-onset" title="onset"></span>
          <span class="dbg-dot dbg-beatdot" title="beat"></span>
          <span class="dbg-bpm">BPM –</span>
        </div>
      </section>
      <section class="dbg-offset">
        <label>LRC offset <b class="dbg-offv">0 ms</b></label>
        <input type="range" min="-2000" max="2000" step="10" value="0" />
        <div class="dbg-row">
          ${[-100, -10, 10, 100].map((d) => `<button data-d="${d}">${d > 0 ? '+' : ''}${d}</button>`).join('')}
          <button data-d="0">reset</button>
        </div>
      </section>
      <section class="dbg-current">
        <div class="dbg-curline"></div>
        <div class="dbg-plan"></div>
        <div class="dbg-plan dbg-vis"></div>
        <div class="dbg-plan dbg-scene"><span class="dbg-sw"></span><span class="dbg-scenetxt"></span></div>
        <div class="dbg-row dbg-scenepick">
          ${SCENE_BUTTONS.map(([id, label]) => `<button data-scene="${id ?? ''}">${label}</button>`).join('')}
        </div>
        <div class="dbg-plan dbg-decor"></div>
        <div class="dbg-plan dbg-arc"></div>
        <div class="dbg-plan dbg-sig"></div>
        <div class="dbg-plan dbg-covertxt"></div>
        <div class="dbg-plan dbg-trans"></div>
        <div class="dbg-plan dbg-textmat"></div>
        <div class="dbg-plan dbg-ghost"></div>
        <div class="dbg-row dbg-decorpick">
          ${DECOR_BUTTONS.map(([id, label]) => `<button data-decor="${id ?? ''}">${label}</button>`).join('')}
        </div>
      </section>
      <section class="dbg-lyrics">
        <div class="dbg-lstatus"></div>
        <ol class="dbg-lines"></ol>
      </section>`;
    parent.appendChild(this.root);
    const q = (s: string) => this.root.querySelector(s) as HTMLElement;
    Object.assign(this.el, {
      cover: q('.dbg-cover'), title: q('.dbg-title'), sub: q('.dbg-sub'), pos: q('.dbg-pos'),
      device: q('.dbg-device'), start: q('.dbg-start'), astatus: q('.dbg-astatus'),
      onset: q('.dbg-onset'), beat: q('.dbg-beatdot'), bpm: q('.dbg-bpm'),
      offv: q('.dbg-offv'), range: q('.dbg-offset input'),
      curline: q('.dbg-curline'), plan: q('.dbg-plan'), vis: q('.dbg-vis'), sw: q('.dbg-sw'), scene: q('.dbg-scenetxt'), decor: q('.dbg-decor'), arc: q('.dbg-arc'), sig: q('.dbg-sig'), covertxt: q('.dbg-covertxt'), trans: q('.dbg-trans'), textmat: q('.dbg-textmat'), ghost: q('.dbg-ghost'), lstatus: q('.dbg-lstatus'), lines: q('.dbg-lines'),
    });
    for (const k of ['rms', 'bass', 'mid', 'treble']) this.el[k] = q(`i[data-k="${k}"]`);

    (this.el.range as HTMLInputElement).addEventListener('input', (e) =>
      this.cb.onOffsetChange(parseInt((e.target as HTMLInputElement).value, 10)));
    this.root.querySelectorAll<HTMLButtonElement>('.dbg-offset button').forEach((b) =>
      b.addEventListener('click', () => {
        const d = parseInt(b.dataset.d!, 10);
        const cur = parseInt((this.el.range as HTMLInputElement).value, 10);
        this.cb.onOffsetChange(d === 0 ? 0 : cur + d);
      }));
    const scenePick = this.root.querySelectorAll<HTMLButtonElement>('.dbg-scenepick button');
    const markScene = () => scenePick.forEach((b) => b.classList.toggle('on', (b.dataset.scene || null) === debugControls.scene));
    scenePick.forEach((b) => b.addEventListener('click', () => {
      debugControls.scene = b.dataset.scene || null;
      markScene();
    }));
    const decorPick = this.root.querySelectorAll<HTMLButtonElement>('.dbg-decorpick button');
    const markDecor = () => decorPick.forEach((b) => b.classList.toggle('on', (b.dataset.decor || null) === debugControls.decor));
    decorPick.forEach((b) => b.addEventListener('click', () => {
      debugControls.decor = b.dataset.decor || null;
      markDecor();
    }));
    markDecor();
    // the background layer may seed the control from `&scene=` on its first frame
    requestAnimationFrame(() => requestAnimationFrame(markScene));
    markScene();
    this.el.device.addEventListener('change', (e) => this.cb.onDeviceChange((e.target as HTMLSelectElement).value));
    this.el.start.addEventListener('click', () => this.cb.onStartAudio());

    // `d` toggles the overlay; the choice is remembered so a fullscreen session stays clean
    const HIDDEN_KEY = 'dbg-hidden';
    try { if (localStorage.getItem(HIDDEN_KEY) === '1') this.root.classList.add('hidden'); } catch { /* ignore */ }
    window.addEventListener('keydown', (e) => {
      if (e.key === 'd' && !e.metaKey && !(e.target instanceof HTMLInputElement)) {
        const hidden = this.root.classList.toggle('hidden');
        try { localStorage.setItem(HIDDEN_KEY, hidden ? '1' : '0'); } catch { /* ignore */ }
      }
    });
  }

  /** product UI: the panel is a developer tool, shown on request */
  get visible(): boolean { return !this.root.classList.contains('hidden'); }
  setVisible(v: boolean): void {
    this.root.classList.toggle('hidden', !v);
    try { localStorage.setItem('dbg-hidden', v ? '0' : '1'); } catch { /* ignore */ }
  }

  update(s: DebugState) {
    // Now playing
    const np = s.np;
    this.el.title.textContent = np ? np.title || '(untitled)' : 'Nothing playing';
    this.el.sub.textContent = np ? `${np.artist} — ${np.album}${np.bundleId ? `  ·  ${np.bundleId}` : ''}` : '';
    this.el.pos.textContent = np
      ? `${np.playing ? '▶' : '⏸'} ${fmt(s.position)} / ${fmt(np.duration)}`
      : '';
    const cover = this.el.cover as HTMLImageElement;
    const src = np?.artworkDataUrl ?? '';
    if (cover.getAttribute('src') !== src) {
      if (src) cover.setAttribute('src', src); else cover.removeAttribute('src');
    }

    // Audio
    this.el.astatus.textContent = s.audioStatus;
    const devKey = s.devices.map((d) => d.id).join('|') + '#' + s.deviceId;
    if (devKey !== this.renderedDevicesKey) {
      this.renderedDevicesKey = devKey;
      const sel = this.el.device as HTMLSelectElement;
      sel.innerHTML = s.devices.map((d) => `<option value="${d.id}">${escapeHtml(d.label || d.id)}</option>`).join('');
      if (s.deviceId) sel.value = s.deviceId;
    }
    const f = s.frame;
    for (const k of ['rms', 'bass', 'mid', 'treble'] as const) {
      this.el[k].style.transform = `scaleX(${f ? Math.min(1, Math.max(0, f[k])) : 0})`;
    }
    this.el.onset.style.opacity = String(0.15 + 0.85 * s.onsetPulse);
    this.el.beat.style.opacity = String(0.15 + 0.85 * s.beatPulse);
    const g = s.grid;
    this.el.bpm.textContent = g?.bpm ? `BPM ${g.bpm.toFixed(1)}${s.tempoHalved ? ` (½ × ${(g.bpm * 2).toFixed(0)})` : ''}  (conf ${(g.confidence * 100).toFixed(0)}%)` : 'BPM – (estimating)';

    // Offset
    const range = this.el.range as HTMLInputElement;
    if (parseInt(range.value, 10) !== s.offsetMs) range.value = String(s.offsetMs);
    this.el.offv.textContent = `${s.offsetMs > 0 ? '+' : ''}${s.offsetMs} ms${s.syncInfo ? ` · ${s.syncInfo}` : ''}`;

    // Lyrics
    this.el.lstatus.textContent = s.lyricsStatus;
    const ly = s.lyrics;
    const key = ly ? `${np?.title}|${np?.artist}|${ly.lines.length}|${ly.source}` : '';
    if (key !== this.renderedLyricsKey) {
      this.renderedLyricsKey = key;
      this.renderLines(ly);
      this.lastActiveLine = -1;
      this.lastActiveWord = -1;
    }
    if (s.activeLine !== this.lastActiveLine) {
      this.lineEls[this.lastActiveLine]?.classList.remove('active');
      const el = this.lineEls[s.activeLine];
      if (el) {
        el.classList.add('active');
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
      this.lastActiveLine = s.activeLine;
      this.lastActiveWord = -1;
      this.renderCurrentLine(ly, s.activeLine);
    }
    if (s.activeWord !== this.lastActiveWord) {
      this.wordEls[this.lastActiveWord]?.classList.remove('on');
      for (let i = 0; i < this.wordEls.length; i++) this.wordEls[i].classList.toggle('past', i < s.activeWord);
      this.wordEls[s.activeWord]?.classList.add('on');
      this.lastActiveWord = s.activeWord;
    }
    if (this.el.plan.textContent !== (s.planInfo ?? '')) this.el.plan.textContent = s.planInfo ?? '';
    // Stage 3: look + camera, reported by the PostFX / Camera layers themselves (Stage 6: + type system)
    const vis = [visualInfo.look, visualInfo.camera, visualInfo.type].filter(Boolean).join('  ·  ');
    if (this.el.vis.textContent !== vis) this.el.vis.textContent = vis;
    // Stage 4: background scene + palette roles (deep, mid, accent, glow, text, hero)
    if (this.el.scene.textContent !== visualInfo.scene) this.el.scene.textContent = visualInfo.scene;
    // Stage 5: the line's concept + what the decor layer drew for it
    const decorLine = [visualInfo.decor, visualInfo.sculpture].filter(Boolean).join('\n');
    if (this.el.decor.textContent !== decorLine) this.el.decor.textContent = decorLine;
    // package 1: song arc stage + the emblem's state
    if (this.el.arc.textContent !== visualInfo.arc) this.el.arc.textContent = visualInfo.arc;
    // package 1B: hook group + signature composition + title card
    if (this.el.sig.textContent !== visualInfo.signature) this.el.sig.textContent = visualInfo.signature;
    // package 2A: album-cover treatments + the instrumental moment playing
    if (this.el.covertxt.textContent !== visualInfo.cover) this.el.covertxt.textContent = visualInfo.cover;
    // Stage 6D: line-to-line transition in progress + the song's transition mix, paper polarity
    const trans = [visualInfo.transition, visualInfo.polarity].filter(Boolean).join('  ·  ');
    if (this.el.trans.textContent !== trans) this.el.trans.textContent = trans;
    // text materials (the lyric made of the scene's world) + the song's deliberate imperfections
    if (this.el.textmat.textContent !== visualInfo.textmat) this.el.textmat.textContent = visualInfo.textmat;
    // next-line preview after a breath (src/layers/text/ghost.ts)
    if (this.el.ghost.textContent !== visualInfo.ghost) this.el.ghost.textContent = visualInfo.ghost;
    const sw = visualInfo.palette.join(',');
    if (this.renderedSwatches !== sw) {
      this.renderedSwatches = sw;
      const names = ['deep', 'mid', 'accent', 'glow', 'text', 'hero'];
      this.el.sw.innerHTML = visualInfo.palette.map((c, i) => `<i title="${names[i]} ${c}" style="background:${c}"></i>`).join('');
    }
    // word glow follows the beat pulse so "word lights with the beat" is visible
    this.el.curline.style.setProperty('--beat', String(s.beatPulse));
  }

  private renderLines(ly: LyricsResult | null) {
    const ol = this.el.lines;
    ol.innerHTML = '';
    this.lineEls = [];
    if (!ly) return;
    if (!ly.lines.length && ly.plainText) {
      const li = document.createElement('li');
      li.className = 'plain';
      li.textContent = ly.plainText;
      ol.appendChild(li);
      return;
    }
    for (const l of ly.lines) {
      const li = document.createElement('li');
      li.innerHTML = `<span class="t">${fmt(l.start)}</span><span class="sec" style="background:${SECTION_COLORS[l.section]}">${l.section}</span><span class="g">g${l.groupId}</span><span class="tx">${escapeHtml(l.text) || '♪'}</span>`;
      ol.appendChild(li);
      this.lineEls.push(li);
    }
  }

  private renderCurrentLine(ly: LyricsResult | null, idx: number) {
    const c = this.el.curline;
    c.innerHTML = '';
    this.wordEls = [];
    const line = ly?.lines[idx];
    if (!line) return;
    for (const w of line.words) {
      const sp = document.createElement('span');
      sp.className = 'w' + (w.held ? ' held' : '');
      sp.title = `${w.start.toFixed(2)}–${w.end.toFixed(2)}s · ${w.syllables} syl · shift ${w.quantizeShiftMs.toFixed(0)} ms`;
      sp.textContent = w.text;
      c.appendChild(sp);
      this.wordEls.push(sp);
    }
    if (!line.words.length) c.textContent = line.text || '♪';
  }
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}
