; Kurulum ekranları: dil → hoş geldiniz → koşullar → klasör → kurulum → bitti
; Dil kodları: 1055 Türkçe, 1068 Azerice, 1033 İngilizce, 1049 Rusça, 1058 Ukraynaca, 1087 Kazakça,
; 1031 Almanca, 1036 Fransızca, 3082 İspanyolca, 1040 İtalyanca, 1046 Portekizce, 1045 Lehçe
!define BR "$\r$\n"
!define PED_DIR "${__FILEDIR__}\installer"

!define MUI_LANGDLL_WINDOWTITLE "PDF Editor"
!define MUI_LANGDLL_INFO "Dil seçin  /  Select a language"
!define MUI_LANGDLL_ALLLANGUAGES

!ifndef BUILD_UNINSTALLER
  LangString pedWelcomeTitle 1055 "PDF Editor ${VERSION} kurulumuna hoş geldiniz"
  LangString pedWelcomeTitle 1068 "PDF Editor ${VERSION} quraşdırılmasına xoş gəlmisiniz"
  LangString pedWelcomeTitle 1033 "Welcome to PDF Editor ${VERSION} Setup"
  LangString pedWelcome 1055 "PDF dosyalarındaki yazıları, fiyatları ve resimleri kolayca değiştirin.$\r$\n$\r$\nDosyalarınız bilgisayarınızda kalır, internete gönderilmez.$\r$\n$\r$\nDevam etmek için İleri'ye basın."
  LangString pedWelcome 1068 "PDF fayllarındakı yazıları, qiymətləri və şəkilləri asanlıqla dəyişin.$\r$\n$\r$\nFayllarınız kompüterinizdə qalır, internetə göndərilmir.$\r$\n$\r$\nDavam etmək üçün Növbəti düyməsini basın."
  LangString pedWelcome 1033 "Easily change the text, prices and images in your PDF files.$\r$\n$\r$\nYour files stay on your computer and are never sent to the internet.$\r$\n$\r$\nClick Next to continue."
  LangString pedNoWrite 1055 "Bu klasöre yazılamıyor:$\r$\n$INSTDIR$\r$\n$\r$\nProgram Files gibi klasörler yönetici izni ister. Lütfen başka bir klasör seçin."
  LangString pedNoWrite 1068 "Bu qovluğa yazmaq olmur:$\r$\n$INSTDIR$\r$\n$\r$\nProgram Files kimi qovluqlar administrator icazəsi tələb edir. Başqa qovluq seçin."
  LangString pedNoWrite 1033 "This folder can't be written to:$\r$\n$INSTDIR$\r$\n$\r$\nFolders such as Program Files need administrator rights. Please choose another folder."
  LangString pedNotEmpty 1055 "Bu klasörde başka dosyalar var:$\r$\n$INSTDIR$\r$\n$\r$\nDosyalarınız program kaldırılırken silinmesin diye lütfen başka bir klasör seçin."
  LangString pedNotEmpty 1068 "Bu qovluqda başqa fayllar var:$\r$\n$INSTDIR$\r$\n$\r$\nProqram silinəndə fayllarınız da silinməsin deyə başqa qovluq seçin."
  LangString pedNotEmpty 1033 "This folder contains other files:$\r$\n$INSTDIR$\r$\n$\r$\nTo keep them safe when the program is uninstalled, please choose another folder."
  LangString pedInfoText 1055 "Bu sayfa bilgi içindir; programı kullanmak için bir koşulu kabul etmeniz gerekmez."
  LangString pedInfoText 1068 "Bu səhifə məlumat üçündür; proqramdan istifadə etmək üçün heç bir şərti qəbul etməyiniz lazım deyil."
  LangString pedInfoText 1033 "This page is for information; you don't have to accept anything to use the program."
  LangString pedDoneTitle 1055 "PDF Editor hazır"
  LangString pedDoneTitle 1068 "PDF Editor hazırdır"
  LangString pedDoneTitle 1033 "PDF Editor is ready"
  LangString pedDone 1055 "Program bilgisayarınıza kuruldu. Masaüstünden veya Başlat menüsünden açabilirsiniz.$\r$\n$\r$\nKurulumu kapatmak için Bitir'e basın."
  LangString pedDone 1068 "Proqram kompüterinizə quraşdırıldı. Onu masaüstündən və ya Başlat menyusundan aça bilərsiniz.$\r$\n$\r$\nBağlamaq üçün Bitir düyməsini basın."
  LangString pedDone 1033 "The program has been installed. You can open it from the desktop or the Start menu.$\r$\n$\r$\nClick Finish to close Setup."
  LicenseLangString pedLicense 1055 "${PED_DIR}\license_tr.txt"
  LicenseLangString pedLicense 1068 "${PED_DIR}\license_az.txt"
  LicenseLangString pedLicense 1033 "${PED_DIR}\license_en.txt"
  LangString pedWelcomeTitle 1031 "Willkommen beim Setup von PDF Editor ${VERSION}"
  LangString pedWelcome 1031 "Ändern Sie ganz einfach Texte, Preise und Bilder in Ihren PDF-Dateien.${BR}${BR}Ihre Dateien bleiben auf Ihrem Computer und werden nie ins Internet gesendet.${BR}${BR}Klicken Sie auf Weiter, um fortzufahren."
  LangString pedNoWrite 1031 "In diesen Ordner kann nicht geschrieben werden:${BR}$INSTDIR${BR}${BR}Ordner wie Program Files erfordern Administratorrechte. Bitte wählen Sie einen anderen Ordner."
  LangString pedNotEmpty 1031 "Dieser Ordner enthält andere Dateien:${BR}$INSTDIR${BR}${BR}Damit sie beim Deinstallieren nicht gelöscht werden, wählen Sie bitte einen anderen Ordner."
  LangString pedInfoText 1031 "Diese Seite dient der Information; um das Programm zu verwenden, müssen Sie nichts annehmen."
  LangString pedDoneTitle 1031 "PDF Editor ist bereit"
  LangString pedDone 1031 "Das Programm wurde installiert. Sie können es vom Desktop oder über das Startmenü öffnen.${BR}${BR}Klicken Sie auf Fertigstellen, um das Setup zu schließen."
  LicenseLangString pedLicense 1031 "${PED_DIR}\license_de.txt"
  LangString pedWelcomeTitle 1036 "Bienvenue dans l'installation de PDF Editor ${VERSION}"
  LangString pedWelcome 1036 "Modifiez facilement les textes, les prix et les images de vos fichiers PDF.${BR}${BR}Vos fichiers restent sur votre ordinateur et ne sont jamais envoyés sur internet.${BR}${BR}Cliquez sur Suivant pour continuer."
  LangString pedNoWrite 1036 "Impossible d'écrire dans ce dossier :${BR}$INSTDIR${BR}${BR}Les dossiers comme Program Files demandent des droits d'administrateur. Choisissez un autre dossier."
  LangString pedNotEmpty 1036 "Ce dossier contient d'autres fichiers :${BR}$INSTDIR${BR}${BR}Pour qu'ils ne soient pas supprimés avec le programme, choisissez un autre dossier."
  LangString pedInfoText 1036 "Cette page est fournie à titre d'information ; vous n'avez rien à accepter pour utiliser le programme."
  LangString pedDoneTitle 1036 "PDF Editor est prêt"
  LangString pedDone 1036 "Le programme est installé. Vous pouvez l'ouvrir depuis le bureau ou le menu Démarrer.${BR}${BR}Cliquez sur Fermer pour quitter l'installation."
  LicenseLangString pedLicense 1036 "${PED_DIR}\license_fr.txt"
  LangString pedWelcomeTitle 1040 "Benvenuto nell'installazione di PDF Editor ${VERSION}"
  LangString pedWelcome 1040 "Modifica facilmente testi, prezzi e immagini nei tuoi file PDF.${BR}${BR}I tuoi file restano sul tuo computer e non vengono mai inviati su internet.${BR}${BR}Fai clic su Avanti per continuare."
  LangString pedNoWrite 1040 "Impossibile scrivere in questa cartella:${BR}$INSTDIR${BR}${BR}Cartelle come Program Files richiedono i diritti di amministratore. Scegli un'altra cartella."
  LangString pedNotEmpty 1040 "Questa cartella contiene altri file:${BR}$INSTDIR${BR}${BR}Per evitare che vengano eliminati con il programma, scegli un'altra cartella."
  LangString pedInfoText 1040 "Questa pagina è solo informativa; per usare il programma non devi accettare nulla."
  LangString pedDoneTitle 1040 "PDF Editor è pronto"
  LangString pedDone 1040 "Il programma è stato installato. Puoi aprirlo dal desktop o dal menu Start.${BR}${BR}Fai clic su Chiudi per chiudere l'installazione."
  LicenseLangString pedLicense 1040 "${PED_DIR}\license_it.txt"
  LangString pedWelcomeTitle 1045 "Witamy w instalatorze PDF Editor ${VERSION}"
  LangString pedWelcome 1045 "Łatwo zmieniaj teksty, ceny i obrazy w plikach PDF.${BR}${BR}Twoje pliki pozostają na komputerze i nigdy nie są wysyłane do internetu.${BR}${BR}Kliknij Dalej, aby kontynuować."
  LangString pedNoWrite 1045 "Nie można zapisywać w tym folderze:${BR}$INSTDIR${BR}${BR}Foldery takie jak Program Files wymagają uprawnień administratora. Wybierz inny folder."
  LangString pedNotEmpty 1045 "Ten folder zawiera inne pliki:${BR}$INSTDIR${BR}${BR}Aby nie zostały usunięte razem z programem, wybierz inny folder."
  LangString pedInfoText 1045 "Ta strona ma charakter informacyjny; aby używać programu, nie musisz niczego akceptować."
  LangString pedDoneTitle 1045 "PDF Editor jest gotowy"
  LangString pedDone 1045 "Program został zainstalowany. Możesz go otworzyć z pulpitu lub z menu Start.${BR}${BR}Kliknij Zakończ, aby zamknąć instalator."
  LicenseLangString pedLicense 1045 "${PED_DIR}\license_pl.txt"
  LangString pedWelcomeTitle 1046 "Bem-vindo à instalação do PDF Editor ${VERSION}"
  LangString pedWelcome 1046 "Altere facilmente textos, preços e imagens nos seus arquivos PDF.${BR}${BR}Seus arquivos ficam no seu computador e nunca são enviados para a internet.${BR}${BR}Clique em Próximo para continuar."
  LangString pedNoWrite 1046 "Não é possível gravar nesta pasta:${BR}$INSTDIR${BR}${BR}Pastas como Program Files exigem permissão de administrador. Escolha outra pasta."
  LangString pedNotEmpty 1046 "Esta pasta contém outros arquivos:${BR}$INSTDIR${BR}${BR}Para que não sejam excluídos com o programa, escolha outra pasta."
  LangString pedInfoText 1046 "Esta página é informativa; você não precisa aceitar nada para usar o programa."
  LangString pedDoneTitle 1046 "O PDF Editor está pronto"
  LangString pedDone 1046 "O programa foi instalado. Você pode abri-lo pela área de trabalho ou pelo menu Iniciar.${BR}${BR}Clique em Concluir para fechar a instalação."
  LicenseLangString pedLicense 1046 "${PED_DIR}\license_pt.txt"
  LangString pedWelcomeTitle 1049 "Вас приветствует установка PDF Editor ${VERSION}"
  LangString pedWelcome 1049 "Легко меняйте текст, цены и изображения в файлах PDF.${BR}${BR}Ваши файлы остаются на компьютере и не отправляются в интернет.${BR}${BR}Чтобы продолжить, нажмите «Далее»."
  LangString pedNoWrite 1049 "В эту папку нельзя записать файлы:${BR}$INSTDIR${BR}${BR}Для таких папок, как Program Files, нужны права администратора. Выберите другую папку."
  LangString pedNotEmpty 1049 "В этой папке есть другие файлы:${BR}$INSTDIR${BR}${BR}Чтобы они не удалились вместе с программой, выберите другую папку."
  LangString pedInfoText 1049 "Эта страница носит справочный характер; чтобы пользоваться программой, ничего принимать не нужно."
  LangString pedDoneTitle 1049 "PDF Editor готов к работе"
  LangString pedDone 1049 "Программа установлена. Её можно открыть с рабочего стола или из меню «Пуск».${BR}${BR}Чтобы закрыть окно установки, нажмите «Готово»."
  LicenseLangString pedLicense 1049 "${PED_DIR}\license_ru.txt"
  LangString pedWelcomeTitle 1058 "Вас вітає встановлення PDF Editor ${VERSION}"
  LangString pedWelcome 1058 "Легко змінюйте текст, ціни та зображення у файлах PDF.${BR}${BR}Ваші файли залишаються на комп'ютері й не надсилаються в інтернет.${BR}${BR}Щоб продовжити, натисніть «Далі»."
  LangString pedNoWrite 1058 "У цю папку не можна записати файли:${BR}$INSTDIR${BR}${BR}Для таких папок, як Program Files, потрібні права адміністратора. Виберіть іншу папку."
  LangString pedNotEmpty 1058 "У цій папці є інші файли:${BR}$INSTDIR${BR}${BR}Щоб вони не видалилися разом із програмою, виберіть іншу папку."
  LangString pedInfoText 1058 "Ця сторінка має довідковий характер; щоб користуватися програмою, нічого приймати не потрібно."
  LangString pedDoneTitle 1058 "PDF Editor готовий до роботи"
  LangString pedDone 1058 "Програму встановлено. Її можна відкрити з робочого стола або з меню «Пуск».${BR}${BR}Щоб закрити вікно встановлення, натисніть «Кінець»."
  LicenseLangString pedLicense 1058 "${PED_DIR}\license_uk.txt"
  LangString pedWelcomeTitle 1087 "PDF Editor ${VERSION} орнатуына қош келдіңіз"
  LangString pedWelcome 1087 "PDF файлдарындағы мәтінді, бағаларды және суреттерді оңай өзгертіңіз.${BR}${BR}Файлдарыңыз компьютеріңізде қалады, интернетке жіберілмейді.${BR}${BR}Жалғастыру үшін «Келесі» түймесін басыңыз."
  LangString pedNoWrite 1087 "Бұл қалтаға жазу мүмкін емес:${BR}$INSTDIR${BR}${BR}Program Files сияқты қалталарға әкімші құқығы керек. Басқа қалта таңдаңыз."
  LangString pedNotEmpty 1087 "Бұл қалтада басқа файлдар бар:${BR}$INSTDIR${BR}${BR}Бағдарлама жойылғанда олар да өшіп кетпеуі үшін басқа қалта таңдаңыз."
  LangString pedInfoText 1087 "Бұл бет ақпарат үшін берілген; бағдарламаны пайдалану үшін ештеңе қабылдаудың қажеті жоқ."
  LangString pedDoneTitle 1087 "PDF Editor дайын"
  LangString pedDone 1087 "Бағдарлама орнатылды. Оны жұмыс үстелінен немесе «Бастау» мәзірінен аша аласыз.${BR}${BR}Орнату терезесін жабу үшін «Дайын» түймесін басыңыз."
  LicenseLangString pedLicense 1087 "${PED_DIR}\license_kk.txt"
  LangString pedWelcomeTitle 3082 "Bienvenido a la instalación de PDF Editor ${VERSION}"
  LangString pedWelcome 3082 "Cambie fácilmente los textos, precios e imágenes de sus archivos PDF.${BR}${BR}Sus archivos permanecen en su equipo y nunca se envían a internet.${BR}${BR}Haga clic en Siguiente para continuar."
  LangString pedNoWrite 3082 "No se puede escribir en esta carpeta:${BR}$INSTDIR${BR}${BR}Las carpetas como Program Files requieren permisos de administrador. Elija otra carpeta."
  LangString pedNotEmpty 3082 "Esta carpeta contiene otros archivos:${BR}$INSTDIR${BR}${BR}Para que no se eliminen al desinstalar el programa, elija otra carpeta."
  LangString pedInfoText 3082 "Esta página es informativa; no tiene que aceptar nada para usar el programa."
  LangString pedDoneTitle 3082 "PDF Editor está listo"
  LangString pedDone 3082 "El programa se ha instalado. Puede abrirlo desde el escritorio o el menú Inicio.${BR}${BR}Haga clic en Terminar para cerrar la instalación."
  LicenseLangString pedLicense 3082 "${PED_DIR}\license_es.txt"
!else
  LangString pedForget 1055 "Ayarlar, son dosyalar listesi, kayıtlı imza ve kaşe resimleri ile kaydedilmemiş değişikliklerin yedeği de silinsin mi?$\r$\n$\r$\nPDF dosyalarınıza dokunulmaz."
  LangString pedForget 1068 "Ayarlar, son fayllar siyahısı, saxlanmış imza və möhür şəkilləri, eləcə də yadda saxlanmamış dəyişikliklərin nüsxəsi də silinsin?$\r$\n$\r$\nPDF fayllarınıza toxunulmur."
  LangString pedForget 1033 "Also delete the settings, the recent files list, saved signature and stamp pictures and the backup of unsaved changes?$\r$\n$\r$\nYour PDF files are not touched."
  LangString pedForget 1031 "Sollen auch die Einstellungen, die Liste der zuletzt geöffneten Dateien, gespeicherte Unterschriften- und Stempelbilder und die Sicherung nicht gespeicherter Änderungen gelöscht werden?${BR}${BR}Ihre PDF-Dateien bleiben unberührt."
  LangString pedForget 1036 "Supprimer aussi les paramètres, la liste des fichiers récents, les images de signature et de tampon enregistrées et la sauvegarde des modifications non enregistrées ?${BR}${BR}Vos fichiers PDF ne sont pas touchés."
  LangString pedForget 1040 "Eliminare anche le impostazioni, l'elenco dei file recenti, le immagini di firma e timbro salvate e la copia delle modifiche non salvate?${BR}${BR}I tuoi file PDF non vengono toccati."
  LangString pedForget 1045 "Usunąć także ustawienia, listę ostatnich plików, zapisane obrazy podpisu i pieczątki oraz kopię niezapisanych zmian?${BR}${BR}Twoje pliki PDF pozostaną bez zmian."
  LangString pedForget 1046 "Excluir também as configurações, a lista de arquivos recentes, as imagens de assinatura e carimbo salvas e a cópia das alterações não salvas?${BR}${BR}Seus arquivos PDF não são afetados."
  LangString pedForget 1049 "Удалить также настройки, список недавних файлов, сохранённые изображения подписи и печати и копию несохранённых изменений?${BR}${BR}Ваши файлы PDF не затрагиваются."
  LangString pedForget 1058 "Видалити також налаштування, список нещодавніх файлів, збережені зображення підпису й печатки та копію незбережених змін?${BR}${BR}Ваші файли PDF не змінюються."
  LangString pedForget 1087 "Баптаулар, соңғы файлдар тізімі, сақталған қолтаңба мен мөр суреттері және сақталмаған өзгерістердің көшірмесі де өшірілсін бе?${BR}${BR}PDF файлдарыңызға тиіспейді."
  LangString pedForget 3082 "¿Eliminar también los ajustes, la lista de archivos recientes, las imágenes de firma y sello guardadas y la copia de los cambios sin guardar?${BR}${BR}Sus archivos PDF no se tocan."
!endif

!macro customWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "$(pedWelcomeTitle)"
  !define MUI_WELCOMEPAGE_TEXT "$(pedWelcome)"
  !insertmacro MUI_PAGE_WELCOME
!macroend

!macro licensePage
  !define MUI_LICENSEPAGE_BUTTON "$(^NextBtn)" ; AGPL, programı kullanmak için kabul istemez
  !define MUI_LICENSEPAGE_TEXT_BOTTOM "$(pedInfoText)"
  !insertmacro MUI_PAGE_LICENSE "$(pedLicense)"
!macroend

; Hazır metinlerin eksik Azerice, Türkçe ve Kazakça karşılıkları
!macro pedText ID AZ TR
  LangString ${ID} 1068 "${AZ}"
  LangString ${ID} 1055 "${TR}"
!macroend

!macro customHeader
  !insertmacro MUI_LANGUAGEEX "${PED_DIR}" "Azerbaijani"
  !insertmacro MUI_LANGUAGEEX "${PED_DIR}" "Kazakh"
  ; Dil listesinde yalnızca "Español" yazsın
  !searchreplace MUI_LANGDLL_LANGUAGES `${MUI_LANGDLL_LANGUAGES}` " (Alfabetización Internacional)" ""
  !pragma warning push
  !pragma warning disable 6030 ; Türkçe satırlar İngilizce yazılmış olanların yerine geçer
  !insertmacro pedText win7Required "Windows 7 və ya daha yeni versiya lazımdır" "Windows 7 veya üstü gerekli"
  !insertmacro pedText x64WinRequired "64-bit Windows lazımdır" "64 bit Windows gerekli"
  !insertmacro pedText appRunning "${PRODUCT_NAME} açıqdır.$\r$\nBağlamaq üçün OK düyməsini basın.$\r$\nBağlanmasa, özünüz bağlayın." "${PRODUCT_NAME} açık.$\r$\nKapatmak için Tamam'a basın.$\r$\nKapanmazsa elle kapatın."
  !insertmacro pedText appCannotBeClosed "${PRODUCT_NAME} bağlana bilmir.$\r$\nÖzünüz bağlayıb yenidən yoxlayın." "${PRODUCT_NAME} kapatılamıyor.$\r$\nElle kapatıp yeniden deneyin."
  !insertmacro pedText installing "Quraşdırılır, gözləyin..." "Kuruluyor, lütfen bekleyin..."
  !insertmacro pedText areYouSureToUninstall "${PRODUCT_NAME} silinsin?" "${PRODUCT_NAME} kaldırılsın mı?"
  !insertmacro pedText decompressionFailed "Fayllar açılmadı. Quraşdırmanı yenidən başladın." "Dosyalar açılamadı. Kurulumu yeniden başlatın."
  !insertmacro pedText uninstallFailed "Köhnə proqram faylları silinmədi. Quraşdırmanı yenidən başladın." "Eski program dosyaları kaldırılamadı. Kurulumu yeniden başlatın."
  !insertmacro pedText appClosing "${PRODUCT_NAME} bağlanır..." "${PRODUCT_NAME} kapatılıyor..."
  !insertmacro pedText chooseInstallationOptions "Quraşdırma seçimləri" "Kurulum seçenekleri"
  !insertmacro pedText chooseUninstallationOptions "Silmə seçimləri" "Kaldırma seçenekleri"
  !insertmacro pedText whichInstallationShouldBeRemoved "Hansı quraşdırma silinsin?" "Hangi kurulum kaldırılsın?"
  !insertmacro pedText whoShouldThisApplicationBeInstalledFor "Proqram kimin üçün quraşdırılsın?" "Program kimin için kurulsun?"
  !insertmacro pedText selectUserMode "Bütün istifadəçilər və ya yalnız siz" "Bütün kullanıcılar veya yalnızca siz"
  !insertmacro pedText whichInstallationRemove "Hansı quraşdırma silinsin?" "Hangi kurulum kaldırılsın?"
  !insertmacro pedText freshInstallForAll "Bütün istifadəçilər üçün quraşdırma" "Bütün kullanıcılar için kurulum"
  !insertmacro pedText freshInstallForCurrent "Yalnız bu istifadəçi üçün quraşdırma" "Yalnızca bu kullanıcı için kurulum"
  !insertmacro pedText onlyForMe "Yalnız &mənim üçün" "Yalnızca &benim için"
  !insertmacro pedText forAll "&Bütün istifadəçilər" "Bütün &kullanıcılar"
  !insertmacro pedText loginWithAdminAccount "Administrator hesabı lazımdır" "Yönetici hesabı gerekli"
  !insertmacro pedText perUserInstallExists "Bu istifadəçi üçün artıq quraşdırılıb." "Bu kullanıcı için zaten kurulu."
  !insertmacro pedText perUserInstall "Bu istifadəçi üçün quraşdırılıb." "Bu kullanıcı için kurulu."
  !insertmacro pedText perMachineInstallExists "Bütün istifadəçilər üçün artıq quraşdırılıb." "Bütün kullanıcılar için zaten kurulu."
  !insertmacro pedText perMachineInstall "Bütün istifadəçilər üçün quraşdırılıb." "Bütün kullanıcılar için kurulu."
  !insertmacro pedText reinstallUpgrade "Yenilənəcək." "Yenilenecek."
  !insertmacro pedText uninstall "Silinəcək." "Kaldırılacak."
  LangString win7Required 1087 "Windows 7 немесе одан жаңа нұсқа қажет"
  LangString x64WinRequired 1087 "64 биттік Windows қажет"
  LangString appRunning 1087 "${PRODUCT_NAME} ашық.${BR}Жабу үшін OK түймесін басыңыз.${BR}Жабылмаса, өзіңіз жабыңыз."
  LangString appCannotBeClosed 1087 "${PRODUCT_NAME} жабылмайды.${BR}Өзіңіз жауып, қайталап көріңіз."
  LangString installing 1087 "Орнатылуда, күте тұрыңыз..."
  LangString areYouSureToUninstall 1087 "${PRODUCT_NAME} жойылсын ба?"
  LangString decompressionFailed 1087 "Файлдар ашылмады. Орнатуды қайта бастаңыз."
  LangString uninstallFailed 1087 "Ескі бағдарлама файлдары жойылмады. Орнатуды қайта бастаңыз."
  LangString appClosing 1087 "${PRODUCT_NAME} жабылуда..."
  LangString chooseInstallationOptions 1087 "Орнату параметрлері"
  LangString chooseUninstallationOptions 1087 "Жою параметрлері"
  LangString whichInstallationShouldBeRemoved 1087 "Қай орнатылым жойылсын?"
  LangString whoShouldThisApplicationBeInstalledFor 1087 "Бағдарлама кім үшін орнатылсын?"
  LangString selectUserMode 1087 "Барлық пайдаланушылар немесе тек сіз"
  LangString whichInstallationRemove 1087 "Қай орнатылым жойылсын?"
  LangString freshInstallForAll 1087 "Барлық пайдаланушылар үшін орнату"
  LangString freshInstallForCurrent 1087 "Тек осы пайдаланушы үшін орнату"
  LangString onlyForMe 1087 "Тек &мен үшін"
  LangString forAll 1087 "&Барлық пайдаланушылар"
  LangString loginWithAdminAccount 1087 "Әкімші тіркелгісі қажет"
  LangString perUserInstallExists 1087 "Осы пайдаланушы үшін орнатылған."
  LangString perUserInstall 1087 "Осы пайдаланушы үшін орнатылған."
  LangString perMachineInstallExists 1087 "Барлық пайдаланушылар үшін орнатылған."
  LangString perMachineInstall 1087 "Барлық пайдаланушылар үшін орнатылған."
  LangString reinstallUpgrade 1087 "Жаңартылады."
  LangString uninstall 1087 "Жойылады."
  !pragma warning pop
!macroend

; Tek seçenek var (yalnızca bu kullanıcı), o yüzden "kimin için kurulsun" sayfası gösterilmez
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

; Klasör ekranı. electron-builder'ın hazır ekranı kullanılmaz: adında "PDF Editor" geçen dolu bir klasöre
; doğrudan kuruyor, kaldırıcı da kurulum klasörünü içindekilerle siliyor.
!macro customPageAfterChangeDir
  ; $INSTDIR yazılabiliyorsa $1 = "ok"
  Function pedTryWrite
    StrCpy $1 ""
    ClearErrors
    CreateDirectory "$INSTDIR"
    FileOpen $2 "$INSTDIR\yazma-denemesi.tmp" w
    ${IfNot} ${Errors}
      FileClose $2
      Delete "$INSTDIR\yazma-denemesi.tmp"
      StrCpy $1 "ok"
    ${EndIf}
    RMDir "$INSTDIR" ; yalnızca boşsa silinir
    ClearErrors
  FunctionEnd

  ; Kurulum yönetici izni istemez. Hatırlanan eski klasöre yazılamıyorsa kullanıcının program klasörüne geçilir.
  Function useWritableFolder
    Call pedTryWrite
    ${If} $1 != "ok"
      StrCpy $INSTDIR "$LOCALAPPDATA\Programs\${APP_FILENAME}"
      ; Eski kaldırıcı da o klasörde izinsiz çalışamaz; kaydı silinmezse kurulum onu beklerken takılır
      DeleteRegKey HKCU "${UNINSTALL_REGISTRY_KEY}"
      DeleteRegKey HKCU "${INSTALL_REGISTRY_KEY}"
    ${EndIf}
  FunctionEnd

  Function pedFolderShow
    ${If} ${isUpdated}
      Abort
    ${EndIf}
    Call useWritableFolder
  FunctionEnd

  ; Program her zaman kendi adını taşıyan alt klasöre kurulur
  Function pedOwnFolder
    ${GetFileName} "$INSTDIR" $0
    ${If} $0 != "${APP_FILENAME}"
      StrCpy $0 $INSTDIR 1 -1
      ${If} $0 == "\"
        StrCpy $INSTDIR $INSTDIR -1
      ${EndIf}
      StrCpy $INSTDIR "$INSTDIR\${APP_FILENAME}"
    ${EndIf}
  FunctionEnd

  Function pedFolderLeave
    Call pedOwnFolder
    ; Programın kendi eski kurulumu varsa üzerine kurulabilir, başka dosyalar varsa kurulmaz
    ${IfNot} ${FileExists} "$INSTDIR\${UNINSTALL_FILENAME}"
    ${AndIfNot} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
      FindFirst $2 $0 "$INSTDIR\*.*"
      ${DoWhile} $0 != ""
        ${If} $0 != "."
        ${AndIf} $0 != ".."
          FindClose $2
          MessageBox MB_OK|MB_ICONEXCLAMATION "$(pedNotEmpty)"
          Abort
        ${EndIf}
        FindNext $2 $0
      ${Loop}
      FindClose $2
    ${EndIf}
    Call pedTryWrite
    ${If} $1 != "ok"
      MessageBox MB_OK|MB_ICONEXCLAMATION "$(pedNoWrite)"
      Abort
    ${EndIf}
  FunctionEnd

  ; Klasör ekranı kapanırken $INSTDIR'e kutudaki metni yeniden yazar; asıl yol kopyalamadan hemen önce kesinleşir
  Function pedBeforeCopy
    Call pedOwnFolder
  FunctionEnd

  !define MUI_PAGE_CUSTOMFUNCTION_PRE pedFolderShow
  !define MUI_PAGE_CUSTOMFUNCTION_LEAVE pedFolderLeave
  !insertmacro MUI_PAGE_DIRECTORY
  !define MUI_PAGE_CUSTOMFUNCTION_PRE pedBeforeCopy
  !define MUI_FINISHPAGE_TITLE "$(pedDoneTitle)"
  !define MUI_FINISHPAGE_TEXT "$(pedDone)"
!macroend

; Son seçilen kurulum dili hatırlanır; kaldırıcı da o dilde açılır
!macro preInit
  ReadRegStr $0 HKCU "${INSTALL_REGISTRY_KEY}" "SetupLanguage"
  ${If} $0 != ""
    StrCpy $LANGUAGE $0
  ${EndIf}
!macroend

!macro customInit
  ${If} ${Silent} ; sessiz kurulumda sayfalar hiç çalışmaz
    Call pedOwnFolder
    Call useWritableFolder
  ${EndIf}
!macroend

!macro customInstall
  WriteRegStr HKCU "${INSTALL_REGISTRY_KEY}" "SetupLanguage" $LANGUAGE
  ; İlk kurulumda program da kurulum diliyle açılır
  ${IfNot} ${Silent}
  ${AndIfNot} ${FileExists} "$APPDATA\${PRODUCT_NAME}\settings.json"
    StrCpy $0 "tr"
    ${If} $LANGUAGE == 1068
      StrCpy $0 "az"
    ${ElseIf} $LANGUAGE == 1033
      StrCpy $0 "en"
    ${ElseIf} $LANGUAGE == 1031
      StrCpy $0 "de"
    ${ElseIf} $LANGUAGE == 1036
      StrCpy $0 "fr"
    ${ElseIf} $LANGUAGE == 1040
      StrCpy $0 "it"
    ${ElseIf} $LANGUAGE == 1045
      StrCpy $0 "pl"
    ${ElseIf} $LANGUAGE == 1046
      StrCpy $0 "pt"
    ${ElseIf} $LANGUAGE == 1049
      StrCpy $0 "ru"
    ${ElseIf} $LANGUAGE == 1058
      StrCpy $0 "uk"
    ${ElseIf} $LANGUAGE == 1087
      StrCpy $0 "kk"
    ${ElseIf} $LANGUAGE == 3082
      StrCpy $0 "es"
    ${EndIf}
    CreateDirectory "$APPDATA\${PRODUCT_NAME}"
    FileOpen $1 "$APPDATA\${PRODUCT_NAME}\settings.json" w
    FileWrite $1 '{"lang":"$0"}'
    FileClose $1
    ClearErrors
  ${EndIf}
!macroend

!macro customUnInit
  ReadRegStr $0 HKCU "${INSTALL_REGISTRY_KEY}" "SetupLanguage"
  ${If} $0 != ""
    StrCpy $LANGUAGE $0
  ${EndIf}
!macroend

!macro customUnInstall
  ${IfNot} ${Silent}
  ${AndIfNot} ${isUpdated}
  ${AndIf} ${FileExists} "$APPDATA\${PRODUCT_NAME}\*.*"
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "$(pedForget)" IDNO pedKeep
    RMDir /r "$APPDATA\${PRODUCT_NAME}"
    pedKeep:
  ${EndIf}
!macroend
