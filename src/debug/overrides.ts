// Debug-only motion overrides, read from the URL — for inspecting one entrance / layout / font
// at a time in the demo, e.g.
//   http://localhost:5173/?demo&entrance=letter-rise            every word uses letter-rise
//   http://localhost:5173/?demo&hero=from-behind-camera         only the hero word
//   http://localhost:5173/?demo&layout=diagonal&font=titan-one
//   http://localhost:5173/?demo&font=league-gothic&accent=instrument-serif-italic   Stage 6: type system —
//        &font= forces the primary face (an approved pairing with it when one exists), &accent= the
//        accent face (hero words); both still subject to the cmap lock (src/data/fonts.json ids).
//   http://localhost:5173/?demo&look=neon-gece                  fixed post-processing look
//   http://localhost:5173/?demo&cam=whip-pan                    repeating camera cue (replaces the Director's)
//   http://localhost:5173/?demo&cam=oner                        package 11C: a camera LANGUAGE for the song instead of the
//        mood's (still | oner | ballad | groove | bounce | hype | heavy); other ids are moves, on repeat.
//   http://localhost:5173/?demo&moment=blackout                 package 11C director moments (src/director/moments.ts):
//        blackout = a cut to black at every section boundary with room, light = the single-light section
//        always, off = none. (A freeze frame: `&music=silence`.)
//   http://localhost:5173/?demo&nofx                            no post-processing at all
//   http://localhost:5173/?demo&cammode=journey                 Stage 3b: every line in this camera mode
//        (static | track | journey). The TextLayer swaps in a layout built for the mode
//        (journey → scatter-3d, unless &layout= is given) and the CameraLayer synthesises the
//        focus cues (track / fly-to / reveal / hold-* / letter-snap) itself when the Director
//        sent none for the line; 'static' drops every focus cue.
//   http://localhost:5173/?demo&scene=rain-glass                Stage 4: fixed background scene from the first
//        frame (gradient | nebula | starfield | rain-glass | halftone | riso | cut-paper | op-art |
//        type-wall | film-grit | dither | double-exposure | glow-lines), no mood wait, no crossfade.
//   http://localhost:5173/?demo&palette=ff3366,1a1a2e,ffd166     Stage 4: these colours stand in for the album
//        art's dominant colours (first = most dominant); &palette=fallback ignores the artwork
//        and uses the seed + mood palette.
//   http://localhost:5173/?demo&heldfx=multiply                Stage 3b: force a held-word variant
//   http://localhost:5173/?demo&decor=emoji-pop                 Stage 5: decor kind forced on every line
//        (off | emoji-pop | emoji-particles | emoji-burst | emoji-rain | emoji-rise | silhouette | drawing |
//        follower); lines without a concept use a fallback emoji / icon (star) and their hero word.
//   http://localhost:5173/?demo&decor=arrow                     Stage 6E: this hand-drawn doodle on every line
//        (speed-lines | impact | shake | sound-waves | arrow | strike | double-underline | zigzag | brace |
//        asterisk | exclaim | twinkle | hearts | quotes | frame | rays | spiral | confetti; strike goes on a
//        negation word when the line has one), `&decor=doodle` = an automatic doodle on every line,
//        `&decor=dense|sparse` = the automatic schedule with every / half as many hand-drawn touches.
//   http://localhost:5173/?demo&kit=raw                         Stage 6E: the decor layer's edit family (pen +
//        doodle choice) instead of plan.styleKit (cinematic | kinetic | raw | dreamy | editorial | neon);
//        decor only — fonts, entrances, camera and scene keep the song's own kit.
//   http://localhost:5173/?demo&pen=chalk                       package 11B: decor pen texture (plain | marker | chalk |
//        crayon | charcoal | ballpoint | spray); default = kit × scene × seed. `&emblang=tape|quotes|list|light|drawing`
//        = the emblem's motif language.
//   http://localhost:5173/?demo&follower=circle                 Stage 5: this follower whenever one is drawn
//        (circle | underline | scribble | highlighter | brackets | orbit | sparkles | bounce); without
//        &decor it forces a follower on every line.
//   http://localhost:5173/?demo&transition=world-turn            Stage 6D: this line-to-line transition into
//        every line where it can run (src/layers/text/transitions; big ones still pay the budget).
//   http://localhost:5173/?demo&polarity=light                  Stage 6D: light paper + dark ink (or `dark`)
//        instead of the song's own decision.
//   http://localhost:5173/?demo&arc=break                       Package 1: this song-arc stage on every block
//        (open | build | peak | break | resolve; src/plan/arc.ts) — decor density, background, camera budget.
//   http://localhost:5173/?demo&emblem=heart                    Package 1: this concept (or Tabler icon id) as the
//        song emblem (src/layers/decor/emblem.ts); `&emblem=off` = no emblem.
//   http://localhost:5173/?demo&titlecard=ruled                 Package 1B: this opening / end title card
//        composition (restraint | stack-snap | hard-cut | soft-focus | ruled | wide-mono), `off` = none
//        (src/layers/text/titleCard).
//   http://localhost:5173/?demo&hooksig=sig-tucked               Package 1B: this signature composition for the
//        hook line (sig-lockup | sig-marquee | sig-tucked | sig-cascade, `sig-` optional), `off` = none
//        (src/plan/signature.ts).
//   http://localhost:5173/?demo&inter=on                        Package 12A: word cards between sections wherever
//        there is room (`off` = none) (src/plan/choreography.ts).
//   http://localhost:5173/?demo&plankit=editorial                the PLAN's style kit leans fully to this family
//        (cinematic | kinetic | raw | dreamy | editorial | neon): fonts, entrances, transitions, camera,
//        look, scene, title card, signature — unlike &kit= (decor only).
//   http://localhost:5173/?demo&vocal=held                      Stage 3b: force a vocal treatment on
//        every hero word (held | melisma | spelled | stutter | shout), timed from the word itself.
//   http://localhost:5173/?demo&cover=collage                   Package 2A: this album-cover treatment
//        (in-type | duotone | collage | crops | off; src/layers/cover): in-type / duotone / collage on every
//        line / block they can run in, crops = every instrumental moment cuts the cover; off = no cover use.
//   http://localhost:5173/?demo&instr=emblem                    Package 2A: this instrumental moment in every
//        instrumental window (emblem | cover | title | words | off; src/layers/cover/moments.ts).
//   http://localhost:5173/?demo&music=all                       Package 2B: a synthetic musical event every 8 s of
//        song time (build | silence | drop | all = build → half-second gap → drop), instead of the
//        live detector / the demo's own script (src/director/musicState.ts).
//   http://localhost:5173/?demo&payoff=force                    Package 3: payoffs (src/plan/payoff.ts, src/director/payoff.ts) —
//        `off` = none, `force` = every planned candidate fires big whatever the audio says,
//        `<lineIndex>` = one forced payoff on that line (its hook word / first word) and no other.
//   http://localhost:5173/?demo&textmat=rain-glass              text materials: the lyric is made of this scene's
//        material whatever the background (a scene id: rain-glass | glow-lines | halftone | riso | cut-paper |
//        type-wall | film-grit | nebula | starfield | dither …, or a material id: glass | neon | ink | screen |
//        riso | cutpaper | film | light | dither | plain), `off` = plain (src/layers/text/material/choose.ts).
//   http://localhost:5173/?demo&imperfect=twos                  deliberate imperfections: only this one on
//        (twos | misreg | hand | wobble | timing), `all` = every one, `off` = none; `hand` writes every
//        eligible hero by hand (src/layers/text/material/imperfect.ts).
//   http://localhost:5173/?demo&ghost=force                   next-line + in-line preview (src/layers/text/ghost.ts):
//        `off` = never, `force` = after every breath whatever the gap / tempo (thresholds dropped),
//        `line` = only the preview after a breath (unsung words of a line invisible: the old behaviour).
//   http://localhost:5173/?demo&band=on                       band pilot: a virtual band plays the beat behind the
//        lyrics (src/layers/band); off unless asked for.
// Nothing is forced without these parameters. The plan itself is untouched (the Director's
// big-move budget still follows the planned entrances); only the TextLayer's choice changes.
export interface MotionOverrides {
  /** entrance id for every word (the hero too, unless `hero` is set) */
  entrance?: string;
  /** entrance id for the hero word */
  hero?: string;
  layout?: string;
  /** font id from fonts.json (still subject to the cmap lock) */
  font?: string;
  /** Stage 6 `&accent=`: accent face of the type system (fonts.json id) */
  accent?: string;
  /** post-processing look id (src/layers/postfx/looks.ts), applied from the first frame */
  look?: string;
  /** camera move id: the CameraLayer plays it on repeat instead of the Director's cues */
  cam?: string;
  /** package 11C `&moment=`: blackout | light | off */
  moment?: string;
  /** `&nofx`: render without the EffectComposer */
  nofx?: boolean;
  /** Stage 3b `&cammode=`: camera mode forced on every line */
  cammode?: 'static' | 'track' | 'journey';
  /** Stage 3b `&vocal=`: vocal treatment forced on every hero word */
  vocal?: 'held' | 'melisma' | 'spelled' | 'stutter' | 'shout';
  /** `&heldfx=`: held-word variant forced (src/layers/text/vocal/heldVariants.ts HELD_VARIANTS) */
  heldfx?: string;
  /** Stage 4 `&scene=`: background scene id (src/layers/background/scenes) */
  scene?: string;
  /** Stage 4 `&palette=`: comma-separated hex colours, or `fallback` */
  palette?: string;
  /** Stage 5 `&decor=`: off | a decor kind (src/layers/decor/types.ts) | emoji-rain / emoji-rise / emoji-burst */
  decor?: string;
  /** Stage 5 `&follower=`: follower symbol id */
  follower?: string;
  /** Stage 6E `&kit=`: style family of the decor layer (debug; decor only) */
  kit?: string;
  /** Stage 6D `&transition=`: line-to-line transition forced where it can run */
  transition?: string;
  /** Stage 6D `&polarity=`: light paper / dark ink, or dark */
  polarity?: 'light' | 'dark';
  /** Package 1 `&arc=`: song-arc stage forced on every block (open | build | peak | break | resolve) */
  arc?: string;
  /** `&sculpture=`: the song's sculpture is this concept / icon, or 'off' */
  sculpture?: string;
  /** `&shots=off`: no shot sizes and no cuts (src/director/shots.ts) */
  shots?: string;
  /** `&finale=off`: no word poster at the end (src/layers/sculpture/finale.ts) */
  finale?: string;
  /** `&solo=turn|sweep|flock`: what the object does while nobody sings (src/layers/sculpture/solo.ts) */
  solo?: string;
  /** Package 1 `&emblem=`: emblem concept / icon id, or 'off' */
  emblem?: string;
  /** Package 1B `&titlecard=`: title card composition id, or 'off' */
  titlecard?: string;
  /** Package 1B `&hooksig=`: hook signature composition id, or 'off' */
  hooksig?: string;
  /** Package 12A `&inter=`: word cards between sections: 'on' = wherever there is room, 'off' = none */
  inter?: string;
  /** `&plankit=`: the plan's style kit forced to one family */
  plankit?: string;
  /** Package 2A `&cover=`: in-type | duotone | collage | crops | off */
  cover?: string;
  /** Package 2A `&instr=`: emblem | cover | title | words | off */
  instr?: string;
  /** Package 2B `&music=`: repeating synthetic music event (build | silence | drop | all) */
  music?: string;
  /** Package 3 `&payoff=`: off | force | <lineIndex> */
  payoff?: string;
  /** band pilot `&band=on`: the virtual band plays behind the lyrics (src/layers/band) */
  band?: string;
  /** `&textmat=`: text material of this scene / material id, or 'off' (src/layers/text/material) */
  textmat?: string;
  /** `&imperfect=`: off | all | twos | misreg | hand | wobble | timing */
  imperfect?: string;
  /** `&ghost=`: next-line + in-line preview off | force | line (only after a breath, the old behaviour) — else automatic */
  ghost?: string;
  /** package 11B `&pen=`: decor pen texture (plain | marker | chalk | crayon | charcoal | ballpoint | spray) */
  pen?: string;
  /** package 11B `&emblang=`: the emblem's motif language (drawing | tape | quotes | list | light) */
  emblang?: string;
}

let cached: MotionOverrides | null = null;

export function getMotionOverrides(): MotionOverrides {
  if (cached) return cached;
  const out: MotionOverrides = {};
  try {
    const q = new URLSearchParams(location.search);
    for (const k of ['entrance', 'hero', 'layout', 'font', 'accent', 'look', 'cam', 'moment', 'heldfx', 'scene', 'palette', 'decor', 'follower', 'transition', 'kit', 'arc', 'emblem', 'titlecard', 'hooksig', 'inter', 'plankit', 'cover', 'instr', 'music', 'payoff', 'band', 'textmat', 'imperfect', 'ghost', 'pen', 'emblang', 'sculpture', 'shots', 'finale', 'solo'] as const) {
      const v = q.get(k);
      if (v) out[k] = v;
    }
    if (q.has('nofx')) out.nofx = true;
    const cm = q.get('cammode');
    if (cm === 'static' || cm === 'track' || cm === 'journey') out.cammode = cm;
    const po = q.get('polarity');
    if (po === 'light' || po === 'dark') out.polarity = po;
    const vo = q.get('vocal');
    if (vo === 'held' || vo === 'melisma' || vo === 'spelled' || vo === 'stutter' || vo === 'shout') out.vocal = vo;
    if (Object.keys(out).length) console.info('[debug] motion overrides from the URL:', out);
  } catch {
    // not in a browser (tests)
  }
  cached = out;
  return out;
}
