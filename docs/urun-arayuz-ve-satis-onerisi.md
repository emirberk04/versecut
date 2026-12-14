# Ürün, arayüz ve satış önerisi

> **Güncelleme (9 Ara 2026):** Kullanıcı kararı: uygulama **ücretsiz ve açık kaynak** olacak; ödeme, abonelik, deneme, lisans anahtarı yok; sözler LRCLIB'den gelmeye devam ediyor. Bu belgenin satış, ödeme, fiyat ve paywall bölümleri (§0 2–4, §3, §4, paywall ekranı) geçersiz. Arayüz yönü (§5), özellikler (§6, ödeme dışı), paket modeli (§7) ve dağıtım teknik notları geçerli. Arayüze ek olarak kullanıcı özelleştirmesi (font, arka plan, look, animasyon seçimi) gelecek.

9 Aralık 2026. Üç araştırmanın birleşimi: arayüz tasarımı, söz telifi ve rakipler, ödeme ve dağıtım. Bu belge hukuki ya da vergi danışmanlığı değildir. İşaretli yerler bir avukat ya da mali müşavirle doğrulanmalı.

---

## 0. Önce karar verilmesi gerekenler

| # | Karar | Önerim | Neden acil |
|---|---|---|---|
| 1 | **Şarkı sözü kaynağı** (en büyük risk) | Musixmatch ve LyricFind'dan şimdi yazılı fiyat iste. Lisans olmadan, LRCLIB'den gelen tam sözlerle ücretli satış yapma. | Ürünün kalbi sözler. Lisans yoksa ürünün kendisi değişir. |
| 2 | Ücretsiz sürüm modeli | 14 gün tam deneme (kart yok). Sonra ücretsiz mod: yalnız Otomatik paket, oturum başına 15 dk, köşede küçük rozet. | Arayüzde paywall'ın nerede çıkacağını belirliyor. |
| 3 | Fiyatlar | Aylık $5.99, yıllık $39.99, ömür boyu $99 (lansmanda sınırlı "kurucu" fiyatı $79). | Web sitesi ve ödeme hesabı için gerekli. |
| 4 | Ödeme altyapısı | Paddle. Önce şahıs şirketi aç ve mali müşavirle konuş. | Paddle onayı canlı bir site ister; uzun süren adım. |
| 5 | Dağıtım | App Store değil, doğrudan DMG (Developer ID + notarization). | App Store teknik olarak mümkün değil (aşağıda). |

---

## 1. Şarkı sözü telifi: en önemli konu

**Durum.** Sözlerin telifi söz yazarı ve yayıncılara aittir. Ücretli bir uygulamada tam sözü lisanssız göstermek ihlal sayılır. "Adil kullanım" ticari kullanımda ve eserin tamamı kullanılınca zayıflar.

- **LRCLIB** hiçbir lisans vermiyor. Sitesinde, API belgesinde ve deposunda sözlerin ticari kullanımına dair izin yok. LRCLIB ile ilişkili görünen bir geliştirici, sözlerin bir kısmının Musixmatch'ten toplandığını söylemiş.
- **Apple** üçüncü taraflara Apple Music sözlerini vermiyor (MusicKit'te söz yok).
- **Yaptırım örnekleri:**
  - LyricWiki uygulamaları (2009–10): kalıcı yasak ve elde edilen gelirin teslimi.
  - LiveUniverse (2012): 6.6 milyon $.
  - NMPA kampanyası (2013–14): 50 siteye bildirim gönderildi, bir kısmına dava açıldı.
  - Küçük bir uygulamaya karşı ilk adım genelde dava değil; yayıncıdan uyarı mektubu ya da ödeme sağlayıcısına şikâyet gelir. Ödeme sağlayıcıları şikâyette ödemeleri dondurabilir.
- **Rakip Huqqs** Musixmatch kullanıyor (yedek olarak LRCLIB). Gizlilik politikasında "Musixmatch şartları gereği sunucuda önbelleğe alınmaz" yazıyor; bu da gerçek bir anlaşma olduğunu düşündürüyor.
- **Spotify** sözleri Musixmatch lisansıyla gösteriyor.

**Seçenekler (riski en düşükten en yükseğe):**

1. **Lisanslı sağlayıcı (Musixmatch / LyricFind).** Temiz tek yol. Fiyatlar yayımlanmıyor; satış ekibine yazmak gerekiyor. Ücretsiz geliştirici planları ticari değil ve sözün yalnız ~%30'unu veriyor. Sorulacaklar:
   - abone başına mı, gösterim başına mı ödeme, asgari ücret var mı;
   - satır ve kelime zamanlı söz verip vermedikleri;
   - önbellek kuralları;
   - bölgeler;
   - küçük geliştirici / startup paketi.
2. **Kullanıcının kendi kaynağı.** Uygulama söz içermez; kullanıcı kendi LRC dosyalarını yükler ya da kendi seçtiği bir söz sunucusunu girer. Daha güvenli ama risksiz değil: varsayılan olarak LRCLIB'yi doldurmak ya da "her şarkının sözü" diye pazarlamak sorumluluğu geri getirir. Kullanılabilirliği de ciddi düşürür.
3. **Yalnız kanca kelimeleri / kısmi söz.** Riski azaltır ama eğlence ürününde alıntı istisnası net değil (AB'de istisnalar kapalı liste).
4. **Varsayılan olarak LRCLIB.** En riskli.

**Önerim:**

- Şimdi iki sağlayıcıya da yazıp yazılı teklif alalım.
- Geliştirme ve kapalı beta LRCLIB ile sürebilir, satış başlamadan karar verilir.
- Lansmandan önce bir Türk fikri mülkiyet avukatına danış.

**Ek kurallar (pazarlama):**

- Albüm kapağını yalnız çalan şarkı için göster. Reklam, ekran görüntüsü ve fragmanda gerçek kapak, gerçek söz ya da sanatçı adı kullanma; demo moddaki uydurma kapak ve satırlar kullanılır.
- Uygulama adında ve ikonda Apple markası kullanılmaz. Açıklamada "Works with Apple Music" denebilir; Apple'ın resmi rozeti ve "Apple and Apple Music are trademarks of Apple Inc." satırı eklenir.
- **Klip dışa aktarma özelliği yapılmamalı.** Bir klip söz, kayıt, senkron hakkı ve kapak içerir; DRM'li sesi de dışa aktaramayız. Yerine "görünüm kartı" (paket + palet + şarkı adı, söz ve ses yok) paylaşılabilir.

---

## 2. Dağıtım: App Store değil, doğrudan

**App Store olmaz.** Nedenleri:

- 2.5.1: yalnız açık API'ler; MediaRemote gizli bir framework.
- 2.4.5: sandbox zorunlu; paylaşılan yerlere sürücü kurulamaz (BlackHole); kendi lisans anahtarı ya da kopya koruması yasak; güncellemeler yalnız App Store'dan.

Core Audio process tap açık bir API; ileride işe yarar ama tek başına yetmez.

**Doğrudan dağıtım için gerekenler:**

- Apple Developer Program: yılda 99 $, bireysel kayıt yeterli. Satıcı adı olarak gerçek adın görünür.
- Developer ID sertifikası, hardened runtime, notarization. Tauri bunu `APPLE_SIGNING_IDENTITY` ve App Store Connect API anahtarıyla yapıyor.
- `NSMicrophoneUsageDescription` (BlackHole yolu) ve ileride `NSAudioCaptureUsageDescription` (process tap). İkincisi eksikse izin sessizce reddedilir ve hata da dönmez. Bunu "Music çalıyor ama ses gelmiyor" durumunu algılayıp düzeltme kartı göstererek yakalarız.
- Paketteki perl betiği ve framework de imzalanmalı.
- Güncelleme: Tauri updater (imzalı, GitHub Releases ya da R2'de statik `latest.json`). Sparkle eklentisi henüz genç.
- BlackHole GPL-3.0; pakete konmaz, kullanıcı oraya yönlendirilir. Asıl hedef process tap'e geçip BlackHole'ü tamamen kaldırmak. Kurulum zorluğu denemeden satışa geçişi en çok düşürecek şey.

**Risk:** mediaremote-adapter'ın perl yolu bir macOS güncellemesinde bozulabilir. Yedek olarak Music.app için AppleScript/JXA yolu hazır tutulmalı.

---

## 3. Ödeme altyapısı (Türkiye'den satış)

| Sağlayıcı | Türkiye | Ücret | Lisans anahtarı | Not |
|---|---|---|---|---|
| **Paddle** (önerim) | Bireysel satıcı kabul ediyor; Türk geliştiricilerden USD ödeme alındığına dair saha kanıtı var (resmî sayfa yok). | %5 + 50¢, her şey dahil (vergi, fatura, dolandırıcılık). | Yok, kendimiz yazarız. | Aylık ödeme, en az 100 $, havale ücreti 15 $ ya da Payoneer. Onay için canlı site gerekir: fiyat, şartlar, gizlilik, iade politikası. |
| Polar.sh | Desteklenen ülke listesinde var, ama Stripe Connect üzerinden ödüyor ve Türk geliştiricilerin ödeme alamadığına dair şikâyet var. | %5 + 50¢ (Pro planda %3.8 + 40¢), ABD dışı kartlarda +%1.5. | Var (yalnız çevrimiçi doğrulama). | Ancak gerçek bir test ödemesi Türk bankasına ulaşırsa. |
| Creem | Belirsiz | %3.9 + 40¢ | Var | Doğrulanmadı. |
| Lemon Squeezy | — | — | — | **Kapanıyor:** yeni kayıt 16 Kas 2026'da kapandı, 31 Mar 2027'de ödemeler duruyor. |
| Stripe | Türkiye yok | — | — | Yalnız yabancı şirketle (ör. ABD LLC, Atlas). |
| Gumroad | Türkiye'ye ödeme yok | %10 + 50¢ | Var | Kaçın. |
| Setapp | Ek kanal | Kullanıma göre pay | — | Lansmandan sonra başvurulabilir. |

**Vergi (mali müşavirle doğrula):**

- Şahıs şirketi gerekir (ticari kazanç mükellefi olmak; maaşlı çalışanlar yararlanamaz).
- Hizmet ihracatı kazanç indirimi 1 Ocak 2026'dan itibaren %100 (11257 sayılı Cumhurbaşkanı Kararı). Şart: kazancın tamamı beyan süresine kadar Türkiye'ye getirilmeli.
- Yurt dışı müşteriye verilen hizmette KDV istisnası var (KDVK 11/1-a). Belge gerekir; ödemeyi TL olarak almak iadeyi riske atabilir.
- **Sorulacak soru:** Paddle satıcı aracı (MoR) olduğu için yasal müşterimiz Paddle (Birleşik Krallık). Türkiye'deki son kullanıcılara satış bu durumu nasıl etkiler?
- GVK mükerrer 20/B istisnası yalnız uygulama mağazası üzerinden satılan mobil uygulamalar için; bizi kapsamaz.

**Lisans sistemi:**

- Paddle'ın webhook'larını dinleyen küçük bir sunucu (Cloudflare Worker) Ed25519 ile imzalı bir yetki belgesi verir. Belgede lisans no, plan, bitiş tarihi, cihaz kimliği ve yenileme tarihi bulunur.
- Uygulama yalnız açık anahtarı taşır. Doğrulama **Rust tarafında** yapılır (web görünümü kolay yamalanır). Ücretli paketler ancak yetki geçerliyse Rust'tan yüklenir.
- Belge macOS Anahtar Zinciri'nde saklanır. Cihaz kimliği IOPlatformUUID'nin hash'idir. 2–3 cihaz sınırı olur, kullanıcı cihazını kendisi kaldırabilir.
- Abonelikte 7–30 gün çevrimdışı tolerans var; ömür boyu lisans uzun ömürlü imzalı dosya alır.
- Bundan ötesine gitmeye değmez. Kırmak isteyen kırar; asıl korumamız güncellemeler ve sunucu tarafı özellikler (paket senkronu).
- Hazır alternatif: Keygen. Ücretsiz katmanı 100 kullanıcıyla sınırlı, ücretli katmanı ayda 49 $'dan başlıyor; kendi sunucunda barındırılan sürümü ücretsiz.

---

## 4. Ücretsiz sürüm ve fiyat

**Senin fikrin ("tek paket, 15 dk") için değerlendirme.**

- 15 dakikalık oturum sınırı Mac'te kanıtlanmış bir model. Rogue Amoeba yıllardır kullanıyor ve 15 günlük denemeden daha iyi sattığını yazdı.
- Ama denemeyi **tek bir pakete** kısmak ürünün asıl farkını saklar. Fark şu: her şarkının kendine özgü, elle editlenmiş gibi bir görünümü olması. Tek paket gören kullanıcı şablon görür; tam da olmamamız gereken şey.

**Önerim (iki araştırmanın birleşimi):**

1. **İlk 14 gün tam sürüm**, kart istenmez. Tersine deneme: kullanıcı Pro'yu yaşar, sonra kaybeder. 17 gün ve üzeri denemelerin daha iyi dönüştüğüne dair veri var (RevenueCat 2026).
2. **Sonra ücretsiz mod, süresiz:**
   - Yalnız **Otomatik** paket, tam kalitede. Büyü asla bozulmaz; kötü görünen ücretsiz sürüm en kötü reklamdır.
   - Oturum başına 15 dakika; sonra görüntü yavaşça kararır ve "devam etmek için Pro" kartı çıkar.
   - Köşede küçük, şık bir rozet.
3. **Pro:**
   - süre sınırı yok;
   - tüm hazır paketler ve gelecek paketler;
   - şarkıya paket sabitleme ve favoriler;
   - özel paket yapıcı;
   - ikinci ekran / projektör;
   - menü çubuğu modu;
   - 4K.
4. **Paywall'ın doğal anı:** kilitli bir pakete tıklamak. Arkada o paket **çalan şarkıda canlı** oynar. Bu kesinti değil, "bunu istiyorum" anı.

**Fiyatlar.**

| Ürün | Fiyat |
|---|---|
| Huqqs | 4.99 $/ay, 29.99 $/yıl, 14 gün deneme |
| Synesthesia | 99–249 $ tek sefer |
| Magic Music Visuals | 79.95 $ tek sefer |
| Resolume | 299 € |

- Yıllık genelde aylığın 5–6 katı, ömür boyu yıllığın 2.5–3 katı.
- **Öneri:** 5.99 $/ay · **39.99 $/yıl (varsayılan seçili, "ayda 3.33 $" olarak gösterilir)** · 99 $ ömür boyu.
- Lansmanda sınırlı sayıda "kurucu" ömür boyu: 79 $.
- Ömür boyu lisans uzun vadeli aboneleri yer; bu yüzden ucuz tutulmaz.

---

## 5. Arayüz yönü: "Sinema salonu, kontrol paneli değil"

**İlke.** Uygulama açılınca doğrudan çalan şarkının canlı edit'i görünür. Bütün kontroller yarı saydam küçük bir "çip"te durur ve 2.5 saniye fare hareket etmezse kaybolur. Görüntü gösterinin kendisi; arayüz onunla asla yarışmaz. Apple Music'in tam ekran sözleri kıyas çıtası: içerik arayüzün kendisi.

**Referanslar ve alınacaklar:**

- **Flighty** (Apple Design Award 2023): tek bir gerçek dünya benzetmesi, hata durumlarını önce tasarlamak. Bizim benzetmemiz **film afişi / plak kapağı duvarı** (paket galerisi). Önce tasarlanacak durumlar: söz yok, enstrümantal, ses gelmiyor, duraklatıldı, reklam.
- **(Not Boring) Habits** (ADA 2022): tek bir imza etkileşim, gerisi sade. Bizimki: paket seçince çalan şarkı **o anda yeniden editlenir**.
- **Sleeve** (Replay Software): hazır temalar aynı zamanda özel temanın başlangıcı; temalar paylaşılabilir küçük dosyalar.
- **Rogue Amoeba, Audio Hijack**: izinler için her biri yeşil/sarı durum gösteren satırlar. Process tap'e geçince "sürücü yok, yeniden başlatma yok" satış cümlesi olur.
- **Teenage Engineering**: kısıt estetik. Tek font ailesi, teknik bilgi (BPM, ton, zaman) mono fontla, çok az kontrol.
- **Raycast / Things**: klavye öncelikli; tam ekranda ⌘K ile paket değiştirme.

**Görsel dil (kararlar):**

- **Arayüz fontu:** sistem fontu (SF Pro, `system-ui`). Lisans gerekmez, gerçek Mac hissi verir. Teknik bilgi için SF Mono.
- **Marka fontu:** Instrument Serif (OFL, zaten projede); yalnız paket adlarında ve logoda. Inter / Geist gibi fontlar Mac'te "web uygulaması" gibi durur, kullanılmaz.
- **Renk:** saf siyah değil, siyaha yakın (#0B0B0C), böylece görüntünün siyahları daha derin görünür. **Sabit marka rengi yok:** vurgu rengi çalan şarkının paletinden gelir, arayüz her şarkıda kendi renginde olur.
- **Malzeme:** görüntünün üstündeki çipler ve paneller buzlu cam (blur + doygunluk); Ayarlar penceresinde macOS'un kendi vibrancy'si (macOS 26'da Liquid Glass).
- **Kontroller:** macOS standart boyutları, ok imleç, zıplama yok. Her ekranda tek dolu birincil buton.
- **Hareket:** 180–240 ms, ease-out. Görüntünün üstünde kaydırma değil solma.

**Ekranlar:**

1. **Sahne (ana ekran):** canlı edit. Sol altta çip: kapak, şarkı, sanatçı, aktif paket. Sağ altta: Paketler (⌘K), Tam ekran, ⋯. Hiçbir şey çalmıyorsa "Apple Music'te bir şey çal".
2. **Kurulum (3 adım, canlı demo üstünde):**
   - "Apple Music'te bir şey çal": şarkı algılanınca pencere tepki verir.
   - "Müziği duymasına izin ver": şimdilik BlackHole + Çok Çıkışlı Aygıt rehberi ve canlı ses göstergesi (sinyal gelince yeşil, "Test" düğmesi); ileride tek bir sistem izni.
   - "Tam ekrana geç" ve tek seferlik ışık hassasiyeti uyarısı, Sakin mod düğmesiyle birlikte.
3. **Paket galerisi:** sahnenin üstüne açılan panel, yeni pencere değil. Afiş kartları:
   - Önce, en büyük kartla **Otomatik**: "Her şarkı kendi edit'ini alır."
   - Sonra stil kiti aileleri: Sinematik, Kinetik, Ham, Rüya, Editoryal, Neon.
   - Sonra imza paketler.
   - Kartlarda fare üstüne gelince oynayan 4–6 sn'lik sessiz döngüler. Bunlar demo şarkıdan çevrimdışı üretilir; motor deterministik olduğu için tekrar üretilebilir.
   - Kilitli kartta küçük bir kilit olur; görsel soluklaştırılmaz.
4. **Paket detayı:** büyük önizleme **çalan şarkıda canlı**; "malzemeler" etiketleri (font sistemi, sahne, kamera dili, look). Butonlar: **Bu şarkıda kullan / Her şarkıda kullan / Özelleştir**.
5. **Paywall:** tek panel, arkada kilitli paketin canlı önizlemesi. Yıllık seçili gelir, ömür boyu yanında ayrı durur, aylık "diğer planlar" altındadır. Toplam fiyat açıkça yazılır; geri yükle, kod kullan, şartlar ve kapat (✕) da panelde bulunur.
6. **Tam ekran katmanı:** aynı çip, ⌘K paket değiştirici, ♥ bu şarkının görünümünü favorile, "bu şarkıda bu paketi sabitle", Sakin düğmesi. İmleç 2 sn sonra gizlenir.
7. **Ayarlar** (ayrı, standart macOS penceresi, ⌘,):
   - Genel: açılışta başlat, ekran seçimi, tam ekran başla.
   - Ses ve İzinler: durum satırları.
   - Sözler: offset, kaynaklar.
   - Erişilebilirlik: Sakin, flash sınırlayıcı, hareketi azalt, yazı boyu.
   - Hesap: plan, yenileme tarihi, yönet, geri yükle, kod.
   - Hakkında ve Krediler.
8. **Krediler ve lisanslar:** CC BY emojiler, OFL fontlar ve diğer bildirimler zaten zorunlu. Motorla çizilen bir **film jeneriği** olarak yapılır.
9. **Boş ve hata durumları:** söz yok, enstrümantal, ses sinyali yok, desteklenmeyen kaynak, çevrimdışı.

**Mac hissi (Tauri ayarları):**

- Overlay başlık çubuğu, içeri alınmış trafik ışıkları, gerçek macOS menüleri (Görünüm menüsünde paket ve offset kısayolları).
- Sistemin tam ekranı (⌃⌘F), çentik düzgün ele alınır.
- Pencere durumu hatırlanır; açılışta beyaz flaş olmaz.
- Metin seçimi, sağ tık menüsü ve lastik kaydırma kapalı.
- macOS'un hareketi azalt, kontrast ve saydamlığı azalt ayarlarına uyulur.

**Işık hassasiyeti (yayından önce şart):**

- WCAG 2.3.1'e göre saniyede 3'ten fazla flash olmamalı (ekranın geniş bir alanında belirgin parlaklık ya da doygun kırmızı değişimi).
- Motor zaten strobe yapmıyor ama kahraman flash'ı, drop ve payoff üst üste binebilir. Bu yüzden PostFX'e **küresel bir flash sınırlayıcı** eklenir: küçültülmüş bir karede parlaklık ve kırmızı değişimini ölçer, saniyede 3'ü aşınca flash'ları kısar.
- **Sakin mod** (sistemde "hareketi azalt" açıksa kendiliğinden açılır): sarsıntı, crash zoom, dünya dönüşü, parçalanma ve dolly zoom yok; flash yok; geçişler solma ya da kesme olur.
- Tek seferlik uyarı ekranı gösterilir; Huqqs da gösteriyor.

---

## 6. Eklenebilecek özellikler (değer ÷ emek)

| # | Özellik | Değer | Emek | Not |
|---|---|---|---|---|
| 1 | İkinci ekran / projektör (arayüz ana ekranda kalır) | Yüksek | Düşük | Parti, ev sineması; Pro'nun çapası |
| 2 | Klavye kısayolları + ⌘K paket değiştirici | Yüksek | Düşük | Boşluk, ←/→ offset, F, P, L, ♥ |
| 3 | Şarkıya paket sabitleme / favoriler | Yüksek | Düşük | Deterministik seed'e oturuyor |
| 4 | Sakin mod + flash sınırlayıcı | Yüksek (güven) | Düşük | Yayından önce şart |
| 5 | Spotify desteği | Yüksek | Orta | mediaremote zaten her kaynağı görüyor; process tap Spotify sesini de alır. Çoğu test ve offset işi |
| 6 | Menü çubuğu mini modu | Orta | Düşük–Orta | |
| 7 | Özel paket yapıcı (hazır paketten türet, `.pack` dosyası olarak paylaş) | Yüksek | Orta–Yüksek | Sleeve modeli |
| 8 | Ekran koruyucu / masaüstü duvar kâğıdı modu | Orta | Orta–Yüksek | Ekran koruyucu yerel kod ister |
| 9 | Syphon / NDI çıkışı (OBS, VJ) | Orta (niş) | Orta | Söz + müzik yayını telif riski; "yayına uygun" diye pazarlanmaz |
| 10 | Karaoke / parti modu (büyük yazı, sonraki satır önizlemesi) | Orta | Düşük | Vokal silme imkânsız (DRM); yalnız yerleşim |
| 11 | AirPlay / Apple TV | Orta | Sistem yansıtması bedava; tvOS uygulaması ayrı ürün | |
| ✗ | Sosyal medya için klip dışa aktarma | Talep yüksek | — | **Yapılmamalı:** telif (bkz. §1). Yerine "görünüm kartı" |

---

## 7. Paket modeli (teknik)

- Bir paket, planın serileştirilebilir bir **ezmesidir**:
  - stil kiti (`forceKit`);
  - yazı sistemi havuzu;
  - sahne havuzu;
  - look;
  - kamera dili;
  - süs yoğunluğu;
  - geçiş ağırlıkları.
- **Otomatik** = hiç ezme yok, yani bugünkü davranış.
- Debug URL'lerinin çoğu (`&plankit=`, `&scene=`, `&look=`, `&font=`, `&decor=`) zaten bu ezmelerin ilkel biçimi. Paket sistemi bunları kullanıcıya açık, kararlı bir yapıya dönüştürür.
- Paket hiçbir zaman tek bir görünüme kilitlemez, bir **havuz** daraltır. Böylece paket içinde de her şarkı farklı görünür; "şablon" hissi olmaz.
- Şarkı başı sabitleme: `{şarkıKimliği: paketId}` yerel olarak saklanır.

---

## 8. Web sitesi (sonra; şimdilik yalnız gereksinimler)

- Paddle onayı **canlı bir site** ister: fiyatlar, kullanım şartları, gizlilik politikası, iade politikası. Yani site satıştan önce zorunlu.
- **İçerik:**
  - indir (DMG);
  - fiyatlar ve Paddle ödeme sayfası;
  - hesap ve lisans yönetimi (Paddle müşteri portalı);
  - güncelleme manifesti (`latest.json`);
  - yasal sayfalar;
  - telif bildirim adresi.
- **Görseller:** yalnız demo moddan, uydurma kapak ve satırlarla. Gerçek şarkı, söz ve kapak kullanılmaz.
- Teknik seçim sonraki aşamada araştırılacak (statik site + Cloudflare; Paddle overlay checkout).

---

## 9. Sıra önerisi

**Şimdi, kodla paralel (senin tarafın):**

1. Musixmatch ve LyricFind'a teklif e-postası.
2. Mali müşavirle görüşme ve şahıs şirketi.
3. Apple Developer Program kaydı.

**Kod tarafı (benim tarafım):**

1. **Yerel kabuk:** overlay başlık çubuğu, menüler, sistem tam ekranı, pencere durumu, imleç gizleme, açılışta beyaz flaş olmaması.
2. **Güvenlik:** flash sınırlayıcı, Sakin mod, uyarı ekranı.
3. **Sahne + çip + klavye kısayolları** (⌘K iskeleti).
4. **Paket modeli:** ezme yapısı, Otomatik, şarkıya sabitleme, favoriler.
5. **Paket galerisi + detay:** çevrimdışı döngü üretici, afiş duvarı, çalan şarkıda canlı önizleme.
6. **Kurulum + Ses ve İzinler paneli.**
7. **Ayarlar penceresi + Krediler jeneriği.**
8. **Lisans ve ödeme:** Rust tarafında yetki, deneme, ücretsiz mod, paywall, Hesap ekranı. Paddle hesabı ve web sitesi gelince bağlanır.
9. **Sonra:** ikinci ekran, menü çubuğu, Spotify, özel paket yapıcı, process tap'i varsayılan yapmak.

---

## Kaynaklar (seçme)

- App Store kuralları: https://developer.apple.com/app-store/review/guidelines/
- Notarization ve Tauri imzalama: https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution · https://v2.tauri.app/distribute/sign/macos/ · https://v2.tauri.app/plugin/updater/
- Process tap izni: https://github.com/insidegui/AudioCap
- Paddle: https://www.paddle.com/pricing · https://www.paddle.com/help/start/account-verification/what-is-account-verification · Türkiye deneyimi: https://ceaksan.com/en/saas-payment-infrastructure-turkey
- Polar: https://polar.sh/docs/merchant-of-record/supported-countries · Türkiye ödeme sorunu: https://forum.juce.com/t/selling-a-plugin-from-turkey-stripe-and-paypal-dont-work-here-what-do-people-use/69590
- Lemon Squeezy kapanışı: https://docs.lemonsqueezy.com/migration
- Stripe Managed Payments uygunluk: https://docs.stripe.com/payments/managed-payments/eligibility
- Hizmet ihracatı %100: https://faturaport.com/blog/vergi/yazilim-ihracatinda-100-vergi-muafiyeti-11257-sayili-cumhurbaskani-karari-ve-sartlari
- Keygen kriptografi: https://keygen.sh/docs/api/cryptography/
- Deneme ve paywall verisi: https://www.revenuecat.com/blog/growth/subscription-app-trends-benchmarks-2026 · https://www.revenuecat.com/blog/growth/hard-paywall-vs-freemium · https://chartmogul.com/reports/saas-conversion-report/ · Rogue Amoeba: https://weblog.rogueamoeba.com/2025/08/21/when-a-bug-saved-the-company/
- Söz telifi: https://www.thefader.com/2019/06/26/who-owns-lyrics-explainer · https://www.nmpa.org/publishers-successfully-resolve-infringement-suit-against-motive-force-and-sean-colombo/ · https://musicrow.com/2012/10/major-publishers-awarded-6-6-million-in-lyrics-lawsuit/ · LRCLIB: https://lrclib.net/docs.md · https://news.ycombinator.com/item?id=37770851
- Huqqs: https://apps.apple.com/app/id6761159829 · https://huqqs.com/privacy · https://huqqs.com/terms
- Apple marka kuralları: https://marketing.services.apple/apple-music-identity-guidelines · https://www.apple.com/legal/intellectual-property/guidelinesfor3rdparties.html
- Tasarım: Flighty https://developer.apple.com/news/?id=970ncww4 · Habits https://developer.apple.com/news/?id=9ab1g4r3 · Sleeve https://replay.software/updates/whats-new-in-sleeve-2 · Audio Hijack https://weblog.rogueamoeba.com/2024/04/05/our-new-installer-free-setup-comes-to-audio-hijack/ · HIG https://developer.apple.com/design/human-interface-guidelines/apple-in-app-purchase · https://developer.apple.com/design/human-interface-guidelines/going-full-screen
- Işık hassasiyeti: https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold.html
