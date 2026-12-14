# Genişletme paketi — görsel dünya (araştırma, 10 Ara 2026)

Kapsam: yeni arka plan sahneleri, look'lar, fontlar + yazı sistemleri, el çizimi / süs türleri, emoji ve varlık genişletmesi, palet / doku fikirleri.
Durum: **yalnız araştırma ve öneri.** Kod değişmedi, hiçbir dosya indirilmedi. İndirme listesi (§7) kullanıcı onayı bekliyor.

Ölçüt (kullanıcı kuralı): her öğe adı bilinen, işinin ehli bir kaynağa dayanır; preset/şablon edit görünümü taşıyan her şey elendi. Sıralama **etkiye göre** (izleyicinin "bu şarkı için yapılmış" hissine en çok katkı yapan önce).

Mevcut katalog (kodda doğrulandı): 14 sahne (`src/layers/background/scenes/index.ts`), 8 look (neutral + 7; `src/layers/postfx/looks.ts`), 23 yüz / 21 yazı sistemi (`src/data/fonts.json`), 18 doodle + 6 kalem (`src/layers/decor/doodles.ts`), 158 kavram (`src/data/concepts.en.json`), 133 Noto Lottie (`public/emoji/noto`, ~10 MB).

---

## 0. "motive" ne demek? (bulgu)

**Sonuç (güven: orta-yüksek): kullanıcı büyük olasılıkla "motif"i kastediyor** — yani bir şarkı/dönem boyunca tekrar eden tek bir görsel işaret (Yeezus'un kırmızı bandı, TLOP'un tekrarlanan başlığı, Virgil Abloh'un tırnak işaretleri, Donda'nın siyah kare + tek ışığı). Gerekçe:
- Türkçede "motif" kelimesi aynı anlamda kullanılıyor ve CLAUDE.md'de zaten "motif kavramlar / motif nesneleri" diye geçiyor; İngilizcede "motive" sanat bağlamında "motif"in eş anlamlısı.
- Ye/Kanye çevresinde "Motive" adlı bir stüdyo, tasarımcı, font ya da proje bulunamadı ([arama: madegooddesigns](https://madegooddesigns.com/kanye-west-font/), [Fonts In Use — Kanye West](https://fontsinuse.com/designers/11931/kanye-west)). "Motive" adlı bir lyric-edit stili / yazılımı da bulunamadı.
- Daha zayıf alternatifler: Ariana Grande & Doja Cat'in "motive" şarkısı (2020) — bir referans dünyası değil; "motion" yazım hatası — mümkün ama bağlam (Ye'nin görsel dünyası) "motif"e daha iyi oturuyor.

**Tasarıma yansıması:** Ye dönemlerinin ortak dersi şu: *her albüm tek bir indirgenmiş işaret seçer ve onu acımasızca tekrarlar.* Bizde bunun karşılığı zaten var olan **amblem** (Paket 1A) ve **nakarat imzası** (1B). Bu belgedeki Ye kaynaklı öğeler bu yüzden "yeni bir şey daha" değil, **amblemin dönem dili**: bant (`tape-minimal`), tekrar listesi (`title-list`), tırnaklı etiket (`quote-label`), tek ışık (`void-light`). Öneri: `emblem.ts`'e "motif dili" alanı (draw | tape | quote | list | light) eklensin; şarkı başına biri seçilsin.

---

## 1. En iyi 15 seçim (etki sırasıyla)

| # | Öğe | Tür | Neden önce |
|---|---|---|---|
| 1 | `void-light` | sahne | Donda dili: siyah boşluk + tek ışık. Bugün hiçbir sahnemiz "neredeyse boş" değil; dramatik balad/gospel/rap için en büyük fark. |
| 2 | `tape-minimal` + `tape-strip` doodle | sahne + süs | Yeezus (Abloh/Perez) radikal minimalizmi; kapaktan tek accent ile bant. Ucuz, çok tanınır, her türde yakışır. |
| 3 | Değişken genişlik sistemi (`Anybody`, `Mona Sans`, `Archivo` var) | font | Genişlik ekseni → yeni "nefes alan" girişler (`width-breathe`, `squeeze-in`). Edit hissinin en çok eksik olduğu yer. |
| 4 | `pulsar-ridges` | sahne | Saville/Unknown Pleasures, ama **gerçek spektrum geçmişiyle** çizilir: müziğin kendisi görünür. |
| 5 | Kalem dokuları (marker / chalk / crayon / charcoal / spray) | süs | Mevcut 18 doodle × 6 doku = görünüşte 100+ farklı el; yeni varlık yok. |
| 6 | `charcoal-palimpsest` | sahne | Kentridge'in silinip iz bırakan kömür çizimi: amblem/kavram ikonları arka planda çizilip silinir. Folk/singer-songwriter için eşsiz. |
| 7 | `vultures-gothic` + `pixel-gothic` sistemleri | font | Grenze Gotisch / Jacquard 24: Vultures ve "rage" rap dili; elimizde tek blackletter (Pirata One) var. |
| 8 | `title-list` | sahne | TLOP (Peter De Potter): şarkı adı + sanatçı, Arial-benzeri (Arimo) kalın sol hizalı liste; tek kare kapak. |
| 9 | `gumus` look (silver gelatin) | look | Vultures/Donda siyah-beyaz fotoğraf dili; bugün renksiz look'umuz yok. |
| 10 | `redaction` doodle + Redacted Script | süs + font | secret/lie/sorry kavramları için sansür bandı (Jenny Holzer'ın Redaction Paintings'i). |
| 11 | `ink-water` | sahne | Peter Parks'ın *The Fountain* makro kimyasal "uzay"ı; rüya/uzay/su motifleri için nebula'dan çok daha zanaatli. |
| 12 | `musica-viva` | sahne | Müller-Brockmann'ın Tonhalle afişleri: ritim = kompozisyon; vuruş ızgarası doğrudan geometriye. |
| 13 | `xerox` look | look | David Carson / zine fotokopisi: eşik + toner + nesil kaybı. Raw ailesinin eksik "baskı" hali. |
| 14 | `glacier` | sahne | Stanley Donwood'un Kid A buzulları; soğuk/elektronik/alternatif için. |
| 15 | Noto animasyonlu emoji +50 ve OpenMoji çizgi seti | varlık | 24 kavramın emojisi yok, `spin`inki animasyonsuz; OpenMoji siyah çizgi SVG'leri Rough.js hattına birebir uyar. |

---

## 2. Yeni arka plan sahneleri (13)

Hepsi mevcut sözleşmeye uyar: 4 katman (taban shader → parçacık → motif → sis), palet rolleri kapaktan (deep/mid/accent/glow/text/hero), `u_textBox` keep-out (`textKeepOut`, `pushOutOfText`), grafik sahneler **sert keser** (`SceneMeta.cut`), atmosfer sahneleri süzülür, flash yönetici kuralları (≤ 3/sn). Maliyet tahmini M5 Pro'da 4K referansıyla (mevcut sahneler ~1–3 ms).

### 2.1 `void-light` — Tek ışık (cinematic, dreamy)
- **Ne görülür:** neredeyse tam siyah zemin (deep'in %20'si), üstten inen tek hacimsel ışık sütunu, zeminde yumuşak elips; ışığın içinde yavaş toz. Yazı ışığın içinde ya da hemen yanında durur. Peak/payoff'ta sütun bir kez genişler (antisipasyonda daralır), başka hiçbir şey olmaz.
- **Usta referans:** Donda dinleme etkinlikleri (Mercedes-Benz Stadyumu, 2021): devasa boş stadyumda beyaz giysili tek figür ve tek ışık — sahne tasarımı minimalizmin uç örneği ([Donda, Wikipedia](https://en.wikipedia.org/wiki/Donda)). Sinemada karşılığı Roger Deakins'in tek kaynak ışığı. Zanaat, *çıkarılan* her şeydedir: renk yok, süs yok, tek kaynak.
- **Ne zaman:** cinematic/dreamy kit; gospel, soul, rap balad, karanlık ama yüksek valansa yakın olmayan; enerji 0.15–0.55; motifler `god`, `angel`, `light`, `alone`, `death`, `prayer`→(yeni kavram önerisi değil; `god` yeter). Açık kâğıtta yok.
- **Uygulama:** taban shader = ışık konisi SDF'i + `exp(-d²)` hacim, ışık rengi `glow` (kroma ×0.3), zemin `deep`. Parçacık: mevcut `ParticleField` toz, yalnız koni içinde (maskeli). Keep-out: ışık sütunu yazı kutusuna **hizalanır** (kutunun x merkezi; bölüm kesmesinde değişir), kutunun içinde parlaklık sınırlanır (`capL`). Maliyet ~0.6 ms (RT 0.35).
- **Yenilik:** katalogda boşluğu (negatif alanı) asıl malzeme yapan sahne yok. glow-lines çizgi, starfield yıldız doludur.

### 2.2 `tape-minimal` — Bant (raw, editorial)
- **Ne görülür:** düz, sakin zemin (kapağın mid/deep'i ya da kâğıtta kâğıt), kenarda asimetrik duran **tek bir yapışkan bant şeridi**: yırtık uçlar, hafif saydamlık, lif dokusu, ince parlama bandı (şeffaf CD kutusu yansıması). Build'de ikinci şerit, peak'te üçüncü; asla dörtten fazla değil. Şeritler vuruşta değil **bölüm kesmesinde** sert biçimde yer değiştirir.
- **Usta referans:** Yeezus kapağı — Virgil Abloh ve Joe Perez, şeffaf CD kutusu + tek kırmızı bant; Abloh bunu fiziksel CD'nin "açık tabutu" diye tarif etti; Dieter Rams'tan esinli radikal minimalizm ([Complex](https://www.complex.com/style/virgil-abloh-album-covers), [XXL](https://www.xxlmag.com/kanye-west-virgil-abloh-yeezus-cover/), [Highsnobiety](https://www.highsnobiety.com/p/kanye-west-yeezus-artwork-controversy)).
- **Ne zaman:** raw/editorial; hip-hop, alternatif, elektronik, minimal pop; her enerji (bant sayısı arc'tan gelir); motifler `break`, `pain`, `secret`, `money`.
- **Uygulama:** bant = döndürülmüş kutu SDF + uçlarda `fbm` yırtık + saydamlık 0.75 + fiber gürültü (p'ye çivili, kamera hareketinde yüzmez). Renk = palet **accent**; kapak renksizse açık gri/krem kâğıt bant (renk uydurulmaz). Keep-out: `pushOutOfText` ile kutudan itilir; şerit ekran kenarına taşabilir (Abloh kompozisyonu). Kâğıt modunda `paperNative`. Maliyet ~0.3 ms.
- **Yenilik:** cut-paper Saul Bass'ın çok şekilli kompozisyonu; burada tek nesne + boşluk. Aynı bant `tape-strip` doodle olarak yazıya da yapışabilir (§5) — sahne ile süs aynı dili konuşur.

### 2.3 `pulsar-ridges` — Sırt çizgileri (editorial, raw, cinematic)
- **Ne görülür:** üst üste dizilmiş 40–80 yatay çizgi; her biri bir **geçmiş spektrum anı** (en alttaki şimdi, yukarı doğru geçmiş). Öndeki sırt arkadakini örter (doldurulmuş siluet). Yazı kutusunun altında çizgiler düzleşir.
- **Usta referans:** Peter Saville, Joy Division *Unknown Pleasures* (1979); kaynak grafik Harold Craft'ın CP 1919 pulsar çizimi. Saville'in zanaati veriyi süssüz bırakmasıdır. Bizim farkımız: çizgiler şarkının gerçek FFT geçmişinden gelir, yani "şablon Unknown Pleasures" değil, o şarkının sesinin portresi.
- **Ne zaman:** post-punk, alternatif, indie, elektronik, karanlık/nötr valans, orta enerji; kit editorial/raw/cinematic. Nakaratsız şarkılarda da anlamlı.
- **Uygulama:** AudioEngine FFT'si 64 bantlık log-ölçekli, 8 Hz'de bir satıra yazılan 64×80 HalfFloat ring texture (`u_tex`); shader her pikselde yukarıdan aşağı sırtları gezip ilk örteni bulur (≤ 80 adım; RT 0.5 → ~1.2 ms). Çizgi `text`/`mid` mürekkep, zemin `deep`; kâğıtta siyah çizgi beyaz zemin. Seek: ring sıfırlanır, eski satırlar sönükten dolar. Keep-out: `textKeepOut` genliği 0'a çeker.
- **Yenilik:** op-art periyodik desendir; bu veridir. Mevcut sahnelerin hiçbiri ses geçmişini göstermiyor.

### 2.4 `charcoal-palimpsest` — Kömür palimpsest (editorial, dreamy, raw)
- **Ne görülür:** kirli beyaz/gri kâğıt; satırın kavram ikonu (Tabler/OpenMoji → Rough.js) büyük, kömürle çizilir; sonraki satırda **silinir ama izi kalır**; şarkı ilerledikçe kâğıtta katman katman hayaletler birikir. Silgi izleri, parmak lekesi.
- **Usta referans:** William Kentridge, *Drawings for Projection* (1989–): tek kâğıt üzerinde çizip silerek animasyon, silinmiş izlerin bıraktığı "palimpsest" (hafızadan; sanat tarihi bilgisi).
- **Ne zaman:** folk, singer-songwriter, akustik, indie, hüzün/özlem/anı; enerji < 0.5; motifler `memory`, `home`, `goodbye`, `ghost`, `time`, `fade`.
- **Uygulama:** yarım çözünürlüklü **kalıcı** RT (birikim). Seek güvenliği için birikim saf değil → çözüm: bölüm başına en fazla 6 ikon; RT, plan + şarkı zamanından o ana kadarki ikonlar yeniden çizilerek kurulur (≤ 6 çizim, seek'te 1 kare). Kömür dokusu: strip UV boyunca `fbm` + kâğıt tanesi eşiği; silgi = alfa çarpanı 0.12'ye indirme + leke. Keep-out: ikon yazının karşı tarafına (`textBox.line`), silinmiş izler serbest. Maliyet ~0.8 ms + çizim anında 1–2 ms (yalnız satır değişiminde).
- **Yenilik:** riso/halftone baskıdır; bu **el ve zaman**dır. Süs katmanındaki Rough.js hattını arka plana taşır; yeni varlık gerektirmez.

### 2.5 `title-list` — Başlık listesi (editorial, raw)
- **Ne görülür:** düz renkli zemin (kapağın en doygun geniş alanı), sol üstte **sıralanmış satırlar**: şarkı adı tekrar tekrar, sanatçı, albüm; farklı boylarda, Arimo Bold, sıkı satır arası; köşede küçük kare kapak kesiti. Bölüm kesmesinde liste yeniden dizilir (satır sırası seed'le); asla kaymaz.
- **Usta referans:** *The Life of Pablo* kapağı, Peter De Potter (Raf Simons'ın uzun süreli ortağı): turuncu zemin, tekrar eden başlık listesi, küçük fotoğraf; Fonts In Use topluluğu yazının Arial olduğunu tespit ediyor ([Fonts In Use](https://fontsinuse.com/uses/11782/kanye-west-the-life-of-pablo-album-art), [The FADER](https://thefader.com/2016/02/11/who-is-peter-de-potter-the-artist-behind-kanye-wests-new-album-cover)). "Varsayılan font"u bilinçli seçmek post-internet tasarımın imzası oldu.
- **Ne zaman:** raw/editorial; hip-hop, alternatif, art-pop; pozitif-nötr valans; orta enerji. Başlık kartı açılışta görüldükten sonra liste bu kartın "devamı" gibi durur.
- **Uygulama:** type-wall'ın atlas altyapısı (Canvas2D → ImageBitmap, `prepareTexture` dilimli) yeniden kullanılır; kelimeler yalnız başlık/sanatçı/albüm. Yerleşim keep-out: liste bloğu `textBox.line`'ın karşı köşesine. Kapak kesiti `CoverStore` dokusundan. Sert kesme `SceneMeta.cut`. Maliyet ~0.2 ms.
- **Yenilik:** type-wall sözlerin kayan duvarıdır; bu durağan, kimlik odaklı bir **poster**.

### 2.6 `ink-water` — Mürekkep suda (dreamy, cinematic)
- **Ne görülür:** siyah sıvıda ağır ağır açılan mürekkep bulutları, ince ipliksi kıvrımlar, metalik zerreler; makro ölçek hissi (sığ alan derinliği).
- **Usta referans:** Darren Aronofsky'nin *The Fountain* (2006) uzay sahneleri CGI değil, Peter Parks'ın (Oxford Scientific Films) petri kabında kimyasal reaksiyonların makro çekimidir (hafızadan, bu oturumda kaynakla doğrulanmadı; ikincil referans *Under the Skin* (Glazer, 2013) siyah sıvı estetiği).
- **Ne zaman:** dreamy/cinematic; ambient, R&B, trip-hop, yavaş elektronik; motifler `water`, `dream`, `space`, `mind`, `tears`, `drink`, `smoke`. Enerji < 0.6.
- **Uygulama:** ping-pong RT'de boya advection (curl-noise hız alanı, analitik; Navier–Stokes yok), 0.35 ölçek; renk accent/glow, zemin deep. Seek: sahne zamanından deterministik olmadığı için **yalnız görünüş** seek'te yeniden tohumlanır (12 adım ön-ısıtma) — kabul edilebilir çünkü atmosfer sahnesi. Bas → enjeksiyon; vuruşta değil. Keep-out: hız alanı yazı kutusu çevresinde teğetsel (boya yazının etrafından akar). Maliyet ~1.5 ms (platform-audio / Fable işi: ağır shader).
- **Yenilik:** nebula fbm dumanı statik alandır; bu akış ve "gerçek malzeme" hissi.

### 2.7 `musica-viva` — Ritim kompozisyonu (editorial, kinetic)
- **Ne görülür:** katı bir ızgarada eşmerkezli yaylar ve çubuklar; boyları ve dönüşleri ölçünün vuruş deseninden gelir; her ölçüde bir eleman sert biçimde yer değiştirir. Renk: 2–3 düz mürekkep.
- **Usta referans:** Josef Müller-Brockmann, Zürih Tonhalle *musica viva* afişleri (1950'ler–60'lar): müziğin ritmi matematiksel geometriyle. Experimental Jetset'in Müller-Brockmann mirasını sürdüren müzik afişleri ikincil referans.
- **Ne zaman:** caz, klasik-crossover, minimal techno, math-rock, indie-electronic; nötr valans; editorial/kinetic kit; vuruş ızgarası kilitliyse güçlü.
- **Uygulama:** grafik sahne; eleman durumları = f(vuruş indeksi) (cut-paper gibi, birikim yok, seek güvenli). Yaylar analitik `aastep`. Keep-out: ızgara hücresi yazı kutusuyla kesişiyorsa boş bırakılır (sert, hücre bazlı — Swiss grid'in kendi mantığı). Maliyet ~0.3 ms.
- **Yenilik:** op-art yanılsamadır; bu **ölçünün haritası**. Cut-paper serbest şekil, bu ızgara.

### 2.8 `glacier` — Buzul (dreamy, cinematic)
- **Ne görülür:** katmanlı, sivri dağ/buz siluetleri, spatula ile sürülmüş boya izleri gibi yatay sıyırmalar, sert kırmızı-mavi gökyüzü, ince kar; yavaş paralaks.
- **Usta referans:** Stanley Donwood, Radiohead *Kid A* (2000) resimleri — kayıt sırasında stüdyoda müziğe tepki olarak boyandı; Kosova savaşına ait bir gazete fotoğrafından yola çıkan buzul manzaraları ([Rolling Stone](https://www.rollingstone.com/music/music-pictures/radiohead-kid-a-amnesiac-artwork-1252016/), [Creative Boom](https://www.creativeboom.com/work/stanley-donwood/)).
- **Ne zaman:** alternatif, art-rock, IDM, ambient; soğuk/melankolik; motifler `cold`, `mountain`, `alone`, `lost`, `fear`.
- **Uygulama:** 3–4 sırt katmanı (1D fbm siluetler), her katmanda yön-bulanık "palet bıçağı" dokusu (anizotropik gürültü), gök gradyanı palet deep→accent (kapakta kırmızı yoksa kırmızı uydurulmaz: en sıcak ton). Bas → kar yoğunluğu. Keep-out: sırt tepeleri yazı kutusunun altına iner. Maliyet ~0.7 ms.
- **Yenilik:** dither'ın kürü soğuk ama dijital; bu ressam eli ve manzara.

### 2.9 `word-map` — Kelime haritası (editorial, raw)
- **Ne görülür:** şehir haritası gibi bloklara bölünmüş düzlem; her blok düz bir palet renginde ve içinde tek bir söz kelimesi (büyük harf, sıkışık). Bölüm kesmesinde bloklar yeniden boyanır; kamera "harita"nın üstünde yavaş kayar.
- **Usta referans:** Donwood'un *Hail to the Thief* kapağı — Los Angeles'taki yol tabelalarından esinli, Paula Scher'in metin-harita resimlerine yaslanan kartografik kelime blokları ([NME](https://www.nme.com/blogs/nme-blogs/stanley-donwood-on-the-stories-behind-his-radiohead-album-covers-766325), Scher'in *Maps* serisi).
- **Ne zaman:** alternatif, politik/kentsel sözler, rap; motifler `city`, `road`, `places`, `drive`, `words`.
- **Uygulama:** Voronoi değil, "sokak" ızgarası (dönük dikdörtgen bölme, seed); kelime atlası type-wall'dan. Kahraman ve hook ×2. Keep-out: yazı kutusundaki bloklar zeminle aynı tona söner. Maliyet ~0.5 ms.
- **Yenilik:** type-wall kayan satırlardır; bu durağan, renk bloklu bir **harita**; aynı atlası paylaşır.

### 2.10 `datamatics` — Veri barkodu (neon, raw)
- **Ne görülür:** siyah-beyaz ince dikey çizgiler (barkod), yoğunluğu tiz/onset'ten; nakaratta yatay tarama bandı; tamamen monokrom, keskin.
- **Usta referans:** Ryoji Ikeda, *datamatics* / *test pattern* (2006–): ses ve veriyi piksel-kesin siyah-beyaz desene çevirir. type-wall'da Ikeda bir ikincil referanstı; burada asıl referans.
- **Ne zaman:** minimal techno, IDM, glitch, deconstructed club; yüksek enerji, nötr valans; neon/raw kit.
- **Uygulama:** 1D doku (spektrum → çizgi genişlikleri), p'ye çivili; **flash yönetici kritik**: çizgi değişimi bölgesel ve küçük alanlıdır, tüm ekran parlaklığı ≤ 0.1 değişir (göreli parlaklık sınırı aşılmaz); Sakin modda donar. Keep-out: yazı kutusunda çizgiler %25'e iner. Maliyet ~0.2 ms.
- **Yenilik:** katalogda saf monokrom, veri estetiği yok. Dikkat: epilepsi riski en yüksek sahne; `&calm` ve flash sınırı testleri şart.

### 2.11 `cel-sky` — Cel gökyüzü (kinetic, dreamy)
- **Ne görülür:** düz renk bantlarıyla posterize gök, kalın konturlu bulutlar (cel animasyon), yavaş kayan bulut katmanları, ara sıra parlak "sparkle" yıldızları.
- **Usta referans:** Takashi Murakami'nin *Graduation* (2007) kapak ve klip evreni (superflat: düz renk, kontur, paralaks yok); anime arka plan ressamlarının (Kazuo Oga, Ghibli) bulut çizim geleneği. Murakami'nin kendi gülen çiçek motifi **kullanılmaz** (sanatçının tescilli imzası; taklit olur) — yalnız superflat ilkesi.
- **Ne zaman:** pop, k-pop, hyperpop, iyimser rap; pozitif valans; kinetic/dreamy; motifler `sky`, `sun`, `fly`, `dream`, `young`.
- **Uygulama:** bulut = smooth-min diskler (`smin` zaten GLSL yardımcılarında) + `fwidth` kontur; gök 3–5 renkli posterize gradyan (palet rolleri). Vuruşta bulut "zıplaması" yok (metaball'dan ayrışsın), yalnız nakaratta sert kesmeyle palet değişimi. Keep-out: bulutlar kutudan itilir. Maliyet ~0.4 ms.
- **Yenilik:** "gökyüzü" bugün yalnız starfield (gece). Gündüz, çizgi-film gökyüzü yok.

### 2.12 `wrapped-shapes` — Monogram şekiller (kinetic)
- **Ne görülür:** 16×16 ızgaraya oturan büyük düz şekiller — kare, dikenli, yuvarlak — üst üste binip birbirine kilitlenir; her ölçüde bir şekil biçim değiştirir (morph, 3 kare ikişerli).
- **Usta referans:** Spotify Wrapped kimliği — Bruno Borges'in "kare, dikenli, yuvarlak" monogram sistemi, Hornet'in hareket tasarımı, Vucko'nun 2023 hareket sistemi ([It's Nice That 2022](https://itsnicethat.com/features/spotify-wrapped-campaign-identity-2022-graphic-design-301122), [Spotify Design — Making Moves](https://spotify.design/article/making-moves-designing-motion-for-2022-wrapped)).
- **Ne zaman:** pop, dans, k-pop, latin; yüksek enerji, pozitif valans; kinetic.
- **Uygulama:** her şekil iki SDF arasında `mix` (kare↔daire↔yıldız), konum ızgara hücresinden; renkler kapaktan 3 mürekkep. Keep-out: `pushOutOfText`. Maliyet ~0.3 ms.
- **Yenilik:** metaball organik ve vuruşta zıplar; bu geometrik, ızgaralı, morph'lu. Risk: marka taklidi gibi durmasın diye Spotify'ın renkleri/fontu kullanılmaz; yalnız ilke.

### 2.13 `color-code` — Renk kodu (editorial, neon)
- **Ne görülür:** dairesel ya da çizgisel düzende renk çipleri; şarkı adı bir **renk alfabesiyle** kodlanmış (her harf bir çip). Vuruşta sırayla bir çip parlar; nakaratta düzen yön değiştirir.
- **Usta referans:** Peter Saville, New Order *Power, Corruption & Lies* / *Blue Monday* (1983): albüm adını kodlayan renk çarkı (hafızadan; sanat tarihi bilgisi).
- **Ne zaman:** synth-pop, new wave, elektronik; editorial/neon.
- **Uygulama:** 26 harf → palet rollerinden türetilmiş 26 tonluk OKLab tekerlek (kapak tonları etrafında; renksiz kapakta gri skala — uydurma yok). Çipler analitik daireler. Keep-out: çip dizisi yazının karşı kenarında. Maliyet ~0.1 ms.
- **Yenilik:** sözsüz, şarkıya özel bir **şifre**; izleyen fark etmese de her şarkıda farklı görünür.

**Elenenler:** sıvı krom / Y2K metaball (trend, şablon riski), aurora (jenerik), Hipgnosis fotoğrafları (fotoğraf gerektirir, kodla taklit ucuz kalır), Murakami çiçek deseni (sanatçının imzası), David Carson katmanlı tip kolajı (sahne olarak type-wall ile çakışır → look olarak alındı: `xerox`).

**Seçim tablosu notu:** 13 yeni sahne ile toplam 27. `selectScene.ts` ızgara testi (her sahne bir yerde kazanır, hiçbiri %25'i aşmaz) korunmalı; `void-light`, `tape-minimal`, `title-list` dar nişte kalmalı (her şarkıda çıkarlarsa imza olmaktan çıkar). Öneri: Ye-kökenli üç sahne aynı şarkı-kit'inde birbirini dışlasın.

---

## 3. Yeni look'lar (6)

Kural aynı: ≤ 5 filtre, şarkı boyunca sabit, vuruşta yalnız şiddetler oynar, flash yönetici. Mevcut filtreler: bars, grain, grade, vignette, bloom, chromatic, glitch, scanlines, mist, leak, halftone, paper. Yeni filtre ihtiyacı belirtildi.

| id | Ad | Filtreler | Usta referans | Aile / kullanım | Yenilik |
|---|---|---|---|---|---|
| `gumus` | Gümüş | grade (mono, S-eğri), grain (gümüş tanesi, ışıkta az), **halation** (yeni: parlak kenarda kırmızımsı hale), vignette, bars (ops.) | Silver gelatin baskı; Vultures 1 ve Donda dönemi siyah-beyaz fotoğrafları; Anton Corbijn'in müzik portreleri | cinematic, raw; rap, post-punk, karanlık balad | Tek renksiz look. Kapak paleti yalnız ton (sepya/selen) olarak kalır. |
| `xerox` | Fotokopi | **threshold** (yeni: yumuşak eşik + toner gürültüsü), paper, misregister (mevcut kusur katmanı), grain (toner), vignette | David Carson (*Ray Gun*), punk zine'ler, Jamie Reid'in Sex Pistols kolajları | raw, editorial; punk, garage, hardcore, lo-fi rap | Nesil kaybı: kenar kirlenmesi şarkı boyunca değil bölüm başına artar (arc'la). |
| `bleach` | Ağartma atlatma | grade (desat %45, siyah ezik, yüksek kontrast), grain, vignette, bars | Darius Khondji, *Se7en* (ENR işlemi); Janusz Kamiński, *Saving Private Ryan* | cinematic, raw; metal, dark trap, sert rock | `sinema`dan farklı: renk değil gümüş tutma. film-grit sahnesiyle doğal eş. |
| `aerochrome` | Kızılötesi | grade (yeşil→magenta ton değişimi, OKLab ton döndürme yalnız yeşil aralığında), bloom (düşük), grain, vignette | Richard Mosse, *The Enclave* / *Infra* (Kodak Aerochrome) | dreamy, neon; psychedelic, shoegaze, dream-pop | Bitki/doğa tonlarını pembeye çevirir; kapak yeşilse dramatik, değilse hafif. Kâğıtta yok. |
| `kirlian` | Kirlian | **edge-corona** (yeni: yazının SDF'inden dışa titreşen ışık halkası, 12 fps), bloom, chromatic (düşük), grade | Gaspar Noé *Enter the Void* jeneriği — Tom Kan'ın tipografisi, Thorsten Fleisch'in Kirlian foto efektleri ([Art of the Title](https://www.artofthetitle.com/title/enter-the-void), [Eye](https://www.eyemagazine.com/opinion/article/a-soul-drifting-in-neon-limbo)) | neon; techno, rave, psychedelic, yüksek enerji | Hale yazının kendi şeklinden; malzeme sistemindeki neon'dan ayrı: titreşir ama **strobe değil** (≤ 0.05 L değişim). |
| `capraz` | Çapraz işlem | grade (C-41/E-6 çapraz eğri: sarı-yeşil ışık, mavi gölge, yüksek doygunluk), grain, vignette, leak | 90'lar müzik fotoğrafçılığı (Rankin, Wolfgang Tillmans'ın erken işleri) ve *Dazed & Confused* dergisi | kinetic, raw; britpop, indie, 90'lar hip-hop | Mevcut look'ların hiçbiri ton eğrisini kanal başına bükmüyor. |

**Elenenler:** "Instagram filtresi" tadındaki her şey (teal-orange preset, "vintage"), Technicolor 3-strip taklidi (şablon), "direct flash" (fotoğrafa özgü, yazı katmanında anlamsız).

---

## 4. Fontlar ve yazı sistemleri

### 4.1 Teknik uyarı — değişken fontlar
`troika-three-text` 0.54 (bizdeki sürüm) değişken font eksenlerini **desteklemiyor** (Typr ayrıştırıcı `fvar` okumuyor; `node_modules/troika-three-text/dist`'te `fvar` geçmiyor). Bu yüzden:
- Değişken dosyalar **derleme anında statik örneklere** bölünür (`fontTools.varLib.instancer`, `scripts/` altında bir betik; çıktı `public/fonts/`'a). Örnek: Anybody → wdth 50/75/100/150 × wght 900.
- **Eksen animasyonu** = aynı glyph'in iki örneği arasında crossfade + yerleşim genişliği interpolasyonu (yeni giriş: `width-breathe`, `squeeze-in`; uzatma türü olarak `stretch-width` — not: CLAUDE.md'deki "glyph'e scaleX yok" kuralı ihlal edilmez, çünkü bu **tasarımcının çizdiği** dar/geniş biçimdir, germe değil).
- Uzun vadede gerçek eksen animasyonu için troika'ya `fvar` desteği ya da glyph başına çoklu SDF atlası gerekir (ayrı iş).

### 4.2 Yeni yüzler (30)
Hepsi açık lisans, paketlenip yeniden dağıtılabilir. Boyutlar Google Fonts deposundaki **kaynak** dosya; pakete giren statik + Latin alt kümesi tipik olarak kaynağın %25–40'ı.

| # | Yüz | Foundry / tasarımcı | Lisans | Eksen | Aile / rol | Neden zanaatli / ne için |
|---|---|---|---|---|---|---|
| 1 | **Arimo** Bold | Steve Matteson (Google) | OFL | wght | raw, editorial / primary | Arial ile metrik eşdeğer → TLOP listesi (Arial) birebir; "varsayılan fontu bilinçli kullanma" dili. |
| 2 | **Inter Tight** | Rasmus Andersson | OFL | wght | editorial, cinematic / primary, detail | Neue Haas / Helvetica ailesine en yakın açık grotesk; Abloh'un Helvetica + tırnak etiket dili, Yeezus minimal yazı. |
| 3 | **Libre Franklin** | Pablo Impallari | OFL | wght | editorial, raw / primary | Franklin Gothic yorumu; Experimental Jetset ve Amerikan gazete başlık geleneği. |
| 4 | **Anybody** | Tyler Finck (Etcetera Type Co) | OFL | **wdth 50–150**, wght | kinetic, raw / primary, accent | Ultra-dar'dan ultra-geniş'e tek aile: genişlik animasyonunun yıldızı. |
| 5 | **Mona Sans** | GitHub + Degarism Studio | OFL | **wdth 75–125**, wght | kinetic, neon / primary | Kurumsal düzeyde çizim kalitesi; geniş-siyah ağırlık poster gücü. |
| 6 | **Bricolage Grotesque** (değişken) | Mathieu Triay | OFL | opsz, **wdth**, wght | kinetic, editorial | Elimizdeki statiğin yerine: optik boyut + genişlik. |
| 7 | **Archivo** (değişken) | Omnibus-Type | OFL | **wdth 62–125**, wght | raw, kinetic | Elimizdeki ExtraCondensed statiklerinin yerine; Donda dönemi "brütalist sans" hissine yakın. |
| 8 | **Grenze Gotisch** | Omnibus-Type (Renata Polastri) | OFL | wght | raw / accent | Okunur blackletter (gotik + roman melezi); Vultures başlık dili, emo-rap/rage. |
| 9 | **UnifrakturMaguntia** | j. 'mach' wust | OFL | — | raw, cinematic / accent | Tarihi Fraktur'un sadık dijitali; metal, gospel-gothic. |
| 10 | **Jacquard 24** | Sarah Cadigan-Fried | OFL | — | raw, neon / accent | Jakarlı dokuma ızgarasından piksel-blackletter: Vultures × dijital — tek başına bir çağ. |
| 11 | **Bodoni Moda** (+ İtalik) | Owen Earl (Indestructible Type) | OFL | opsz, wght | cinematic, editorial / primary, accent | Moda dergisi Didone'u; M/M Paris'in Björk/Vogue Paris dili, yüksek kontrast. |
| 12 | **Newsreader** | Production Type | OFL | opsz, wght | editorial / primary, detail | Gazete okuma yüzü, optik boyutlu; uzun satırlarda zarif. |
| 13 | **Gloock** | Duarte Pinto | OFL | — | cinematic / primary | Ağır, yüksek kontrastlı display serif; A24 başlık kartlarının ağırlığı. |
| 14 | **Libre Caslon Display** | Pablo Impallari | OFL | — | cinematic, editorial / primary | Klasik İngiliz kitap başlığı; sessiz, "film afişi" ciddiyeti. |
| 15 | **Young Serif** | Bastien Sozeau | OFL | — | dreamy, kinetic / primary | 70'lerin yumuşak ağır serifi (Cooper ruhu); Hipgnosis dönemi soul/funk kapakları. |
| 16 | **Fraunces** (değişken) | Undercase Type | OFL | opsz, wght, **SOFT, WONK** | editorial, dreamy | Elimizdeki statik italik yerine; SOFT ekseni "erime" girişleri için. |
| 17 | **Kalnia** | Frida Medrano | OFL | **wdth**, wght | dreamy, editorial / accent | Yüksek kontrastlı, genişliği oynayan zarif display; rüya/moda. |
| 18 | **Italiana** | Santiago Orozco | OFL | — | dreamy, cinematic / detail | İnce, uzun Didone-sans; moda alt yazısı. |
| 19 | **Permanent Marker** | Font Diner | Apache 2.0 | — | raw, kinetic / accent | Sharpie işareti; *ye* (2018) kapağının telefonda elle yazılmış yazısı, Joe Perez'in el işi dokunuşu. |
| 20 | **Rock Salt** | Sideshow | Apache 2.0 | — | raw / accent | Hızlı, kaba keçeli kalem; Basquiat-vari karalama için. |
| 21 | **Covered By Your Grace** | Kimberly Geswein | OFL | — | editorial, dreamy / accent | Defter kenarı notu; Caveat'tan daha kişisel. |
| 22 | **Redacted Script** | Christian Naths | OFL | 3 ağırlık | editorial / detail | Okunmayan "karalama" metin: sansür/gizli satır için yer tutucu el yazısı. |
| 23 | **Big Shoulders Stencil** | Patric King (Chicago, City of Big Shoulders) | OFL | opsz, wght | raw, cinematic / primary | Gerçek şablon (stencil) — elimizdeki Big Shoulders ile aile içi geçiş. |
| 24 | **Departure Mono** | Helena Zhang | OFL | — | neon, editorial / detail | 2024'ün en saygın piksel monosu; NASA/retro-futurist arayüz. Kaynak: GitHub `rektdeckard/departure-mono`. |
| 25 | **Pixelify Sans** | Stefie Justprince | OFL | wght | kinetic, neon / primary | Ağırlıklı piksel; oyun/chiptune. |
| 26 | **Silkscreen** | Jason Kottke | OFL | — | neon / detail | Klasik 5px web pikseli; küçük etiketler. |
| 27 | **Tiny5** | Stefan Schmidt | OFL | **BLED, JITT, ROND, wdth, wght** | neon, raw | Ekseni bizzat "titreme" (JITT) ve "taşma" (BLED) olan piksel font: glitch girişi tasarımcının çizimiyle. |
| 28 | **Sixtyfour** | Jens Kutilek | OFL | **BLED, SCAN** | neon / primary | CRT tarama çizgisi ekseni; vhs look'uyla eş. |
| 29 | **Major Mono Display** | Emre Parlak | OFL | — | neon, editorial / primary | Geometrik mono display (Türk tasarımcı); Brody'nin *The Face* dönemi geometrisine yakın. |
| 30 | **Space Grotesk** | Florian Karsten | OFL | wght | editorial, neon / primary | Space Mono'nun oransal kardeşi; mevcut terminal sistemine geçiş yüzü. |

**İkinci dalga (lisans dosyası tek tek doğrulanmalı):** Velvetyne (Fransız açık kaynak foundry; çoğu OFL ama font başına değişebiliyor): *Karrik* (Morizot & Le Bihan, düzensiz büyük harf stil seti), *Basteleur* (Keussel), *Le Murmure* (Jérémy Landes), *Terminal Grotesque* (Bastide & Landes), *Ouroboros*. Hepsi deneysel-editoryal dünyanın gerçek araçları ([Velvetyne FAQ](https://velvetyne.fr/about/faq/), [Typewolf — Terminal Grotesque](https://typewolf.com/terminal-grotesque)). Site şu an grev bandı gösteriyor; indirme öncesi lisans kontrolü gerekiyor.

**Ye dönemleri → açık karşılıklar (özet):**
- *Yeezus* (2013): metin yok denecek kadar az → Inter Tight Medium, bol boşluk; vurgu bant (`tape-minimal`). Tur merch'ündeki gotik yazı (Wes Lang) → Grenze Gotisch.
- *The Life of Pablo* (2016): Arial (Fonts In Use) → **Arimo** (metrik eşdeğer).
- *ye* (2018): telefonda elle yazılmış yeşil yazı → **Permanent Marker** + el yazısı kahraman yolu.
- *Jesus Is King* (2019), Sunday Service merch: Cactus Plant Flea Market'in el çizimi hız çizgili yazısı, adı bilinmiyor ([Highsnobiety](https://www.highsnobiety.com/p/kanye-coachella-sunday-service-merch-font/)) → kopyalanmaz; dersi `speed-lines` doodle'ı + Rock Salt.
- *Donda* (2021): kapak düz siyah kare, yazı yok; merch'te tonal, brütalist sans ve gotik ([Highsnobiety](https://www.highsnobiety.com/p/kanye-west-donda-merch-first-look-resale/)) → Archivo (değişken, en dar) + `void-light`.
- *Vultures 1/2* (2024): gotik başlık; bir logo sitesi "Gregory Normal'in değiştirilmiş hali" diyor (doğrulanmadı) ([1000logos](https://1000logos.net/vultures-logo)) → **Grenze Gotisch** / **Jacquard 24**.
- Virgil Abloh (Off-White): Helvetica + tırnak içinde etiket ("…") → Inter Tight + `quote-label` doodle. Marka taklidi olmaması için Off-White'ın çapraz çizgileri ve logosu yok.

### 4.3 Yeni yazı sistemleri (20)
`fonts.json → systems` biçiminde; `accentUse` hero/chorus/sparse.

| id | primary | accent | detail | aile | accentUse | Not |
|---|---|---|---|---|---|---|
| `pablo-list` | Arimo Bold | — | Arimo Bold (küçük) | raw, editorial | — | Tek yüz, sıkı satır arası, cümle düzeni. `title-list` sahnesiyle. |
| `yeezus-void` | Inter Tight Medium | Inter Tight Black | Space Mono | raw, cinematic | sparse | Küçük boy, bol boşluk; kahraman bile ölçülü. |
| `quoted-label` | Inter Tight Bold (büyük harf) | Instrument Serif İtalik | Inter Tight | editorial | hero | Kahraman tırnak içinde etiket (`quote-label`). |
| `vultures-gothic` | Inter Tight Bold | Grenze Gotisch Black | Departure Mono | raw | hero | Gotik yalnız kahramanda. |
| `fraktur-press` | Newsreader | UnifrakturMaguntia | Newsreader SC | cinematic, editorial | chorus | Gazete + tarih. |
| `pixel-gothic` | Departure Mono | Jacquard 24 | Silkscreen | raw, neon | hero | Rage/hyperpop. |
| `maison-bodoni` | Bodoni Moda (opsz yüksek) | Bodoni Moda İtalik | Italiana | cinematic, editorial | hero | M/M Paris / moda. |
| `a24-heavy` | Gloock | Instrument Serif İtalik | Jost | cinematic | sparse | Mevcut `a24`'ün ağır kardeşi. |
| `newsprint` | Newsreader | Libre Franklin Black | Libre Franklin | editorial | chorus | Gazete manşeti. |
| `jetset-franklin` | Libre Franklin Bold (sıkı) | Libre Franklin Black İtalik* | Space Grotesk | editorial, kinetic | hero | Experimental Jetset sadeliği. (*italik kaynak dosyası da var) |
| `stretch` | Anybody wdth 100 | Anybody wdth 150 / 50 | Anybody wdth 75 | kinetic, raw | hero | Genişlik animasyonu sistemi. |
| `mona-wide` | Mona Sans geniş Black | Mr Dafoe | Mona Sans | kinetic, neon | chorus | Poster-pop. |
| `sharpie` | Arimo Bold | Permanent Marker | Arimo | raw | hero | *ye* kapağı dili. |
| `scrawl` | Big Shoulders Stencil | Rock Salt | Departure Mono | raw | sparse | Karalama + şablon. |
| `stencil-field` | Big Shoulders Stencil | Big Shoulders Black | Space Mono | raw, cinematic | — | Askeri/endüstriyel. |
| `crt` | Sixtyfour | Tiny5 | Departure Mono | neon | hero | vhs look eşi. |
| `arcade` | Pixelify Sans | Tiny5 | Silkscreen | kinetic, neon | hero | Chiptune / oyun. |
| `seventies-soft` | Young Serif | Fraunces SOFT | Jost | dreamy, kinetic | chorus | Soul/funk 70'ler. |
| `brody-geo` | Major Mono Display | Michroma | Space Grotesk | neon, editorial | sparse | *The Face* geometrisi. |
| `margin-note` | Newsreader | Covered By Your Grace | Redacted Script (yalnız sansür satırı) | editorial, dreamy | hero | Defter / mektup. |
| `kalnia-dream` | Kalnia | Italiana | Jost | dreamy | sparse | Uzatmada genişlik açılır. |

Kural hatırlatma: cmap kilidi her yüze uygulanır; CDN yedeği yok; optik normalleştirme (`optical`) her yeni yüz için göz ayarı ister.

---

## 5. El çizimi, süs, doodle (22) + kalem dokuları

### 5.1 Kalem dokuları (yeni katman, en yüksek kaldıraç)
Mevcut Rough.js → şerit geometrisi korunur; shader'da şerit UV'si (boy, en) üzerinden doku fonksiyonu. Her kit varsayılanı + seed'li sapma. Yeni varlık yok.

| id | Görünüş | Referans | Kit |
|---|---|---|---|
| `marker` | Düz, yarı saydam, üst üste binince koyulaşır (çarpımsal), kare uç | Sharpie / Joe Perez el işi | raw, kinetic |
| `chalk` | Kuru, taneli, kenarlar kırık, yer yer boşluk | Okul tahtası; Donwood'un eskizleri | editorial, dreamy |
| `crayon` | Mumlu, kâğıt tanesine takılan yoğunluk | Basquiat'nın oilstick çizgisi | raw |
| `charcoal` | Yumuşak kenar, leke, parmakla sürtme | Kentridge | cinematic, editorial |
| `ballpoint` | İnce, basınçla değişen kalınlık, uçta mürekkep topağı | defter kenarı | editorial |
| `spray` | Yumuşak kenar + dağınık zerre (overspray) + damla | sokak sanatı, Lyrical Lemonade grafitisi | raw, kinetic, neon |

Uygulama: `DOODLE_STYLE`'a `texture` alanı; şerit fragment shader'ında `strokeTex(uv, kind)`; zerreler (spray) mevcut parçacık hattıyla değil, şerit kenarında analitik nokta gürültüsüyle. Maliyet ihmal edilebilir.

### 5.2 Yeni doodle / süs türleri (22)

| id | Ne görülür | Usta referans | Tetik (kavram / durum) | Grup |
|---|---|---|---|---|
| `tape-strip` | Kelimenin köşesine çapraz yapışmış bant; yırtık uçlu, saydam | Abloh/Perez Yeezus bandı; zine kolajı | hook, kahraman; raw/editorial | mark |
| `quote-label` | Kahraman tırnak içinde, altında küçük büyük harf etiket | Virgil Abloh'un "…" dili (Helvetica tırnak) | ironik/vurgulu kahraman, hook; editorial | surround |
| `redaction` | Kelimenin üstünden geçen siyah sansür bandı, söylenince kalkar (ya da hiç kalkmaz) | Jenny Holzer, *Redaction Paintings* | secret, lie, sorry, shy, kelime "censored" / küfür yıldızları | through |
| `basquiat-strike` | Kelimenin tek çizgiyle üstü çizilir ama okunur kalır, yanında ™/© işareti yok — sadece çizgi | Basquiat: "kelimeleri daha çok görmeniz için üstünü çizerim" | olumsuzlama dışında vurgu (mevcut `strike` yalnız olumsuzlamada) | through |
| `crown-scrawl` | Kelimenin üstüne kaba üç sivri taç | Basquiat'nın taç motifi (sanat tarihi referansı; birebir kopya değil, genel taç karalaması) | crown, king, queen, fame, win | spark |
| `halo` | Kelimenin üstünde eğik elips hale | Rönesans ikonografisi, el çizimi | angel, god, heaven→(god) | spark |
| `tally` | Satır sonunda sayım çizgileri (IIII/) — her vuruşta bir çizgi | hapishane duvarı / zaman | days, time, numbers, prison, forever | line |
| `proof-marks` | Editör düzeltme işaretleri: ekleme şapkası ^, silme döngüsü, ¶ | Basılı düzelti geleneği; Experimental Jetset'in düzelti-afişleri | editorial kit, soru/tekrar satırı | mark |
| `crop-marks` | Kahramanın etrafında baskı kesim işaretleri + kayıt hedefi ⊕ | Baskı üretimi; M/M Paris, Peter Saville'in "üretim izini gösterme" tavrı | editorial/kâğıt, hook | surround |
| `paint-drip` | Kahramanın alt kenarından inen 2–3 damla | Graffiti tag'i; Lyrical Lemonade logoları | drink, tears, blood→(pain), hot, melt | under |
| `spray-halo` | Kahramanın arkasında sprey ile atılmış yumuşak bulut + damla | Sokak sanatı | loud, party, wild | surround |
| `stamp` | Kahramanın yanında eğik mürekkep damga halkası (yazısız, düzensiz mürekkep) | Lastik damga; kağıt evrakı | promise, lock, prison, school | mark |
| `sticker` | Emoji, beyaz kenarlı die-cut çıkartma olur; köşesi hafif kalkık, gölgeli | Laptop/zine çıkartma kültürü | emoji-pop'un raw/kinetic varyantı | (pop) |
| `torn-patch` | Kahraman yırtık bir kâğıt parçasına basılmış, satıra yapıştırılmış | Jamie Reid kolajları; Carson | raw, punk, hook | surround |
| `lightning` | Kelimenin yanında zikzak şimşek, çizilerek | — (çizgi roman dili) | electric, loud, anger, power→(strong) | spark |
| `motion-arcs` | Kelimenin iki yanında hareket yayları (sallanma) | çizgi roman hareket çizgileri | dance, shake, walk | motion |
| `cloud-scribble` | Kelimenin etrafında kıvrık karalama bulutu ("düşünce") | defter karalaması | mind, dream, question | surround |
| `x-mark` | Tek büyük X çarpısı kelimenin yanında | Basquiat / hazine haritası | death, stop, goodbye, enemy | mark |
| `pointer-hand` | Kelimeyi işaret eden çizilmiş el ☞ | Matbaa "manicule" işareti (ortaçağdan beri) | hook, soru cevabı | mark |
| `sparkle-scrawl` | Sert 4 köşeli el yapımı parıltı ✦ (twinkle'dan daha kaba, kalemle) | Lyrical Lemonade animasyon dili | diamond, money, cool | spark |
| `film-strip` | Kahraman film karesine alınır: sprocket delikli şerit | 35 mm film | camera, movie, memory | surround |
| `ad-lib` | Parantezli arka vokal ("(yeah)") küçük, eğik, el yazısıyla ana satırın kenarına | Apple Music Sing'in arka vokal satırı; rap ad-lib kültürü | LRC satırında parantezli bölüm | line |

Notlar:
- `ad-lib` bir doodle'dan çok yazı özelliği: LRC satırındaki `( … )` kısmı ana satırdan ayrılır, detail/el yazısı yüzüyle küçük basılır, ana satırın kahraman hesabına girmez. Apple Music Sing'in "arka vokal ayrı satır" fikri; Ye/rap için büyük kazanç.
- Grup sistemi (under/surround/spark/motion/mark/line/through) aynen kullanılır; `fitDoodle` keep-out testi tüm yeni türler için zorunlu. `redaction` ve `basquiat-strike` mevcut `strike` gibi harflerin **arkasında**/üstünde çizilen istisna; okunurluk için bant söylenme anında ≥ %60 saydamlaşır (kahraman okunmazsa edit değil).
- Elenenler: "doodle arrow pack" türü hazır setler, kalp-yıldız konfeti çoğaltmaları (zaten var), Open Doodles insan çizimleri (lyric edit'te karakter illüstrasyonu şablon durur).

### 5.3 Sahne ↔ süs ↔ yazı uyumu
Aynı şarkıda dil tutarlı olsun: `tape-minimal` sahnesi seçildiyse `tape-strip` ağırlığı ×2 ve kalem `marker`; `charcoal-palimpsest` ise kalem `charcoal`; `title-list` / `pablo-list` ise `quote-label` ve `crop-marks`. Bu, "her şey tek el" ilkesini (Aşama 6 stil kiti) güçlendirir: `familyAffinity` yanında `sceneAffinity` (küçük çarpan) önerilir.

---

## 6. Emoji ve varlık genişletmesi

### 6.1 Noto animasyonlu emoji — boşluklar
Resmi listede **881** animasyonlu emoji var (`googlefonts.github.io/noto-emoji-animation/data/api.json`, CC BY 4.0); biz 133'ünü paketliyoruz (ortalama ~75 KB/Lottie).
- **Emojisi olmayan 24 kavram:** run, road, forever, anger, numbers, alone, phone, jump, pill, family, enemy, door, window, room, places, days, young, mirror, gun, blade, journey, lost, soldier, rise.
- **Animasyonsuz:** `spin` (1f4ab) → animasyonlu `:cyclone:` (1f300) ile değiştir.

Önerilen +50 (paketlenmemiş, animasyonlu, kavram eşleşmeli):

| Kavram | Emoji (Noto anim. etiketi) |
|---|---|
| anger | `:rage:`, `:cursing:`, `:volcano:` |
| spin | `:cyclone:` |
| mind / dream | `:brain:`, `:crystal-ball:`, `:light-bulb:`, `:thinking-face:` |
| heart / pain / heartbreak | `:anatomical-heart:`, `:wilted-flower:` |
| love | `:love-letter:`, `:revolving-hearts:`, `:heart-eyes:`, `:kissing-heart:` |
| sad / tears | `:loudly-crying:`, `:melting:`, `:sad:` |
| alone / cold | `:leafless-tree:`, `:cold-face:` |
| money / fame | `:money-face:`, `:coin:`, `:star-struck:` |
| party / win | `:fireworks:`, `:partying-face:`, `:bottle-with-popping-cork:`, `:clinking-glasses:` |
| explode | `:bomb:` |
| time / forever / days | `:hourglass-done:`, `:alarm-clock:` |
| music / instruments | `:guitar:`, `:saxophone:`, `:trumpet:`, `:optical-disk:` (Yeezus'a selam) |
| space / alien | `:ringed-planet:`, `:flying-saucer:` |
| phone | `:phone-off:`, `:speech-bubble:` |
| run / journey / road | `:running-shoe:`, `:airplane-departure:`, `:bicycle:` |
| shy / sorry | `:see-no-evil-monkey:`, `:hand-over-mouth:` |
| cool / wild | `:metal:`, `:zany-face:` |
| night | `:owl:`, `:bat:` |
| water / ocean | `:bubbles:`, `:whale:`, `:dolphin:` |
| young / jump | `:hatching-chick:`, `:kite:` |
| family / friend | `:hug-face:` |

Tahmini boyut: ~50 × ~75 KB ≈ **3.7 MB** (tabloda birkaç kavram aynı emojiyi paylaşır). Lisans CC BY 4.0 (mevcut ATTRIBUTION.md'ye eklenir). `scripts/fetch-decor-assets.mjs` listeyi sözlükten okuduğu için yalnız `concepts.en.json`'a `emoji` alanı eklemek yeter.
Kalan 7 kavram için (door, window, room, mirror, gun, blade, soldier) Noto'da animasyon yok → emoji değil **çizim** (OpenMoji çizgi seti, aşağıda). `gun`/`blade` için emoji hiç kullanılmasın (şiddet; çizim de olmasın — tarafsız `x-mark`).

### 6.2 OpenMoji — çizgi (black) SVG seti → Rough.js
- **Neden:** OpenMoji'nin "black" (yalnız kontur) SVG'leri tek kalınlıkta çizgi; Rough.js hattına Tabler'dan daha zengin konu (taç, ejderha, hayalet, ayna, kapı, pencere, asker yerine miğfer…). Tasarım: Schwäbisch Gmünd Tasarım Okulu (HfG) öğrenci+hoca projesi, tutarlı bir çizgi sistemi.
- **Lisans:** CC BY-SA 4.0 — atıf + değiştirilmiş SVG'ler aynı lisansla; açık kaynak uygulamada sorun yok, Krediler ekranında belirtilmeli.
- **Seçim:** ~120 ikon (sözlükteki çizimi zayıf/olmayan kavramlar + yeni doodle'ların kaynakları), ~3 KB/SVG → **~0.4 MB** (JSON'a gömülü path).

### 6.3 Microsoft Fluent Emoji — yalnız `sticker` için, isteğe bağlı
- **Lisans:** MIT (Microsoft `fluentui-emoji` deposu; 1500+ emoji, 3D / Color / Flat / High Contrast). Animasyonlu Fluent emoji'ler depoda **yok** (Teams'e özel).
- **Öneri:** Noto ile karışınca üslup bozulur; yalnız `sticker` süsünde **Flat** SVG'leri (düz, kalın renkli) die-cut çıkartma olarak. ~60 SVG × ~5 KB ≈ **0.3 MB**. 3D PNG'ler önerilmez (her şarkıda "stok 3D" görüntüsü = şablon riski).

### 6.4 Doku taramaları (CC0)
Prosedürel yeterli olmayan üç yer için gerçek tarama (CC0, Poly Haven / ambientCG):
- kâğıt lifi (kagit look + riso + charcoal), 1024² tek kanal;
- yapışkan bant lifi/kenarı (tape-strip, tape-minimal), 512²;
- fotokopi toner lekesi (xerox), 1024² tek kanal.
Toplam ≈ **1.2 MB** (tek kanal PNG/KTX2). Lisans CC0, atıf gerekmez (yine de Kredilere yazılır).

### 6.5 Değerlendirilip elenenler
- Open Doodles (CC0, Pablo Stanley): insan figürü illüstrasyonları; lyric edit'te stok illüstrasyon gibi durur.
- Khushmeen'in *Doodle Icons* seti (400+ el çizimi ikon): yaratıcı "ticari dahil ücretsiz, atıfsız" diyor, ama lisans metni kaynaklar arasında çelişkili (CC0 / yalnız kişisel) — **lisans dosyası görülmeden alınmamalı** ([Gumroad](https://khushmeen.gumroad.com/l/doodleicons)).
- Twemoji: Noto ile üslup çatışması.

---

## 7. İndirme listesi (ONAY BEKLİYOR — hiçbiri indirilmedi)

### 7.1 Fontlar (30 yüz, 29 kaynak dosya grubu)
Kaynak: Google Fonts deposu `https://github.com/google/fonts/tree/main/<lisans>/<ad>` (her klasörde OFL.txt / LICENSE.txt). Boyut: kaynak dosya (değişken = tek dosya).

| Yüz | URL | Lisans | Kaynak boyut |
|---|---|---|---|
| Arimo | github.com/google/fonts/tree/main/ofl/arimo | OFL 1.1 | 485 KB (var) |
| Inter Tight | …/ofl/intertight | OFL 1.1 | 568 KB |
| Libre Franklin (+İt) | …/ofl/librefranklin | OFL 1.1 | 183 + 201 KB |
| Anybody | …/ofl/anybody | OFL 1.1 | 197 KB |
| Mona Sans | …/ofl/monasans (ya da github.com/github/mona-sans) | OFL 1.1 | 341 KB |
| Bricolage Grotesque (var) | …/ofl/bricolagegrotesque | OFL 1.1 | 399 KB |
| Archivo (var) | …/ofl/archivo | OFL 1.1 | 643 KB |
| Grenze Gotisch | …/ofl/grenzegotisch | OFL 1.1 | 189 KB |
| UnifrakturMaguntia | …/ofl/unifrakturmaguntia | OFL 1.1 | 86 KB |
| Jacquard 24 | …/ofl/jacquard24 | OFL 1.1 | 306 KB |
| Bodoni Moda (+İt) | …/ofl/bodonimoda | OFL 1.1 | 158 + 172 KB |
| Newsreader | …/ofl/newsreader | OFL 1.1 | 441 KB |
| Gloock | …/ofl/gloock | OFL 1.1 | 96 KB |
| Libre Caslon Display | …/ofl/librecaslondisplay | OFL 1.1 | 99 KB |
| Young Serif | …/ofl/youngserif | OFL 1.1 | 104 KB |
| Fraunces (var + İt) | …/ofl/fraunces | OFL 1.1 | 352 + 405 KB |
| Kalnia | …/ofl/kalnia | OFL 1.1 | 114 KB |
| Italiana | …/ofl/italiana | OFL 1.1 | 31 KB |
| Permanent Marker | …/apache/permanentmarker | Apache 2.0 | 73 KB |
| Rock Salt | …/apache/rocksalt | Apache 2.0 | 121 KB |
| Covered By Your Grace | …/ofl/coveredbyyourgrace | OFL 1.1 | 56 KB |
| Redacted Script | …/ofl/redactedscript | OFL 1.1 | 84 KB (Regular) |
| Big Shoulders Stencil | …/ofl/bigshouldersstencil | OFL 1.1 | 322 KB |
| Departure Mono | github.com/rektdeckard/departure-mono (releases) | OFL 1.1 | ~60 KB (tahmin) |
| Pixelify Sans | …/ofl/pixelifysans | OFL 1.1 | 77 KB |
| Silkscreen (Reg + Bold) | …/ofl/silkscreen | OFL 1.1 | 31 + 30 KB |
| Tiny5 | …/ofl/tiny5 | OFL 1.1 | 423 KB |
| Sixtyfour | …/ofl/sixtyfour | OFL 1.1 | 70 KB |
| Major Mono Display | …/ofl/majormonodisplay | OFL 1.1 | 124 KB |
| Space Grotesk | …/ofl/spacegrotesk | OFL 1.1 | 133 KB |

**Font toplamı:** 30 yüz; kaynak dosyalar ≈ **7.0 MB**; statik örnekleme + Latin alt kümesinden sonra pakete giren tahmini ≈ **2.5–3.5 MB** (bugünkü `public/fonts` 2.6 MB). Lisanslar: 28 OFL 1.1, 2 Apache 2.0. Değişen statik yüzler (Bricolage, Archivo XCond, Fraunces italik) değişkenden üretilenle değiştirilirse ~0.4 MB geri kazanılır.

### 7.2 Görsel varlıklar

| Varlık | Kaynak URL | Lisans | Adet | Boyut |
|---|---|---|---|---|
| Noto Animated Emoji (Lottie) | googlefonts.github.io/noto-emoji-animation (fonts.gstatic.com Lottie) | CC BY 4.0 | +50 | ~3.7 MB |
| OpenMoji black (çizgi) SVG | github.com/hfg-gmuend/openmoji (`black/svg`) | CC BY-SA 4.0 | ~120 | ~0.4 MB |
| Fluent Emoji Flat SVG (isteğe bağlı) | github.com/microsoft/fluentui-emoji | MIT | ~60 | ~0.3 MB |
| Kâğıt / bant / toner taramaları | polyhaven.com/textures, ambientcg.com | CC0 | 3 | ~1.2 MB |

**Varlık toplamı:** ~233 dosya, ≈ **5.6 MB** (Fluent hariç ≈ 5.3 MB). Fontlarla birlikte pakete eklenen ≈ **8–9 MB** (bugünkü `.app` 13.2 MB → ~22 MB tahmini).

---

## 8. Palet ve doku fikirleri (gerçek çeşitlilik katanlar)

1. **Tek accent ilkesi (Yeezus):** palet rollerine `signal` rolü — kapağın en doygun **küçük** alanı (mevcut uzak-nokta tohumlarından). `tape-minimal`, `tape-strip`, `color-code` ve kahraman flash'ı bunu kullanır. Kapak renksizse signal = kâğıt beyazı (renk uydurulmaz).
2. **Spot mürekkep eşleştirme (Saville / riso):** kapaktan çıkan iki rengin OKLab'da birbirine en uzak çifti "baskı çifti" olarak saklansın; halftone/riso/musica-viva/word-map aynı çifti kullanırsa şarkı içi tutarlılık artar.
3. **Gümüş tonlama:** `gumus` look'unda kapak rengi yalnız ton (sepya ↔ selen) olarak kalır: sıcak kapak → sepya, soğuk kapak → selen mavisi. Monokrom ama şarkıya özgü.
4. **Kâğıt türleri (açık kâğıt polaritesinde):** bugün tek "sıcak kâğıt". Öneri 3 tür, seed + kit'ten: gazete (gri-sarı, iri lif), kuşe (beyaz, parlak, lif yok), kraft (kahve, yoğun lif — yalnız raw). `paper` filtresine `stock` parametresi.
5. **Nesil kaybı:** xerox / riso'da baskı kirlenmesi arc aşamasıyla artar (open temiz → peak en kirli → resolve temizlenir). Şarkıya "yıpranma" anlatısı katar; seek güvenli (aşamadan saf).
6. **Halation (yeni filtre):** gumus, sinema ve bleach için parlak kenarlarda kırmızımsı yayılma (film emülsiyonu). Bloom'dan ayrı, ucuz (bloom zincirinin kırmızı kanalı).

---

## 9. Uygulama sırası önerisi

1. **Kalem dokuları + 8 doodle** (`tape-strip`, `redaction`, `basquiat-strike`, `quote-label`, `paint-drip`, `crop-marks`, `sticker`, `ad-lib`) — varlık gerektirmez (yalnız Redacted Script). *visual-library / Opus.*
2. **Fontlar** (onaydan sonra indirme) + instancer betiği + 20 sistem. *visual-library / Opus.*
3. **Sahneler, kolaydan zora:** `tape-minimal`, `title-list`, `color-code`, `musica-viva`, `void-light`, `cel-sky`, `wrapped-shapes`, `word-map`, `datamatics` (Opus) → `glacier`, `pulsar-ridges` (FFT ring), `charcoal-palimpsest` (birikim RT), `ink-water` (advection) (*platform-audio / Fable*: ağır shader).
4. **Look'lar** (`gumus`, `xerox`, `bleach`, `capraz` önce; `aerochrome`, `kirlian` sonra) + yeni filtreler `halation`, `threshold`, `edge-corona`.
5. **Emoji +50, OpenMoji 120**; sözlük güncellemesi.
6. Seçim tablolarının ızgara testleri ve 10 şarkı testi.

**Doğrulanmamış / dikkat:**
- Ye dönemlerinin font tespitleri yalnız TLOP'ta topluluk kanıtına dayanıyor (Arial); Vultures için "Gregory Normal" doğrulanmadı; Donda/JIK yazıları adlandırılmamış özel çizimler.
- troika'nın değişken font desteği yok (yerel paket incelemesi); eksen animasyonu örnek crossfade'iyle sınırlı.
- `datamatics` flash/epilepsi açısından en riskli sahne; flash yönetici testleri olmadan açılmamalı.
- Velvetyne fontlarının lisansı font başına doğrulanmalı.
- GPU maliyetleri tahmin; özellikle `ink-water` ve `pulsar-ridges` 4K'da ölçülmeli.

---

## Kaynaklar
- Yeezus kapağı: [Complex — Virgil Abloh album covers](https://www.complex.com/style/virgil-abloh-album-covers), [XXL](https://www.xxlmag.com/kanye-west-virgil-abloh-yeezus-cover/), [Highsnobiety](https://www.highsnobiety.com/p/kanye-west-yeezus-artwork-controversy)
- TLOP: [Fonts In Use](https://fontsinuse.com/uses/11782/kanye-west-the-life-of-pablo-album-art), [The FADER — Peter De Potter](https://thefader.com/2016/02/11/who-is-peter-de-potter-the-artist-behind-kanye-wests-new-album-cover), [Highsnobiety](https://www.highsnobiety.com/p/kanye-west-the-life-of-pablo-album-cover-by-peter-de-potter/)
- Donda: [Wikipedia](https://en.wikipedia.org/wiki/Donda), [Highsnobiety — merch](https://www.highsnobiety.com/p/kanye-west-donda-merch-first-look-resale/)
- Vultures: [1000logos](https://1000logos.net/vultures-logo), [Moment](https://momentmag.com/vultures-kanye-varg-vikernes/)
- Sunday Service / CPFM: [Highsnobiety](https://www.highsnobiety.com/p/kanye-coachella-sunday-service-merch-font/)
- Ye tipografisi genel: [madegooddesigns](https://madegooddesigns.com/kanye-west-font/), [Fonts In Use — Kanye West](https://fontsinuse.com/designers/11931/kanye-west)
- Enter the Void: [Art of the Title](https://www.artofthetitle.com/title/enter-the-void), [Fonts In Use](https://www.fontsinuse.com/uses/61211/enter-the-void-title-sequence), [Eye](https://www.eyemagazine.com/opinion/article/a-soul-drifting-in-neon-limbo)
- Stanley Donwood: [Rolling Stone](https://www.rollingstone.com/music/music-pictures/radiohead-kid-a-amnesiac-artwork-1252016/), [NME](https://www.nme.com/blogs/nme-blogs/stanley-donwood-on-the-stories-behind-his-radiohead-album-covers-766325), [Creative Boom](https://www.creativeboom.com/work/stanley-donwood/), [Dazed](https://www.dazeddigital.com/music/article/54449/1/thom-yorke-artist-stanley-donwood-creating-radiohead-album-covers-kid-a-amnesiac)
- Tomato: [Eye — Information Sculpture](https://eyemagazine.com/feature/article/information-sculpture), [Art of the Title — Tomato](https://www.artofthetitle.com/studio/tomato/), [It's Nice That](https://www.itsnicethat.com/features/tomato-richard-turley-guest-edit-graphic-design-150822)
- Spotify Wrapped: [It's Nice That 2022](https://itsnicethat.com/features/spotify-wrapped-campaign-identity-2022-graphic-design-301122), [Spotify Design — Making Moves](https://spotify.design/article/making-moves-designing-motion-for-2022-wrapped), [The Brand Identity 2023](https://the-brandidentity.com/interview/raw-playful-and-laced-with-a-chaotic-energy-we-dive-into-the-making-of-spotify-wrapped-2023)
- Studio Dumbar: [North Sea Jazz — It's Nice That](https://itsnicethat.com/news/studio-dumbar-north-sea-jazz-festival-identity-graphic-design-241022), [studiodumbar.com](https://studiodumbar.com/about)
- Lyrical Lemonade / Cole Bennett: [Rolling Stone](https://www.rollingstone.com/music/features/meet-cole-bennett-soundclouds-favorite-video-director-w486759), [Grailed](https://www.grailed.com/drycleanonly/lyrical-lemonade-history), [Paste](https://www.pastemagazine.com/music/lyrical-lemonade/cole-bennett-lyrical-lemonade-interview)
- Velvetyne: [FAQ](https://velvetyne.fr/about/faq/), [Typewolf — Terminal Grotesque](https://typewolf.com/terminal-grotesque)
- Noto animasyonlu emoji: [noto-emoji-animation](https://googlefonts.github.io/noto-emoji-animation/), [Emojipedia](https://emojipedia.org/te/animated-noto-color-emoji)
- Fluent Emoji: [Windows Central](https://www.windowscentral.com/microsoft/microsoft-open-sources-its-fluent-design-3d-emoji-for-designers-and-developers-to-remix), [XDA](https://www.xda-developers.com/microsoft-open-source-fluent-emoji/)
- Doodle Icons: [Gumroad](https://khushmeen.gumroad.com/l/doodleicons)
- Font dosya boyutları: Google Fonts GitHub deposu (`api.github.com/repos/google/fonts/contents/...`, 10 Ara 2026 sorgusu).
- Hafızadan (bu oturumda ayrıca doğrulanmadı, standart sanat tarihi bilgisi): Saville *Unknown Pleasures* / *Power, Corruption & Lies*, Müller-Brockmann *musica viva*, Kentridge *Drawings for Projection*, Ikeda *datamatics*, Holzer *Redaction Paintings*, Mosse *The Enclave*, Khondji *Se7en* ENR, Peter Parks *The Fountain*, Murakami *Graduation*, Wes Lang Yeezus tur merch'ü.
