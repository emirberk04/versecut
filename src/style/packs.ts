// Built-in packs (UI-owned; registered with styleStore at mount). A pack is ONE look: one
// background, one film treatment, one type pairing, its own colours — what the gallery picture
// shows is what every song gets. The song still writes the cutting, the motion and the drawings.
// Variety between songs is Auto's job. Pictures: scripts/pack-pictures.mjs (real renders).
//
// Order: Auto, the six edit families, then the signature packs, shown by group (GROUPS).
// Signature packs are hand-made combinations (type × scenes × look × camera × motion × decor)
// whose parts come from the same craft lineage (CLAUDE.md scene / look references).
// Names are original (no artist / film / brand). Re-render the pictures after changing a recipe.
import type { Pack, StyleProfile } from './profile';

/** what a gallery poster is drawn with (representative palette + neutral sample words) */
export interface PackArt {
  bg: string;
  ink: string;
  accent: string;
  /** big word, small word — invented neutral words, never lyrics */
  words: [string, string];
  /** type system whose faces draw the poster */
  system: string;
  motif: PosterMotif;
}

export type PosterMotif =
  | 'mesh' | 'smoke' | 'stars' | 'rain' | 'halftone' | 'riso' | 'cutpaper' | 'rings' | 'wall'
  | 'grain' | 'dither' | 'silhouette' | 'glow' | 'blobs' | 'scan'
  /** or the sketch of a scene that has one (src/ui/customizeArt.ts SCENE_SKETCHES) */
  | 'void-light' | 'tape-minimal' | 'pulsar-ridges' | 'charcoal-palimpsest' | 'title-list' | 'ink-water' | 'musica-viva' | 'glacier'
  | 'word-map' | 'cel-sky' | 'wrapped-shapes' | 'color-code' | 'stage-led' | 'caustics' | 'candlelit' | 'eclipse-totality' | 'chrome-relic';

/** themed groups of the signature packs, in gallery order (titles: i18n `gallery.group.<id>`) */
export const THEME_GROUPS = ['night', 'loud', 'soft', 'print', 'play', 'strange'] as const;
export type ThemeGroup = (typeof THEME_GROUPS)[number];

interface PackDef {
  id: string;
  /** gallery / menu group of a signature pack */
  group?: ThemeGroup;
  name: [string, string];
  tagline: [string, string];
  profile: Partial<StyleProfile>;
  art: PackArt;
}

const DEFS: PackDef[] = [
  {
    id: 'auto',
    name: ['Auto', 'Otomatik'],
    tagline: ['Every song gets its own edit', 'Her şarkı kendi edit’ini alır'],
    profile: {},
    art: { bg: '#141416', ink: '#f2efe9', accent: '#ff7a45', words: ['every song', 'its own'], system: 'a24', motif: 'mesh' },
  },
  // ---- the six edit families (src/plan/styleKit.ts) ------------------------------------
  {
    id: 'family-cinematic',
    name: ['Cinematic', 'Sinematik'],
    tagline: ['Title-sequence restraint, grain and shadow', 'Jenerik ölçülülüğü, gren ve gölge'],
    profile: {
      kit: 'cinematic',
      typeSystems: ['poster-noir'],
      scenes: ['film-grit'],
      looks: ['sinema'],
      polarity: 'dark',
      palette: ['#0f1012', '#d9a25b', '#ece6da'],
    },
    art: { bg: '#0f1012', ink: '#ece6da', accent: '#d9a25b', words: ['NIGHTFALL', 'slowly'], system: 'poster-noir', motif: 'grain' },
  },
  {
    id: 'family-kinetic',
    name: ['Kinetic', 'Kinetik'],
    tagline: ['Pop type that moves on every beat', 'Her vuruşta hareket eden pop yazı'],
    profile: {
      kit: 'kinetic',
      typeSystems: ['signage'],
      scenes: ['metaball'],
      looks: ['temiz'],
      camera: ['bounce', 'groove', 'hype'],
      polarity: 'dark',
      palette: ['#d63322', '#ffd84a', '#fff6e8'],
    },
    art: { bg: '#ff4f3a', ink: '#fff6e8', accent: '#1d1aa8', words: ['JUMP', 'again'], system: 'signage', motif: 'blobs' },
  },
  {
    id: 'family-raw',
    name: ['Raw', 'Ham'],
    tagline: ['Loud condensed type, hard cuts, grit', 'Gür kondanse yazı, sert kesme, kir'],
    profile: {
      kit: 'raw',
      typeSystems: ['raw-condensed'],
      scenes: ['halftone'],
      looks: ['ham'],
      camera: ['heavy', 'hype'],
      polarity: 'dark',
      palette: ['#111111', '#e8352b', '#f4f4f0'],
    },
    art: { bg: '#111111', ink: '#f4f4f0', accent: '#e8352b', words: ['STATIC', 'LOUD'], system: 'raw-condensed', motif: 'halftone' },
  },
  {
    id: 'family-dreamy',
    name: ['Dreamy', 'Rüya'],
    tagline: ['Soft italics, haze and slow light', 'Yumuşak italik, pus ve yavaş ışık'],
    profile: {
      kit: 'dreamy',
      typeSystems: ['dream-italic'],
      scenes: ['nebula'],
      looks: ['ruya'],
      camera: ['ballad', 'groove'],
      polarity: 'dark',
      palette: ['#2a2238', '#f6b8c9', '#fbe9f1'],
    },
    art: { bg: '#2a2238', ink: '#fbe9f1', accent: '#f6b8c9', words: ['drifting', 'halo'], system: 'dream-italic', motif: 'smoke' },
  },
  {
    id: 'family-editorial',
    name: ['Editorial', 'Editoryal'],
    tagline: ['Print, paper and margin notes', 'Baskı, kâğıt ve kenar notları'],
    profile: {
      kit: 'editorial',
      typeSystems: ['gallery'],
      scenes: ['riso'],
      looks: ['kagit'],
      polarity: 'light',
      palette: ['#efe8da', '#e0452f', '#1b1a18'],
    },
    art: { bg: '#efe8da', ink: '#1b1a18', accent: '#e0452f', words: ['Margins', 'note'], system: 'gallery', motif: 'riso' },
  },
  {
    id: 'family-neon',
    name: ['Neon', 'Neon'],
    tagline: ['Night, glow lines and wide tech type', 'Gece, ışık çizgileri, geniş tekno yazı'],
    profile: {
      kit: 'neon',
      typeSystems: ['neon-sign'],
      scenes: ['glow-lines'],
      looks: ['neon-gece'],
      camera: ['groove', 'hype'],
      polarity: 'dark',
      palette: ['#07060f', '#ff3fb4', '#e9f6ff'],
    },
    art: { bg: '#07060f', ink: '#e9f6ff', accent: '#ff3fb4', words: ['VOLTAGE', 'tonight'], system: 'neon-sign', motif: 'glow' },
  },
  // ---- signature packs ------------------------------------------------------------------
  {
    // noir title sequences: gothic condensed + italic serif, scratched film and wet glass
    id: 'sig-marquee',
    group: 'night',
    name: ['Midnight Marquee', 'Gece Matinesi'],
    tagline: ['Noir titles under warm neon tubes', 'Sıcak neon tüplerin altında noir jenerik'],
    profile: {
      kit: 'cinematic',
      typeSystems: ['poster-noir'],
      scenes: ['glow-lines'],
      looks: ['sinema'],
      camera: ['ballad', 'groove'],
      motion: 'subtle',
      decor: 'sparse',
      polarity: 'dark',
      palette: ['#1a0e08', '#ff9a3c', '#ffe9cc'],
    },
    art: { bg: '#0c0d10', ink: '#efe7d6', accent: '#c8873a', words: ['AFTERHOURS', 'lights on'], system: 'poster-noir', motif: 'glow' },
  },
  {
    // letterpress / risograph shop: spot inks, paper, typewriter notes
    id: 'sig-printshop',
    group: 'print',
    name: ['Print Shop', 'Baskı Atölyesi'],
    tagline: ['Spot inks, off-register plates, typed notes', 'Spot mürekkep, kayık plaka, daktilo notu'],
    profile: {
      kit: 'editorial',
      typeSystems: ['typewriter-note'],
      scenes: ['halftone'],
      looks: ['kagit'],
      camera: ['groove', 'ballad'],
      motion: 'normal',
      decor: 'normal',
      polarity: 'light',
      palette: ['#f3ecdd', '#ff5a5f', '#20304f'],
    },
    art: { bg: '#f3ecdd', ink: '#20304f', accent: '#ff5a5f', words: ['Proof', 'no. 2'], system: 'typewriter-note', motif: 'halftone' },
  },
  {
    // dream pop haze: thin italics, smoke, halation, slow camera
    id: 'sig-daydream',
    group: 'soft',
    name: ['Daydream', 'Gündüz Düşü'],
    tagline: ['Hairline letters drifting through soft haze', 'Yumuşak pusta süzülen incecik harfler'],
    profile: {
      kit: 'dreamy',
      typeSystems: ['dream-light'],
      scenes: ['gradient'],
      looks: ['ruya'],
      camera: ['ballad'],
      motion: 'subtle',
      decor: 'sparse',
      polarity: 'dark',
      palette: ['#3a2f4f', '#ffc6a8', '#fff3ea'],
    },
    art: { bg: '#3a2f4f', ink: '#fff3ea', accent: '#ffc6a8', words: ['softly', 'somewhere'], system: 'dream-light', motif: 'mesh' },
  },
  {
    // synthwave night drive: wide tech type, glow lines, stars
    id: 'sig-chrome',
    group: 'night',
    name: ['Chrome Highway', 'Krom Otoyol'],
    tagline: ['Striped metal letters racing through points of light', 'Işık noktalarının içinden hızla geçen çizgili metal harfler'],
    profile: {
      kit: 'neon',
      typeSystems: ['metal-tube'],
      scenes: ['starfield'],
      looks: ['neon-gece'],
      camera: ['groove', 'hype'],
      motion: 'normal',
      decor: 'sparse',
      polarity: 'dark',
      palette: ['#0a0618', '#ff4fd8', '#dff4ff'],
    },
    art: { bg: '#0a0618', ink: '#dff4ff', accent: '#ff4fd8', words: ['OVERDRIVE', 'night'], system: 'metal-tube', motif: 'stars' },
  },
  {
    // warehouse: black condensed type, word walls, hard shakes
    id: 'sig-concrete',
    group: 'loud',
    name: ['Concrete', 'Beton'],
    tagline: ['Black block letters, word walls, hard hits', 'Siyah blok harfler, söz duvarı, sert vuruş'],
    profile: {
      kit: 'raw',
      typeSystems: ['gothic-headline'],
      scenes: ['type-wall'],
      looks: ['ham'],
      camera: ['heavy', 'hype'],
      motion: 'bold',
      decor: 'sparse',
      polarity: 'dark',
      palette: ['#1a1a1a', '#ffd400', '#ffffff'],
    },
    art: { bg: '#161616', ink: '#ffffff', accent: '#ffd400', words: ['PRESSURE', 'NO SLEEP'], system: 'gothic-headline', motif: 'wall' },
  },
  {
    // visual music: round pop type, hopping discs, screen print, bouncing camera
    id: 'sig-confetti',
    group: 'play',
    name: ['Confetti Machine', 'Konfeti Makinesi'],
    tagline: ['Round pop type, hopping shapes, dense doodles', 'Yuvarlak pop yazı, zıplayan şekiller, bol çizim'],
    profile: {
      kit: 'kinetic',
      typeSystems: ['pop-round'],
      scenes: ['metaball'],
      looks: ['temiz'],
      camera: ['bounce', 'groove'],
      motion: 'bold',
      decor: 'dense',
      polarity: 'dark',
      palette: ['#d81f72', '#ffd23f', '#fff6ea'],
    },
    art: { bg: '#ffd23f', ink: '#1a1446', accent: '#ff3e7f', words: ['YAY', 'sunny side'], system: 'pop-round', motif: 'blobs' },
  },
  {
    // mid-century title design: cut paper shapes that jump on the bar, classic serif
    id: 'sig-swing',
    group: 'print',
    name: ['Swing Shift', 'Gece Vardiyası'],
    tagline: ['Cut-paper shapes that jump on the bar', 'Ölçüde sıçrayan kesik kâğıt şekiller'],
    profile: {
      kit: 'editorial',
      typeSystems: ['title-card'],
      scenes: ['cut-paper'],
      looks: ['kagit'],
      camera: ['groove', 'bounce'],
      motion: 'normal',
      decor: 'normal',
      polarity: 'dark',
      palette: ['#b8401c', '#f4d9a8', '#fff3df'],
    },
    art: { bg: '#e9531d', ink: '#141210', accent: '#f4e7c8', words: ['Uptown', 'brass'], system: 'title-card', motif: 'cutpaper' },
  },
  {
    // cold electronics: mono, 1-bit dither, op-art rings
    id: 'sig-signal',
    group: 'strange',
    name: ['Signal Loss', 'Sinyal Kaybı'],
    tagline: ['Mono type over a picture made of dots', 'Noktalardan oluşan görüntü üstünde mono yazı'],
    profile: {
      kit: 'neon',
      typeSystems: ['pixel-gothic'],
      scenes: ['dither'],
      looks: ['ham'],
      camera: ['groove', 'hype'],
      motion: 'normal',
      decor: 'off',
      polarity: 'dark',
      palette: ['#0d1114', '#55ffc4', '#cfe8e2'],
    },
    art: { bg: '#0d1114', ink: '#cfe8e2', accent: '#55ffc4', words: ['NO CARRIER', 'loop'], system: 'pixel-gothic', motif: 'dither' },
  },
  {
    // melancholy: arthouse serif, rain on glass, slow light
    id: 'sig-latewindow',
    group: 'night',
    name: ['Late Window', 'Geç Pencere'],
    tagline: ['Arthouse serif behind a rain-streaked window', 'Yağmurlu camın ardında sanat sineması serifi'],
    profile: {
      kit: 'cinematic',
      typeSystems: ['a24'],
      scenes: ['rain-glass'],
      looks: ['sinema'],
      camera: ['ballad'],
      motion: 'subtle',
      decor: 'sparse',
      polarity: 'dark',
      palette: ['#18222c', '#8fb7d6', '#e8eef2'],
    },
    art: { bg: '#18222c', ink: '#e8eef2', accent: '#8fb7d6', words: ['Elsewhere', 'still'], system: 'a24', motif: 'rain' },
  },
  {
    // americana / folk: silhouettes filled with landscapes, riso paper, warm print
    id: 'sig-dust',
    group: 'print',
    name: ['Dust & Daylight', 'Toz ve Gün Işığı'],
    tagline: ['Western poster type and landscapes in silhouettes', 'Western afişi yazısı, silüette manzaralar'],
    profile: {
      kit: 'editorial',
      typeSystems: ['western'],
      scenes: ['double-exposure'],
      looks: ['kagit'],
      camera: ['ballad', 'groove'],
      motion: 'subtle',
      decor: 'normal',
      polarity: 'dark',
      palette: ['#74502f', '#f2c48a', '#fff1dc'],
    },
    art: { bg: '#d9c3a0', ink: '#2b2118', accent: '#9b3d22', words: ['Homeward', 'long road'], system: 'western', motif: 'silhouette' },
  },
  // ---- night & city ------------------------------------------------------------------------
  {
    // night transit: signage grotesque, rain and the map of the line
    id: 'sig-last-train',
    group: 'night',
    name: ['Last Train', 'Son Tren'],
    tagline: ['Station signs and the map of a city going home', 'Durak tabelaları, eve dönen bir şehrin haritası'],
    profile: {
      kit: 'neon',
      typeSystems: ['terminal'],
      scenes: ['word-map'],
      looks: ['neon-gece'],
      camera: ['groove', 'oner'],
      motion: 'normal',
      decor: 'sparse',
      polarity: 'dark',
      palette: ['#0b1420', '#ffb02e', '#e8f1f5'],
    },
    art: { bg: '#0b1420', ink: '#e8f1f5', accent: '#ffb02e', words: ['PLATFORM', '23:48'], system: 'terminal', motif: 'word-map' },
  },
  {
    // street rap shot in black and white: the camera holds, the cut does the work
    id: 'sig-underpass',
    group: 'night',
    name: ['Underpass', 'Alt Geçit'],
    tagline: ['One lamp, black walls, a graffiti pen', 'Tek lamba, siyah duvarlar, graffiti kalemi'],
    profile: {
      kit: 'raw',
      typeSystems: ['graffiti'],
      scenes: ['void-light'],
      looks: ['gumus'],
      camera: ['still', 'heavy'],
      motion: 'normal',
      decor: 'sparse',
      polarity: 'dark',
      palette: ['#0a0a0a', '#b9b4a6', '#eceae4'],
    },
    art: { bg: '#0a0a0a', ink: '#eceae4', accent: '#b9b4a6', words: ['HEAVY', 'no sleep'], system: 'graffiti', motif: 'void-light' },
  },
  {
    // slow R&B: expensive, still, one colour
    id: 'sig-velvet',
    group: 'night',
    name: ['Velvet Room', 'Kadife Oda'],
    tagline: ['Fashion serif, chrome and deep wine red', 'Moda serifi, krom ve koyu şarap kırmızısı'],
    profile: {
      kit: 'cinematic',
      typeSystems: ['maison'],
      scenes: ['chrome-relic'],
      looks: ['sinema'],
      camera: ['groove', 'oner'],
      motion: 'subtle',
      decor: 'off',
      palette: ['#4a0d1f', '#c2324f', '#f1d7c2'],
      polarity: 'dark',
    },
    art: { bg: '#2c0712', ink: '#f6dfce', accent: '#d8455f', words: ['Velvet', 'closer'], system: 'maison', motif: 'chrome-relic' },
  },
  {
    // big dramatic songs: one celestial subject, wide roman capitals
    id: 'sig-totality',
    group: 'night',
    name: ['Totality', 'Tam Tutulma'],
    tagline: ['A black sun that opens on the chorus', 'Nakaratta açılan kara güneş'],
    profile: {
      kit: 'cinematic',
      typeSystems: ['roman-titles'],
      scenes: ['eclipse-totality'],
      looks: ['sinema'],
      camera: ['heavy', 'ballad'],
      motion: 'bold',
      decor: 'off',
      polarity: 'dark',
      palette: ['#08080b', '#ffb35c', '#f2ead9'],
    },
    art: { bg: '#08080b', ink: '#f2ead9', accent: '#ffb35c', words: ['TOTALITY', 'all of it'], system: 'roman-titles', motif: 'eclipse-totality' },
  },
  {
    // retro pop at night: softer and warmer than Chrome Highway
    id: 'sig-nightbus',
    group: 'night',
    name: ['Pink Dashboard', 'Pembe Gösterge'],
    tagline: ['Fat soft letters and long empty roads', 'Yumuşak tombul harfler, uzun boş yollar'],
    profile: {
      kit: 'neon',
      typeSystems: ['seventies'],
      scenes: ['glow-lines'],
      looks: ['vhs'],
      camera: ['groove', 'ballad'],
      motion: 'normal',
      decor: 'normal',
      palette: ['#2b0f4a', '#ff5fa8', '#7fe3ff'],
      polarity: 'dark',
    },
    art: { bg: '#1c0a33', ink: '#ffe6f3', accent: '#ff5fa8', words: ['cruising', 'pink light'], system: 'seventies', motif: 'glow' },
  },
  // ---- loud & live -------------------------------------------------------------------------
  {
    // arena show: the screen behind the artist
    id: 'sig-frontrow',
    group: 'loud',
    name: ['Front Row', 'Ön Sıra'],
    tagline: ['LED walls, huge type, everything on the beat', 'LED duvar, dev yazı, her şey vuruşta'],
    profile: {
      kit: 'kinetic',
      typeSystems: ['stadium'],
      scenes: ['stage-led'],
      looks: ['capraz'],
      camera: ['hype', 'bounce'],
      motion: 'bold',
      decor: 'normal',
      polarity: 'dark',
      palette: ['#0c0c14', '#39e0ff', '#ffffff'],
    },
    art: { bg: '#0c0c14', ink: '#ffffff', accent: '#39e0ff', words: ['HANDS UP', 'row A'], system: 'stadium', motif: 'stage-led' },
  },
  {
    // punk flyers: photocopier contrast, hand-made marks everywhere
    id: 'sig-pasteup',
    group: 'loud',
    name: ['Paste-Up', 'Duvar Afişi'],
    tagline: ['Marker, photocopy and torn street posters', 'Keçeli kalem, fotokopi, yırtık sokak afişi'],
    profile: {
      kit: 'raw',
      typeSystems: ['sharpie'],
      scenes: ['charcoal-palimpsest'],
      looks: ['xerox'],
      camera: ['heavy', 'hype'],
      motion: 'bold',
      decor: 'dense',
      polarity: 'light',
      palette: ['#e6e2d6', '#e6332a', '#111111'],
    },
    art: { bg: '#e6e2d6', ink: '#111111', accent: '#e6332a', words: ['LOUDER', 'glue & tape'], system: 'sharpie', motif: 'charcoal-palimpsest' },
  },
  {
    // metal: blackletter over bleached silver, no colour but the cover's
    id: 'sig-ironhymn',
    group: 'loud',
    name: ['Iron Hymn', 'Demir İlahi'],
    tagline: ['Blackletter, silver grain and slow thunder', 'Gotik harf, gümüş gren, ağır gök gürültüsü'],
    profile: {
      kit: 'raw',
      typeSystems: ['nameplate'],
      scenes: ['film-grit'],
      looks: ['gumus'],
      camera: ['heavy'],
      motion: 'bold',
      decor: 'sparse',
      polarity: 'dark',
      palette: ['#121214', '#d04a38', '#e9e7e1'],
    },
    art: { bg: '#121214', ink: '#e9e7e1', accent: '#d04a38', words: ['Hymnal', 'of iron'], system: 'nameplate', motif: 'grain' },
  },
  {
    // three-colour discipline: cut, hold, cut
    id: 'sig-redline',
    group: 'loud',
    name: ['Redline', 'Kırmızı Çizgi'],
    tagline: ['Black, white and one red. Nothing else', 'Siyah, beyaz ve tek kırmızı. Başka hiçbir şey'],
    profile: {
      kit: 'raw',
      typeSystems: ['anton-solo'],
      scenes: ['tape-minimal'],
      looks: ['temiz'],
      camera: ['still', 'heavy'],
      motion: 'normal',
      decor: 'sparse',
      palette: ['#141414', '#e3171b', '#f7f3ea'],
      polarity: 'dark',
    },
    art: { bg: '#e3171b', ink: '#fff8ee', accent: '#0d0d0d', words: ['NO BRAKES', 'redline'], system: 'anton-solo', motif: 'tape-minimal' },
  },
  {
    // techno: pattern and pulse
    id: 'sig-warehouse',
    group: 'loud',
    name: ['Warehouse, 4 AM', 'Depo, 04.00'],
    tagline: ['Hypnotic lines, mono type, no ornaments', 'Hipnotik çizgiler, mono yazı, sıfır süs'],
    profile: {
      kit: 'neon',
      typeSystems: ['geo-mono'],
      scenes: ['op-art'],
      looks: ['gumus'],
      camera: ['hype', 'groove'],
      motion: 'normal',
      decor: 'off',
      polarity: 'dark',
      palette: ['#060606', '#b8ff3c', '#f0f0f0'],
    },
    art: { bg: '#060606', ink: '#f0f0f0', accent: '#b8ff3c', words: ['REPEAT', 'until light'], system: 'geo-mono', motif: 'rings' },
  },
  {
    // gym and trap anthems: wood-type fight bills
    id: 'sig-southpaw',
    group: 'loud',
    name: ['Southpaw', 'Solak'],
    tagline: ['Fight-poster type that lands like a punch', 'Yumruk gibi inen boks afişi yazısı'],
    profile: {
      kit: 'raw',
      typeSystems: ['woodtype'],
      scenes: ['halftone'],
      looks: ['bleach'],
      camera: ['hype', 'heavy'],
      motion: 'bold',
      decor: 'normal',
      polarity: 'dark',
      palette: ['#a3201a', '#f0b429', '#fff0d8'],
    },
    art: { bg: '#f0b429', ink: '#141210', accent: '#b3261e', words: ['ROUND 9', 'undefeated'], system: 'woodtype', motif: 'halftone' },
  },
  // ---- soft & slow -------------------------------------------------------------------------
  {
    // piano ballads: more candles as the song rises
    id: 'sig-candle',
    group: 'soft',
    name: ['By Candlelight', 'Mum Işığında'],
    tagline: ['Ornate calligraphy in a room lit by flames', 'Alevle aydınlanan odada süslü kaligrafi'],
    profile: {
      kit: 'cinematic',
      typeSystems: ['classic-serif'],
      scenes: ['candlelit'],
      looks: ['sinema'],
      camera: ['ballad', 'oner'],
      motion: 'subtle',
      decor: 'off',
      polarity: 'dark',
      palette: ['#1a0f07', '#f0953a', '#f8e6c8'],
    },
    art: { bg: '#1a0f07', ink: '#f8e6c8', accent: '#f0953a', words: ['by heart', 'quietly'], system: 'classic-serif', motif: 'candlelit' },
  },
  {
    // ambient and dream pop: everything floats, nothing cuts
    id: 'sig-lowtide',
    group: 'soft',
    name: ['Low Tide', 'Çekilen Deniz'],
    tagline: ['Water light moving under thin letters', 'İnce harflerin altında gezinen su ışığı'],
    profile: {
      kit: 'dreamy',
      typeSystems: ['perfume'],
      scenes: ['caustics'],
      looks: ['ruya'],
      camera: ['oner', 'ballad'],
      motion: 'subtle',
      decor: 'sparse',
      polarity: 'dark',
      palette: ['#0d3440', '#7fd6cf', '#e8f7f4'],
    },
    art: { bg: '#0d3440', ink: '#e8f7f4', accent: '#7fd6cf', words: ['low tide', 'breathe'], system: 'perfume', motif: 'caustics' },
  },
  {
    // cold art-rock: the picture waits
    id: 'sig-northern',
    group: 'soft',
    name: ['Northern Letter', 'Kuzeyden Mektup'],
    tagline: ['Ice, distance and a lot of empty space', 'Buz, mesafe ve bolca boşluk'],
    profile: {
      kit: 'dreamy',
      typeSystems: ['stencil-field'],
      scenes: ['glacier'],
      looks: ['bleach'],
      camera: ['still', 'ballad'],
      motion: 'subtle',
      decor: 'off',
      polarity: 'dark',
      palette: ['#2a5673', '#bfe3f2', '#f0f8fb'],
    },
    art: { bg: '#c9d7de', ink: '#15232c', accent: '#3e7fa3', words: ['Far north', 'no signal'], system: 'stencil-field', motif: 'glacier' },
  },
  {
    // tender songs: hand-painted sky
    id: 'sig-lullaby',
    group: 'soft',
    name: ['Lullaby Hour', 'Ninni Saati'],
    tagline: ['Painted clouds and handwritten words', 'Boyanmış bulutlar, elle yazılmış sözler'],
    profile: {
      kit: 'dreamy',
      typeSystems: ['margin-note'],
      scenes: ['cel-sky'],
      looks: ['ruya'],
      camera: ['ballad'],
      motion: 'subtle',
      decor: 'normal',
      polarity: 'dark',
      palette: ['#7a569c', '#ffcf9e', '#fff3e6'],
    },
    art: { bg: '#f3b7a4', ink: '#3a2148', accent: '#fff3d6', words: ['goodnight', 'small moon'], system: 'margin-note', motif: 'cel-sky' },
  },
  {
    // singer-songwriter honesty: the camera never leaves
    id: 'sig-onetake',
    group: 'soft',
    name: ['One Take', 'Tek Plan'],
    tagline: ['A single unbroken shot, start to end', 'Baştan sona hiç kesilmeyen tek plan'],
    profile: {
      kit: 'cinematic',
      typeSystems: ['a24'],
      scenes: ['gradient'],
      looks: ['sinema'],
      camera: ['oner'],
      motion: 'subtle',
      decor: 'off',
      polarity: 'dark',
      palette: ['#7a4a26', '#ffc98a', '#f1ede4'],
    },
    art: { bg: '#22262b', ink: '#f1ede4', accent: '#c5a880', words: ['One take', 'no cuts'], system: 'a24', motif: 'mesh' },
  },
  {
    // psychedelic folk: greens turn magenta
    id: 'sig-pinkforest',
    group: 'soft',
    name: ['Pink Forest', 'Pembe Orman'],
    tagline: ['Infrared hills and words painted with a brush', 'Kızılötesi tepeler, fırçayla yazılmış sözler'],
    profile: {
      kit: 'dreamy',
      typeSystems: ['brush'],
      scenes: ['glacier'],
      looks: ['aerochrome'],
      camera: ['groove', 'ballad'],
      motion: 'normal',
      decor: 'sparse',
      palette: ['#1f4d3a', '#e0527f', '#ffe9d6'],
      polarity: 'dark',
    },
    art: { bg: '#c93a6e', ink: '#fff0e2', accent: '#173d30', words: ['elsewhere', 'in bloom'], system: 'brush', motif: 'glacier' },
  },
  // ---- paper & print -----------------------------------------------------------------------
  {
    // newspaper: light paper, dark ink
    id: 'sig-morning',
    group: 'print',
    name: ['Morning Edition', 'Sabah Baskısı'],
    tagline: ['Black ink on newsprint, headline first', 'Gazete kâğıdında siyah mürekkep, önce manşet'],
    profile: {
      kit: 'editorial',
      typeSystems: ['newsprint'],
      scenes: ['title-list'],
      looks: ['kagit'],
      camera: ['still', 'groove'],
      motion: 'normal',
      decor: 'normal',
      polarity: 'light',
      palette: ['#ece7db', '#b3261e', '#161513'],
    },
    art: { bg: '#ece7db', ink: '#161513', accent: '#b3261e', words: ['The Daily', 'late edition'], system: 'newsprint', motif: 'title-list' },
  },
  {
    // concert-poster modernism: structure is the ornament
    id: 'sig-gridmargin',
    group: 'print',
    name: ['Grid & Margin', 'Izgara ve Boşluk'],
    tagline: ['Swiss posters: circles, columns, silence', 'İsviçre afişi: daireler, sütunlar, sessizlik'],
    profile: {
      kit: 'editorial',
      typeSystems: ['loud-quiet'],
      scenes: ['musica-viva'],
      looks: ['temiz'],
      camera: ['still', 'groove'],
      motion: 'normal',
      decor: 'off',
      polarity: 'light',
      palette: ['#f2f0ea', '#e4002b', '#111111'],
    },
    art: { bg: '#f2f0ea', ink: '#111111', accent: '#e4002b', words: ['Concert', '8 pm'], system: 'loud-quiet', motif: 'musica-viva' },
  },
  {
    // folk and bedroom pop: a scrapbook, not a screen
    id: 'sig-flowers',
    group: 'print',
    name: ['Pressed Flowers', 'Kurutulmuş Çiçek'],
    tagline: ['Soft inks on cream paper, round friendly letters', 'Krem kâğıtta yumuşak mürekkep, yuvarlak sıcak harfler'],
    profile: {
      kit: 'editorial',
      typeSystems: ['soft-modern'],
      scenes: ['riso'],
      looks: ['kagit'],
      camera: ['ballad', 'groove'],
      motion: 'subtle',
      decor: 'normal',
      palette: ['#cfd6b8', '#4f8f6e', '#2c3a28'],
      polarity: 'light',
    },
    art: { bg: '#eee4cf', ink: '#2f3a2a', accent: '#c7664a', words: ['Meadow', 'page 12'], system: 'soft-modern', motif: 'riso' },
  },
  {
    // exhibition catalogue: restraint as luxury
    id: 'sig-blankwall',
    group: 'print',
    name: ['Blank Wall', 'Boş Duvar'],
    tagline: ['One object, one wild letterform, plenty of air', 'Tek nesne, tek çılgın harf, bol hava'],
    profile: {
      kit: 'editorial',
      typeSystems: ['wild-serif'],
      scenes: ['chrome-relic'],
      looks: ['temiz'],
      camera: ['still', 'oner'],
      motion: 'subtle',
      decor: 'off',
      polarity: 'light',
      palette: ['#f4f3f0', '#8a8a86', '#101010'],
    },
    art: { bg: '#f4f3f0', ink: '#101010', accent: '#8a8a86', words: ['Untitled', 'no. 4'], system: 'wild-serif', motif: 'chrome-relic' },
  },
  {
    // the notebook: everything looks drawn by hand
    id: 'sig-firstdraft',
    group: 'print',
    name: ['First Draft', 'İlk Taslak'],
    tagline: ['Chalky letters, sketches erased and drawn again', 'Tebeşirle taranmış harfler, silinip yeniden çizilen eskizler'],
    profile: {
      kit: 'editorial',
      typeSystems: ['chalkboard'],
      scenes: ['charcoal-palimpsest'],
      looks: ['kagit'],
      camera: ['groove', 'ballad'],
      motion: 'normal',
      decor: 'dense',
      polarity: 'light',
      palette: ['#ddd7ca', '#5d574d', '#1c1b19'],
    },
    art: { bg: '#ddd7ca', ink: '#1c1b19', accent: '#5d574d', words: ['sketch', 'try again'], system: 'chalkboard', motif: 'charcoal-palimpsest' },
  },
  {
    // soul and old pop: printed cinema colour
    id: 'sig-lobbycard',
    group: 'print',
    name: ['Lobby Card', 'Lobi Afişi'],
    tagline: ['Faded cinema posters in two painted inks', 'İki mürekkeple boyanmış solgun sinema afişleri'],
    profile: {
      kit: 'cinematic',
      typeSystems: ['deco'],
      scenes: ['halftone'],
      looks: ['capraz'],
      camera: ['groove', 'ballad'],
      motion: 'normal',
      decor: 'sparse',
      polarity: 'dark',
      palette: ['#9c4526', '#8fd0c4', '#f9ead0'],
    },
    art: { bg: '#b5532c', ink: '#f9ead0', accent: '#1f3b3f', words: ['Matinee', 'two shows'], system: 'deco', motif: 'halftone' },
  },
  // ---- play --------------------------------------------------------------------------------
  {
    // chiptune, hyperpop: low resolution on purpose
    id: 'sig-arcade',
    group: 'play',
    name: ['Arcade Floor', 'Atari Salonu'],
    tagline: ['Pixels, scan lines and high scores', 'Pikseller, tarama çizgileri, rekorlar'],
    profile: {
      kit: 'neon',
      typeSystems: ['arcade'],
      scenes: ['dither'],
      looks: ['vhs'],
      camera: ['bounce', 'hype'],
      motion: 'bold',
      decor: 'normal',
      palette: ['#1a1464', '#ff3d8b', '#5dffb0'],
      polarity: 'dark',
    },
    art: { bg: '#12104a', ink: '#eafff4', accent: '#ff3d8b', words: ['PLAYER 1', 'insert coin'], system: 'arcade', motif: 'dither' },
  },
  {
    // happy pop and kids: flat colour, big jumps
    id: 'sig-saturday',
    group: 'play',
    name: ['Saturday Cartoons', 'Cumartesi Sabahı'],
    tagline: ['Balloon letters in a painted sky', 'Boyalı gökyüzünde balon harfler'],
    profile: {
      kit: 'kinetic',
      typeSystems: ['bubble'],
      scenes: ['cel-sky'],
      looks: ['temiz'],
      camera: ['bounce'],
      motion: 'bold',
      decor: 'dense',
      polarity: 'dark',
      palette: ['#1f78c8', '#7fd0ff', '#fffbe8'],
    },
    art: { bg: '#3fa9f5', ink: '#fffbe8', accent: '#ffcf33', words: ['Cereal', 'hooray'], system: 'bubble', motif: 'cel-sky' },
  },
  {
    // disco and funk: warm, rolling, never hard
    id: 'sig-rink',
    group: 'play',
    name: ['Roller Rink', 'Paten Pisti'],
    tagline: ['Disco lights, neon tubes, easy groove', 'Disko ışığı, neon tüpler, rahat groove'],
    profile: {
      kit: 'kinetic',
      typeSystems: ['disco'],
      scenes: ['stage-led'],
      looks: ['temiz'],
      camera: ['groove', 'bounce'],
      motion: 'normal',
      decor: 'normal',
      palette: ['#5b1a4a', '#ff8a3c', '#ffe3b8'],
      polarity: 'dark',
    },
    art: { bg: '#6a1f50', ink: '#ffe9c7', accent: '#ff9a3c', words: ['Boogie', 'all skate'], system: 'disco', motif: 'stage-led' },
  },
  {
    // pop-punk diaries: everything gets a sticker
    id: 'sig-locker',
    group: 'play',
    name: ['Locker Door', 'Dolap Kapağı'],
    tagline: ['Hand-cut letters, stickers, off-register ink', 'Elle kesilmiş harfler, çıkartmalar, kayık mürekkep'],
    profile: {
      kit: 'kinetic',
      typeSystems: ['zine'],
      scenes: ['wrapped-shapes'],
      looks: ['temiz'],
      camera: ['bounce', 'hype'],
      motion: 'bold',
      decor: 'dense',
      polarity: 'dark',
      palette: ['#7b4dff', '#c8ff3d', '#fffdf2'],
    },
    art: { bg: '#7b4dff', ink: '#fffdf2', accent: '#c8ff3d', words: ['crush!!', 'do not open'], system: 'zine', motif: 'wrapped-shapes' },
  },
  {
    // latin and summer songs: a fixed fruit-stand palette
    id: 'sig-citrus',
    group: 'play',
    name: ['Citrus', 'Narenciye'],
    tagline: ['Bus-sign letters and paper shapes in the sun', 'Minibüs tabelası harfleri, güneşte kâğıt şekiller'],
    profile: {
      kit: 'kinetic',
      typeSystems: ['danfo'],
      scenes: ['cut-paper'],
      looks: ['temiz'],
      camera: ['bounce', 'groove'],
      motion: 'bold',
      decor: 'normal',
      palette: ['#0f6b5c', '#ff7a1a', '#ffe08a'],
      polarity: 'dark',
    },
    art: { bg: '#ff7a1a', ink: '#fff6da', accent: '#0b4f45', words: ['Fiesta', 'all summer'], system: 'danfo', motif: 'cutpaper' },
  },
  {
    // new wave and electro-pop: geometry that counts the beat
    id: 'sig-blocks',
    group: 'play',
    name: ['Building Blocks', 'Yapı Taşları'],
    tagline: ['Bauhaus letters, colour bars stacked in time', 'Bauhaus harfleri, zamanla dizilen renk çubukları'],
    profile: {
      kit: 'editorial',
      typeSystems: ['bauhaus'],
      scenes: ['color-code'],
      looks: ['temiz'],
      camera: ['groove', 'bounce'],
      motion: 'normal',
      decor: 'sparse',
      polarity: 'dark',
      palette: ['#1c3fa8', '#f6c90e', '#fffbe8'],
    },
    art: { bg: '#f6c90e', ink: '#14213d', accent: '#e63946', words: ['Do Re Mi', 'in a row'], system: 'bauhaus', motif: 'color-code' },
  },
  // ---- strange -----------------------------------------------------------------------------
  {
    // alt R&B and ambient electronics: light leaking off the letters
    id: 'sig-aura',
    group: 'strange',
    name: ['Aura Reading', 'Aura'],
    tagline: ['Electric halos around slow ink', 'Yavaş mürekkebin çevresinde elektrikli hale'],
    profile: {
      kit: 'dreamy',
      typeSystems: ['tactile'],
      scenes: ['ink-water'],
      looks: ['kirlian'],
      camera: ['oner', 'groove'],
      motion: 'subtle',
      decor: 'off',
      polarity: 'dark',
      palette: ['#0b0820', '#7a5cff', '#e9e2ff'],
    },
    art: { bg: '#0b0820', ink: '#e9e2ff', accent: '#7a5cff', words: ['aura', 'read me'], system: 'tactile', motif: 'ink-water' },
  },
  {
    // nostalgia: home video instead of neon
    id: 'sig-worntape',
    group: 'strange',
    name: ['Worn Tape', 'Eskimiş Kaset'],
    tagline: ['Faded video, tracking lines, half-memories', 'Solmuş video, izleme çizgileri, yarım anılar'],
    profile: {
      kit: 'dreamy',
      typeSystems: ['boot-screen'],
      scenes: ['gradient'],
      looks: ['vhs'],
      camera: ['groove', 'ballad'],
      motion: 'subtle',
      decor: 'sparse',
      polarity: 'dark',
      palette: ['#35527a', '#ff8f6b', '#f3ecd9'],
    },
    art: { bg: '#2d2f45', ink: '#f3ecd9', accent: '#e98a6d', words: ['REC', 'june'], system: 'boot-screen', motif: 'mesh' },
  },
  {
    // melodic rap and club: reflective, weightless
    id: 'sig-liquid',
    group: 'strange',
    name: ['Liquid Metal', 'Sıvı Metal'],
    tagline: ['Melting letters and a chrome object in the dark', 'Eriyen harfler ve karanlıkta krom bir nesne'],
    profile: {
      kit: 'neon',
      typeSystems: ['melting'],
      scenes: ['chrome-relic'],
      looks: ['capraz'],
      camera: ['oner', 'groove'],
      motion: 'normal',
      decor: 'off',
      polarity: 'dark',
      palette: ['#15171a', '#9fb4c4', '#f3f5f7'],
    },
    art: { bg: '#15171a', ink: '#f3f5f7', accent: '#9fb4c4', words: ['MERCURY', 'slow pour'], system: 'melting', motif: 'chrome-relic' },
  },
  {
    // horror-leaning songs: silence, then a cut
    id: 'sig-cellar',
    group: 'strange',
    name: ['Cellar Door', 'Mahzen Kapısı'],
    tagline: ['Letters from an old spell book, a nearly dark room', 'Eski bir büyü kitabının harfleri, neredeyse karanlık oda'],
    profile: {
      kit: 'cinematic',
      typeSystems: ['witch-book'],
      scenes: ['candlelit'],
      looks: ['bleach'],
      camera: ['still', 'heavy'],
      motion: 'subtle',
      decor: 'sparse',
      polarity: 'dark',
      palette: ['#11140f', '#c9573f', '#dfe3cf'],
    },
    art: { bg: '#11140f', ink: '#dfe3cf', accent: '#c9573f', words: ['do not', 'look back'], system: 'witch-book', motif: 'candlelit' },
  },
  {
    // post-punk: white lines on black and patience
    id: 'sig-deadair',
    group: 'strange',
    name: ['Dead Air', 'Ölü Yayın'],
    tagline: ['Signal ridges, plain type, long holds', 'Sinyal tepeleri, sade yazı, uzun bekleyişler'],
    profile: {
      kit: 'editorial',
      typeSystems: ['plain-list'],
      scenes: ['pulsar-ridges'],
      looks: ['gumus'],
      camera: ['still'],
      motion: 'subtle',
      decor: 'off',
      polarity: 'dark',
      palette: ['#0a0a0a', '#f2f2f2', '#f2f2f2'],
    },
    art: { bg: '#0a0a0a', ink: '#f2f2f2', accent: '#f2f2f2', words: ['dead air', '41 sec'], system: 'plain-list', motif: 'pulsar-ridges' },
  },
  {
    // psychedelia: op-art handled as a poster
    id: 'sig-staircase',
    group: 'strange',
    name: ['Spiral Staircase', 'Döner Merdiven'],
    tagline: ['Vertigo lines and lava-lamp letters', 'Baş döndüren çizgiler, lav lambası harfleri'],
    profile: {
      kit: 'kinetic',
      typeSystems: ['lava'],
      scenes: ['op-art'],
      looks: ['capraz'],
      camera: ['groove', 'hype'],
      motion: 'bold',
      decor: 'sparse',
      polarity: 'dark',
      palette: ['#c23424', '#ffdca8', '#fff3df'],
    },
    art: { bg: '#d8412f', ink: '#fff3df', accent: '#14110f', words: ['Round', 'and round'], system: 'lava', motif: 'rings' },
  },
];

const toPack = (d: PackDef): Pack => ({
  id: d.id,
  name: { en: d.name[0], tr: d.name[1] },
  tagline: { en: d.tagline[0], tr: d.tagline[1] },
  profile: d.profile,
  builtIn: true,
});

/** registered with styleStore at mount ('auto' included so it shows in the gallery) */
const rank = (d: PackDef): number => (d.group ? 1 + THEME_GROUPS.indexOf(d.group) : 0);
export const BUILT_IN_PACKS: Pack[] = [...DEFS].sort((a, b) => rank(a) - rank(b)).map(toPack);

const ART = new Map(DEFS.map((d) => [d.id, d.art]));

const GROUP = new Map(DEFS.map((d) => [d.id, d.group]));

export type PackGroup = 'auto' | 'family' | ThemeGroup | 'custom';
export function packGroup(p: Pack): PackGroup {
  if (p.id === 'auto') return 'auto';
  if (!p.builtIn) return 'custom';
  return GROUP.get(p.id) ?? 'family';
}

/** poster art of a pack; custom packs inherit their base and take their own colours */
export function packArt(p: Pack | undefined): PackArt {
  const base = (p && (ART.get(p.id) ?? (p.basedOn ? ART.get(p.basedOn) : undefined))) ?? ART.get('auto')!;
  if (p && ART.has(p.id)) return base; // a built-in pack's poster is drawn by hand
  const pal = p?.profile.palette;
  if (Array.isArray(pal) && pal.length) {
    return { ...base, bg: pal[0], accent: pal[1] ?? base.accent, ink: pal[2] ?? base.ink };
  }
  const sys = p?.profile.typeSystems;
  if (Array.isArray(sys) && sys.length && !ART.has(p!.id)) return { ...base, system: sys[0] };
  return base;
}
