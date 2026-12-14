# Genişletme paketi — HAREKET kataloğu (araştırma, 10 Ara 2026)

Kapsam: kelime/satır girişleri ve çıkışları, bölüm ve satır geçişleri, kamera hareketleri ve kamera dilleri, yerleşimler, satır/bölüm koreografisi ve yeni "an" türleri.
Bu belge yalnız öneridir; kod değişmedi. Kimlikler İngilizce, metin Türkçe. Hiçbir şarkı sözü alıntılanmadı.

**Ölçüt (kullanıcı kuralı):** yalnız işinin ehli kaynaklar. Her öğe bir ustanın tekniğinden ilke olarak türetildi, kopya değil. Şablon/preset kokan her şey elendi (bkz. §8 "Bilinçli olarak alınmayanlar").

**Mevcut katalog (çakışma kontrolü için):**
- Girişler (24): blur-in, drop-bounce, echo-trail, elastic-pop, flip-3d, from-afar, from-behind-camera, glitch-in, letter-rise, liquid, mask-up, outline-fill, random-letters, rise-tilt, scramble, slice-in, slide-blur, spin-in, split-center, sweep-reveal, tracking-in, turn-y, typewriter, zoom-punch.
- Geçişler (10): push, morph, journey, world-turn, fly-through, stack-collapse, card-flip, shatter, ticker, shape-match.
- Yerleşimler (14): center-hero, circular, diagonal, echo-grid, edge-vertical, giant-back, scatter-3d, split, stack, trail (+ yardımcılar).
- Kamera (16 dosya): arc, boom, crash-zoom, dolly-zoom, drift, dutch-in, handheld, pull-back, push-in, rack-focus, roll, step-zoom, whip-pan, zoom-punch.

---

## 0. Kaynaklardan çıkan ilkeler (özet)

1. **Ye / Kanye: azaltma bir eylemdir.** Yeezus turnesinin dağı Jodorowsky'nin *The Holy Mountain*'ından geldi, sahne "modernist opera" gibi heykelsi ve çıplaktı (Es Devlin, Virgil Abloh, Vanessa Beecroft). Donda stadyum etkinliklerinde koca stadyumda tek figür, tek ev maketi ve tek ışık vardı. *ye* lyric videoları albüm kapağını ve albümün fontunu aynen kullandı, neredeyse hareketsizdi. *The Life of Pablo* (Peter De Potter) düz grotesk yazıyı (Helvetica/Arial tartışmalı) üç sıra halinde çapraz basamaklarla dizdi ve hardcore flyer kolajını çağırdı. Ye'nin kendi sözüyle müzik görselin kendisi ("The music is the visuals", Clash). Bizim için çıkarım: **"hiçbir şey yapmamak" bir seçenek olmalı**: hareketsiz kesme, uzun karanlık, tek ışık, küçük yazı ve dev boşluk. Şu an kataloğumuzdaki her şey bir şey yapıyor.
2. **Saul Bass (Psycho): grafik eleman yazıyı taşır.** Beyaz çubuklar yazıyı getirir ve götürür, birbirini asla kesmez, düzeni bozmaz. Ad dilimlenir, parçalar ayrı ayrı kayar.
3. **Kyle Cooper (Se7en): el ile kazınmış, kusurlu ama okunur.** Yazı karalama tahtasına elle kazındı, film aktarımında titretildi.
4. **Pablo Ferro: quick-cut ve titrek ince kalem.** Dakikada 125'e varan görüntü; *Dr. Strangelove* başlıklarında ince kalemle elle çizilmiş, uzun ve sallantılı harfler.
5. **Tom Kan / Gaspar Noé (Enter the Void):** harfler metalden kesilip fotoğraf kâğıdına konup elektrikle "yakıldı" (Kirlian fotoğrafı, Thorsten Fleisch). Hızlı kurgu, çok dilli afiş tipografisi.
6. **Maurice Binder (Bond), Godard ara yazıları, Barbara Kruger, Müller-Brockmann:** iris, ara kart, kırmızı bant üstünde beyaz yazı, modüler ızgara.
7. **Apple Music Sing (gerçek ürün kararları):** hece hece animasyon; arka vokaller daha küçük fontta ve ana vokalden bağımsız; uzatılan notada parlama ve dalga; düette şarkıcı değişince yazının hizası değişir.
8. **Yönetmenler:** Hype Williams'ın balıkgözü merceği (görüntü hem büyür hem bükülür, çizgi film gibi patlar). Hiro Murai / Larkin Seiple *This Is America*: altı uzun çekim, "kamera sürekli sürüklensin" ilkesi.
9. **Animasyon ilkeleri (Figma'nın Ben Hill röportajı, klasik 12 ilke):** antisipasyon, overshoot, smear karesi (bulanıklık değil, tasarlanmış tek kare).
10. **Into the Spider-Verse kapanışı ve baskı:** plaka kayması, ikişerli çekim (bunlar zaten var). Yeni olan: plakaların ayrı ayrı gelip oturması.

---

## 1. Girişler ve çıkışlar (24 öğe, etkiye göre sıralı)

Ortak not: hepsi mevcut sözleşmeye uyar (`progress` → `pose`, saf; çıkış = `phase: 'out'`). `readableAt` her yeni giriş için ölçülüp `readable.ts` tablosuna eklenmeli (Paket 8b). "Büyük" işaretli olanlar büyük hareket bütçesinden düşer.

### E1. `cut-on` / `cut-off` — hareketsiz kesme
- **Görünen:** kelime söylendiği karede tam haliyle belirir. Hareket, solma, bulanıklık yok. Çıkışta da tek karede yok olur.
- **Kaynak:** Ye'nin *ye* lyric videoları (kapak ve font, neredeyse hareketsiz), Yeezus/Donda azaltmacılığı, Godard'ın sert kesmeleri. Usta işi olmasının nedeni: kurgu zaten kesmedir; hareketsiz yazı sesin vuruşunu tek başına taşır. Yazı oynamadığında satırın ağırlığı sözün kendisine geçer.
- **Ne zaman:** raw ve editorial kitlerinde verse'in varsayılan girişi. Bir şarkının "sessiz" bölümlerinde, cinematic'te de seyrek. Enerjiden bağımsız: sakin şarkıda ağırbaşlı, sert rap'te vuruş gibi durur. Kekeleme ve bağırmada çok iyi.
- **Uygulama:** `apply` progress < 1 iken `opacity = 0`, sonra 1. Süre 0, `readableAt = 0`. Öne alma yok (`readLead` 0), kelime tam vuruşta kesilir. perGlyph değil. Büyük değil.
- **Risk:** hiç risk yok. Asıl risk can sıkıcılık: blok başına en çok %50 oranında olsun, kalan satırlarda başka bir giriş seçilsin.
- **Yenilik:** en yakını `blur-in`'in kısa sürümü, ama ondan farkı bilinçli olarak **hareketin yokluğu**. Katalogda "sıfır hareket" bir dil olarak yok.

### E2. `light-pen` — ışıkla yazma
- **Görünen:** parlak bir ışık noktası kelimeyi soldan sağa "yazar", arkasında harfler pozlanmış gibi kalır. İz bir an parlar, sonra metin rengine iner.
- **Kaynak:** Gjon Mili'nin 1949 Picasso ışık çizimleri (LIFE), uzun pozlama fotoğrafçılığı. Enter the Void'un yazıyı "ışıkla yakılmış" fiziksel bir şey olarak ele alması.
- **Ne zaman:** neon ve dreamy kitleri. Gece, araba, şehir motifleri. Tek kahraman kelimesinde ya da uzatılan kelimede (yazma süresi notanın süresine yayılır).
- **Uygulama:** `clip` ile soldan sağa açılan maske (yalnız x ekseni, `mask-up` kuralı: progress 1'de maske tamamen kalkar). Ayrıca ışık başı için yeni bir `Pose.glowHead?: number` (0..1, x konumu) alanı gerekiyor; TextLayer bu noktaya küçük bir additive sprite koyar. Maske kenarı yumuşak tutulur. perGlyph olmasına gerek yok. Büyük değil.
- **Risk:** ışık başı satırın diğer kelimelerinin üstüne taşmamalı. Odak kutusundan sprite yarıçapı kadar pay bırakılmalı.
- **Yenilik:** `sweep-reveal`'e yakın, ama ondan farkı ışıklı bir yazma kalemi olması ve izin pozlama gibi sönmesi.

### E3. `kirlian-burn` — elektrikle yakılmış harf
- **Görünen:** kelime önce yalnız titreşen, elektrik boşalması gibi bir hale (korona) olarak belirir. Hale içe çöker ve harfi doldurur. Kahramanda ilk 150 ms'de 2–3 kıvılcım çatlağı.
- **Kaynak:** Tom Kan ve Gaspar Noé, *Enter the Void* başlıkları (Thorsten Fleisch'in Kirlian elektrofotografları). Efekt dijital değil; harfler metalden kesilip elektrikle pozlandı. Bu yüzden organik ve tekrarsız.
- **Ne zaman:** neon ve raw kitleri, karanlık/elektronik/agresif mood, drop, payoff kahramanı. Verse'te yok.
- **Uygulama:** troika outline geçişi (Paket 4 `MaterialText`) korona için kullanılır. `stroke`, `blur` ve gürültülü bir outline genişliği (yeni shader uniform `u_corona`, seed + kare) birlikte oynar. Kaos yalnız ilk 150 ms. perGlyph değil. Kahramanda büyük kabul edilmez, ama aynı satırda flash ile birlikte kullanılmaz (flash sınırlayıcı).
- **Risk:** okunurluk. Korona en fazla 0.12 em dışarı taşmalı, `readableAt` ≤ 0.35 tutulmalı.
- **Yenilik:** `glitch-in` dijital bir bozulma, `outline-fill` temiz bir kontur. Bu ise fiziksel elektrik boşalması: organik, simetrisiz ve her harfte farklı.

### E4. `bass-bars` — çubuklarla taşıma
- **Görünen:** ince düz çubuklar (palet `accent`) farklı yönlerden ekrana girer, birbirini kesmeden kelimenin hizasına oturur. Kelime çubukların arasından "açılır", çubuklar aynı düzende çıkıp gider. Çıkışta tersi olur: çubuklar gelir, kelimeyi alıp götürür.
- **Kaynak:** Saul Bass, *Psycho* (1960) başlıkları. Çubuklar yazıyı içeri ve dışarı "eşlik ederek" taşır, asla kesişmez ve formasyonu bozmaz. Dilimlenmiş adlar bölünmüş kişiliği anlatır.
- **Ne zaman:** cinematic ve editorial kitleri. Gerilimli, minör, orta enerjili şarkılar. Verse'ten nakarata geçişin ilk satırı. İmza (hook) satırında ilk tekrar.
- **Uygulama:** girişin kendi geometrisi gerekiyor. Yeni bir `EntranceMeta.bars?: number` alanı açılır; TextLayer en fazla 6 düz dörtgen çizer ve pozlarını `WordTarget.bars[]` üzerinden alır. Kelime `clip` ile çubuk aralığından açılır (yalnız hareket ekseninde, progress 1'de kalkar). Büyük değil.
- **Risk:** çubuklar oturduktan sonra harf kutusuna girmemeli (§4 süs kuralı). Oturunca söner ya da kutunun dışına çekilir.
- **Yenilik:** en yakını `slice-in`. Ama `slice-in`'de kelimenin kendi dilimleri kayar. Burada yazıyı **ayrı grafik elemanlar** taşıyor ve bu elemanlar ekranda görülüyor. Bu Bass'ın asıl icadı.

### E5. `quick-cut-in` — Ferro quick-cut
- **Görünen:** kelime yerine oturmadan önce 3–5 karede farklı ölçek ve konumlarda (dev, küçük, kenarda) birer kare görünür, sonra yerine "kesilir". Hareket yok, yalnız kesmeler var.
- **Kaynak:** Pablo Ferro'nun quick-cut tekniği (*Dr. Strangelove* fragmanı: dakikada 125'e varan görüntü, 1950'lerin reklamları). Kurgunun ritmiyle anlam kurar; tween ile değil, kare kare.
- **Ne zaman:** kinetic ve raw kitleri, hızlı rap, nakarat girişi, payoff antisipasyonunun son vuruşu. Ballad'da yok. Sakin modda yok.
- **Uygulama:** saf; `progress` kare sayısına (24 fps adım) bölünür, her adımda seed'li `x/y/scale` atlaması yapılır ve son adım dinlenme pozudur. `readableAt` = son adımın başı. Ekran dışına çıkmamalı: ara pozlar da güvenli alana sınırlanmalı. Büyük değil, ama aynı satırda kamera punch'ı olmaz.
- **Risk:** flash sınırlayıcı. Büyük kelime alanının kare kare değişmesi göreli parlaklık sıçraması sayılabilir. Ara kareler opaklık 0.85 ve ölçek ≤ 2.2 ile sınırlanmalı; yanıp sönme hissi WCAG eşiğinin altında kalmalı (`flashGovernor`'a "yazı alanı" girdisi eklenmeli).
- **Yenilik:** `random-letters` ve `scramble` harf değiştirir. Bu ise **konum/ölçek kurgusu**: tween yok, yalnız kesme.

### E6. `syllable-step` — hece hece
- **Görünen:** kelime hecelerine bölünüp her hece söylendiği anda küçük bir yükselişle gelir. Uzun kelime müziğin ritmiyle parça parça kurulur.
- **Kaynak:** Apple Music Sing (2022): satır animasyonundan hece hece senkrona geçiş. Profesyonel lyric videolarda kelimeyi heceyle bölmek söyleyişi görselleştirir.
- **Ne zaman:** her kit. LRCLIB'de `syllableTimes` (hece parçaları) varsa ve kelime ≥ 3 hece, ≥ 0.6 sn sürüyorsa. Melisma dışı. Verse ve nakarat.
- **Uygulama:** perGlyph (harf mesh'leri). Heceler harf aralıklarına eşlenir (`syllableTimes` → harf indeks aralığı). `letterProgress` yerine hece zamanından ilerleme. Planla değil Director zamanıyla sürülür, ama yine saf: `params.syllableStarts[]`. Büyük değil.
- **Risk:** satır zamanlı sözlerde uygulanmaz (hece zamanı tahmini; 2. tur dersi). Hece sınırı yanlışsa kötü durur; yalnız gerçek hece parçasında.
- **Yenilik:** `typewriter` harf harf, `letter-rise` sabit stagger. Bu ise **gerçek söyleyiş zamanına** bağlı.

### E7. `split-flap` — Solari tabelası
- **Görünen:** her harf kendi hücresinde üst ve alt yarıdan oluşan bir kanatla 2–5 kez çevrilir, doğru harfte durur. Mekanik tık hissi var.
- **Kaynak:** Solari di Udine'nin split-flap tabelaları (Gino Valle tasarımı, 1956; MoMA koleksiyonunda), DIA Studio'nun kinetik tipografi kimlikleri. Gerçek bir nesnenin fiziği olduğu için şablon gibi durmaz.
- **Ne zaman:** editorial ve neon kitleri. Yolculuk, zaman, şehir, istasyon, sayı içeren satırlar (kavram: travel, time, city, road). Orta tempo.
- **Uygulama:** perGlyph. Her harf iki kopya (üst yarı/alt yarı clip). `rotX` ile kanat düşer. Ara karakterler seed'li ve fontun cmap'inden seçilir (kilit kuralı). Ara karakterler en fazla 3. Büyük değil.
- **Risk:** clip yalnız hareket sırasında. Dinlenmede tek, kırpılmamış harf kalır.
- **Yenilik:** `scramble` yerinde karakter değiştirir ve düzdür. Bu ise **fiziksel kanat dönüşü**, ve her harf kendi hücresinde.

### E8. `odometer-roll` — sayaç makarası
- **Görünen:** her harf kendi dikey şeridinde aşağıdan yukarı yuvarlanır (sayaç gibi), harfler sırayla kilitlenir. Sonda küçük bir overshoot olur.
- **Kaynak:** DIA Studio kinetik kimlikleri, mekanik sayaç tipografisi. İsviçre okulundaki "harf = hücre" fikri.
- **Ne zaman:** kinetic ve editorial. Sayı, para, zaman kavramları. Hızlı satırlarda ifade grubu olarak.
- **Uygulama:** perGlyph. `y` ofseti ve hücre `clip` (yalnız y ekseni, sonda kalkar). Harfin üstünde ve altında 1–2 seed'li hayalet harf kopyası (meta.copies). Büyük değil.
- **Yenilik:** `letter-rise` tek harfi yükseltir. Burada her hücrede **karakter şeridi** kayar.

### E9. `plate-register` — baskı plakalarının oturması
- **Görünen:** kelime üç renk plakası (palet accent/glow/mid ya da CMY) halinde farklı yönlerden ve hafif farklı zamanlarda gelir, üst üste oturunca tek renk olur. Son anda 1–2 px kayıklık kalabilir (riso kiti).
- **Kaynak:** Spider-Verse kapanış jeneriği (Art of the Title), risograf baskı. Plakaların oturması baskının ta kendisi.
- **Ne zaman:** editorial, kinetic. halftone, riso, cut-paper sahneleri ve kâğıt polaritesi. Pop, k-pop, indie.
- **Uygulama:** meta.copies = 3, her kopya bir plaka rengiyle, multiply ya da screen ile çizilir (Paket 4'teki plaka altyapısı). Gerçek kelime ancak oturunca görünür. Büyük değil.
- **Risk:** okunurluk: ilk 150 ms dışında ayrık plaka mesafesi ≤ 0.03 em.
- **Yenilik:** `echo-trail` aynı renkte iz bırakır, `glitch-in` RGB kaos üretir. Bu ise **baskı kaydı**: yönlü, renkli ve fiziksel.

### E10. `searchlight` — tek ışık
- **Görünen:** kelime karanlıkta durur, görünmez. Bir ışık konisi/yumuşak daire kelimenin üstüne gelir ve yalnız aydınlattığı kısım görünür. Işık durunca kelime tam yanar.
- **Kaynak:** Donda stadyum etkinlikleri (devasa karanlıkta tek figür, tek ışık), Yeezus turnesinin heykelsi ışıklaması (Es Devlin). Tiyatro ışığı: dikkati yönetmenin tek aracı.
- **Ne zaman:** cinematic ve raw. Break aşaması, ballad, karanlık/hüzünlü mood, bridge'in ilk satırı, outro.
- **Uygulama:** yeni bir `Pose.light?: {x, y, r}` alanı (kelime uzayında) ve shader'da yumuşak dairesel maske. Kelime dışı ışık, arka plan sahnesine `u_spot` olarak geçer (sahne de yalnız orada görünür). Büyük değil. Asıl gücü §5'teki `single-light` koreografisiyle birlikte.
- **Risk:** ışık durduktan sonra kelime tam opak olmalı; maske progress 1'de kalkar.
- **Yenilik:** `sweep-reveal` düz bir silme. Bu **ışıkla** açar ve sahneyle ortak çalışır.

### E11. `smear-snap` — smear karesiyle çarpma
- **Görünen:** kelime çok hızlı gelir. Aradaki 1–2 karede hareket yönünde uzamış bir "iz" (kelimenin 3–4 kopyası, giderek sönük) görünür. Sonra overshoot ve yerine oturma.
- **Kaynak:** klasik animasyon smear karesi (Chuck Jones / Warner), Figma'nın Ben Hill röportajındaki antisipasyon ve overshoot tanımları, Spider-Verse'in çoklu görüntü smear'ları. Smear bulanıklık değildir, tasarlanmış tek bir karedir.
- **Ne zaman:** kinetic ve bounce/hype kamera stilleri. Pop, dans, kısa ve vurgulu kelimeler (shout).
- **Uygulama:** meta.copies 3–4, yalnız 2 karede görünür (24 fps adımlı). `scaleX` **kullanılmaz** (uzatma v2 kuralının ruhu: harf biçimi bozulmaz); smear kopyalarla yapılır. Antisipasyon = ilk %12'de 0.04 em geri. Büyük değil.
- **Yenilik:** `slide-blur` sürekli bulanıklık, `echo-trail` kalıcı iz. Bu ise **tek karelik, çizilmiş hız**.

### E12. `stamp` — damga
- **Görünen:** kelime yukarıdan ekrana bastırılır. 2 karelik bir çarpma (ölçek 1.08 → 1), mürekkep dokusu eşit değil, kenarlar hafif "aç". Ufak bir trauma.
- **Kaynak:** letterpress ve linol baskı. Kuntzel+Deygas'ın *Catch Me If You Can* damga ve mühür grafikleri (Art of the Title). Barbara Kruger'in damgalanmış sloganları.
- **Ne zaman:** editorial ve raw. Olumsuzlama, emir, tek kelimelik vurgu. Kâğıt polaritesinde çok iyi.
- **Uygulama:** saf ölçek + opaklık adımı + `stroke` → 0. Mürekkep dokusu malzeme katmanında (`ink`) kahramana özel gürültü maskesi olarak verilir. Büyük değil.
- **Yenilik:** `zoom-punch` kameradan gelen parlak bir vuruş. Bu ise **baskı**: kısa, yassı, dokulu.

### E13. `ink-bloom` — mürekkep açılması
- **Görünen:** kelime kâğıda düşen bir mürekkep damlasından açılır. Kenarlar önce dağınık, sonra harf biçimine toplanır.
- **Kaynak:** Imaginary Forces, *Jessica Jones* (Michelle Dougherty yönetiminde, David W. Mack'in suluboya resimlerinden).
- **Ne zaman:** dreamy ve editorial. Kâğıt polaritesi, riso, gradient sahneleri. Ballad, folk, indie.
- **Uygulama:** SDF eşiği (`u_dilate`) ve gürültüyle kenar: troika fill alfa eşiği kayar. Yeni bir `Pose.bleed` (0..1) alanı ve shader kancası. perGlyph değil. Büyük değil.
- **Risk:** `readableAt` ≈ 0.55; ilk kelimede öne alma bunu kapatır.
- **Yenilik:** `liquid` sıvı bir biçim değiştirme. Bu ise **kâğıtta yayılan pigment**.

### E14. `expose` — banyo / pozlama
- **Görünen:** kelime önce aşırı pozlanmış beyaz bir leke olarak belirir. Ton yavaşça "banyo edilir" ve rengine iner (karanlık oda).
- **Kaynak:** Man Ray'in rayografları ve fotogramlar. *Enter the Void*'un fiziksel fotoğraf süreci.
- **Ne zaman:** cinematic ve dreamy. Anı, ev, aile kavramları; outro.
- **Uygulama:** `whiten` 1 → 0, ve `blur` 0.1 em → 0 eğrisi expo.out. Flash sayılmaz (yerel ve küçük alan), ama payoff kelimesinde flash'la çakışmaz.
- **Yenilik:** `blur-in` yalnız odaklanır. Burada **ışık değeri** iner ve kelime renk kazanır.

### E15. `iris-in` — iris açılması
- **Görünen:** kelimenin bir harf deliğinden (o/O) ya da merkezinden dairesel bir iris açılır, kelime içinde görünür.
- **Kaynak:** Maurice Binder'in Bond "gun barrel" açılışı (1962), sessiz film irisleri (Griffith). Kökü sinemada çok güçlü, şablon değil.
- **Ne zaman:** cinematic. Bölümün ilk satırı. Çıkış tersi (`iris-out`) son satırda çok iyi.
- **Uygulama:** `clip` dikdörtgen olduğu için daire için yeni bir `Pose.circleClip?: [cx, cy, r]` alanı ve shader kancası. Merkez fly-through'daki ölçülen "o" merkezinden alınır. progress 1'de r = ∞.
- **Yenilik:** katalogda dairesel maske yok. fly-through'un tersi bir dil.

### E16. `hairline-to-bold` — kılcaldan kalına
- **Görünen:** kelime kılcal ince bir kontur olarak çizilir, sonra ağırlık kazanarak kalınlaşır ve oturur.
- **Kaynak:** değişken font hareketleri (DIA Studio, Underware'in hareketli tipleri). Tipografide ağırlık bir zaman ekseni olarak kullanılıyor.
- **Ne zaman:** editorial ve cinematic. Yavaş satırlar, ballad, kahraman kelimesi.
- **Uygulama:** gerçek değişken font yok. SDF dilatasyonu ile yaklaşılır: outline genişliği fill rengiyle ve 0 → hedef ağırlık (troika `outlineWidth` + `strokeWidth`). Hairline aşaması `stroke = 1`. Fonta göre üst sınır 0.04 em; bu sınırın üstünde biçim bozulur.
- **Risk:** sınırlı dilatasyon. Yüzlerde kenar yuvarlanır, bu yüzden yalnız geometrik ve grotesk yüzlerde.
- **Yenilik:** `outline-fill` konturdan dolguya geçer. Bu ise **ağırlık ekseni**.

### E17. `scratch-etch` — kazıma (Se7en)
- **Görünen:** kelime çiziklerle, kazınır gibi gelir. Harfler 12 fps'te hafifçe titrer, bir iki karelik çift pozlama olur, sonra durulur.
- **Kaynak:** Kyle Cooper, *Se7en* (1995): yazı karalama tahtasına elle kazındı, film aktarımında titretildi.
- **Ne zaman:** raw ve cinematic. film-grit sahnesi, korku, karanlık, metal, endüstriyel.
- **Uygulama:** perGlyph. Her harf kendi rastgele anında çizik maskesiyle açılır (dikey clip). 150 ms boyunca ±0.6° ve ±0.01 em titreme, sonra sabit. Çift pozlama = tek kopya 2 kare.
- **Risk:** kaos 150 ms ile sınırlı (§4).
- **Yenilik:** `glitch-in` dijital. Bu **analog ve el yapımı**.

### E18. `cue-card` — kart
- **Görünen:** kelime beyaz bir kartın üstünde yazılı olarak gelir, önceki kart düşer.
- **Kaynak:** D.A. Pennebaker / Bob Dylan, *Subterranean Homesick Blues* (1965): ilk "lyric video" sayılan kart sahnesi. Elle yazılmış, kasıtlı olarak kaba.
- **Ne zaman:** editorial ve raw. Folk, singer-songwriter, alternatif, hızlı söylenen ama tek tek kelime. Satırda tek kelimelik kahramanlarda.
- **Uygulama:** kartın kendisi için düz bir dörtgen (bass-bars'taki geometri yolu). Düşen kart = önceki kahramanın çıkışı. El yazısı fontuyla (Caveat) birlikte en iyisi. Büyük değil.
- **Risk:** kart arka plandan büyük bir alan kaplar. Açık kartta metin koyu olmalı; WCAG kontrol edilir.
- **Yenilik:** `card-flip` satır geçişidir. Bu ise **kelime ölçeğinde fiziksel kart**.

### E19. `afterimage-out` (çıkış) — retina izi
- **Görünen:** kelime çıkarken yerinde tamamlayıcı renkte, sönük bir "göz izi" bırakır. İz 0.4–0.8 sn'de söner.
- **Kaynak:** *Enter the Void*'un stroboskobik ışık dili. Retina ardıl görüntüsü op-art'ın da konusu (Bridget Riley).
- **Ne zaman:** neon, dreamy. Nakarat sonu, nefese çıkan satır.
- **Uygulama:** çıkış sırasında meta.copies 1, renk = OKLab'da hue + π ve düşük L. Opaklık 0.18 → 0. Odak kayıt defterine yazılmaz (süs kaçınmaz).
- **Yenilik:** çıkışların hepsi girişlerin tersi. Bu **çıkışa özgü** bir iz.

### E20. `char-burn` (çıkış, kavram) — kenardan yanma
- **Görünen:** kelime gürültülü bir kenarla, ince bir kor çizgisiyle yanarak yok olur.
- **Kaynak:** film yanması (projektörde takılan kare), Tom Kan'ın fiziksel efektleri.
- **Ne zaman:** yalnız fire, burn, ash kavramlı satırlarda. Şarkıda en çok 2 kez.
- **Uygulama:** SDF eşiği + gürültü. Kenar `glow` renginde. Çıkış fazına özel.
- **Risk:** şablon tehlikesi yüksek. Yalnız kavramla ve seyrek kullanılır.

### E21. `stutter-cut` — kesik kesik
- **Görünen:** kelime bir kare görünür, bir kare yok olur, tekrar görünür (2–3 kez), sonra kalır. Vuruşa oturur.
- **Kaynak:** Ferro'nun kesme ritmi, hip-hop kurgusundaki "chop". Görüntüde ses sample'ının kesilmesinin karşılığı.
- **Ne zaman:** stutter söyleyiş tarzı **dışında** (o efekt kullanıcının sevdiği bir şey, dokunulmaz). Kinetic, hype ve heavy stilleri, kilitli grid.
- **Uygulama:** opaklık adım fonksiyonu, adım süresi = 1/16 nota. Flash sınırlayıcıya "yazı alanı" girdisiyle.
- **Risk:** saniyede 3 flash sınırı. Kelime alanı ekranın %10'undan büyükse uygulanmaz.

### E22. `typeset` — dizgi
- **Görünen:** harfler yatay olarak sağdan gelip bir dizgi çubuğuna yerleşir gibi sola dayanır. Her harfin kısa bir "klik" duruşu var.
- **Kaynak:** Experimental Jetset'in ve Wim Crouwel'in dizgi estetiği, kurşun dizgi süreci.
- **Ne zaman:** editorial. Mono ve serif sistemleri.
- **Uygulama:** perGlyph, x ofsetli stagger + power4.out ve 1 karelik duruş. Büyük değil.
- **Yenilik:** `tracking-in` aralık kapatır. Bu ise harfleri **tek tek yerleştirir**.

### E23. `drop-shadow-lift` — kaldırma
- **Görünen:** kelime yerinde zaten durur ama kâğıda yapışık ve sönüktür. Söylenince gölge açılır ve kelime kâğıttan kalkar.
- **Kaynak:** Saul Bass'ın kesik kâğıt jenerikleri, Lotte Reiniger'in silüetleri.
- **Ne zaman:** cut-paper sahnesi ve kâğıt polaritesi, editorial.
- **Uygulama:** cutpaper malzemesinin gölge parametresi + `z` + 0.02 ölçek. Satır içi önizlemeyle çok iyi birleşir: önizleme "yapışık" haldir.
- **Yenilik:** önizlemeden çözülmenin malzemeye özel bir biçimi.

### E24. `vertical-cascade` — dikey dökülme
- **Görünen:** harfler dikey bir sütunda üstten aşağı akar, sonra yatay kelimeye döner. Ya da dikeyde kalır (bkz. L5).
- **Kaynak:** Japon tategaki dikey yazısı, *Enter the Void*'un Tokyo tabelaları.
- **Ne zaman:** neon kiti, gece, şehir.
- **Uygulama:** perGlyph; harf hedefi önce dikey konum, sonra yatay konum (iki aşamalı ease).
- **Risk:** iki aşama `readableAt`'i geciktirir. Yalnız ≤ 5 harfli kahramanlarda.

---

## 2. Geçişler (13 öğe)

Sözleşme: `transitions/types.ts`. Progress 0'da çıkan satır yerinde, 1'de giren satır yerinde ve çıkan yok. `transitionUse` alanları önerildi.

### T1. `blackout-beat` — karanlık vuruş (bölüm)
- **Görünen:** bölüm sınırında ekran tamamen kararır: yazı, arka plan ve süs yok, yalnız tane kalır. 1–2 vuruş sürer. Yeni bölüm downbeat'te tek kesmeyle açılır.
- **Kaynak:** Yeezus turnesi ve Donda etkinliklerinin karanlık–tek ışık ritmi. Sinemada "cut to black". Murch: duyguyu taşıyan kesme.
- **Ne zaman:** verse → nakarat (özellikle müzik olayı olarak sessizlik ya da build sonrası drop varsa), bridge girişi. Her kit, ama raw/cinematic ağırlıklı. Şarkıda ≤ 2.
- **Uygulama:** `acrossBreath` benzeri, ama Director'a yeni bir `frame.blackout` (0..1) alanı gerekiyor; BackgroundLayer, Decor ve PostFX bunu okur. Sessizlik olayıyla (`music.silence`) birleşirse vuruş drop'a kayar. Büyük hareket sayılır (aynı anda tek büyük şey).
- **Risk:** açılış ani bir parlaklık sıçramasıdır → flash sınırlayıcıdan geçer. Karanlık çok uzarsa "bozuldu" gibi görünür; ≤ 2 vuruş.
- **Yenilik:** katalogda "hiçbir şey" geçişi yok. En güçlü yeni öğe.

### T2. `match-cut` — eşleşen kelime
- **Görünen:** çıkan satırın bir kelimesi (aynı kelime ya da aynı kavram) yerinde kalır, satırın geri kalanı kesilir. Kalan kelime yeni satırın içindeki yerine kayar/ölçeklenir.
- **Kaynak:** Kubrick'in *2001* kemik → uydu eşleşmesi, Saul Bass'ın grafik eşleşmeleri. Kurgu teorisinde "graphic match".
- **Ne zaman:** ardışık satırlarda aynı içerik kelimesi tekrar ediyorsa (stopword değil), ya da ikisinde aynı kavram ailesi varsa. Her kit. Bölüm içi.
- **Uygulama:** saf. Eşleşen kelime çifti planda bulunur (`PlanLine.matchWord`). Diğer kelimeler progress 0'da opaklık 0, yeni satırın diğer kelimeleri kendi girişleriyle. Eşleşen kelimenin satır uzayından satır uzayına interpolasyonu.
- **Risk:** iki satırda aynı kelime farklı ölçek ya da yüzdeyse arada yüz geçişi yapılamaz; o durumda kısa çapraz solma.
- **Yenilik:** `morph` maskeli silmedir, `shape-match` halkadır. Bu ise **kelimenin kendisinin** satırdan satıra köprü olması.

### T3. `bars-carry` — çubuklar satırı götürür
- **Görünen:** Bass çubukları (E4) çıkan satırı keser ve yana taşır; aynı çubuklar dönüşte yeni satırı getirir.
- **Kaynak:** *Psycho*, *North by Northwest* başlıkları.
- **Ne zaman:** cinematic/editorial, blok değişimi, gerilim.
- **Uygulama:** E4'ün çubuk geometrisi satır ölçeğinde. Satır grubu `clip` bantları. Büyük değil.
- **Yenilik:** push iki satırı şerit gibi kaydırır. Burada **grafik bir taşıyıcı** var.

### T4. `intertitle` — ara kart
- **Görünen:** iki bölüm arasında tam ekran sade bir kart: tek kelime (nakaratın hook kelimesi ya da bölüm numarası), büyük harf, kenar boşluklu. 1–2 vuruş kalır, kesilir.
- **Kaynak:** Godard'ın ara yazıları (*Pierrot le Fou*, *Weekend*), sessiz film kartları. Ara kart filmin noktalamasıdır.
- **Ne zaman:** editorial ve cinematic. Nefes ≥ 2 vuruş olan bölüm sınırı (verse → nakarat), enstrümantal aralar. Şarkıda ≤ 3.
- **Uygulama:** başlık kartı altyapısı (`titleCard/`) yeniden kullanılır. Odak kayıt defterine sahte satır olarak yayınlanır. Hook kelimesi plandan gelir; söz alıntısı değil, şarkının kendi kelimesi.
- **Risk:** sözün söylenmesiyle çakışmamalı (yalnız nefeste).
- **Yenilik:** başlık kartı şarkı başında ve sonunda. Bu ise **şarkının içinde** bölüm noktalaması.

### T5. `flap-swap` — tabela değişimi
- **Görünen:** çıkan satırın harfleri yerinde kanatla döner ve yeni satırın harflerine dönüşür (Solari).
- **Kaynak:** E7 ile aynı.
- **Ne zaman:** iki satır benzer uzunluktaysa (±%30) ve aynı yerleşimdeyse; tekrar eden ama değişen satırlar (nakarat varyantı).
- **Uygulama:** harf indeksiyle eşleşme; fazla harfler kanatla kapanır ya da açılır. perGlyph.
- **Yenilik:** `morph` maske. Bu harf harf **fiziksel değişim**.

### T6. `iris-cut` — iris kapanıp açılır
- **Görünen:** iris çıkan satırın kahramanına doğru kapanır (son kelime ortada kalır), kararır, yeni bölümde açılır.
- **Kaynak:** Maurice Binder, sessiz film irisi.
- **Ne zaman:** cinematic. Bölüm sonu, outro'ya geçiş.
- **Uygulama:** ekran ölçeğinde dairesel maske (PostFX'te bir `iris` geçişi). Büyük hareket.

### T7. `long-take` — kesmesiz yolculuk (2D)
- **Görünen:** satırlar sürekli bir yatay dünyaya dizilir. Kamera bir satırdan diğerine kesmeden kayar; önceki satırlar sönük olarak dünyada kalır ve görüntünün kenarında görünür.
- **Kaynak:** Hiro Murai / Larkin Seiple, *This Is America*: altı uzun çekim ve "sürekli sürüklenen kamera". Alfonso Cuarón'un uzun planları.
- **Ne zaman:** verse blokları, groove/ballad stili, orta tempo. cinematic ve dreamy.
- **Uygulama:** `journey`'nin 2D ve kalıcı akrabası. Önceki satırlar `phase 'exit'` yerine yeni bir `phase 'set'` (opaklık 0.15–0.25, odak kayıt defterine yazılır ki süsler kaçınsın). Kamera `track` modunda yeni satıra gider. Satır başına bir dünya ofseti (plan).
- **Risk:** sönük eski satırlar yeni satırın okunurluğunu bozabilir; ekranda en fazla 2 eski satır.
- **Yenilik:** journey 3D'de kelime kelime gider ve satır bitince satır kaybolur. Burada **satırlar kalıcı bir set** olur.

### T8. `duet-handoff` — düet devri
- **Görünen:** şarkıcı değişince yazının hizası değişir: çıkan satır sola yaslanıp söner, yeni satır sağa yaslı olarak gelir.
- **Kaynak:** Apple Music Sing'in düet görünümü (şarkıcı değişiminde hizanın değişmesi).
- **Ne zaman:** sözlerde şarkıcı işareti varsa (LRCLIB lyricsfile'da ajan/şarkıcı alanı varsa ya da "[Ad:]" etiketi). Yoksa uygulanmaz; tahmin yok.
- **Uygulama:** yerleşimin hizası `split` kullanılarak satır başına sağ/sol. Geçiş = yan kayma + solma.
- **Risk:** yanlış alarm, kaçırmaktan kötü: yalnız açık işaretle.
- **Yenilik:** split yerleşimi satır içindedir. Bu **satırlar arası** bir kural.

### T9. `quick-cut-montage` — hızlı kurgu ön-patlaması
- **Görünen:** payoff'tan hemen önceki son vuruşta, şarkının en sık geçen 4–6 içerik kelimesi tek tek 1–2 karede, farklı ölçek ve konumda yanıp geçer. Sonra payoff kelimesine kesilir.
- **Kaynak:** Pablo Ferro'nun quick-cut fragmanları, Kyle Cooper'ın kurgu ritmi.
- **Ne zaman:** yalnız güçlü payoff adayı (beklenen ≥ 0.6) ve build olayı varsa. Kinetic, raw, neon. Ballad'da yok. Sakin modda yok.
- **Uygulama:** satırlar arasında boş bir pencere (Director). Kelimeler `wps` istatistiğindeki listeden (söz duvarıyla aynı liste). Payoff antisipasyonunun yerini alır (aynı anda tek büyük şey).
- **Risk:** flash sınırlayıcı. Arka plan sabit kalır, yalnız yazı değişir; büyük kelime alanı sınırlanır.

### T10. `wipe-ink` — mürekkep silme
- **Görünen:** sayfa ölçeğinde düzensiz kenarlı bir mürekkep/kâğıt silmesi çıkan satırı örter, yeni satırı açar.
- **Kaynak:** Imaginary Forces *Jessica Jones* suluboya geçişleri.
- **Ne zaman:** dreamy/editorial, kâğıt polaritesi, verse → bridge.
- **Uygulama:** ekran uzayında gürültülü eşik maskesi (PostFX ya da yazı malzemesinde satır başına `u_wipe`).

### T11. `stack-to-poster` — biriktir ve temizle
- **Görünen:** pre-chorus'ta satırlar temizlenmez, birikir: her yeni satır boş bir yere küçük olarak yerleşir. Nakaratın ilk vuruşunda hepsi tek kesmeyle gider.
- **Kaynak:** TLOP'nin kolaj/flyer estetiği (Peter De Potter), punk flyer'ları, Ferro'nun üst üste binen yazıları.
- **Ne zaman:** nakarattan önceki blok (build aşaması). editorial ve raw.
- **Uygulama:** bkz. §5 C1. Geçiş tarafında: `frame.lines` > 2 gerektirir (Director'da "kalıcı satırlar" listesi). Sözleşme genişlemesi.

### T12. `lap-dissolve-luma` — ışıkla erime
- **Görünen:** yeni satırın parlak kısımları önce belirir, karanlık kısımları sonra. Eski satır tersi sırayla söner (film laboratuvarında luma keyli erime).
- **Kaynak:** klasik optik baskı erimeleri; Patrick Clair'in çift pozlama jenerikleri.
- **Ne zaman:** dreamy, ballad, outro.
- **Uygulama:** her kelimenin opaklığı kelime parlaklığına (rol rengi L) ve sahnedeki konuma göre gecikir. Basit ve ucuz.
- **Not:** düşük öncelik. Çapraz solmanın en zarif biçimi, ama dikkat çekmez.

### T13. `scale-cut` — ölçek karşıtlığı
- **Görünen:** çok küçük bir satırdan, kahraman kelimenin ekranı dolduran haline tek kesme (ya da tersi).
- **Kaynak:** kurguda karşıtlık kesmesi (Eisenstein), Kyle Cooper'ın ölçek sıçramaları.
- **Ne zaman:** verse sonu → nakarat girişi, payoff.
- **Uygulama:** geçiş değil yerleşim kararı: önceki satır `corner-caption` (L3), yeni satır `center-hero` dev. PlanBuilder'da bir çift kuralı.

---

## 3. Kamera hareketleri ve kamera dilleri (10 öğe)

Sözleşme: `CameraPose` kanalları. Yeni kanal gerekiyorsa belirtildi.

### K1. `locked-off` — sabit kamera (DİL)
- **Görünen:** kamera hiç kıpırdamaz: el kamerası yok, punch yok, sürüklenme yok. Tüm ritim yazı kesmelerinden gelir.
- **Kaynak:** Ye/Yeezus/Donda minimalizmi, *ye* lyric videoları. Roy Andersson, Wes Anderson ve Ozu'nun sabit kadrajı: kadraj bir sahnedir.
- **Ne zaman:** yeni bir kamera stili olarak (ballad/groove/bounce/hype/heavy'ye ek): `still`. raw ve editorial kitleri, düşük ya da çok yüksek enerji (ikisinde de çalışır), `cut-on` girişleriyle eşleşir. Payoff'ta bile kamera oynamaz; vuruş yazıda ve arka planda.
- **Uygulama:** `cameraCues.ts`'e stil satırı: tüm karışım ağırlıkları 0, trauma × 0.2. Track modu yok (static).
- **Yenilik:** her stil şu an bir şeyler yapıyor.

### K2. `oner` — kesintisiz sürüklenme (DİL)
- **Görünen:** kamera şarkı boyunca hiç durmadan, yavaş ve sürekli bir yörüngede hareket eder. Yeni satıra "kesmez", oraya doğru kıvrılır.
- **Kaynak:** Murai/Seiple *This Is America* (altı uzun plan, sürekli sürüklenme), Emmanuel Lubezki.
- **Ne zaman:** cinematic ve dreamy, groove/ballad, T7 `long-take` ile.
- **Uygulama:** şarkı zamanından türeyen düşük frekanslı bir yol (seed'li spline) + track hedefi. Saf, seek güvenli. `drift` satır başı bir kaymadır; bu ise şarkı boyunca süren bir yoldur.

### K3. `snap-zoom` — mercek zoom'u
- **Görünen:** 3–5 karede ani bir **optik** zoom (perspektif değişmez, yalnız FOV), ardından tutuluş. Yaylanma yok.
- **Kaynak:** 1970'ler Shaw Brothers kung-fu filmleri ve Sergio Leone'nin hızlı zoom'ları; Hype Williams'ın agresif çerçevelemesi.
- **Ne zaman:** raw ve kinetic, hip-hop, bağırma, kahraman. Büyük değil (kısa).
- **Uygulama:** `fov` kanalı (şu an ±8° sınırlı; snap-zoom için kendi sınırı −14°) + dolly yok. Bulanıklık yok.
- **Yenilik:** `crash-zoom` dolly ve radyal bulanıklık kullanır, `zoom-punch` geri yaylanır. Bu **sert, tutulan, düz** bir zoom.

### K4. `fisheye-push` — balıkgözü
- **Görünen:** kamera yazıya çok yaklaşır, görüntü kenarlarda bükülür; yazı "kabarır".
- **Kaynak:** Hype Williams'ın imzası olan balıkgözü merceği (görüntüyü hem büyütür hem bozar).
- **Ne zaman:** hip-hop/rap, bounce ve hype stilleri, kinetic/raw kitleri, nakarat. Ballad'da asla.
- **Uygulama:** yeni bir `CameraPose.barrel` (0..1) kanalı → PostFX'te barrel distortion. Kenarda kalan yazı bükülür, bu yüzden yazı kutusu merkezde tutulur.
- **Risk:** okunurluk: barrel ≤ 0.25, kahraman merkezde. Büyük hareket.

### K5. `wide-reveal` — geniş açılış
- **Görünen:** bölüm sonunda kamera geriye çekilir ve o bölümün bütün satırlarını, dünyada bıraktıkları yerde, tek bir afiş gibi gösterir. Sonra kesilir.
- **Kaynak:** TLOP kolaj kapağı ve UVA'nın kelime duvarı. Yönetmenlerin "establishing shot"ı sona koyması (Murai).
- **Ne zaman:** T7 `long-take` ya da C1 `accumulate` ile; blok sonu, nefes. Büyük hareket.
- **Uygulama:** `pull-back` hedefi = kalıcı satırların toplam kutusu. Satırların "set" fazında kalması gerekir (T7).

### K6. `ascension` — yükseliş
- **Görünen:** son satırdan sonra kamera dikey olarak yükselir, yazı aşağıda kalır ve küçülür. Kadraj göğe/boşluğa açılır.
- **Kaynak:** Donda'nın Atlanta etkinliğinde Ye'nin halatla stadyum çatısına yükselmesi; Nick Knight'ın "24" klibi (bulutların üstünde süzülme).
- **Ne zaman:** resolve aşaması, outro, kapanış kartından önce. dreamy/cinematic.
- **Uygulama:** `boom` + `orbitPitch` (aşağı bakış) + `y`. 4–8 sn. Arka plan starfield/gradient'te en iyi.
- **Yenilik:** `boom` blok başında kelimeye **iner**. Bu ise şarkının sonunda yazıdan **uzaklaşır**.

### K7. `carousel` — yavaş tam dönüş
- **Görünen:** 3D'ye dağılmış bir satırın etrafında kamera yavaşça tam (ya da 180°) döner.
- **Kaynak:** Vanessa Beecroft'un insan heykellerinin çevresinde dolaşan çekimler, Yeezus sahnesinin heykelsi bakışı.
- **Ne zaman:** peak'teki hook satırında, scatter-3d yerleşimi, dreamy/cinematic. Şarkıda 1.
- **Uygulama:** `orbitYaw` sınırı yalnız bu hareket için ±180°. Yazı her zaman kameraya döner (billboard) ya da arkadan görünen kelimeler söner. Büyük hareket.
- **Risk:** arkadan görünen ayna yazı okunmaz; billboard gerekir.

### K8. `split-diopter` — iki derinlik
- **Görünen:** kadrajın bir yarısı öndeki kelimeye, diğer yarısı arkadaki satıra keskin. Arada belirsiz bir geçiş çizgisi var.
- **Kaynak:** Brian De Palma'nın split-diopter çekimleri, *Citizen Kane*'in derin odağı.
- **Ne zaman:** düet, soru → cevap satırları, `giant-back` yerleşimi. cinematic.
- **Uygulama:** `defocus` kanalı ekran maskeli olarak: `defocusMask: {angle, offset}`. PostFX'te tek geçişli bulanıklık maskesi.

### K9. `overhead` — tepeden
- **Görünen:** kamera 90° aşağıya döner. Yazı yere yatmış gibi görünür, çevresinde süsler ya da sahne yörüngede döner.
- **Kaynak:** Busby Berkeley'in tepeden koreografileri; Donda stadyum yayınlarındaki tepeden plan.
- **Ne zaman:** bridge, break, dans motifleri, metaball sahnesi.
- **Uygulama:** `orbitPitch` sınırı −90°. Yazı satırı yere yatırılmaz, kameraya göre düzeltilir (bu yüzden aslında world-turn + yörünge). Büyük hareket.

### K10. `two-step-cam` — ikişerli kamera (isteğe bağlı)
- **Görünen:** kamera pozu 12 fps adımlarla ilerler (stop-motion hissi).
- **Kaynak:** Spider-Verse'in ikişerli çekimi, stop-motion.
- **Not:** Paket 4'te kamera ikişerliden **bilerek hariç tutuldu**. Yalnız raw kitinde ve `locked-off` dışındaki küçük hareketler için deneysel bir seçenek olarak öneriliyor. Kullanıcı onayı gerekir.

---

## 4. Yerleşimler / kompozisyonlar (8 öğe)

### L1. `kruger-bar` — bantlı slogan
- **Görünen:** kelimeler düz renkli dikdörtgen bantların üstünde (Kruger'in kırmızı üstüne beyaz Futura Bold Oblique'i gibi; burada palet rolleri). Satır bant bant kırılır.
- **Kaynak:** Barbara Kruger. Etkisi Supreme logosuna kadar uzanan, sanat dünyasında saygın bir dil.
- **Ne zaman:** editorial ve raw. Olumsuzlama, emir, sert kelimeler, hip-hop, punk. İmza satırı için güçlü.
- **Uygulama:** yerleşim + kelime arkasında dörtgen (malzeme katmanında `bar` modu). Bant asla harfi kesmez; kelime kutusu + pay.
- **Yenilik:** katalogda yazı arkası düz grafik zemin yok.

### L2. `diagonal-stair` — çapraz basamak
- **Görünen:** satır 2–4 sıraya bölünür, her sıra sola yaslı ve bir öncekinden sabit bir girintiyle sağa kayar (basamak). Düz grotesk, büyük.
- **Kaynak:** TLOP kapağı (Peter De Potter): başlık üç sırada çapraz aşağı iner.
- **Ne zaman:** editorial ve raw. Rap, uzun satırlar.
- **Uygulama:** `stack` + sıra başına x ofseti. Mevcut `diagonal` döndürülmüş bir satırdır; bu ise döndürülmemiş, **basamaklı** sıralardır.

### L3. `corner-caption` — köşe yazısı
- **Görünen:** satır küçük, alt sol köşede ya da alt üçte birde durur, ekranın geri kalanı boş (arka plan sahnesi). Film altyazısı gibi.
- **Kaynak:** *ye* lyric videoları (kapak ve küçük yazı), Donda'nın dev boşluğu. Dev boşluk, küçük yazıya ağırlık verir.
- **Ne zaman:** break, intro, outro, ballad, sakin verse. Ardından T13 `scale-cut` ile dev bir nakarat gelir.
- **Uygulama:** font boyu minimumun altına izinli (okunurluk ≥ 28 px). Kamera static.
- **Yenilik:** bütün yerleşimler büyük. Burada **küçük olmak** bir karar.

### L4. `margin-adlib` — kenar notu / arka vokal
- **Görünen:** ana satır normal; parantez içindeki arka vokal/adlib satırı küçük, hafif soluk, ana satırdan bağımsız bir yerde (sağ üstte, satırın altında) ve kendi zamanında.
- **Kaynak:** Apple Music Sing: arka vokaller daha küçük fontta ve bağımsız animasyonla gösterilir.
- **Ne zaman:** sözlerde parantezli bölüm varsa (LRC'de çok yaygın). Her kit.
- **Uygulama:** LyricsService parantezli parçaları ayrı bir "alt ses" olarak işaretler (`PlanWord.voice = 'bg'`). Yerleşim ikinci bir küçük grup ayırır. Kahraman puanından hariç.
- **Risk:** parantezli kısım başka anlam da taşıyabilir; yalnız satır sonu/başı parantezleri.
- **Yenilik:** **yüksek değer**. Şu an parantezler ana satıra karışıyor.

### L5. `tategaki` — dikey yazı
- **Görünen:** harfler dik durur ve üst üste dizilir (döndürülmüş değil). Kahraman dikey sütunda, diğer kelimeler yatay.
- **Kaynak:** Japon tabelaları, *Enter the Void*'un çok dilli tipografisi.
- **Ne zaman:** neon kiti, gece/şehir, ≤ 6 harfli kahraman.
- **Uygulama:** harf mesh'leri dikey konumlarla (perGlyph yerleşim). `edge-vertical` kelimeyi 90° döndürür; bu dik harflerle.

### L6. `swiss-grid` — modüler ızgara
- **Görünen:** kelimeler görünmez bir 6 sütunlu ızgaraya yerleşir; kahraman 3–4 sütun kaplar, bağlaçlar küçük ve ızgaranın kenarında. Asimetrik ama düzenli.
- **Kaynak:** Josef Müller-Brockmann, *Grid Systems*; Experimental Jetset.
- **Ne zaman:** editorial, temiz kitler, elektronik, minimal.
- **Uygulama:** seed'li sütun ataması, kahramana öncelik. Kırpma testinden geçer.

### L7. `billing-block` — künye bloğu
- **Görünen:** film künyesi gibi: üstte küçük, aralıklı büyük harfle bağlaç/edat (detail rolü), altında dev içerik kelimesi; ikisi tek bir blok.
- **Kaynak:** Saul Bass ve Kyle Cooper'ın künye kartları ("rol / AD" hiyerarşisi).
- **Ne zaman:** cinematic, ≤ 4 kelimelik satırlar, imza satırı.
- **Uygulama:** mevcut detail/accent rolleriyle; `stack` varyantı. Ucuz, ama büyük etki.

### L8. `voice-sides` — sesler kenarlarda
- **Görünen:** iki sesli satırlarda (düet ya da call-response) her ses kendi tarafında; ortada boşluk.
- **Kaynak:** Apple Music Sing düet görünümü.
- **Ne zaman:** yalnız açık şarkıcı işareti varsa (T8 ile aynı kural).
- **Uygulama:** `split` yerleşiminin satırlar arası sürümü.

---

## 5. Koreografi ve yeni "an" türleri (8 öğe)

### C1. `accumulate-then-clear` — biriktir, temizle
- **Görünen:** nakarattan önceki blokta satırlar ekrandan gitmez; küçülüp boş yerlere yerleşerek bir afiş/kolaj oluşturur. Nakaratın ilk vuruşunda hepsi tek kesmeyle gider ve nakarat temiz ekranda açılır.
- **Kaynak:** TLOP kolaj ve flyer estetiği (De Potter), Ferro'nun üst üste binen yazıları. Müzikte build'in karşılığı: görsel yoğunluk birikir.
- **Ne zaman:** build aşaması (pre-chorus), en çok ilk iki nakarattan önce. editorial ve raw. Nakarat girişinde payoff varsa en güçlü hali.
- **Uygulama:** Director'da "kalıcı satırlar" (en çok 4, eskileri ×0.6 ölçek, opaklık 0.35). Yerleşim boş alan arar (odak kutuları). Temizlik = T1 ya da düz kesme. Süs ve amblem o blokta kapalı (aynı anda tek büyük şey).
- **Yenilik:** v1 ilkesi "satırlar üst üste binmez". Bu bilinçli bir istisna.

### C2. `single-light` — tek ışık bölümü
- **Görünen:** break/bridge boyunca sahne neredeyse siyah; yalnız söylenen kelime bir spotla aydınlanır ve spot kelimeden kelimeye yavaşça geçer.
- **Kaynak:** Donda etkinlikleri, Yeezus turnesi, tiyatro ışığı.
- **Ne zaman:** break aşaması, ballad, hüzünlü mood. Şarkıda 1 blok.
- **Uygulama:** E10 `searchlight` + arka planda `u_spot` + süs kapalı + kamera `locked-off`. Spot konumu, söylenen kelimenin odak kutusundan.

### C3. `adlib-voice` — arka ses katmanı
- **Görünen:** L4 + kendine özgü bir giriş (küçük, yumuşak, `blur-in` ya da `expose`). Ana satırın hareketiyle yarışmaz.
- **Kaynak:** Apple Music Sing.
- **Uygulama:** L4'ün koreografi kuralı: arka ses ana satırın büyük hareket bütçesinden pay almaz, kahraman olamaz, flash atamaz.

### C4. `title-drop` — başlık anı
- **Görünen:** şarkının adı şarkıda **ilk kez** söylendiğinde o satır, başlık kartının yazı sistemiyle ve kart düzeniyle (künye bloğu) görünür. Bir kez olur.
- **Kaynak:** film jeneriklerinde ana başlığın kartı (Bass, Cooper); sinemada "title drop".
- **Ne zaman:** ilk hook satırı. Payoff ile aynı satıra düşerse payoff'un görsel biçimi olur.
- **Uygulama:** `signature.ts`'te ilk tekrara `layout = billing-block` ve başlık kartının varyantı.

### C5. `freeze-frame` — dondurma
- **Görünen:** müzikte ani sessizlikte her şey donar: parçacıklar, sahne, kamera, yazı. Yalnız film tanesi akar. Müzik dönünce kaldığı yerden devam eder.
- **Kaynak:** Truffaut'nun *Les Quatre Cents Coups* kapanış dondurması; sinemada freeze frame.
- **Ne zaman:** `music.silence` ≥ 0.5 ve ≥ 300 ms. Her kit.
- **Uygulama:** kamera saati zaten donuyor (Paket 2B). Arka plan `u_time`, parçacıklar ve süs boil'i de aynı "dondurulmuş saat"e bağlanır. Tane dondurulmaz.
- **Yenilik:** şu an yalnız kamera donuyor; ekranın geri kalanı yaşıyor. Tam dondurma, sessizliği **görünür** yapar.

### C6. `poster-hold` — afiş anı
- **Görünen:** peak nakaratın son satırında, satır bittikten sonra 1–2 vuruş boyunca her şey (yazı, amblem, sahne) kusursuz bir afiş kompozisyonunda durur. Kamera yok, süs yok.
- **Kaynak:** Saul Bass'ın film afişleriyle jeneriklerinin aynı dili konuşması; Ye'nin albüm kapağı = görsel kuralı.
- **Ne zaman:** peak sonu, enstrümantal öncesi.
- **Uygulama:** Director'da bir "hold" penceresi. Çıkış ertelenir (sonraki satır uzaksa).

### C7. `call-response` — soru ve cevap sahnelemesi
- **Görünen:** soru satırı bir tarafta durur; cevap satırı karşı tarafta gelir, soru solgun olarak kalır. İkisi bir an birlikte görünür.
- **Kaynak:** gospel/blues call-and-response; Apple Music Sing düet hizası.
- **Ne zaman:** soru işaretli satırdan sonra gelen satır; tekrar eden çağrı kalıpları.
- **Uygulama:** `card-flip`'in alternatifi: iki satır yan yana (L8), çıkış gecikmeli.

### C8. `breath-blackout` — nefeste karanlık
- **Görünen:** uzun nefeslerde (≥ 2 ölçü, enstrümantal değil) ekran sahneye değil, tam karanlığa iner. Yalnız `locked-off` dilinde.
- **Kaynak:** Yeezus/Donda.
- **Uygulama:** `drive.ts` nefes seviyesi 0.18 yerine 0. Yalnız raw/editorial + still kamera.

---

## 6. Öncelik sırası (etki × yenilik × risk)

1. `cut-on` + `locked-off` (+ C8): bütün bir "azaltma" dili. Ye'den en doğrudan ilke. Ucuz.
2. `blackout-beat` (T1): bölüm geçişlerinde en büyük eksik.
3. `margin-adlib` + `adlib-voice` (L4/C3): parantezli arka vokaller; her şarkıda işe yarar.
4. `accumulate-then-clear` (C1) + `wide-reveal` (K5): build'in görsel karşılığı.
5. `match-cut` (T2): şarkının kendi kelimeleriyle kurgu.
6. `bass-bars` / `bars-carry` (E4/T3): grafik taşıyıcı.
7. `single-light` + `searchlight` (C2/E10).
8. `syllable-step` (E6): gerçek hece zamanı.
9. `kruger-bar` (L1).
10. `quick-cut-in` / `quick-cut-montage` (E5/T9).
11. `kirlian-burn` (E3).
12. `light-pen` (E2).
13. `freeze-frame` (C5).
14. `split-flap` / `flap-swap` (E7/T5).
15. `fisheye-push` (K4).
Sonrakiler: `long-take` + `oner`, `title-drop`, `intertitle`, `plate-register`, `snap-zoom`, `corner-caption` + `scale-cut`, `diagonal-stair`, `iris`, `ascension`, `smear-snap`, `stamp`, `ink-bloom`, `expose`, `scratch-etch`, `billing-block`, `swiss-grid`, `carousel`, `split-diopter`, `overhead`, kalanlar.

## 7. Sözleşme genişlemeleri (toplu)

- `Pose`: `light?`, `circleClip?`, `bleed?`, `glowHead?` (shader kancaları, Paket 4 `MaterialText` üzerinden).
- `EntranceMeta.bars?` + `WordTarget.bars[]` (düz dörtgen geometri: bass-bars, cue-card, kruger-bar).
- `CameraPose.barrel`, `defocusMask`; `fov`, `orbitYaw`, `orbitPitch` için hareket başına sınır.
- Director: `frame.blackout`, kalıcı satırlar (`phase 'set'`), hold penceresi, dondurulmuş saat (tüm katmanlar).
- Plan: `PlanWord.voice = 'bg'`, `PlanLine.matchWord`, şarkıcı işareti (varsa).
- Kamera stili: `still`, `oner`.
- `flashGovernor`: büyük yazı alanının kare kare değişimi bir girdi olmalı (quick-cut, stutter-cut).

## 8. Bilinçli olarak alınmayanlar

- Daktilo sesiyle "hacker" yazısı, "neon sign flicker" preset'leri, sticker/çıkartma soyulması, emoji patlamalı TikTok şablonları, bullet-time, kalp şeklinde maske: şablon kokuyor.
- Ekrandan taşan dev kelime ("bleed crop"): kırpma yasağıyla çelişiyor.
- Harfleri yatay germe ile smear: uzatma v2 kuralının ruhuna aykırı (kopyalarla çözüldü).
- Kanye'nin kendi görsellerinin birebir kopyası (TLOP kapağı, Donda evi, Murakami'nin Kids See Ghosts kapağı): yalnız ilkeleri alındı.

## 9. "motive" araştırması

Kullanıcının "motive" ile neyi kastettiği net değil. Bulunanlar:
- **Ariana Grande & Doja Cat – "motive"** (*Positions*, 2020): popüler bir şarkı; resmi klibi ya da lyric videosu yok, bu yüzden internette dolaşan görselleri hayran yapımı edit'ler. Edit kültürüyle bağı olan en somut aday. Güven: düşük-orta.
- "Motive" adında saygın bir lyric-edit stüdyosu, hesap ya da uygulama **bulunamadı** (aramalar yalnız şablon sitelerini döndürdü).
- Türkçede "motif" (bizim kavram/motif sistemimiz) ya da "motion" yazım hatası da olabilir.
Sonuç: belirsiz; kullanıcıya sorulmalı (hesap adı/platform).

Not: görevde geçen "Joe Perez" adı doğrulanamadı. Hype Williams'ın görüntü yönetmeni John Perez olarak kayıtlı (DJ Booth); karışıklık olabilir. Westworld jeneriği Imaginary Forces'un değil Elastic'in.

## 10. Kaynaklar

- Kanye / Ye: [Yeezus Tour (Wikipedia)](https://en.wikipedia.org/wiki/The_Yeezus_Tour) · [Hypebeast — Kanye sahne tasarımları](https://hypebeast.com/2018/10/kanye-west-stage-design-guide-history-timeline) · [NewMusicUSA — #Yeezus](https://newmusicusa.org/?p=276560) · [Dazed — Donda Chicago sembolizmi](https://www.dazeddigital.com/music/article/53996/1/kanye-west-mother-donda-house-chicago-stadium-symbolism-and-meaning?amp=1) · [Complex — ikinci Donda etkinliği (Beecroft)](https://www.complex.com/style/kanye-west-second-donda-live-performance-review) · [Yahoo — Donda'da yükseliş](https://sports.yahoo.com/kanye-west-soars-toward-heavens-173059179.html?src=rss) · [XXL — ye lyric videoları](https://www.xxlmag.com/kanye-west-ye-lyric-videos-all-mine-violent-crimes/) · [ShowStudio — Nick Knight "24"](https://showstudio.com/news/nick-knight-shoots-kanye-wests-new-music-video-24) · [Fonts In Use — TLOP](https://fontsinuse.com/uses/11782/kanye-west-the-life-of-pablo-album-art) · [Highsnobiety — De Potter](https://www.highsnobiety.com/p/kanye-west-the-life-of-pablo-album-cover-by-peter-de-potter/) · [Stereogum — TLOP künyesi](https://www.stereogum.com/?p=1859058) · [Clash — Vultures Paris](https://www.clashmusic.com/features/how-to-make-sense-of-a-spectacle-ye-takes-vultures-to-paris/) · [NPR — Vultures dinleme etkinlikleri](https://www.npr.org/2024/02/19/1232449119/ye-ty-dolla-sign-vultures-1-kanye-west-listening-party)
- Jenerik ustaları: [Art of the Title — Psycho](https://www.artofthetitle.com/title/psycho/) · [Criterion — Saul Bass](https://www.criterion.com/current/posts/6937-credit-where-it-s-due-the-father-of-the-title-sequence) · [BFI — Saul Bass 10 jenerik](https://www.bfi.org.uk/lists/celebrating-saul-basss-centenary-10-essential-title-sequences) · [Art of the Title — Se7en](https://www.artofthetitle.com/title/se7en/) · [Kyle Cooper (Wikipedia)](https://en.wikipedia.org/wiki/Kyle_Cooper) · [Art of the Title — Dr. Strangelove](https://www.artofthetitle.com/title/dr-strangelove/) · [Typekit Practice — Ferro röportajı](https://practice.typekit.com/reference/stanley-filled-the-screen-with-my-lettering) · [Open Culture — Ferro](https://www.openculture.com/2018/12/the-revolutionary-title-sequences-trailers-created-by-pablo-ferro.html) · [Art of the Title — Enter the Void](https://www.artofthetitle.com/title/enter-the-void) · [Highsnobiety — Tom Kan](https://www.highsnobiety.com/p/tom-kan-interview/) · [Eye — Enter the Void](https://www.eyemagazine.com/blog/post/enter-at-your-peril) · [Art of the Title — Imaginary Forces](https://artofthetitle.com/studio/imaginary-forces) · [Art of the Title — Jessica Jones](https://artofthetitle.com/title/jessica-jones) · [Frame.io — ikonik TV jenerikleri (Elastic/Westworld)](https://blog.frame.io/2018/07/09/iconic-tv-title-sequences/) · [Art of the Title — Tomato](https://www.artofthetitle.com/studio/tomato/) · [Art of the Title — Spider-Verse](https://www.artofthetitle.com/title/spider-man-into-the-spider-verse)
- Lyric video tarihi ve ürünler: [Wikipedia — Sign o' the Times (Konersman)](https://en.wikipedia.org/wiki/Sign_o%27_the_Times_(song)) · [Grammy — Sign o' the Times](https://www.grammy.com/news/list-how-much-do-you-know-about-princes-sign-o-the-times/) · [Apple Newsroom — Apple Music Sing](https://www.apple.com/newsroom/2022/12/apple-introduces-apple-music-sing/) · [TechCrunch — Apple Music Sing](https://techcrunch.com/2022/12/06/apple-music-is-getting-a-new-karaoke-like-feature-apple-sing/)
- Yönetmenler ve teknik: [DJ Booth — Hype Williams](https://djbooth.net/features/2020-02-04-an-ode-to-hype-williams-rap-video-director) · [Kodak — Hiro Murai & Larkin Seiple](https://www.kodak.com/en/motion/blog-post/hiro-murai-larkin-seiple/) · [Figma — Principles in motion (Ben Hill)](https://www.figma.com/blog/principles-in-motion/) · [Paste — Cole Bennett](https://www.pastemagazine.com/music/lyrical-lemonade/cole-bennett-lyrical-lemonade-interview)
- "motive": [Motive (song) — Wikipedia](https://en.wikipedia.org/wiki/Motive_(song)) · [Story of Song — motive](https://storyofsong.com/?p=6271)
- Genel bilgiden (bu oturumda ayrıca doğrulanmadı, kaynak olarak zayıf): Gjon Mili / Picasso ışık çizimleri, Solari split-flap, Maurice Binder, Godard ara yazıları, Barbara Kruger, Müller-Brockmann, Busby Berkeley, De Palma split-diopter, Truffaut dondurması, D.A. Pennebaker / Dylan kartları, DIA Studio. Uygulamadan önce birer kez doğrulanmalı.
