# Şarkı Görselleştirici — Edit Dili Araştırması

Dec 8, 2026 · @emir

## Özet

Gerçek bir edit hissi, şarkıya özel tasarımdan değil; az sayıda hareketin müziğe kilitlenip doğru kelimede, doğru yoğunlukta kullanılmasından gelir. Uygulama bu yüzden bir "edit dili" olarak kurulacak: hareket kütüphanesi + kurallar + kavram sözlüğü. LLM yok; her şey yerel kod ve şarkı analiziyle çalışır.

Sistem beş katmandan oluşur ve her katman ayrı bir kütüphane olarak yazılır:

1. **Yazı katmanı:** kelime/harf giriş-çıkış animasyonları, kelimeden kelimeye geçişler, yerleşimler.
2. **Kamera katmanı:** zoom punch, whip pan, roll, sarsıntı, 3D yörünge.
3. **Filtre katmanı:** bloom, renk kayması, grain, glitch, renk derecelendirmesi.
4. **Arka plan katmanı:** shader sahneleri ve parçacıklar; ruh haline göre seçilir.
5. **Süs katmanı:** emojiler, ikonlar, çizimler ve yazıyı takip eden semboller (daire, çizgi, yörünge).

Çeşitlilik, bu katmanlardaki parçaların kombinasyonundan gelir. Tekdüzelik ise tek bir kuraldan korunur: aynı anda en fazla bir "büyük" hareket ve her satırda tek bir kahraman kelime.

## Edit'çilerden öğrendiklerimiz

Profesyonel lyric edit'çiler önce sesi zamanlar, sonra hiyerarşiyi kurar, en son animasyon ekler. Her kelimeye her efekti uygulamazlar; seçici, uyumlu küçük bir hareket paleti kullanırlar. Bizim kural motorumuz da bu sırayı izleyecek.

**Temel prensipler**

- **Sırayla çalış:** Önce her kelimenin ve vuruşun zamanı işaretlenir, sonra hangi kelimenin vurgulanacağı ve yerleşim seçilir, animasyon en son gelir ([webiano](https://webiano.digital/knowledge-base/video/motion-graphics-vfx/kinetic-typography/)).
- **Hiyerarşi hareketle kurulur:** Beş öğe aynı anda aynı hareketle girerse göz tutunacak bir şey bulamaz. Giriş sırasını kaydırmak (stagger), hızları farklılaştırmak hiyerarşi yaratır ([Graduate School USA](https://www.graduateschool.edu/learn/premiere-pro/typography-motion-design)).
- **Tek vurgu kelimesi:** Çevresindeki ifade sabit kalırken tek bir kelimenin büyümesi en okunaklı vurgudur. Her kelimeyi farklı hareket ettirmek hiyerarşiyi bozar ([CapCut](https://www.capcut.com/features/how-to-make-kinetic-typography-capcut-workflow)).
- **Sınırlı palet:** İyi kinetik tipografi her kelimeye bütün teknikleri uygulamaz; koordineli birkaç teknik akışı korur ([Videomaker](https://www.videomaker.com/article/c3/18022-typography-for-motion-graphic-design/)).
- **Hareket bulanıklığı:** After Effects, hareketli yazının kenarlarını yumuşatmak için motion blur açmayı öneriyor ([Adobe](https://helpx.adobe.com/ca/after-effects/desktop/animating-text/text-animation/animating-text.html)). Bizde bu, hızlı hareketlerde iz bırakan bir shader olacak.
- **Kelime ilerleme maskesi:** Apple Music kelimeyi tek seferde yakmıyor; kelimenin süresi ilerledikçe soldan sağa açılan bir gradyan maske kullanıyor ve yaylı (spring) animasyonla ölçekliyor ([DEV](https://dev.to/vimu_kale_4b5058f002ff8b1/how-apple-music-maps-audio-to-lyrics-the-engineering-behind-real-time-lyric-sync-4fin)).

**Visual Lyrics araştırmasının kelime taksonomisi**

2026 tarihli [Visual Lyrics](https://augmented-design-capability-studio.github.io/assets//publications/2026-03-visual-lyrics/visual-lyrics.pdf) makalesi, kelimelerin nasıl stillendirileceğini on tipe ayırıyor. Bu tablo kavram sözlüğümüzün ve kural motorumuzun iskeleti olacak.

| Yaklaşım | Tip | Tetikleyici | Görsel sonuç |
| --- | --- | --- | --- |
| Görsel ekle | Nesne | "elmas", "kalp" gibi somut kelimeler | Yanına ikon/çizim |
| Görsel ekle | Metafor | "çelik" = güç gibi soyut eşleme | Sembolik ikon |
| Yazı stili | Boyut | "büyük", "minicik" | Font boyutu |
| Yazı stili | Renk | "altın", "kırmızı" | Font rengi |
| Yazı stili | Duygu | "tatlı", "hüzünlü" | Font ailesi veya renk |
| Yazı stili | Enerji | Yüksek/alçak sesle söylenen kelime | Font boyutu |
| Animasyon | Hareket | "titre", "zıpla" gibi fiiller | Anlama uygun hareket |
| Animasyon | Perde kayması | Sesin yükselip alçalması | Dikey hareket veya iz |
| Animasyon | Uzatma | Uzun tutulan nota | Esneyen/tekrarlanan harf |
| Animasyon | Vibrato | 4–8 Hz titreşim | Nabız gibi büyüyüp küçülme |

Makale ayrıca şarkı geneli için ortalama BPM ve RMS enerjiden ruh hali, renk şeması, tipografi ve arka plan stili seçiyor. Bizim LLM'siz kural motorumuzun yapacağı iş tam olarak bu.

## Yazı giriş animasyonları kataloğu

Başlangıç kütüphanesi 24 giriş hareketinden oluşur. Hepsi aynı parametreleri alır: süre (vuruş cinsinden), şiddet (0–1), yön ve easing. Böylece aynı hareket sakin bir verse'te yumuşak, nakaratta sert oynayabilir. Çıkışlar, girişlerin tersine çevrilmiş halidir.

Harf/kelime bölme işi hazır kütüphanelerle yapılır. GSAP'in SplitText eklentisi artık herkese ücretsiz ve harf, kelime, satır maskelemeyi (clip ile açılma) hazır getiriyor ([GSAP](https://gsap.com/docs/v3/Plugins/SplitText/?page=1), [Webflow](https://webflow.com/blog/gsap-splittext-rewrite)). Anime.js v4'ün `text.split()` fonksiyonu aynı işi yaklaşık 7 KB'ta yapıyor ([CodePen](https://codepen.io/juliangarnier/pen/yyYJvWM)). WebGL tarafında her harf ayrı örneklendiği için aynı hareketler shader'da harf başına uygulanabilir.

| Hareket | Ne yapar | En iyi olduğu an | Easing |
| --- | --- | --- | --- |
| Maske yukarı | Kelime görünmez bir çizginin altından yukarı kayarak çıkar | Her yerde, varsayılan | expo.out |
| Harf harf yükselme | Harfler sırayla aşağıdan gelir | Sakin verse | power3.out, harf arası 20 ms |
| Rastgele harf | Harfler rastgele sırayla belirir | Gizemli, rüya gibi parçalar | sine.out |
| Düşme + yaylanma | Kelime yukarıdan düşer, hafifçe zıplar | Neşeli, pop | back.out(1.7) |
| Zoom punch | Kelime %140'tan %100'e çarpar | Vuruşa denk gelen kahraman kelime | expo.out, 0.25 vuruş |
| Uzaktan gelme | Kelime arka planda küçük başlayıp kameraya yaklaşır | Build-up | power2.in |
| Kameranın arkasından | Kelime ekranı dolduracak kadar büyükten küçülerek yerine oturur | Drop anı | expo.out |
| Bulanıktan netleşme | Blur 20 px'ten 0'a iner | Duygusal, yavaş parçalar | power2.out |
| Harf aralığı kapanması | Harfler geniş aralıkla başlayıp birleşir | Sinematik giriş, intro | expo.inOut |
| Daktilo | Harfler tek tek, imleçle yazılır | Konuşur gibi, rap, anlatı | adım adım (steps) |
| Çözülme (scramble) | Rastgele karakterler gerçek kelimeye dönüşür | Elektronik, siberpunk | linear |
| 3D devrilme | Harfler X ekseninde -90°'den dönerek gelir | Enerjik pop | back.out |
| Merkezden açılma | Kelime ortadan iki yana doğru açılır | Simetrik, güçlü kelimeler | expo.out |
| Dikey esneme | Kelime dikeyde uzayıp yerine oturur | Bas ağırlıklı vuruşlar | elastic.out |
| İlerleme maskesi | Kelime söylendikçe soldan sağa dolar (Apple Music tarzı) | Uzun tutulan kelimeler | linear, kelime süresince |
| Kontur → dolgu | Önce sadece kenar çizgisi çizilir, sonra içi dolar | Zarif, yavaş | power2.inOut |
| El yazısı | Kelime kalemle yazılıyormuş gibi çizilir | Aşk, anı, kişisel sözler | sine.inOut |
| Parçacık toplanması | Dağınık noktalar bir araya gelip kelimeyi oluşturur ([Codrops](https://tympanus.net/codrops/2022/11/08/3d-typing-effects-with-three-js/)) | Nakarat açılışı | expo.out |
| Glitch girişi | Kelime kayarak, RGB kanalları ayrık belirir | Sert elektronik, trap | adım adım |
| Dönerek gelme | Kelime 180° dönerek yerine oturur | Geçiş vuruşları | power3.out |
| Renk süpürmesi | Kelimeyi bir renk bandı tarar | İkinci vurgu | power2.inOut |
| Yankı izi | Kelimenin 4–5 soluk kopyası arkada iz bırakır | Hızlı hareketler | expo.out |
| Dilimli giriş | Kelime yatay şeritlere bölünüp kayarak birleşir | Gerilimli an | power4.out |
| Sıvı giriş | Harfler dalgalanarak (displacement) netleşir | Su, deniz, rüya kavramları | sine.out |

**Zamanlama kuralları**

- Giriş süresi BPM'e bağlıdır: verse'te 0.5–1 vuruş, nakaratta 0.25–0.5 vuruş.
- Kelimenin görünmeye başlaması söylenmeden çok az önce olur (yaklaşık 30–60 ms). Böylece animasyon bittiğinde kelime tam söylenmiş olur.
- Girişte easing "out" (hızlı başlar, yumuşak oturur), çıkışta "in" (yavaş başlar, hızla gider). Doğrusal (linear) hareket sadece ilerleme maskesinde ve scramble'da kullanılır.

## Kelimeden kelimeye geçişler, yerleşimler ve takip eden semboller

Sıkıcılığı en çok kıran şey, kelimeler arasında ekranın nasıl değiştiğidir. Kelimeler hep aynı yerde belirirse 20 saniyede göz alışır; bu yüzden her satır bir yerleşim, her satır geçişi bir geçiş hareketi seçer.

**Geçiş hareketleri**

| Geçiş | Ne olur | Ne zaman |
| --- | --- | --- |
| İtme | Yeni kelime gelirken eskisini ekrandan iter | Hızlı, ritmik satırlar |
| Yerinde değişim | Kelime aynı noktada maskeyle diğerine dönüşür | Tekrarlanan yapılar ("ben… sen…") |
| Kamera yolculuğu | Kelimeler 3D uzaya dağılmıştır; kamera kelimeden kelimeye uçar | Klasik After Effects lyric tarzı, her bölümde 1 kez |
| Dünya dönüşü | Tüm sahne 90° döner, yeni kelime yeni "zemine" yazılmıştır | Bölüm geçişi, drop |
| İçinden geçme | Kamera bir harfin içinden (O, 0, D) geçerek yeni sahneye girer | Nakarata giriş |
| Yığın kurma | Satırlar üst üste yığılır, sonra hepsi birden çöker | Verse sonu |
| Kart çevirme | Kelime bir kartın ön yüzündedir, kart döner, arkada yenisi vardır | Soru-cevap gibi satırlar |
| Parçalanma | Eski kelime parçalara ayrılır, parçalar yeni kelimeyi kurar | Drop, "kırılmak" kavramı |
| Akan bant | Kelimeler yatay bir bant hâlinde kayar (ticker) | Hızlı rap satırları |
| Şekil eşleme | Kelimeyi çevreleyen daire büyüyüp yeni sahnenin çerçevesi olur | Bölüm geçişi |

**Yerleşimler (ekran düzenleri)**

1. **Merkezde tek kelime:** Kahraman kelime ekranı kaplar. Nakaratın vurucu anları.
2. **Yığın:** Satır, farklı boyutlarda kelimelerle sola hizalı bloklar hâlinde. Poster gibi görünür.
3. **Dağınık 3D:** Kelimeler farklı derinliklerde durur; kamera arada süzülür.
4. **Dairesel:** Satır bir çemberin etrafına yazılır ve yavaşça döner.
5. **Çapraz:** Satır 15–30° eğik, ekranı çaprazlama keser. Enerji katar.
6. **Bölünmüş ekran:** İki kelime ekranın iki yarısında, aynı anda girer. Karşıtlıklar için ("sen / ben").
7. **Kenar dikey:** Küçük kelimeler ekran kenarı boyunca dikey; ortada büyük kelime.
8. **Yankı ızgarası:** Aynı kelime ekranda 6–12 kez tekrarlanır, biri vurgulu. Kelimenin kopyalandığı bir kinetik tipografi tasarımı Codrops'ta örnek olarak var ([Codrops](https://tympanus.net/codrops/tag/typography/page/2)).
9. **Dev arka kelime:** Bir kelime çok büyük ve soluk şekilde arkada durur; satır küçük ve önde akar.

**Takip eden semboller**

Bu katman yazıya "birisi elle düzenlemiş" hissini veren küçük grafiklerdir. Hepsi SVG yollarıyla çizilir ve kelimenin konumuna bağlanır.

- **Daire çizme:** Kahraman kelimenin etrafına elle çizilmiş gibi bir halka çizilir.
- **Altını karalama:** Kelimenin altına rastgele bir karalama çizilir. Codrops'un ücretsiz GSAP eklentileriyle yaptığı demolardan biri tam bu: DrawSVG ile rastgele alt çizgi ([Codrops](https://tympanus.net/codrops/?p=93244)).
- **Zıplayan top:** Bir nokta kelimeden kelimeye zıplar, her inişi vuruşa denk gelir. Karaoke'nin klasiği.
- **Yol üzerinde yürüyen sembol:** Yıldız, kalp, ok gibi bir sembol bir eğri boyunca kelimeye gider. GSAP MotionPath bir öğeyi SVG yolu üzerinde taşıyor ve yöne göre döndürebiliyor ([ICS MEDIA](https://ics.media/en/entry/220826/)).
- **Fosforlu kalem:** Kelimenin arkasından bir renk şeridi geçer.
- **Köşe parantezleri:** Vizör gibi dört köşe kelimeye kilitlenir.
- **Yörünge parçacıkları:** Kelimenin etrafında küçük noktalar döner.
- **Parıltılar:** Kelimenin kenarlarında küçük yıldız parlamaları.

Aynı anda en fazla bir takip eden sembol kullanılır. Bir sembol bir bölüm boyunca "karakter" olarak kalabilir; böylece tekrar eden bir motif oluşur.

## Kamera hareketleri

Kamera, yazıdan bağımsız ikinci bir ritim katmanıdır. Yazı kelimeyi, kamera vuruşu ve bölümü takip eder. Sahne 3D (Three.js) olduğu için tüm hareketler gerçek kamera hareketidir, 2D ölçekleme taklidi değil.

| Hareket | Ne olur | Tetikleyici |
| --- | --- | --- |
| Zoom punch | Kamera bir anlığına %3–8 yaklaşıp geri döner | Her kick ya da vuruş |
| Yavaş itme (push-in) | Kamera satır boyunca hissedilmeyecek kadar yavaş yaklaşır | Verse, gerilim kurma |
| Geri çekilme | Kamera uzaklaşıp tüm satırı gösterir | Satır sonu, nefes anı |
| Crash zoom | Çok hızlı ve sert yaklaşma | Drop, kahraman kelime |
| Whip pan | Kamera hareket bulanıklığıyla yana savrulur, yeni kelimede durur | Satır geçişi |
| Roll (yatma) | Kamera kendi ekseninde 10–20° yatar, sonra düzelir | Nakarat içi geçişler |
| Tam tur | Sahne 360° döner | Bölüm geçişi, en fazla birkaç dakikada bir |
| Yörünge | Kamera kelimenin etrafında yavaşça döner, yazı 3D derinlik kazanır | Uzun tutulan notalar |
| Odak kaydırma | Alan derinliği ön plandan arka plana kayar | Duygusal geçişler |
| Sarsıntı | Gürültü tabanlı, giderek sönen titreşim | Drop, "patlamak", "yıkılmak" |
| El kamerası kayması | Her zaman açık, çok düşük genlikli gürültü | Sahnenin hiç donuk durmaması için |
| Paralaks | Kat katmanlar farklı hızlarda kayar | Arka plan ve süs katmanları |
| Donma (hit-stop) | Görüntü 2–4 kare durur, sonra devam eder | En sert vuruşlar |

**Sarsıntı nasıl kodlanır**

Oyun dünyasının standardı olan "trauma" yöntemi kullanılacak. Squirrel Eiserloh'un GDC konuşmasına dayanan bu yöntemde ([Bevy örneği](https://bevy.org/examples/camera/2d-screen-shake/)):

- 0–1 arası bir "trauma" değeri tutulur. Her sert olay bu değeri artırır, zamanla kendiliğinden azalır.
- Sarsıntı genliği trauma'nın karesidir. Doğrusal artan sarsıntı vuruş hissi vermez; kare alındığında hafif olaylar az, büyük olaylar sert sallar.
- Kayma değerleri rastgele sayı yerine gürültü fonksiyonundan (Perlin/simplex) okunur. Rastgele titreme yapay görünür; gürültü gerçek bir darbenin organik salınımını verir ([gamejuice](https://gamejuice.pages.dev/articles/screen-shake-guide)).
- Sarsıntı hem konum hem roll açısına uygulanır ve bir üst sınırla kısıtlanır.

Aynı trauma mantığı diğer efektlere de bağlanabilir: trauma yükseldiğinde renk kayması ve flash da artar. Böylece tek bir sayı bütün "darbe" hissini yönetir.

**Kamera kuralları**

- Büyük bir hareketten önce küçük bir ters hareket (antisipasyon) gelir: zoom-in'den önce hafif geri çekilme. After Effects eğitimleri de büyük animasyon öncesi antisipasyon anahtar kareleri ve salınımlı taşma (overshoot) öğretiyor ([Noble Desktop](https://www.nobledesktop.com/learn/after-effects/text-animation-rotating-layers-in-3d)).
- Kamera ile yazı aynı anda büyük hareket etmez. Kamera büyük hareket ediyorsa yazı sabit durur, ya da tersi.
- Tam tur, crash zoom ve dünya dönüşü gibi "büyük" hareketlerin her birinin bekleme süresi (cooldown) vardır. Böylece etkisini kaybetmez.

## Filtreler ve post-processing

Filtreler tek tek seçilmez; birkaç filtreden oluşan hazır "look"lar seçilir ve şarkı boyunca sabit kalır. Bu, edit'e tutarlı bir renk ve doku kimliği verir. Vuruşta sadece şiddetleri oynar.

Temel araç Three.js için [pmndrs/postprocessing](https://github.com/pmndrs/postprocessing) kütüphanesi. Verilen efekt kombinasyonunu tek bir EffectPass'te otomatik birleştirdiği için çok sayıda efekti düşük maliyetle üst üste koyabiliyor ([react-postprocessing](https://react-postprocessing.docs.pmnd.rs/introduction)). Hazır gelen efektler arasında bloom, renk kayması, glitch, gürültü, vignette, LUT, ton eşleme, tilt-shift, pikselleştirme, tarama çizgisi, nokta ekran ve şok dalgası var ([efekt listesi](https://react-postprocessing.docs.pmnd.rs/llms.txt)).

**Filtre kutusu**

| Filtre | Görsel etkisi | Vuruşa bağlanan parametre |
| --- | --- | --- |
| Bloom | Parlak kısımlar taşar, neon hissi | Yoğunluk, kick'te artış |
| Renk kayması (RGB split) | Kırmızı-mavi kanallar ayrılır | Kayma miktarı, trauma ile |
| Film grain | Hafif kumlanma, sinematik doku | Sabit, düşük |
| Vignette | Kenarlar kararır, göz merkeze gider | Sabit |
| Glitch | Bloklar hâlinde kayma ve bozulma | Sadece seçili anlarda, 100–300 ms |
| Hareket izi | Hızlı hareket eden yazı arkasında iz bırakır ([Codrops](https://tympanus.net/codrops/demos/?author=georgi)) | İz uzunluğu |
| Renk derecelendirme (LUT) | Tüm görüntüye film rengi verir | Sabit, bölümde değişebilir |
| Şok dalgası | Ekrandan halka şeklinde dalga geçer | Drop ve en sert kick |
| Flash | Ekran bir anlığına beyazlar | Kahraman kelime, en fazla 300 ms |
| Tarama çizgisi + gürültü | Eski TV / VHS | Sabit |
| Nokta ekran (halftone) | Gazete baskısı dokusu | Sabit |
| Pikselleştirme | Retro, 8-bit | Bölüm geçişinde kısa süre |
| Tilt-shift / alan derinliği | Minyatür, odak hissi | Odak kaydırma ile |

**Hazır look'lar (başlangıç seti)**

1. **Sinema:** sinema bantları, film grain, teal-orange LUT, vignette. Balâd ve duygusal parçalar.
2. **Neon gece:** güçlü bloom, renk kayması, koyu mavi-mor LUT. Elektronik, synthwave.
3. **VHS:** tarama çizgisi, gürültü, renk kayması, hafif glitch. Lo-fi, nostaljik.
4. **Rüya:** yumuşak bloom, ışık sızıntıları, pastel LUT, hafif bulanıklık. Dream pop, akustik.
5. **Ham:** yüksek kontrast, siyah-beyaz, sert grain, glitch. Rap, rock.
6. **Kağıt:** nokta ekran, kağıt dokusu, sıcak LUT, el çizimi süslerle uyumlu. Indie, folk.
7. **Temiz:** hiç filtre yok, sadece hafif bloom. Pop.

**Filtre kuralları**

- Bir look'ta en fazla 4–5 filtre açık olur.
- Okunabilirlik önce gelir: renk kayması ve glitch yazı okunurken (kelimenin ilk 150 ms'si hariç) düşük tutulur.
- CapCut'ın lyric önerisi de aynı yönde: hafif glow, yumuşak kayma ya da kontrollü motion blur derinlik katar, ama efekt mesajın önüne geçmemeli ([CapCut](https://www.capcut.com/resource/lyric-video-maker-ai-powered)).

## Arka plan sistemi

Arka plan tek bir video ya da resim değil, dört katmanlı ve tamamen kodla çizilen bir sahnedir. Şarkı başında bir taban sahne seçilir; bölümler değişince parametreleri (renk, hız, yoğunluk) kayar; sadece büyük bölüm geçişlerinde sahnenin kendisi değişir.

**Katmanlar (arkadan öne)**

1. **Taban shader:** Tüm ekranı kaplayan akışkan renk alanı (gradyan, duman, sıvı).
2. **Parçacık alanı:** Binlerce nokta; sese tepki verir.
3. **Motif nesneleri:** Kavram sözlüğünden gelen sahne objeleri (yağmur damlaları, yıldızlar, ışık bokeh'leri).
4. **Derinlik sisi:** Yazı ile arka plan arasında kontrastı koruyan hafif sis veya karartma.

**Başlangıç sahne kütüphanesi (14 sahne)**

| Sahne | Teknik | Ruh hali |
| --- | --- | --- |
| Akışkan gradyan | Hareketli mesh gradyan + grain | Nötr, pop, her şeye uyar |
| Duman / nebula | fbm gürültü, domain warping | Gizemli, rüya |
| Sıvı metal | Domain warping + yansıma | Elektronik, lüks |
| Yıldız alanı | 3D noktalar, kameraya doğru akış | Gece, uzay, özgürlük |
| Hiperuzay tüneli | Halkalar + hız çizgileri | Build-up, drop |
| Curl-noise parçacıklar | GPU parçacık simülasyonu | Her enerjide, çok yönlü |
| Yağmurlu cam | Damla izleri + bulanık ışıklar | Hüzün, özlem |
| Okyanus | Dalga yüzeyi shader | Huzur, deniz kavramları |
| Şehir bokeh | Bulanık ışık daireleri | Gece, yalnızlık, R&B |
| Aurora | Dikey ışık perdeleri | Duygusal yükseliş |
| Kaleydoskop | Ayna simetrisi | Psikedelik, festival |
| Metaball | Birleşip ayrılan damlalar | Oyunbaz, pop |
| Kağıt / halftone | Doku + nokta deseni | Indie, folk, el çizimi |
| Işık huzmeleri | God rays | Yüce, gospel, final |

**Hazır kaynaklar**

- [Paper Shaders](https://www.mintlify.com/paper-design/shaders): Bağımlılığı yok, saf WebGL2; her shader tek bir fragment shader metni. Mesh gradyan, grain gradyan, duman halkası, metaball, sıvı metal, halftone, dithering, işık huzmeleri gibi onlarca hazır arka plan içeriyor ([21st.dev listesi](https://21st.dev/@paper-design)). Kodu kullanılırsa LICENSE ve NOTICE dosyaları korunmalı ([README](https://raw.githubusercontent.com/paper-design/shaders/main/README.md)).
- [Codrops ses tepkili parçacıklar](https://tympanus.net/codrops/2023/12/19/creating-audio-reactive-visuals-with-dynamic-particles-in-three-js/): Three.js'te müziğe tepki veren parçacık sistemi; curl noise ile organik, girdaplı hareket. Bizim parçacık katmanımızın doğrudan örneği.
- [Vanta.js](https://github.com/tengbao/vanta): Dalga, kuşlar, bulutlar, noktalar, küre, halkalar gibi hazır 3D arka planlar ([özet](https://docsearch.algolia.com/mcp/docs/repo/tengbao/vanta)). Eski bir Three.js sürümüne bağlı; doğrudan kullanmak yerine fikir kaynağı olarak alınmalı.
- [Shader Park](https://tympanus.net/codrops/2023/02/07/audio-reactive-shaders-with-three-js-and-shader-park/): GLSL bilmeden JavaScript benzeri bir dille ses tepkili shader yazmaya yarıyor. Yeni sahne denemeleri için hızlı bir yol.

**Sese tepki eşlemesi**

| Ses özelliği | Arka planda ne değişir |
| --- | --- |
| Bas enerjisi (20–150 Hz) | Nabız: ölçek, parlaklık, parçacık itme kuvveti |
| Orta frekanslar | Akış hızı ve renk kayması |
| Tiz frekanslar | Küçük parıltılar, parçacık titreşimi |
| Vuruş (onset) | Tek seferlik darbe: flash, şok dalgası |
| Genel ses seviyesi (RMS) | Sahnenin genel yoğunluğu |
| Bölüm değişimi | Sahne ya da palet geçişi |

Tüm deĞrler yumuşatılarak (hızlı yükselip yavaş düşen zarf) kullanılır; aksi halde görüntü titrer.

**Sahne seçimi: enerji × ton**

|  | Minör (hüzünlü) | Majör (neşeli) |
| --- | --- | --- |
| **Yüksek enerji** | Tünel, sıvı metal, duman (koyu) | Kaleydoskop, metaball, parçacık (canlı) |
| **Düşük enerji** | Yağmurlu cam, şehir bokeh, aurora | Akışkan gradyan, okyanus, kağıt |

Kavram sözlüğü bu tablonun önüne geçebilir: şarkıda "yağmur" geçiyorsa yağmurlu cam sahnesi tercih edilir.

**Renk paleti**

Paletin en doğal kaynağı çalan şarkının albüm kapağıdır. Kapağın baskın renklerini çıkarmak, uygulamanın her şarkıda farklı ama şarkıya ait görünmesini sağlar; benzer bir açık kaynak araç (lyrics-tool) bunu yapıyor ([PyPI](https://pypi.org/project/lyrics-tool/)). Kapaktan gelen renkler, ruh haline göre doygunluk ve parlaklıkta ayarlanır.

## Kavram sözlüğü

Kavram sözlüğü, şarkının anlamını LLM olmadan yakalayan katmandır. Her kavramın Türkçe ve İngilizce anahtar kökleri, dört katmanda karşılığı ve bir önceliği vardır. Başlangıç için 150–200 kavram hedeflenir; aşağıdaki 24 kavram ilk sürümün çekirdeğidir.

| Kavram | Anahtar kökler | Yazı muamelesi | Arka plan / sahne | Süs (emoji / çizim) |
| --- | --- | --- | --- | --- |
| Ateş | yan, ateş, alev, kül / fire, burn, flame | Titreyen turuncu, alttan ısı dalgası | Sıcak palet, yükselen kıvılcım | 🔥 |
| Yağmur | yağmur, damla, ıslak / rain, drop | Harfler damlayarak akar | Yağmurlu cam | 🌧️, damla çizimi |
| Gözyaşı | ağla, gözyaş, yas / cry, tears | Yumuşak bulanıklaşma, aşağı kayma | Soğuk, mavi kayma | 😢 |
| Kalp / aşk | aşk, kalp, sev / love, heart | Nabız gibi atan ölçek | Pembe-kırmızı vurgu | ❤️, el çizimi kalp |
| Kırılmak | kır, parça, dağıl / break, shatter | Harfler çatlayıp parçalanır | Cam kırılma geçişi | 💔 |
| Düşmek | düş, çök / fall, drop | Kelime ekranın altına düşer | Kamera aşağı tilt | — |
| Uçmak / özgürlük | uç, kanat, özgür / fly, free, wings | Kelime yukarı süzülür | Yıldız alanı veya bulut | 🕊️, kuş çizimi |
| Gece | gece, karanlık, ay / night, dark, moon | İnce, aralıklı font | Koyu palet, yıldızlar | 🌙 |
| Güneş / sabah | güneş, sabah, ışık / sun, morning | Parlayıp bloom ile açılır | Işık huzmeleri, sıcak palet | ☀️ |
| Deniz | deniz, dalga, okyanus / sea, ocean, wave | Sıvı giriş, dalgalanma | Okyanus sahnesi | 🌊 |
| Şehir | şehir, sokak, cadde / city, street | Neon tabela stili | Şehir bokeh'i | 🌃 |
| Yalnızlık | yalnız, tek başına / alone, lonely | Ekranda tek, küçük kelime, bol boşluk | Seyrek parçacık | — |
| Para | para, zengin, altın / money, rich, gold | Altın renk, parlama | Altın parçacık yağmuru | 💸, 💰 |
| Hız | hız, koş, kaç / fast, run | Yatay sürüklenme, hareket izi | Tünel, hız çizgileri | ⚡ |
| Zaman | zaman, saat, dün, yarın / time, clock | Daktilo, saat ibresi dönüşü | Yavaşlama | ⏳ |
| Rüya | rüya, hayal / dream | Bulanıktan netleşme | Nebula, pastel | ☁️ |
| Dans | dans, oyna / dance | Vuruşta zıplayan harfler | Kaleydoskop | 💃 |
| Öfke | öfke, nefret, savaş / anger, hate, war | Sert glitch, sarsıntı | Kırmızı-siyah, yüksek kontrast | — |
| Gülümseme | gül, mutlu, neşe / smile, happy | Yaylanarak giriş | Canlı, majör palet | 😊 |
| Yol / gitmek | yol, git, uzak / road, go, away | Kelime perspektifte uzaklaşır | Kamera ileri iter | 🛣️ |
| Yıldız | yıldız, parla / star, shine | Kenarlarda parıltı | Yıldız alanı | ✨ |
| Ev / anne | ev, anne, aile / home, mom | Sıcak, el yazısı | Kağıt dokusu | 🏠 |
| Rakam | sayılar, "bir", "üç" / numbers | Sayı dev ve kalın | — | — |
| Soru | satır sonunda "mi, mı", "?" | Yazı hafif eğik, soru işareti büyük | — | ❓ |

**Eşleştirme yöntemi**

- Türkçe aşamasında: Türkçe eklemeli bir dil olduğu için kelimeler köke indirgenir: "yanıyorum", "yanar", "yandık" hepsi "yan" köküne eşleşir. İlk sürümde kök listesiyle önek eşleşmesi yeterli; sonra Türkçe için bir kök bulucu (stemmer) eklenebilir.
- Kısa kökler yanlış eşleşme yapabilir ("yan" → "yanlış"). Bu yüzden her kök için bir dahil etme ve bir hariç tutma listesi tutulur.
- Bir satırda birden fazla kavram varsa öncelik puanı yüksek olan kazanır. Bir kavram şarkıda 3+ kez geçiyorsa şarkının "ana motifi" olur ve arka plan sahnesini belirler.
- Kavram muamelesi sınırlı kullanılır: satır başına en fazla bir kavram efekti, özel emoji en fazla 8–10 saniyede bir. Aksi halde görsel gürültüye döner.

## Emoji, ikon ve çizim kütüphaneleri

Üç tür süs kullanılacak: animasyonlu emojiler (hazır hareketli), statik ikon/emoji (bizim kodumuzla hareket eder) ve el çizimi görünümlü grafikler. Hepsi ücretsiz kaynaklardan gelir; kişisel kullanımda lisanslar sorun çıkarmaz, ama uygulama dağıtılırsa atıf gerekenler için bir "Krediler" ekranı eklenir.

| Kütüphane | İçerik | Format | Lisans |
| --- | --- | --- | --- |
| [Noto Animated Emoji](https://googlefonts.github.io/noto-emoji-files/) (Google) | Animasyonlu emoji alt kümesi | Lottie JSON, WebP, GIF | CC BY 4.0 ([Google](https://developers.googleblog.com/2022/09/updates-to-emoji-new-characters-animation-colors-and-more.html?m=1)) |
| [Fluent Emoji](https://github.com/microsoft/fluentui-emoji-animated) (Microsoft) | 1.500'den fazla 3D emoji; bir kısmı animasyonlu | 3D PNG, 256 px animasyonlu PNG | MIT ([fluent-emoji](https://github.com/ciffelia/fluent-emoji)) |
| [OpenMoji](https://openmoji.org/faq) | 4.000'den fazla düz çizgi stil emoji ve ikon | SVG, PNG | CC BY-SA 4.0: atıf zorunlu, değiştirilen hali aynı lisansla paylaşılır |
| [Iconify](https://iconify.design/docs/) | 200'den fazla setten 275.000'in üzerinde ikon; tek API | SVG | Her set kendi açık lisansıyla |
| [Open Doodles](https://www.opendoodles.com/about) | El çizimi insan ve nesne illüstrasyonları | SVG, PNG | CC0 (hiçbir kısıtlama yok) |
| [dddoodle](https://fffuel.co/dddoodle) | 120'den fazla el çizimi karalama ve doodle | SVG | CC BY |
| [Rough.js](https://roughjs.com/) | Her şekli el çizimi gibi gösteren 9 KB'lık kütüphane | Canvas ve SVG | MIT ([GitHub](https://github.com/runtus/rough)) |
| [LottieFiles](https://lottiefiles.com/) | 800.000'den fazla animasyon; ücretsiz olanlar ticari kullanıma açık ([lisans](https://help.lottiefiles.com/animation-licensing-basics-)) | Lottie, dotLottie | Lottie Simple License |

**Hangi kütüphane ne için**

- **Duygu emojileri (😢, ❤️, 🔥):** Noto Animated Emoji. Lottie olduğu için çalışma anında renk, ölçek ve opaklık programla değiştirilebiliyor ([Noto docs](https://googlefonts.github.io/noto-emoji-files/?emoji=emoji_u1fa99)). Ekranda kendi içinde hareket eder, biz sadece konum ve giriş-çıkışı veririz.
- **3D, parlak görünüm:** Fluent Emoji 3D. Neon ya da pop look'larda daha iyi durur. Parçacık olarak da kullanılır: "para" geçince 💸 yağmuru.
- **Çizgi stil ikonlar:** OpenMoji ve Iconify. Kağıt ve indie look'larda, düz renk ve ince çizgiyle uyumlu.
- **El çizimi süsler:** Open Doodles ve dddoodle hazır çizimler; Rough.js ise kelimenin etrafına daire, alt çizgi, ok, yıldız gibi şekilleri her seferinde biraz farklı (elle çizilmiş gibi) üretir.
- **Özel animasyonlar:** LottieFiles'tan seçilmiş az sayıda (20–40) animasyon: kıvılcım patlaması, kalp atışı, konfeti, yağmur damlası.

**Kelimeyi çizime dönüştürme hattı**

Kavram sözlüğünde "çizim" karşılığı olan bir kelime geldiğinde şu adımlar çalışır:

1. Kavramın ikonu Iconify'dan SVG yolu olarak alınır (örneğin bir kuş ya da kalp).
2. Yol, Rough.js ile el çizimi gibi titrek çizgilere dönüştürülür.
3. Çizgiler kalemle çiziliyormuş gibi sırayla belirir (stroke-dashoffset animasyonu veya GSAP DrawSVG).
4. Çizim, kelimenin yanındaki boş alana yerleşir, birkaç saniye hafifçe sallanır ve silinerek kaybolur.

Böylece tek bir ikon seti, binlerce farklı "elle çizilmiş" süse dönüşür ve her şarkıda biraz farklı görünür.

**Yerleştirme kuralları**

- Süs, yazının okunduğu alana asla girmez; kelimenin sınır kutusunun dışındaki boş bölgelere (köşeler, kelimenin üstü/yanı) yerleşir.
- Aynı anda ekranda en fazla bir büyük süs veya bir parçacık yağmuru olur.
- Süsün giriş ve çıkışı kelimeyle senkronludur: kelimeyle birlikte "pop" ile girer, satır bitince çıkar.
- Emoji boyutu kahraman kelimenin yüksekliğinin %40–70'i arasındadır.

## Teknik yığın ve kütüphaneler

Uygulama, Mac'te çalışan bir Tauri masaüstü uygulaması içinde Vite + TypeScript ile yazılan tek bir WebGL sahnesidir. Aşağıdaki kütüphanelerin hepsi ücretsiz ve açık kaynaktır.

| Katman | Kütüphane | Neden |
| --- | --- | --- |
| 3D sahne | Three.js | Kamera, ışık, parçacık ve shader'lar için standart |
| Yazı çizimi | [troika-three-text](https://cdn.jsdelivr.net/npm/troika-three-text@0.52.4/README.md) | SDF ile her boyutta keskin yazı; font dosyasını doğrudan okur, kerning ve ligatürü doğru yapar, ağır işi web worker'da yapar ([detay](https://www.skypack.dev/view/troika-three-text)) |
| Animasyon zaman çizelgesi | [GSAP](https://gsap.com/blog/3-13/) | Webflow satın aldıktan sonra SplitText, MorphSVG dahil tüm eklentileri ücretsiz oldu |
| GSAP eklentileri | SplitText, ScrambleText, DrawSVG, MorphSVG, MotionPath, CustomEase ([liste](https://gsap.com/docs/v3/Plugins.md)) | Harf bölme, çözülme efekti, çizim animasyonu, şekil dönüşümü, yol takibi |
| Post-processing | pmndrs/postprocessing | Bloom, renk kayması, grain, glitch, LUT; tek pass'te birleşir |
| Arka plan shader'ları | Paper Shaders + kendi GLSL kodumuz | Hazır mesh gradyan, grain, metaball; üzerine kendi sahnelerimiz |
| Animasyonlu emoji | [dotlottie-web](https://unpkg.com/@lottiefiles/dotlottie-web@0.81.0/README.md) | Lottie ve dotLottie oynatıcı |
| El çizimi şekiller | Rough.js | Daire, alt çizgi, ok ve ikonları el çizimi gibi üretir |
| Şarkı analizi | [Essentia.js](https://essentia.upf.edu/essentiajs) | Tarayıcıda WebAssembly ile BPM, vuruş, ton, onset ve bölümleme ([özellikler](https://essentia.upf.edu/)) |
| Canlı ses özellikleri | Web Audio AnalyserNode (FFT) | Bas, orta, tiz enerji ve RMS her karede |
| Sözler | LRCLIB | Ücretsiz, senkron satır zamanları |
| Çalan şarkı | mediaremote-adapter | Apple Music'te çalan şarkı, süre, konum ve albüm kapağı |

Essentia.js'in lisansı kişisel kullanım için sorun değil; uygulama ileride satılırsa lisans koşulları ayrıca kontrol edilmeli ([lisans](https://essentia.upf.edu/licensing_information.html)).

**Ses yakalama ve analiz zamanı**

Apple Music şarkıları şifreli (DRM) olduğu için şarkının ses dosyasına erişilemez; ses ancak çalarken, bilgisayarın ses çıkışından yakalanır. İki yol var: macOS'un Core Audio process tap özelliğiyle sadece Music uygulamasının sesini yakalamak (en temiz yol, yerel kod gerektirir) ya da BlackHole gibi sanal bir ses cihazını giriş olarak kullanmak (en kolay yol, ilk deneme için). Bu yüzden BPM, vuruş ve enerji şarkının başında tamamı bilinmez; ilk 5–10 saniyede canlı tahmin edilir ve çalarken güncellenir. Şarkı bölümleri ise sesten değil sözlerden çıkarılır: tekrar eden satır grupları nakarattır.

**Kelime zamanlaması (en kritik teknik adım)**

LRCLIB çoğunlukla satır bazlı zaman verir. Kelime bazlı zamanlama şöyle üretilir:

1. Satırın süresi, kelimelerin hece sayılarına göre pay edilir.
2. Canlı sesten tahmin edilen vuruş ızgarasına ve onset zamanlarına her kelime en yakın noktaya "yapıştırılır" (quantize), en fazla ±120 ms kaydırılarak.
3. Uzun tutulan son kelime, satırın kalan süresini alır ve "uzatma" efektine aday olur.

Apple Music gibi servisler kelime zamanlarını sesle sözleri hizalayan "forced alignment" ile üretiyor ([DEV](https://dev.to/vimu_kale_4b5058f002ff8b1/how-apple-music-maps-audio-to-lyrics-the-engineering-behind-real-time-lyric-sync-4fin)). Bizim hece + quantize yöntemimiz bunun basit bir yaklaşımı; ileride yerel bir hizalama modeli eklenebilir.

## Çeşitliliği sağlayan kural motoru ve yapım sırası

Kural motoru iki aşamada çalışır. Şarkı başladığında sözlerden satır satır bir "edit planı" üretir (kahraman kelimeler, kavramlar, bölümler, yerleşimler); vuruşa bağlı zamanlama ve şiddetler ise çalarken canlı sesten tamamlanır. Çalışma anında sadece bu plan oynatılır ve canlı ses (bas, vuruş) şiddetleri oynatır. Plan, şarkı adı + sanatçıdan üretilen bir seed ile üretildiği için aynı şarkı her seferinde aynı kimlikte oynar.

**Plan nasıl üretilir**

1. **Analiz:** Bölümler sözlerden çıkarılır (tekrar eden satır grupları nakarattır). BPM, vuruş, ton (majör/minör) ve enerji ilk saniyelerde canlı sesten tahmin edilip çalarken güncellenir.
2. **Şarkı kimliği:** Enerji × ton tablosundan taban sahne, albüm kapağından palet, ruh haline göre look ve font ailesi seçilir. Ana motif kavramı varsa sahneyi o belirler.
3. **Kahraman kelime:** Her satırda kelimelere puan verilir: bağlaç veya zamir değilse +, uzunsa +, şarkıda tekrar ediyorsa (hook) +, kavram sözlüğünde varsa ++, satır sonundaysa +, vuruşa denk geliyorsa +. En yüksek puanlı kelime kahraman olur.
4. **Hareket seçimi:** Her satır için yerleşim, giriş hareketi, geçiş, kamera ve süs, o anki bölüme ve enerjiye uygun havuzlardan ağırlıklı rastgele (seed'li) seçilir.
5. **Kontrol:** Plan okunabilirlik ve tekrar kurallarından geçirilir; kuralı bozan seçim yeniden çekilir.

**Çeşitlilik kuralları**

- **Tekrar cezası:** Aynı giriş hareketi son 4 satırda, aynı yerleşim son 3 satırda kullanıldıysa seçilme olasılığı düşer.
- **Büyük hareket bütçesi:** Her bölümün sınırlı sayıda "büyük hareket" hakkı vardır (tam tur, dünya dönüşü, crash zoom, parçalanma). Verse'te 0–1, nakaratta 2–3, drop'ta 3–4.
- **Aynı anda tek büyük şey:** Yazı, kamera ve süs katmanlarından aynı anda yalnızca biri büyük hareket eder.
- **Tekrar eden nakarat, tanıdık ama farklı:** Nakarat her geldiğinde aynı yerleşim ve renkleri korur (tasarlanmış hissi), ama kamera ve geçişler değişir (sıkıcı olmaması için). Son nakarat en yoğun versiyondur.
- **Nefes anları:** Satır aralarında 1 vuruştan uzun boşluk varsa ekran boşaltılır; sadece arka plan ve kamera süzülür.
- **Yoğunluk eğrisi:** Efekt şiddetleri şarkının enerji eğrisini izler; şarkı başında sakin başlar, finalde zirve yapar.

**Yapım sırası**

1. **Altyapı:** Çalan şarkıyı tespit, LRCLIB'den sözler, Essentia.js ile analiz, kelime zamanlaması. Sonucu gösteren basit bir hata ayıklama ekranı.
2. **Yazı motoru:** troika-three-text ile 6 giriş hareketi, 3 yerleşim ve kahraman kelime seçimi. İlk kez "edit gibi" göründüğü aşama.
3. **Kamera ve filtre:** 6 kamera hareketi, trauma sarsıntısı, 3 look.
4. **Arka plan:** 4 sahne, sese tepki ve albüm kapağından palet.
5. **Anlam katmanı:** 50 kavramlık sözlük, Noto emojileri, Rough.js çizim hattı ve takip eden semboller.
6. **Genişletme:** 24 giriş, 10 geçiş, 14 sahne, 7 look, 150+ kavram. Her aşamadan sonra aynı 10 şarkıyla "sıkılıyor muyum" testi.

**Alınan kararlar**

- **Platform:** Bilgisayarlar için masaüstü uygulaması (önce Mac); tam ekran çalışır.
- **Dil önceliği:** İlk hedef, İngilizce şarkılarda kusursuz sonuç. Kavram sözlüğü, kelime zamanlaması ve kahraman kelime kuralları önce İngilizce için ayarlanır; Türkçe ve diğer diller sonraki aşamadır.
- **Fontlar:** Türkçe karakter desteği zorunlu değil. Her fontun desteklediği karakterler, font dosyasının karakter tablosundan (cmap) otomatik okunur. Çalan şarkının sözlerinde fontta olmayan bir karakter varsa (ör. ğ, ş, ı, İ), o font o şarkı için kilitlenir ve seçim havuzundan çıkar. Dile özel font setleri sonra eklenecek.

## Kaynaklar

- [Visual Lyrics: Generating Animated Text for Music Lyric Videos](https://augmented-design-capability-studio.github.io/assets//publications/2026-03-visual-lyrics/visual-lyrics.pdf)
- [How Apple Music maps audio to lyrics (DEV)](https://dev.to/vimu_kale_4b5058f002ff8b1/how-apple-music-maps-audio-to-lyrics-the-engineering-behind-real-time-lyric-sync-4fin)
- [Understanding Typography in Motion Design (Graduate School USA)](https://www.graduateschool.edu/learn/premiere-pro/typography-motion-design)
- [Typography for Motion Graphic Design (Videomaker)](https://www.videomaker.com/article/c3/18022-typography-for-motion-graphic-design/)
- [How to Make Kinetic Typography That Remains Readable (CapCut)](https://www.capcut.com/features/how-to-make-kinetic-typography-capcut-workflow)
- [Kinetic typography (webiano)](https://webiano.digital/knowledge-base/video/motion-graphics-vfx/kinetic-typography/)
- [Animating text (Adobe After Effects)](https://helpx.adobe.com/ca/after-effects/desktop/animating-text/text-animation/animating-text.html)
- [Text Animation: Rotating Layers in 3D (Noble Desktop)](https://www.nobledesktop.com/learn/after-effects/text-animation-rotating-layers-in-3d)
- [GSAP SplitText](https://gsap.com/docs/v3/Plugins/SplitText/?page=1) · [GSAP 3.13: tüm eklentiler ücretsiz](https://gsap.com/blog/3-13/) · [GSAP eklenti listesi](https://gsap.com/docs/v3/Plugins.md)
- [From SplitText to MorphSVG: 5 Creative Demos (Codrops)](https://tympanus.net/codrops/?p=93244)
- [3D Typing Effects with Three.js (Codrops)](https://tympanus.net/codrops/2022/11/08/3d-typing-effects-with-three-js/)
- [Creating Audio-Reactive Visuals with Dynamic Particles (Codrops)](https://tympanus.net/codrops/2023/12/19/creating-audio-reactive-visuals-with-dynamic-particles-in-three-js/)
- [Audio Reactive Shaders with Three.js and Shader Park (Codrops)](https://tympanus.net/codrops/2023/02/07/audio-reactive-shaders-with-three-js-and-shader-park/)
- [Bevy 2D screen shake örneği](https://bevy.org/examples/camera/2d-screen-shake/) · [Screen Shake Guide (gamejuice)](https://gamejuice.pages.dev/articles/screen-shake-guide)
- [pmndrs/postprocessing](https://github.com/pmndrs/postprocessing) · [react-postprocessing efekt listesi](https://react-postprocessing.docs.pmnd.rs/llms.txt)
- [troika-three-text](https://cdn.jsdelivr.net/npm/troika-three-text@0.52.4/README.md)
- [Paper Shaders](https://www.mintlify.com/paper-design/shaders) · [Vanta.js](https://github.com/tengbao/vanta)
- [Essentia.js](https://essentia.upf.edu/essentiajs)
- [Noto Animated Emoji](https://googlefonts.github.io/noto-emoji-files/) · [Fluent Emoji Animated](https://github.com/microsoft/fluentui-emoji-animated) · [OpenMoji FAQ](https://openmoji.org/faq) · [Iconify](https://iconify.design/docs/)
- [Open Doodles](https://www.opendoodles.com/about) · [dddoodle](https://fffuel.co/dddoodle) · [Rough.js](https://roughjs.com/)
- [LottieFiles lisansı](https://help.lottiefiles.com/animation-licensing-basics-) · [dotlottie-web](https://unpkg.com/@lottiefiles/dotlottie-web@0.81.0/README.md)
