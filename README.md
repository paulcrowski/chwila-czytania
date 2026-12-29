# Chwila czytania

**[Pobierz dodatek do Chrome (ZIP)](https://github.com/paulcrowski/chwila-czytania/releases/latest/download/chwila-czytania.zip)** · [English](README.en.md) · [Historia wydań](https://github.com/paulcrowski/chwila-czytania/releases)

Gdy odruchowo otwierasz portal, Chwila czytania otwiera Twoją książkę na ostatnim zapisanym akapicie. Sam wybierasz, które strony blokować i którym dać kilka minut dziennie.

## Instalacja

1. Pobierz i rozpakuj ZIP. Zachowaj rozpakowany folder `chwila-czytania`.
2. W Chrome otwórz `chrome://extensions` i włącz **Tryb dewelopera**.
3. Kliknij **Załaduj rozpakowane** i wybierz folder zawierający `manifest.json`.
4. Otwórz **Ustawienia** z menu dodatku. Dodaj domeny, wybierz reguły i kliknij **Zapisz zmiany**. Chrome poprosi o dostęp do wskazanych domen.

Reguły obejmują także subdomeny. Możesz dodać kilka domen po przecinku lub zapisać regułę dla bieżącej strony przez **Dodaj tę stronę** pod ikoną dodatku. Przyciskami **PL** i **ENG** w ustawieniach zmienisz język.

## Zasady blokowania

| Reguła | Co się dzieje po otwarciu strony |
| --- | --- |
| **Zawsze blokuj** | Czytnik otwiera się od razu. |
| **Limit dzienny** | Przy pierwszym wejściu do grupy danego dnia otwiera się czytnik. Podczas przewijania widzisz odliczanie obok postępu książki. Gdy pojawi się **Otwórz portal**, możesz kliknąć przycisk albo czytać dalej. |

Możesz ustawić cztery grupy z własnymi limitami. Grupy 3 i 4 znajdziesz pod **Więcej grup limitów**. Pierwsze dwie grupy mają domyślnie 10 i 15 minut. Zmiana limitu obowiązuje od następnej sesji. Domyślnie na przycisk **Otwórz portal** czekasz 30 sekund. Przy 0 sekundach jest dostępny od razu.

Strony w grupie dzielą dzienny limit. Jeśli z 15 minut wykorzystasz 4, przejdziesz do poczty na pół godziny i wrócisz, nadal masz 11 minut. Przejście na inną stronę z tej samej grupy zużywa ten sam limit.

Minutnik liczy czas tylko w aktywnej karcie okna, w którym pracujesz. Zatrzymuje się po przejściu poza grupę, zmianie aplikacji lub zablokowaniu ekranu. Dzięki uprawnieniu Chrome `idle` zatrzymuje się też po 60 sekundach bezczynności komputera. Po powrocie na stronę rusza automatycznie.

Podczas odliczania ikona pokazuje pozostałe minuty. Kliknij ją, żeby sprawdzić stan minutnika, wykorzystany i pozostały czas każdej rozpoczętej dziś grupy. Po wyczerpaniu limitu otwarte strony z tej grupy wracają do czytnika.

## Własna książka i cytaty

Wczytaj **EPUB bez DRM** lub **TXT w UTF-8** albo zacznij od przykładowego tekstu. Kolejne fragmenty doczytują się przy przewijaniu. Czytnik zapamiętuje ostatni akapit osobno dla każdej książki. W EPUB możesz przejść do rozdziału z listy. W menu **Wygląd czytania** ustawisz rozmiar tekstu i wybierzesz tło Papier, Noc lub System.

Zaznacz fragment i kliknij **Zapisz cytat**. Cytaty z tytułami książek znajdziesz pod **Zapisane cytaty** w czytniku i menu dodatku. Zostają po zmianie książki. Po ponownym wczytaniu tego samego pliku przy cytacie zobaczysz **Przejdź do fragmentu**.

Czytnik pokazuje procent książki i szacowany czas do końca na podstawie tempa bieżącej sesji. W **Zapisanych cytatach** możesz wyeksportować cały zbiór do Markdown.

Jeśli szukasz przykładowej lektury, możesz przygotować TXT z [*The Machine Stops* E.M. Forstera (PDF ze Stanforda)](https://hci.stanford.edu/courses/cs047n/readings/forster.pdf).

## Statystyki po blokadzie

Kliknij ikonę dodatku, żeby zobaczyć wyniki **Dziś**, **7 dni** i **Łącznie**.

- **Otwarcia blokady** liczą przekierowania do czytnika. Odświeżenie czytnika nie zwiększa licznika.
- **Czas w czytniku** obejmuje czas po przekierowaniu, gdy karta czytnika jest widoczna i aktywna.
- **Wejścia na portal** liczą przejścia z czytnika po użyciu przycisku **Otwórz portal**.

Książka, pozycje, cytaty, reguły i statystyki są przechowywane lokalnie w profilu Chrome.

## Aktualizacja

Rozpakuj nowy ZIP i zastąp pliki w folderze używanym przez Chrome. Potem kliknij **Załaduj ponownie** przy dodatku na `chrome://extensions`.

## Testy i licencja

Uruchom `npm ci` i `npm test`. Testy obejmują blokowanie, minutnik, import EPUB, zapamiętywanie pozycji, zapis cytatów i liczenie statystyk. Dodatek zawiera bibliotekę fflate do odczytu EPUB. [Licencja MIT](LICENSE) · [Licencja fflate](vendor/fflate.LICENSE)
