// Debug side channel: layers report what they are doing (active look, camera cues) and the
// debug panel shows it under the plan line. Write-only from layers, read-only from the panel.
export const visualInfo = {
  /** e.g. "look sinema (locked 12.3 s, fade 100 %)" */
  look: '',
  /** e.g. "cam handheld+zoom-punch 0.42 · blur 0.00" */
  camera: '',
  /** Stage 4: e.g. "scene Duman / nebula · palette artwork · warm 0.85" */
  scene: '',
  /** Stage 4: hex swatches of the palette roles of this frame (deep, mid, accent, glow, text, hero) */
  palette: [] as string[],
  /** the song's sculpture: what it is, how much of it is built, where it stands */
  sculpture: '',
  /** Stage 5: the line's concept and what the decor layer does with it */
  decor: '',
  /** Stage 6: the song's type system, e.g. "type poster-noir: league-gothic + instrument-serif-italic(lowercase) [hero]" */
  type: '',
  /** last held-word variant chosen (track | multiply | swell | wave | push) — song test log */
  held: '',
  /** Stage 6D: transition in progress + the plan's transition mix, e.g. "geçiş push 0.42 · plan push×3 morph×2" */
  transition: '',
  /** Stage 6D: paper polarity of the song, e.g. "polarity light (editorial kit, light cover)" */
  polarity: '',
  /** the song's colour script (layers/shared/songColor.ts), '' = cover / fixed colours */
  colours: '',
  /** Package 1: song arc + emblem, e.g. "arc peak 1.00 · emblem fire (motif ×9): blaze 0.56 right [big]" */
  arc: '',
  /** Package 1B: hook + signature + title card, e.g. "hook g3 (title) «…» ×3 → sig-lockup · kart restraint · açılış 1.0–5.4 s" */
  signature: '',
  /** Package 2A: cover treatments of the song + what plays now, e.g. "kapak kolaj (0 yazı, 2 plaka) · an: kapak kesitleri · anlar ct · şimdi kolaj 4 parça" */
  cover: '',
  /** text materials + imperfections, e.g. "yazı malzemesi plain → glass 40% · kusur twos+wobble · el yazısı caveat ×2 [L12 L30]" */
  textmat: '',
  /** next-line preview, e.g. "önizleme auto · cinematic · önizleme L12 64% → 63.20 s" */
  ghost: '',
};

// The other direction: live controls the debug panel sets and layers read each frame.
export const debugControls = {
  /** Stage 4: background scene forced from the panel; null = automatic (mood-based) choice */
  scene: null as string | null,
  /** Stage 5: decor forced from the panel (null = automatic / the URL's &decor=) */
  decor: null as string | null,
};
