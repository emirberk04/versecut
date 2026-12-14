// `&audiocmp` (debug): analyses the BlackHole input next to the app's own audio source (the
// process tap) on the same song and logs how the two compare — BPM, grid confidence, beat phase,
// onset times and the raw delay between the two capture paths (cross-correlation of the two
// analysers' waveforms) — to `test-logs/audiocmp_<date>.jsonl` every 2 s.
// Needs BlackHole in the output path (Multi-Output Device) so both paths hear the same audio.
import { AudioEngine } from '../core/audio/AudioEngine';
import { tapStatus, type TapStatus } from '../core/audio/tap/TapSource';

const XCORR_FFT = 8192;
const MAX_LAG = 2400; // ± 50 ms at 48 kHz (kept small: the search runs on the main thread)
const STEP = 4; // decimation of the correlation sum

/**
 * Lag (in samples) of `b` behind `a` that maximises their correlation, with the normalised
 * correlation at that lag. Positive = `b` is the more delayed path.
 */
export function bestLag(a: Float32Array, b: Float32Array, maxLag: number, step = 1): { lag: number; corr: number } {
  const n = Math.min(a.length, b.length);
  let best = -Infinity;
  let lag = 0;
  let ea = 0;
  for (let i = maxLag; i < n - maxLag; i += step) ea += a[i] * a[i];
  for (let l = -maxLag; l <= maxLag; l++) {
    let sum = 0;
    let eb = 0;
    for (let i = maxLag; i < n - maxLag; i += step) {
      const y = b[i + l];
      sum += a[i] * y;
      eb += y * y;
    }
    const c = ea > 0 && eb > 0 ? sum / Math.sqrt(ea * eb) : 0;
    if (c > best) { best = c; lag = l; }
  }
  return { lag, corr: best };
}

const r1 = (v: number | null | undefined) => (v == null || Number.isNaN(v) ? null : Math.round(v * 10) / 10);

export function startAudioCompare(opts: { main: AudioEngine; songTitle(): string | null }): void {
  const other = new AudioEngine();
  const file = `audiocmp_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}`;
  let invoke: ((cmd: string, args: Record<string, unknown>) => Promise<unknown>) | null = null;
  void import('@tauri-apps/api/core').then((m) => { invoke = m.invoke; }).catch(() => undefined);
  const log = (rec: Record<string, unknown>) => {
    if (invoke) void invoke('test_log_append', { file, lines: [JSON.stringify(rec)] }).catch(() => undefined);
    else console.info('[audiocmp]', rec);
  };

  let xa: AnalyserNode | null = null;
  let xb: AnalyserNode | null = null;
  let mainSource: string | null = null;
  const bufA = new Float32Array(XCORR_FFT);
  const bufB = new Float32Array(XCORR_FFT);
  let started = false;
  let lastLog = 0;
  let logs = 0;
  const stallTest = new URLSearchParams(location.search).get('audiocmp') === 'stall';
  let tapNow: TapStatus | null = null;

  const tick = (now: number) => {
    requestAnimationFrame(tick);
    const main = opts.main;
    if (!started && main.running) {
      started = true;
      other.startInput().then((r) => log({ t: 'start', main: main.sourceKind, other: r.source, device: r.device.label, rate: r.sampleRate }))
        .catch((e) => log({ t: 'error', msg: String((e as Error).message) }));
    }
    if (!other.running || !main.running) return;
    other.update(now);
    if (main.sourceKind !== mainSource) { mainSource = main.sourceKind; xa = null; }
    xa ??= main.createDebugAnalyser(XCORR_FFT);
    xb ??= other.createDebugAnalyser(XCORR_FFT);
    if (now - lastLog < 2000 || !xa || !xb) return;
    lastLog = now;
    // `&audiocmp=stall`: block the main thread for 150 ms every 10 s — does the audio keep flowing?
    if (stallTest && ++logs % 5 === 0) {
      const until = performance.now() + 150;
      while (performance.now() < until) { /* busy */ }
      log({ t: 'stall', ms: 150 });
    }
    xa.getFloatTimeDomainData(bufA);
    xb.getFloatTimeDomainData(bufB);
    const { lag, corr } = bestLag(bufA, bufB, MAX_LAG, STEP);
    const ga = main.getBeatGrid();
    const gb = other.getBeatGrid();
    let phaseDiff: number | null = null;
    if (ga.bpm && gb.bpm && ga.phaseMs !== null && gb.phaseMs !== null && Math.abs(ga.bpm - gb.bpm) / ga.bpm < 0.02) {
      const period = 60000 / ga.bpm;
      phaseDiff = ((((gb.phaseMs - ga.phaseMs) % period) + period * 1.5) % period) - period / 2;
    }
    // onsets of the last 10 s: how many of the main path's have a partner within 60 ms, and the median offset
    const oa = main.getOnsetTimes(now - 10_000);
    const ob = other.getOnsetTimes(now - 10_000);
    const deltas: number[] = [];
    for (const t of oa) {
      let bestD = Infinity;
      for (const u of ob) if (Math.abs(u - t) < Math.abs(bestD)) bestD = u - t;
      if (Math.abs(bestD) <= 60) deltas.push(bestD);
    }
    deltas.sort((x, y) => x - y);
    const d = main.tapDiagnostics;
    void tapStatus().then((st) => { tapNow = st; });
    log({
      tap: tapNow && { running: tapNow.running, target: tapNow.target, bundles: tapNow.targetBundles, gen: tapNow.generation, restarts: tapNow.restarts, why: tapNow.restartReason, block: tapNow.blockFrames, peak: Math.round(tapNow.peak * 1000) / 1000, perm: tapNow.permission, err: tapNow.error },
      t: 'cmp', song: opts.songTitle() ? 'playing' : null, main: main.sourceKind, other: other.sourceKind,
      bpmMain: r1(ga.bpm), confMain: r1(ga.confidence * 100), bpmOther: r1(gb.bpm), confOther: r1(gb.confidence * 100),
      phaseDiffMs: r1(phaseDiff), onsMain: oa.length, onsOther: ob.length, onsMatched: deltas.length,
      onsMedianMs: r1(deltas.length ? deltas[deltas.length >> 1] : null),
      rmsMain: Math.round(main.getFrame().rms * 1000) / 1000, rmsOther: Math.round(other.getFrame().rms * 1000) / 1000,
      // raw path delay: positive = the other (BlackHole) path is behind the main one
      lagMs: r1((lag / xa.context.sampleRate) * 1000), corr: Math.round(corr * 100) / 100,
      latMain: r1(main.analysisLatencyMs), latOther: r1(other.analysisLatencyMs),
      ageMs: r1(d?.worklet?.ageMs), fillMs: r1(d?.worklet?.fillMs), troughMs: r1(d?.worklet?.troughMs), guardMs: r1(d?.worklet?.guardMs),
      jitterMs: r1(d?.worklet?.jitterMs), stalls: d?.worklet?.stalls ?? null, block: d?.worklet?.block ?? null, ctxRate: xa.context.sampleRate, srcRate: d?.worklet?.srcRate ?? null,
      underruns: d?.worklet?.underruns ?? null, drops: d?.worklet?.drops ?? null, gaps: d?.worklet?.gaps ?? null, adjust: d?.worklet?.adjust ?? null,
      transportMs: r1(d?.worker?.transportMs), transportMaxMs: r1(d?.worker?.transportMaxMs), blocksPerSec: d?.worker?.blocks ?? null, direct: d?.direct ?? null,
    });
  };
  requestAnimationFrame(tick);
}
