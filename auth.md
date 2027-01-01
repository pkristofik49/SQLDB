# SQLDB – návrh autentifikace REST API

**Stav návrhu:** k rozhodnutí. Doporučená první etapa je varianta C (master
heslo a serverová relace). Později lze doplnit varianty B a D. Navržené
parametry a endpointy zatím nejsou implementované.

## 1. Současný stav

SQLDB umožňuje spouštět SQL, používat uložená databázová hesla, pracovat se
soubory a přistupovat ke Git repozitářům. Nejcitlivější operace jsou odhalení
uložených hesel, otevírání databázových spojení a provádění SQL příkazů.

| Ochrana                                | Stav                   |
| -------------------------------------- | ---------------------- |
| Server naslouchá pouze na `127.0.0.1`  | Ano                    |
| Kontrola HTTP hlavičky `Host`          | Ano                    |
| Kontrola `Origin`                      | Ano, pokud je přítomen |
| Ochrana proti cross-site požadavkům    | Ano                    |
| Šifrování uložených databázových hesel | Ano                    |
| Autentifikace REST API                 | Ne                     |
| Autorizace operací podle identity      | Ne                     |
| Expirace přihlášení do aplikace        | Ne                     |
| Šifrování HTTP komunikace              | Ne                     |

Jiný lokální proces, který splní kontroly HTTP požadavku, může komunikovat s API
bez prokázání identity. Kontroly jsou v `server/index.js`, `server/app.js` a
`server/hierarchy-routes.js`. Některé citlivé operace navíc vyžadují lokální
adresu a hlavičky odpovídající stejnému původu.

## 2. Varianty autentifikace

### A – Statický API klíč

Při první instalaci se vygeneruje náhodný klíč. Klient ho posílá s každým
požadavkem.

```http
GET /api/connections HTTP/1.1
Authorization: Bearer <api-key>
```

Implementace je jednoduchá, režie malá a klíč mohou používat také externí
skripty. Klíč vyžaduje bezpečné předání a uložení mimo distribuovaný JavaScript.
Při úniku zůstává platný až do odvolání nebo výměny.

### B – Náhodný token při každém spuštění serveru

Spouštěcí program otevře aplikaci například na adrese
`http://127.0.0.1:3001/#bootstrap=<jednorazovy-kod>`. Klient ihned odstraní kód
z adresního řádku a vymění ho za přístupový token.

```mermaid
sequenceDiagram
    participant S as SQLDB Server
    participant B as Prohlížeč
    S->>S: Vygenerování jednorázového kódu
    S->>B: Otevření aplikace
    B->>S: POST /api/auth/exchange
    S->>S: Ověření a zneplatnění kódu
    S->>B: Přístupový token
    B->>S: API požadavek s tokenem
    S->>B: Data
```

Uživatel nezadává heslo a v konfiguraci nezůstávají trvalé přístupové údaje.
Restart serveru zneplatní předchozí tokeny. Varianta se hodí pro lokální
desktopovou aplikaci. Je třeba vyřešit samostatné spuštění instalované PWA,
otevření dalšího prohlížeče nebo zařízení a ochranu kódu před únikem z historie
či parametrů spouštěného procesu.

### C – Master heslo a serverová relace

Při prvním spuštění si uživatel nastaví hlavní heslo do SQLDB. Při dalším
spuštění se zobrazí přihlašovací dialog.

```text
┌──────────────────────────────────────────┐
│  SQLDB                                   │
│                                          │
│  Unlock workspace                        │
│                                          │
│  Master password                         │
│  ┌────────────────────────────────────┐  │
│  │ ••••••••••••                       │  │
│  └────────────────────────────────────┘  │
│                                          │
│  ☐ Remember this device                  │
│                                          │
│                             [ Unlock ]   │
└──────────────────────────────────────────┘
```

Po ověření hesla server vytvoří relaci a předá její identifikátor pomocí cookie
s atributy `HttpOnly` a `SameSite=Strict`. Při HTTPS přidá `Secure`. Pro
ověřování hesla uloží pouze hash se solí, například pomocí Argon2id nebo scrypt.

Varianta funguje při ručním otevření URL i v PWA. Umožňuje odhlášení, expiraci a
automatické zamknutí po nečinnosti. Stejnou relaci může využít také SSE pro
sledování dotazů v `client/components/QueryActivity.vue`.

Uživatel si musí pamatovat další heslo. Je potřeba navrhnout obnovu přístupu a
zohlednit další lokální služby na stejném hostiteli. Prohlížeče neizolují
cookies podle portu, viz [RFC 6265, oddíl 8.5][cookies].

### D – Windows Hello a passkeys

Přes WebAuthn se uživatel může ověřit pomocí Windows Hello PIN, otisku prstu,
rozpoznání obličeje nebo hardwarového bezpečnostního klíče. Server uchovává
veřejný klíč, privátní klíč spravuje autentifikátor. Po úspěšném ověření vznikne
standardní aplikační relace.

Výhodou je silné a pohodlné přihlášení bez zadávání dalšího hesla. Implementace
vyžaduje registraci, záložní způsob přihlášení a stabilní hostname. Pro lokální
provoz zvážit `localhost` místo IP adresy, případně vlastní HTTPS doménu.

### E – Uživatelské účty a JWT

Pro budoucí víceuživatelský provoz lze zavést uživatelské účty, přihlašovací
jméno a heslo, krátkodobé přístupové tokeny, obnovovací tokeny, správu zařízení,
role a oprávnění. Každý uživatel by měl vlastní workspace.

Varianta umožní jemné řízení oprávnění a vzdálený provoz. Vyžaduje důsledné
oddělení dat uživatelů a řešení okamžitého odvolání JWT. Samotné JWT nešifruje
komunikaci. Pro současné lokální použití je tato architektura zbytečně složitá.

### F – Ověření pomocí operačního systému

Desktopový launcher by se serverem komunikoval přes Windows Named Pipe s
přístupem omezeným na aktuálního uživatele Windows. Prohlížeč by následně
autorizoval jednorázovým kódem podobně jako ve variantě B.

Přihlášení je automatické a využívá identitu uživatele Windows bez dalšího
hesla. Řešení závisí na operačním systému a potřebuje spouštěcí proces. Procesy
pod stejným Windows účtem mohou mít stejná oprávnění.

## 3. Porovnání variant

Sloupec Ochrana hodnotí ochranu před jiným lokálním uživatelem.

| Varianta             | Komfort | Ochrana | PWA       | Náročnost |
| -------------------- | ------- | ------- | --------- | --------- |
| A – API klíč         | Vysoký  | Střední | Ano       | Nízká     |
| B – Token při startu | Vysoký  | Střední | Podmíněně | Střední   |
| C – Master heslo     | Střední | Vysoká  | Ano       | Střední   |
| D – Windows Hello    | Vysoký  | Vysoká  | Ano       | Vyšší     |
| E – Účty a JWT       | Střední | Vysoká  | Ano       | Vysoká    |
| F – Windows launcher | Vysoký  | Vysoká  | Podmíněně | Vyšší     |

Hodnocení předpokládá správně nastavená oprávnění k lokálním souborům SQLDB.
Žádná varianta sama o sobě nezabrání škodlivému programu s plnými oprávněními
aktuálního uživatele v přístupu k jeho datům.

## 4. Doporučená architektura SQLDB

Začít variantou C. Oddělit prvotní ověření uživatele od ověřování následných
požadavků. Varianty B a D pak mohou používat stejnou správu relací bez úprav
jednotlivých endpointů.

```mermaid
flowchart TD
    A[SQLDB] --> B{Způsob přihlášení}
    B --> C[Automaticky při spuštění]
    B --> D[Master heslo]
    B --> E[Windows Hello]
    C --> F[Serverová relace]
    D --> F
    E --> F
    F --> G[Ověření každého API požadavku]
    G --> H[REST API]
    G --> I[SSE]
    G --> J[Databázové operace]
```

### Settings → Security

| Parametr                                             | Navržená výchozí hodnota  |
| ---------------------------------------------------- | ------------------------- |
| Authentication method                                | Master password           |
| Session inactivity timeout                           | 30 minut                  |
| Maximum session lifetime                             | 12 hodin                  |
| Lock on application startup                          | Ano                       |
| Lock on Windows workstation lock                     | Ano, s podporou launcheru |
| Remember trusted device                              | Ne                        |
| Trusted device lifetime                              | 7 dní                     |
| Maximum failed login attempts                        | 5                         |
| Temporary login block                                | 60 sekund                 |
| Require reauthentication to reveal passwords         | Ano                       |
| Require reauthentication to change security settings | Ano                       |
| Disconnect databases on lock                         | Ne                        |
| Allow external API tokens                            | Ne                        |

U časových limitů relace umožnit hodnotu `0` pro neomezenou dobu. Do hlavní
aplikace přidat ikonu zámku a klávesovou zkratku pro okamžité zamknutí.

### Navržené endpointy

| Metoda | Endpoint | Účel | |---|---| | GET | `/api/auth/status` | Stav
přihlášení | | POST | `/api/auth/setup` | Prvotní nastavení | | POST |
`/api/auth/login` | Přihlášení | | POST | `/api/auth/exchange` | Výměna
jednorázového kódu | | POST | `/api/auth/logout` | Odhlášení | | POST |
`/api/auth/lock` | Zamknutí aplikace | | POST | `/api/auth/change-password` |
Změna master hesla | | POST | `/api/auth/reauthenticate` | Opětovné ověření
identity | | GET | `/api/auth/sessions` | Přehled přihlášených klientů | |
DELETE | `/api/auth/sessions/:id` | Odvolání relace |

Centrální middleware ve výchozím stavu chrání celé API včetně SSE. Před
přihlášením povolit jen nezbytné operace. Prvotní nastavení zabezpečit například
jednorázovým instalačním kódem, aby si přístup nemohl zaregistrovat libovolný
lokální proces.

## 5. Přechod na HTTPS

Autentifikaci lze zavést už při provozu výhradně na loopback rozhraní. HTTP
neposkytuje šifrování ani ochranu integrity přenášených dat. Token, JWT ani
master heslo tento problém samy neřeší. [OWASP][tls] doporučuje HTTPS po celou
dobu přihlášené relace.

| Režim        | Adresa                     | Použití                 |
| ------------ | -------------------------- | ----------------------- |
| Local HTTP   | `http://127.0.0.1:3001`    | Současný lokální provoz |
| Local HTTPS  | `https://localhost:3001`   | Lokální provoz s TLS    |
| Server HTTPS | `https://sqldb.company.cz` | Budoucí vzdálený provoz |

Před povolením přístupu mimo lokální počítač vyžadovat HTTPS.

## 6. Ochrana lokálních dat

Při zamknutí workspace skrýt databázová hesla, SQL historii, rozpracované
skripty, nastavení spojení, informace o projektech, lokální historii síťové
komunikace i již načtené výsledky dotazů. Autentifikační údaje důsledně vyloučit
z historie Network.

Samostatně zvážit ochranu šifrovacího klíče uložených databázových hesel pomocí
master hesla pro případ zkopírování datového adresáře SQLDB. Před zavedením
rozhodnout, jak bude fungovat změna a obnova master hesla a jaký dopad bude mít
jeho ztráta na přístup k uloženým údajům.

[cookies]: https://datatracker.ietf.org/doc/html/rfc6265#section-8.5
[tls]:
  https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html#transport-layer-security
