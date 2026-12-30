<p align="center"><img src="assets/logo.svg" width="96" alt=""></p>

# PDF Editor

A free, easy PDF editor for Windows and Mac. It works offline: your files stay on your computer. The only thing it asks the internet is the number of the latest version, and you can turn that off.

[Türkçe](#türkçe)

## What it does

- Click a text or a price in the PDF and change it; move, add and delete texts, images and shapes with alignment guides
- Change many prices at once (percent, amount, currency conversion) or update them from Excel
- See old and new values before saving
- Open many PDFs at once in tabs
- Signatures and stamps that look like real ink and don't hide what is below; bring images to front or send them to back
- Form filling, watermark, logo and page numbers
- Rearrange, rotate, split and merge pages; PDF to JPG/PNG and images to PDF
- Text recognition (OCR) for scanned pages, passwords, making files smaller, printing
- 12 languages: Turkish, Azerbaijani, English, Russian, Ukrainian, Kazakh, German, French, Spanish, Italian, Portuguese, Polish

The Ukrainian, Russian, Kazakh, German, French, Spanish, Italian, Portuguese and Polish texts have not been checked by native speakers yet. Corrections are welcome: `src/lang/`.

## Install

Open **Releases** on the right side of this page and download the file for your computer:

| Computer | File |
| --- | --- |
| Windows 10/11 (64-bit) | `PDF-Editor-Setup-…exe` |
| Mac with Apple chip (M1 or later) | `PDF-Editor-…-Mac-Apple-Silicon.zip` |
| Mac with Intel chip | `PDF-Editor-…-Mac-Intel.zip` |

### Windows

1. Double-click the downloaded `.exe` file.
2. The program has no paid signature, so Windows may show "Windows protected your PC". If you downloaded the file from this page, click **More info → Run anyway**.
3. Choose a language, click **Next**, choose a folder if you want, and click **Install**. Administrator rights are not needed.
4. Open PDF Editor from the desktop or the Start menu.

**Uninstall:** Windows Settings → Apps → PDF Editor → Uninstall. Your PDF files are not touched.

### Mac

1. Open the zip and drag **PDF Editor** into the **Applications** folder.
2. Open **Terminal**, paste this line and press Enter (once after each installation):

   ```
   xattr -cr "/Applications/PDF Editor.app" && codesign --force --deep --sign - "/Applications/PDF Editor.app"
   ```

   This is needed because the app doesn't carry Apple's paid developer signature. The line only removes this app's download mark and signs it on your own Mac.
3. Open PDF Editor.

The Mac version has had little testing on real Macs. Please open an issue if something doesn't work.

### Updating to a new version

The program tells you when a new version is out (you can turn this off in **Settings**). You don't need to uninstall the old version. Your settings, signatures and stamps stay.

**Windows**

1. Save your work and close PDF Editor.
2. Download the new `.exe` file from **Releases** and run it. It installs over the old version.

**Mac**

1. Save your work and quit PDF Editor (⌘Q).
2. Download the new zip for your Mac from **Releases** and open it.
3. Drag **PDF Editor** into the **Applications** folder and choose **Replace**.
4. Run the Terminal line from step 2 above again. It is needed after every update.

The phone version updates itself.

### Phone (Android and iPhone)

Open **https://ummanh.github.io/pdf-editor/** in the phone's browser. Nothing to install; after the first visit it also works offline. To use it like an app, choose **Add to home screen** in the browser menu (on iPhone: Safari → Share → Add to Home Screen).

The phone version has the same tools as the computer version. Files are processed on the phone and never uploaded; copies of the last five are kept in the browser for the **Recent files** list, which you can clear. Text recognition downloads its language files the first time you use it. Please open an issue if something does not work on your phone.

## First steps

1. Click **Open** and choose a PDF, or drop the file onto the window.
2. Click a text or price, type the new one and press Enter.
3. Click **Save**, or **Save as** to keep the original. Keep a copy of important files.

You can change the language in **Settings**.

## Building it yourself

You need Node.js 24 or later. The packages are built on Windows.

```
npm install
npm start        # run the program
npm test         # run the tests
npm run setup    # Windows installer → setup/
npm run mac      # Mac packages → mac/
npm run web      # phone version → dist/web/
```

## Licence

PDF Editor is free software under the [GNU AGPL 3.0](LICENSE) or any later version, and comes without any warranty. If you distribute the program or a changed version of it, you must also provide its source code under the same licence.

It uses [MuPDF](https://mupdf.com) (AGPL 3.0), [Tesseract OCR](https://github.com/tesseract-ocr/tesseract) and [tesseract.js](https://github.com/naptha/tesseract.js) (Apache 2.0) and [Electron](https://www.electronjs.org) (MIT). The phone version includes the fonts Arimo, Tinos, Cousine and Carlito (SIL Open Font License). The full list and licence texts are in [THIRD-PARTY.txt](THIRD-PARTY.txt).

This project is not affiliated with Adobe or Artifex.

---

## Türkçe

Windows ve Mac için ücretsiz, kolay bir PDF düzenleyici. İnternetsiz çalışır; dosyalarınız bilgisayarınızda kalır. İnternete yalnızca son sürümün numarasını sorar, bunu da kapatabilirsiniz.

- PDF'teki yazıya veya fiyata tıklayıp değiştirin; yazıları, resimleri ve şekilleri hizalama çizgileriyle taşıyın, ekleyin, silin
- Fiyatları toplu değiştirin (yüzde, tutar, para birimi) veya Excel'den güncelleyin
- Kaydetmeden önce eski ve yeni değerleri görün
- Sekmelerle aynı anda birçok PDF açın
- Gerçek mürekkep gibi duran, altını kapatmayan imza ve kaşe; resimleri öne getirme, arkaya gönderme
- Form doldurma, filigran, logo ve sayfa numarası
- Sayfaları sıralama, döndürme, ayırma ve birleştirme; PDF'ten JPG/PNG, resimlerden PDF
- Taranmış sayfalarda yazı tanıma, parola, dosya küçültme, yazdırma
- 12 dil

### Kurulum

Bu sayfanın sağındaki **Releases** bölümünü açın ve bilgisayarınıza uygun dosyayı indirin:

| Bilgisayar | Dosya |
| --- | --- |
| Windows 10/11 (64 bit) | `PDF-Editor-Setup-…exe` |
| Apple işlemcili Mac (M1 ve sonrası) | `PDF-Editor-…-Mac-Apple-Silicon.zip` |
| Intel işlemcili Mac | `PDF-Editor-…-Mac-Intel.zip` |

**Windows**

1. İndirdiğiniz `.exe` dosyasına çift tıklayın.
2. Programın ücretli imzası olmadığı için "Windows kişisel bilgisayarınızı korudu" uyarısı çıkabilir. Dosyayı bu sayfadan indirdiyseniz **Ek bilgi → Yine de çalıştır**'a basın.
3. Dili seçin, **İleri**'ye basın, isterseniz klasörü değiştirin ve **Kur**'a basın. Yönetici izni gerekmez.
4. PDF Editor'ı masaüstünden veya Başlat menüsünden açın.

Kaldırmak için: Windows Ayarlar → Uygulamalar → PDF Editor → Kaldır. PDF dosyalarınıza dokunulmaz.

**Mac**

1. Zip dosyasını açın, **PDF Editor**'ı **Uygulamalar** klasörüne sürükleyin.
2. **Terminal**'i açın, şu satırı yapıştırıp Enter'a basın (her kurulumdan sonra bir kez):

   ```
   xattr -cr "/Applications/PDF Editor.app" && codesign --force --deep --sign - "/Applications/PDF Editor.app"
   ```

   Uygulama Apple'ın ücretli geliştirici imzasını taşımadığı için gereklidir.
3. PDF Editor'ı açın.

Mac sürümü gerçek Mac'lerde az denendi. Sorun olursa bu sayfadaki **Issues** bölümüne yazın.

### Yeni sürüme güncelleme

Yeni sürüm çıkınca program haber verir (**Ayarlar**'dan kapatabilirsiniz). Eski sürümü kaldırmanız gerekmez. Ayarlarınız, imza ve kaşeleriniz kalır.

**Windows**

1. İşinizi kaydedip PDF Editor'ı kapatın.
2. **Releases** bölümünden yeni `.exe` dosyasını indirip çalıştırın. Eskisinin üzerine kurulur.

**Mac**

1. İşinizi kaydedip PDF Editor'dan çıkın (⌘Q).
2. **Releases** bölümünden Mac'inize uygun yeni zip dosyasını indirip açın.
3. **PDF Editor**'ı **Uygulamalar** klasörüne sürükleyin ve **Değiştir**'i seçin.
4. Yukarıdaki 2. adımda verilen Terminal satırını yeniden çalıştırın. Her güncellemeden sonra gerekir.

Telefon sürümü kendiliğinden güncellenir.

**Telefon (Android ve iPhone)**

Telefonun tarayıcısında **https://ummanh.github.io/pdf-editor/** adresini açın. Kurulum gerekmez; ilk açılıştan sonra internetsiz de çalışır. Uygulama gibi kullanmak için tarayıcı menüsünden **Ana ekrana ekle**'yi seçin (iPhone'da: Safari → Paylaş → Ana Ekrana Ekle).

Telefonda bilgisayar sürümündeki araçların hepsi vardır. Dosyalar telefonda işlenir, hiçbir yere yüklenmez; son beş dosyanın kopyası **Son açılanlar** listesi için tarayıcıda saklanır, listeyi temizleyebilirsiniz. Yazı tanıma, dil dosyalarını ilk kullanımda indirir. Telefonunuzda sorun olursa **Issues** bölümüne yazın.

### İlk kullanım

1. **Aç**'a basıp PDF seçin veya dosyayı pencereye bırakın.
2. Yazıya veya fiyata tıklayın, yenisini yazıp Enter'a basın.
3. **Kaydet**'e veya aslını korumak için **Farklı kaydet**'e basın. Önemli dosyaların kopyasını saklayın.

**Lisans:** [GNU AGPL 3.0](LICENSE) veya daha yeni sürümü. Program garantisizdir. Programı veya değiştirilmiş halini dağıtırsanız kaynak kodunu da aynı lisansla sunmanız gerekir.
