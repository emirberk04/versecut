// Versecut download page. No libraries, no tracking.
const DL = 'https://github.com/emirberk04/versecut/releases/latest/download/';
const MAC = DL + 'Versecut-mac.dmg';
const WIN = DL + 'Versecut-windows-setup.exe';

// The hero plays a tiny lyric edit at 120 BPM. Words are invented (no real lyrics).
// hero: index of the big word · font · entrance · colour · step: beats between words · hold: beats after the last word
const EDIT = {
  en: [
    { w: ['press', 'play'], hero: 1, font: 'var(--tall)', fx: 'slam', scene: 'rink', ink: '#f9f0eb', color: '#ffb98c', up: true, step: 1, hold: 2, shake: true },
    { w: ['every', 'word', 'lands', 'on', 'the', 'beat'], hero: 5, font: 'var(--serif)', fx: 'rise', italic: true, scene: 'printshop', ink: '#261919', color: '#3b0c0e', step: .5, hold: 2.5 },
    { w: ['the', 'chorus', 'gets', 'bigger'], hero: 3, font: '"Fraunces Soft"', fx: 'letters', scene: 'pinkforest', ink: '#f9eff1', color: '#ffc1ce', step: .5, hold: 3 },
    { w: ['sing', 'about', 'fire'], hero: 2, font: '"Shrikhand"', fx: 'punch', scene: 'candle', ink: '#f8f0ea', color: '#ffc28c', step: .5, hold: 2.5, shake: true },
    { w: ['no', 'two', 'songs', 'look', 'alike'], hero: 4, font: '"Anton"', fx: 'track', scene: 'totality', ink: '#f7f0e9', color: '#ffcb94', up: true, step: .5, hold: 3 },
    { w: ['your', 'music,', 'edited', 'live'], hero: 3, font: 'var(--serif)', fx: 'rise', italic: true, scene: 'marquee', ink: '#f8f0ea', color: '#ffc79b', step: 1, hold: 5 },
  ],
  tr: [
    { w: ['şarkıyı', 'çal'], hero: 1, font: 'var(--tall)', fx: 'slam', scene: 'rink', ink: '#f9f0eb', color: '#ffb98c', up: true, step: 1, hold: 2, shake: true },
    { w: ['her', 'kelime', 'vuruşa', 'oturur'], hero: 3, font: 'var(--serif)', fx: 'rise', italic: true, scene: 'printshop', ink: '#261919', color: '#3b0c0e', step: .5, hold: 2.5 },
    { w: ['nakarat', 'gelince', 'büyür'], hero: 2, font: '"Fraunces Soft"', fx: 'letters', scene: 'pinkforest', ink: '#f9eff1', color: '#ffc1ce', step: .5, hold: 3 },
    { w: ['sözde', 'ateş', 'varsa', 'yanar'], hero: 3, font: '"Shrikhand"', fx: 'punch', scene: 'candle', ink: '#f8f0ea', color: '#ffc28c', step: .5, hold: 2.5, shake: true },
    { w: ['iki', 'şarkı', 'asla', 'benzemez'], hero: 3, font: '"Anton"', fx: 'track', scene: 'totality', ink: '#f7f0e9', color: '#ffcb94', up: true, step: .5, hold: 3 },
    { w: ['müziğin,', 'canlı', 'kurgulanıyor'], hero: 1, font: 'var(--serif)', fx: 'rise', italic: true, scene: 'marquee', ink: '#f8f0ea', color: '#ffc79b', step: 1, hold: 5 },
  ],
};

const T = {
  en: {
    h1: 'Versecut — your music, edited live', now: 'NOW PLAYING',
    lede: 'Play a song in Apple Music or Spotify. Versecut cuts it into a full-screen lyric edit while it plays: words on the beat, a camera that moves with the singer, colours that come from the song.',
    mac: 'Download for Mac', win: 'Download for Windows',
    macSub: 'FREE · v0.2.0 · 74 MB · macOS 12+', winSub: 'FREE · v0.2.0 · 35 MB · Windows 10 / 11',
    altMac: 'On Windows? Get it here →', altWin: 'On a Mac? Get it here →',
    phone: 'Versecut runs on a Mac or Windows computer. Open this page there to download it.',
    k2: 'No. 02 — How a line is cut', h2: 'An edit,<br>not a template.', cap: 'one invented song · five looks · drawn live', cuesT: 'Cue sheet, chorus 1',
    c1: 'rises from below, half a beat', c2: 'hero word · drops in huge, settles · zoom punch', c3: 'small caps under the hero',
    c4: 'chorus: the colours warm up, embers start to rise', c5: 'a hand-drawn circle finds the word', c6: '“tight” is held — its letters open up as long as it lasts',
    note: 'No generative AI, no video files. Editing rules learned from real title designers, applied live to whatever you play.',
    k3: 'No. 03 — What’s on the record', sideA: 'Side A · The song', sideB: 'Side B · Your desk',
    A: [
      ['Words on the <em>beat</em>', 'Each word arrives the moment it is sung, snapped to the beat Versecut hears.', '0:01'],
      ['It reads the <em>lyrics</em>', 'Sing about fire, rain or the night and the picture follows. One hero word per line.', '3:12'],
      ['It <em>listens</em>', 'Tempo, key, energy, builds and drops, straight from your speakers. No microphone.', '2:48'],
      ['The chorus gets <em>bigger</em>', 'Quiet verses, a louder chorus, the big moment when the title lands.', '4:05'],
    ],
    B: [
      ['<em>45</em> style packs', 'Or Auto. Change fonts, scenes, film looks, camera and doodles.', '3:30'],
      ['Desktop <em>wallpaper</em>', 'Close the window and the edit keeps playing behind your icons.', '∞'],
      ['Save a <em>clip</em>', 'Any part of the song, vertical or wide, 1080p with sound. Ready for TikTok and Reels.', '0:30'],
      ['Calm <em>mode</em>', 'A gentler camera and a strict flash limit for long nights.', '7:00'],
    ],
    k4: 'No. 04 — Forty-five sleeves', h4a: 'Pick a look,', h4b: 'or let the song choose.', hint: '← scroll →',
    h5: 'Install', l5: 'Versecut is free and not sold in a store, so your computer may ask once before it opens. Here is exactly what to click.',
    you: 'YOUR COMPUTER',
    mac5: [
      ['Open the download', 'Double-click <code>Versecut-mac.dmg</code>, drag Versecut into Applications.'],
      ['Open it', 'Apple has checked this app. macOS asks once about the download: click <code>Open</code>.'],
      ['Let it listen', 'Allow <code>System Audio Recording</code> when asked, so the picture can follow the music.'],
      ['Play music', 'Play a song in Apple Music or Spotify. That is all.'],
    ],
    win5: [
      ['Run the installer', 'Open <code>Versecut-windows-setup.exe</code> from Downloads.'],
      ['Past SmartScreen', 'If it says “Windows protected your PC”: <code>More info</code> → <code>Run anyway</code>.'],
      ['Install', 'It installs only for you. No admin password.'],
      ['Play music', 'Open Versecut and play a song in Spotify or Apple Music.'],
    ],
    why: 'The Mac app is signed and notarized by Apple. The Windows installer is not signed yet, so SmartScreen warns once. The full source code is public: anyone can read what it does.',
    faqH: 'Fine print',
    faq: [
      ['Is it really free?', 'Yes. No ads, no subscription, no account. Open source under MIT.'],
      ['Which players work?', 'Apple Music and Spotify, on Mac and Windows.'],
      ['Does it record or upload my audio?', 'No. Sound is analysed on your computer and never leaves it. It downloads the song’s lyrics from LRCLIB and, only if you ask for exact word sync, one 520 MB model that runs on your Mac.'],
      ['Some songs have no lyrics', 'Lyrics come from the free LRCLIB library. If a song is missing, the visuals still play with the music.'],
      ['Why does Windows warn me?', 'Because the Windows installer is not signed yet. The code is public, so anyone can check what it does.'],
      ['Phone?', 'Not yet. Mac and Windows only.'],
    ],
    again: 'Download it ↑', r1: 'Lyrics', r2: 'Type', r3: 'Built with', r4: 'Licence', r4b: 'MIT — free, open source', r5: 'Source', r6: 'Problems', r6b: 'open an issue',
  },
  tr: {
    h1: 'Versecut — müziğin, canlı kurgulanıyor', now: 'ŞİMDİ ÇALIYOR',
    lede: 'Apple Music ya da Spotify’da bir şarkı çal. Versecut onu çalarken tam ekran bir söz edit’ine çevirir: vuruşa oturan kelimeler, şarkıcıyla birlikte dolaşan bir kamera, şarkıdan gelen renkler.',
    mac: 'Mac için indir', win: 'Windows için indir',
    macSub: 'ÜCRETSİZ · v0.2.0 · 74 MB · macOS 12+', winSub: 'ÜCRETSİZ · v0.2.0 · 35 MB · Windows 10 / 11',
    altMac: '<span lang="en">Windows</span> mu? Buradan indir →', altWin: '<span lang="en">Mac</span> mi? Buradan indir →',
    phone: 'Versecut Mac ya da Windows bilgisayarda çalışır. İndirmek için bu sayfayı bilgisayarından aç.',
    k2: 'No. 02 — Bir satır nasıl kesilir', h2: 'Şablon değil,<br>kurgu.', cap: 'uydurma bir şarkı · beş görünüm · canlı çizim', cuesT: 'Kurgu notları, 1. nakarat',
    c1: 'aşağıdan yükselir, yarım vuruş', c2: 'kahraman kelime · dev gelir, yerine oturur · zoom punch', c3: 'kahramanın altında küçük harfler',
    c4: 'nakarat: renkler ısınır, korlar yükselmeye başlar', c5: 'elle çizilmiş bir halka kelimeyi bulur', c6: '“tight” uzatılıyor — sürdükçe harfleri açılıyor',
    note: 'Yapay zekâ üretimi yok, video dosyası yok. Usta jenerik tasarımcılarından öğrenilmiş kurgu kuralları, çaldığın şarkıya canlı uygulanır.',
    k3: 'No. 03 — Plakta neler var', sideA: 'A yüzü · Şarkı', sideB: 'B yüzü · Masan',
    A: [
      ['Kelimeler <em>vuruşta</em>', 'Her kelime söylendiği anda, Versecut’un duyduğu vuruşa oturarak gelir.', '0:01'],
      ['Sözleri <em>okur</em>', 'Ateş, yağmur ya da gece geçince görüntü de ona döner. Her satırda tek kahraman kelime.', '3:12'],
      ['Müziği <em>dinler</em>', 'Tempo, ton, enerji, yükselişler ve drop’lar doğrudan hoparlörden. Mikrofon yok.', '2:48'],
      ['Nakarat <em>büyür</em>', 'Sakin kıtalar, daha güçlü nakarat, şarkının adı geçince büyük an.', '4:05'],
    ],
    B: [
      ['<em>45</em> stil paketi', 'Ya da Otomatik. Font, sahne, film görünümü, kamera ve çizimleri değiştir.', '3:30'],
      ['Masaüstü <em>arka planı</em>', 'Pencereyi kapat; edit masaüstü simgelerinin arkasında dönmeye devam etsin.', '∞'],
      ['<em>Klip</em> kaydet', 'Şarkının istediğin kısmı, dikey ya da yatay, 1080p ve sesli. TikTok ve Reels’e hazır.', '0:30'],
      ['Sakin <em>mod</em>', 'Uzun geceler için yumuşak kamera ve sıkı flaş sınırı.', '7:00'],
    ],
    k4: 'No. 04 — Kırk beş kapak', h4a: 'Bir görünüm seç,', h4b: 'ya da şarkı seçsin.', hint: '← kaydır →',
    h5: 'Kurulum', l5: 'Versecut ücretsiz ve bir mağazada satılmıyor; bu yüzden bilgisayarın açmadan önce bir kez sorabilir. Nereye tıklayacağın tam olarak burada.',
    you: 'SENİN BİLGİSAYARIN',
    mac5: [
      ['İndireni aç', '<code>Versecut-mac.dmg</code>’ye çift tıkla, Versecut’u Uygulamalar’a sürükle.'],
      ['Aç', 'Uygulama Apple denetiminden geçti. macOS indirilen dosya için bir kez sorar: <code>Aç</code>’a tıkla.'],
      ['Dinlemesine izin ver', 'Sorulunca <code>Sistem Sesi Kaydı</code>’na izin ver; görüntü müziği böyle takip eder.'],
      ['Müzik çal', 'Apple Music ya da Spotify’da bir şarkı çal. Hepsi bu.'],
    ],
    win5: [
      ['Kurulumu aç', 'İndirilenler’den <code>Versecut-windows-setup.exe</code>’yi aç.'],
      ['SmartScreen’i geç', '“Windows bilgisayarınızı korudu” derse: <code>Ek bilgi</code> → <code>Yine de çalıştır</code>.'],
      ['Kur', 'Yalnız senin hesabına kurulur. Yönetici şifresi istemez.'],
      ['Müzik çal', 'Versecut’u aç, Spotify ya da Apple Music’te şarkı çal.'],
    ],
    why: 'Mac uygulaması imzalı ve Apple tarafından onaylı. Windows kurulumu henüz imzalı değil; bu yüzden SmartScreen bir kez uyarır. Kaynak kodun tamamı açık: ne yaptığını herkes okuyabilir.',
    faqH: 'Küçük harfler',
    faq: [
      ['Gerçekten ücretsiz mi?', 'Evet. Reklam yok, abonelik yok, hesap yok. MIT lisanslı, açık kaynak.'],
      ['Hangi çalarlarla çalışır?', 'Mac ve Windows’ta Apple Music ve Spotify.'],
      ['Sesimi kaydedip yüklüyor mu?', 'Hayır. Ses bilgisayarında incelenir, dışarı çıkmaz. Şarkının sözlerini LRCLIB’den indirir; tam kelime senkronunu istersen bir kez de Mac’inde çalışan 520 MB’lık bir model.'],
      ['Bazı şarkılarda söz yok', 'Sözler ücretsiz LRCLIB kütüphanesinden gelir. Şarkı orada yoksa görüntü yine müzikle oynar.'],
      ['Windows neden uyarıyor?', 'Windows kurulumu henüz imzalı olmadığı için. Kod açık; ne yaptığını herkes denetleyebilir.'],
      ['Telefon?', 'Henüz değil. Yalnız Mac ve Windows.'],
    ],
    again: 'Hemen indir ↑', r1: 'Sözler', r2: 'Yazı', r3: 'Yapım', r4: 'Lisans', r4b: 'MIT — ücretsiz, açık kaynak', r5: 'Kaynak', r6: 'Sorun', r6b: 'bildir',
  },
};

const PACKS = [
  ['marquee', 'Midnight Marquee', 'Gece Tabelası', 'Noir titles under warm neon tubes', 'Sıcak neon altında noir başlıklar'],
  ['printshop', 'Print Shop', 'Baskı Atölyesi', 'Spot inks, off-register plates', 'Spot mürekkep, kayık plaka'],
  ['totality', 'Totality', 'Tam Tutulma', 'A black sun that opens on the chorus', 'Nakaratta açılan kara güneş'],
  ['redline', 'Redline', 'Kırmızı Çizgi', 'Black, white and one red', 'Siyah, beyaz ve tek kırmızı'],
  ['candle', 'By Candlelight', 'Mum Işığında', 'Calligraphy in a room lit by flames', 'Alevlerle aydınlanan odada kaligrafi'],
  ['arcade', 'Arcade Floor', 'Atari Salonu', 'Pixels, scan lines, high scores', 'Pikseller, tarama çizgileri, rekorlar'],
  ['pinkforest', 'Pink Forest', 'Pembe Orman', 'Infrared hills, brush-painted words', 'Kızılötesi tepeler, fırça yazı'],
  ['frontrow', 'Front Row', 'Ön Sıra', 'LED walls, everything on the beat', 'LED duvarlar, her şey vuruşta'],
  ['lowtide', 'Low Tide', 'Cezir', 'Water light under thin letters', 'İnce harflerin altında su ışığı'],
  ['pasteup', 'Paste-Up', 'Afiş Duvarı', 'Marker, photocopy, torn posters', 'Keçeli kalem, fotokopi, yırtık afiş'],
  ['blocks', 'Building Blocks', 'Yapı Taşları', 'Bauhaus letters, stacked colour', 'Bauhaus harfler, üst üste renk'],
  ['liquid', 'Liquid Metal', 'Sıvı Metal', 'Melting letters, chrome in the dark', 'Eriyen harfler, karanlıkta krom'],
];

const ua = navigator.userAgent;
const isWin = /Windows/i.test(ua);
const isPhone = /iPhone|iPad|Android|Mobile/i.test(ua) && !/Macintosh/.test(ua);
const os = isWin ? 'win' : 'mac';
let lang = (localStorage.getItem('vc-lang') || navigator.language || 'en').toLowerCase().startsWith('tr') ? 'tr' : 'en';
const $ = (id) => document.getElementById(id);

function render() {
  const t = T[lang];
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-t]').forEach((el) => { if (typeof t[el.dataset.t] === 'string') { el.innerHTML = t[el.dataset.t]; el.lang = lang; } });
  $('lang').textContent = lang === 'tr' ? 'EN' : 'TR';
  $('dl').href = os === 'win' ? WIN : MAC;
  $('dl-main').textContent = os === 'win' ? t.win : t.mac;
  $('dl-sub').textContent = os === 'win' ? t.winSub : t.macSub;
  $('dl-alt').href = os === 'win' ? MAC : WIN;
  $('dl-alt').innerHTML = os === 'win' ? t.altWin : t.altMac;
  $('phone').hidden = !isPhone;
  const track = (list, side) => list.map(([tt, d, len], i) => `<li><span class="no">${side}${i + 1}</span><span class="tt">${tt}</span><span class="len">${len}</span><span class="d">${d}</span></li>`).join('');
  $('sideA').innerHTML = track(t.A, 'A');
  $('sideB').innerHTML = track(t.B, 'B');
  const steps = (list) => list.map(([h, p]) => `<li><h4>${h}</h4><p>${p}</p></li>`).join('');
  $('steps-mac').innerHTML = steps(t.mac5);
  $('steps-win').innerHTML = steps(t.win5);
  const mine = $(os === 'win' ? 'col-win' : 'col-mac');
  mine.classList.add('mine'); mine.querySelector('h3').dataset.you = t.you;
  $('faq').innerHTML = t.faq.map(([q, a]) => `<div><dt>${q}</dt><dd>${a}</dd></div>`).join('');
  const L = lang === 'tr' ? 1 : 0;
  $('shelf').innerHTML = PACKS.map((p) => `<a class="sleeve" href="${os === 'win' ? WIN : MAC}"><div class="pic"><img src="packs/sig-${p[0]}-card.webp" alt="" loading="lazy"><span class="nm">${p[1 + L]}</span></div><p class="tg">${p[3 + L]}</p></a>`).join('');
  play();
}

$('lang').onclick = () => { lang = lang === 'tr' ? 'en' : 'tr'; localStorage.setItem('vc-lang', lang); render(); };

// ───────── the edit ─────────
const BEAT = 0.5; // 120 BPM
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
let timers = [];
let t0 = performance.now();
function later(fn, s) { timers.push(setTimeout(fn, s * 1000)); }
function play() {
  timers.forEach(clearTimeout); timers = [];
  const lines = EDIT[lang];
  let at = 0.4;
  lines.forEach((ln) => {
    const start = at;
    later(() => showLine(ln), start);
    at += ln.w.length * ln.step * BEAT + ln.hold * BEAT;
    later(() => $('line').classList.add('out'), at - 0.22);
    at += 0.5;
  });
  later(play, at);
}
const SCENES = ['rink', 'printshop', 'pinkforest', 'candle', 'totality', 'marquee'];
$('scenes').innerHTML = SCENES.map((n) => `<img src="scenes/${n}.webp" alt="" data-s="${n}">`).join('');
function showLine(ln) {
  document.querySelectorAll('#scenes img').forEach((im) => im.classList.toggle('on', im.dataset.s === ln.scene));
  const box = $('line');
  box.style.setProperty('--ink', ln.ink);
  box.className = 'line';
  box.innerHTML = '';
  const before = document.createElement('div'); before.className = 'row';
  const after = document.createElement('div'); after.className = 'row';
  const els = ln.w.map((word, i) => {
    if (i === ln.hero) {
      const h = document.createElement('div');
      h.className = `hero ${still ? '' : ln.fx}`;
      h.style.fontFamily = ln.font;
      if (ln.italic) h.style.fontStyle = 'italic';
      if (ln.color) h.style.color = ln.color;
      const text = ln.up ? word.toLocaleUpperCase(lang) : word;
      h.innerHTML = ln.fx === 'letters' ? [...text].map((c, k) => `<span class="ch" style="--i:${k}">${c}</span>`).join('') : text;
      return h;
    }
    const s = document.createElement('span'); s.className = 'w';
    const inner = document.createElement('span'); inner.textContent = word.toLocaleUpperCase(lang); s.append(inner);
    (i < ln.hero ? before : after).append(s);
    return s;
  });
  if (before.children.length) box.append(before);
  box.append(els[ln.hero]);
  if (after.children.length) box.append(after);
  els.forEach((el, i) => setTimeout(() => {
    el.classList.add('sung');
    if (i === ln.hero && ln.shake && !still) { const st = $('stage'); st.classList.remove('shake'); void st.offsetWidth; st.classList.add('shake'); }
  }, i * ln.step * BEAT * 1000));
}

// HUD: timecode + beat dots
const dots = [...document.querySelectorAll('#beats i')];
function hud() {
  const s = (performance.now() - t0) / 1000 + 44;
  const m = Math.floor(s / 60), r = s - m * 60;
  $('tc').textContent = `${String(m).padStart(2, '0')}:${r.toFixed(1).padStart(4, '0')}`;
  const b = Math.floor(s / BEAT) % 4;
  dots.forEach((d, i) => d.classList.toggle('on', i === b));
  requestAnimationFrame(hud);
}

render();
requestAnimationFrame(hud);
