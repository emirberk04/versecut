// Wiring: NowPlaying → LRCLIB → word timing → AudioEngine → debug panel (Stage 1)
//         lyrics → PlanBuilder → Director (every frame) → Stage layers (Stage 2).

import { NowPlaying, isTauri } from './core/nowplaying/NowPlaying';
import { AudioEngine, TAP_DEVICE_ID } from './core/audio/AudioEngine';
import { liveSpectrum } from './core/audio/bandHistory';
import { blackHolePresent, onTapStatus, tapOpenSettings, tapRelease, tapRequest, tapStatus, type TapStatus } from './core/audio/tap/TapSource';
import { playerName } from './core/nowplaying/players';
import { SourceGuard, type FallbackReason } from './core/audio/sourceGuard';
import { startAudioCompare } from './debug/audioCompare';
import { fetchLyrics, recordToLyrics, type LrclibRecord } from './core/lyrics/LyricsService';
import { WordAligner, createAlignWorker } from './core/align/WordAligner';
import { AlignModel } from './core/align/native';
import { applyTimes, type Composed } from './core/align/compose';
import type { LyricLine } from './core/types';
import { cacheGet, cachePut } from './core/nowplaying/cache';
import {
  activeLineAndWord, gridToSongTime, lyricSyllableRate, onsetsToSongTime, quantizeWords, songTimeAt, splitLineIntoWords, syllableSecForTempo, perfToSongTime,
} from './core/timing/wordTiming';
import type { DirectorFrame, LyricsResult, NowPlayingInfo, Plan, SongMood } from './core/types';
import { createDemoSource, isDemoMode } from './debug/demo';
import { DebugPanel, type DebugState } from './debug/panel';
import { SongLog } from './debug/songLog';
import { SYNC_DUMP, SyncDump } from './debug/syncDump';
import { AutoSync, type AutoSyncMode } from './core/sync/AutoSync';
import { createWorkerLagEngine } from './core/sync/WorkerLagEngine';
import { tasks } from './debug/tasks';
import { VocalActivity, type VocalSample } from './core/audio/vocal';
import { Director } from './director/Director';
import type { SongMusicEvents } from './director/musicState';
import { BackgroundLayer } from './layers/background/BackgroundLayer';
import { BandLayer } from './layers/band/BandLayer';
import { CameraLayer } from './layers/camera/CameraLayer';
import { CoverLayer } from './layers/cover/CoverLayer';
import { SculptureLayer } from './layers/sculpture/SculptureLayer';
import { DecorLayer } from './layers/decor/DecorLayer';
import { MoodEstimator, timbreEnergy } from './plan/mood';
import { TextLayer } from './layers/text/TextLayer';
import { getEntranceMeta, listEntrances } from './layers/text/entrances';
import { listLayouts } from './layers/text/layouts';
import { listTransitions } from './layers/text/transitions';
import { getMotionOverrides } from './debug/overrides';
import { buildPlan } from './plan/PlanBuilder';
import type { StyleFamily } from './plan/styleKit';
import { songSeed } from './plan/seed';
import { setLyricLanguage } from './core/text/language';
import { installFullscreenKeys } from './stage/fullscreen';
import { startBench } from './debug/bench';
import { startSelfCheck } from './debug/selfcheck';
import { perf } from './debug/perf';
import { PerfPanel } from './debug/perfPanel';
import { Stage } from './stage/Stage';
import { liveQuality } from './stage/qualityState';
import { getPaletteStore } from './layers/shared/paletteStore';
import { styleStore } from './style/store';
import { mountUI } from './ui/mount';
import { toggleFullscreen } from './stage/fullscreen';
import { engineStyleKey, type EngineStyle } from './plan/profile';
import { liveFlash } from './director/flashGovernor';
import { liveComfort, updateComfort } from './stage/comfort';
import { desktop } from './shell/desktop';
import type { TrackContext } from './layers/types';
import { dayIndex, idlePackId } from './shell/idle';
import { AUTO_PROFILE, resolveProfile } from './style/profile';
import { ClipExporter } from './export/ClipExporter';
import { InputTape } from './export/tape';
import { startClipAuto } from './export/auto';

// package 5: the packaged app has no address bar — `SARKI_QUERY="demo&perf" <binary>` hands the
// debug / benchmark URL flags in (Rust launch_query); one reload, only when the URL has none
if (isTauri() && !location.search) {
  void import('@tauri-apps/api/core')
    .then(({ invoke }) => invoke<string>('launch_query'))
    .then((q) => { if (q) location.search = `?${q.replace(/^\?/, '')}`; })
    .catch(() => undefined);
}

// a seek must still be a seek 300 ms later: Apple Music's one-update position bounces must not reset the analysis
const np = new NowPlaying({ seekConfirmMs: 300 });
const audio = new AudioEngine();
/** ?demo → synthetic track instead of Apple Music (see src/debug/demo.ts) */
const demo = isDemoMode() ? createDemoSource() : null;

// ---- stage: WebGL scene + layers, driven by the Director -------------------------------
const stage = new Stage(document.body);
const director = new Director({ isBigEntrance: (id) => !!getEntranceMeta(id)?.isBig, flash: liveFlash });
// background first: it publishes the palette of the frame (PaletteStore) the text then reads
stage.addLayer(new BackgroundLayer());
// band pilot (`&band=on` only): reads the palette the background just published
if (getMotionOverrides().band === 'on') stage.addLayer(new BandLayer());
stage.addLayer(new TextLayer());
// package 2A: the album cover as material + instrumental moments; after the text (reads its word
// boxes this frame), before the decor (which reads the cover pieces on screen); draws under both
stage.addLayer(new CoverLayer());
// after the text: it reads the word boxes the text publishes this frame; draws under the text (renderOrder)
stage.addLayer(new SculptureLayer());
stage.addLayer(new DecorLayer());
stage.addLayer(new CameraLayer());
const mood = new MoodEstimator();
/** 10-song test: what was decided per song + the listener's k/i marks (src/debug/songLog.ts) */
const songLog = new SongLog();
// an exception in the frame code must leave a trace (the picture may look frozen, the log would just stop)
stage.onError = (layer, e) => songLog.error(layer, e);
window.addEventListener('error', (e) => songLog.error('frame', e.error ?? e.message));
/** `&syncdump`: the heard spectrum per song, for the offline lyric-sync calibration */
const syncDump = SYNC_DUMP ? new SyncDump() : null;
installFullscreenKeys();
/** package 5: profiler overlay (`p` / `&perf`); costs nothing while off */
const perfPanel = new PerfPanel(stage.renderer);
perfPanel.extra = () => `${stage.quality.describe()}\nwarm-up ${stage.warmed < 0 ? 'pending' : `+${stage.warmed} programs`}`;
// ---- package 6A: the user's style profile + calm mode (src/style/store.ts) -----------------
/** the style the engine runs with now (profile + calm); a change re-plans the song live */
function currentStyle(): EngineStyle {
  // the idle picture (wallpaper, no song): its pack's scene / look / colours, always calm (src/shell/idle.ts)
  if (idleOn) return { profile: idleProfile(), calm: true };
  // package 9: on the desktop the picture is calm unless the user switched that off (src/shell/desktop.ts)
  return { profile: styleStore.activeProfile(), calm: styleStore.calm() || desktop.forceCalm };
}

// ---- the idle picture: the wallpaper while no song plays (src/shell/idle.ts, desktop.ts) ---------
/** the idle picture replaces the song now: no plan, its own clock and style */
let idleOn = false;
let idleT0 = 0;
let idlePackNow = '';
/** the loaded song's context for the layers (handed back when the idle picture ends) */
let songTrack: TrackContext | null = null;
function idleProfile() {
  const forced = new URLSearchParams(location.search).get('idle');
  const choice = forced && forced !== 'still' && forced !== 'on' ? forced : desktop.settings.idlePack;
  idlePackNow = idlePackId(choice, styleStore.activePackId(), (id) => styleStore.pack(id), dayIndex(new Date()));
  const pack = styleStore.pack(idlePackNow);
  return pack ? resolveProfile(pack.profile) : { ...AUTO_PROFILE };
}
let engineStyle = currentStyle();
let engineStyleKeyNow = engineStyleKey(engineStyle);
stage.setStyle(engineStyle, false);

if (import.meta.env.DEV) {
  Object.assign(window, {
    __vis: {
      stage, director, demo, styleStore,
      /** the palette roles on screen (scripts/pack-pictures.mjs) */
      roles: () => ({ ...getPaletteStore(stage.scene).roles }),
      /** console: `__vis.style({scenes:['riso'], looks:['kagit']})` previews a profile; `__vis.style(null)` clears */
      style(profile: Record<string, unknown> | null) {
        styleStore.setPreview(profile ? { id: 'console', name: { en: '', tr: '' }, tagline: { en: '', tr: '' }, builtIn: true, profile } as never : null);
      },
      calm(on: 'on' | 'off' | 'system') { styleStore.updateSettings({ calm: on }); },
      /** replay a real song's LRCLIB record on the demo clock (local debugging only) */
      song(meta: { title: string; artist: string; album?: string; genre?: string; duration: number; artworkDataUrl?: string | null }, record: LrclibRecord) {
        if (!demo) return;
        const info = { ...demo.info, ...meta };
        trackChanged(info);
        applyLyrics(info, recordToLyrics(record, meta.duration, 'cache'));
      },
    },
  });
}

const state: DebugState = {
  np: null, position: 0, lyrics: null, lyricsStatus: isTauri() ? 'Waiting for a music player…' : 'Not running in Tauri (no now-playing source)',
  activeLine: -1, activeWord: -1, frame: null, grid: null, beatPulse: 0, onsetPulse: 0,
  offsetMs: 0, audioStatus: 'audio stopped', devices: [], deviceId: null, planInfo: '',
};

const offsetKey = (i: NowPlayingInfo) => `lrc-offset:${i.artist}|${i.title}`;
/** package 8: the correction the automatic lyric sync agreed on for this song the last time it played */
const autoOffsetKey = (i: NowPlayingInfo) => `lrc-auto:${i.artist}|${i.title}`;

// ---- package 8: automatic lyric sync (src/core/sync) -------------------------------------
// `&autosync=off|force`, `&synctest=+0.8` (a hidden lyric error in seconds the aligner must find)
const syncParams = new URLSearchParams(location.search);
const autoSyncParam = syncParams.get('autosync');
const autoSync = new AutoSync((autoSyncParam === 'off' || autoSyncParam === 'force' ? autoSyncParam : 'auto') as AutoSyncMode);
// The correlations run in a worker (`&synceng=main`: inside the frame again, for A/B). The same
// worker posts a heartbeat: how long the main thread could not take it is the `busy` of a hitch.
const lagEngine = syncParams.get('synceng') === 'main' ? null : createWorkerLagEngine();
if (lagEngine) {
  autoSync.setEngine(lagEngine);
  lagEngine.onBeat = () => tasks.beat();
  lagEngine.beat(20);
}
if (syncParams.has('tasks')) tasks.installGlobal();
const syncTestMs = Math.round((parseFloat(syncParams.get('synctest') ?? '') || 0) * 1000);
let vocalActivity: VocalActivity | null = null;
let vocalBinHz = 0;
const vocalOut: VocalSample[] = [];
/** correction applied now, ms (on top of the user's offset) */
let autoOffsetMs = 0;
let syncBreath = true;
let syncSavedGoal = NaN;
/** the offset every lyric clock uses: the user's + the test error + the automatic correction */
const lyricOffsetMs = () => state.offsetMs - alignUserMs + syncTestMs + autoOffsetMs;

// ---- word aligner (src/core/align): word times measured from the song's own sound ----------
// `&align=off`. Once it has placed the words, they are on the player's own timeline: the
// automatic offset rests, and only a change the user makes from then on is added.
let aligner: WordAligner | null = null;
let aligned = false;
/** the part of the user's offset that the measured times already contain, ms */
let alignUserMs = 0;
/** the record's own lines (times before any correction) */
let recordLines: LyricLine[] = [];

const store = {
  get(k: string) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
};

const panel = new DebugPanel(document.getElementById('app')!, {
  onOffsetChange(ms) {
    state.offsetMs = Math.max(-5000, Math.min(5000, ms));
    offsetChangedAt = performance.now();
    if (state.np) store.set(offsetKey(state.np), String(state.offsetMs));
    lastQuantize = 0;
    autoSync.userAdjusted();
  },
  onDeviceChange(id) { void startAudio(id, { prompt: true }); },
  onStartAudio() { void startAudio(state.deviceId ?? undefined, { prompt: true }); },
});

// ---- audio -----------------------------------------------------------------
// Source order (package 7): the Core Audio process tap of the playing app when the system has it
// (macOS 14.2+) and recording system audio is allowed; else an input device — BlackHole, as before.
/** last status of the process tap from the Rust side (null outside Tauri) */
let tap: TapStatus | null = null;
/** `&audiosrc=tap|input` forces a source (debug); `none` starts no capture */
const audioSrcOverride = new URLSearchParams(location.search).get('audiosrc');
const INPUT_OK_KEY = 'audio:input-ok';
/** deviceId of the input that last worked (the guard's fallback target after BlackHole) */
const INPUT_LAST_KEY = 'audio:last-input';
/** package 8: leaves a tap that delivers nothing for a known input device, and comes back (sourceGuard.ts) */
const sourceGuard = new SourceGuard();
/** the user picked an input device in this launch: the guard does not second-guess that */
let inputPinned = false;
/** `&audiotest=tapsilence`: pretend the tap's samples are digital silence (exercises the guard's fallback) */
const fakeTapSilence = new URLSearchParams(location.search).get('audiotest') === 'tapsilence';
/** a BlackHole device is visible, or an input device worked here before */
let inputAvailable = store.get(INPUT_OK_KEY) === '1';
/** serialises startAudio calls (a status event can arrive while one is running) */
let audioStarting: Promise<void> = Promise.resolve();

function tapLabel(t: TapStatus): string {
  if (!t.running) return t.permission === 'undetermined' ? 'waiting for permission' : 'waiting for the tap';
  const who = t.target === 'global' ? 'all apps' : (t.targetBundles.map((b) => playerName(b) ?? b).filter((v, i, a) => a.indexOf(v) === i).join(', ') || 'player');
  return `${who} · ${Math.round(t.sampleRate)} Hz`;
}

function refreshAudioStatus() {
  if (audio.sourceKind !== 'tap' || !tap) return;
  const d = audio.tapDiagnostics;
  const lat = d?.latencyMeasured ? ` · ${audio.analysisLatencyMs.toFixed(0)} ms` : '';
  state.audioStatus = `system audio (tap) · ${tapLabel(tap)}${lat}${d && !d.direct ? ' · relayed' : ''}`;
}

/** An input device was used on this Mac before (so falling back to it will not surprise with a microphone prompt). */
async function inputKnown(): Promise<boolean> {
  if (store.get(INPUT_OK_KEY) === '1') return true;
  try { return (await audio.listInputDevices(false)).some((d) => d.label); } catch { return false; }
}

async function listDevices() {
  const devs = await audio.listInputDevices(false);
  const tapEntry = tap?.supported ? [{ id: TAP_DEVICE_ID, label: 'System audio (direct)' }] : [];
  state.devices = [...tapEntry, ...devs.map((d) => ({ id: d.deviceId, label: d.label + (d.isBlackHole ? ' ★' : '') }))];
}

/**
 * Start (or restart) the capture. No `deviceId` (or the tap's pseudo id) = automatic: the tap,
 * else the input fallback. `prompt`: the system's audio-recording dialog may be shown — true for
 * the user's own clicks and once at launch for a user who finished the first-run guide; the
 * guide itself asks with its own button. A microphone prompt is never caused automatically for
 * someone who has not used an input device before.
 * `guard`: the call comes from the source guard — 'fallback' leaves the (silent) tap for the
 * known input device and keeps the tap requested as a probe; 'return' goes back to the tap.
 */
interface StartAudioOptions { prompt?: boolean; guard?: { to: 'fallback'; reason: FallbackReason; silentMs: number } | { to: 'return'; afterMs: number } }
function startAudio(deviceId?: string, opts: StartAudioOptions = {}): Promise<void> {
  audioStarting = audioStarting.then(() => startAudioNow(deviceId, opts)).catch(() => undefined);
  return audioStarting;
}

async function startAudioNow(deviceId: string | undefined, opts: StartAudioOptions) {
  // `&audiosrc=none`: no capture at all (headless test runs: no permission dialog, no tap)
  if (audioSrcOverride === 'none') { state.audioStatus = 'audio off (audiosrc=none)'; return; }
  const wantInput = audioSrcOverride === 'input' || (!!deviceId && deviceId !== TAP_DEVICE_ID);
  const fallback = opts.guard?.to === 'fallback' ? opts.guard : null;
  if (!opts.guard) {
    // the user's own choice (or the launch): the guard starts from scratch
    sourceGuard.reset();
    inputPinned = wantInput && audioSrcOverride !== 'input';
  }
  try {
    if (!wantInput && !fallback) {
      tap = await tapStatus();
      if (tap?.supported) {
        if (tap.permission === 'granted' || (tap.permission === 'undetermined' && opts.prompt)) {
          tap = (await tapRequest(!!opts.prompt)) ?? tap;
          if (tap.permission !== 'denied') {
            if (audio.sourceKind !== 'tap') await audio.startTap();
            state.deviceId = TAP_DEVICE_ID;
            state.audioStatus = `system audio (tap) · ${tapLabel(tap)}`;
            songLog.event({
              t: 'audio', source: 'tap', permission: tap.permission, target: tap.target, bundles: tap.targetBundles, rate: tap.sampleRate,
              ...(tap.promptUnavailable ? { promptUnavailable: true } : {}),
              ...(opts.guard?.to === 'return' ? { reason: 'tap-back', afterMs: Math.round(opts.guard.afterMs) } : {}),
            });
            void listDevices();
            return;
          }
        }
        if (tap.permission === 'undetermined') {
          audio.stop();
          state.deviceId = null;
          state.audioStatus = 'system audio: permission not asked yet';
          return;
        }
        if (tap.permission === 'denied' && audioSrcOverride !== 'tap' && !(await inputKnown())) {
          audio.stop();
          state.deviceId = null;
          state.audioStatus = 'system audio recording is not allowed';
          return;
        }
        if (audioSrcOverride === 'tap') {
          audio.stop();
          state.audioStatus = `system audio: ${tap.permission}`;
          return;
        }
      }
    }
    // input device: BlackHole when there is one, else the default input (as before the tap).
    // The guard's fallback keeps the tap requested on the Rust side: its status is the probe
    // that tells when the tap is worth returning to.
    if (!fallback) void tapRelease();
    audio.stop();
    let wantId = wantInput ? deviceId : undefined;
    if (fallback) {
      // BlackHole when present, else the input that worked last — never an arbitrary microphone
      const devs = await audio.listInputDevices();
      const last = store.get(INPUT_LAST_KEY);
      wantId = devs.find((d) => d.isBlackHole)?.deviceId ?? devs.find((d) => d.deviceId === last)?.deviceId;
      if (!wantId) {
        inputAvailable = false;
        songLog.event({ t: 'audio', source: 'tap', reason: `${fallback.reason}; no input device to fall back to` });
        await audio.startTap();
        return;
      }
    }
    const r = await audio.startInput(wantId);
    state.deviceId = r.device.deviceId;
    state.audioStatus = `${r.fallback ? '⚠ no BlackHole, using ' : ''}${r.device.label} · ${r.sampleRate} Hz${fallback ? ` · fallback (${fallback.reason})` : ''}`;
    store.set(INPUT_OK_KEY, '1');
    if (r.device.deviceId) store.set(INPUT_LAST_KEY, r.device.deviceId);
    inputAvailable = true;
    songLog.event({
      t: 'audio', source: r.source, device: r.device.label, rate: r.sampleRate,
      ...(fallback ? { reason: fallback.reason, silentMs: Math.round(fallback.silentMs), tapPermission: tap?.permission ?? null, tapRunning: tap?.running ?? null, tapPeak: tap?.peak ?? null } : {}),
    });
    await listDevices();
  } catch (e) {
    state.audioStatus = `audio error: ${(e as Error).message}`;
  }
}

void onTapStatus((s) => {
  const prev = tap;
  tap = s;
  if (prev?.running !== s.running || prev?.generation !== s.generation) {
    songLog.event({ t: 'audio', source: 'tap', running: s.running, permission: s.permission, target: s.target, bundles: s.targetBundles, rate: s.sampleRate, restarts: s.restarts, error: s.error });
  }
  // the permission was decided while we wait (or revoked while running): re-evaluate the source
  if (prev && prev.permission !== s.permission && (s.permission === 'denied' || (s.permission === 'granted' && !audio.running))) {
    void startAudio();
  } else if (prev && prev.permission !== 'granted' && s.permission === 'granted' && sourceGuard.onFallback) {
    // allowed while the guard had moved to the input device: go back as soon as the tap is audible
    sourceGuard.trackChanged();
  }
  refreshAudioStatus();
});
/** Package 8: a few times a second — is the selected source alive? (sourceGuard.ts) */
let lastGuardTick = 0;
/** the guard's last decision (repeated in every song's `audio` record: the decision itself may fall between two songs) */
let lastGuardAction: Record<string, unknown> | null = null;
let lastInputScan = -Infinity;
function tickSourceGuard(now: number) {
  if (demo || now - lastGuardTick < 250) return;
  lastGuardTick = now;
  if (now - lastInputScan > 10_000) {
    lastInputScan = now;
    // Core Audio knows about BlackHole without microphone access; the page's list needs it for labels
    void Promise.all([blackHolePresent(), audio.listInputDevices(false)]).then(([bh, devs]) => {
      inputAvailable = bh || store.get(INPUT_OK_KEY) === '1' || devs.some((d) => d.isBlackHole);
    }).catch(() => undefined);
  }
  const source = audio.sourceKind;
  const action = sourceGuard.update({
    now, source, playing: !!state.np?.playing,
    audible: audio.signalPeak > 0 && !(fakeTapSilence && source === 'tap'),
    tap: tap && { supported: tap.supported, permission: tap.permission, promptUnavailable: !!tap.promptUnavailable, running: tap.running, peak: fakeTapSilence ? 0 : tap.peak },
    inputAvailable, pinned: inputPinned || audioSrcOverride === 'tap' || audioSrcOverride === 'input',
  });
  if (action.type !== 'none') lastGuardAction = { ...action, at: new Date().toISOString(), wasPlaying: !!state.np?.playing };
  if (action.type === 'fallback') void startAudio(undefined, { guard: { to: 'fallback', reason: action.reason, silentMs: action.silentMs } });
  else if (action.type === 'stuck') songLog.event({ t: 'audio', source: 'tap', reason: `${action.reason}; no input device to fall back to`, silentMs: Math.round(action.silentMs), permission: tap?.permission ?? null });
  else if (action.type === 'return') void startAudio(undefined, { guard: { to: 'return', afterMs: action.afterMs } });
}
audio.onBeat(() => { state.beatPulse = 1; });
audio.onOnset((o) => { state.onsetPulse = Math.min(1, 0.4 + o.strength * 0.3); });

// ---- lyrics ----------------------------------------------------------------
let lyricsAbort: AbortController | null = null;
/** words before quantize, per line (quantize is re-run as the grid improves) */
let baseWords: LyricsResult['lines'][number]['words'][] = [];
/** line-synced lyrics: syllable length the words were split with (re-split when the tempo is known) */
let splitSyllableSec = syllableSecForTempo(null);
/** sung syllables per second of the loaded lyrics (felt-tempo context); null without synced lyrics */
let syllableRate: number | null = null;

/** Build the edit plan for the loaded lyrics and hand it to the Director and the layers. */
function setPlan(plan: Plan | null) {
  if (idleOn) return; // the song's plan is rebuilt from planSource when the idle picture ends
  director.setPlan(plan);
  stage.setPlan(plan);
}

/** the plan's inputs (a live style change re-plans the same song from them) */
let planSource: { info: NowPlayingInfo; res: LyricsResult } | null = null;

function makePlan(info: NowPlayingInfo, res: LyricsResult): Plan | null {
  return res.synced ? buildPlan({
    lyrics: res,
    seed: songSeed(info.artist, info.title),
    genre: info.genre ?? null,
    title: info.title,
    registry: { entrances: listEntrances(), layouts: listLayouts(), transitions: listTransitions() },
    options: {
      forceTransition: getMotionOverrides().transition,
      forceSignature: getMotionOverrides().hooksig,
      titleDrop: getMotionOverrides().titlecard,
      intertitles: getMotionOverrides().inter,
      forceKit: getMotionOverrides().plankit as StyleFamily | undefined,
      style: engineStyle,
    },
  }) : null;
}

/**
 * Package 6A: the style profile / calm mode changed. The layers get the new style at once
 * (scene / look re-select with a crossfade after the mood lock); the song is re-planned under it
 * and handed over live — song time, mood, audio and now playing are kept, the line on screen
 * finishes in the old style, the next line enters in the new one.
 */
function styleChanged() {
  const next = currentStyle();
  const key = engineStyleKey(next);
  if (key === engineStyleKeyNow) return;
  engineStyle = next;
  engineStyleKeyNow = key;
  const t0 = performance.now();
  stage.setStyle(next, true);
  const t1 = performance.now();
  let tPlan = 0;
  if (planSource && !idleOn) {
    const plan = makePlan(planSource.info, planSource.res);
    tPlan = performance.now() - t1;
    director.setPlan(plan, { live: true });
    stage.setPlan(plan, { live: true });
  }
  const total = performance.now() - t0;
  const rec = { t: 'style-switch', key, calm: next.calm, stageMs: Math.round((t1 - t0) * 10) / 10, planMs: Math.round(tPlan * 10) / 10, totalMs: Math.round(total * 10) / 10 };
  songLog.event(rec);
  if (import.meta.env.DEV) console.info('[style]', rec);
}
styleStore.subscribe(() => styleChanged());
desktop.onStyle(() => styleChanged());
// another idle pack chosen (Settings, menu bar): the held idle frame is drawn again
desktop.subscribe(() => {
  if (!idleOn) return;
  const before = idlePackNow;
  styleChanged();
  if (idlePackNow !== before) stage.onTrackChange({ title: '', artist: '', album: '', seed: songSeed('idle', idlePackNow), artworkDataUrl: null, idle: true });
  desktop.redraw();
});

/** the idle picture starts / ends: the song's plan goes / comes back, the style swaps with a crossfade */
function idleChanged() {
  const on = desktop.idle;
  if (on === idleOn) return;
  if (on) {
    director.setPlan(null);
    stage.setPlan(null);
    idleOn = true;
    idleT0 = performance.now();
    styleChanged();
    // a track of its own: the layers reset (scene, palette with the pack's colours, camera) and draw no song
    stage.onTrackChange({ title: '', artist: '', album: '', seed: songSeed('idle', idlePackNow), artworkDataUrl: null, idle: true });
  } else {
    idleOn = false;
    styleChanged();
    stage.onTrackChange(songTrack);
    setPlan(planSource ? makePlan(planSource.info, planSource.res) : null);
  }
  songLog.event({ t: 'idle', on, pack: on ? idlePackNow : null });
}
desktop.onIdle(idleChanged);

function applyLyrics(info: NowPlayingInfo, res: LyricsResult) {
  tasks.time('lyrics+plan', () => applyLyricsNow(info, res));
}

function startAligner(info: NowPlayingInfo, res: LyricsResult) {
  recordLines = res.lines.map((l) => ({ ...l, words: l.words.map((w) => ({ ...w })) }));
  aligner?.setSong(`${info.artist}|${info.title}|${Math.round(info.duration)}`.toLowerCase(), res.synced && !demo ? recordLines : null, !!res.wordSynced, info.duration, state.offsetMs);
}

/** Measured word times arrived. What is on screen (or about to be) keeps the times it was set with. */
function applyMeasured(c: Composed, info: { shift: number; user: number; fromMemory: boolean }) {
  const res = state.lyrics;
  if (!res || res.lines.length !== c.words.length) return;
  const oldOffset = lyricOffsetMs();
  aligned = true;
  alignUserMs = info.user;
  autoOffsetMs = 0;
  // both clocks are exact here: the old times are carried onto the new one
  const by = (lyricOffsetMs() - oldOffset) / 1000;
  applyTimes(res.lines, baseWords, c, { by, at: state.position + by, all: info.fromMemory });
  if (c.share >= 0.7) res.wordSynced = true;
  lastQuantize = 0;
  syllableRate = lyricSyllableRate(res.lines);
  if (planSource?.res === res && !idleOn) {
    const plan = makePlan(planSource.info, res);
    director.setPlan(plan, { live: true });
    stage.setPlan(plan, { live: true });
  }
}

function applyLyricsNow(info: NowPlayingInfo, res: LyricsResult) {
  syllableRate = res.synced ? lyricSyllableRate(res.lines) : null;
  splitSyllableSec = syllableSecForTempo(null, syllableRate);
  if (!res.wordSynced) for (const l of res.lines) l.words = splitLineIntoWords(l, { maxSyllableSec: splitSyllableSec });
  baseWords = res.lines.map((l) => l.words);
  state.lyrics = res;
  // before any beat quantize touches the words: the aligner compares with the record's own timing
  // (`&synctest` runs neither read nor write it: a correction for an invented error is no memory to keep)
  const prior = syncTestMs ? 0 : parseFloat(store.get(autoOffsetKey(info)) ?? '') || 0;
  autoSync.setLyrics(res.synced ? res.lines : null, !!res.wordSynced, info.duration, prior);
  autoOffsetMs = Math.round(autoSync.state.applied * 1000);
  syncSavedGoal = autoSync.state.goal;
  setLyricLanguage(res.lines.length ? res.lines.map((l) => l.text) : res.plainText?.split('\n') ?? [], info.title);
  mood.setLyrics(res);
  lastQuantize = 0;
  planSource = { info, res };
  setPlan(makePlan(info, res));
  startAligner(info, res);
}

function trackChanged(info: NowPlayingInfo | null) {
  setLyricLanguage([], info?.title ?? ''); // until the lyrics come
  songLog.startTrack(info);
  syncDump?.startTrack(info ? `${info.artist}-${info.title}` : null);
  if (info) {
    // which audio source analysed this song (process tap / BlackHole / microphone) and its delay
    const d = audio.tapDiagnostics;
    songLog.event({
      t: 'audio', source: audio.sourceKind, player: info.bundleId ?? null, latencyMs: Math.round(audio.analysisLatencyMs),
      ...(sourceGuard.reason ? { fallback: sourceGuard.reason } : {}), ...(lastGuardAction ? { guard: lastGuardAction } : {}),
      ...(tap && audio.sourceKind === 'tap' ? { permission: tap.permission, target: tap.target, bundles: tap.targetBundles, rate: tap.sampleRate, underruns: d?.worklet?.underruns ?? null, stalls: d?.worklet?.stalls ?? null, direct: d?.direct ?? null } : {}),
    });
  }
  mood.setTrack(info && { genre: info.genre ?? null }); // reset before setPlan so no stale mood latches a camera style
  planSource = null;
  setPlan(null);
  songTrack = info && {
    title: info.title, artist: info.artist, album: info.album,
    seed: songSeed(info.artist, info.title), artworkDataUrl: info.artworkDataUrl,
  };
  // the idle picture keeps its own track until it ends (it hands this one over then)
  if (!idleOn) stage.onTrackChange(songTrack);
}

async function loadLyrics(info: NowPlayingInfo) {
  lyricsAbort?.abort();
  lyricsAbort = new AbortController();
  state.lyrics = null;
  baseWords = [];
  state.lyricsStatus = 'Fetching lyrics…';
  const key = `${info.artist}|${info.title}`;
  try {
    const res = await fetchLyrics(
      { title: info.title, artist: info.artist, album: info.album, duration: info.duration },
      lyricsAbort.signal,
    );
    if (!state.np || `${state.np.artist}|${state.np.title}` !== key) return; // track changed meanwhile
    applyLyrics(info, res);
    const chorus = res.lines.filter((l) => l.section === 'chorus').length;
    state.lyricsStatus = res.instrumental ? 'Instrumental' :
      !res.synced ? (res.plainText ? `Only unsynced lyrics (${res.source})` : 'No lyrics found') :
      `${res.lines.length} lines · ${res.wordSynced ? 'word-synced' : 'line-synced → syllable split'} · ${chorus} chorus lines · ${res.source}`;
    songLog.lyrics(res, state.lyricsStatus);
  } catch (e) {
    if ((e as Error).name !== 'AbortError') state.lyricsStatus = `Lyrics error: ${(e as Error).message}`;
  }
}

np.onTrackChange((info) => {
  // package 10: a clip of the old song cannot go on; what was captured belonged to it
  clip.trackChanged();
  tape.reset();
  logTasks(); // into the log of the song that just ended
  state.np = info;
  sourceGuard.trackChanged();
  audio.reset();
  syllableRate = null;
  tasks.time('track-change', () => trackChanged(info));
  // after the reset: a per-song pinned pack applies to the new song, not as a live re-plan of the old one
  styleStore.setSong(info ? `${info.artist}|${info.title}` : null);
  autoSync.setLyrics(null, false, 0);
  autoOffsetMs = 0;
  aligner?.setSong('', null, false, 0, 0);
  aligned = false;
  alignUserMs = 0;
  if (!info) { state.lyrics = null; state.lyricsStatus = 'Nothing playing'; return; }
  state.offsetMs = parseInt(store.get(offsetKey(info)) ?? '0', 10) || 0;
  void loadLyrics(info);
});
np.onSeek((_info, from, to) => {
  tape.cut();
  aligner?.cut();
  audio.reset({ keepKey: true, keepTempo: true });
  songLog.event({ t: 'seek', from: Math.round(from * 100) / 100, to: Math.round(to * 100) / 100 });
});
np.onPositionJump((from, to, raw) => songLog.event({
  t: 'jump', from: Math.round(from * 100) / 100, to: Math.round(to * 100) / 100,
  elapsed: raw.elapsedTime, hasTimestamp: raw.timestampEpochMs != null, playing: raw.playing, seq: raw.seq,
}));
np.onChange((info) => { state.np = info; mood.setGenre(info?.genre ?? null); });
// package 9: the wallpaper wakes / parks on player events too (its frame loop may be standing still)
np.onChange((info) => desktop.setPlaying(!!info, !!info?.playing));

// ---- package 10: clip export (src/export) -------------------------------------------------
/** the live inputs of the last minutes (a clip is rendered from them) */
const tape = new InputTape();
/** the song identity of the last live frame */
let lastMood: SongMood | null = null;
/** a clip is being rendered: the live loop keeps analysing but draws nothing */
let clipOffline = false;
const clip = new ClipExporter({
  isDemo: !!demo,
  isTauri: isTauri(),
  stage, director, tape,
  nowPlaying: () => state.np,
  lyrics: () => state.lyrics,
  plan: () => director.getPlan(),
  mood() {
    // demo in a hidden window (headless measurements): no live frame ever ran, so the identity
    // never locked — run the estimator's no-audio lock (12 s of playing) on a made-up clock
    if (demo && !lastMood?.locked) {
      let at = performance.now();
      for (let i = 0; i < 20 && !lastMood?.locked; i++) {
        at += 1000;
        lastMood = mood.update({ audio: null, grid: demo.grid(), key: null, playing: true, now: at, songTime: 30 + i });
      }
    }
    return lastMood;
  },
  comfort: () => ({ calm: liveComfort.calm, flashLimit: liveComfort.flashLimit }),
  ink() {
    const store = getPaletteStore(stage.scene);
    const c = store.roles.text;
    return { color: [c[0], c[1], c[2]], paper: store.paper > 0.5 };
  },
  audioSource: () => audio.sourceKind,
  demoInput: demo ? (t) => ({ grid: gridToSongTime(demo.grid(), demo.info, 0), music: demo.music(t), bpm: demo.grid().bpm ?? 120 }) : undefined,
  setOffline(on) {
    clipOffline = on;
    lastT = performance.now();
  },
  async playFrom(sec) {
    if (demo) { demo.seek(sec, true); return; }
    // lyric clock → the player's own position
    const position = Math.max(0, sec - lyricOffsetMs() / 1000);
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('now_playing_control', { action: 'seek', position });
    if (!state.np?.playing) await invoke('now_playing_control', { action: 'play' });
  },
});
// the playing song's audio is kept in memory for instant export unless the user switched that off
/** the heard sound is kept (in memory only) for clips and for the word aligner */
const applyKeep = () => void clip.keepAudio(store.get('clip:keep') !== '0' || (alignModel.status().state === 'ready' && alignModel.enabled()));
const alignModel = new AlignModel(store);
if (!demo && isTauri()) applyKeep();
if (!demo && isTauri() && syncParams.get('align') !== 'off') {
  alignModel.subscribe(() => {
    const on = alignModel.status().state === 'ready' && alignModel.enabled();
    applyKeep();
    if (on === !!aligner) return;
    if (!on) { aligner?.setSong('', null, false, 0, 0); aligner = null; return; }
    aligner = new WordAligner(alignModel.backend, createAlignWorker(), { get: cacheGet, put: cachePut });
    aligner.onTimes = applyMeasured;
    aligner.onPart = (e) => {
      songLog.event({ t: 'align', ms: e.ms, to: r2s(e.to), share: r2s(e.share), words: e.aligned, shift: e.shift === null ? null : r3s(e.shift), known: r2s(e.known) });
      state.syncInfo = `words ${Math.round(e.known * 100)}% measured · shift ${e.shift === null ? '—' : `${e.shift.toFixed(2)}s`}`;
    };
    aligner.onError = (why) => songLog.event({ t: 'align', error: why });
    if (planSource && state.np) startAligner(planSource.info, { ...planSource.res, lines: recordLines.length ? recordLines : planSource.res.lines });
  });
  void alignModel.refresh();
}

// ---- per-frame loop ----------------------------------------------------------
let lastQuantize = 0;
let lastAudioStatus = 0;
/** package 3: while the LRC offset is being tuned the lyric timing is in flux → no payoff moments */
let offsetChangedAt = -Infinity;
const OFFSET_SETTLE_MS = 5000;
let lastT = performance.now();
const r2s = (v: number) => Math.round(v * 100) / 100;
const r3s = (v: number) => Math.round(v * 1000) / 1000;

let lastHitchLog = 0;
/** main-thread task statistics (debug/tasks.ts) → song log: at every song change and every 30 s of playback */
let lastTasksLog = performance.now();
function logTasks() {
  lastTasksLog = performance.now();
  const stats = tasks.takeStats();
  if (Object.keys(stats).length) songLog.event({ t: 'tasks', eng: lagEngine?.remote ? 'worker' : 'main', ...(lagEngine?.failed ? { engFailed: lagEngine.failed } : {}), ms: stats });
}
/** window resizes (a fullscreen transition is a burst of them): rAF and timers pause through one — a hitch that is not ours */
let lastResizeAt = -Infinity;
let resizeLogTimer = 0;
window.addEventListener('resize', () => {
  const quiet = performance.now() - lastResizeAt > 1500;
  lastResizeAt = performance.now();
  const log = () => songLog.event({ t: 'resize', w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio });
  if (quiet) log();
  clearTimeout(resizeLogTimer);
  resizeLogTimer = window.setTimeout(log, 600);
});
/** main-thread time of the previous frame callback (ms): tells a slow frame from a block outside it */
let lastWorkMs = 0;
/**
 * Was the main thread itself blocked during a frame gap, or was it free and the frame callback
 * simply not delivered (compositor / GPU process / display link)? A 10 ms timer keeps the longest
 * pause between two of its own ticks since the last frame: ≈ the gap → something ran on the main
 * thread (script outside the frame callback, GC, layout); ≈ 10 → the thread was idle.
 */
let heartbeatAt = performance.now();
let heartbeatMaxGap = 0;
setInterval(() => {
  const t = performance.now();
  if (t - heartbeatAt > heartbeatMaxGap) heartbeatMaxGap = t - heartbeatAt;
  heartbeatAt = t;
}, 10);
function frame(now: number) {
  const workStart = performance.now();
  perf.frameBegin();
  // stutter evidence for the song log: a frame gap > 45 ms while playing (≤ 2/s logged).
  // `work` = how long the previous frame's own code ran; a big gap with small work means the
  // block happened outside the frame (other JS, GC, an upload flush, the system).
  const gapMs = now - lastT;
  const busyMs = tasks.takeBusy();
  if (gapMs > 45 && (demo ? demo.info : np.info)?.playing && now - lastHitchLog > 500 && !document.hidden && !desktop.quiet(now)) {
    lastHitchLog = now;
    // the longest of our own measured tasks inside the gap (the frame before it is `work`)
    const own = tasks.longestSince(workStart - gapMs, 'frame');
    songLog.event({
      t: 'hitch', ms: Math.round(gapMs), work: Math.round(lastWorkMs),
      // longest pause of the main thread's own 10 ms timer inside the gap (see heartbeat above; the timer may itself be
      // pending → include "now"). NOT proof of a busy thread: the system throttles timers too when it stops driving the page.
      blocked: Math.round(Math.max(heartbeatMaxGap, performance.now() - heartbeatAt)),
      // how long the main thread really could not run (worker heartbeat, debug/tasks.ts): ≈ 20 = it was free
      busy: busyMs === null ? null : Math.round(busyMs),
      ...(own ? { own: own.label, ownMs: Math.round(own.ms) } : {}),
      ...(workStart - lastResizeAt < 2500 ? { resize: true } : {}),
      q: liveQuality.level, probe: stage.quality.probing,
      warm: stage.warmed, audio: audio.running, scene: stage.scene.userData.sceneLink?.id ?? null,
    });
  }
  heartbeatMaxGap = 0;
  const dt = Math.min(0.1, (now - lastT) / 1000);
  lastT = now;
  state.np = demo ? demo.info : np.info;
  if (audio.running) {
    // felt tempo: slow songs without drums are read at half the estimated tempo (feltTempo.ts)
    const st = mood.stats;
    audio.setTempoContext({ energy: timbreEnergy(st), seconds: mood.timbreSeconds, syllableRate });
    state.frame = audio.update(now);
    // package 11D: the spectrum of this frame for the scenes that draw the music (pulsar-ridges)
    liveSpectrum.publish(audio.spectrumDb, audio.binHz, now);
    if (syncDump && state.np && audio.spectrumDb) {
      const dumpT0 = performance.now();
      syncDump.frame(audio.spectrumDb, audio.binHz, perfToSongTime(state.np, now - audio.analysisLatencyMs), state.np.playing);
      tasks.add('syncdump', performance.now() - dumpT0, dumpT0);
    }
    state.grid = audio.getBeatGrid();
    state.tempoHalved = audio.tempoHalved;
    // package 8: the vocal-like level of what was just heard, filed under its player position
    const spec = audio.spectrumDb;
    if (spec && state.np && !demo) {
      if (!vocalActivity || vocalBinHz !== audio.binHz) {
        vocalBinHz = audio.binHz;
        vocalActivity = new VocalActivity(Math.round(vocalBinHz * spec.length * 2), spec.length * 2);
      }
      const vocalT0 = performance.now();
      vocalOut.length = 0;
      vocalActivity.push(spec, now - audio.analysisLatencyMs, vocalOut);
      if (state.np.playing) for (const s of vocalOut) autoSync.observe(perfToSongTime(state.np, s.t), s.v);
      tasks.add('vocal', performance.now() - vocalT0, vocalT0);
    }
  }
  if (state.np && !demo) aligner?.tick(Date.now() - (performance.now() - now), perfToSongTime(state.np, now), state.np.playing && audio.running);
  if (state.np && !demo && !aligned) {
    const before = autoOffsetMs;
    const syncT0 = performance.now();
    const applied = autoSync.update({
      position: perfToSongTime(state.np, now - (audio.running ? audio.analysisLatencyMs : 0)), playing: state.np.playing && audio.running,
      userOffset: (state.offsetMs + syncTestMs) / 1000, breath: syncBreath, dt,
    });
    tasks.add('autosync', performance.now() - syncT0, syncT0);
    autoOffsetMs = Math.round(applied * 1000);
    if (Math.abs(autoOffsetMs - before) > 100) { offsetChangedAt = now; lastQuantize = 0; } // a jump: timing in flux
    const ss = autoSync.state;
    for (const e of autoSync.takeEstimates()) {
      songLog.event({
        t: 'sync', at: r2s(e.at), lag: e.offset === null ? null : r3s(e.offset), score: r3s(e.score), second: r3s(e.second), z: r2s(e.z),
        vocal: r2s(e.vocalSec), onsets: e.onsets, heard: r2s(e.heardSec), ok: e.usable, why: e.reject, ...(e.wide ? { wide: true } : {}),
        // what computing this estimate (with its wide look, if any) cost, and where: w = worker, m = main thread
        ms: r2s(autoSync.lastComputeMs), eng: lagEngine?.remote ? 'w' : 'm',
        applied: r3s(ss.applied), goal: r3s(ss.goal), conf: r2s(ss.confidence), status: ss.status, user: state.offsetMs, test: syncTestMs || undefined,
      });
    }
    if (ss.goal !== syncSavedGoal && ss.agreed !== null) {
      syncSavedGoal = ss.goal;
      if (!syncTestMs) store.set(autoOffsetKey(state.np), ss.goal.toFixed(3));
    }
    state.syncInfo = ss.status === 'off' ? 'sync off' : ss.status === 'no-lyrics' ? 'sync —'
      : ss.agreed === null && Math.abs(ss.applied) < 1e-3 ? `sync — (${ss.status}, conf ${ss.confidence.toFixed(1)})`
        : `sync ${ss.applied >= 0 ? '+' : ''}${ss.applied.toFixed(2)}s (conf ${ss.confidence.toFixed(1)}${ss.status === 'locked' ? '' : ', ' + ss.status})`;
  }
  if (demo) state.grid = demo.grid(); // synthetic 120 BPM grid, locked to the demo clock
  state.position = songTimeAt(state.np, now, lyricOffsetMs());

  if (now - lastAudioStatus > 1000) { lastAudioStatus = now; refreshAudioStatus(); }
  tickSourceGuard(now);
  // re-quantize words to the live beat grid about once a second
  const ly = state.lyrics;
  if (ly?.synced && state.np && state.grid && now - lastQuantize > 1000) {
    lastQuantize = now;
    const quantizeT0 = performance.now();
    const g = gridToSongTime(state.grid, state.np, lyricOffsetMs());
    const on = onsetsToSongTime(audio.getOnsetTimes(now - 30_000), state.np, lyricOffsetMs());
    const maxShift = ly.wordSynced ? 40 : 120;
    // line-synced: re-split at the live tempo's syllable length once the grid is trusted
    if (!aligned && !ly.wordSynced && state.grid.bpm && state.grid.confidence >= 0.35) {
      const sylSec = syllableSecForTempo(state.grid.bpm, syllableRate);
      if (Math.abs(sylSec - splitSyllableSec) > 0.015) {
        splitSyllableSec = sylSec;
        baseWords = ly.lines.map((l) => splitLineIntoWords(l, { maxSyllableSec: sylSec }));
      }
    }
    ly.lines.forEach((l, i) => {
      const base = baseWords[i] ?? l.words;
      l.words = base[0]?.measured ? base : quantizeWords(base, g, on, maxShift);
    });
    tasks.add('quantize', performance.now() - quantizeT0, quantizeT0);
  }

  if (ly?.synced) {
    const a = activeLineAndWord(ly.lines, state.position);
    state.activeLine = a.lineIndex;
    state.activeWord = a.wordIndex;
  } else {
    state.activeLine = state.activeWord = -1;
  }

  // Director: plan + song position + beat grid (moved onto the song timeline) → frame → layers
  const songGrid = state.np && state.grid ? gridToSongTime(state.grid, state.np, lyricOffsetMs()) : null;
  const playing = !!state.np?.playing;
  desktop.setPlaying(!!state.np, playing);
  const key = audio.getKey();
  const m = mood.update({ audio: state.frame, grid: state.grid, key, playing, now, songTime: state.position });
  // package 2B: musical events — the demo's script, else the live detector moved onto the song timeline
  let music: SongMusicEvents | null = null;
  if (demo) music = demo.music(state.position);
  else if (audio.running && state.np) {
    const ev = audio.getMusicEvents();
    const toSong = (sec: number | null) => (sec === null ? null : perfToSongTime(state.np!, sec * 1000, lyricOffsetMs()));
    music = {
      build: ev.build, buildSince: toSong(ev.buildSince), silence: ev.silence, silenceAt: toSong(ev.silenceAt),
      dropAt: toSong(ev.dropAt), dropStrength: ev.dropStrength, dropSeq: ev.dropSeq,
    };
  }
  // package 10: what drove this frame, kept for a clip rendered later (src/export/tape.ts)
  lastMood = m;
  const lyricsTrusted = now - offsetChangedAt > OFFSET_SETTLE_MS;
  if (!demo && state.np) {
    if (!playing) tape.cut();
    else {
      tape.push({
        epochMs: Date.now() - (performance.now() - now), songTime: state.position, grid: songGrid,
        audio: state.frame ? { ...state.frame, timbre: state.frame.timbre ? { ...state.frame.timbre } : state.frame.timbre } : null,
        mood: m ? { ...m } : null, music, lyricsTrusted,
      });
    }
  }
  clip.tick();
  if (clipOffline) {
    // a clip is being rendered from the tape: the stage and the Director belong to the exporter;
    // the analysis above keeps listening so the live picture picks up where the song is
    lastWorkMs = performance.now() - workStart;
    desktop.schedule(frame);
    return;
  }
  // package 6A: comfort settings (calm eases in / out over ~0.6 s, text size relayouts)
  const comfortSet = styleStore.settings();
  // (on the desktop the flash protection cannot be off)
  updateComfort({ calmOn: engineStyle.calm, flashLimit: comfortSet.flashLimit || desktop.onDesktop, textScale: comfortSet.textScale }, dt);
  // the idle picture runs on its own clock, with nothing heard and no song (its scene and look were chosen up front)
  const df = idleOn ? director.update({
    songTime: (now - idleT0) / 1000, playing: true, grid: null, audio: null, mood: null, music: null, lyricsTrusted,
    comfort: { calm: liveComfort.calm, flashLimit: liveComfort.flashLimit },
  }) : director.update({
    songTime: state.position, playing, grid: songGrid, audio: state.frame, mood: m, music,
    lyricsTrusted,
    comfort: { calm: liveComfort.calm, flashLimit: liveComfort.flashLimit },
  });
  // package 3: payoff decisions (candidate, evidence, verdict) → song log
  for (const rec of director.getPayoffs().takeRecords()) songLog.event(rec as Record<string, unknown> & { t: string });
  syncBreath = df.lines.length === 0;
  stage.render(df);
  perf.frameEnd();
  perfPanel.update(now);
const logT0 = performance.now();
    songLog.frame(df, {
    bpm: df.beat.bpm, bpmConf: df.beat.confidence, rms: state.frame?.rms ?? null,
    style: director.cameraStyle().id, offsetMs: state.offsetMs, autoMs: autoOffsetMs,
    stats: mood.stats, audioEnergy: mood.audioEnergy, keyConf: key.confidence, rawBpm: audio.running ? audio.getRawBeatGrid().bpm : (state.grid?.bpm ?? null), rawBpmConf: state.grid?.confidence ?? 0, tempoHalved: audio.tempoHalved, syllableRate,
  });
  tasks.add('songlog', performance.now() - logT0, logT0);
  state.planInfo = describeFrame(df);
  if (demo && df.beat.locked && df.beat.phase < 0.08) state.beatPulse = 1;

  state.beatPulse = Math.max(0, state.beatPulse - dt * 5);
  state.onsetPulse = Math.max(0, state.onsetPulse - dt * 6);
  panel.update(state);
  lastWorkMs = performance.now() - workStart;
  tasks.add('frame', lastWorkMs, workStart);
  if (playing && now - lastTasksLog > 30_000) logTasks();
  desktop.schedule(frame); // every frame, throttled or parked: src/shell/desktop.ts
}

/** One line for the debug panel: what the plan / Director decided for the line on screen. */
function describeFrame(f: DirectorFrame): string {
  const l = f.lines[0];
  const m = f.mood;
  const moodTxt = m ? `mood ${director.cameraStyle().id} · E ${m.energy.toFixed(2)} V ${m.valence.toFixed(2)} · ${m.key ?? m.mode ?? '?'} · ${m.genres.join('/') || 'no genre'} · conf ${m.confidence.toFixed(2)}${m.locked ? ' 🔒' : ''}\n` : '';
  // package 2B: build / silence / last drop / instrumental window
  const mu = f.music;
  const muTxt = mu && (mu.build > 0 || mu.silence > 0 || mu.dropAt !== null || mu.instrumental)
    ? ` · music${mu.build > 0 ? ` build ${mu.build.toFixed(2)}` : ''}${mu.silence > 0 ? ` SILENCE ${mu.silence.toFixed(1)}` : ''}${mu.dropAt !== null ? ` drop @${mu.dropAt.toFixed(1)} s ×${mu.dropStrength.toFixed(2)}${mu.dropReaction ? ` ${mu.dropReaction}` : ''}` : ''}${mu.instrumental ? ` instr ${mu.instrumental.kind ?? ''} ${Math.round(mu.instrumental.progress * 100)} %` : ''}`
    : '';
  // package 3: the payoff in progress, else the next candidate
  const po = mu?.payoff;
  const nextPo = po ? null : director.getPayoffs().next(f.time);
  const poTxt = po
    ? ` · PAYOFF ${po.phase} ×${po.strength.toFixed(2)} ${po.source}${po.lineIndex >= 0 ? ` L${po.lineIndex}:${po.wordIndex}` : ''} @${po.at.toFixed(1)} s${po.verdict ? ` ${po.verdict}` : ''}${po.reaction ? ` cam ${po.reaction}` : ''}`
    : nextPo ? ` · next payoff ${nextPo.candidate.source} L${nextPo.candidate.lineIndex} @${nextPo.at.toFixed(1)} s ~${nextPo.expected.toFixed(2)}` : '';
  const tail = `trauma ${f.trauma.toFixed(2)} · big ${f.bigMove.remaining}${f.bigMove.owner ? ` (${f.bigMove.owner})` : ''}${muTxt}${poTxt}`;
  if (!l) return moodTxt + (director.getPlan()?.lines.length ? `breath · ${f.section ?? '–'} · ${tail}` : '');
  const p = l.plan;
  const hero = l.words[l.heroWordIndex]?.text ?? '–';
  const tr = f.lines.find((x) => x.transition)?.transition;
  const flags = [
    p.flags.isLastChorus && 'last chorus', p.flags.breathBefore && 'breath before', l.phase === 'exit' && !tr && 'exit',
    tr && `transition ${tr.id} ${tr.progress.toFixed(2)}`,
    f.worldRoll ? `world ${Math.round((f.worldRoll * 180) / Math.PI)}°` : '',
  ].filter(Boolean).join(', ');
  return moodTxt + `${p.section} · layout ${p.layoutId} · in ${p.entrance.id} ${p.entrance.durationBeats}b / hero ${p.heroEntrance.id} ${p.heroEntrance.durationBeats}b · hero "${hero}" · intensity ${p.intensity.toFixed(2)}${flags ? ` · ${flags}` : ''} · ${tail}`;
}

if (demo) {
  state.np = demo.info;
  state.lyricsStatus = 'Demo track (Space = play/pause, ←/→ = seek, R = restart)';
  trackChanged(demo.info);
  styleStore.setSong(`${demo.info.artist}|${demo.info.title}`);
  applyLyrics(demo.info, demo.lyrics);
  desktop.setPlaying(true, !!demo.info.playing); // the demo has no player events to wake a parked wallpaper
} else {
  void np.start();
}
// the system's audio-recording dialog: at launch only for someone past the first-run guide (the
// guide asks with its own button); getUserMedia may need a user gesture, "Start audio" retries
void startAudio(undefined, { prompt: styleStore.settings().onboarded || audioSrcOverride === 'tap' });
// `&audiocmp`: analyse the tap and the BlackHole input side by side and log the difference
if (new URLSearchParams(location.search).has('audiocmp')) startAudioCompare({ main: audio, songTitle: () => state.np?.title ?? null });
// package 9: desktop wallpaper mode — quality cap while covered, audio released while nothing is drawn
desktop.attach({
  quality: stage.quality,
  releaseAudio: () => { audio.stop(); void tapRelease(); state.audioStatus = 'audio released (wallpaper idle)'; },
  resumeAudio: () => { void startAudio(inputPinned ? state.deviceId ?? undefined : undefined); },
});
desktop.schedule(frame);
// package 5: `?selfcheck` reports what works inside the packaged app (src/debug/selfcheck.ts)

startSelfCheck({
  renderer: stage.renderer,
  state: () => ({
    nowPlaying: state.np && {
      hasTitle: !!state.np.title, hasArtist: !!state.np.artist, hasAlbum: !!state.np.album, duration: Math.round(state.np.duration),
      playing: state.np.playing, hasArtwork: !!state.np.artworkDataUrl, bundleId: state.np.bundleId ?? null, position: Math.round(state.position),
    },
    audio: state.audioStatus, audioRunning: audio.running, audioRms: state.frame?.rms ?? null, devices: state.devices.map((d) => d.label),
    audioSource: audio.sourceKind, tap, tapStream: audio.tapDiagnostics, latencyMs: Math.round(audio.analysisLatencyMs * 10) / 10, audioContext: audio.contextState,
    bpm: state.grid?.bpm ?? null, lyrics: state.lyricsStatus, plan: !!director.getPlan(), quality: stage.quality.describe(), warmed: stage.warmed,
  }),
});
// package 5: `?demo&bench=<suite>` runs the frame-cost benchmark (src/debug/bench.ts)
if (demo) {
  startBench({
    renderer: stage.renderer,
    seek: (sec, playing) => demo.seek(sec, playing),
    changeTrack(variant) {
      const info = { ...demo.info, title: `${demo.info.title} ${variant}` };
      trackChanged(info);
      applyLyrics(info, demo.lyrics);
    },
    quality: () => stage.quality.describe(),
  });
}

// ---- product interface (src/ui) ---------------------------------------------------------
mountUI({
  isDemo: !!demo,
  isTauri: isTauri(),
  nowPlaying: () => state.np,
  position: () => state.position,
  palette: () => getPaletteStore(stage.scene).roles,
  lyrics() {
    const t = state.lyricsStatus;
    const ly = state.lyrics;
    const status = ly ? (ly.instrumental ? 'instrumental' : ly.synced ? 'synced' : ly.plainText ? 'unsynced' : 'not-found')
      : /error/i.test(t) ? 'error' : /Fetching/.test(t) ? 'loading' : 'none';
    return { status, text: t };
  },
  audio() {
    const err = /^audio error: (.*)$/.exec(state.audioStatus);
    return {
      running: audio.running, level: state.frame?.rms ?? 0,
      blackHole: !!state.devices.find((d) => d.id === state.deviceId)?.label.endsWith('★'),
      deviceId: state.deviceId, status: state.audioStatus, error: err ? err[1] : (audio.sourceKind === 'tap' ? tap?.error ?? null : null),
      source: audio.sourceKind,
      permission: tap ? tap.permission : 'unsupported',
      // the tap graph exists but the system delivers nothing yet (permission pending, tap starting)
      waiting: audio.sourceKind === 'tap' && !tap?.running,
      promptUnavailable: !!tap?.promptUnavailable && tap.permission === 'undetermined',
      fallback: sourceGuard.reason,
    };
  },
  async listAudioDevices() {
    const devs = await audio.listInputDevices(false);
    return devs.map((d) => ({ id: d.deviceId, label: d.label, isBlackHole: d.isBlackHole }));
  },
  startAudio: (id) => startAudio(id, { prompt: true }),
  requestAudioPermission: () => startAudio(undefined, { prompt: true }),
  openAudioPermissionSettings: () => tapOpenSettings(),
  offsetMs: () => state.offsetMs,
  setOffsetMs(ms) {
    state.offsetMs = Math.max(-5000, Math.min(5000, Math.round(ms)));
    offsetChangedAt = performance.now();
    if (state.np) store.set(offsetKey(state.np), String(state.offsetMs));
    lastQuantize = 0;
    autoSync.userAdjusted();
  },
  setDebugPanel: (v) => panel.setVisible(v),
  debugPanelVisible: () => panel.visible,
  toggleFullscreen,
  setViewInset: (inset) => stage.setViewInset(inset),
  clip: {
    exporter: clip,
    lines: () => (state.lyrics?.synced ? state.lyrics.lines : []),
    hookLines: () => director.getPlan()?.hook?.lineIndices ?? null,
    setKeep(on) { store.set('clip:keep', on ? '1' : '0'); applyKeep(); },
  },
  wordSync: !demo && isTauri() ? alignModel : undefined,
  shell: desktop.available ? {
    settings: () => desktop.settings, update: (patch) => desktop.update(patch), subscribe: (fn) => desktop.subscribe(fn),
    loginItem: () => desktop.loginItem, setLoginItem: (on) => desktop.setLoginItem(on),
  } : undefined,
});
// package 10: `?demo&clip=vertical,1080,60,44,52` exports that range by itself (src/export/auto.ts)
startClipAuto(clip, () => !!lastMood?.locked);
