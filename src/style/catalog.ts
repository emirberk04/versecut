// Read-only catalog of everything a pack / the Customize sheet can narrow, built from the
// engine's own registries (ids never drift: tests check them). Every entry carries a
// user-facing EN + TR label and a one-line description; the engine's internal labels
// (Turkish, technical) stay in the engine.
import fontsData from '../data/fonts.json';
import { SCENE_IDS, SCENES, type SceneId } from '../layers/background/scenes';
import { LOOK_IDS, LOOKS, type LookId } from '../layers/postfx/looks';
import { STYLE_FAMILIES, type StyleFamily } from '../plan/styleKit';
import type { CameraStyleId } from '../director/cameraCues';
import type { LocalizedText } from './profile';

export interface CatalogItem<Id extends string = string> {
  id: Id;
  name: LocalizedText;
  desc: LocalizedText;
  /** edit families the engine tags the item with */
  families: StyleFamily[];
}

// ---- fonts / type systems ---------------------------------------------------------------

interface FontJson { id: string; family: string; url: string; transform?: string; families?: string[]; roles?: string[] }
interface SlotJson { font: string; case?: string; tracking?: number }
interface SystemJson { id: string; label: string; families: string[]; primary: SlotJson; accent?: SlotJson; detail?: SlotJson; accentUse?: string }

const FONTS_RAW = (fontsData as unknown as { fonts: FontJson[] }).fonts;
const SYSTEMS_RAW = (fontsData as unknown as { systems: SystemJson[] }).systems;

export interface FontFaceInfo {
  id: string;
  /** the face's own family name (fonts.json) */
  family: string;
  url: string;
  /** CSS font-family the UI registers for it (src/ui/fontFaces.ts) */
  css: string;
  transform: 'uppercase' | 'lowercase' | 'none';
}

export const FONT_FACES: FontFaceInfo[] = FONTS_RAW.map((f) => ({
  id: f.id,
  family: f.family,
  url: f.url,
  css: `"MVUI ${f.id}"`,
  transform: f.transform === 'uppercase' ? 'uppercase' : f.transform === 'lowercase' ? 'lowercase' : 'none',
}));
export const fontFace = (id: string): FontFaceInfo | undefined => FONT_FACES.find((f) => f.id === id);

export interface TypeSystemItem extends CatalogItem {
  /** the faces' own family names, e.g. "League Gothic + Instrument Serif Italic" */
  faces: string;
  primary: { font: string; case?: string };
  accent?: { font: string; case?: string };
  detail?: { font: string; case?: string };
}

/** user-facing names + one-line descriptions of the approved pairings (fonts.json systems) */
const SYSTEM_TEXT: Record<string, [string, string, string, string]> = {
  'poster-noir': ['Poster Noir', 'Afiş Noir', 'Tall film-poster capitals, an elegant italic for the key word', 'Uzun film afişi harfleri, öne çıkan kelimede zarif italik'],
  a24: ['Arthouse Serif', 'Sanat Sineması', 'A quiet arthouse serif with italic emphasis', 'Sessiz bir sanat sineması serifi, italik vurgu'],
  'raw-condensed': ['Raw Condensed', 'Ham Kondanse', 'Heavy poster capitals with a slanted, shouting accent', 'Kalın afiş harfleri, eğik ve bağıran vurgu'],
  'pop-round': ['Round Pop', 'Yuvarlak Pop', 'Chunky rounded pop letters with a brush-script flourish', 'Tombul yuvarlak pop harfler, fırça el yazısı süsü'],
  gallery: ['Gallery', 'Galeri', 'Wide art-gallery letters with an italic serif accent', 'Geniş galeri harfleri, italik serif vurgu'],
  'dream-italic': ['Dream Italic', 'Rüya İtalik', 'Soft italic serif all the way, like a whispered line', 'Baştan sona yumuşak italik serif, fısıltı gibi'],
  'anton-solo': ['Poster Solo', 'Tek Afiş', 'One heavy poster typeface, loud and simple', 'Tek kalın afiş yazısı, gür ve sade'],
  'plain-list': ['Plain List', 'Düz Liste', 'One ordinary sans, set like a plain printed list', 'Tek, sıradan bir yazı tipi; düz basılmış bir liste gibi'],
  'loud-quiet': ['Loud and Quiet', 'Alçak ve Yüksek', 'Calm lowercase letters; the key word turns solid black weight', 'Sakin küçük harfler; öne çıkan kelime simsiyah kalınlaşır'],
  'gothic-headline': ['Gothic Headline', 'Gotik Manşet', 'Heavy block capitals with a thick gothic key word', 'Ağır blok harfler, öne çıkan kelime kalın gotik yazıyla'],
  'maison': ['Fashion House', 'Moda Evi', 'Fashion-magazine serif, thick and thin, italic for the key word', 'Moda dergisi serifi, ince ve kalın çizgiler, öne çıkan kelimede italik'],
  'newsprint': ['Front Page', 'Ön Sayfa', 'Book type with a black headline shouting the key word', 'Kitap yazısı; öne çıkan kelime siyah bir manşet gibi bağırır'],
  'sharpie': ['Sharpie', 'Keçeli Kalem', 'Plain type with the key word written over it in marker', 'Düz yazı, öne çıkan kelime keçeli kalemle yazılmış'],
  'stencil-field': ['Stencil', 'Şablon', 'Spray-stencil capitals from crates and tour cases', 'Sandık ve turne kasalarındaki gibi şablon harfler'],
  'boot-screen': ['Boot Screen', 'Açılış Ekranı', 'Pixel text like a computer starting up, the key word in scan lines', 'Bilgisayar açılışı gibi piksel yazı, öne çıkan kelime tarama çizgili'],
  'arcade': ['Arcade', 'Atari Salonu', 'Chunky game-screen pixels with tiny labels', 'Oyun ekranı gibi iri pikseller, minik etiketler'],
  'seventies': ['Seventies', 'Yetmişler', 'Soft, fat serif from a 1970s soul record sleeve', '1970\'ler soul plağı kapağından yumuşak, tombul serif'],
  'perfume': ['Perfume', 'Parfüm', 'Hair-thin elegant capitals with a soft italic key word', 'Saç teli inceliğinde zarif harfler, yumuşak italik vurgu'],
  'title-card': ['Title Card', 'Jenerik Kartı', '1920s cinema letters, a bold italic on chorus highlights', '1920\'ler sinema harfleri, nakarat vurgusunda kalın italik'],
  'deco': ['Art Deco', 'Art Deco', 'Heavy deco capitals; the key word in hair-thin geometric letters', 'Ağır art deco harfler; öne çıkan kelime saç teli gibi ince'],
  'soft-modern': ['Soft Modern', 'Yumuşak Modern', 'Friendly lowercase letters, a fat seventies italic for the key word', 'Sıcak küçük harfler, öne çıkan kelimede tombul yetmişler italiği'],
  'typewriter-note': ['Typewriter Note', 'Daktilo Notu', 'A worn-out typewriter with an italic serif for the key word', 'Eskimiş bir daktilo, öne çıkan kelimede italik serif'],
  'woodtype': ['Wood Type', 'Ahşap Baskı', 'Old fight-poster letters: narrow lines, one huge heavy word', 'Eski dövüş afişi harfleri: dar satırlar, dev ağır bir kelime'],
  'graffiti': ['Graffiti Pen', 'Graffiti Kalemi', 'Heavy poster capitals, the key word tagged on with a graffiti pen', 'Kalın afiş harfleri, öne çıkan kelime graffiti kalemiyle'],
  'melting': ['Melting', 'Eriyen', 'Plain black type; the key word melts like ice', 'Düz siyah yazı; öne çıkan kelime buz gibi eriyor'],
  'danfo': ['Bus Sign', 'Minibüs Tabelası', 'Blocky cut letters from painted city buses', 'Boyalı şehir minibüslerindeki iri kesme harfler'],
  'signage': ['Shop Sign', 'Dükkân Tabelası', 'Chunky pop letters, the key word as a three-dimensional sign', 'Tombul pop harfler, öne çıkan kelime üç boyutlu tabela'],
  'zine': ['Zine', 'Fanzin', 'Uneven letters cut out by hand', 'Elle kesilmiş, eğri büğrü harfler'],
  'neon-sign': ['Neon Tubes', 'Neon Tüp', 'Wide futuristic letters, the key word bent from neon tubes', 'Geniş fütüristik harfler, öne çıkan kelime neon tüpten'],
  'disco': ['Disco', 'Disko', 'Fat italic letters, neon tubes on the chorus', 'Tombul italik harfler, nakaratta neon tüpler'],
  'terminal': ['Terminal', 'Terminal', 'Computer-screen type with a nervous scribble for the key word', 'Bilgisayar ekranı yazısı, öne çıkan kelimede asabi bir karalama'],
  'metal-tube': ['Striped Metal', 'Çizgili Metal', 'Capitals drawn with a bright line down the middle', 'Ortasından parlak çizgi geçen büyük harfler'],
  'dream-light': ['Dream Light', 'Rüya Hafif', 'Hairline round letters, a soft italic for the key word', 'İncecik yuvarlak harfler, öne çıkan kelimede yumuşak italik'],
  'classic-serif': ['Calligraphy', 'Kaligrafi', 'A quiet serif; the key word in ornate swirling calligraphy', 'Sessiz bir serif; öne çıkan kelime kıvrımlı, süslü kaligrafi'],
  'nameplate': ['Newspaper Nameplate', 'Gazete Logosu', 'An elegant serif; the key word set like an old newspaper masthead', 'Zarif serif; öne çıkan kelime eski gazete logosu gibi'],
  'pixel-gothic': ['Pixel Gothic', 'Piksel Gotik', 'Old computer text with one thick gothic word', 'Eski bilgisayar yazısı ve tek bir kalın gotik kelime'],
  'witch-book': ['Spell Book', 'Büyü Kitabı', 'Round medieval letters from an old spell book', 'Eski bir büyü kitabından yuvarlak ortaçağ harfleri'],
  'stadium': ['Stadium', 'Stadyum', 'Tall narrow lines, then one huge wide word like a scoreboard', 'Uzun dar satırlar, sonra skor tabelası gibi dev geniş bir kelime'],
  'geo-mono': ['Drafting Table', 'Çizim Masası', 'Thin compass-drawn letters with one solid Bauhaus word', 'Pergelle çizilmiş ince harfler, tek dolu Bauhaus kelimesi'],
  'bauhaus': ['Bauhaus', 'Bauhaus', 'Letters built from circles, squares and bars', 'Daire, kare ve çubuklardan kurulmuş harfler'],
  'wild-serif': ['Wild Serif', 'Çılgın Serif', 'Calm simple type, then one wildly fat, wobbling word', 'Sakin sade yazı, sonra çılgınca şişman tek bir kelime'],
  'margin-note': ['Letter', 'Mektup', 'A book page with the key word written in real ink handwriting', 'Bir kitap sayfası, öne çıkan kelime mürekkepli el yazısıyla'],
  'roman-titles': ['Epic', 'Destan', 'Roman capitals with sweeping tails, like an epic film opening', 'Uzun kuyruklu Roma harfleri, destansı bir film açılışı gibi'],
  'western': ['Western', 'Western', 'Wanted-poster letters from the old west', 'Vahşi batının aranıyor afişlerinden harfler'],
  'chalkboard': ['Chalkboard', 'Kara Tahta', 'Letters shaded by hand in chalk, with scribbled notes', 'Elle tebeşirle taranmış harfler, karalanmış notlar'],
  'bubble': ['Balloon', 'Balon', 'Letters blown up like balloons', 'Balon gibi şişirilmiş harfler'],
  'lava': ['Lava Lamp', 'Lav Lambası', 'Flowing psychedelic letters, like a lava lamp', 'Lav lambası gibi akan psikedelik harfler'],
  'brush': ['Brush', 'Fırça', 'Words painted with an ink brush', 'Mürekkepli fırçayla yazılmış sözler'],
  'tactile': ['Scratched', 'Kazıma', 'Thin trembling letters scratched by hand', 'Elle kazınmış, titrek ince harfler'],
};

const familyName = (id: string): string => FONTS_RAW.find((f) => f.id === id)?.family ?? id;

export const TYPE_SYSTEMS: TypeSystemItem[] = SYSTEMS_RAW.map((s) => {
  const faces = [s.primary.font, s.accent?.font, s.detail?.font].filter((x): x is string => !!x).map(familyName).join(' + ');
  const n = SYSTEM_TEXT[s.id] ?? [s.id, s.id, faces, faces];
  return {
    id: s.id,
    name: { en: n[0], tr: n[1] },
    desc: { en: n[2], tr: n[3] },
    faces,
    families: s.families as StyleFamily[],
    primary: s.primary,
    accent: s.accent,
    detail: s.detail,
  };
});

// ---- scenes -------------------------------------------------------------------------------

const SCENE_TEXT: Record<SceneId, [string, string, string, string]> = {
  gradient: ['Liquid Gradient', 'Akışkan Gradyan', 'Slowly flowing blend of the song’s colours — fits anything', 'Şarkının renklerinden yavaş akan gradyan — her şeye uyar'],
  nebula: ['Smoke', 'Duman', 'Drifting smoke and dust that turn to embers in the chorus', 'Süzülen duman ve toz; nakaratta kora döner'],
  starfield: ['Starfield', 'Yıldız Alanı', 'Night sky and stars streaming towards you', 'Gece göğü ve sana doğru akan yıldızlar'],
  'rain-glass': ['Rain on Glass', 'Yağmurlu Cam', 'Fogged window, city bokeh, running drops', 'Buğulu cam, şehir ışıkları, akan damlalar'],
  halftone: ['Screen Print', 'Serigrafi', 'Pop-art flat inks and big print dots; colours swap on the chorus', 'Pop-art düz mürekkepler ve iri baskı noktaları; nakaratta renkler değişir'],
  riso: ['Risograph', 'Risograf', 'Grainy hand-printed inks, a little misaligned', 'Taneli, elde basılmış mürekkepler, biraz kaymış'],
  'cut-paper': ['Cut Paper', 'Kesik Kâğıt', 'Bold paper cut-outs that jump to the beat, jazz-poster style', 'Vuruşla sıçrayan kesik kâğıt şekiller, caz afişi gibi'],
  'op-art': ['Op Art', 'Op Art', 'Hypnotic rings, spirals and waves in two tones', 'İki tonda hipnotik halkalar, spiraller, dalgalar'],
  'type-wall': ['Word Wall', 'Söz Duvarı', "The song's own words scrolling behind the lyric", 'Şarkının kendi kelimeleri arkada kayar'],
  'film-grit': ['Film Grit', 'Film Kiri', 'Scratched, flickering old film, almost black — dark and tense', 'Çizik, titreyen eski film, siyaha yakın — karanlık ve gergin'],
  dither: ['1-bit Dither', '1-bit Dither', 'Two-colour pixel art like an old computer, cold and minimal', 'Eski bilgisayar gibi iki renkli piksel resim, soğuk ve sade'],
  'double-exposure': ['Double Exposure', 'Çift Pozlama', 'A silhouette with a landscape inside, like a TV title sequence', 'İçinde manzara olan bir silüet, dizi jeneriği gibi'],
  'glow-lines': ['Glow Lines', 'Işık Çizgileri', 'Glowing lines on black — an 80s night drive', 'Siyah üstünde parlayan çizgiler — 80\'ler gece sürüşü'],
  metaball: ['Visual Music', 'Görsel Müzik', 'Discs that hop on the beat and melt together', 'Vuruşta zıplayıp birleşen diskler'],
  'void-light': ['Single Light', 'Tek Işık', 'A black void and one shaft of light over the lyric', 'Siyah bir boşluk ve sözün üstünde tek bir ışık huzmesi'],
  'tape-minimal': ['Tape', 'Bant', 'A flat ground and one strip of tape — almost nothing', 'Düz bir zemin ve tek bir bant şeridi — neredeyse hiçbir şey'],
  'pulsar-ridges': ['Ridge Lines', 'Sırt Çizgileri', "The song's own sound drawn as stacked lines, like a mountain range", 'Şarkının kendi sesi üst üste çizgilerle çizilir, sıradağ gibi'],
  'charcoal-palimpsest': ['Charcoal', 'Kömür', 'Charcoal drawings of the lyrics, rubbed out and redrawn on one sheet', 'Sözlerin kömür çizimleri tek kâğıtta silinip yeniden çizilir'],
  'title-list': ['Title List', 'Başlık Listesi', "A flat colour poster listing the song's name over and over", 'Şarkının adını tekrar tekrar yazan düz renkli bir afiş'],
  'ink-water': ['Ink in Water', 'Mürekkep Suda', 'Slow clouds of ink unfolding in dark water', 'Karanlık suda ağır ağır açılan mürekkep bulutları'],
  'musica-viva': ['Rhythm Poster', 'Ritim Afişi', 'Strict arcs and squares that count the bar, like a concert poster', 'Ölçüyü sayan yaylar ve kareler, konser afişi gibi'],
  glacier: ['Glacier', 'Buzul', 'Painted ice peaks under a burning sky, cold and lonely', 'Yanan gökyüzü altında boyanmış buz dorukları, soğuk ve yalnız'],
  'word-map': ['Word Map', 'Kelime Haritası', "The song's words as coloured city blocks on a map", 'Şarkının kelimeleri bir haritada renkli şehir blokları olur'],
  'cel-sky': ['Cel Sky', 'Cel Gökyüzü', 'A flat cartoon sky with outlined clouds, bright and cheerful', 'Konturlu bulutlarla düz bir çizgi film gökyüzü, parlak ve neşeli'],
  'wrapped-shapes': ['Grid Shapes', 'Izgara Şekilleri', 'Big flat shapes on a grid, one changing every bar', 'Izgarada büyük düz şekiller, her ölçüde biri değişir'],
  'color-code': ['Colour Code', 'Renk Kodu', "The song's title spelled in colour chips, with its decoder wheel", 'Şarkının adı renk kutularıyla yazılır, yanında çözücü çarkı'],
  'stage-led': ['LED Stage', 'LED Sahne', 'A giant LED wall on a dark arena stage, its light on the floor', 'Karanlık arena sahnesinde dev bir LED duvar, ışığı zemine vurur'],
  caustics: ['Underwater Light', 'Su Altı Işığı', 'The moving net of light on the floor of a pool at night', 'Gece havuzunun tabanında gezinen ışık ağı'],
  candlelit: ['Candlelight', 'Mum Işığı', 'A dark hall lit only by candles; more of them burn as the song rises', 'Yalnız mumlarla aydınlanan loş bir salon; şarkı yükseldikçe daha çok mum yanar'],
  'eclipse-totality': ['Eclipse', 'Tutulma', 'The moon covers the sun as the chorus begins, and the corona opens', 'Nakarat başlarken ay güneşi kapatır, çevresinde ışık tacı açılır'],
  'chrome-relic': ['Chrome Object', 'Krom Nesne', 'One polished metal object that reflects your album cover', 'Albüm kapağını yansıtan tek bir parlak metal nesne'],
};

export const SCENE_ITEMS: CatalogItem<SceneId>[] = SCENE_IDS.map((id) => {
  const t = SCENE_TEXT[id];
  return {
    id,
    name: { en: t[0], tr: t[1] },
    desc: { en: t[2], tr: t[3] },
    families: [...(SCENES[id].meta.families ?? [])],
  };
});

/** scenes that can print on light paper (CLAUDE.md 6D) — the editor hints this for polarity */
export const PAPER_SCENES: SceneId[] = [
  'gradient', 'halftone', 'riso', 'cut-paper', 'type-wall', 'op-art', 'dither', 'metaball',
  'tape-minimal', 'pulsar-ridges', 'charcoal-palimpsest', 'title-list', 'musica-viva', 'cel-sky', 'wrapped-shapes', 'chrome-relic',
];

// ---- looks --------------------------------------------------------------------------------

type UserLook = Exclude<LookId, 'neutral'>;
const LOOK_TEXT: Record<UserLook, [string, string, string, string]> = {
  sinema: ['Cinema', 'Sinema', 'Black bars, film grain and warm-and-teal movie colour', 'Siyah bantlar, film greni, sıcak-turkuaz sinema rengi'],
  'neon-gece': ['Neon Night', 'Neon Gece', 'Glowing lights and colour fringes in a blue-violet night', 'Mavi-mor bir gecede parlayan ışıklar ve renk saçakları'],
  ham: ['Raw', 'Ham', 'Hard contrast, heavy grain, a glitch on the big hits', 'Sert kontrast, kalın gren, büyük vuruşlarda bozulma'],
  vhs: ['VHS', 'VHS', 'Old videotape: scan lines, faded colour, a little wobble', 'Eski video kaseti: tarama çizgileri, solgun renk, hafif titreme'],
  ruya: ['Dream', 'Rüya', 'Soft glow around the light, light leaks, pastel colour', 'Işığın çevresinde yumuşak hale, ışık sızıntısı, pastel renk'],
  kagit: ['Paper', 'Kâğıt', 'Printed dots in the shadows and a paper texture', 'Gölgelerde baskı noktaları ve kâğıt dokusu'],
  temiz: ['Clean', 'Temiz', 'No filter at all — just the colours', 'Hiç filtre yok — yalnız renkler'],
  gumus: ['Silver', 'Gümüş', 'A black-and-white darkroom print, toned warm or cold', 'Karanlık odada basılmış siyah-beyaz fotoğraf; sıcak ya da soğuk tonlu'],
  xerox: ['Photocopy', 'Fotokopi', 'Copied until it breaks up: black toner, specks, streaks', 'Defalarca kopyalanmış gibi: siyah toner, lekeler, çizgiler'],
  bleach: ['Bleached Film', 'Ağartılmış Film', 'Drained colour, crushed blacks and metal-grey light', 'Çekilmiş renk, ezilmiş siyahlar, metal grisi ışık'],
  aerochrome: ['Infrared', 'Kızılötesi', 'Infrared film: greens turn pink, light turns rose', 'Kızılötesi film: yeşiller pembeye, ışık güle döner'],
  kirlian: ['Electric Aura', 'Elektrik Halesi', 'Crackling violet light around the words', 'Kelimelerin çevresinde çıtırdayan mor ışık'],
  capraz: ['Cross Process', 'Çapraz Banyo', 'Nineties photo colour: yellow-green light, blue shadows', 'Doksanların fotoğraf rengi: sarı-yeşil ışık, mavi gölge'],
};

export const LOOK_ITEMS: CatalogItem<UserLook>[] = LOOK_IDS.filter((id): id is UserLook => id !== 'neutral').map((id) => {
  const t = LOOK_TEXT[id];
  return { id, name: { en: t[0], tr: t[1] }, desc: { en: t[2], tr: t[3] }, families: [...LOOKS[id].families] };
});

// ---- camera -------------------------------------------------------------------------------

export const CAMERA_IDS = ['ballad', 'groove', 'bounce', 'hype', 'heavy', 'still', 'oner'] as const satisfies readonly CameraStyleId[];
// compile-time: every CameraStyleId is listed
type MissingCamera = Exclude<CameraStyleId, (typeof CAMERA_IDS)[number]>;
const cameraComplete: MissingCamera extends never ? true : false = true;
void cameraComplete;

const CAMERA_TEXT: Record<CameraStyleId, [string, string, string, string, StyleFamily[]]> = {
  ballad: ['Still', 'Durgun', 'Slow pushes and drifts, never a shake', 'Yavaş yaklaşma ve süzülme, hiç sarsıntı yok', ['cinematic', 'dreamy']],
  groove: ['Flowing', 'Akışkan', 'Glides along each phrase and sways with the groove', 'Her cümleyle kayar, ritimle salınır', ['editorial', 'cinematic']],
  bounce: ['Bouncy', 'Zıplayan', 'Little zoom kicks on the beat — upbeat pop', 'Vuruşta küçük zoom tekmeleri — hareketli pop', ['kinetic']],
  hype: ['Hype', 'Coşkulu', 'Fast zooms, spins and big moves when the beat drops', 'Hızlı zoom, dönüş; ritim patlayınca büyük hareket', ['kinetic', 'neon']],
  heavy: ['Heavy', 'Ağır', 'Hard shakes and slams — rock and metal weight', 'Sert sarsıntı ve çarpmalar — rock ve metal ağırlığı', ['raw']],
  still: ['Locked off', 'Sabit kamera', 'The camera never moves — the cuts and the dark carry the rhythm', 'Kamera hiç kıpırdamaz — ritmi kesmeler ve karanlık taşır', ['raw', 'editorial']],
  oner: ['One take', 'Tek plan', 'One long unbroken drift that bends from line to line', 'Satırdan satıra kıvrılan kesintisiz tek bir süzülme', ['cinematic', 'dreamy']],
};

export const CAMERA_ITEMS: CatalogItem<CameraStyleId>[] = CAMERA_IDS.map((id) => {
  const t = CAMERA_TEXT[id];
  return { id, name: { en: t[0], tr: t[1] }, desc: { en: t[2], tr: t[3] }, families: t[4] };
});

// ---- families -----------------------------------------------------------------------------

const FAMILY_TEXT: Record<StyleFamily, [string, string, string, string]> = {
  cinematic: ['Cinematic', 'Sinematik', 'Like a film\'s opening titles: restrained, elegant, grainy', 'Bir filmin açılış jeneriği gibi: ölçülü, zarif, grenli'],
  kinetic: ['Kinetic', 'Kinetik', 'Bouncy pop type that moves on every beat', 'Her vuruşta hareket eden pop yazı'],
  raw: ['Raw', 'Ham', 'Loud tall type, hard cuts and grit — punk and rock energy', 'Gür uzun harfler, sert kesmeler, kir — punk ve rock enerjisi'],
  dreamy: ['Dreamy', 'Rüya', 'Soft italics, haze and slow light — floaty and tender', 'Yumuşak italikler, pus, yavaş ışık — süzülen ve narin'],
  editorial: ['Editorial', 'Editoryal', 'Like a magazine page: print, paper and margin notes', 'Bir dergi sayfası gibi: baskı, kâğıt ve kenar notları'],
  neon: ['Neon', 'Neon', 'Night drive: glow lines and wide futuristic type', 'Gece sürüşü: ışık çizgileri ve geniş fütüristik yazı'],
};

export const FAMILY_ITEMS: CatalogItem<StyleFamily>[] = STYLE_FAMILIES.map((id) => {
  const t = FAMILY_TEXT[id];
  return { id, name: { en: t[0], tr: t[1] }, desc: { en: t[2], tr: t[3] }, families: [id] };
});

// ---- levels -------------------------------------------------------------------------------

export const MOTION_LEVELS = ['subtle', 'normal', 'bold'] as const;
export const DECOR_LEVELS = ['off', 'sparse', 'normal', 'dense'] as const;
export const POLARITIES = ['dark', 'light'] as const;

export const LEVEL_TEXT: Record<string, LocalizedText> = {
  subtle: { en: 'Subtle', tr: 'Ölçülü' },
  normal: { en: 'Normal', tr: 'Normal' },
  bold: { en: 'Bold', tr: 'Cesur' },
  off: { en: 'Off', tr: 'Kapalı' },
  sparse: { en: 'Sparse', tr: 'Seyrek' },
  dense: { en: 'Dense', tr: 'Yoğun' },
  dark: { en: 'Dark screen', tr: 'Koyu ekran' },
  light: { en: 'Light paper', tr: 'Açık kâğıt' },
};

// ---- lookups ------------------------------------------------------------------------------

export const catalog = {
  systems: TYPE_SYSTEMS,
  scenes: SCENE_ITEMS,
  looks: LOOK_ITEMS,
  camera: CAMERA_ITEMS,
  families: FAMILY_ITEMS,
};

export function itemName(kind: keyof typeof catalog, id: string, lang: 'en' | 'tr'): string {
  const list = catalog[kind] as CatalogItem[];
  return list.find((i) => i.id === id)?.name[lang] ?? id;
}

// ---- Customize sheet copy -----------------------------------------------------------------
// Plain-language titles and one-line explanations for every field, plus a name + description
// for every option, written for music fans (not engine terms). Tested: every option of every
// field has both languages (src/style/packs.test.ts).

const level = (id: string, en: string, tr: string): CatalogItem => ({ id, name: LEVEL_TEXT[id], desc: { en, tr }, families: [] });

export const MOTION_ITEMS: CatalogItem[] = [
  level('subtle', 'Few big moves; words mostly slide and fade in', 'Az büyük hareket; kelimeler çoğunlukla kayar ve belirir'),
  level('normal', 'Balanced: a few big moments, saved for the chorus', 'Dengeli: birkaç büyük an, çoğu nakarata saklanır'),
  level('bold', 'More spins, zooms and shattering words — for songs that hit hard', 'Daha çok dönüş, zoom ve parçalanan kelime — sert vuran şarkılar için'),
];
export const DECOR_ITEMS: CatalogItem[] = [
  level('off', 'Just the words and the background', 'Yalnız sözler ve arka plan'),
  level('sparse', 'Now and then a doodle on a key word', 'Arada bir, önemli bir kelimeye çizim'),
  level('normal', 'Doodles on most choruses, an emoji now and then', 'Nakaratların çoğunda çizim, arada bir emoji'),
  level('dense', 'Something drawn on nearly every line', 'Neredeyse her satırda bir çizim'),
];
export const POLARITY_ITEMS: CatalogItem[] = [
  level('dark', 'Light words glowing on a dark background', 'Koyu zemin üstünde parlayan açık yazı'),
  level('light', 'Dark ink printed on light paper', 'Açık kâğıt üstüne basılmış koyu mürekkep'),
];
export const PALETTE_ITEMS: CatalogItem[] = [
  { id: 'cover', name: { en: 'Album cover', tr: 'Albüm kapağı' }, desc: { en: 'Verses take the cover’s coolest tone, choruses its warmest', tr: 'Verse kapağın en soğuk tonunu, nakarat en sıcağını alır' }, families: [] },
  { id: 'custom', name: { en: 'My colours', tr: 'Benim renklerim' }, desc: { en: 'Up to three colours for every song; the first one leads', tr: 'Her şarkıda en fazla üç renk; ilki baskın olur' }, families: [] },
];

export type CustomizeFieldId = 'kit' | 'scenes' | 'looks' | 'typeSystems' | 'camera' | 'motion' | 'decor' | 'polarity' | 'palette';
export type CustomizeGroupId = 'look' | 'words' | 'motion' | 'extras' | 'advanced';

export interface FieldCopy {
  title: LocalizedText;
  /** one line: what this changes on screen */
  desc: LocalizedText;
  /** what "Auto" does for this field */
  auto: LocalizedText;
}

const fc = (title: [string, string], desc: [string, string], auto: [string, string]): FieldCopy => ({
  title: { en: title[0], tr: title[1] }, desc: { en: desc[0], tr: desc[1] }, auto: { en: auto[0], tr: auto[1] },
});

export const FIELD_COPY: Record<CustomizeFieldId, FieldCopy> = {
  kit: fc(['Overall style', 'Genel tarz'],
    ['Sets the character of the whole edit at once — fonts, moves, camera and colour all lean this way.', 'Bütün edit’in karakterini tek seferde belirler — yazı, hareket, kamera ve renk bu yöne eğilir.'],
    ['Picked for each song from its genre and lyrics', 'Her şarkı için türünden ve sözlerinden seçilir']),
  scenes: fc(['Background', 'Arka plan'],
    ['The moving world behind the lyrics.', 'Sözlerin arkasında dönen dünya.'],
    ['Fits each song’s energy, mood and words', 'Her şarkının enerjisine, havasına, sözlerine göre']),
  looks: fc(['Film look', 'Film dokusu'],
    ['The lens and film treatment over the whole picture — grain, glow, colour.', 'Bütün görüntünün üstündeki lens ve film işlemi — gren, parlama, renk.'],
    ['Matched to the song’s genre and mood once it’s heard', 'Şarkı duyulunca türüne ve havasına göre seçilir']),
  typeSystems: fc(['Fonts', 'Yazı tipleri'],
    ['The typefaces the lyrics are set in. The highlighted word of a line can switch to the second font.', 'Sözlerin dizildiği yazı tipleri. Satırın öne çıkan kelimesi ikinci yazı tipine geçebilir.'],
    ['Fits the song’s style and the letters it needs', 'Şarkının tarzına ve gereken harflere göre']),
  camera: fc(['Camera', 'Kamera'],
    ['How the view moves with the words — gentle drifts or hard zooms and shakes.', 'Görüntünün sözlerle nasıl hareket ettiği — yumuşak süzülme ya da sert zoom ve sarsıntı.'],
    ['Follows how energetic the song sounds', 'Şarkının ne kadar enerjik duyulduğuna göre']),
  motion: fc(['Big moments', 'Büyük anlar'],
    ['How often the edit goes big — spins, crash zooms, words breaking apart.', 'Edit’in ne sık büyük oynadığı — dönüşler, ani zoomlar, parçalanan kelimeler.'],
    ['Builds with the song: quiet verses, bigger choruses', 'Şarkıyla yükselir: sakin verse, daha büyük nakarat']),
  decor: fc(['Doodles & emoji', 'Çizimler ve emoji'],
    ['Hand-drawn marks and emoji that react to the words — a heart for love, rain for rain.', 'Sözlere tepki veren el çizimleri ve emojiler — aşka kalp, yağmura yağmur.'],
    ['As much as each part of the song calls for', 'Şarkının her bölümü ne kadar isterse o kadar']),
  polarity: fc(['Screen or paper', 'Ekran ya da kâğıt'],
    ['Dark background with light words, or light paper with dark ink.', 'Koyu zemin üstünde açık yazı ya da açık kâğıt üstünde koyu mürekkep.'],
    ['Light paper only for bright, print-style songs', 'Açık kâğıt yalnız aydınlık, baskı tarzı şarkılarda']),
  palette: fc(['Colours', 'Renkler'],
    ['Where the colours come from — the song itself, the album cover or your own picks.', 'Renklerin nereden geldiği — şarkının kendisi, albüm kapağı ya da senin seçtiklerin.'],
    ['Picked from the mood of the song — its sound, words and genre', 'Şarkının ruhundan seçilir — sesi, sözleri ve türü']),
};

/** most impactful first; advanced fields start collapsed */
export const CUSTOMIZE_GROUPS: { id: CustomizeGroupId; title: LocalizedText; fields: CustomizeFieldId[] }[] = [
  { id: 'look', title: { en: 'Look & feel', tr: 'Görünüm' }, fields: ['kit', 'scenes', 'looks'] },
  { id: 'words', title: { en: 'Words', tr: 'Sözler' }, fields: ['typeSystems'] },
  { id: 'motion', title: { en: 'Motion', tr: 'Hareket' }, fields: ['camera', 'motion'] },
  { id: 'extras', title: { en: 'Extras', tr: 'Ekstralar' }, fields: ['decor'] },
  { id: 'advanced', title: { en: 'Advanced', tr: 'Gelişmiş' }, fields: ['polarity', 'palette'] },
];

/** every option a Customize field offers (besides Auto) */
export const FIELD_OPTIONS: Record<CustomizeFieldId, CatalogItem[]> = {
  kit: FAMILY_ITEMS,
  scenes: SCENE_ITEMS,
  looks: LOOK_ITEMS,
  typeSystems: TYPE_SYSTEMS,
  camera: CAMERA_ITEMS,
  motion: MOTION_ITEMS,
  decor: DECOR_ITEMS,
  polarity: POLARITY_ITEMS,
  palette: PALETTE_ITEMS,
};
