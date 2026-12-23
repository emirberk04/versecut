# Şarkı Görselleştirici — CLAUDE.md

Bu dosya projenin tüm kararlarını ve bağlamını taşır. Kodlamaya başlamadan önce baştan sona oku.
Detaylı araştırma (hareket katalogları, kamera, filtre, arka plan, kavram sözlüğü, kütüphaneler):
`docs/edit-dili-arastirmasi.md` (Claude Docs belgesinin Markdown dışa aktarımı).

---

## 1. Ne yapıyoruz

Mac'te Apple Music'te çalan şarkıyı **anlık olarak**, sözlerine ve özüne göre görselleştiren, tam ekran çalışan bir masaüstü uygulaması.
Hedef his: **elle yapılmış bir lyric edit** (After Effects / CapCut / TikTok edit'leri gibi). Saatlerce izlense sıkmamalı; her şarkı kendine özgü görünmeli.

- Her şarkı için video üretilmez. **Her şey kodla, gerçek zamanlı çizilir** (WebGL).
- Sözler ekrana kinetik tipografiyle gelir; arka plan, kamera, filtreler, emojiler ve çizimler şarkıya göre değişir.

### Yön ilkesi (kullanıcı, 8 Ara 2026)
Her aşamada ölçüt: **izleyen "bu şarkı için elle editlenmiş" hissetmeli, şarkının ruhunu yansıtmalı.** Genel/şablon gibi duran her seçim (look, kamera dili, sahne, palet, font, giriş temposu) şarkının kimliğinden (`SongMood`: tür, tempo, enerji, majör/minör, söz duygusu, motif kavramlar, albüm kapağı) türetilmeli. Aynı ruhtaki iki şarkı akraba, farklı ruhtaki iki şarkı belirgin şekilde farklı görünmeli.

### Kesin kararlar
- **LLM yok.** Hiçbir aşamada LLM / yapay zekâ API çağrısı yapılmaz. Tüm "anlam" kurallar, kavram sözlüğü ve yerel analizle çıkarılır.
- **5000 elle tasarlanmış kalıp yok.** Bunun yerine parçalardan birleşen bir sistem: hareket kütüphanesi × yerleşim × kamera × look × sahne × palet. Çeşitlilik kombinasyondan gelir.
- **Deterministik:** Plan, `hash(sanatçı + şarkı adı)` seed'i ile üretilir. Aynı şarkı her seferinde aynı kimlikle oynar, farklı şarkılar asla aynı görünmez.
- **Platform:** Bilgisayar masaüstü uygulaması, önce macOS. Tam ekran.
- **Dil önceliği:** İlk hedef **İngilizce şarkılarda kusursuz sonuç.** Türkçe ve diğer diller sonraki iş (Türkçe kök eşleştirme vb. şimdilik yapılmayacak).
- **Fontlar:** Türkçe karakter desteği zorunlu değil. Her fontun desteklediği karakterler font dosyasının `cmap` tablosundan otomatik okunur. Sözlerde fontta olmayan bir karakter varsa (ğ, ş, ı, İ...) o font o şarkı için **kilitlenir** ve seçim havuzundan çıkar. Latin dışı diller için bkz. Paket 17.

### Referans / rakip
- **Huqqs** (Mac & iOS): mikrofondan şarkıyı tanır, senkron sözler + 54 görsel sahne, sahneyi tür/enerji/ruh haline göre seçer. Bizim farkımız: sesi doğrudan sistemden alıyoruz (mikrofon yok, gecikme yok) ve **sözlerin anlamını** sahneye bağlıyoruz (sözde "rain" geçince ekranda yağmur).
- Diğer ilham: Lyrisee (anlama göre kinetik tipografi), Apple Music kelime ilerleme maskesi, Kaleidosync, MilkDrop/Butterchurn.

---

## 2. Teknik yığın

| Katman | Seçim |
|---|---|
| Uygulama kabuğu | **Tauri 2** + Vite + TypeScript |
| 3D sahne | Three.js |
| Yazı | `troika-three-text` (SDF, harf başına animasyon, kerning) |
| Animasyon zaman çizelgesi | GSAP (tüm eklentiler ücretsiz: SplitText, ScrambleText, DrawSVG, MorphSVG, MotionPath, CustomEase) |
| Post-processing | `pmndrs/postprocessing` (bloom, chromatic aberration, noise, vignette, glitch, LUT...) |
| Arka plan shader'ları | Paper Shaders (LICENSE + NOTICE korunmalı) + kendi GLSL'imiz |
| Animasyonlu emoji | `@lottiefiles/dotlottie-web` + Noto Animated Emoji (CC BY 4.0) |
| Diğer emoji/ikon | Fluent Emoji (MIT), OpenMoji (CC BY-SA 4.0), Iconify |
| El çizimi | Rough.js (MIT), Open Doodles (CC0), dddoodle (CC BY) |
| Ses özellikleri | Web Audio `AnalyserNode` (FFT, RMS) + Essentia.js (canlı BPM/onset/ton) |
| Sözler | LRCLIB API (ücretsiz, anahtar yok, senkron LRC) |
| Çalan şarkı | `mediaremote-adapter` (macOS 15.4+ için tek çalışan yol) |

Lisans notu: Kişisel kullanımda sorun yok. Uygulama dağıtılırsa CC BY / CC BY-SA kaynakları için "Krediler" ekranı eklenecek; Essentia.js lisansı ayrıca kontrol edilecek.

### Platform kısıtları (önemli)
1. **Çalan şarkı bilgisi:** macOS 15.4'ten beri Apple, MediaRemote'a erişimi entitlement ile kısıtladı. Çözüm `mediaremote-adapter`: yetkili bir sistem binary'si olan `/usr/bin/perl` üzerinden çalışır. Tauri tarafında bir Rust komutu bu script'i `stream` modunda başlatır ve olayları (başlık, sanatçı, albüm, süre, geçen süre, çalıyor/durdu, albüm kapağı) frontend'e yollar.
2. **Ses:** Apple Music şarkıları DRM'li. **Şarkının ses dosyasına erişilemez, önceden analiz edilemez.** Ses yalnızca çalarken sistem çıkışından yakalanır:
   - İlk deneme: **BlackHole** sanal ses cihazı + `getUserMedia` (kolay).
   - Kurulum: BlackHole 2ch + Audio MIDI Setup'ta "Çok Çıkışlı Aygıt" (hoparlör + BlackHole) sistem çıkışı olarak seçilir. Bu cihazın ana ses düğmesi yok; ses hoparlör kaydırıcısından kısılır.
   - **Güncel (Paket 7):** varsayılan kaynak Core Audio process tap; BlackHole yalnız yedek.
3. **Sonuç:** BPM, vuruş ızgarası, ton ve enerji şarkı başında bilinmez; **ilk 5–10 saniyede canlı tahmin edilir ve çalarken güncellenir.** Şarkı bölümleri (verse/nakarat) **sesten değil sözlerden** çıkarılır: tekrar eden satır grupları = nakarat.
4. **Spotify'ın audio-features/audio-analysis API'leri Kasım 2024'ten beri yeni uygulamalara kapalı.** Kullanılmayacak.

---

## 3. Mimari

```
mediaremote-adapter (Rust sidecar) ──► NowPlaying store (şarkı, konum, kapak)
                                             │
LRCLIB ──► LyricsService (LRC parse, cache) ─┤
                                             ▼
                              PlanBuilder (şarkı başında, sözlerden)
                              - bölümler (tekrar eden satırlar = nakarat)
                              - kahraman kelime puanlama
                              - kavram eşleştirme
                              - yerleşim / giriş / geçiş / süs seçimi (seed'li)
                                             │
Sistem sesi ──► AudioEngine (FFT, RMS, onset, canlı BPM & beat grid)
                                             │
                                             ▼
                              Director (her kare)
                              - plan + şarkı konumu + beat grid
                              - kelimeleri vuruşa quantize eder
                              - trauma, şiddetler, kamera
                                             │
                    ┌──────────┬─────────────┼─────────────┬──────────┐
                  Text      Camera       Background     Decor     PostFX
                 layer      layer          layer        layer      layer
```

Katmanlar birbirinden bağımsız modüllerdir; her biri `Director`'dan aynı zaman/olay verisini alır.

### Klasör önerisi
```
src-tauri/            Rust: now playing sidecar, (ileride) process tap
src/
  core/               NowPlaying, Lyrics, AudioEngine, timing
  plan/               PlanBuilder, hero scoring, concepts, seed rng
  director/           Director, trauma, beat grid
  layers/text/        entrances/, exits/, layouts/, transitions/
  layers/camera/
  layers/background/  scenes/
  layers/decor/       emoji, rough drawings, followers
  layers/postfx/      looks/
  data/concepts.en.json
  data/fonts.json
  debug/              hata ayıklama paneli
docs/edit-dili-arastirmasi.md
```

---

## 4. Edit dili — temel kurallar

Detaylı kataloglar `docs/` içinde. Burada uyulması zorunlu kurallar:

- **Sıra:** önce zamanlama, sonra hiyerarşi (hangi kelime vurgulu), en son animasyon.
- **Her satırda tek kahraman kelime.** Puanlama: stopword değilse +1, uzunsa +1, şarkıda tekrar ediyorsa (hook) +1, kavram sözlüğünde varsa +2, satır sonundaysa +1, vuruşa denk geliyorsa +1.
- **Aynı anda tek büyük şey:** yazı, kamera ve süs katmanlarından aynı anda yalnızca biri büyük hareket eder.
- **Büyük hareket bütçesi:** tam tur, dünya dönüşü, crash zoom, parçalanma gibi hareketler sınırlı. Verse'te 0–1, nakaratta 2–3, drop'ta 3–4. Her birinin cooldown'u var.
- **Tekrar cezası:** aynı giriş son 4 satırda, aynı yerleşim son 3 satırda kullanıldıysa olasılığı düşer.
- **Nakarat tanıdık ama farklı:** her nakarat aynı yerleşim/renkleri korur, kamera ve geçişler değişir. Son nakarat en yoğun.
- **Nefes anları:** satır arası > 1 vuruşsa ekran boşalır, sadece arka plan ve kamera süzülür.
- **Easing:** girişte `out` (expo.out varsayılan), çıkışta `in`. Linear sadece ilerleme maskesi ve scramble'da.
- **Zamanlama:** giriş süresi BPM'e bağlı (verse 0.5–1 vuruş, nakarat 0.25–0.5 vuruş). Kelime söylenmeden ~30–60 ms önce görünmeye başlar.
- **Okunabilirlik önce gelir:** renk kayması/glitch, kelimenin ilk ~150 ms'si dışında düşük tutulur. Süsler yazının sınır kutusuna asla girmez.
- **Kamera sarsıntısı:** trauma yöntemi (0–1, zamanla azalır, genlik = trauma², kayma Perlin/simplex gürültüden, üst sınırlı). Aynı trauma değeri renk kayması ve flash'ı da besler.
- **Büyük hareketten önce antisipasyon** (zoom-in'den önce hafif geri çekilme).
- **Filtreler "look" olarak gelir** (Sinema, Neon gece, VHS, Rüya, Ham, Kâğıt, Temiz), şarkı boyunca sabit; vuruşta sadece şiddetler oynar. Bir look'ta en fazla 4–5 filtre.
- **Arka plan 4 katman:** taban shader → parçacıklar → motif nesneleri → derinlik sisi. Sahne enerji × ton tablosuyla seçilir; ana motif kavramı varsa sahneyi o belirler. Palet **albüm kapağının baskın renklerinden** gelir.
- **Kavram efekti sınırı:** satır başına en fazla bir kavram efekti; özel emoji en fazla 8–10 saniyede bir. Emojiler çoğunlukla düz değil; parçacık, silüet ya da sahnenin parçası olarak kullanılır.

### Kelime zamanlaması (kritik)
**Güncelleme (8 Ara 2026):** LRCLIB `/api/get` artık birçok şarkıda `hasWordSync: true` ve `lyricsfile` (YAML) alanında **gerçek kelime zamanları** veriyor (boşlukla bitmeyen parçalar hece parçasıdır: "e" + "nough " = "enough"). Varsa bu kullanılır (`src/core/lyrics/lyricsfile.ts`); quantize yalnızca küçük bir düzeltme (≈±40 ms) olarak uygulanır ya da atlanır. Yoksa aşağıdaki yöntem çalışır.

LRCLIB çoğunlukla satır bazlı zaman verir. Kelime zamanı:
1. Satır süresini kelimelere hece sayısına göre paylaştır.
2. Her kelimeyi canlı tahmin edilen beat grid'e / onset'e en fazla ±120 ms kaydırarak yapıştır (quantize). **"Edit gibi" hissin en büyük kaynağı bu.**
3. Satırın son, uzun tutulan kelimesi kalan süreyi alır ve "uzatma" efektine aday olur.
LRC zamanları ile Apple Music konumu arasında offset olabilir; debug panelinde elle ayarlanabilir bir offset olsun.

---

## 5. Onaylanmış görsel referans

Sohbette onaylanan demo (canvas, tek satır):
- Verse: soğuk mavi palet, yavaş sürüklenen toz parçacıkları, kelimeler vuruşta tek tek aşağıdan kayarak (expo.out) girer, hafif zoom punch.
- Nakarat: palet ısınır (koyu kırmızı-kahve zemin), yükselen kor/kıvılcım parçacıkları, her vuruşta daha güçlü zoom punch.
- Kahraman kelime ("burning" tarzı ateş kavramı): ekranı dolduracak kadar büyük, büyükten yerine oturarak girer, titreyen turuncu renk, RGB split, kısa beyaz flash, sönen sarsıntı; satırın diğer kelimeleri küçük olarak üstünde kalır.
- Her zaman açık: film grain, sinema bantları.
Bu, "Edit kuralları açık / kapalı" karşılaştırmasında düz karaoke'ye göre hedeflenen farkı tanımlar.

---

## 6. Yapım sırası

1. **Altyapı (şimdi):** now playing → LRCLIB → LRC parse → ses yakalama (BlackHole) → FFT/RMS/onset/canlı BPM → kelime zamanlaması. Hepsini gösteren debug paneli.
2. **Yazı motoru:** troika ile 6 giriş, 3 yerleşim, kahraman kelime seçimi, PlanBuilder v1.
3. **Kamera + filtre:** 6 kamera hareketi, trauma sarsıntısı, 3 look.
4. **Arka plan:** 4 sahne, sese tepki, albüm kapağından palet.
5. **Anlam katmanı:** 50 kavramlık İngilizce sözlük, Noto emojileri, Rough.js çizim hattı (Iconify ikonu → Rough.js → çizilerek belirme), takip eden semboller.
6. **Genişletme:** 24 giriş, 10 geçiş, 9 yerleşim, 13 kamera hareketi, 14 sahne, 7 look, 150+ kavram.

Her aşamadan sonra aynı **10 İngilizce şarkıyla** "sıkılıyor muyum" testi yapılır.

### Aşama 1 — kabul kriterleri (✅ 8 Ara 2026, gerçek Apple Music + BlackHole ile doğrulandı)
- [x] Apple Music'te şarkı değişince uygulama ≤1 sn içinde yeni şarkıyı (başlık, sanatçı, albüm, süre, kapak) görür; play/pause/seek doğru takip edilir.
- [x] LRCLIB'den `/api/get` (track, artist, album, duration) ile senkron sözler alınır; bulunmazsa `/api/search`; sonuç diske cache'lenir. Sözü olmayan / enstrümantal şarkı düzgün ele alınır.
- [x] Şarkının o anki konumuna göre aktif satır ve aktif kelime doğru hesaplanır (konum, son olaydan itibaren interpolasyonla).
- [x] Sistem sesi yakalanır; debug panelinde bas/orta/tiz enerji, RMS, onset olayları ve canlı BPM tahmini görünür.
- [x] Kelime zamanlaması (hece payı + beat quantize) çalışır; debug panelinde aktif kelime vuruşla birlikte yanar.
- [x] Sözlerden tekrar eden satır grupları bulunup "nakarat" olarak işaretlenir.
- [x] LRC offset'i debug panelinden ayarlanabilir.

---

### Aşama 2 mimari kararları (8 Ara 2026)
- **Sahne birimi:** görünür yükseklik her zaman 1000, genişlik = 1000 × en-boy, orijin merkez, +y yukarı.
- **Girişler saf fonksiyondur:** `progress` (0..1, doğrusal) → `pose` yazar; three/troika import etmez. Seek güvenli, birim test edilebilir. Çıkış = aynı giriş tersten (`phase: 'out'`).
- **Harf başına animasyon:** troika'da glyph başına transform yok; meta'da `perGlyph: true` olan girişlerde kelime ayrıca harf mesh'lerine bölünür (kerning `caretPositions`'tan korunur).
- **Kelimeler 100 font boyutunda bir kez dizilir;** yerleşimin font boyutu ölçek olarak uygulanır.
- **Director durumu şarkı zamanından türetir** (olay biriktirmez): geri sarma doğru yeniden kurar, pause dondurur. v1'de satırlar üst üste binmez (`frame.lines` 0–1 eleman; dizi, ileride geçişler için).
- **Vuruş bonusu (kahraman puanı) Director'da** uygulanır, plan deterministik kalır.
- **Nakarat:** aynı grup → aynı yerleşim/giriş/palet/layoutSeed; `variantSeed` ve şiddet tekrar başına değişir; son nakarat şiddet 1.
- **Yeni giriş/yerleşim ekleme:** `src/layers/text/entrances/` (veya `layouts/`) altına dosya, `index.ts`'e kayıt; `text.test.ts` genel testleri otomatik kapsar.
- **Demo modu:** `http://localhost:5173/?demo` — sentetik 120 BPM şarkı (Space, ←/→, R).

### Aşama 3 kararları (8 Ara 2026)
- **Şarkı kimliği (`SongMood`, `src/plan/mood.ts`):** Apple Music türü + canlı enerji/BPM + canlı ton (Krumhansl–Schmuckler, `src/core/audio/key.ts`) + söz duygusu (`src/data/valence.en.json`, olumsuzlama dahil) + motif kavramlar. Güven ≥0.7 olunca kategorik kısımlar (tür, mod) kilitlenir; enerji yaşamaya devam eder.
- **Kamera dili** (`src/director/cameraCues.ts`): mood'dan 5 stil — ballad / groove / bounce / hype / heavy; her stilin kendi hareket karışımı (tablo dosya başında). Büyük kamera hareketleri yazıyla aynı bütçeyi paylaşır; crash zoom'dan önce antisipasyon pull-back'i gelir. Deterministik, şarkı zamanından türetilir.
- **Kamera hareketleri** (`src/layers/camera/moves/`): girişler gibi saf fonksiyonlar, toplanıp sınırlanır (zoom −12…+25 %, roll ±22°). Sarsıntı genliği = trauma².
- **Look'lar** (`src/layers/postfx/`): neutral → (mood kilitlenince 1 sn crossfade, şarkı boyunca bir daha değişmez) sinema / neon-gece / ham. Aynı look her şarkıda seed + mood'la farklı varyasyon alır (ton, grain, bloom, bant oranı).
- **Debug URL'leri:** `&look=<id>`, `&cam=<move>`, `&nofx`, `&entrance=`, `&hero=`, `&layout=`, `&font=`.
- **Ayar bekleyen eşikler:** enerji/stil sınırları (0.40/0.60/0.80) ve ton tahmini gerçek şarkılarla kalibre edilecek (10 şarkı testi).

### Aşama 3b — kamera × yazı ortaklığı ve söyleyiş tarzları (8 Ara 2026)
Kullanıcı isteği: kamera yazıyla birlikte çalışmalı (yakınlaşıp takip edip animasyonla uzaklaşmalı); uzatılan / harf harf / farklı söylenen kelimeler özel animasyon almalı.
- **Satır kamera modu** (`PlanLine.cameraMode`, `src/plan/cameraMode.ts`): `static` (eski davranış) / `track` (kamera söylenen kelimeyi yaylı takip eder, satır sonunda hız rampalı `reveal` ile bütün satırı gösterir, nakaratta bazen 90°/180° dönüşlü) / `journey` (kelimeler 3D'ye dağılır — `scatter-3d` — kamera her kelimeye tam söylenirken varır). Mood stili journey'leri canlı olarak track'e düşürebilir (ballad yalnız son nakaratta).
- **Odak:** TextLayer her karede kelime/harf dünya kutularını `src/layers/shared/focus.ts`'e yayınlar; CameraLayer `cue.focus`'u buradan çözer. Çerçeveleme büyük harf yüksekliğine göre (%30–45), kutu asla kesilmez.
- **Söyleyiş tarzı** (`VocalStyle`, `src/plan/vocal.ts`): held / melisma / spelled / stutter / shout. Kaynaklar: LRCLIB hece parçaları (`syllableTimes`), süre/vuruş, yazım ("sooo", "L-O-V-E", "I-I-I", "STOP!") ve canlı ses (tutulan RMS, onset). Yanlış alarm, kaçırmaktan kötü: satır-zamanlı sözlerde yalnız süreye dayanan uzatma canlı sesle doğrulanmadan kameraya yansımaz.
- **Kamera tepkisi:** held → `hold-push` (uzunsa `hold-orbit`), spelled → her harfe `letter-snap`, stutter/shout → odaklı `zoom-punch` + trauma. **Yazı tepkisi** (`src/layers/text/vocal/`): uzatılan ünlü esner + doluş + yankı, melisma'da hece dalgası, harf harf belirme, kekeleme hayaletleri, bağırmada çarpma.
- **Debug URL'leri:** `&cammode=static|track|journey`, `&vocal=held|melisma|spelled|stutter|shout`. Demo'da 0:20–0:40 arası söyleyiş vitrini var.
- **Yalnız başlangıç zamanlı lyricsfile (8 Ara 2026):** birçok LRCLIB dosyasında kelimelerin `end_ms`'i yok (ör. Slayyyter – "brand new chanel$"). Bitiş = sonraki kelimenin başı (en fazla 4 sn), son kelime = satır sonu; kelime `endImplied` işaretlenir. Bu aralık es içerebildiği için süreye dayalı uzatma daha sıkı (≥ 2.5 vuruş ve ≥ 1 sn); satırın son kelimesi ya da noktalamayla biten kelime zayıf kalır (0.2–0.3) ve kameraya ancak canlı ses doğrulayınca geçer.
- **Uzatma yazı efekti v2 (8 Ara 2026, kullanıcı v1'i "çok kötü" buldu):** harf biçimi asla bozulmaz, yani glyph'lere yatay germe (scaleX) uygulanmaz. Tutulan süre aralıkla ve ışıkla gösterilir: tracking-out (harfler nota sürdükçe eşit ve yavaşça açılır); söylenen kısmın doğrusal dolması (Apple Music Sing tarzı); dolan harflerin ~0.06 em kalkması ve parlaması, tutulan ünlünün biraz daha fazla; güçlü uzatmada yavaş dalga (~0.9 Hz, titreşim değil); nota bitince ease-in-out ile yerine oturma. Bulanık hale kopyaları yok. Melisma da germe kullanmaz. Kekeleme efektinin yankı katmanları kullanıcının çok sevdiği bir görünüm; değiştirilmez ve başka efektlere şablon yapılmaz.
- **Uzatma türleri (8 Ara 2026, `src/layers/text/vocal/heldVariants.ts`):** beş tür var. `track`: harf aralığı açılır. `multiply`: tutulan harf çoğalır ("hello" → "helllllo"; yazılmış uzatma "sooo" ise hep bu tür; çift harf varsa o harf çoğalır). `swell`: ünlü büyür, oranları korunur ve komşu harfleri iter. `wave`: harflerden yavaş dalga geçer. `push`: satır sonundaki uzun kelime yavaşça öne gelir. Seçim deterministik. Zayıf uzatma `track` olur. Diğerleri şarkı enerjisi, uzatma süresi ve kelimenin satırdaki yerine göre ağırlıklandırılır. Bir önceki uzatmanın türü cezalandırılır. Debug için `&heldfx=<tür>` kullanılır.
- **Uzatmada kamera (8 Ara 2026):** kamera kelimeye yalnız takip eden satırlarda (track/journey) yaklaşır. Sabit satırlarda ve canlı sesle onaylanan uzatmalarda kamera hareketi yok; uzaktan birden yaklaşıp geri çekilme kötü görünüyordu.
- **Araştırma ölçütü (kullanıcı):** edit teknikleri araştırılırken yalnız işinin ehli, nitelikli kaynaklar kullanılır; basmakalıp şablon/preset editler referans alınmaz.
- **Hızlı söylenen pasajlar (8 Ara 2026):** kamera kelime kelime değil **ifade grubu** (`src/plan/phrases.ts`) takip eder. Yeni grup: önceki kelimeden ≥ max(0.35 sn, 0.75 vuruş) sonra başlayan kelime, virgül/soru işareti gibi cümle sonu, ya da ≥ max(1.2 sn, 2.5 vuruş) sürmüş ≥ 3 kelimelik grup. Grup tek hedef olarak çerçevelenir (`focus.toWordIndex`); kamera minimum boşluktan hızlı hedef değiştirmez. Yavaş satırlar eskisi gibi kelime kelime gider. Hızlı satır (kelimelerin çoğu bir grupta) journey'e girmez, track'e düşer. Demo'da 0:38 civarında hızlı rap satırı var.
- **Yakınlaşma sınırları (8 Ara 2026):** odak yakınlaşması en fazla 2.6× (harf harf satırda 4×); doluluk kelimenin satırdaki en büyük kelimeye oranına göre küçülür (küçük kelimeler ekranı doldurmaz, ~%480 → ≤%160). Sabit satır çerçeveye sığmıyorsa kamera geri çekilir.
- **Kırpma yasak (8 Ara 2026):** yerine oturmuş hiçbir kelime kırpılmaz. `maskUp` maskesi yalnız hareket ekseninde kırpar (çapraz eksen açık: taşan "f", italik, uzatma/büyütme genişlemesi kesilmez) ve progress 1'de tamamen kalkar. Yeni giriş yazılırken aynı kural geçerli.
- **Reveal dönüşü:** seviyeye geri döner; gerçek dünya dönüşü Aşama 6D'de `world-turn` geçişi olarak geldi.

### Aşama 4 kararları — arka plan (8 Ara 2026)
- **Katman:** `src/layers/background/BackgroundLayer.ts`, `main.ts`'te ilk eklenen katman (yazının arkasında, PostFX'in altında). 4 katman: taban shader (`gpu/BaseField.ts`, sahne başına düşük çözünürlüklü HalfFloat RT'ye çizilir — 0.25–0.5 ölçek, uzun kenar ≤1400 px — tam ekran quad ile büyütülür) → parçacıklar → motif nesneleri (ikisi de `gpu/ParticleField.ts`: tek instanced draw call, konumlar GPU'da `travel`/`rise` skalerlerinden analitik; parçacık başına CPU döngüsü yok) → derinlik sisi (`deep` renginde alfa quad, yazı ekrandayken ortada daha yoğun).
- **Kamera takibi:** arka plan 3D dünyanın parçası değil, ekran uzayında çizilir ve kamerayı izler (`gpu/view.ts`): dönme/roll tam, öteleme/dolly katman derinliğine göre küçük paralaksla (taban 0.05). RT bir önceki karenin görüşüyle çizilir, kompozit o karenin kamerasıyla örnekler (gecikme yok, %8 overscan).
- **4 sahne (v1):** `gradient` (akışkan mesh gradyan; nötr/pop/aydınlık, aynı zamanda mood oturmadan önceki "nötr" sahne), `nebula` (domain-warp fbm duman; gizemli/karanlık/ağır — tozu nakaratta yükselen kora dönüşür, §5), `starfield` (gökyüzü + kameraya akan yıldızlar; gece/enerjik/aydınlık), `rain-glass` (buğulu camın arkasında şehir bokeh'i, buharlaşan + akan damlalar mercek gibi kırar; hüzün/özlem/R&B). Yeni sahne: `scenes/` altına tek dosya + `scenes/index.ts` kaydı + `selectScene.ts` tablosunda satır.
- **Sahne seçimi** (`selectScene.ts`, tablo dosya başında): enerji × valence/mod + tür ipuçları + motif puanı, seed'li ≤0.3 jitter. Sözlerde ≥3 kez geçen bir kavram tabloyu ezer (rain/water/city → rain-glass, sky/night → starfield, fire → nebula, light → gradient). Ömür (`sceneState.ts`): nötr → mood kilitlenince (`locked` / güven ≥0.7, ya da 30 sn sonra eldeki mood'la) 1 sn crossfade → şarkı boyunca sabit. Seed varyasyonu: renk tonu ±8°, yoğunluk, hız (enerjiyle), warp ölçeği, yerleşim seed'leri.
- **Motif nesneleri** (`motifs.ts`): şarkının motif kavramı sahnenin varsayılan nesnelerini değiştirir (fire → kor, rain → yağmur çizgileri, cold → kar, night/sky → parıldayan yıldızlar, light/heart/city → bokeh); sahnenin kendi parçacık türüyle aynıysa atlanır.
- **Bölüm sürüşü** (`drive.ts`, plan + şarkı zamanından saf fonksiyon, seek güvenli): verse soğuk/sakin (warm 0, level .55), nakarat sıcak/zengin (warm 1, level .8 + tekrar başına .04), son nakarat level 1, bridge/outro/intro arada; nakarata geçiş ilk satırına 0.2 sn kala başlar ve 0.9 sn sürer (tek güçlü geçiş), diğerleri 2.5 sn süzülür; nefeste level %18'e kadar düşer.
- **Sese tepki:** bas → yavaş şişme (parlaklık), vuruş → küçük nabız (yalnız kilitli grid'de), onset → parçacıkların bir kısmında kıvılcım, RMS → `travel` hızı, tiz → parıltı. Hepsi zarflı (hızlı yükselip yavaş düşer), asla strobe değil. `bigMove.owner` doluysa ya da trauma yüksekse `calm` → tüm tepkiler ×(1 − 0.75·calm), hareket yavaşlar (aynı anda tek büyük şey).
- **Palet** (`src/layers/shared/palette.ts`, saf): kapak 48×48'e küçültülür → OKLab'da median cut + uzak nokta tohumları (küçük canlı alanlar kaybolmasın) + k-means → baskın renkler. Roller: deep / mid / accent / glow / text / hero. Verse kapağın **en soğuk**, nakarat **en sıcak** renkli tonuna anahtarlanır (tek tonlu kapakta ±12° kaydırma, renksiz kapak renksiz kalır — renk uydurulmaz). Metin ve kahraman, "arka plan tavanı"na (mid, accent'e %30 karışık) karşı WCAG kontrastı ≥4.5 olana dek açılır; yetmezse arka plan koyulaşır. Mood kilitlenince palet mood'a göre tonlanır (enerji → doygunluk, valence → hafif aydınlık). Kapak yoksa seed + mood'dan üretilir (pozitif → sıcak, negatif → soğuk tonlar; mood yokken neredeyse gri). Geçişler (kapak gelince, kilitte, şarkı değişince) 1 sn; verse↔nakarat karışımı düz OKLab (arada gri tona iner, ara renk icat etmez).
- **Paylaşım:** BackgroundLayer her karede çözülmüş rolleri `PaletteStore`'a (`src/layers/shared/paletteStore.ts`, sahne başına bir tane) yazar; TextLayer `text` / `hero` rollerini oradan okur (eski `COLOR_WORD`/`COLOR_HERO` kaldırıldı; `plan.paletteKey` artık metin rengini belirlemiyor).
- **Demo:** `?demo` küçük üretilmiş bir kapak kullanır (gece mavisi + turuncu güneş + magenta pus): verse mavi, nakarat şarap-turuncu.
- **Debug URL'leri:** `&scene=gradient|nebula|starfield|rain-glass` (baştan kilitli, fade yok), `&palette=ff3366,1a1a2e,ffd166` (kapak renkleri yerine, ilk = baskın) veya `&palette=fallback` (kapağı yok say). Panelde sahne satırı + rol swatch'ları (deep, mid, accent, glow, text, hero).
- **Doğrulanmadı / ayar bekleyen:** 4K'da GPU süresi ölçülmedi (bütçe hedefi ≤3 ms; RT tavanı ve sahne çözünürlükleri ilk ayar düğmeleri); canlı ses tepkisi tarayıcı önizlemesinde denenemedi (birim testli); seçim tablosu eşikleri 10 şarkı testiyle kalibre edilecek.

### Aşama 4b — grafik arka plan sahneleri (8 Ara 2026)
Kullanıcı isteği: arka plan şarkının ruhuna, türüne ve **sözlerine** daha özel uysun. İlk 4 sahne (gradient, nebula, starfield, rain-glass) "yumuşak GPU atmosferi"; bunlara usta işi kaynaklardan (jenerik tasarımları, stüdyo klipleri; şablon editler değil) seçilmiş 5 grafik üslup eklendi. Toplam 9 sahne.
- **`halftone` (Serigrafi):** Spider-Verse kapanış jeneriği, Kuntzel+Deygas "Catch Me If You Can". Kapaktan 2–3 düz mürekkep; düşük frekanslı gürültüden büyük düz şekiller + çevresinde döndürülmüş, okunacak kadar iri nokta ekranı (fwidth AA, hücre çok küçülünce düz tona iner: moiré yok). Bas → noktalar şişer. Nakarat → mürekkep plakaları **sert kesmeyle** yer değiştirir ve şekiller yeniden kesilir (warm > 0.5 eşiği, fade yok). Yazının arkasında düz mürekkep seyrek noktaya döner. Uyum: pop, k-pop, latin, punk, majör, pozitif valence, orta-yüksek enerji.
- **`riso` (Risograf):** Rapapawn, Hiromu Oka. Kapağın accent/glow/mid renklerinden doygunluğu artırılmış 2–3 spot mürekkep; organik leke/fırça şekilleri yavaş süzülür; plakalar 1–3 px kaymış, kilitli grid'de her vuruşta piksel jitter; tane + kâğıt dokusu 12 fps (ikişerli) yeniden tohumlanır; kenarlar taneli eşikle "aç" kalır. Kâğıt: palet tavanı açıksa açık kâğıt + çarpımsal mürekkep (kâğıt ≤ tavan), koyuysa koyu zemin + açık mürekkep (screen); tavan aydınlığına göre yumuşak geçiş. Uyum: indie, folk, lo-fi/ambient, singer-songwriter, düşük-orta enerji, nötr/hafif hüzünlü.
- **`cut-paper` (Kesik kâğıt):** Saul Bass (Anatomy of a Murder, The Man with the Golden Arm). Tek baskın zemin + 6 sert kenarlı kâğıt şekil (çubuk, levha, üçgen parça, disk), hafif lif kenarı ve yumuşak gölge; merkez boş. Şekiller **kaymaz, sıçrar:** konum = f(vuruş indeksi) (kilitli grid yoksa şarkı zamanı); nakaratta her ölçü, diğer bölümlerde iki ölçüde bir, şekillerin yarısı yarım vuruşta 3 kare (ikişerli) adımla yeni yerine geçer. Birikmiş durum yok, seek güvenli. Uyum: caz, funk, soul, blues; orta enerji, groove tempo (≈105 BPM), pozitif valence.
- **`op-art` (Op-art çizgiler):** Vertigo (Bass + John Whitney), Whitney'in Catalog/Arabesque'i, Bridget Riley. Seed'le 4 aileden biri: eşmerkezli halkalar, logaritmik spiral, Whitney "gül" halkaları, Riley dalga bantları. İki ton (deep ↔ mid/accent), analitik AA (spiral için atan dikişi güvenli), çok sıklaşınca ortalama tona iner. Yavaş sabit dönüş/morf (hafif baş dönmesi), bas fazı ilerletir, **asla flaş yok**. Yazının arkasında koyu, düşük kontrastlı sakin disk. Uyum: elektronik, trance/techno, hipnotik, yüksek enerji + nötr valence, ≈126 BPM; motifler spin/dream/fall/mind.
- **`type-wall` (Söz duvarı):** UVA'nın Massive Attack "100th Window" kelime duvarı, Ryoji Ikeda test pattern, Bon Iver 22, A Million. Şarkının kendi kelimeleri (büyük harf, stopword'süz; satır kahramanı ×3, ≥3 kez geçen hook ×2) sıralar halinde farklı hızlarda kayar (bazıları ters); vuruşta birkaç sıra accent mürekkebe **sert** geçer. Duvar ≈%10–20 aydınlık, yazının arkasında daha da söner. Atlas Canvas2D ile kurulur (2048², 32 sıra; R dolu, G kontur), font fonts.json'daki ilk "condensed" font (Anton) FontFace ile; yüklenene dek sistem grotesk'i, yüklenince atlas yeniden kurulur. Söz yoksa soyut sembol/sayılar. Uyum: hip-hop/rap, alternatif, elektronik, punk; **saniyedeki söylenen kelime** yüksekse (rap ≈3.5–5) güçlü öne çıkar.
- **Seçim tablosu** (`selectScene.ts` başında, 9 satır): her sahne = mood terimi (enerji üçgeni, valence, mod, tempo) + tür ağırlığı (yalnız en iyi eşleşen tür, 0.8–2.5) + motif (+0.6, en çok 2) + type-wall için kelime yoğunluğu `2.4·clamp((wps − 2.6)/1.6)`. `wps` = `lyricWordRate(plan)` (satırın ilk ile son kelime başlangıcı arası; uzatılan son kelime saymaz), `SceneTimeline.setLyricStats` üzerinden gelir. Motif ezmesine eklendi: spin → op-art, words → type-wall. Yeni kavramlar (`concepts.en.json`): spin, dream, mind, words. Izgara testi: her sahne bir yerde kazanır, hiçbiri %30'u geçmez.
- **Sözleşme değişikliği (küçük):** `SceneDrive.beat` + `beatLocked` (grafik sahneler vuruşta sert keser); shader'da `u_text`, `u_beat`, `u_beatLocked`, isteğe bağlı `u_tex`/`u_texInfo`; `SceneDef.texture?({plan, seed})` → `{image, info, ready?}` (BackgroundLayer örnek oluşunca ve her `setPlan`'da kurar, örnekle birlikte dispose eder); `SceneMeta.rtMax?` (desenli sahneler daha keskin RT: halftone 0.6, op-art 0.75, type-wall 0.6). `glsl.ts`'te ortak `GRAPHIC` yardımcıları: `screenPos`, `centreMask`, `textHold`, `aastep`, `rot2`, `ceilLab`, `capL`, `stepTime` (12 fps).
- **Zanaat kuralları (5'i için):** tüm renkler palet rollerinden (kapak); parlaklık arka plan tavanının altında (capL), sis perdesi ortak; grafik sahneler durum değiştirirken **sert keser** (plaka değişimi, şekil sıçraması), sürüklenme eski 4 sahnenin işi; tane/jitter 12 fps; desenler p koordinatına bağlı ve fwidth ile AA (kamera hareketinde titremez); yazı için negatif alan; `calm` jitter/sıçrama genliğini düşürür.
- **Debug:** `&scene=halftone|riso|cut-paper|op-art|type-wall`; paneldeki sahne düğmeleri artık kayıttan (id + meta.label) türetiliyor — yeni sahneler kendiliğinden görünür.
- **Doğrulanmadı / ayar bekleyen:** tablo ağırlıkları 10 şarkı testiyle kalibre edilecek (op-art dar bir nişte kazanıyor, bilinçli); riso'nun açık-kâğıt modu demo paletinde (koyu) görülmedi; 4K'da GPU süresi ölçülmedi (op-art RT ≤2400 px); canlı ses tepkileri (bas şişmesi, beat jitter) tarayıcıda yalnız demo grid'iyle görüldü.

### Aşama 4c — sahne düzeltmeleri + 4 yeni sahne (8 Ara 2026)
- **Düzeltmeler:**
  - **riso:** Koyu kapakta artık opak OKLab mürekkepler kullanılıyor. Zeminden en az 0.2–0.24 L açıklar, tavanı aşmıyorlar. Plakalar üst üste biniyor. Mürekkepler aynı tondaysa ya da gri kalırsa ikinci mürekkebin tonu 0.75 rad döndürülüyor.
  - **halftone:** Mürekkepler arasında asgari ayrım var: L farkı ≥ 0.15 / 0.22 ve asgari kroma. Tonları yakınsa B mürekkebi döndürülüyor.
  - **cut-paper:** Koyu şekiller sisle griye dönmüyor, çünkü sahne sisi ×0.2. Vurgu ve açık kâğıt asgari kromalı.
  - **type-wall:** Nakarat duvarı daha sönük (parlaklık 0.72 + …, sıcak vurgu ≤ 0.78), böylece öndeki söz hep baskın.
- **Sahne sözleşmesi:** `meta.fog` (her zaman açık sis için çarpan, crossfade ağırlıklı). Yazı arkasındaki scrim hiç azaltılmaz.
- **GLSL yardımcıları:** `groundFor`, `inkAt`, `hueRot`, `hueDist`, `toScreen`, `centreMaskAt`, `sdSeg`, `sdBox2`, `smin`.
- **Yeni sahneler:**
  - **film-grit** (Kyle Cooper, *Se7en*)
    - Görünüm: siyaha yakın zemin, kazınmış lekeler, 12 fps çizik / toz / gate weave / titreme, dikey ışık sızıntısı.
    - Tepki: onset → çizik patlaması. Arka vuruşlarda (2 ve 4, yalnız kilitli grid) küçük bir sarsıntı ve sönük bir flash var. Flash ≤ 0.05 L ve ~0.1 vuruşta söner, strobe yok.
    - Uygunluk: metal, punk, rock, karanlık ve agresif şarkılar. Bu sahne yüksek enerji × karanlık bölgeyi nebula'dan alıyor.
  - **dither** (Lucas Pope dersi)
    - Görünüm: Bayer 8×8, iki mürekkep. Hücreler p'ye çivili ve hücre merkezinde değerlendiriliyor, yani kamera hareket edince desen yüzmüyor.
    - Tepki: bas eşiği kaydırır. Nakaratta küre tarafı ve ışık yönü sert biçimde değişir. Yazı arkası temiz kalır.
    - Uygunluk: soğuk, melankolik, alternatif, elektronik.
  - **double-exposure** (Patrick Clair, *True Detective*)
    - Görünüm: merkez dışında bir SDF silüeti (kafa / el / ağaç / dağ), içi duotone manzara. Silüet sahnenin parçası.
    - Tepki: bölüm sıcaklığıyla verse manzarası ↔ nakarat göğü arasında silme geçiş.
    - Seçim: silüet `SILHOUETTE_MOTIFS` ile motiften gelir.
    - Uygunluk: country, folk, singer-songwriter; ev / yol / anı.
  - **glow-lines** (Imaginary Forces, *Stranger Things*)
    - Görünüm: siyah zemin, emissive çizgiler ve halation. Dört yerleşim var: çerçeve, ufuk + yol, çizgi çifti, yarım güneş.
    - Zamanlama: nakaratta 4 ölçüde, başka yerde 8 ölçüde bir sert kesme. Her kesmede push-in yeniden başlar.
    - Tepki: ampul titremesi (12 fps), downbeat nefesi.
    - Uygunluk: synthwave, 80'ler, gece sürüşü (pop + minör).
- **Yeni kavramlar:** fear, home, road, drive.
- **Seçim tablosu:** 13 satır (`selectScene.ts` başı). Izgara kazanma payları:

  | Sahne | Pay |
  |---|---|
  | rain-glass | %16.0 |
  | halftone | %14.9 |
  | nebula | %14.8 |
  | film-grit | %9.4 |
  | type-wall | %8.6 |
  | double-exposure | %8.4 |
  | cut-paper | %7.7 |
  | starfield | %6.3 |
  | riso | %6.2 |
  | gradient | %3.4 |
  | dither | %2.5 |
  | op-art | %1.3 |
  | glow-lines | %0.5 |

  Hepsi bir yerde kazanıyor, hiçbiri %25'i aşmıyor.
- **Bilinen sınırlar:**
  - riso'nun açık kâğıt modu bugünkü kontrast mantığıyla tetiklenmiyor, çünkü palet her zaman koyu arka plan + açık yazı üretiyor. Gerçek açık kâğıt için palet ya da yazı katmanında koyu yazı desteği gerekiyor.
  - glow-lines ve op-art'ın nişleri dar.
  - Sese tepkiler gerçek sesle denenmedi.
  - 4K'da GPU maliyeti ölçülmedi.

### Aşama 4d — arka plan yazının gerçek kutusuna girmez (8 Ara 2026)
- **Kural:** §4'teki "süsler yazının sınır kutusuna asla girmez" kuralı büyük, sert kenarlı arka plan şekilleri için de geçerli.
- **Kutu nereden geliyor:** BackgroundLayer, odak kayıt defterinden (`src/layers/shared/focus.ts`) kelime kutularını alıp kameranın son çizilen karesindeki görünüm-projeksiyonuyla ekrana yansıtır. Birim ekran yüksekliği, merkez 0. Kod: `src/layers/background/textBox.ts`.
- **İki kutu var:**
  - **shown:** gösterilen kelimeler + sıradaki kelime. Keep-out bunu kullanır.
  - **line:** satırın tüm kelimeleri. Yerleşim kararları bunu kullanır.
  - Ekran dışındaki ya da kameranın arkasındaki kelimeler sayılmaz. Her kelime ekrana kırpılır.
- **Yumuşatma:**
  - Kutu hızlı büyür (8/s) ama yavaş küçülür ve kayar (3/s). Ekran boşken son kutu tutulur. Seek'te anında yerine oturur.
  - Kutu sahnelere `u_textBox` olarak gider.
  - Bölüm mandalı `d.textBoxSection` yalnız bölüm kesmesinde, bir de bölümün ilk yeni satırı göründüğünde değişir.
- **GLSL yardımcıları:**
  - Mesafe ve keep-out: `textBoxSdf(p, pad)`, `textKeepOut(p, pad, soft)`.
  - Sahne düzleminde kutu ve kutudan itme: `textBoxP(pad)`, `pushOutOfText(c, e, pad)`.
  - `centreMask()` ve `textHold()` artık sabit merkez lekesi değil, gerçek kutuyu izliyor.
- **Sahneler:**
  - **double-exposure:** Silüet yazının karşı tarafına, boş alana sığacak ölçekte yerleşir. Bu karar yalnız bölüm kesmesinde değişir. Sığmazsa küçülüp söner. Canlı kutu ayrıca silüetin içini ve kenar ışığını oyar.
  - **glow-lines:** Çerçeve yazı kutusunu payla sarar, çizgi çifti kutunun üstüne ve altına kayar. Tüm çekirdek çizgiler ve hale kutu + pay içinde sıfıra iner.
  - **cut-paper:** Kâğıt şekilleri kutudan dışarı kayar.
  - **halftone:** Düz mürekkep alanları oyulur.
  - **riso:** ~~Lekeler kutuda %15'e iner.~~ Kullanıcı isteğiyle kaldırıldı (8 Ara 2026): yazının arkasında dikdörtgen oyuk yok, baskı her yerde eşit; mürekkepler koyu modda tavanın altında, kâğıtta kâğıt tabanının üstünde kalır, yazı arkası scrim 0.25 (`textScrim`).
  - **dither:** Küre yazının karşı tarafında durur. Yazı arkası artık temizlenmiyor, belli belirsiz kısılıyor (≈%45–65): kutuya sıkı, yuvarlak köşeli, yumuşak kenarlı; çerçeve görünmez (kullanıcı, 8 Ara 2026).
  - **film-grit:** Işık sızıntısı kutuda kısılır.
  - **op-art ve type-wall:** Yazının arkasında sakin disk / kısma yok (kullanıcı, 8 Ara 2026); çizgiler tavanın altında, kâğıtta her yerde kâğıt tabanının üstünde; yazı arkası scrim 0.25.
  - **Yumuşak atmosfer sahneleri** (gradient, nebula, starfield, rain-glass) olduğu gibi kaldı.
- **Bilinen:**
  - Kamera takipteyken satır ekranın çoğunu kaplıyorsa silüet o bölüm boyunca sönük kalır. Demodaki nakarat bunun örneği.
  - Sis scrim'i hâlâ sabit merkez maskesini kullanıyor.
- **Şarkı test kaydı (8 Ara 2026):** `src/debug/songLog.ts` her gerçek şarkıda kararları (mood zaman serisi, kilit anı, sahne/look/kamera stili, BPM, satır planı, söyleyiş + uzatma türü) `<app data>/test-logs/<tarih>_<sanatçı>-<şarkı>.jsonl`'a yazar (Rust `test_log_append`). İzlerken `k` = kötü, `i` = iyi işareti (zaman + ekrandaki satır). 10 şarkı testi ve eşik kalibrasyonu bu kayıtlarla yapılır.

### 10 şarkı testi — 1. tur düzeltmeleri (8 Ara 2026)
Kullanıcı 10 şarkıyı dinleyip k/i oyu verdi (kayıtlar: `test-logs/tur1/`). Ana oturumda düzeltilenler:
- **Bozuk lyricsfile:** bazı LRCLIB kayıtlarında kelime zamanlı dosya başka bir kesime göre zamanlanmış (Arctic Monkeys – Do I Wanna Know?: lyricsfile 9 sn erken ve sıkışık, syncedLyrics doğru). `wordSyncAgreesWithLrc` satır başlarını karşılaştırır; medyan fark > 0.6 sn ya da satırların ¼'ünden fazlası > 1.2 sn ise kelime senkronu atılır, satır senkronu kullanılır.
- **Satır zamanlı sözlerde uzatma yok:** hece payıyla tahmin edilen kelime süresinden uzatma çıkarılmaz (Get Lucky / Adele'de neredeyse her kelime uzatılıyordu). Yalnız satırın son kelimesi (bölmenin `held` işareti), yazılı uzatma ve tire kuyruğu.
- **Canlı uzatma terfisi daraltıldı:** miksin RMS'i sesin tutulduğunu kanıtlamaz (grup çalmaya devam eder). Stopword asla terfi etmez; yalnız satırın son kelimesi ya da (gerçek kelime zamanında) cümle sonu kelimesi.
- **Hızlı satırlar ifade grubuyla belirir:** saniyede ≥ 3.2 kelime ya da hızlı satır (phrases.ts) → ifade grubunun tüm kelimeleri grubun ilk kelimesiyle birlikte, en fazla 0.16 sn'lik girişle gelir; söylenen kelime vurgusu kelime kelime ilerler (HUMBLE.'da kelimeler "geç geliyor" gibiydi).
- **Türkçe Apple Music tür adları:** Alternatif, Elektronik, Dans, Caz, Klasik, Film Müzikleri, Şarkıcı/Söz Yazarı, Halk, Dini, Dünya, Çocuk, Noel.
### 10 şarkı testi sonrası kalibrasyon (8 Ara 2026)

- **Enerji artık kazançtan bağımsız ölçülerden geliyor** (`src/core/audio/timbre.ts`, `src/plan/mood.ts`). Eski girdiler (AGC'li RMS, uyarlanır eşikli onset sayısı) göreli ölçülerdi; her master aynı yere düşüyordu (0.36–0.63). Yeni özellikler: saniyedeki vurmalı tiz geçiş sayısı (`hit`, en güçlü ipucu), parlaklık (≥4 kHz payı), spektrum doluluğu, bas payı, vuruş ızgarası güveni (`pulse`), tempo × pulse. Ağırlıklar ve rampalar dosya başındaki tabloda; gerçek enstrüman loop'larıyla (Apple Loops) ayarlandı. Solo piyano/pad 0.11–0.33, davullu grup 0.43–0.78, disco/house 0.79–0.92. −18 dB'de sonuç aynı.
- **Bilinen sınır:** gitar duvarlı rock loop'ları yalnız 0.47–0.57 okuyor (ziller ve distorsiyon geçişleri maskeliyor). Kamera stili bunu türe göre düşük eşikle telafi ediyor (rock ≥0.58, metal/punk ≥0.50 → heavy). Vokalli tam şarkılarda henüz doğrulanmadı.
- **Tür etiketi artık az sayıyor:** ses duyulunca enerji %90 sesten gelir ("Alternatif" hem Bon Iver hem Imagine Dragons). Sahne tablosunda tür ağırlığı sahnenin enerji uyumuyla çarpılır (`GENRE_FLOOR` 0.4); look tablosunda `pop` ve `alternative` yarım sayılır.
- **Valans:** mod ağırlığı 0.45 → 0.30 ve ton güveniyle çarpılır; minör, şarkı sürükleyiciyse ağırlığının %60'ına kadarını kaybeder; yeni "drive" terimi (0.20) yavaş/seyrek şarkıyı aşağı, sürükleyici şarkıyı yukarı çeker, ama sözler karanlıksa yukarı çekmez (yüksek enerji + karanlık söz = agresif, mutlu değil).
- **Tek kilit kuralı:** kamera stili, look ve sahne aynı anda, yalnız `mood.locked` ile kilitlenir (`moodSettled`). Kilit: güven ≥0.7 ve ≥8 sn ses, ya da ≥20 sn ses, ya da ses hiç yoksa 12 sn çalma. "Şarkı zamanı ≥30 sn" yedeği kaldırıldı (0:30'a sarınca 0.2 sn sesle sahne seçiliyordu).
- **Motif artık mutlak değil:** sözde ≥3 kez geçen kavram sahnesine güçlü bonus verir (2–3 puan) ama yalnız sahnenin enerji aralığında (`MOTIF_ENERGY`); yüksek enerjili şarkıda mecazi "rain" yağmurlu cam getirmez.
- **Ballad'da crash zoom yok;** ballad eşiği enerji < 0.42, tür ne derse desin.
- **Tempo:** tarak 4 → 8 diş (senkoplu vuruşta 2:3 hatası: HUMBLE 100/150, Blinding Lights 112/171), güven son 8 tahminin uyumuyla ölçeklenir (vuruşsuz şarkı kilitlenmez), oktav geçişi 12 ardışık tahmin ister. Director ızgarayı güven ≥0.35'te kullanır, 0.21'in altında bırakır.
- **Seek:** konum sıçraması 300 ms içinde geri dönerse seek sayılmaz (Apple Music bazen bir an eski seek hedefini bildiriyor; şarkı ortasında BPM sıfırlanıyordu). Gerçek seek'te tempo korunur, yalnız faz ~2 sn'de yeniden bulunur.
- **Log ve araçlar:** `s` ve `mood-lock` kayıtları ham girdileri taşır (`eAudio, hit, bright, full, bass, lvStd, pulse, ons, lvl, heard, keyConf, gBpm, gConf`); yeni `seek` / `jump` kayıtları var. Çevrimdışı araçlar `scripts/calibration/` altında (`pnpm vitest run --config scripts/calibration/vitest.config.ts <energy|tempo|lyrics|replay> --reporter=verbose`). `replay` log'ları güncel tablolarla yeniden oynatır.
- **Sıradaki test turunda bakılacak:** 10 şarkının gerçek `eAudio` değerleri (beklenen: Adele/Billie ≈0.15–0.25, Bon Iver ≈0.35, Arctic ≈0.5, Tame Impala ≈0.65, Get Lucky/Levitating/Blinding Lights ≈0.8, HUMBLE ≈0.7, Believer ≈0.8); sapma varsa `ENERGY_FEATURES` rampaları `replay` ile yeniden ayarlanır.

### 10 şarkı testi — 2. tur düzeltmeleri (8 Ara 2026)
2. tur kayıtları: `test-logs/` (tur1 ayrı klasörde). Kalibrasyon büyük ölçüde tuttu (BPM 10/10'a yakın kilitli, enerji ayrışıyor: Adele 0.34, Billie 0.27, Get Lucky 0.86). Düzeltilenler:
- **Satır zamanlı sözlerde kelimeler geç kalıyordu** (Get Lucky 1–2 sn, Believer bazı yerlerde): LRC satır aralığı uzatılan notu ve sonraki satıra kadarki esi de içerir; kelimeleri bütün aralığa yaymak onları geciktiriyordu. Artık hece süresi canlı tempodan: yarım vuruş (`syllableSecForTempo`, 0.16–0.42 sn; tempo bilinmezken 0.3). Grid güvenilir olunca (conf ≥ 0.35) satırlar bu süreyle yeniden bölünür; artan süre son kelimeye kalır.
- **Çok yavaş şarkılar (8 Ara 2026, Radiohead – Nude):** şarkının söz hızı < 1.1 hece/sn ise (Nude ≈0.73) hece süresine tabandan şarkının kendi temposu gelir: ortalama hece aralığının %60'ı, en fazla 0.9 sn (`slowSongSyllableSec`). Yarım vuruş kuralı açılış satırını 1.6 sn'de yakıyordu, şarkıda ~9 sn'ye yayılıyor; ayrıca canlı tempo 64/85/128 arasında gidip gelince bölme değişmiyor. Normal şarkılar (balad 1.2–1.9, pop 2–3.5) etkilenmez.
- **Kelime zamanlı alternatif kayıt:** `/api/get` yalnız satır zamanlı kayıt döndürünce `/api/search` içinde aynı süreli (±2 sn), satır zamanlarıyla uyuşan, kelime zamanlı kayıt aranır ve kullanılır (`pickWordSyncAlternative`; Adele ve HUMBLE. için bulundu). Cache'teki eski kayıtlar bir kez yükseltilir (`wsChecked`).
- **Giriş şarkı değildir:** sakin girişli şarkılar (Levitating, Blinding Lights) 8 sn'lik giriş sesiyle "ballad"/yağmurlu cam olarak kilitleniyordu, gövde 0.7 enerjideyken. Senkron sözler varsa ilk söz satırına girince enerji/tını istatistikleri sıfırlanır (tempo/ton kalır) ve kilit gövdeden ≥ 8 sn ses ister (`BODY_LOCK_AUDIO_SEC`; zorla 14 sn, giriş 60 sn'yi aşarsa yine kilitlenir). `MoodUpdate.songTime` gerekir.
- **Söz duvarı (type-wall) görünmüyordu** (koyu/gri kapak): mürekkep tavana yarı yolda ve zeminden ≥ 0.12 L açık; yazı arkasındaki kısma 0.75 → 0.5 (sis scrim yine korur).
- **Açık kalan:** Adele'de tempo 135 (yarı hız 67 olmalı) kilitlendi; balad yazı/kamera vuruşlarını hızlandırabilir. 3. turda bakılacak.

### 3. tur düzeltmeleri (8 Ara 2026)
- **Uzatma dolumu artık "önce parlak, sonra sönüp yanma" yapmıyor:** yazılı ya da plandaki uzatma (kelimeden önce bilinen) kelimeyi ilk karesinden sönük gösterir (ifade grubuyla erken belirse bile); canlı sesle kelimenin ortasında bulunan uzatma (`VocalInfo.knownAt`, Director'ın terfi anı) kelimeyi hiç söndürmez, yalnız ışık/kalkma ekler ve zarfı o andan başlar (aralık açılması sıçramaz). Kural: ekranda tam parlak görünmüş bir kelime sonradan söndürülmez.
- **Söz duvarı yazının arkasında kararmıyor:** duvar artık her yerde eşit (yazı arkası kısması kalktı), mürekkep tavana %70 yolda ve zeminden ≥ 0.16 L açık. Yeni sahne meta alanı `textScrim` (yazı arkası sis perdesi çarpanı, varsayılan 1); type-wall 0.25. 4c'deki "scrim hiç azaltılmaz" kuralının tek istisnası: mürekkebi her yerde tavanın altında kalan sahne.

### Aşama 5 kararları — anlam katmanı (8 Ara 2026)
- **Kavram sözlüğü** (`src/data/concepts.en.json`, 61 kavram): eski id'lerin hepsi korundu; kelimeler çekimleriyle yazılı (stemmer yok, tam eşleşme), bir kelime tek kavramda. Alanlar: `exclude` (anlam dışı ifadeler: "fall in love", "break of dawn", "so high"), `priority` 1–5, `family` (sahne motifi: sun → light, star → sky, love → heart, diamond → money), `emoji` (Noto kod noktası), `emojiUse` (pop | burst | rain | rise | silhouette), `drawing` (Tabler ikon id), `follower`, `valence`; soru satırı `punctuation: "?"`. `lookup()` family döndürür (selectScene / mood değişmedi); ince id `concept()` / `matchLine()` ile.
- **Satırın kavramı** (`lineConcept`, `src/plan/concepts.ts`): satır başına tek kavram; puan = priority, kahraman kelimeyse +2, eşitlikte sonraki kelime. `PlanLine.conceptWordIndex`. Kahraman puanındaki +2 kuralı aynı, artık exclude'a uyar.
- **Süs katmanı** (`src/layers/decor/`, `DecorLayer`): yazı katmanından sonra eklenir, renderOrder 40–98 (arka planın üstü, yazının altı). Program plan + seed'den saf (`schedule.ts`), satır başına ≤ 1 öğe; öğeler her karede şarkı zamanından kurulur (seek güvenli), satır çıkınca / şarkı değişince dispose. Karede Rough.js çalışmaz; Lottie yalnız görünürken ve kare değişince çizilir.
- **Süs türleri:** `emoji-pop` (Noto animasyonlu emoji kelimenin yanında backOut ile, 24 fps adım); `emoji-particles` burst / rain / rise (tek instanced draw call, GPU'da analitik); `silhouette` (büyük, sönük, paletle tonlanmış emoji, bölüm kutusunun boş tarafında); `drawing` (Tabler ikonu → Rough.js → şerit geometri, çizilerek belirir, silinerek çıkar, 3 varyantla 10 fps "boiling"); `follower` (circle, orbit, underline, scribble, highlighter, brackets, sparkles, bounce).
- **Program kuralları:** kavram efekti olasılığı verse .5, nakarat .85, bridge .7, intro/outro .4, son nakarat 1 (+0.1 / priority puanı 2'nin üstünde). Özel emoji arası 8–10 sn (sonra 5–7 sn, bkz. süs yoğunluğu), çizim arası ≥ 4 sn (sonra ≥ 3 sn); aynı tür art arda iki satırda yok, iki satır önceki yarı ağırlık; olumsuz valence zıplayan tepkileri azaltır. Kavramsız satırlarda bölümün "karakter" takipçisi (aynı nakarat şarkı boyunca aynı takipçi; verse bloğunda en fazla bir, güçlü kahramanda). spelled / stutter / shout kelimeye süs yok; güçlü uzatma (≥ 0.45) yalnız takipçiyi engeller.
- **Büyük süs bütçesi:** silüet ve tam ekran yağmur/yükseliş, blok bütçesinden yazının büyük girişleri düşüldükten sonra ≥ 1 kalırsa; verse/nakarat/bridge (intro/outro değil), blokta en fazla bir, journey satırında ve büyük kahraman girişinde yok; yeri olan blokta ×1.5 ağırlık. Bütçe yoksa yağmur/yükseliş seyrek sürüme düşer (kenarlarda 7–12 küçük emoji, büyük sayılmaz). Çalışırken `bigMove.owner` başkasındaysa ya da büyük kamera hareketi sürüyorsa büyük süs `calm` ile geri çekilir. `src/director/` değişmedi.
- **Yerleşim** (`placement.ts`, `items.ts`): referans harflerin görünen kutusu (`glyphBox`), takipçiler için dinlenme genişliği (`WordFocus.restWidth`, uzatma payı hariç). Pop/çizim yuvası (sağ, sol, üst, çaprazlar; ölçek 1 → 0.45) öğe belirene dek canlı kamerayla yeniden seçilir, sonra kilitlenir (`SlotChooser`); yer yoksa tahmini kadraj. Takipçiler kelimeyi sarar; uygunluk çizilen şeklin örnek noktalarıyla diğer kelimelerin harf kutularına karşı test edilir (`fitFollower`): circle/orbit elips → köşeli superelips, brackets üç boşluk, sparkles halkanın boş noktaları, bounce tek sıra satırda; yedek zinciri önce diğer sarma şekilleri, en son highlighter. Highlighter gerçek fosforlu kalem: tonu arka plana en uzak palet rengi (kroma ≥ 0.15), yazı ≥ 3:1 okunana dek yalnız açıklık değişir, eğik bant, kelime söylenirken soldan sağa. Süsler kelimenin girişi oturunca başlar (`landTime`), kamera öğeyi bir kelimenin üstüne iterse söner (`screenFade`). Pop, çizim ve bounce ekran kenarında sönmez, kadraj onları gerçek bir nesne gibi keser (`NO_EDGE_FADE`; kullanıcı: kamera sonraki kelimeye geçince kayboluyorlardı); takipçiler yalnız kelimeleri kadrajdan çıkınca söner.
- **Uzatma için yer ayırma (yazı katmanı):** planda `held` olan kelimeye yerleşim en geniş olası türün genişliğini ayırır (`heldReserveWidth`), multiply komşuya çarpmaz. Canlı sesle sonradan uzatılana yer ayrılmaz.
- **Renkler** palet rollerinden. **Varlıklar** paketli, çalışırken ağ yok: `public/emoji/noto/` (53 Lottie, 4.2 MB, CC BY 4.0, ATTRIBUTION.md), `src/data/icons.tabler.json` (45 ikon, MIT, `public/icons/ATTRIBUTION.md`); yeniden indirme `scripts/fetch-decor-assets.mjs`. Bağımlılıklar: roughjs, lottie-web (light canvas).
- **Debug:** `&decor=off|emoji-pop|emoji-burst|emoji-rain|emoji-rise|silhouette|drawing|follower|<takipçi id>`, `&follower=<id>`; panelde "Süs" düğmeleri + bilgi satırı (kavram, kelime, süs kararı). Demo ≈1:20–1:44 kavram vitrini (money, butterfly, diamond, star, ghost, soru); konsoldan `__vis.demo.seek(sn, oynat?)`.
- **Doğrulanmadı / ayar bekleyen:** gerçek şarkılarda yoğunluk; Tauri paketinde `public/emoji` yüklemesi; 4K GPU maliyeti; duraklatılmışken seek'te kamera oturmuyor (süs kontrolleri oynatarak yapıldı); multiply'a yer ayrılıp track alan kelimede boşluk biraz geniş olabilir.

### Süs yoğunluğu ve el çizimi efektleri (8 Ara 2026)
Kullanıcı: emoji ve el çizimleri çok daha sık olsun, emoji ölçülü kalsın. "Kelimenin etrafına çizen" efektler ve hareket efektleri çoğalsın. Hepsi tek bir edit gibi dursun, şablon edit gibi değil.

- **Yoğunluk** (`schedule.ts`, tablolar dosya başında):
  - Satır başına en fazla **iki öğe** var: kavram ya da karakter öğesi + bir doodle.
  - **El çizimi hedefi** (çizim, takipçi ya da doodle taşıyan satır payı) blok içinde tutulur (`HAND_TARGET`):
    - nakarat .85, son nakarat .95
    - bridge .72
    - verse .58
    - intro .40, outro .45
  - Kavramı olmayan satırlar da doodle alır.
  - İkinci öğe olasılığı (`PAIR_CHANCE`): nakarat .35, bridge .25, verse .12, son nakarat .5.
  - Kavram olasılığı: verse .55, nakarat .9, bridge .75, intro/outro .45.
  - **Emoji arası 5–7 sn** (eskiden 8–10). Verse/intro/outro'da emoji seçenekleri ×0.6.
  - Çizim arası ≥ 3 sn.
  - Ekranda aynı anda **en fazla 2 öğe** (`MAX_DECOR_ON_SCREEN`). Geçişte önce çıkan satırın öğeleri sayılır; gelen satırınkiler yer açılınca başlar.
- **Eşleşme kuralları:**
  - İki büyük şey birlikte yok. Silüet ve büyük yağmur/yükseliş ikinci öğe almaz.
  - Aynı görünüm grubundan iki iz aynı satırda olmaz (iki alt çizgi gibi). Gruplar: under / surround / spark / motion / mark / line / through.
  - Kelimenin yanına konan iki öğe birlikte olmaz.
  - Emoji ya da çizimin kelimesine yalnız saran (hug) bir doodle eklenebilir.
  - Katman önce saran öğeyi yerleştirir. Saran öğe kapladığı kutuyu `occupied()` ile yayınlar; yandaki öğe bu kutuyu kelime gibi sayar ve üstüne gelmez.
  - spelled / stutter / shout içeren satıra hiç doodle yok.
  - Güçlü uzatılan kelimeye yalnız genişliğinin dışında kalan izler: titreşim ve ses dalgası.
- **Çeşitlilik:**
  - Aynı doodle art arda iki satırda yok; iki satır önce ×0.4.
  - Aynı görünüm grubu art arda yalnız başka seçenek kalmazsa (×0.3).
  - Şarkı boyunca sık kullanılan doodle geri çekilir: ÷(1 + 0.45·kullanım).
  - Aynı nakarat satırı (groupId) her tekrarda aynı doodle türünü alır; seed ve varyasyon değişir.
- **18 yeni el çizimi** (`doodles.ts`). Hepsi aynı Rough.js → şerit hattından geçer: önceden hesaplanmış 3 boil varyantı, palet mürekkebi, çizilerek belirme, silinerek çıkma, kelimenin düzleminde (track / journey / dünya dönüşüyle birlikte).
  - **Hareket izleri:**
    - `speed-lines`: kayan girişin geldiği tarafta ya da kenara paralel çizgiler. Hangi girişler: slide-blur, slice-in, echo-trail, drop-bounce, rise-tilt, spin-in, turn-y, ayrıca push/ticker geçişi.
    - `impact`: çarpan girişin inişinde darbe çizgileri (zoom-punch, from-behind-camera, from-afar, elastic-pop…).
    - `shake`: uzatılan notada "(( kelime ))" titreşim tikleri.
    - `sound-waves`: her 2 vuruşta dışa yayılan ")))" yayları.
  - **Editoryal işaretler:**
    - `arrow`: boşluktan kelimeye kavisli ok.
    - `strike`: yalnız olumsuzlama kelimesinde (not, never, nobody, can't…). Highlighter gibi harflerin **arkasında** çizilir; tek istisna bu.
    - `double-underline`, `zigzag`, `brace` (satır sırasının altına süslü parantez), `asterisk`, `exclaim`, `quotes` (yalnız sabit satırda, düzlemdeş kelimelerde).
  - **Şekiller:** `frame` (köşeleri taşan kutu), `rays`, `spiral`, `twinkle`, `hearts`, `confetti` (nakarat / son nakarat).
  - **Anlam:**
    - `concepts.en.json`'a yeni `doodles` alanı (72 kavram). Örnekler: love/heart/kiss → hearts; star/dream → twinkle; sun/light → rays; spin/mind/time → spiral; music/loud/phone → sound-waves; party/win → confetti; run/drive/fall → speed-lines; explode/anger → impact.
    - Hook satırında frame ve çift alt çizgi ×1.6.
    - Soru satırında ok ×2.
    - Olumsuz satırda neşeli izler ×0.3.
- **Stil kiti:**
  - Doodle seçimi × `familyAffinity(kit)^1.5`.
  - Kalem ailenin `primary`'sinden (`DOODLE_STYLE`): pürüz, genişlik (× kelime yüksekliği, 2–9 birim), boil hızı.
    - raw: kalın, pürüzlü, çift geçiş, 12 fps
    - kinetic: tok, 12 fps, hızlı kalem
    - editorial: orta, 10 fps
    - dreamy: ince, 6 fps, yavaş
    - neon: temiz, yumuşak hale geçişi (glow + accent), 10 fps
    - cinematic: ince ve sade, 8 fps
  - Açık kâğıtta mürekkep PaletteStore rollerinden gelir; ekranda doğru koyu çizim görüldü.
- **Zaman:**
  - draw: kelime söylenirken, kalem süresi vuruştan; satırın son kelimesinde satır bitmeden tamamlanacak kadar kısalır.
  - flash (hız çizgileri, darbe): kelime inerken çizilir, ~1 vuruş kalır, silinir.
  - pulse (ses dalgası): kilitli grid'de vuruşa göre döner.
  - sequence (parıltı, kalp, konfeti): vuruş başına bir parça.
  - Satır çıkışında silinir. Satırdan satıra geçişte geçişin ilk %20'sinde silinir.
- **Okunabilirlik:**
  - `fitDoodle`, çizimin örnek noktalarını kalem ve pürüz payıyla birlikte satırın bütün harf kutularına karşı test eder: diğer kelimeler, kendi kelimesi (strike hariç), echo-grid kopyaları, satırın diğer öğesi.
  - Çok parçalı izlerde değen parça tek tek atılır; yetmezse sonraki varyant denenir (öbür taraf, daha sıkı); o da yoksa iz çizilmez.
  - Boşluğa konan izler sabit satırda dinlenme kadrajında kalır; kamera güdümlü satırlarda takip kadrajının 1.6 katında.
  - Kahraman hedefi yazı katmanının yayınladığı `isHero` kelimesidir. Takipçiler de artık buna bakıyor (plan ile canlı kahraman ayrışabiliyordu).
- **Debug:**
  - `&decor=<doodle id>` her satıra o izi koyar.
  - `&decor=doodle` her satıra otomatik bir iz koyar.
  - `&decor=dense|sparse` el çizimi yoğunluğunu değiştirir.
  - `&kit=<aile>` yalnız süs katmanının kalemini ve iz seçimini değiştirir.
  - Panelde "el çizimi / yoğun / seyrek" düğmeleri var. Bilgi satırı satırın iki öğesini ve kalemi gösterir.
- **Doğrulanmadı / ayar bekleyen:**
  - Gerçek şarkılarda yoğunluk izlenmedi. Demo'da nakarat %75, bridge 1/3 (hedefin altında).
  - Demo'da 120 BPM varsayımıyla birçok kahraman "held" çıkıyor; o kelimelere yalnız titreşim ve ses dalgası takılabiliyor.
  - Takip/journey kamerasında doodle'lar ekranda gözle görülmedi; kelimenin düzleminde oldukları için takipçiler gibi hareket etmeleri gerekiyor.
  - Hız çizgisi ve darbenin oynatırken hissi izlenmedi; yalnız duraklatılmış karede birer kez görüldü.
  - Ses dalgası döngüsü ekranda doğrulanmadı.
  - Neon hale geçişi yalnız ışın izinde görüldü.
  - Konfeti ve parıltı küçük kelimede çok küçük kalabiliyor.
  - Tırnak işareti şekli kaba; göz ayarı bekliyor.
  - `HAND_TARGET` / `PAIR_CHANCE` ve kalem genişlikleri 10 şarkı testiyle kalibre edilecek.
  - 4K GPU maliyeti ölçülmedi (iz başına 3 boil şeridi, neon'da ×2).

### Aşama 6 — şarkı stil kiti (8 Ara 2026)
Kullanıcı: "her şeyi bir bütün yap". `src/plan/styleKit.ts`: şarkı başında (sesten önce) tür + söz valansı + motifler + seed'den 6 edit ailesine ağırlık → `plan.styleKit` (cinematic / kinetic / raw / dreamy / editorial / neon; primary + secondary). Şarkı boyunca değişmez. Font sistemi, girişler, geçişler, yerleşimler, kamera hareketleri, look'lar ve sahneler `families` etiketi taşır ve seçimleri `familyAffinity(kit, families)` (0.3…1.6, etiketsiz = 1) ile eğilir; enerji/mod yine şiddetleri ve mood kilidindeki seçimleri belirler. Tablolar dosya başında (`GENRE_FAMILIES`, `MOTIF_FAMILIES`).

### Aşama 6A — tipografi ve girişler (8 Ara 2026)
- **Fontlar 4 → 23 yüz (hepsi OFL, `public/fonts/`, her ailenin OFL metni yanında):** kondanse grotesk (League Gothic, Big Shoulders Display Black, Archivo ExtraCondensed Black + Italic, Bricolage Grotesque Condensed), geniş (Unbounded, Syne, Michroma), geometrik (Jost), mono (Space Mono), serif (Instrument Serif roman + italik, Fraunces Italic, Cormorant Garamond Italic, Playfair Display Italic), el yazısı (Caveat, Mr Dafoe), blackletter (Pirata One). `fonts.json` girdileri `families`, `roles` (primary/accent/detail), `optical`. Anton type-wall için ilk "condensed" kalır.
- **Yazı sistemi** (`src/layers/text/typeSystem.ts`, `fonts.json → systems`, 21 onaylı eşleşme; örn. poster-noir: League Gothic + Instrument Serif italik, a24: Instrument Serif roman + italik, pop-wide: Unbounded + Mr Dafoe, neon-sign: Michroma + Mr Dafoe, typewriter-note: mono + italik serif; tek yüzlü sistemler de var). Seçim `familyAffinity(kit)²`, seed'li. cmap kilidi sistemin her yüzüne; kilitli sistem havuzdan çıkar.
- **Accent seyrek:** yalnız satırın kahraman kelimesine; sistemin `accentUse` ayarı: `hero` (her satır) / `chorus` / `sparse` (nakarat/bridge'de hook ya da kavram kelimesi). Aynı nakarat satırı hep aynı yüz. **Detail:** ≥3 kelimelik satırda bağlaç/edatlar 0.58× aralıklı büyük harf (zamir/fiil asla).
- **Optik normalleştirme:** her kelime primary'nin görsel yüksekliğine ölçeklenir (cap height / x-height), sonra `optical` ve rol ölçeği; küçük harfli kelimenin ascender'ı en fazla %10 taşar (`ASCENT_LIMIT`). Glyph bölme, yankı, uzatma rezervi, odak kutuları kelimenin kendi yüzüyle çalışır.
- **CDN yasağı:** cmap kapsaması bilinmeden troika'ya metin gitmez (yoksa yalnız ASCII + Latin-1); troika'nın jsdelivr yedeği hiç tetiklenmez.
- **Girişler 6 → 24:** tracking-in, random-letters, typewriter, scramble (lineer), flip-3d, split-center, elastic-pop (uniform ölçek), outline-fill (kontur → dolgu), sweep-reveal, glitch-in (kaos yalnız ilk 150 ms), spin-in (büyük, yalnız kahraman), echo-trail, slice-in, liquid, from-afar, slide-blur, rise-tilt, turn-y. Hepsi `families` etiketli; PlanBuilder seçimi × `familyAffinity`. Sözleşme: `Pose.stroke`, `EntranceMeta.copies` → `WordTarget.copies` (vokal yankısından ayrı), `LayoutFontMetrics.ascent`. Kırpma yasağı testli.
- **Debug:** `&font=<id>` (primary; o yüzle onaylı eşleşme), `&accent=<id>`; panelde `type <sistem>`; şarkı log'unda `type` kaydı.
- **Doğrulanmadı:** `optical` değerleri hep 1 (göz ayarı bekliyor); script descender'ları stack'te alt satıra değebilir; küçük harfli sistemlerde "I" zamiri "i" çıkıyor; girişlerin 13'ü yalnız testle görüldü; sistem ağırlıkları 10 şarkı testiyle kalibre edilecek.

### Aşama 6B — kamera, look'lar, sahne (8 Ara 2026)
Kamera, look ve sahne seçimi şarkının `plan.styleKit`'ine yaslanıyor; her hareket/look/sahne `families` ile etiketli.
- **Kamera 6 → 13** (`src/layers/camera/moves/`): `arc` (satır etrafında 3–7° yörünge), `drift` (slider kayması + paralaks), `boom` (yeni bölümün ilk satırına inen kren), `dolly-zoom` (büyük; Vertigo — yazı aynı boy, arka plan uzaklaşır; blok geçişinde, açılışında crash zoom olmayan blokta), `step-zoom` (son 2–4 vuruşta basamak, kilitli grid ister), `dutch-in` (vuruşta 4–8° eğim, satır boyunca), `rack-focus` (satır değişiminde odak kaydırma). Yeni poz kanalları `orbitYaw/orbitPitch`, `defocus`; sınırlar fov ±8°, yörünge ±9°/±7°. `cameraCues.ts` "Stage 6" tablosu: yeni kararlar ayrı seed akışından, yalnız boş slotları doldurur; her seçim × `(familyAffinity/ortalama)^1.5`.
- **Look 3 → 7** (`looks.ts`): `vhs`, `ruya` (bloom, Pro-Mist halation, ışık sızıntısı, pastel), `kagit` (halftone yalnız gölge/ortalarda, kâğıt lifi, sıcak baskı), `temiz`. ≤ 5 filtre, şarkı boyunca sabit; skorlar × kit eğimi (`PostFX.setPlan` → `LookTimeline.setKit`).
- **14. sahne `metaball`** (Fischinger "An Optical Poem" / McLaren; kinetic): kapak mürekkeplerinden diskler vuruşta zıplar, inişte ezilir, yaklaşınca birleşir; 4/8 ölçüde sert yeniden dağılım; yazı kutusundan itilir. Latin / kids / k-pop / neşeli pop, motif `dance`. Sahne skorları × `(affinity/ortalama)^0.4`.
- **Duraklatılmış seek düzeltildi:** CameraLayer jump'tan sonra hedef çözülene dek snap eder (45 kare), duraklatılmışken yaylar duvar saatiyle oturur.
- **Debug:** `&cam=arc|drift|boom|dolly-zoom|step-zoom|dutch-in|rack-focus`, `&look=vhs|ruya|kagit|temiz`, `&scene=metaball`.
- **Doğrulanmadı:** kit eğim üsleri ve stil karışımları 10 şarkı testiyle kalibre edilecek; uç kitte bir sahne payı %28'e çıkabiliyor; `ruya` ve arc/drift/boom/step/rack görsel olarak görülmedi; rack-focus GPU maliyeti ölçülmedi.

### Aşama 6C — balad temposu, paket varlıkları, kavramlar (8 Ara 2026)
- **Hissedilen tempo** (`src/core/audio/feltTempo.ts`): davulsuz, arpejli yavaş şarkılarda tahminci çift tempoya yaslanıyordu (Adele 135 → gerçek ~67, Bon Iver 148 → ~74). Oktav kararı şarkı bağlamından verilir: tempodan bağımsız tını enerjisi (`timbreEnergy`) + sözlerin hece hızı (`lyricSyllableRate`). "Yavaş": enerji < 0.40 ve ham vuruş başına hece < 1 (söz yoksa enerji < 0.36; enerji < 0.28 ise her durumda). Girmek için kanıt 4 sn, çıkmak için enerji > 0.52 2 sn; yalnız ham tempo ≥ 118 ise yarıya iner. Yarım ızgaranın fazı güçlü yarıdan (`getHalfPhase`). `AudioEngine.getBeatGrid()` hissedilen ızgarayı verir; ham `getRawBeatGrid()`, bayrak `tempoHalved`. Giriş kanıt sayılır; sakin girişli hızlı şarkı gövdede ~5 sn'de tam tempoya döner. Log'da `half`, `sylRate`; panelde "BPM 67.5 (½ × 135)".
- **Sonuç (2. tur replay):** Adele 67.5, Bon Iver 74, Billie ~62; diğer 7 şarkı değişmedi.
- **Paket varlıkları:** `public/` build'e kopyalanıyor, `csp: null` engellemiyor. Çalışırken ağ: yalnız LRCLIB (+ troika'nın CDN font yedeği — yazı katmanında kapsam bilinmeden dizilmeyerek kapatılıyor).
- **Kavram sözlüğü 158:** yeni alan `motif: false` (yalnız süs, sahne motifi sayılmaz); yeni kavramlar ya böyle ya eski bir aileye bağlı; g'siz ulaçlar ("burnin"); deyim istisnaları. 133 Noto Lottie (10 MB), 108 Tabler ikonu; `scripts/fetch-decor-assets.mjs` listeyi sözlükten okur.
- **Doğrulanmadı:** yarım tempo canlı dinlenmedi; Umbrella 174 (gerçek 87) çift kalıyor; gerçek `tauri build` paketi çalıştırılmadı; 158 kavramla süs yoğunluğu gerçek şarkılarda izlenmeli.

### Aşama 6D — geçişler, yerleşimler, açık kâğıt (8 Ara 2026)
- **Geçiş sözleşmesi** (`src/layers/text/transitions/`, 10 geçiş): saf fonksiyon; `progress` → çıkan ve giren satıra satır dönüşümü + kelime/harf pozu. 0'da çıkan satır yerinde, 1'de giren satır yerinde ve çıkan yok (test). Her geçişte `families`, `cameraModes`, `transitionUse` (`at: block|within|any`; soru / tekrar / hızlı / nakarat girişi / verse sonu / "break" / drop ağırlıkları).
- **Geçişler:** `push` (iki satır tek şerit gibi kayar), `morph` (yerinde silme maskesi; tekrar eden satırlar), `journey` (journey satırları), `world-turn` (büyük; gerçek dünya dönüşü), `fly-through` (büyük; static, nakarat girişi — çıkan satır harf boşluğundan 70×'e büyür, yeni satır deliğin içinde), `stack-collapse` (verse sonu; satır alttan yıkılır), `card-flip` (soru → cevap), `shatter` (büyük; harfler patlar, yeni satırın harfleri aynı patlamadan oturur; "break" ve drop), `ticker` (bölüm içi hızlı rap), `shape-match` (kahramanın çevresine çizilen halka büyüyüp yeni satırı çerçeveler).
- **Director pencereleri** (`timeline.transitionSpan`): pencere komşu satırların orta noktalarına sıkıştırılır, üst üste binmez; içinde `frame.lines` iki satır (çıkan `phase 'exit'`). Şarkı zamanından türer, seek güvenli. Nefes (> 1 vuruş) varsa geçiş yok; yalnız `acrossBreath` (dünya dönüşü) boş ekranda kamera ve arka planı döndürür.
- **Seçim** (PlanBuilder `chooseTransition`, satırın kendi rastgele akışı): oran blok değişimi 0.7, nakarat girişi 0.85, bölüm içi verse 0.18 / nakarat 0.30 / bridge 0.28, son nakarat +0.2; satırların çoğu kesme. × `transitionUse` × `familyAffinity` × tekrar cezası. Büyükler bütçe ve cooldown'u paylaşır; Director ve cameraCues pencereyi büyük hareket sayar.
- **Dünya dönüşü:** `frame.worldRoll` (kamera, power3.inOut) ve `DirectorLine.worldRoll` (satırın yazıldığı dünya), dönüşler birikir. TextLayer her satırı kendi dünyasında çizer; focus kutuları satır düzleminde saklanır (`view(ref)` döndürülmüş kamera çerçevesi). Kamera takip ettiği satırın dünyasında çerçeveler; decor ve arka plan döner. CLAUDE.md 3b'deki "Gözden geçirilecek" notunu kapatır.
- **Yerleşimler 14:** yeni `circular` (kahraman ortada, diğerleri yavaş dönen üst yayda; static), `split` (sen / ben iki yarı), `edge-vertical` (kahramanın önü/arkası kenarda dikey), `echo-grid` (kahraman 6–12 hücrede kontur kopya, biri dolu; kopyalar keep-out), `giant-back` (kahramanın dev soluk kopyası arkada, accent yüzüyle). Kırpma yok, ekran dışı yok (test).
- **Açık kâğıt / koyu mürekkep** (`src/layers/shared/polarity.ts`, `palette.ts`): yalnız editorial / dreamy kit + açık kapak + karanlık/agresif olmayan mood birlikteyse; mood kilidinde verilir, şarkı boyunca sabit (ızgarada şarkıların %1–20'si). Sahneler koyu paletle çizer, kompozit `toPaper` ile kâğıda basar (OKLab L ters, kroma kısılır, sıcak kâğıt). Metin/kahraman koyu mürekkep, WCAG ≥ 4.5 iki yönde test. `PaletteStore.roles` görüneni taşır (+ `paper`, `polarity`); decor buna uyar; kâğıtta "whiten" koyulaştırır. Kâğıtta yalnız baskı sahneleri (gradient, halftone, riso, cut-paper, type-wall, op-art, dither, metaball); look: neon-gece yok, vhs ×0.35, kâğıt ×1.5, temiz ×1.3; bloom eşiği ~0.985.
- **Debug:** `&transition=<id>`, `&polarity=light|dark`; panelde geçiş + ilerleme, plan karışımı, polarite kararı ve nedeni.
- **Kâğıtta kendi baskısını çizen sahneler** (`SceneMeta.paperNative`, `u_paper`, `paperFloorL()` / `paperGuard()`): riso (sıcak kâğıt, tam yoğunlukta spot mürekkepler, üst üste çarpımsal), cut-paper (krem kâğıt, gölgeler koyulaşır), op-art (beyaz üstüne siyah çizgi, Riley'nin kendi polaritesi), dither, metaball. gradient, halftone, type-wall kompozitin ters çevirmesini kullanır.
- **fly-through:** dalış noktası fontun ölçülen "o"/"O" mürekkep merkezi (italikte doğru delik); yeni satır %50'de deliğin ortasında küçük (0.4) doğar, %72'den yerine açılır. Journey ile çıkan satırın süsü pencerenin ilk %40'ında kaybolur.
- **Doğrulanmadı / ayar bekleyen:** geçiş oranları ve `transitionUse` 10 şarkı testiyle ayarlanacak (son nakaratta her satırda geçiş var, ikisi büyük — yoğun; ilk nakarat girişinde geçiş yok); polarite eşiği (`LIGHT_THRESHOLD` 0.4) gerçek kapaklarla denenmedi; paper sahneleri gerçek açık kapaklarla ve 4K'da görülmedi; fly-through yalnız "o"da ve bir static satırda; dünya dönüşü gerçek şarkıyla izlenmedi; kompozitteki OKLab dönüşümünün GPU maliyeti ölçülmedi; kahraman flash'ının kısa gri yıkaması oynatırken görülüyor.


### Paket 1A — şarkı yayı ve şarkı amblemi (8 Ara 2026)
- **Şarkı yayı** (`src/plan/arc.ts`, tablo dosya başında `ARC_TABLE` / `ARC_RICHNESS`): her bloğa bir aşama verilir: `open` / `build` / `peak` / `break` / `resolve`. Saf, seed'siz deterministik, plan başına önbellekli; `at(satır)`, `atTime(t)`.
  - İlk nakarattan önceki her şey open.
  - Her nakarat build ve bir öncekinden biraz daha zengin. 1. nakarat emoji + çift süs + büyük kamera açar (bütçe 1); 2. nakarat dönüşleri ve büyük süsü açar.
  - Son nakarat peak, bridge break, son nakarattan sonrası resolve, aradaki verse'ler build (düşük).
  - Nakaratsız şarkı: ilk blok open, ortası hafif yükselir, sondan bir önceki yumuşak peak (dönüş / büyük süs / büyük amblem yok), son blok resolve.
  - Enstrümantal blok önceki aşamayı taşır.
- **Tüketiciler:**
  - Süs programı: olasılık ve el çizimi hedefi × aşama yoğunluğu; emoji, çift süs, büyük süs yalnız açıldığı aşamada.
  - Kamera (`cameraCues.ts`): open/resolve'da büyük hareket yok; roll ve dönüşlü reveal `cameraTurns` ister; blok başına verilen büyük kamera hareketi ≤ `camBudget`.
  - Break'in kendi dili: satır static'e düşer, yavaş drift/arc, push-in / dutch / rack / vuruş punch'ı yok.
  - Arka plan (`drive.ts`): seviye × aşama; break soğuk ve soluk (warm .30, kroma ×.5), resolve warm .15; kroma yalnız deep/mid/accent/glow'da.
- **Amblem** (`src/layers/decor/emblem.ts`, `emblemItem.ts`): şarkı boyunca tek merkezi çizim.
  - Seçim sırası: en güçlü motif ailesi (≥3, ya da öncelik ≥3 ile ≥2) → hook satırının kavramı → kit sembolü (`KIT_EMBLEM`).
  - Çizim Rough.js ile, kitin kalemiyle (DOODLE_STYLE).
  - Yay boyunca evrilir (`EMBLEM_STATES`; fire: kibrit → alev → sönen → harlayan → kor):
    - open küçük;
    - her nakarat biraz daha büyük ve daha dolu;
    - break'te genel işlemlerle durum değişir (çatlak, kısmi silme, tarama, çift kontur, dağılma);
    - peak büyük ve sessiz, ancak bütçe yetiyorsa (yoksa .32);
    - resolve küçük, yavaşça silinir, open'ın yerine döner.
  - Yalnız blok başında, enstrümantal boşlukta ya da nefeste belirir (boşluk ≥ 2.4 sn ise boşlukta).
  - Ekrandaki 2 öğe sınırına sayılır. Büyük amblemli blokta başka büyük süs yok.
  - Görünürken aynı aileden satır süsü yok. Hiçbir harf kutusuna girmez; yer yoksa söner.
- **Debug:** `&arc=open|build|peak|break|resolve`, `&emblem=<kavram|ikon>|off`. Panelde `arc <aşama> <zenginlik> · emblem <kavram> (<kaynak> ×n, o b b x p r) · …` satırı.
- **Doğrulanmadı / ayar bekleyen:**
  - Gerçek şarkılarda ve 4K'da denenmedi.
  - Takip eden kamera kadrajı doldurunca peak amblemi küçülüyor (demoda ×0.31).
  - Girişteki open amblemi ile başlık kartı / hook imzası birlikte görünüyor.
  - Arc ilk verse'te journey ve büyük kamerayı azaltıyor; yoğunluk 10 şarkı testiyle ayarlanacak.
  - Break satırlarının static'e düşmesi çerçevelemeyi değiştiriyor.
  - Dağılma (kor) güçlendirildikten sonra ekranda tekrar bakılmadı.

### Paket 1B — başlık kartı ve nakarat imzası (8 Ara 2026)
- **Başlık kartı** (`src/layers/text/titleCard/`; `card.ts` saf, `TitleCard.ts` çizer): şarkı adı + sanatçı (+ varsa albüm), şarkının yazı sistemi ve paletiyle; troika glyph mesh'leri, cmap kilidine uyar. Kit ailesine göre 6 varyant: `restraint` (cinematic), `stack-snap` (kinetic), `hard-cut` (raw), `soft-focus` (dreamy), `ruled` (editorial, çizgili, sola dayalı), `wide-mono` (neon). Seçim `familyAffinity³`, seed'li.
- **Zamanlama** (`CARD` tablosu): ilk söze ≥ 2.5 sn varsa kart gösterilir ve ilk kelimeden ≥ 0.5 sn önce biter (1.6–5.2 sn); daha kısa girişte kart yok. Şarkıya kart başladıktan > 0.6 sn sonra katılınca atlanır, başa sarınca yeniden gösterilir. Ekranda söz varken asla görünmez. **Kapanış kartı:** son satırdan 2.2 sn sonra ≥ 2 sn kalıyorsa yalnız başlık, açılıştan küçük.
- **Kart kuralları:** glyph kutuları odak kayıt defterine (sahte satır −1000) yayınlanır, süs ve arka plan uzak durur. `frame.worldRoll` ile döner, dünya dönüşünden sonra düz okunur. Açık kâğıtta koyu mürekkep.
- **Nakarat imzası** (`src/plan/signature.ts`, `src/layers/text/signatures/`): hook = adı içeren tekrar grubu (tek kelime yalnız nakaratta), yoksa en çok tekrarlanan nakarat satırı, yoksa ≥ 3 kez tekrar eden satır. 4 "logo kompozisyonu": `sig-lockup`, `sig-marquee`, `sig-tucked`, `sig-cascade` (aile etiketli, seçim `familyAffinity²`).
- **Her tekrarda sabit:** yerleşim, giriş, yüzler; ad kelimeleri (≤ 4) accent, diğerleri detail; kahraman ad kelimesine çivili (+10, canlı vuruş bonusu oynatamaz). **Değişen:** kamera, geçiş, variantSeed, şiddet. İlk tekrar her zaman static (logo bütün görülür); sonrakilerde journey → track, uymayan geçiş düşer.
- **Uzatma rezervi:** tucked/cascade satırları planlı uzatılan kelimede de görünen harflere hizalanır (`LayoutWord.restEmWidth`); rezervin yarısı hiza kenarının dışına taşar, yarısı sonraki kelimeyi iter.
- **Sözleşme (küçük, ek):** `PlanLine.signature`, `Plan.hook`, `PlanInput.title`, `buildPlan` seçenekleri `forceSignature` / `forceKit`, `LayoutInput.keyWords`, `LayoutWord.tracking` (aralıklı büyük harfte kelime boşluğu açılır). İmza dışı satırda ad kelimesi kahramansa accent alır.
- **Debug:** `&titlecard=<varyant>|off`, `&hooksig=lockup|marquee|tucked|cascade|off`, `&plankit=<aile>` (planın stil kitini zorlar). Panelde `.dbg-sig` satırı (hook, imza, kart, açılış/kapanış pencereleri).
- **Demo:** giriş 2 ölçüye uzadı, tüm demo zamanları +2 sn kaydı (hook 46 / 106 / 138 sn, demo 160 sn). `src/main.ts` ve `src/debug/demo.ts` değişti. `overrides.ts` / `panel.ts` / `visualInfo.ts` arc/emblem paketiyle ortak.
- **Doğrulanmadı / ayar bekleyen:** gerçek şarkılarda ad eşleşmesi ve kapanış kartı zamanlaması; hard-cut titremesi ve wide-mono kırpışması yalnız durağan karede görüldü; Latin dışı adlarda cmap kilidi; 4K / GPU maliyeti.

### Paket 2A — kapak malzeme olarak + enstrümantal anlar (8 Ara 2026)
- **Kapak dokusu** (`src/layers/cover/coverImage.ts`, `coverStats.ts`): şarkı başına bir kez 512² doku + yazı dolgusu için koyu/açık zemine göre yeniden aralanmış iki kopya. Kapak yoksa ya da düz/renksizse hiçbir işlem çalışmaz (resim uydurulmaz, ağ yok).
- **İşlemler** (`coverPlan.ts`, seed × styleKit, şarkıda en çok 2):
  - **in-type:** kahraman kelime kapakla dolar, ince kontur kendi rol renginde. İmza satırında (build-nakarat/peak) ya da büyük kahramanda; şarkıda ≤ 4, ≥ 20 sn arayla. Harflere bölünen kelimede her harf bandın kendi dilimini alır (`src/layers/text/coverFill.ts`). Kontrast tutmazsa normal renk (`coverTypeReadable`).
  - **duotone:** palet rollerinden iki mürekkep, polariteye uyar. Break'te tam kare (sönük, yazı arkasında yumuşak oyuk, dikdörtgen görünmez) ya da nakaratta yan plaka. Halftone/tane sahne ailesinden gelir.
  - **collage:** kesik/yırtık kapak parçaları yalnız boş alanda; vuruş başına bir parça, nakaratta her ölçü, başka yerde iki ölçüde bir sıçrar.
  - **crops:** enstrümantalde vuruşta sert kapak kesitleri, son çekimde bütün kapak.
- **Seyreklik:** blok başına tek işlem; open/resolve ve büyük amblemli blokta yok. Plaka blokları süsün büyük bütçesine sayılır. Parçalar yazı kutusuna asla girmez (shader keep-out + `layout.ts`).
- **Enstrümantal anlar** (`instrumental.ts`, `moments.ts`):
  - **Pencere:** `frame.music.instrumental` varsa o kullanılır, yoksa plandan (boşluk ≥ 6 sn ya da enstrümantal bölüm ≥ 4 sn). Son satır çıktıktan ≥ 1 vuruş sonra başlar, sonraki girişten ≥ 1 sn önce biter; 2.5 sn altı nefes kalır. Girişte başlık kartı bittikten sonra açılır.
  - **Ses olayları:** `dropAt` → sonraki çekime sert kesme; sessizlik > 0.5 → donma.
  - **Kapak anı kapalı (kullanıcı, 8 Ara 2026):** aralıkta albüm kapağı gösterilmiyor (`COVER_MOMENTS_AUTO = false`); yalnız `&instr=cover` ile. Kapak söz satırlarında malzeme olarak kalır.
  - **Anlar:** emblem, cover, title (başlık kartı kapanış biçiminde 0.62), words (hook kelimeleri sönük söz duvarı; sahne type-wall ise title'a döner). Seçim yay aşamasına göre, tekrar cezası .3; büyük an yalnız peak'te.
- **Katman:** `CoverLayer` (renderOrder 30–36: arka planın üstü, süs ve yazının altı). Ortak durum: `src/layers/shared/coverStore.ts`.
- **Demo:** ikinci nakarattan sonra ≈122–132 sn enstrümantal; bridge ve son nakarat +8 sn kaydı (son hook ≈146 sn).
- **Debug:** `&cover=in-type|duotone|collage|crops|off`, `&instr=emblem|cover|title|words|off`. Panelde `.dbg-covertxt` satırı.
- **Doğrulanmadı / ayar bekleyen:**
  - Gerçek kapak ve şarkıyla seyreklik ve okunabilirlik eşiği (`TYPE_FILL`).
  - `frame.music.instrumental` canlı denenmedi.
  - words ve title anları ekranda görülmedi.
  - Kâğıtta tam kare duotone çok sönük olabilir.
  - Kolaj yalnız koyu/static görüldü.
  - 4K GPU maliyeti ölçülmedi.

### Paket 2B — müzik olayları (8 Ara 2026)
- **Dedektör** (`src/core/audio/musicEvents.ts`, tablo dosya başında `MUSIC_EVENTS`): canlı sesten üç olay.
  - **build** 0..1: ≈ 2 ölçülük pencerede riser (parlaklık eğilimi, tek basamakla değil kademeli), roll (vuruş sıklığının giderek artması), crescendo, bas çekilmesi. Kanıt pencerenin %30'u kadar sürmeden tutulmaz.
  - **sessizlik** 0..1: yerel medyanın ≥ 28 dB altı, 0.25 sn içinde ≥ 16 dB düşüş, ≥ 120 ms. Groove boşlukları (8 sn'de ≥ 3) sayılmaz; 3 sn'den uzun sessizlik söner.
  - **drop**: son 110 ms, önceki ≈ 2 ölçünün en yükseğine karşı. Üç yol: sessizlikten sonra / build'den sonra / düz giriş. Güç 0..1; debounce 16 vuruş (5–12 sn); kilitli grid'de ±80 ms vuruşa yapışır.
  - Kazançtan bağımsız (şarkının kendi gövde seviyesine göre dB farkı). Sakin şarkıda (enerji < 0.25–0.45) eşikler yükselir, düz giriş neredeyse hiç ateşlemez. Yanlış alarm, kaçırmaktan kötü.
- **Bağlantı:** `AudioEngine.getMusicEvents()` → `main.ts` şarkı zamanına çevirir → `Director` → `frame.music` (her karede dolu). Seek'te canlı drop ve sessizlik temizlenir. Demo ve debug olayları şarkı zamanından saf (`scriptedMusicAt`).
- **Enstrümantal pencereler** (`src/director/musicState.ts`, `MUSIC_REACTION`): plandan; giriş, satır arası boşluk, çıkış. Ham boşluk ≥ 6 sn ya da 4 ölçü (5–10 sn) ise; pencere önceki satırdan 0.8 sn sonra başlar, sonraki satırdan 1 sn önce biter. `music.instrumental = {start, end, progress, kind}`.
- **Tepkiler:**
  - build → mevcut `push-in` build değerini izler (≤ %5), trauma tabanı ≤ 0.22 × build^1.5; arka plan seviyesi yavaşça yükselir (`MUSIC_DRIVE.buildLevel` 0.35).
  - sessizlik → kamera saati donar (0.15 sn sonra), sarsıntı ve handheld × (1 − silence); arka plan 0.15 tabanına kısılır.
  - drop → trauma vuruşu 0.2–0.55, tek flash ≤ 0.8; arka plan seviye/sıcaklığı sıçrar, 1 sn tutar, 2.5 sn'de bırakır (strobe yok). Kamera: güç ≥ 0.6, arc büyük kamerayı açmış, blok bütçesi var, owner boş ve cooldown geçmişse `crash-zoom` (çarpma anı drop'a oturur); değilse `zoom-punch`. Drop'a 0.4 sn yakın planlı büyük kamera ya da büyük yazı hareketi varsa ek hareket yok (vuruş o). Drop hareketi sürerken vuruş punch'ları susar.
  - **Arc open/resolve ve ballad stili:** mütevazı tepki; güç ≤ 0.6, yalnız punch, crash yok.
- **Sözleşme (ek, isteğe bağlı):** `MusicEventState.buildSince`, `dropReaction` ('crash' | 'punch' | 'none'), `instrumental.kind`.
- **Log:** `music` kayıtları (`ev: build | silence | drop`), `s` örneklerinde `build`, `instr`. Panel bilgi satırında `· music build … SILENCE … drop @… ×… <tepki> instr …`.
- **Debug:** `&music=build|silence|drop|all` (8 sn'de bir döngü). Demo: 2. nakarat girişinde (≈106 sn) 4 ölçü build → 1 vuruş sessizlik → drop.
- **Kalibrasyon aracı:** `scripts/calibration/events.calib.ts`. `CALIB_DIR=<wav/ içeren klasör>` ile Apple Loops düzenlemeleri, `TEST_LOGS_DIR=<test-logs>` ile log'ların kaba yeniden oynatımı; `pnpm vitest run --config scripts/calibration/vitest.config.ts events --reporter=verbose`.
- **Doğrulanmadı / ayar bekleyen:**
  - Gerçek şarkıyla canlı dinlenmedi; tüm eşikler Apple Loops düzenlemeleri ve sentetik akışlardan.
  - Log yeniden oynatımı kaba (2 sn örnek): 31 kaydın 18'inde olay yok, kalanlarda 1–3 zayıf `entry` drop'u (0.30–0.38). Gerçek mi yapay mı ayırt edilemiyor; ilk düğmeler `DROP.plainMinJump`, `minStrength`.
  - Drop 110–190 ms geç fark edilir; crash zoom antisipasyonsuz, çarpma anından başlar.
  - Boşluksuz, roll'la gelen build → drop kaçırılıyor (Military Roll düzenlemesi).
  - Sabit hip-hop loop'unda bir yanlış build (loop sonu fill'i); yavaş fade-in girişte zayıf bir giriş drop'u. Trap/seyrek mikslerde risk var.
  - Sessizlik derinliği 28 dB gerçek drop öncesi boşluklarda denenmedi; yankı kuyruğu ya da a cappella boşluk sessizlik sayılmaz.
  - Build'in kamerası mevcut `push-in`'i kullanıyor; ayrı bir hareket gerekirse visual-library işi.
  - Demoda drop'un kamera tepkisi `none` (shatter geçişi vuruşu alıyor); crash yalnız `&music=all` ile görüldü.
  - Enstrümantal giriş/çıkış pencereleri başlık ve kapanış kartıyla çakışabilir.
  - Drop sırasında vuruş punch'larının süzülmesi tarayıcıda yeniden izlenmedi.

### Paket 3 — payoff: şarkının büyük anları (8 Ara 2026)
Kullanıcı isteği: şarkının düştüğü / yükseldiği yerler (ör. Adele – Set Fire to the Rain'de başlığın söylendiği an) dinleyiciye çok daha iyi geçmeli; yanlış yerde yapılırsa kötü durur.
- **İlke:** nereye bakılacağı sözlerden, büyüklüğü canlı sesten. Kaynaklar: Murch (duygu önce), Chion (az ve güçlü senkron noktası), Huron (antisipasyon), Goto RefraiD (nakarat = tekrar), Van Balen / Sloboda / Grewe (nakarat daha yüksek, parlak, dolu), Foote (önce / sonra penceresi), Yadati (drop).
- **Planlayıcı** (`src/plan/payoff.ts`, tablo `PAYOFF_PLAN`, saf, plan başına önbellekli):
  - Her nakarat bloğunun ilk hook satırı; başlığın tamamını söyleyen her satır hook sayılır.
  - Vuruş ilk başlık kelimesine; başlık yoksa satırın ilk kelimesine. Satır zamanlı sözde başlık 3. kelimeden sonraysa satır başına.
  - Prior: hook 0.50 (+0.15 başlık), hook'suz nakarat girişi 0.45, nakarat dışı hook 0.40, enstrümantal sonrası ilk satır (`entry`) 0.25. Peak +0.20, sonraki nakarat +0.05, blok başı +0.05, önünde boşluk +0.05.
  - Arc tavanı: open 0.5 / build 0.85 / peak 1 / break 0.55 / resolve 0.4. Son nakarattan sonra başlığı söyleyen satır: tavan 0.7.
  - Güven: kelime zamanlı 1, satır zamanlı 0.9 (satır başı) / 0.8.
  - Blok başına bir aday; 10 sn'den yakın iki adaydan güçlüsü kalır. Verse satırı aday olmaz.
- **Canlı doğrulayıcı** (`src/director/payoff.ts`, tablo `PAYOFF`, `PayoffTracker`):
  - Beklenen = min(tavan, prior × güven × learn). learn: bilinmiyor 0.8, önceki nakarat yükseldiyse 1.0, yükselmediyse 0.65.
  - Kelimede + 0.25 × ön kanıt (build, yeni biten sessizlik). < 0.35 → atlanır; ±0.35 sn'deki drop geç ateşleyebilir.
  - `entry` adayı plandan tek başına ateşlemez (≤ 0.3).
  - Kelime anında ani sessizlik → 0.8 sn drop beklenir, orada vurulur; yoksa iptal.
  - 150 ms sonra seviye ≥ 8 dB düştüyse iptal.
  - Bir ölçü sonra lift (önceki 2 ölçüye karşı seviye, bas gücü, doluluk, parlaklık, vuruş sıklığı; kazançtan bağımsız; yakın drop = 0.6 + 0.4 × güç): ≥ 0.4 `fired`, altı `modest`, seviye ≥ 4 dB düştü `aborted`, ses yok `prior`.
  - Ballad: tavan 0.75, crash zoom yok.
  - Enstrümantal pencerede adaya ait olmayan güçlü drop (≥ 0.55) → pencere başına bir `drop` payoff.
- **Sözleşme (ek):** `frame.music.payoff` (`PayoffState`: phase anticipate | hit | afterglow, strength, at, lineIndex, wordIndex, source, env, from, until, keyWords, verdict, reaction); `Plan.hook.title`; `DirectorInput.lyricsTrusted` (LRC offset'i değişince 5 sn payoff yok). Zarf yardımcıları: `payoffHold`, `payoffImpact`, `payoffGlow`.
- **Tepkiler:**
  - Antisipasyon (1 ölçü, güçlü adayda 2; beklenen ≥ 0.45): süsler ≤ %85 söner, arka plan ≤ %30 kısılır, kamera yavaş `pull-back` (build varsa onun push-in'i kalır).
  - Vuruş: kick 0.25–0.65, tek flash ≤ 0.85, renk kayması ≤ 150 ms; payoff kelimelerinde tekdüze ölçek punch'ı (+%20 × güç, 0.2 sn; harf biçimi bozulmaz); arka plan seviye + sıcaklık sıçrar, parçacık parlaması; amblem bir kez şişer.
  - Kamera: güç ≥ 0.7, ballad değil, arc `bigCamera` açık, bütçe ve owner boşsa crash zoom; değilse kelimeye odaklı punch; yakında planlı büyük kamera / yazı hareketi varsa ek hareket yok. Vuruştan sonra ~2 vuruş vuruş punch'ı susar.
  - Afterglow: blok sonuna kadar arka plan seviyesi ×0.4 yükseltili, son 2 sn'de söner.
  - Payoff `bigMove.owner = 'payoff'` olur (bütçe harcamaz; arka plan geri çekilmez, büyük süs çekilir). Aynı andaki drop payoff'a aittir; payoff satırının kahramanı 2 sn içinde ikinci kez flash atmaz.
- **Seek:** resim (aday, karar, şarkı zamanı)'nın saf fonksiyonu. İçine sarılan aday prior kararı alır; ölçülmüş kararlar ve öğrenilenler şarkı boyunca kalır; ses geçmişi sıçramada silinir.
- **Log:** `payoff` kayıtları (`ev`: commit | late | lift | little lift | level fell | silence | no audio | drop; prior, trust, learn, s0, strength, verdict, lift, dLevel, dBass, dFull, dBright, hitRatio, drop, build). Panel: `· PAYOFF <faz> ×güç <kaynak> L<satır>:<kelime> @sn <karar> cam <tepki>` ya da `· next payoff …`.
- **Debug:** `&payoff=off|force|<satır no>`.
- **Kalibrasyon aracı:** `scripts/calibration/payoff.calib.ts` — `TEST_LOGS_DIR=… LYRICS_CACHE_DIR=… [PAYOFF_SONGS=<regex>] pnpm vitest run --config scripts/calibration/vitest.config.ts payoff --reporter=verbose --silent=false`. Adayları ve log'dan kaba kanıtı listeler, söz basmaz.
- **Log yeniden oynatımı (kaba):** Set Fire to the Rain 0:59.0'da ilk başlık kelimesi (commit 0.52); Someone Like You ve when the party's over `fired` ≈ 0.75; Get Lucky, Blinding Lights, Levitating ilk nakaratta `modest` (0.3–0.4); Believer ve HUMBLE. `fired` ≈ 0.75; Nude'da hiç payoff yok.
- **Doğrulanmadı / ayar bekleyen:**
  - Gerçek şarkıyla canlı dinlenmedi; tüm eşikler sentetik akış ve kaba log farklarından. İlk düğmeler: `LIFT_GOOD`, `LEARN`, `FIRE_MIN`, `ABORT_DB`.
  - Demo tarayıcıda yalnız duraklatılmış karede görüldü; canlı akış (build → drop ile `fired`) birim testte.
  - Söz/ses hizasını canlı ölçen güven kontrolü yok; yalnız offset değişimi ve satır zamanlı güven çarpanı var.
  - "Önceki satır bir vuruş erken temizlensin" yapılmadı.
  - Parçacık patlaması kelimenin konumundan çıkmıyor; mevcut kıvılcım zarfı yanıyor.
  - Vuruş downbeat'e değil en yakın vuruşa (±90 ms) yapışıyor.
  - 150 ms'lik iptalde flash ve punch çoktan atılmış olur.
  - Satır zamanlı sözde pickup'lı hook satırı erken vurabilir.
  - İlk nakarat `modest` çıkarsa sonrakiler 0.65×'e düşer; coşkusu geç gelen şarkıda temkinli kalabilir.
  - Set Fire to the Rain'in son nakaratı bölüm tespitinde nakarat sayılmıyor ("geç başlık" 0.40 veriyor).
  - Yazı punch'ı komşu kelimeye kısa süre taşabilir; pull-back → punch ve crash zoom oynatırken izlenmedi.

### Paket 4 — yazı malzemeleri ve kusurlar (8 Ara 2026)
- **Sahne yazıya malzeme verir** (`src/layers/text/material/`; tablo `choose.ts` başında `SCENE_TEXT_MATERIAL`). Sahne başına tek malzeme, sahneyle birlikte crossfade.
  - **Cam** (rain-glass): silme çizgileri, yoğuşma damlacıkları, sis sırtı halesi; nadiren kahramandan damla (`DRIP`: %28, en az 4 satır arayla).
  - **Neon** (glow-lines ya da neon kit): çekirdek + renkli kenar + hale; ≤150 ms ateşlenme, kelime yanmadan önce sönük cam (`UNLIT_OPACITY` 0.07).
  - **Mürekkep** (type-wall, açık kâğıt): tane. **screen** (halftone): 45° nokta ekranı. **riso**: kayık plaka. **cutpaper**: kahramanın yumuşak gölgesi.
  - **Film** (film-grit): tane, gate weave (12 fps), kahramanda nadir çizik.
  - **Işık** (nebula, starfield): hale; parçacıklar yazı kutusundan itilir (`ParticleField` `u_avoid`).
  - **Dither**: kenarlar sahne düzlemine çivili Bayer ızgarasında.
  - Diğer sahneler: plain.
- **Malzeme kuralları:** açık kâğıtta ışıklı malzemeler mürekkebe döner; neon kit plain/light sahneyi neon yapar. Varsayılanda hafif, kahramanda güçlü. Yankı ve kopyalar plain; harf biçimi bozulmaz.
- **Teknik:** troika'nın shader yükseltmesinden sonra `onBeforeCompile` kancası (`MaterialText.ts`, `shader.ts`). Hale, gölge ve plaka troika'nın outline geçişiyle çizilir; giriş bulanıklığı ve kontur önceliklidir. Sahne bilgisi `src/layers/shared/sceneLink.ts` ile gelir.
- **Kusurlar** (`imperfect.ts`, kitten; deterministik, seek güvenli):
  - **İkişerli** (12 fps adım): raw/editorial/kinetic; lineer girişlerde (scramble, typewriter), uzatma dolumunda ve kamerada yok.
  - **Kayık plaka** 1–3 px: riso ve halftone sahnelerinde, ya da baskı kitiyle cut-paper/type-wall/kâğıtta. Vuruşta titreme yalnız kilitli grid'de, calm ile azalır. Plaka mürekkebi kahramandan ≥60° uzak tonda.
  - **El yazısı kahraman:** şarkıda ≤3, ≥8 satır arayla; Caveat ya da Mr Dafoe; kalemle yazılarak belirir; cmap kilidi; imza satırında yok.
  - **Harf oynaması:** ≤0.6°, ≤0.01 em, kelimeye sabit; yalnız raw/editorial.
  - **İnsan zamanlaması:** ±15–25 ms; payoff kelimesinde hiç yok.
  - **Temiz kitler:** neon ve cinematic'te kusur yok.
- **Debug:** `&textmat=<sahne id | malzeme id>|off`, `&imperfect=off|twos|misreg|hand|wobble|all`; panelde `.dbg-textmat` satırı ("yazı malzemesi … · kusur …").
- **Doğrulanmadı / ayar bekleyen:**
  - Ateşlenme, damla, çizik, yanmamış cam ve parçacık kaçınması ekranda görülmedi.
  - dither ve cut-paper gölgesi ekranda görülmedi.
  - İkişerli adım ve insan zamanlaması oynatırken izlenmedi.
  - Takip/journey kamerası ve dünya dönüşüyle denenmedi.
  - 4K GPU maliyeti ölçülmedi (outline geçişi kelime başına çizimi ikiye katlıyor).
  - Malzeme güçleri 10 şarkı testiyle ayarlanacak.
  - Süs boil fps'i twos'la eşlenmedi.

### Paket 5 — performans ve gerçek paket (9 Ara 2026)
- **Ölçüm** (`src/debug/perf.ts`, `perfPanel.ts`, `bench.ts`):
  - `&perf` / `p` tuşu katman tablosunu açar: update, draw, GPU ms, draw call, üçgen; kare aralığı; geo/tex/prog.
  - GPU sütunu yalnız Chromium'da; WKWebView'da timer query yok, `&perfsync` tüm kare maliyetini ölçer.
  - `&perfsize=WxH` buffer'ı zorlar, `&perfhide=` katman gizler. Kapalıyken maliyet yok.
- **Benchmark:** `?demo&bench=looks|scenes|mix|all|quick|lock|soak[&benchsize=WxH]`; sonuç `test-logs/perf_<suite>_<tarih>.jsonl`. Pakette `SARKI_QUERY="…" SARKI_WINDOW=pip <binary>` (örtülen pencerede WKWebView rAF'ı kısar; pip hep üstte kalır).
- **Ölçülen (M5 Pro, paketli uygulama):**
  - 4K'da ve yerel 3024×1964'te kare maliyeti p50 9 / p95 10–11 / max 15–24 ms. 14 sahne × `ruya`, malzemeler, yoğun süs, shatter, fly-through, band dahil.
  - Kare aralığı 17/18 ms (WKWebView 60 Hz'e kilitli; 120 Hz açılmadı).
  - Maliyetin ~6 ms'si sabit, 4K başına ~3 ms dolgu: `low` kademe yalnız ~2 ms kazandırır.
- **Shader takılmaları** (`src/stage/warmup.ts`):
  - `warmPrograms`: açılışta tüm sahne / parçacık / süs / kapak shader'larını derler, gerçek formatlı hedefe bir kez çizer.
  - `pinPrograms`: programlar oturum boyunca tutulur.
  - `keepShaders`: her farklı shader'ın ilk materyali bekçi olarak saklanır. `Material.prototype.dispose` sarmalanıyor; three yükseltmesinde bakılacak.
  - Sonuç: mood kilidindeki ~75 ms'lik takılma gitti; program sayısı şarkı değişimlerinde sabit (39).
  - Debug: `&warm=off`, `&pin=off`.
- **PostFX:** bloom zinciri yarım çözünürlükte (en geniş yarıçap korunur); lens kayma yokken tek örnek; iki EffectPass varyantı önceden derlenir.
- **Kalite yöneticisi** (`src/stage/quality.ts` saf + `QualityController.ts`):
  - Merdiven, 7 basamak, sabit sıra: MSAA, lens örnekleri, arka plan RT ölçeği, bloom ölçeği, kahraman dışı hale, parçacık payı, DPR tavanı.
  - İniş: geç kare payı eşiği aşınca 5 karelik maliyet sondası yapılır. Maliyet ≥ hedefin %72'si → bir basamak aşağı. Maliyet düşükse suç resimde değil, seviye kalır; 30 fps'lik dış tavan yeni hedef olur.
  - Çıkış: 30 sn temiz + maliyet ≤ %58 → bir basamak yukarı. Tutmayan çıkış beklemeyi ikiye katlar.
  - Seviye nefeste / bölüm değişiminde uygulanır; yoksa aşağı 1.5 sn, yukarı 45 sn sonra.
  - Planın kararları değişmez. Debug: `&quality=auto|high|medium|low`.
- **Paket:**
  - `pnpm tauri build` → `.app` 13.2 MiB, dmg 6.0 MiB. Binary'nin çoğu gömülü ön yüz (emoji 12 MB, font 3 MB, JS 1.8 MB ham).
  - Ad-hoc imzalı; imza ve notarization isteğe bağlı.
  - `Info.plist`: `NSAppSleepDisabled` (örtülünce 30 fps'e düşüyordu).
  - Tam ekranda `caffeinate` ile ekran uyanık tutulur (`src-tauri/src/keep_awake.rs`). `f` tam ekran, Esc çıkış.
- **Söz duvarı atlası (9 Ara 2026, gerçek şarkı log'undan):** 2048² atlas sahne kurulurken tek karede çizilip yükleniyordu, mood kilidinde ~70 ms donma (WKWebView'da ölçüldü). Artık plan gelince (şarkı başı) hazırlanıyor (`prepareTexture`, ≤4 ms dilimler), ImageBitmap'e (imageOrientation flipY) çevriliyor ve (kelimeler + seed) başına önbelleğe alınıyor; sahne hazır olana dek siyah. Kalan ilk yükleme ~35–45 ms.
- **Takılma kaydı:** şarkı log'unda `hitch` (kare aralığı > 45 ms, oynarken): `ms`, `work` (önceki karenin kendi kodu), kalite seviyesi, sonda, ısınma, sahne. Gerçek dinlemede kaynağı bilinmeyen ~0.6 sn'lik iki donma görüldü; `work` alanı bir sonraki dinlemede kendi kodumuz mu dışarısı mı olduğunu ayıracak.
- **Selfcheck:** `SARKI_QUERY=selfcheck` (`=fs` tam ekrana girip çıkar) → `test-logs/selfcheck_<tarih>.jsonl`. Pakette doğrulandı: now playing (paket içi mediaremote), LRCLIB, 23 font, 133 emoji, 108 ikon, söz önbelleği, log yazımı, tam ekran.
- **Doğrulanmadı / ayar bekleyen:**
  - Yöneticinin otomatik inişi canlı görülmedi (8K'da bile tetiklenmedi); eşikler daha zayıf bir makinede ayarlanacak.
  - Pakette ses yakalama açıldı ama sessizdi (RMS 0); mikrofon izin penceresi görülmedi.
  - Gerçek harici 4K ekran ve saatlerce izleme denenmedi (en uzun koşu 3 dk); JS heap WKWebView'da okunamıyor.
  - Açılışta ~440 ms ana iş parçacığı duraklaması ve ısınma partilerinin 300–760 ms'si duruyor.
  - Oynatırken seyrek 30–39 ms'lik tek kare kaçakları var; kaynağı bulunmadı.
  - `NSAppSleepDisabled` ve tam ekran uyanık tutma canlı gözlenmedi.

### Ürün kararı (9 Ara 2026)
- Uygulama **ücretsiz ve açık kaynak** olacak; ödeme, abonelik, deneme, lisans anahtarı yok. Sözler LRCLIB'den gelmeye devam ediyor.
- Sıradaki büyük iş (performans paketinden sonra): uygulama arayüzü. Paket galerisi (Otomatik + hazır paketler) ve kullanıcı özelleştirmesi (font, arka plan sahnesi, look, animasyon/kamera dili vb.). Tasarım yönü ve ekran listesi: `docs/urun-arayuz-ve-satis-onerisi.md` §5–7 (satış bölümleri geçersiz).
- Grup (band) pilotu `&band=on` arkasında duruyor; ileride güncelleme olarak tamamlanabilir.
- Hedef global bir uygulama ve GitHub'da çok yıldız. Arayüzden sonra: GitHub sayfası (README, demo videosu, kurulum) ve yayılma/lansman stratejisi araştırılacak. Depo şimdilik özel, ilk kullanılabilir sürümle açılacak; açmadan önce gerçek söz taraması + lisans seçimi (MIT / GPL-3.0, kullanıcı kararı).

### Paket 6 — ürün arayüzü, stil profili, macOS kabuğu (9 Ara 2026)
**Sözleşme (ana oturum):** `src/style/profile.ts` (`StyleProfile`: kit, typeSystems, scenes, looks, camera, motion, decor, polarity, palette; her alan bir havuzu daraltır, `auto` = bugünkü davranış), `src/style/store.ts` (`styleStore`: seçili paket, şarkıya sabitleme > seçili paket > Otomatik, canlı önizleme `setPreview`, favoriler, özel paketler, `ComfortSettings`: calm system/on/off, flashLimit, textScale, language, startFullscreen, onboarded; localStorage `style-store:v1`), `src/ui/context.ts` (`UIContext`: arayüz motora yalnız buradan erişir; `mountUI` main.ts sonunda).

**6A — motor:**
- Profil → plan `options.style`, stil plana WeakMap ile bağlı (`planStyle`). Havuzlar kilit değil: seed + mood havuz içinden seçer; tek öğe = o; boş/bilinmeyen/hepsi kullanılamaz havuz = auto ya da en yakın (çökme yok); `auto` profil eski planın aynısı (testli). Debug URL'leri her zaman profilden önce gelir.
- Eşleme: kit → forceKit; typeSystems → `chooseTypeSystem({pool})` (cmap kilidi sürer); scenes → `selectScene({pool})`; looks → `selectLook(…, pool)`; camera → `cameraStyleIdFor(mood, pool, seed)` (mood stili havuzda değilse enerji sırasına göre en yakın); decor → off/sparse/dense; polarity → zorlanır (light yalnız havuzda kâğıt sahnesi varsa); palette hex → `&palette=` yolu. motion (`MOTION_SCALE`): subtle bütçe ×0.5 / büyük ağırlık ×0.4 / geçiş oranı ×0.6 / şiddet ×0.85; bold ×1.5 / ×1.7 / ×1.35 / ×1.1; §4 cooldown'ları aynen.
- **Canlı geçiş:** stil anahtarı (Sakin mod dahil) değişince aynı sözlerle plan yeniden kurulur, `setPlan(plan, {live: true})`; şarkı zamanı, mood, ses, payoff kararları, dünya dönüşü açısı korunur. Sahne/look kilit sonrası bir sonraki karede yeniden seçilir (kilit fade'i sürüyorsa bekler), 1 sn crossfade; kilit öncesi verilen havuz kilitte kullanılır. Ekrandaki satır eski sistemle biter. Maliyet ~2 ms (buildPlan ≤ 3.7 ms); log'da `style-switch`.
- **Sakin mod:** bütçe 0 (crash zoom, dünya dönüşü, shatter, fly-through, dolly zoom yok), geçiş yalnız morph/kesme, journey → track, sert girişler çıkar (imza satırında `CALM_ENTRANCE_SUBSTITUTE`); kare tarafı (`src/stage/comfort.ts`, ~0.6 sn yumuşak) flash/trauma/sarsıntı ×(1−calm), `CALM_CAMERA`, glitch ve renk kayması sıçramaları yok.
- **Flash sınırlayıcı** (`src/director/flashGovernor.ts`, WCAG 2.3.1): her 1 sn'de ≤ 3 flash, analitik (GPU readback yok); değişim ≥ 0.1 göreli parlaklık sayılır, tek sıçrama ≤ 0.4, fazlası < 0.07'ye kısılır (ertelenmez). Kahraman/payoff/drop flash'ı, arka plan sıçramaları ve PostFX glitch aynı karardan geçer; grafik sahnelerin sert kesmeleri `SceneMeta.cut` ile "committed" sayılır.
- **Yazı boyu** (`layouts/scale.ts`, 0.8–1.3): kırpma testi geçiyor. **Önizleme boşluğu** (`src/stage/viewInset.ts`): detail/customize açıkken kamera `setViewOffset` ile resmi sheet'in solundaki alana küçültür (yeniden yerleşim yok, 240 ms).
- Debug (DEV): `__vis.style({...}|null)`, `__vis.calm('on'|'off'|'system')`.

**6B — arayüz** (`src/ui/`, vanilla TS + CSS, kare başına iş yok, 10 Hz tick):
- Görsel dil: zemin #0B0B0C, sistem fontu, sayılar SF Mono, paket adları Instrument Serif; vurgu rengi şarkı paletinden (kontrast ≥ 4.5); 180–240 ms solma; ekran başına tek dolu buton. Büyük alanda `backdrop-filter` WebGL üstünde bozulduğu için galeri opak (%94); buzlu cam yalnız küçük yüzeylerde. Overlay açıkken geliştirici paneli gizlenir.
- Ekranlar: sahne çipi + dock + ⋯ menüsü (2.5 sn boşta solar, tam ekranda imleç 2 sn); boş/hata durumları (hiçbir şey çalmıyor, söz durumları çipte sessizce, ≥ 6 sn sinyal yoksa "Müzik duyulmuyor"); ilk açılış 3 adım (şarkı → ses kurulumu → ışık uyarısı + Sakin mod); galeri ⌘K (Otomatik, 6 aile, 10 imza paket, Seninkiler; afişler CSS ile paketin kendi fontlarıyla, söz/kapak yok); detay (canlı önizleme, Bu şarkıda / Her şarkıda / Özelleştir); Özelleştir (alan başına Otomatik ya da havuz, kaydet/sıfırla/sil); Ayarlar ⌘, (Genel, Ses, Sözler, Erişilebilirlik, Hakkında ve Krediler — gerçek atıf dosyalarından).
- Paketler `src/style/packs.ts` (havuzlar 2–4 öğe, id'ler testli), katalog `src/style/catalog.ts` (EN/TR etiket). Dil: `src/ui/i18n.ts`, İngilizce varsayılan, sistem Türkçeyse Türkçe. Uygulama adı tek sabit `APP_NAME` (küresel ad henüz karar bekliyor).
- Debug: `?uistate=nothing|loading|nolyrics|unsynced|instrumental|offline|nosignal|onboarding`, `?uiopen=gallery|detail:<id>|customize[:<id>]|settings[:sekme]|onboarding[:1-3]`.

**6C — macOS kabuğu** (`src-tauri/src/shell.rs`, `menu.rs`, `window_state.rs`):
- Pencere Rust'ta kurulur (`create: false`): overlay başlık çubuğu, trafik ışıkları `{18, 24}` (arayüz sol üstte ~88×44 px boş bırakır), zemin #0B0B0C, en küçük 720×450; gizli doğar, sayfa yüklenince gösterilir (beyaz flaş yok).
- Pencere durumu `<app data>/window-state.json` (eklentisiz; tam ekran kaydedilmez; kaybolan ekranda ortalanır).
- Menüler: About, Settings… ⌘,, Edit, View (Packs… ⌘K, Calm Mode ✓, sistem tam ekranı ⌃⌘F, Developer Panel), Lyrics (⌥← / ⌥→ / ⌥0, Favorite ⌘L), Window, Help. Özel öğeler `app-menu` olayı yayınlar (`packs | settings | calm | favorite | offset-earlier | offset-later | offset-reset | debug | onboarding | credits | about`); Calm işareti `menu_set_checked`. `fullscreen` olayı yok: tam ekran tek yol (sistem öğesi = `f` tuşu). Tauri'de ⌘K/⌘,/⌥ kısayolları yalnız menü olayıyla gelir.
- Webview: sağ tık ve pinch zoom kapalı (metin alanları hariç), üst 40 px pencereyi sürükler (kontroller ve `[data-no-drag]` hariç).
- **Not:** `tauri build` ön yüzü `dist`'ten gömer; paketi denemeden önce `pnpm build`.

**Doğrulanmadı / ayar bekleyen:** gerçek Apple Music şarkısıyla arayüz + paket geçişi; gerçek fare/klavyeyle sürükleme, yeşil düğme, ⌃⌘F; flash sınırlayıcı ve geçiş anı kare aralığı canlı ölçülmedi (testli); gerçek ses sinyaliyle gösterge; önizlemede vinyet/bantlar pencere merkezine göre; Türkçe klavyede Settings ⌘ö görünüyor (AppKit); ikinci ekran.

### Paket 7 — sistem sesi (process tap) ve Spotify (9 Ara 2026)
- **BlackHole artık gerekmiyor.** macOS 14.2+ üzerinde ses, Core Audio process tap ile doğrudan çalan uygulamadan alınır (`src-tauri/native/audio_tap.m`, `src-tauri/src/audio_tap.rs`). Tap sessize almaz, çıkış aygıtına ve ses düzeyine dokunmaz.
- **Hedef ve yedek zinciri:** mediaremote'un bildirdiği process (pid / bundle id, helper'lar dahil) → kendi process'imiz hariç global tap → BlackHole / getUserMedia (izin reddi ya da eski macOS; eski davranış aynen). Çalan uygulama değişince yeniden hedeflenir.
- **Veri yolu:** IOProc (mono, 512 kare @ 48 kHz) → Rust `Hub` → `audiotap://localhost/pull` uzun yoklama → Worker → MessagePort → AudioWorklet `sg-tap` → aynı AnalyserNode grafiği. Analiz kodu değişmedi.
- **Jitter buffer** (`src/core/audio/tap/jitter.ts`, saf, testli): varış gecikmesini ölçer, guard 4–45 ms, hız düzeltmesi ≤ %0.5. Sayfa donunca `STARVED` işareti yazar ve canlı kenara atlar; `AudioEngine` o pencereyi analiz etmez (≤ 150 ms tutar).
- **Gecikme:** tap ≈ 34 ms (ölçülür ve telafi edilir), BlackHole ≈ 51 ms (kod +10 ms varsayıyor; yedek yol olduğu için düzeltilmedi). Kaynak değişince vuruş zamanı ~45 ms kayar.
- **CPU:** tap, BlackHole'a göre bir çekirdeğin ~%7–10'unu ekler. `&tapmin=1024` iki blokluk çekişle ~3 puan kazandırır, ~10 ms gecikme ekler.
- **İzin** ("Yalnızca Sistem Sesi Kaydı", `NSAudioCaptureUsageDescription`): granted / denied / undetermined / unsupported. Pencere yalnız kullanıcı tıklamasıyla ya da onboarding'i bitirmiş kullanıcıda açılışta bir kez istenir. Reddedilince düğme Sistem Ayarları'nı açar; mikrofon izni kendiliğinden istenmez. Ad-hoc imzada başka makinede izin yeniden sorulabilir.
- **Çalarlar** (`src/core/nowplaying/players.ts`): Apple Music, Spotify ve diğer müzik çalarlar izlenir; tarayıcılar ve video/podcast uygulamaları yok sayılır. Spotify payload'ında tür, `playbackRate` ve `uniqueIdentifier` yok.
- **Arayüz:** onboarding 2. adım "Ses erişimine izin ver" (tek düğme); BlackHole rehberi Gelişmiş bölümünde; sinyal yok ipucu neden izinse izni gösterir; boş durum "Apple Music ya da Spotify'da bir şey çal".
- **Log:** her şarkıda `audio` kaydı (source, player, latencyMs, target, bundles, underruns, stalls); `hitch` kaydında `blocked` (≈ ms ise ana iş parçacığı doluydu, ≈ 10 ise WKWebView kareyi teslim etmedi).
- **Debug:** `&audiosrc=tap|input`, `&audiocmp` (tap ile BlackHole'u yan yana analiz eder, `test-logs/audiocmp_*.jsonl`), `&audiocmp=stall`, `&tapmin=<kare>`, `?uistate=noaccess|nodenied`.
- **Ölçülen:** aynı şarkıda iki kaynak ±0.3 BPM aynı tempoya kilitlendi; tap BlackHole'dan 15–27 ms önde; ~2 dk'da 1–2 underrun.
- **Doğrulanmadı / ayar bekleyen:** Spotify çalarken hiçbir şey (konum, seek, Connect, reklam/podcast, tür olmadan mood); izin penceresi ve reddetme akışı; global tap yedeği; 44.1 kHz ve aygıt değişimi (AirPods); macOS < 14.2; uzun süreli çalışma; tap'in CPU maliyeti; takılmaların kaynağı (`blocked` alanı bir sonraki dinlemede ayıracak).

### Paket 8 — ses güvencesi ve otomatik söz senkronu (10 Ara 2026)
- **Kök neden (9 Ara dinlemesi, hiç ses yok):** TCC izni "sorumlu" process'e yazılır. `pnpm tauri dev` ile açılan binary'de bu terminal/ajan oturumudur; onun `NSAudioCaptureUsageDescription`'ı yok, sistem pencereyi gösteremez, durum `undetermined` kalır. Çözüm: açılışta sorumluluğu bırakıp kendini yeniden çalıştırma (`sg_disclaim_and_reexec`, `SARKI_DISCLAIMED`; `.app` Finder'dan açılınca no-op; `SARKI_NO_DISCLAIM` kapatır).
- **İzin:** onboarding'i bitirmiş kullanıcıda açılışta bir kez istenir, döngü yok; sistem soramadıysa `promptUnavailable`.
- **Kaynak bekçisi** (`src/core/audio/sourceGuard.ts`, tablo `GUARD`, saf, testli): çalar çalıyor derken tap 3.5 sn dijital sessizse BlackHole'a, yoksa son çalışan girişe geçer (rastgele mikrofona asla). Geri dönüş: tap izinli + çalışıyor + 2 sn sesli ve 20 sn bekleme (giriş de sessizse 5 sn); tutmayan dönüş beklemeyi ikiye katlar (≤ 10 dk), yeni şarkı sıfırlar. `&audiosrc=` ya da elle seçilen aygıt bekçiyi yalnız izleyici yapar.
- **Log / arayüz:** `audio` kaydında `reason` (permission-pending | prompt-unavailable | permission-denied | tap-not-running | tap-silent | tap-no-delivery | tap-back), `silentMs`, `fallback`, `guard`; sinyal yok ipucu nedeni söyler.
- **Reklam:** `isAdLike` (`players.ts`) Spotify'ın kendi spotunu "hiçbir şey çalmıyor" sayar.
- **Kelimesiz satır:** kelime zamanlı kayıtta kelimesiz satır hece bölmesiyle gösterilir (`fillWordlessLines`; önbellekte 131 kayıttan 1'i).
- **Otomatik söz senkronu** (`src/core/sync/`, `src/core/audio/vocal.ts`; tablo `AUTO_SYNC`):
  - Vokal benzeri seviye: 250 Hz–4 kHz, sürdürülen ve vurmalı bileşenler medyanla çıkarılır (ses dedektörü değil; solo gitar/synth lead de geçer).
  - Beklenen eğri sözlerden (kelime/hece başları + süre; satır zamanlıda yalnız satır başları).
  - 16 sn (kelime) / 40 sn (satır) pencerede ±2.5 sn korelasyon; kayıt uzaktaysa ±8 sn geniş bakış.
  - Karar: tek pencereye inanılmaz; güçlü tahmin koşusu (z ≥ 4.5, skor ≥ 1.7 × ikinci tepe, son 6'nın 5'i) ya da üst üste binmeyen 3 pencere. > 0.5 sn hamle ikinci onay ister.
  - ≤ 0.35 sn süzülür (0.12 sn/sn), büyüğü nefeste atlar. Elle offset değişince o şarkıda durur. Düzeltme şarkı başına hatırlanır (`lrc-auto:`).
- **Debug:** `&autosync=off|force`, `&synctest=±sn`, `&audiotest=tapsilence`, `&syncdump`; panel `sync +0.32s (conf .8)` / `sync — (undecided)`; log `sync` kayıtları. Kalibrasyon: `scripts/calibration/sync.calib.ts`, `syncsweep.calib.ts`, `syncfeat.calib.ts`.
- **Ölçülen:** enjekte +0.8 / −0.6 sn canlıda ~80–90 sn'de bulunuyor, kalan hata 5–23 ms. Yanlış sözlerle 257 eşleştirmede yanlış düzeltme 0.
- **Bilinen sınır (önemli):** canlı 13 şarkının yalnız 1'i kilitlendi. Satır zamanlılar ve yoğun miksler karar vermiyor (vuruş kesri uzakta rakip tepeler); parametre taraması ayırt ediciliği değiştirmedi. Sıradaki adım: stereo tap'ten merkez (mid) kanal.
- **Doğrulanmadı:** izin penceresi ve reddetme akışı; giriş yolunda gerçek sinyal ve tap'e geri dönüş; Spotify; seek sırasında senkron; doğal +0.2–0.4 sn düzeltmelerin kulakla doğruluğu; alternatif `/api/search` kaydı (yapılmadı); tahminin kare maliyeti.

### Paket 8b — okunur-zamanında girişler, önden giden kamera, donma teşhisi (10 Ara 2026)
- **Okunurluk:** her girişin `readableAt` değeri var (`src/layers/text/entrances/readable.ts`; ölçütler: opaklık ≥ .85, ölçek .8–1.5, dönüş < 20°, bulanıklık ≤ .05 em, harflerin ≥ %90'ı açık, scramble çözülmüş). Tablo ölçümle testli.
- **Öne alma** (`src/director/readLead.ts`, `timeline.readLead`): öne alma = max(45 ms, readableAt × süre); üst sınır min(350 ms, 1 vuruş, önceki kelimeye kalan boşluk). Satırın ilk kelimesi önceki satırın son kelimesinden bu yana geçen sürenin ≤ %60'ını alır; sığmazsa giriş kısalır. Sonuç: kelime söylendiği anda okunur (120 BPM'de eski gecikme scramble +421, typewriter +360, flip-3d +254 ms idi).
- **Geçişler:** `TRANSITION_READABLE_AT`; pencere giren satırın ilk kelimesi söylendiği anda okunacak şekilde kurulur. Kahraman flash'ı ve sarsıntı söylenme anına oturur. İnsan zamanlaması yalnız erkene kayar, ikişerli adım ilerlemeyi yukarı yuvarlar.
- **Kamera:** track hedefi yayın oturma süresi kadar önce değişir (`trackSettleSec`, %10 kalıntı; boşluğun ≤ %70'i). Uzatma kamerası sonraki hedefe geçişte kesilir. Söylenme anındaki kalıntı 0.37–0.79 → ≤ 0.10 (aralık ≥ 0.7 sn).
- **Donma teşhisi:** Billie Jean'deki 6 donma (20–28 sn, 558–1279 ms) AutoSync değildi; aynı imza tam ekran geçişiyle (pencere yeniden boyutlanması) yeniden üretildi. Geçişte sistem sayfayı sürmüyor (rAF durur, ana iş parçacığı boş). **`blocked` tek başına "ana iş parçacığı doluydu" demek değildir** (Paket 7'deki yorum yanlış). Yeni hitch alanları: `busy` (worker nabzı; ≈ 20 = boş), `own` / `ownMs`, `resize`; yeni kayıtlar `resize`, `tasks` (`src/debug/tasks.ts`, `&tasks`).
- **Tahmin worker'da** (`src/core/sync/lagWorker.ts`, `lagProtocol.ts`, `WorkerLagEngine.ts`): kararlar aynı (testli), bir kare geç; yeni şarkı / seek / elle offset uçuştaki tahmini düşürür; worker yoksa ya da 1.5 sn susarsa ana iş parçacığına döner. Debug `&synceng=main`. Ölçülen maliyet zaten küçüktü (0–3 ms).
- **İlk kelime reveal'e karşı kazanır (10 Ara 2026):** track satırının ilk kelimesine geçiş, satır içi kelimelerle aynı kurala bağlı: söylenmeden min(yay oturma süresi, önceki satırın son kelimesinden bu yana geçen sürenin %70'i) önce. Önceki satırın `exitStart`'ı ve reveal'i bunu geciktirmez (`src/director/cameraCues.ts`).
  - Önceki satırın reveal'i geçiş anında biter. Elinde ≥ 0.45 sn (`REVEAL_MIN_SEC`) ve kendi süresinin ≥ %60'ı (`REVEAL_KEEP`) kalmıyorsa hiç oynamaz; kamera son kelimeden yeni ilk kelimeye tek yay hareketiyle geçer (dışarı-içeri sarsıntısı yok). Dönen reveal ≥ 0.6 sn ister. Uzatma ve harf harf cue'ları da geçiş anında biter.
  - Ölçülen (1 boyutlu kamera modeli, `src/director/firstWordFraming.test.ts`): aralık ≥ 0.7 sn'de ilk kelimede kalıntı 0.25–0.48 → ≤ 0.10 (static → track, journey → track ve geçişlerden sonra da). Daha dar aralıkta satır içi kelimelerle aynı sınır.
  - Doğrulanmadı: ekranda; dünya dönüşüyle; arka arkaya satırlarda bütün satırın geniş planının kaybolması gözle kontrol edilecek.
- **Bilinen:** `&cammode` debug yolu yalnız mevcut satırı biliyor; çok sıkışık kelimede ≤ 35 ms geç okunabilir. **Duraklatılmış şarkıda çal'a basınca konum duraklatılan süre kadar ileri sıçrıyor, 0.3–9 sn sonra düzeliyor** (mediaremote ilk olayı eski zaman damgasıyla veriyor; düzeltilmedi).
- **Doğrulanmadı:** worker yolu gerçek WKWebView + Apple Music'te (headless WebKit'te birebir); okunurluk ve kamera öne alması yalnız ölçüm düzeneğinde ve demoda.
- **Test notu:** binary yeniden derlenince ad-hoc imza değişir, ses izni yeniden sorulur.

### Duraklat / devam et konum düzeltmesi (10 Ara 2026)
- **Kök neden:** adapter akışı diff'li; `playing` bayrağı ile `(elapsed, timestamp, playbackRate)` ayrı güncellemelerle gelir (arada ~0.2 sn). İlk güncelleme yeni durumu eski çiftle taşır: devamda konum duraklama süresi kadar ileri atlıyordu, duraklamada ~0.2 sn eski çiftin konumuna (doğal çalan şarkıda 0'a) düşüyordu.
- **Bayraksız duraklama:** Apple Music bazen `playing:false` hiç yollamaz (5 döngüden 1'i); durum "playing=true, rate=0" kalır, eskiden konum duraklamada yürüyordu.
- **Düzeltme** (`src/core/nowplaying/position.ts` `effectivePlaying`, `NowPlaying.ingest`): "playing + rate 0" önceki snapshot'a göre çözülür; duraklamada ham çift değişmediyse konum yerinde tutulur; devamda damga son duraklatılmış görülen andan eskiyse konum oradan ve o andan başlar; taze çift gelince normal yola dönülür. Seek, 300 ms filtresi, şarkı değişimi, Rust tarafı aynı.
- **Doğrulanmadı:** gerçek uygulamada ve şarkı log'unda (birim testler gerçek yakalamanın sayılarıyla); Spotify'ın gerçek olay sırası.

### Sonraki satır önizlemesi (10 Ara 2026, kullanıcı isteği)
- **Ne:** nefesten sonra gelen satır ilk kelimeden ~1 sn önce son yerleşiminde sönük belirir (`src/layers/text/ghost.ts`, tablo `GHOST`); her kelime söylendiği anda önizlemeden tam hale geçer.
- **Ne zaman:** önceki satır nefese çıktı ve söylenen boşluk ≥ max(1.4 sn, 2 vuruş). Yok: saniyede ≥ 3.2 kelimelik satır ya da şarkı (phrases.ts'in "hızlı satır" tanımı kullanılmadı, ~2.5 kelime/sn'yi de sayıyordu), dünya dönüşüyle giren satır, açılış kartıyla çakışma. Enstrümantal pencere bitince başlar.
- **Öne alma:** 1 sn (1–2 vuruş), boş ekranın ≤ %45'i (nefes kalır), < 0.35 sn ise yok; 0.25–0.6 sn power2.out belirme.
- **Görünüm (kit, `GHOST_LOOKS`):** cinematic yumuşak bulanık (0.22, ölçek .975); dreamy daha yumuşak, aşağıdan süzülür; editorial yalnız kontur (0.5), mürekkeple dolar; neon yanmamış cam (hale yok); raw düz 0.2; kinetic yönünden yavaş süzülme. Kahraman ×1.35.
- **Çözülme:** giriş hareketinin yalnız bir payı (`GHOST_MOTION`: büyük girişler %6–14, kayanlar %22, hafifler %35); opaklık/blur/kontur `readableAt`'te tam (Paket 8b). Scramble çalışmaz; kelime önizlemenin altına inmez (`floorAtGhost`); el yazısı kahraman yazılmaz. Çıkış eskisi gibi.
- **Katmanlar:** önizleme odak kayıt defterine `ghost: {mode}` ile yayınlanır (arka plan, süs, amblem, kapak kaçınır). Kamera sabit/takip satırında önizlemeyi çerçeveler (geri çekilme ≤ ×1.25); journey'de çerçevelemez. Sakin modda açık. Şarkı zamanından türer.
- **Debug:** `&ghost=off|force`; panelde `.dbg-ghost`.
- **Satır içi önizleme (kullanıcı, Billie Jean dinlemesi):** satır ekrana gelince söylenmemiş kelimeleri son yerlerinde önizleme görünümünde (×0.8, `GHOST_INLINE`) bekler; her kelime söylendiği anda çözülür (`lineGhost`, `resolveFromGhost`). Satır başından 0.15 sn içinde gelen kelimeler (ilk kelime, ilk ifade grubu) kendi girişini oynar. Journey'de yalnız sıradaki 2 hedef; geçişte önizlemeler satırla gelir; el yazısı kahraman (nefes önizlemesi yoksa) yazılır. Nefes önizlemesi eşiği ≥ 0.6 sn ve 1 vuruş, gösterim ≥ 0.25 sn. `&ghost=line` eski davranış. Demo: kelimenin söylenmeden önce görünme medyanı 0.07 → 1.48 sn. Doğrulanmadı: görsel kontrol, gerçek şarkı, journey; sonraki kelimelerin girişi hareketinin yalnız bir payını taşıdığı için kinetik his azalabilir.
- **Doğrulanmadı:** gerçek şarkı ve WKWebView; açık kâğıt ve 4K'da opaklıklar; amblem ile aynı nefes; neon'da ateşlenme titremesi söylenme anında opaklığı 0.38'e düşürebiliyor (önceden de vardı).

### Paket 9 — masaüstü arka planı ve menü çubuğu (10 Ara 2026)
- **Tek webview, iki ev:** ikinci renderer yok. Uygulamanın tek WKWebView'ı ana pencere ile masaüstü seviyesindeki kenarlıksız pencere arasında taşınır (`src-tauri/native/desktop.m`, `src-tauri/src/desktop.rs`). Motor, şarkı durumu, mood kilidi tek.
- **Kim gösterir:** ana pencere görünüyorsa resim ondadır. Kapalı / küçültülmüş / ⌘H / başka Space / tamamen örtülü (1.2 sn bekleme) ve arka plan açıksa webview masaüstüne geçer; pencere görününce hemen döner. Pencere masaüstünde görünürken arka plan çalışmaz (bilinçli).
- **Pencere:** `kCGDesktopWindowLevel` (ikonların ve widget'ların altı, sistem duvar kâğıdının üstü; macOS 27'de sıra ölçüldü), tüm Space'ler, stationary, döngüde yok, key olamaz, fareyi yok sayar, ⌘H ile gizlenmez, tam ekran Space'lerine katılmaz. Yalnız birincil ekran.
- **Render modu** (`src/shell/renderMode.ts`, tablo `DESKTOP`; `src/shell/desktop.ts`): `normal` (pencere) / `run` (masaüstü, görünür: tam hız) / `low` (örtülme ≥ 0.60, çıkış 0.50: 12 fps + kalite basamağı 6, `QualityController.setCap`) / `still` (duraklatıldı: son kare) / `stop` (örtülme ≥ 0.95, tam ekran uygulama, kilit, ekran uykusu, solmuş). `still` ve `stop` kare döngüsünü park eder (rAF yok); 10 sn sonra ses yakalama da bırakılır, dönüşte izin sorulmadan alınır.
- **Örtülme:** saniyede bir `CGWindowListCopyWindowInfo` (katman 0 pencereler, 48×30 ızgara; Ekran Kaydı izni gerekmez). Tam ekran: pencere aktif Space'te değil ya da tek pencere ekranı kaplıyor (çentikli ekranda safe-area payı).
- **Çalmıyorken:** duraklatınca 20 sn sabit kare, sonra 0.8 sn'de solar ve kalkar (kullanıcının duvar kâğıdı görünür); bu oturumda çalmamış şarkı gösterilmez.
- **Sakin:** masaüstündeyken sakin mod zorlanır (`shell.json` `calm`, varsayılan açık), flaş koruması kapatılamaz. Arayüz ve geliştirici paneli gizlenir (`html.on-desktop`).
- **Çalışma modu** (`<app data>/shell.json`: `wallpaper`, `runMode`, `calm`; Rust'ta tutulur): `open` (varsayılan; pencere kapanınca uygulama kapanır) / `always` ("Şimdi çalış": pencere gizlenir, uygulama menü çubuğunda yaşar, Dock'ta yok) / `stopped` ("Tamamen durdur": masaüstüne çizim yok).
- **Menü çubuğu** (`src-tauri/src/tray.rs`, `src/ui/tray.ts`): şarkı satırı, Paket ▸, Masaüstü Arka Planı ✓, Çalışma ▸, Masaüstünde sakin mod ✓, Ana Pencereyi Aç, Ayarlar…, Çık. Model ve etiketler sayfadan `tray_update` ile (i18n.ts); paket ve Ayarlar `app-tray` olayıyla sayfaya döner. Menüden seçilen paket her şarkıya uygulanır ve o şarkının sabitlemesini kaldırır.
- **Sözleşme (ek):** komutlar `shell_get`, `shell_set`, `desktop_present`, `tray_update`; olaylar `shell-settings`, `desktop-state`, `app-tray`; `UIContext.shell`; main.ts'te kare `desktop.schedule(frame)` ile zamanlanır. Tauri `tray-icon` özelliği açıldı (yeni crate yok). Ayarlar → Genel: arka plan, çalışma modu, masaüstünde sakin mod.
- **Debug:** `SARKI_START=background` (pencere göstermeden, odak almadan), `SARKI_SHELL="wallpaper,always,calm=off"` (dosyaya yazılmaz), `SARKI_DESKTOP_DEBUG=1`; URL `&desk=run|low|still|stop`, `&desklog`, `&desktest=<sn>`; `?uistate=shell`.
- **Ölçülen (M5 Pro, bir çekirdeğin yüzdesi):** run 60 fps 3024×1964 %37 (release, sessiz) / %52 (debug, sesle); low 12 fps %30 (debug, sesle); stop %0.1–1.3; çalmıyorken %0.1.
- **Doğrulanmadı:** menü tıklamaları; görünür ana pencereyle geçişler (örtülme, kapatma, yeniden açma, Dock'tan açma); kilit / uyku; gerçek çalarda duraklat → solma; gerçek şarkıda sakin görünüm; ses geri alınınca tempo/senkron; `shell.json` yazımı; ikinci ekran (ekran başına pencere + ikinci renderer ya da ekran seçimi gerekir).

### Paket 10 — klip dışa aktarma (10 Ara 2026)
- **Yöntem: kaydet, sonra çiz.** Ses yalnız çalarken var (DRM). Canlıda iki şey bellekte tutulur (son 360 sn): tap'in stereo sesi (`src-tauri/src/clip.rs` `Recorder`, i16, ≤ 69 MB, diske yazılmaz) ve her karenin Director girdileri (`src/export/tape.ts`: duvar saati, şarkı zamanı, grid, AudioFrame, mood, müzik olayları). Klip sonradan çevrimdışı çizilir (`src/export/ClipExporter.ts`): motor aralığı banttan, sanal saatle (`src/core/clock.ts`, `wallNow()`), klibin kendi en-boy / boyut / fps'inde kare kare yeniden oynatır; canvas → WebCodecs `VideoEncoder` (donanım H.264 High) → ham IPC → `AVAssetWriter` passthrough + AAC 256 kb/s (`src-tauri/native/clip_writer.m`). Canlı karedeki takılma, pencere boyutu ve örtülme dosyaya geçmez.
- **Dinlenmiş bölüm hemen dışa aktarılır;** dinlenmemiş bölüm bir kez çalınarak kaydedilir ("Bu Bölümü Kaydet": `now_playing_control` ile bölümün 2.5 sn öncesine sarılır). Duraklatma / seek bandı keser (`tape.cut`), kayıt bölüm başından yeniden başlar; şarkı değişimi iptal eder; ses aralığında > 60 ms kesinti hata verir. Ses yoksa "Sessiz Dışa Aktar".
- **Çevrimdışı çizim kuralları:** timer / rAF yok (gizli sayfada kısılır), döngü MessageChannel ile ilerler; `clip_hold` çizim boyunca WKWebView'ın askıya alınmasını kapatır. 2 sn ön çizim + prova geçişi (font / glyph / emoji / shader ısınır); troika dizgisi bitmeden kare kodlanmaz. `Stage.setOutput` tam boy buffer ve en üst kalite; `Stage.setBox` sheet açıkken sahneyi klip çerçevesinde gösterir. **Yeni katman kodu duvar saati için `performance.now()` değil `wallNow()` kullanır.**
- **Biçimler** (`src/export/spec.ts`, tablo `CLIP`): dikey 1080×1920 / yatay 1920×1080 / kare 1080² (+720p), 30 / 60 fps, 3–90 sn; 1080p60 ≈ 13–16 Mb/s. Aralık söz satırlarına yapışır (ilk kelimeden 0.6 sn önce, son kelimeden 1.2 sn sonra, komşu kelimeyi kesmez). Hazır seçenekler: hook (`plan.hook`), nakarat, son 30 sn, 15 / 30 / 60 sn; uçlarda ±0.25 sn.
- **Klipte** (`overlay.ts`, 2D kompozit): ilk ~3 sn şarkı adı + sanatçı (söz o köşeye girerse söner), küçük imza (kapatılabilir), fade'ler.
- **Arayüz** (`src/ui/export.ts`): ⌘E / View → Export Clip… / ⋯ menüsü; sağda sheet, solda klip çerçevesinde canlı önizleme. Kayıt yeri `~/Movies/<APP_NAME>/<sanatçı> - <şarkı> (m.ss-m.ss).mp4` (klasör seçici yok: dialog eklentisi yeni bağımlılık olurdu). "Sesin son dakikalarını tut" anahtarı (`clip:keep`, varsayılan açık; kullanıcı kararı 10 Ara 2026). Gizlilik metinleri (Info.plist `NSAudioCaptureUsageDescription`, onboarding `onb.2.body`) bunu söyler.
- **Ölçülen (M5 Pro, demo):** 1080×1920@60 gerçek zamanın ≈0.65–0.95 katı, 1920×1080@30 ≈2.6×, 720p@30 ≈4×; IPC + mux ≥ 90 MB/s; sentetik klikte A/V 0.1 ms; kare aralığı tam.
- **Debug:** `?demo&clip=<aspect>,<kalite>,<fps>,<baş>,<son>[,m|t|c|f|s]&clipdir=<klasör>` (kendiliğinden dışa aktarır; `m` = vuruş işareti), `&audiosrc=none`, başlık altı için `SARKI_KEEP_RUNNING=1`; `scripts/calibration/clipVerify.swift` (codec, fps, kare aralığı, A/V).
- **Doğrulanmadı:** gerçek tap sesiyle A/V hizası (çıkış aygıtı gecikmesi, AirPods); çalar kumandası (Apple Music / Spotify seek + play); sheet'in gerçek tıklamalarla kullanımı; duvar kağıdı moduyla birlikte; çevrimdışı çizimin payoff öğrenimi / flash sınırlayıcıya etkisi; 44.1 kHz; 90 sn klip. Bilinen: parçacıkların yazı kutusundan itilmesi kutu kenarında noktalı çizgi bırakıyor.

### Özelleştir ekranı anlaşılır (10 Ara 2026, Sıradaki işler #6)
- **Metinler** `src/style/catalog.ts`'te: `FIELD_COPY` her alan için başlık, ekranda neyi değiştirdiğini söyleyen tek satır ve Otomatik'in ne yaptığı; `FIELD_OPTIONS` her seçeneğin adı ve açıklaması (motion / decor / polarity / palet dahil). Müzik dinleyicisinin diliyle, İngilizce + Türkçe; testli (`packs.test.ts`: her alan/seçenek iki dilde, id'ler motor kayıtlarıyla birebir).
- **Gruplar** (`CUSTOMIZE_GROUPS`): Görünüm (tarz, arka plan, film dokusu) → Sözler (yazı tipleri) → Hareket (kamera, büyük anlar) → Ekstralar (çizimler ve emoji) → Gelişmiş (ekran/kâğıt, renkler; kapalı başlar, Otomatik değilse açık).
- **Görseller:** hepsi CSS/SVG (ağ, ekran görüntüsü, ek WebGL yok): aile afişleri, sahne küçük resimleri, look küçük resimleri (aynı minik sahne her look'un işlemiyle, `src/ui/customizeArt.ts`), yazı örnekleri kendi fontuyla, kamera hareket işaretleri.
- **Önizleme:** üstüne gelme ya da klavye odağı 170 ms sonra çalan şarkıda önizler (`setPreview`), ayrılınca 220 ms sonra taslağa döner. Ok tuşları alan içinde gezer, yeniden çizimde odak korunur.
- **Etiketler:** "subtle" Türkçede "Ölçülü" (Sakin mod ile karışmasın); "dark" → "Koyu ekran".
- **Doğrulanmadı:** WKWebView ve gerçek şarkı; hızlı hover'da crossfade hissi; dar pencere (< 900 px); VoiceOver; uzun Türkçe açıklamalar kartta 3 satırda kesiliyor (tamamı ipucunda).

### Paket 11A — yazı genişletmesi (11 Ara 2026)
Genişletme paketinin kaynakları: `docs/genisletme-hareket.md`, `docs/genisletme-gorsel.md`, `docs/genisletme-motive.md`. Ölçüt: az ama usta işi; ucuz duran fikir gerekçesiyle elenir.
- **Girişler 24 → 38:** cut-on, syllable-step, bass-bars, quick-cut-in, kirlian-burn, light-pen, searchlight, smear-snap, stamp, ink-bloom, expose, iris-in, scratch-etch, typeset.
- **Yerleşimler (+5):** kruger-bar, diagonal-stair, corner-caption, swiss-grid, billing-block.
- **Ad-lib sesi** (`src/plan/adlib.ts`): satırın başında ya da sonunda tek parantezli grup (≤ 6 kelime); 0.42× boy, 0.72 opaklık; kahraman ya da kavram kelimesi olamaz.
- **Kurallar** `src/plan/motionRules.ts`; düz plakalar `src/layers/text/flats.ts`.
- **Sözleşme (ek):** `Pose.light/circleClip/bleed/glowHead/corona`, `WordTarget.bars`, `EntranceMeta.bars`, `EntranceParams.syllables`, `WordPlacement.plate`.
- **Sakin mod karşılıkları:** quick-cut-in, kirlian-burn, stamp → blur-in; smear-snap → slide-blur; scratch-etch → mask-up.
- **Ertelenen:** split-flap, odometer-roll, plate-register, cue-card, afterimage-out, char-burn, stutter-cut, drop-shadow-lift, tategaki. **Elenen:** voice-sides, hairline-to-bold, vertical-cascade.
- **Doğrulanmadı:** hiçbiri ekranda görülmedi.

### Paket 11B — kalemler ve yeni çizimler (11 Ara 2026)
- **Kalemler** (`src/layers/decor/pens.ts`): düz + marker, chalk, crayon, charcoal, ballpoint, spray. `choosePen` = familyAffinity² × sahne uyumu × seed; takipçi ve amblemde `tamePen`.
- **Doodle 18 → 38:** tape-strip, redaction, basquiat-strike, quote-label, crop-marks, paint-drip, crown-scrawl, halo, tally, proof-marks, stamp, torn-patch, lightning, motion-arcs, cloud-scribble, x-mark, pointer-hand, sparkle-scrawl, film-strip, spray-halo.
- **Redaction istisnası:** kelimenin üstünü örten tek iz; yalnız sansürlü kelimede ya da secret / lie / shy kavramında, söylenmeden 30 ms önce soyulur.
- **Sahne uyumu:** `SCENE_DECOR` / `sceneAffinity` (0.4–4). Amblem dilleri: drawing, tape, quotes.
- **Debug:** `&pen=`, `&emblang=`.
- **Doğrulanmadı:** hiçbiri ekranda görülmedi.

### Paket 11C — kamera dilleri ve yönetmen anları (11 Ara 2026)
- **Kamera dilleri** (`src/director/cameraCues.ts`): 5 stile iki dil eklendi. `still`: kamera kilitli, hareketi kesme ve yazı yapar (raw / editorial + uç enerji). `oner`: bütün şarkı tek plan (cinematic / dreamy + düşük enerji). Kit yalnız mood oturunca devreye girer.
- **Yeni hareketler (8):** snap-zoom, fisheye-push, wide-reveal, ascension, carousel, split-diopter, overhead, oner.
- **Anlar** (`src/director/moments.ts`, tablo `MOMENTS`; plan + şarkı zamanından saf):
  - **Karartma vuruşu:** yeni bölümden önce sert siyah, ilk kelimeden 45 ms önce sert açılış. Şarkıda ≤ 2, ≥ 30 sn arayla, büyük hareket bütçesinden. Söylenen kelimeyi örtmez; karanlıkta gelen drop hemen açar.
  - **Nefes karartması:** yalnız `still`'de, uzun nefeste.
  - **Tek ışık:** break bloğunda sahne ~%5'e iner, ışık havuzu söylenen kelimeyi izler; kamera kilitli, beyaz flash yok.
  - **Title drop:** şarkı adının ilk söylendiği satır, bir kez (`frame.titleDrop`).
  - **Donma karesi** (`PictureClock`): sessizlikte resim durur, drop anında keser.
- **İki saat:** `frame.songTime` müziğin, `frame.time` görüntünün saati (donmada durur). Zamana bağlı çizim `frame.time` kullanır.
- **Flash:** karartmanın açılışı sınırlayıcıda sayılır; sonraki 0.2 sn'de beyaz flash yok. Sakin modda karartma, fisheye, snap-zoom, carousel, overhead yok.
- **PostFX:** `OpticsEffect` (fıçı, diopter, ışık havuzu, karartma) ayrı pass, yalnız gerekince açık; havuz `src/layers/postfx/spot.ts`.
- **Katman kuralları:** `blackout ≥ 0.5` iken yeni öğe yok; `light.amount ≥ 0.5` iken büyük süs yok; `frozen ≥ 0.5` iken Lottie / boil durur; arka plan `worldYaw` / `worldPitch` ile dönmeli.
- **Debug:** `&cam=<hareket | dil>`, `&moment=blackout|light|off`, donma için `&music=silence`.
- **Doğrulanmadı / ayar bekleyen:** gerçek şarkı, WKWebView, 4K maliyeti, oynatırken his; carousel, overhead, wide-reveal, ascension ekranda; dil payları ve karartma olasılığı 10 şarkı testiyle.

### Paket 12B — emoji, çıkartma, amblem dilleri (11 Ara 2026)
- **Sözlük:** 188 kavram, 185 Noto emoji (hepsi eşli). Yeni alanlar: `emojiAlt` (ikinci emoji) ve `sticker` (`fluent/<ad>`, `openmoji/<HEX>`; 77 kavram). `om-` ile başlayan `drawing` id'leri OpenMoji'dendir (`src/data/icons.openmoji.json`, `scripts/build-openmoji-icons.mjs`).
- **Çıkartma** (`src/layers/decor/stickers.ts`): kâğıt kenar, temas gölgesi, sabit küçük eğim; basılarak yapışır, çıkışta köşeden soyulur. OpenMoji palet mürekkebiyle, Fluent kendi rengiyle. Yalnız raw / editorial / kinetic kitte; emoji aralığına sayılır.
- **Amblem dilleri:** drawing / tape / quotes / `list` (3×3 kontur, biri üstünden geçilmiş) / `light` (arkada ışık havuzu).
- **11C uyumu** (`src/layers/decor/frameRules.ts`): karartmada öğe başlamaz, tek ışıkta büyük öğe söner, `titleDrop` satırında süs yok, donmada boil ve Lottie durur.
- **Doodle'lar:** `stamp` ve `spray-halo` kaldırıldı (ucuz duruyordu), toplam 36. İnce izlerin mürekkebi zemine karşı ≥ 4.5:1 (`markInk`).
- **Debug:** `&decor=sticker`, `&emblang=list|light`.
- **Doğrulanmadı / ayar bekleyen:** gerçek şarkı, WKWebView, 4K; 11C anları ekranda; `light` açık kâğıtta sönük; çıkartma sıklığı 10 şarkı testiyle. `public/textures/` kullanılmıyor.
- **Flaş artık gri perde değil:** `FinishEffect` flaşı pozlama gibi söner (kazanç + `flash²` perde); koyu resim sönerken düz griye dönmez. Eski karışımdan asla parlak olamaz, flash sınırlayıcının hesabı geçerli kalır.

### Paket 11D — 12 yeni sahne ve 6 yeni look (11 Ara 2026)
- **Sahneler 14 → 26:** void-light, tape-minimal, pulsar-ridges, charcoal-palimpsest, title-list, ink-water, musica-viva, glacier, word-map, cel-sky, wrapped-shapes, color-code. `datamatics` flaş riski yüzünden yok.
- **Yazı arkası kuralı:** desen yazı kutusunda dikdörtgen kesilmez; tavanın altına iner ya da ton geri çekilir (GLSL `topAt(p, free)`, `topPushed(p, free)`).
- **pulsar-ridges** canlı spektrumu `src/core/audio/bandHistory.ts`'ten alır; son 12 sn'de ses yoksa sentetik yedek.
- **Yazı malzemesi:** void-light ve ink-water'da `plain`; hale kontur gibi duruyordu.
- **Look'lar 7 → 13:** gumus, xerox (aşınma = yay aşaması), bleach, aerochrome (yalnız yeşiller magentaya), kirlian (12 fps korona, kâğıtta yok), capraz. Yeni parametreler: `halation`, `threshold`, `infra`, `corona`.
- **Kâğıtta grade:** kazanç kâğıt beyazını aşmaz, kontrast kâğıt tonu çevresinde döner (tüm look'lar).
- **Look seçimi:** kesin tür etiketi +3; geniş etiketler (rock, rap, alternatif) yeni look'lara kısmi puan (`BROAD`).
- **Paylar:** her sahne bir yerde kazanır, en yüksek rain-glass %17.3.
- **Ölçülen (4K, headless, kaba):** sahneler p50 ≤ 11.6 ms, kirlian 11.3 ms; glacier ölçülmedi.
- **Doğrulanmadı:** gerçek şarkı, WKWebView, oynarken his, sakin mod; takip kamerasında wrapped-shapes boş kalabiliyor; charcoal koyu zeminde çok sönük; xerox'ta önizleme kelimeleri sönük.

### Paket 12A — geçişler, koreografi, title drop (11 Ara 2026)
- **Geçişler 10 → 19** (`src/layers/text/transitions/`):
  - `match-cut`: iki satırın ortak kelimesi yerinden kopmadan yeni yerine kayar (`TransitionChoice.match`).
  - `bars-carry` (Bass çubukları), `flap-swap` (aynı yerleşimde harf harf döner), `wipe-ink` (fırça silişi), `lap-dissolve-luma`, `scale-cut` (`corner-caption` → dev kahraman).
  - `iris-cut`: yalnız bridge/outro çevresinde, şarkıda 1. `call-response`: soru küçülüp cevabı bekler. `stack-to-poster`: yalnız koreografi kurar.
  - Şarkı başı sınırlar `PER_SONG`, ön koşullar `transitionAllowed`. Sakin modda yalnız morph, match-cut, lap-dissolve-luma, call-response.
- **Sözleşme (ek):** `TransitionFrame.bars` / `mask`, `PlanLine.titleDrop` / `dock` / `posterHold`, `Plan.intertitles`, `DirectorFrame.docked`.
- **Title drop:** adı ilk söyleyen satır `title-<kart varyantı>` yerleşimiyle, kartın yüzleriyle, static ve geçişsiz gelir. Sonraki hook'lar imzada kalır.
- **Koreografi** (`src/plan/choreography.ts`, tablo `CHOREO`):
  - accumulate-then-clear: verse'in son satırları solda küçük sütunda birikir (`dock.ts`), nakaratın ilk kelimesinde hepsi kesilir.
  - poster-hold: son nakaratın son satırı 2.5 vuruş durur.
  - intertitle: bölüm arasında düz zeminde hook kelimesi, ≤ 3.
- **Montaj** (`montage.ts`): güçlü payoff'tan önceki son vuruşta 4–6 kelime ikişer film karesi, sonra 2 boş kare. Yalnız kinetic / raw / neon; ballad ve sakin modda yok.
- **11C uyumu:** karartma açılırken kelimeler hazır; tek ışıkta kahraman `searchlight`, diğerleri `expose`; sert girişlerin ilk anı `gateText`'ten geçer. Diopter dikişi kelimeye değecekse efekt yok.
- **Yapılmadı:** duet-handoff (240 kayıtta şarkıcı işareti yok), long-take (push'un tekrarı ya da kırpma).
- **Debug:** `&transition=<id>`, `&inter=on|off`, `&transition=quick-cut-montage&payoff=force`, `&titlecard=<varyant>`.
- **Doğrulanmadı / ayar bekleyen:** gerçek şarkı ve oynatırken his; seçim oranları; montajın canlı tetiklenmesi; karartma sonrası hazır kelimeler ve `gateText` ekranda; 4K maliyeti.

### Paket 12C — Motive sahneleri, dönen dünya, denge (11 Ara 2026)
- **5 sahne:** `stage-led` (LED duvar), `caustics` (su altı ışığı), `candlelit` (Barry Lyndon mumları; seviye arttıkça daha çok mum), `eclipse-totality` (nakaratta tam tutulma), `chrome-relic` (kapağı yansıtan krom nesne, `paperNative`). Toplam 31 sahne.
- **Dünya dönüşü:** taban ve parçacıklar `worldYaw` / `worldPitch` ile döner (`gpu/view.ts` `worldTurn`); tur evde tam sıfıra kapanır.
- **`SceneMeta.upright`:** zemini / ufku olan sahne `world-turn`'den sonra yeni yöne dik durur.
- **GLSL:** tek öznesi olan sahne `followView(pay)` ile kamerayla gelir; sonsuz sıra `nearCopy(x, P)`.
- **Motif:** `MOTIF_SCENES` kavram başına liste; ilk sahne tam bonus, diğerleri × `MOTIF_SECOND` (0.4).
- **Denge:** `SCENE_TRIM` / `LOOK_TRIM` (toplamsal, küçük). Ölçüm: `pnpm vitest run --config scripts/calibration/vitest.config.ts shares --reporter=verbose --silent=false`. Kit'le en yüksek sahne film-grit %9.4, en düşük glow-lines %1.1; look'ta sinema %18.2, en düşük kirlian %1.3.
- **Doğrulanmadı:** gerçek şarkı / kapak, WKWebView, GPU maliyeti (özellikle chrome-relic); xerox'ta küçük bekleyen kelimeler hâlâ zayıf.

### Paket 12D — fontlar, yazı sistemleri, küçük kelimede süs (11 Ara 2026)
- **Fontlar:** 54 yüz, 43 sistem; Türkçe harflerle 46 yüz / 33 sistem, kit başına ≥ 6. OFL + Apache-2.0 (Permanent Marker). Kullanılmayan font ve lisans pakette olamaz (testli). `optical` 0.9–1.2, ölçülüp bakılarak ayarlandı.
- **Kelime aralığı** (`src/layers/text/layouts/gap.ts`): `wordGap` = primary boşluğu + 3 × büyük tracking; yeni yerleşim bunu kullanır. `overshoot` + `LayoutWord.ink`: kahramanın gerçek inen/çıkanları komşu satıra değmez.
- **Sanatçı evi** (`src/plan/house.ts`): `artistSeed` 3 yazı sistemini ×7 ağırlıklandırır; şarkıların %60'ı sanatçının başlık kartını alır. Look ve sahneyi etkilemez.
- **Versus kartı** (`parseDuo`, `VERSUS`): iki isimli şarkıda dövüş afişi düzeni.
- **Amblem sırası:** motif → şarkı adındaki kavram (`src/plan/titleConcept.ts`) → hook → yıldız sigil (raw/neon/editorial, %70) → kit sembolü.
- **Süs boyu:** sabit satırda cap < 90 kelimenin izi büyük kelimeye geçer (`anchorIndex`) ya da 1.7×'e kadar büyür; yanına konan öğe ≥ 92 birim.
- **Yapılmadı:** width-breathe / squeeze-in (iki genişlik arasında harf çift görünür), glyph-sigil, cover-world-lyric.
- **Debug:** `&titlecard=versus`, `&emblem=sigil-5-2|7-2|7-3|8-3|9-4`.
- **Doğrulanmadı:** gerçek şarkı, WKWebView, 4K, kâğıt; Türkçe metin ekranda; `HOUSE_LEAN` 10 şarkı testiyle.

### Paket 12E — çeşitlilik denetimi ve şarkı dağarcığı (11 Ara 2026)
- **Denetim:** `LYRICS_CACHE_DIR=… pnpm vitest run --config scripts/calibration/vitest.config.ts variety --reporter=verbose --silent=false`. Önbellekteki 179 şarkı × 4 ruh hali; her havuzun payı, hiç seçilmeyenler, tür içi dağılım ve iki şarkının benzerliği. Söz basmaz.
- **Dağarcık** (`src/plan/vocabulary.ts`, tablo `VOCABULARY`): her şarkı seed + kit ile küçük bir çekirdek set alır (6 kelime girişi, 8 kahraman girişi, 7 yerleşim, 6 geçiş, 10 doodle). Geri kalanlar ×0.05–0.2 ağırlıkla nadir baharat. Kural bonusları, kavram doodle'ları ve büyük kahraman girişleri dağarcığa takılmaz.
- **Tür repertuvarı** (`src/plan/repertoire.ts`): tür başına elle seçilmiş sahne ve look listesi (enerji ve valans aralıklı). Uyanlar en iyi puanın 0.86'sına çekilir; seçim artık tek kazanan değil, uyanlar arasından seed'li çekiliş (`seed.ts` `pickAmongFits`). Sözde ≥ 3 kez geçen motif sahnesini yine güçlü çeker. Yeni sahne ya da look eklenince bu tabloya da yazılır.
- **Stil kiti:** seed payı 0.18 → 0.4 (`KIT_JITTER`), cinematic ağırlıkları arttı.
- **Kamera:** carousel ve overhead bütçeyi önce alır; nadir hareketlerin olasılıkları arttı. `world-turn` ve `shatter` ağırlığı 0.55.
- **Önce → sonra:** raw kit %36 → 29, cinematic %2.5 → 24; sahne 28/31 → 31/31, look 12/13 → 13/13; rap'te tek look payı %91 → 32. Hareket benzerliği (kosinüs) 0.66 → 0.58 (hedef 0.45'ti; kalanın çoğu her şarkıda ortak olan takip / reveal kamerası).
- **Yazının arkasında koyu dikdörtgen kalmadı:** tam kare kapak duotone'u oyulmuyor, geniş yuvarlak bir geçişle inceliyor (`uKeepFloor`); dither sahnesinde oyuk yok (`textScrim` 0.5).
- **Dither yazı malzemesi:** kenar bandı harf boyuna bağlı; küçük ve ince yazı dağılmıyor. **Tek ışık havuzu:** ortası sıcak, kenarı yumuşak; düz disk değil.
- **Doğrulanmadı / ayar bekleyen:** gerçek şarkı ve oynatırken his; metal hâlâ ağırlıkla film-grit (%79), singer-songwriter sinema (%80); dreamy kit %6.

### Paket 13 — yazı arkasında gölge yok, 45 imza paket (11 Ara 2026)
- **Kesin kural (kullanıcı):** sözlerin arkasında **hiçbir karartma yok**: sis perdesi, koyu dikdörtgen, oyuk, kısma ya da harf gölgesi yapılmaz. Bu kural 4c, 4d, 11D ve 12E'deki scrim / keep-out / kısma maddelerinin yerine geçer.
  - Kalkanlar: `FOG_TEXT` ve `u_scrim`, `meta.textScrim`, parçacıkların yazı kutusunda sönmesi, kapak plakasının incelmesi (`uKeepFloor`) ve kolaj oyuğu, cut-paper harf gölgesi.
  - `glsl.ts`: `textHold()` her zaman 0, `textKeepOut()` her zaman 1. Yeni sahne bunlara yazı arkası kısması için güvenmez. `topAt` / `topPushed` / `paperGuard` kutuya değil, her yere aynı sınırı uygular.
  - Okunurluk: tek tip tavan + `pushOutOfText` (şekil kenara çekilir, kararmaz).
  - Yumuşak ışık halesi (`light`) kısıldı; kontur gibi duruyordu.
- **Kruger plakası:** koyu panel değil, parlak etiket (`labelColors`): koyu zeminde kahraman rengi plaka + koyu harf, kâğıtta beyaz plaka + mürekkep.
- **Paketler** (`src/style/packs.ts`): Otomatik + 6 aile + **45 imza paket** (35 yeni), 6 grupta (`THEME_GROUPS`): night 8, loud 7, soft 7, print 9, play 7, strange 7. Galeride grup başlıkları, menü çubuğunda alt menüler (`groupLabel`). Sekiz paketin kendi sabit paleti var.
  - Testli: iki imza paketin sahne + look + yazı havuzu ≥ %67 örtüşemez; 31 sahne ve 13 look'un hepsi en az bir pakette.
  - Afiş motifi artık sahne eskizi de olabilir (`SCENE_SKETCHES`); eskiz yazının üstünde durur, arkasında değil.
- **Düzeltilen hata:** yazı sisteminin fontları ölçülürken stil değişir ve aynı sistem seçilirse sözler o şarkı boyunca hiç görünmüyordu (`TextLayer.prepareSystem`).
- **Doğrulanmadı:** gerçek şarkı ve WKWebView; parlak kapakta gölgesiz okunurluk; menü çubuğu alt menüleri tıklanmadı.

### Paket 14 — şarkının kendi renkleri, yanlış varsayımlar, donma düzeltmesi (11 Ara 2026)
Kullanıcı: "çok neşeli bir şarkının kapağı siyah olabiliyor, kapaktan renk seçimi hatalı." **Renk artık kapaktan değil, şarkının ruhundan gelir** (§4, Aşama 4 ve 6D'deki "palet kapaktan" maddelerinin yerine geçer).
- **Renk senaryoları** (`src/layers/shared/songColor.ts`, tablo `COLOR_SCRIPTS`, 35 senaryo): elle seçilmiş verse + nakarat çifti (zemin + anahtar renk), valans × enerji aralıklı. Neşeli senaryolarda zemin daha açık ve doygun (`bright`), iki temiz ton karşı karşıya.
- **Seçim:** ruh hali uyumu × (tür, stil kiti, motif, başlığın imgesi, **adı geçen renk**: başlıkta +1.6, sözlerde ≥ 4 kez +0.8; İngilizce + Türkçe renk adları). Kapak yalnız fısıltı: eşit uyanlar arasında tona yakın olanı öne alır (`COVER_LEAN`). Seed ile çekiliş + küçük ton kayması.
- **Zaman:** söz gelince tür + söz + başlıkla erken önerilir (sözsüzde 4 sn), mood kilidinde gerçek sesle bir kez daha bakılır; hâlâ uyuyorsa (`KEEP` 0.7) değişmez.
- **Çamur önleme:** koyu sarı zeytine döndüğü için zemine karışan vurgu kehribara çekilir; verse ↔ nakarat karışımı hızlı geçer, break / resolve verse renginde kalır.
- **Profil:** `palette: 'auto' | 'cover' | hex[]`; varsayılan `auto`. Eski özel paketlerde kayıtlı `cover` bir kez `auto`'ya çevrilir (`songColors`). "Albüm kapağı" Özelleştir'de seçenek olarak duruyor. Sabit paletli paketler aynı.
- **Açık kâğıt:** şarkının kendi renklerinde kapağın açıklığına değil, aydınlık ruh haline bakar.
- **Düzeltilen diğer varsayımlar:**
  - Karanlık kelime neşeli şarkıda ciddiye alınmaz (`conceptAgreement`): "die" sahneyi, rengi ve amblemi kurukafaya çevirmez. Yağmur / gece gibi düz imgeler etkilenmez.
  - "Majör" okuması 0.6 ağırlıkta (`MAJOR_TRUST`): minör şarkılar sık sık bağıl majör okunuyor (Set Fire to the Rain, Billie Jean).
  - Stil kiti söz hızına da bakar (`SLOW_SINGING`): "Pop" etiketli yavaş balad artık kinetic'e değil cinematic / dreamy'ye yaslanır.
  - Solgun / siyah-beyaz look'lar (vhs, gumus, bleach, xerox) neşeli şarkıda ×0.25'e iner.
- **Donan arka plan (gerçek hata):** kalite basamağı ya da pencere boyu değişince bloom seviyesi değişiyor, kütüphane kendi materyallerini dispose ediyor, `keepShaders` uniform'larını boşaltıyor ve her kare hata fırlatıyordu; resim donuyor, log susuyordu. Çözüm `src/layers/postfx/blurLevels.ts`. Ayrıca `Stage.render` katman hatalarını yalıtır (diğerleri çizmeye devam eder) ve şarkı log'una `error` kaydı yazılır.
- **Debug:** `&palette=<senaryo id>`; panelde `palette song <id>`; log'da `colours` kaydı; `__vis.song(meta, lrclibKaydı)` gerçek bir kaydı demo saatinde oynatır. Kalibrasyon: `TEST_LOGS_DIR=… … colours` (`scripts/calibration/colours.calib.ts`).
- **Doğrulanmadı / ayar bekleyen:** gerçek şarkıyla canlı izleme; WKWebView'da donma düzeltmesi (Chromium'da yeniden üretilip doğrulandı); Türkçe sözlerde söz valansı hâlâ yok, orada ruh hali yalnız ses + türden gelir.

### Paket 15 — paket = tek görünüm, gerçek kapak resmi, tıklayınca önizleme (11 Ara 2026)
Kullanıcı: "paketin kapağındaki resim ile seçince çıkan aynı olmuyor." Sebep: paketler havuzdu (2–4 arka plan; motor şarkının ruh haline göre **birini** seçip şarkı boyunca tutuyordu) ve kapak elle çizilmiş temsili bir resimdi. 6B, 12D ve 13'teki "havuz 2–4 öğe" kuralının yerine geçer.
- **Paket tarifi** (`src/style/packs.ts`): her hazır pakette bir sahne, bir look, bir yazı sistemi, kendi paleti ve polaritesi (testli). Şarkıya göre değişen: kesme, hareket, yerleşim, çizimler, kamera. Her şarkıda yeni görünüm isteyen Otomatik'i kullanır.
- **Kapak resmi motorun kendi karesi:** `scripts/pack-pictures.mjs` → `public/previews/` (`<paket>.webp`, `<paket>-card.webp`, `scene-<id>.webp`) + `src/style/packInk.json` (resmin üstündeki söz renkleri). **Paket tarifi, sahne ya da palet kodu değişince yeniden çalıştırılır** (çalışan dev sunucu + `BASE`, `PLAYWRIGHT`, `CHROME`). Özel paket, görünümü değişmediyse temelinin resmini kullanır, yoksa CSS afişe döner.
- **İlk saniyeden:** tek sahneli / tek look'lu profilde mood kilidi beklenmez (`SceneTimeline.early`, `LookTimeline.early`); önceden 8–14 sn nötr gradyan görünüyordu.
- **Sabit renkler olduğu gibi** (`ownPalette`, `songColor.ts`): ilk renk zemin, ikinci vurgu. Eski yol kapak çözümlemesinden geçip sarı / turuncu zemini kahverengi yapıyordu. "Benim renklerim" de bu yolu kullanır; `&palette=` eski yolda.
- **Özelleştir:** önizleme yalnız **tıklayınca**; üstüne gelme ve ok tuşları bir şey değiştirmez. Arka plan, look, yazı ve kamera tek seçimlik. Eski çoklu özel paketler çalışmaya devam eder.
- **Yazı yedeği:** paketin fontunda şarkının harfi yoksa (Türkçe) aynı aileden bir sistem seçilir.
- **double-exposure:** yer yoksa silüet artık kaybolmaz, kadrajın kenarında yarısı dışarıda durur.
- **Doğrulanmadı:** WKWebView ve gerçek şarkı; `ham` / `gumus` look'u paketin vurgu rengini grileştirir (bilinçli).

### Paket 16 — kendi kimliği olan fontlar (11 Ara 2026)
Kullanıcı: "çeşitlilik var ama hepsi birbirine benziyor." 12D'deki font ve sistem sayılarının yerine geçer.
- **54 → 51 yüz:** birbirine benzeyen 28 yüz çıktı, kendi karakteri olan 25 yüz geldi (neon tüp, üç boyutlu tabela, eriyen harf, art deco, western, daktilo, fırça, tebeşir, kaligrafi, Bauhaus, lav lambası, graffiti, büyü kitabı…). OFL + Apache-2.0 (Ultra, Special Elite, Rock Salt, Homemade Apple, Permanent Marker). Yeni dosyalar `hb-subset` ile Latin'e indirildi; Climate Crisis 2019 değerinde sabitlendi.
- **49 yazı sistemi.** Çok süslü yüzler yalnız kahraman kelimede. Yeni yüz eklerken ölçüt: mevcutlardan ilk bakışta ayrılmalı.
- **Türkçe:** 39 yüz / 37 sistem kalır, kit başına ≥ 8. "İ" küçültülürken ayrı nokta karakteri eklenmez (`applyCase`). Eksik harfli 11 yüz cmap kilidiyle Türkçe şarkıda seçilmez.
- **`sdf` alanı** (`fonts.json`): ince çizgili yüzlerde harf dokusu 128 (Ballet 256); varsayılan 64'te çizgiler kırılıyordu.
- **Eski id'ler:** `RETIRED_SYSTEMS` (`typeSystem.ts`) kayıtlı özel paketlerdeki kaldırılmış sistemleri en yakınına çevirir. `HOUSE_LEAN` 7 → 10.
- **Paketler** yeni yazılara dağıtıldı; kapak resimlerinde yazı olmadığı için resimler yeniden çizilmedi, yalnız üstündeki yazı değişti (`smallSize` ikinci satırı sığdırır).
- **Doğrulanmadı:** gerçek şarkı ve WKWebView; 256'lık harf dokusunun ilk yükleme süresi; takip kamerasında süslü yüzler.

### Paket 17 — diğer dillerin fontları (11 Ara 2026)
Önceden Japonca, Çince, Korece, Arapça gibi bir şarkıda bütün fontlar kilitleniyor ve söz görünmüyordu.
- **36 yüz, 42 yazı sistemi** (`src/data/fonts.intl.json`, `public/fonts/intl/`, hepsi OFL): Japonca, Çince, Korece, Kiril, Yunanca, Arapça, İbranice, Tayca. Latin şarkıda asla seçilmez ve yüklenmez; dosyalar yalnız o dilde şarkı gelince okunur (`ensureFontCoverage(sözler)`). Özelleştir'de listelenmez.
- **Dil tespiti ve kelimeler** (`src/core/text/script.ts`): `lyricScript`; boşluksuz diller `Intl.Segmenter` ile kelimelere bölünür, ekler önceki kelimeye yapışır; kelime zamanlı kayıtta zaman hece parçalarından gelir (`segmentWord`). Latin ve Türkçe hece sayımı aynı.
- **Sağdan sola:** Arapça ve İbranice satırda yerleşim aynalanır (`mirrorLayout`). Arapça, İbranice, Tayca kelimeler harflere bölünmez.
- **Arapça font seçme kuralı:** troika harfleri yalnız sunum biçimleri (U+FB50–FEFC) olan fontta birleştirir; yeni font önce ekranda denenir (Reem Kufi, Aref Ruqaa, Rakkas, Amiri kopuk çıktı).
- **Ölçü harfleri** (`PROBES`, `fontMetrics.ts`): o dilin her yüzünde bulunmalı, yoksa troika CDN'e gider (testli).
- Latin yüzlerin 19'u Kiril / Yunanca / Vietnamca harflerle yeniden indirildi.
- **Yok:** Hintçe (troika Devanagari şekillendirmiyor). Geleneksel Çincede fırça ve KuaiLe yüzleri kilitlenir. Bu dillerde kavram sözlüğü ve söz valansı yok.
- **Doğrulanmadı:** gerçek şarkı, WKWebView, büyük dosyaların ilk yüklenme süresi; Arapça harf birleşimlerinde yarı saydamken hafif iz görülüyor.

### Paket 18 — Türkçe sözler (11 Ara 2026)
İngilizce şarkılarda hiçbir şey değişmez; hece sayımına dokunulmadı (kullanıcı isteği).
- **Dil** (`src/core/text/language.ts`): şarkının dili sözlerden bir kez belirlenir (`setLyricLanguage`, main.ts + buildPlan). Karar kelime başına: Türkçe şarkının İngilizce satırları İngilizce okunur (`isTurkish`).
- **Büyük harf:** "gidiyor" → "GİDİYOR", aynı şarkıda "mic" → "MIC" (`songUpper` / `songLower`). Yeni kodda söz için `toUpperCase()` kullanılmaz.
- **Sözlük** (`src/data/turkish.json`): 178 kavram için 874 kök, 267 ruh hali kökü, bağlaçlar, istisnalar (`other`: "adam" ≠ ada+m, "altında" ≠ altın; `exclude`: "o zaman"). Kök yazımı (`yan--`, `=kor`) `src/core/text/turkish.ts` başında.
- **Ek çözücü** (`StemIndex`): kök + geçerli ek zinciri + ünlü uyumu; en uzun kök kazanır; kaçırmak, yanlış bulmaktan iyidir. Olumsuzluk kelimenin içinde ("sevmiyorum", "umutsuz") ya da arkasında ("mutlu değilim", "umudum yok").
- **Gizli Kiril harfleri:** bazı kayıtlarda Latin "a" yerine Kiril "а" var; `restoreLatin` düzeltir.
- **Ölçüm:** `LYRICS_CACHE_DIR=… pnpm vitest run --config scripts/calibration/vitest.config.ts turkish --reporter=verbose --silent=false` (yalnız tek kelimeler ve sayılar). Önbellekteki 57 Türkçe kaydın hepsi tanındı, çoğunda satırların %50–80'inde kavram var. Yeni kelime eklerken eşleşen kelime listesi gözle kontrol edilir.
- **Fontlar:** küçük ve büyük harfle 37 / 49 yazı sistemi Türkçe şarkıda açık.
- **Doğrulanmadı / ayar bekleyen:** gerçek şarkı ve WKWebView; "kan / dert" sık geçen rap'te `pain` motifi ağır basabilir; mecaz ("yandım", "öldüm") düz anlamıyla okunur.

### İsim, ikon ve paylaşılan kurulum dosyası (11 Ara 2026)
- **Ad: Versecut** (`APP_NAME`, `productName`). Kimlik `com.emir.sarkigorsel` aynı kaldı; ayarlar, söz önbelleği ve log'lar bu adla saklanır. Klipler artık `~/Movies/Versecut`.
- **İkon:** `src-tauri/icons/versecut.svg` (kesilmiş V); değişince PNG'ye çevrilip `npx tauri icon <png>`.
- **Kurulum dosyası:** `pnpm tauri build --bundles app,dmg` → `release/Versecut-<sürüm>.dmg` (git'e girmez). `signingIdentity: "-"` şart: yoksa paket mühürsüz kalır ve indirende "hasarlı" uyarısı çıkabilir. Yalnız Apple Silicon; notarization yok, ilk açılışta "Yine de Aç" gerekir.
- **Doğrulanmadı:** internetten indirilmiş (karantinalı) kopya. Özellikle `/usr/bin/perl`'in paketteki MediaRemoteAdapter'ı yükleyip yükleyemediğine bakılacak. Ad için marka araştırması yapılmadı, yalnız web araması.

### Paket 9b — yalnız arka plan ve şarkısız arka plan (13 Ara 2026)
Kullanıcı: uygulama penceresiz, yalnız menü çubuğunda dursun; şarkı çalmıyorken de bizim arka planlardan biri dönsün ya da dursun.
- **Yalnız arka plan** (`shell.json` `startHidden`): pencere ve Dock simgesi yok, uygulama menü çubuğunda yaşar. Açınca duvar kâğıdını ve `always` çalışma modunu da açar; duvar kâğıdı kapanınca ya da çalışma modu değişince kendiliğinden kapanır (`apply_patch`, testli). Açılışta `shell.json` uygulama kurulmadan okunur (`early_path`, kimlik `com.emir.sarkigorsel`) ve uygulama `SARKI_START=background` gibi başlar. Menü çubuğundan açılınca pencere hemen gizlenir; Ayarlar'dan açılınca pencere kapatılınca devreye girer.
- **Girişte başlat:** SMAppService (macOS 13+, `desktop.m` `sg_login_item_get/set`, ServiceManagement zayıf bağlı); durum dosyada değil sistemde (`on | off | approval | unsupported`). Komut `login_item_set`.
- **Şarkı çalmıyorken** (`idle`: `animate` varsayılan / `still` / `off` = eski davranış, kendi duvar kâğıdına söner): masaüstündeyken şarkı yoksa ya da şarkı `DESKTOP.idleAfterPauseSec` (8 sn) duraklatıldıysa boştaki resim gelir (`renderMode.ts` `idleWanted`). Yeni render modu `idle` = 30 fps (`idleFps`); örtülünce `low`, tam ekranda / kilitte `stop` aynen. `still` modunda giriş anında 75 kare çizilir (sahne/look/renk geçişi bitsin), sonra döngü park eder. Boştayken ses yakalama 10 sn sonra bırakılır; şarkı gelince geri alınır.
- **Boştaki resim** (`src/shell/idle.ts`, `main.ts`): bir paketin sahnesi + look'u + renkleri (`idlePack`, menü çubuğunda ve Ayarlar'da seçilir). Otomatik: kullanıcının şarkı paketi tek görünümse o, değilse `IDLE_AUTO` (9 sakin paket) her gün sırayla. Plan yok (söz, süs yok), kendi saati, sakin mod; katmanlara kendi `TrackContext`'i (`idle: true`) gider: renkler paketten, arka plan `IDLE_TARGET` (nakarata yakın: önizleme resmine benzer). Şarkı değişimi boştayken katmanlara gitmez; boştaki resim bitince şarkının track'i ve planı geri verilir. Log'da `idle` kaydı.
- **Debug:** `&idle=<paket>|auto|still` (tarayıcıda da, şarkı çalmıyorken), `&desk=idle`, `SARKI_SHELL="wallpaper,always,hidden,idle=still"`.
- **Doğrulanmadı:** gerçek masaüstünde (yalnız headless tarayıcıda görüldü); SMAppService ad-hoc imzalı pakette; boştaki resmin CPU maliyeti; duraklatıp 8 sn sonra boştaki resme geçiş ve şarkıya dönüş ekranda.

### Paket 19 — Windows sürümü ve evrensel Mac (13 Ara 2026)
Kullanıcı: Windows'a ve Intel Mac'lere de çıksın; Windows makinesi yok, bir arkadaşı en son deneyecek. §7'deki "Windows sürümü yok" kararının yerine geçer.
- **Derleme bu Mac'te:** `cargo-xwin` (Microsoft SDK'sı `~/Library/Caches/cargo-xwin`, lisansı kullanıcı kabul etti) + Homebrew `llvm`, `lld`, `nsis`. PATH'e `/opt/homebrew/opt/llvm/bin:/opt/homebrew/opt/lld/bin`. Kontrol: `cargo xwin check --target x86_64-pc-windows-msvc`; paket: `LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 pnpm tauri build --runner cargo-xwin --target x86_64-pc-windows-msvc` (dil ayarı yoksa makensis `bad_alloc` ile çöker) → NSIS `Versecut_<sürüm>_x64-setup.exe` (`tauri.windows.conf.json`: yalnız nsis, kullanıcı kurulumu, WebView2 önyükleyicisi, mac kaynakları yok). İmzasız: SmartScreen "Ek bilgi → Yine de çalıştır".
- **Evrensel Mac:** `pnpm tauri build --target universal-apple-darwin --bundles app,dmg` (Intel + Apple Silicon tek dmg; mediaremote çerçevesi zaten evrensel). Intel'de sistem sesi macOS 14.2 ister. Rosetta altında öz-denetimden geçti (fontlar, emoji, sözler, çalan şarkı). Dağıtım dosyaları: `release/Versecut-0.1.0-mac.dmg` (evrensel), `release/Versecut-0.1.0-windows-setup.exe`.
- **Windows modülleri** (Mac kodu `cfg` ile ayrı, davranışı değişmedi):
  - Çalan şarkı `now_playing_win.rs`: GSMTC (Windows medya kontrolleri), 250 ms yoklama, kapak base64; uygulama kimliği Mac bundle id'sine çevrilir (`bundle_for_app`), players.ts aynen çalışır. Kumanda (klip kaydı) GSMTC ile.
  - Ses `audio_win.rs`: varsayılan çıkışın WASAPI loopback'i (izin yok, hep `granted`, hedef `global`); çıkış aygıtı değişince yeniden kurulur; aynı Hub / klip kaydedicisi.
  - Masaüstü `desktop_win.rs`: ana pencerenin kendisi ikonların arkasına (Progman/WorkerW, 24H2 dahil) yerleştirilir, açılınca eski yerine döner. Pencere tepsiye kapatılınca ya da arka plan açıkken küçültülünce (küçültme = tepsiye kapatma); tepsi simgesine sol tık pencereyi açar. Yerleşim parent koordinatına çevrilir, gerçek çerçeve ölçülüp düzeltilir (ilk denemede resim ekranın bir kısmını kaplıyordu), her saniye kontrol edilir; ayrılınca duvar kâğıdı yeniden uygulanır ve masaüstü yeniden çizilir (yoksa siyah dikdörtgen kalıyordu). Kayıt: `test-logs/desktop-win.log`. Örtülme ızgarası, tam ekran (`SHQueryUserNotificationState`), kilit (`OpenInputDesktop`). Solma yok. Windows'ta duvar kâğıdı açılınca çalışma modu "Hep"e geçer.
  - Klip `clip_win.rs`: Media Foundation sink writer, H.264 olduğu gibi (avcc → Annex B), AAC 192 kb/s (Windows kodlayıcısının üst sınırı). Kayıt `Videolar\Versecut`, "Dosya Gezgini'nde göster".
  - Kabuk: menü çubuğu yok (kısayollar sayfada, Ctrl), Windows başlık çubuğu (sayfa sürükleme şeridi kapalı), uyanık tutma `SetThreadExecutionState`, girişte başlat `HKCU\…\Run`, ayarlar `%APPDATA%\com.emir.sarkigorsel`.
- **Arayüz:** `src/core/platform.ts` — Windows'ta ⌘/⌥ → Ctrl+/Alt+, Finder/menü çubuğu/Mac/macOS sözcükleri tek yerde çevrilir (`platformText`, i18n `translate` içinde); kısayollar Ctrl ile (`matchShortcut`); ses yakalama `http://audiotap.localhost`; BlackHole rehberi gizli.
- **Doğrulanmadı (Windows makinesi yok):** hiçbir Windows parçası çalıştırılmadı; yalnız derlendi ve birim testleri yazıldı. En riskli: masaüstü yerleşimi (WebView2 çocuk pencerede çiziyor mu), GSMTC'de Spotify konum doğruluğu, WebView2'de WebCodecs H.264, loopback gecikmesi (telafi edilmedi). Exe sistem `mfplat.dll`'ine bağlı: Windows "N" sürümlerinde Media Feature Pack yoksa açılmaz.

### Paket 20 — tam kelime senkronu (22 Ara 2026)
Kullanıcı: kelimeler satır içinde kaçıyor, uzatmaların başı da sonu da tutmuyor.
- **Yöntem:** bilinen sözler çalan sese CTC ile hizalanır (`mrfakename/w2v-bert-2.0-music-lyrics-ctc`, MIT; Core ML, 8 bit, 518 MB). Kelime başı = ilk harf, kelime sonu = sesin (voicing) bittiği yer. LLM değil, sözleri üretmez; ses ve özellikler saklanmaz.
- **Kod:** `src/core/align/` (`measure.ts` hizalama ve `MEASURE`, `compose.ts` zamanları birleştirme, `WordAligner.ts` zamanlayıcı ve `ALIGNER`), `src-tauri/src/align.rs` + `native/aligner.m`. Ses `clip.rs` kaydedicisinden gelir; model açıkken kaydedici de açıktır.
- **Akış:** her 10 sn'de 14 sn'lik parça. İlk dinleyişte kayma düzelir, ölçülmüş satır tekrar gelirse ritmini alır, satır zamanlı sözde kelimeler şarkının ölçülen söyleyiş hızıyla dağılır (`sungPace`). Ekrandaki satıra dokunulmaz (`applyTimes`). Ölçülen kelimeler (`LyricWord.measured`) vuruşa quantize edilmez; AutoSync durur.
- **Bellek:** şarkı başına yalnız zamanlar (`words:` anahtarı), en çok 50 MB, en uzun süredir çalınmayan silinir. %90'ı ölçülmüş şarkıda yalnız kayma denetlenir.
- **Kurulum:** isteğe bağlı indirme, Ayarlar → Sözler. Yalnız Apple Silicon + macOS 14.2. İlk hazırlık ~30 sn, sonraki açılış ~3 sn. Neural Engine derleyicisi bu modeli 8 dakikada bitiremedi; GPU'da çalışır (parça başına ~0.1 sn).
- **Ölçülen** (JamendoLyrics, elle zamanlı; söz kaydı 0.4 sn kayık ve gürültülü taklit edildi): 78 şarkı, 4 dil, 11 tür: kelime başı ≤0.1 sn %90, ≤0.2 sn %97. Canlı benzetim (25 şarkı, ≤0.2 sn): ikinci dinleyiş %94–96; ilk dinleyiş satır zamanlıda %48, kelime zamanlıda %64. Uzatma sonu ≤0.3 sn %72. Ekran 60 fps kaldı (headless Chromium).
- **Araçlar:** `JAM_DIR=… pnpm vitest run --config scripts/calibration/vitest.config.ts aligneval --reporter=verbose --silent=false`; `cargo test --lib align:: -- --ignored`. Debug `&align=off`, `SARKI_ALIGN_MODEL`, `SARKI_ALIGN_UNITS`.
- **Bilinen sınır:** ilk dinleyişte henüz söylenmemiş satır duyulamaz.
- **Doğrulanmadı:** Spotify; Türkçe için sayısal ölçüm yok (kullanıcı 22 Ara 2026'da Apple Music'te iki şarkıda, biri Türkçe, ikinci dinleyişin oturduğunu onayladı); WKWebView'da kare akışı; Ayarlar satırı ekranda; Windows yok. Model 23 Ara 2026'da ayrı `word-sync-model-v1` sürümü olarak yayınlandı (asla "latest" yapılmaz: indirme bağlantıları `releases/latest` kullanır).

### Uzatma türleri v3 — kısa ve uzun (22 Ara 2026, kullanıcı isteği)
- **İki ayrı havuz** (`heldVariants.ts`, sınır `HELD_SHORT_SEC` 1.15 sn). Kısa: `swell`, `snap` (harfler açılıp toplanır), `hop` (ünlü zıplar), `lean` (harfler sırayla yatar), `gleam` (yalnız ışık geçer). Uzun: `track`, `multiply`, `swell`, `wave`, `push`, `arc` (kelime yay olur), `climb` (harfler basamak çıkar), `drift` (ağırlıksız süzülme), `pour` (kontur mürekkeple dolar; yalnız uzatma baştan biliniyorsa).
- Zayıf uzatma: kısa `gleam`, uzun `track`. Seçim enerji × stil kiti × son 3 uzatmanın cezası. Yazılı uzatma ("sooo") her zaman `multiply`.
- Elenen: ünlünün kendi ekseninde dönmesi (ince harf kayboluyor). `multiply` toplanırken kopyalar üst üste binmeden söner.
- **Türkçe düzeltme** (`stretchVowel`): ı, ö, ü ve aksanlı ünlüler tanınır; İngilizcedeki sessiz e kuralı Türkçe kelimede uygulanmaz.
- **Doğrulanmadı:** gerçek şarkıda oynarken his; ince yazılarda `pour` az belli olur.

### Paket 21 — şarkının nesnesi, çekim mantığı, final posteri (22 Ara 2026, kullanıcı isteği)
Kullanıcı: yazı sahneyle etkileşsin, kamera her satırda aynı süzülmesin, şarkıya özel gelişen tek bir nesne olsun, emojiler palette kalsın, "şaşırt beni". Sözsüz yerde gelip giden kelimeler "çok sıradan" bulundu ve kaldırıldı.
- **Şarkının nesnesi** (`src/layers/sculpture/`, v2): ilk sürüm (şişirilmiş emoji, dilim dilim kurulan) kullanıcı tarafından "kesik, kopuk, kalitesiz" bulundu ve atıldı.
  - 26 nesne elle, mesafe alanı olarak modellendi (`models.ts`; elmas ve ayna topu faset, `solid.ts`). Worker'da ağa çevrilir (surface nets + yüzeye oturtma, normal ve gölge alandan), yani pürüzsüz ve kapalı (testli: açık kenar yok).
  - Işık formülle kurulan bir fotoğraf stüdyosu (`mesh.ts`): softbox, iki şerit ışık, ufuk. Malzeme kitten: porselen / sedef / krom / şeker plastik; ince şekillere krom verilmez.
  - Kavram → nesne tablosu `plan.ts` `OBJECTS`; karşılığı yoksa ailenin kendi formu. Yanlış anlam verecek eşleme yapılmaz ("pain" hap değil kalptir).
  - **Kurallar (kullanıcı, 22 Ara 2026):** satırlarla gelip gitmez ("tak tak" kötüydü), ama sürekli de durmaz (göze batar). Birkaç sahnesi vardır (`castWindows`): ilk nakarat, sonra iki nakarattan biri, bridge, son nakarat; her biri ≤ 24 sn, yumuşak giriş ve çıkış. Ayrıca sözsüz bölümler ve final.
  - Sahnesinde bölüm boyunca tek yerde durur, sözler üstünden geçer. Yazının altındayken gövdesi koyulaşır, yansımaları kısılır (`sculptureLook` `behind`, `u_gloss`); bu bütün sahne için aynıdır, kelimeyle açılıp kapanmaz. Kamerayla biraz kayar, her zaman bütün ve kadrajın içindedir (`placeAt`). Kahraman kelimenin önüne geçme kaldırıldı.
  - Şarkı boyunca kesilerek değil boyu ve ışığıyla büyür: open'da kenar ışığı, son nakaratta tam ışık. Rengi paletten ama temiz bir orta tona taşınır.
  - Kendi öznesi olan sahnelerde (`SUBJECT_SCENES`) çizilmez, orada eski amblem kalır.
- **Sözsüz bölüm = nesnenin solosu** (`solo.ts`): turn (bir tur döner), sweep (stüdyo kararır, tek ışık vuruşta üstünden geçer), flock (kadrajın içinde bütün kopyalar, dönme dalgası). Yakın plan yok: kırpılmış nesne kesik görünüyor. Art arda aynısı yok; giriş ve sakin modda yalnız turn. **Kelime anları otomatikte kapalı:** `WORD_MOMENTS_AUTO = false`, bölüm arası kelime kartı ve vuruş montajı yalnız debug ile. Açılış başlık kartı duruyor.
- **Final posteri** (`finale.ts`): son sözden sonra ≥ ~5 sn varsa nesne ortaya gelir ve şarkının bütün sözleri söylenme sırasıyla onun biçimine yazılır, altında ad + sanatçı. Kapanış kartının yerine geçer (`SceneLink.finale`). > 700 kelimede tekrar satırları atılır.
- **Çekimler** (`src/director/shots.ts`, `DirectorLine.shot`): satır başına geniş / orta / yakın + sert kesme payı (kamera diline göre; ballad az, hype çok, oner ve sakin hiç). Blok geniş açılır, aynı boy art arda gelmez; bazı geniş planlar kahraman kelimede yakına keser. Takip satırlarının bir kısmı kelimeden kelimeye keser. Yakın plan satırı asla kırpmaz.
- **Emojiler ve çıkartmalar** paletin üç mürekkebiyle basılır (`INK3`, `emojiInks`).
- **Kusur düzeltmeleri:** kelime çakışması (`layouts/separate.ts`, ölçülen mürekkeple son geçiş; yan ses satırı da kaçınır); title drop'ta büyük kelime artık şarkının adı; açılış sahnesi tür + sözden hemen seçilir, mood kilidinde ancak açıkça kötüyse değişir (`SCENE_KEEP`).
- **Debug:** `&sculpture=<kavram|nesne>|off`, `&sculptureFront=1`, `&solo=turn|sweep|flock`, `&shots=off`, `&finale=off`; `__vis.demo.setDuration(sn)`.
- **Doğrulanmadı / ayar bekleyen:** gerçek şarkı ve WKWebView'da oynarken his; 4K GPU maliyeti (nesne ≤160 bin üçgen, flock ×13); kesme sıklığı; açık kâğıtta nesne; dikey klip; çok kısa kapanışlı şarkılarda poster çıkmaz.

### Paket 22 — her enstrümanın tek işi, hikâyesi olan sahneler (22 Ara 2026, kullanıcı isteği)
- **Enstrümanlar** (`src/core/audio/parts.ts`, `frame.parts`): kick arka planı oynatır; trampet kesmeleri yapar (sahne kesmesi, nakarat punch'ı); bas ışıktır (seviye, bloom, neon); ses yalnız yazıyı oynatır. Trampetin hangi vuruşlarda olduğu dinlenerek öğrenilir. **Yeni tepki yazarken bu dağılıma uyulur;** `frame.beat.pulse` görüntüyü oynatmak için kullanılmaz. `d.beat` öyle sayılır ki çift sayılar trampettir.
- **Sahnenin hikâyesi** (`src/layers/background/story.ts`): `tide` (olay ne kadar büyük), `age` (şarkının neresi), `turn` (final), `hush` (bridge). 31 sahnenin hepsi bunu kendi diliyle anlatır (dosya başındaki "Story" satırı): yağmur başlar, sağanak olur, diner; mumlar çoğalır, söner. `MEANING`: söylenen kavram sahneyi kısa süre etkiler (yağmur, gece, ateş…).
- **Kelimeye cevap** (`wordHits.ts`, GLSL `wordGlow / wordHit / wordRings / wordWake`): söylenen kelime sahnenin lambası olur, son 3 kahraman kelime iz bırakır (halka, dalga, kıvılcım). Yazının arkası asla kararmaz.
- **Sade verse, dolu nakarat** (`PLAIN_VERSE`, `PlanBuilder.ts`): nakaratı olan şarkıda verse tek sakin yerleşim ve tek giriş kullanır (8 satırda bir yenilenir), kamera durur (uzatma ve harf harf satır hariç), punch yok, geçiş az, süs az, yakın plan yok. Nakaratsız şarkı ve "bold" hareket ayarı eski çeşitlilikte.
- **Tekrar eden satır** (`PlanLine.recall`, `recallScale`): her bölümde aynı yerleşim, giriş ve kadrajla döner; 0.86'dan 1.12'ye büyür (kırpılmaz). Her satırın `groupId`'si vardır; tekrar için `recall`'a bakılır.
- **Ortak ışık** (`SceneLink.light`): kaynak sahnenin kendi ışığı (`SceneMeta.light`), nesne sahnedeyken nesnedir. Harflerin ışığa bakan kenarı parlar, çizimler ve emojiler ışığın renginden biraz alır (`litRoles.ts`), nesne ana ışığını sahneden alır. Sağanakta harflerin üstünde damla birikir. Kâğıtta kapalı.
- **Düzeltilenler:** dither'da yalnız kahraman kelime piksellenir (ince yazı parçalanıyordu); flaşın gri perdesi yarıya indi; `light` halesi kısıldı.
- **Doğrulanmadı / ayar bekleyen:** oynatırken his, WKWebView ve gerçek ses (kick / trampet ayrımı yalnız sentetik testte); 4K GPU maliyeti; ortak ışığın gücü; ses izni yokken davulu ızgara çalar.

### Sıradaki işler (kullanıcı onayı, 10 Ara 2026)
Senkron işi bittikten sonra bu sırayla:
1. **Masaüstü arka planı:** şarkı çalınca edit masaüstü ikonlarının arkasında döner. Üstü kapalıyken düşük fps/çözünürlük, tam ekran uygulamada durur, varsayılan sakin.
2. **Menü çubuğu:** paket seçimi, duvar kağıdı aç/kapa ve çalışma modu (yalnız uygulama açıkken / tamamen durdur / şimdi çalış).
3. **Klip dışa aktarma:** şarkının istenen kısmı kolayca seçilir, müziğin sesiyle birlikte, dikey ya da yatay. Ayarlar özenle tasarlanacak.
4. **Parti / büyük ekran modu:** AirPlay/HDMI ile TV ya da ikinci ekran; köşede sıradaki şarkı ve kapak.
5. **Paket paylaşımı:** dosya ya da kısa kodla dışa/içe aktarma.
6. **Özelleştir ekranı anlaşılır olsun:** her seçeneğin ne işe yaradığı açıkça görünsün.

## 7. Şimdilik yapılmayacaklar
- LLM / AI görüntü üretimi (StreamDiffusion vb.)
- ~~Türkçe kök eşleştirme ve Türkçe kavram sözlüğü~~ (Paket 18'de yapıldı)
- Linux sürümü (Windows: Paket 19)
- ~~Spotify entegrasyonu~~ (kullanıcı kararı 9 Ara 2026: process tap ile birlikte yapılıyor, Paket 7)

## 8. Model dağılımı (Opus 5.5 / Fable 5.2)

**Güncel (kullanıcı, 11 Ara 2026):** token tasarrufu için bütün alt agent'lar **Opus 5.5** ile açılır; Fable yalnız kullanıcı isterse.

Genel kural: işe **Opus 5.5** ile başla. **Fable 5.2** zor, belirsiz, uzun soluklu işler için; token fiyatı Opus'un iki katı, bu yüzden gerektiğinde kullan.

**Fable 5.2 ile yapılacaklar**
- Mac entegrasyonu: mediaremote-adapter → Rust sidecar → Tauri; ileride Core Audio process tap.
- Canlı ses analizi: çalarken BPM ve beat grid tahmini, kelimeleri vuruşa quantize etme, LRC zamanını Apple Music konumuyla senkron tutma.
- İlk mimari kurulum: Director, PlanBuilder ve katmanlar arası arayüzler.
- Ağır shader işleri: GPU curl-noise parçacık sistemi, karmaşık arka plan sahneleri.
- Aşama 1 gibi uzun, tek oturumda bitecek otonom işler.

**Opus 5.5 ile yapılacaklar**
- Hareket kütüphanesi: giriş/çıkış animasyonları, geçişler, yerleşimler, kamera hareketleri, look'lar (hepsi `docs/` içinde tarif edili).
- Kavram sözlüğü JSON'u, emoji eşleştirmeleri, Rough.js çizim hattı.
- LRCLIB istemcisi, debug paneli, font kilitleme (cmap) kontrolü.
- İnce ayarlar ve küçük düzeltmeler ("zoom punch daha sert", "geçiş yavaş").
- Ana oturum: planlama, kararlar, CLAUDE.md'yi güncel tutma, alt agent'ların işini gözden geçirme.

**Kural:** Bir iş Opus ile 2–3 denemede çözülmezse ya da aynı hatada dönüp duruyorsa o işi Fable'a devret.

**Kurulum (Claude Code bunu kendisi yapsın):** `.claude/agents/` altında şu iki alt agent'ı oluştur:
- `platform-audio.md` → `model: opus` (11 Ara 2026'ya kadar fable). Görev alanı: `src-tauri/`, `src/core/` (now playing, ses yakalama, AudioEngine, zamanlama), `src/director/`, ağır shader'lar.
- `visual-library.md` → `model: opus`. Görev alanı: `src/layers/` (text, camera, postfx, decor, basit arka plan sahneleri), `src/data/concepts.en.json`, debug paneli UI.

Ana oturumun modeli `/model` ile seçilir; ana oturum Opus 5.5'te kalsın ve işleri bu iki agent'a dağıtsın.

## 9. İleride
- Core Audio process tap'e geçiş (BlackHole gereksinimini kaldırmak için)
- Now playing modülünü S12 adaptif EQ uygulamasıyla paylaşmak
