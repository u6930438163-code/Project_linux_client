# OpenAI w czacie Project_linux_client

## Tylko ChatGPT Plus (bez klucza API)
Na swoim hoście Linux zaloguj Codex przez panel **Połączenie · ChatGPT** albo w lokalnym terminalu:

```bash
codex login --device-auth
codex login status
```

Analiza obrazu korzystająca z zalogowanego Codexa: otwórz go samodzielnie wraz z wybranym obrazem, w katalogu zawierającym tylko dane, które chcesz udostępnić. Polecenie nie wymaga stałego IP:

```bash
codex --sandbox read-only --image ./obraz.png "Opisz po polsku, co widać na obrazie."
```

Nie uruchamiamy sesji Codex w reakcji na dane z przeglądarki. Aplikacja nie używa sesji ChatGPT/Codex jako klucza API. Dot, pamięć ChatGPT, niestandardowe GPT, wbudowane aplikacje, tryb głosowy na żywo i funkcje obrazów produktu ChatGPT nie stają się biblioteką dostępną po zalogowaniu CLI. Na samym Plus można nadal korzystać z tych funkcji w ChatGPT, tam gdzie są dostępne.

## Opcjonalnie: funkcje bezpośrednio w aplikacji
W module **Czat** rozwiń **OpenAI: obraz, rozmowa, wyszukiwanie i głos**. Dostępne operacje: tekst w języku polskim, analiza zdjęcia/zrzutu, jawne wyszukiwanie z linkami, generowanie PNG, transkrypcja i syntetyczna mowa MP3. Panel nie prowadzi wspólnej historii z Shadow i nie wysyła jej, nie przechwytuje pulpitu, nie wykonuje komend, nie rejestruje MCP, nie uruchamia zadań w tle.

1. Skonfiguruj rozliczenia i klucz projektu [OpenAI API](https://platform.openai.com/api-keys). [ChatGPT Plus nie obejmuje kosztów API](https://help.openai.com/en/articles/6950777-what-is-chatgpt-plus).
2. Ustaw na hoście (lub w Secrets w Google AI Studio) `SHADOW_OPENAI_ENABLED=1` i `OPENAI_API_KEY`. Przy uruchomieniu lokalnym możesz zapisać ustawienia w ignorowanym `.env` i użyć `node --env-file=.env --import tsx server.ts`. Po zmianie zrestartuj serwer. Nie używaj prefiksu `VITE_`, nie publikuj klucza w GitHub i nie wklejaj go do czatu.
3. Na współdzielonym hoście skonfiguruj `SHADOW_ADMIN_TOKEN` i HTTPS; użyj klucza API przeznaczonego dla projektu. Tylko uprawniony operator powinien mieć dostęp do płatnych funkcji. Panel respektuje Air-Gap oraz blokadę sieci. API pozostaje domyślnie wyłączone.
4. Najpierw wykonaj jedno krótkie zapytanie tekstowe; później prześlij niesensytywny obraz testowy. Pliki mają limit 5 MiB. Domyślne modele można zmienić zmiennymi `OPENAI_*_MODEL` w `.env.example`. Dostęp do danego modelu zależy od projektu API. Anulowanie oczekiwania nie gwarantuje, że już wysłane żądanie nie zostanie rozliczone.

Wymiana danych jest wykonywana tylko po kliknięciu **Wyślij do OpenAI**. Treści i wyniki nie są zapisywane przez ten moduł w stanie Shadow ani synchronizowane z GitHub; `store: false` jest przekazywane w zapytaniach Responses API. [Zasady przetwarzania danych API](https://developers.openai.com/api/docs/guides/your-data). Panel nie przesyła żadnego uwierzytelnienia operatora do OpenAI.

## Pamięć i dokumenty
- W trybie **Rozmowa** kolejne pytanie może uwzględnić ostatnie cztery wymiany. Historia jest tylko w pamięci zakładki, a przycisk czyszczenia lub wyłączenie opcji usuwa kontekst.
- Notatki zapisujesz i usuwasz ręcznie. Zostają w tej przeglądarce, na tym urządzeniu, bez synchronizacji z GitHub, Shadow i ChatGPT. Domyślnie nie są wysyłane. Przełącznik dołącza je wyłącznie do Twoich kolejnych pytań w trybie Rozmowa. Nie zapisuj sekretów ani danych, których inni użytkownicy tego profilu przeglądarki nie powinni widzieć.
- **Przeczytaj dokument** przyjmuje TXT, Markdown, CSV i JSON: maks. 24 tys. znaków. Model dostaje tylko treść wybranego pliku i Twoje pytanie, bez pamięci oraz bez narzędzi sieciowych. PDF i DOCX nie są obsługiwane w tym trybie.
