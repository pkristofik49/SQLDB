# SQLDB Explorer – architektura aplikace

Tady evidujeme technické požadavky a porovnáváme je s implementací.
[Uživatelské scénáře](scenare.md) popisují, co má jít udělat. Tady popisujeme,
která část aplikace za to odpovídá, jak data cestují a kde se ukládají.

## Jak přidat technický požadavek

Stačí další volné číslo Axxx, název a popis požadovaného chování. Číslo zůstává
stejné i po změně technologie. Při kontrole zachovej původní zadání, aktualizuj
ikonu, stav, statistiku a odkazy na kód. U odchylky stručně popiš, co chybí a
jaký to má dopad. Změnu implementace prováděj až na vyžádání.

| Stav             | Význam                           |  Počet |
| ---------------- | -------------------------------- | -----: |
| ✅ **SPLNĚNO**   | Implementace odpovídá požadavku. |     12 |
| 🟡 **ČÁSTEČNĚ**  | Vyhovuje jen část implementace.  |      1 |
| ❌ **NESPLNĚNO** | Požadavek není realizován.       |      0 |
| 💡 **NÁVRH**     | Varianta čeká na rozhodnutí.     |      1 |
| ⏸️ **ODLOŽENO**  | Uživatel odložil další práci.    |      0 |
| ⚪ **NEOVĚŘENO** | Porovnání s kódem zatím chybí.   |      0 |
| **Celkem**       |                                  | **14** |

### ⚪ Axxx – Název technického požadavku

**Požadavek** – Co má platit a proč je to důležité.

**Stav** ⚪ **NEOVĚŘENO**

**Ověření** – Po kontrole doplň datum, verzi SQLDB, krátký hash commitu,
případné lokální změny, způsob ověření a odkazy na zdroje. Šablona se nepočítá.

## Přehled komunikace

```text
Prohlížeč (Vue) ── HTTP /api, JSON ──► Node.js (Express)
   │                                     ├── interní úložiště SQLite
   ├── localStorage                      ├── soubory na počítači serveru
   └── IndexedDB                         └── IPC ──► proces databázové relace
                                                        └── cílová databáze
```

**Ověřeno 1. 1. 2027 · SQLDB 1.155 (9b869eb + lokální změny)** pro A001 až A010
kontrolou uvedených souborů. Při dalším ověření jednotlivého bodu přidej
aktuální záznam přímo k němu. A011 zůstává otevřeným návrhem.

## Technické požadavky

### ✅ A001 – Jazyk a sdílený kód

**Stav** ✅ **SPLNĚNO**

Klient i server používají JavaScript a moduly ES. Společná pravidla a výchozí
hodnoty patří do [shared](shared/), aby je obě části mohly používat ze stejného
zdroje. Vue komponenty mají příponu `.vue`. Projekt používá TypeScript při
kontrole kódu přes `vue-tsc`. Viz [package.json](package.json) a
[jsconfig.json](jsconfig.json).

### ✅ A002 – Uživatelské rozhraní

**Stav** ✅ **SPLNĚNO**

Klient je jednostránková aplikace ve Vue 3 s Composition API. Komponenty
obsahují šablonu a obsluhu událostí. Vzhled určují CSS a motivy, ikony dodává
Lucide. Rozhraní podporuje češtinu a angličtinu. První návštěva bez uložené
volby používá angličtinu. Viz [App.vue](client/App.vue),
[komponenty](client/components/), [předvolby](client/preferences.js) a
[překlady](shared/locales/). Souvisí se S009 až S014.

**Ověřeno 1. 1. 2027 · SQLDB 1.155 (9b869eb + lokální změny)** v Edge.
Viditelnost a pořadí ikon levé lišty ukládá server v nastavení `activityBar`.
Viditelnost samotných sekcí panelu se ukládá v prohlížeči podle A008. Viz
[definice lišty](shared/activity-bar.js) a [nastavení](server/settings.js).

### ✅ A003 – Server a nasazení

**Stav** ✅ **SPLNĚNO**

Server běží v Node.js 24 s Expressem 5. Ve výchozí konfiguraci naslouchá na
`127.0.0.1:3001` a poskytuje API i sestaveného klienta z `dist`. Při vývoji
obsluhuje klienta Vite a předává požadavky na `/api` serveru. Viz
[spuštění](server/index.js), [výchozí hodnoty](shared/settings-defaults.js) a
[konfigurace Vite](vite.config.js).

### ✅ A004 – Komunikace klienta se serverem

**Stav** ✅ **SPLNĚNO**

Klient používá přes `fetch` HTTP API ve stylu REST. Cesty začínají `/api`. Vedle
prostředků existují akce jako `POST /api/databases/test`. Těla požadavků a
odpovědi pomocné funkce `api()` používají JSON. Při chybě klient zpracuje HTTP
status a zprávu z pole `error`. Přehled Network zaznamenává tato HTTP volání.
Viz [klient API](client/api.js) a [serverové trasy](server/app.js).

### ✅ A005 – Databázové relace

**Stav** ✅ **SPLNĚNO**

Server spravuje otevřené relace. Pro databázovou relaci spouští samostatný
proces a komunikuje s ním přes IPC. Klient používá identifikátor relace,
například při načtení schémat přes `GET /api/sessions/:id/schemas`. Restart
serveru ukončí otevřené relace. Viz [správce relací](server/sessions.js) a
[obsluha relace](server/worker.js).

### ✅ A006 – Přístup k cílovým databázím

**Stav** ✅ **SPLNĚNO**

Ovladače běží na serveru. Oracle používá `oracledb`, PostgreSQL používá `pg` a
SQLite používá `node:sqlite`. Cesta k souboru SQLite se vyhodnocuje na počítači
serveru. Test dostupnosti databáze v S008 je oddělený od ověření přihlášení
uživatele. Viz [adaptéry](server/adapters.js),
[dostupnost](server/database-probe.js) a
[přihlášení](server/connection-test.js).

### ✅ A007 – Interní data serveru

**Stav** ✅ **SPLNĚNO**

SQLDB ukládá definice připojení, nastavení aplikace a historii SQL do vlastní
databáze SQLite. Výchozí cesta je `data/sqldb.sqlite`. Adresář lze změnit
proměnnou `SQLDB_DATA_DIR`. Interní úložiště je oddělené od databází, nad
kterými uživatel spouští SQL. Viz [úložiště](server/store.js).

### ✅ A008 – Data v prohlížeči

**Stav** ✅ **SPLNĚNO**

Jazyk, motiv, zvýraznění SQL a rozložení panelů se pamatují v `localStorage` pro
konkrétní profil a původ stránky. Historie volání Network se uchovává lokálně v
IndexedDB pro aktuální den. Viz [předvolby](client/preferences.js),
[rozložení](client/workspace-layout.js) a [historie](client/network-history.js).

### ✅ A009 – Sestavení a aktualizace klienta

**Stav** ✅ **SPLNĚNO**

`npm run build` sestaví klienta nástrojem Vite. Plugin PWA vytvoří manifest a
service worker pro statické soubory. Aktualizaci řídí režim `prompt`. Navigace
na `/api` je vyloučena z náhradního načítání stránky aplikace. Databázové
operace vyžadují běžící server. Viz [vite.config.js](vite.config.js).

### ✅ A010 – Kontroly a testování

**Stav** ✅ **SPLNĚNO**

`npm run check` ověřuje formátování, délku řádků a typy. `npm test` spouští
testy přes `node:test`. Testy rozhraní používají Playwright a Edge se
samostatným serverem na portu 3011 a daty v `data/browser-tests`. Viz
[skripty](package.json), [Playwright](playwright.config.js) a
[testovací server](tests/server.setup.js).

### 💡 A011 – Ověření identity klienta API

**Stav** 💡 **NÁVRH**

Otevřenou otázkou je způsob přihlášení k samotnému SQLDB. Server omezuje přístup
na místní rozhraní a kontroluje původ požadavků. Tyto kontroly neověřují
identitu uživatele. Přihlášení k cílové databázi je samostatný krok. Varianty
jsou v [auth.md](auth.md). Konkrétní řešení zatím není vybrané.

### 🟡 A012 – Architektura aplikace

Jedná se o webovou aplikaci, s možnosti instalace jako PWA aplikace. Na straně
klienta je to "single page" JS/TS aplikace využívajíví VUE.JS framework. Na
straně serveru je použit node.JS. Aplikace funguje ve všech běžných
prohlížečích, tedy Edge, Chrome, Firefox, Safari. Datová komunikace mezi
klientem a serverem je realizovaná pomocí REST API, data jsou vyměňováne jako
JSON.

**Stav** 🟡 **ČÁSTEČNĚ**

Klient odpovídá popisu SPA. Používá JavaScript a Vue 3, TypeScript je součástí
kontroly kódu. Sestavení obsahuje PWA manifest a service worker. Server běží v
Node.js s Expressem a klient volá HTTP API ve stylu REST s JSON. Viz
[závislosti](package.json), [sestavení](vite.config.js),
[klient API](client/api.js) a [server](server/app.js).

**Zbývá ověřit** – Kompatibilita se všemi čtyřmi prohlížeči není doložená.
[Automatické testy](playwright.config.js) standardně používají Edge. Rozsah
kontroly se u dalších prohlížečů lišil. Konkrétní nekompatibilitu jsem
nezjistil.

**Ověřeno 1. 1. 2027 · SQLDB 1.155 (9b869eb + lokální změny)** kontrolou kódu a
na samostatných testovacích serverech.

| Prohlížeč | Rozsah ověření                                                                             |
| --------- | ------------------------------------------------------------------------------------------ |
| Edge      | Lišta, panel, jazyk, registrace service workeru, manifest a editor offline.                |
| Chrome    | Titulek, výsledky ukázkového dotazu a otevření nastavení levé lišty.                       |
| Firefox   | Vykreslení hlavního okna při načítání výsledků. Interakce a dokončení dotazu zbývá ověřit. |
| Safari    | V tomto prostředí nebyl k dispozici.                                                       |

### ✅ A013 – Vývoj aplikace

Aplikace je vyvijena ve VS code, verzována přes GIT na github. Během vyvoje jsou
také vytvářeny automatické testy, které jsou kontrolovány před deployem.

**Stav** ✅ **SPLNĚNO**

Projekt obsahuje [nastavení VS Code](.vscode/settings.json) a vzdálený repozitář
Git `origin` míří na [GitHub](https://github.com/pkristofik49/SQLDB).
[Postup před nasazením](.tools/PREDANI.md) zahrnuje kontrolu kódu, testy,
sestavení a příslušné testy v prohlížeči. Příkazy definuje
[package.json](package.json).

Kontroly spouští vývojář. [Startovací skript](start.ps1) umožňuje aplikaci
sestavit a spustit i bez testů. Z konfigurace proto nelze ověřit, zda testy
proběhly před každým minulým nasazením.

**Ověřeno 1. 1. 2027 · SQLDB 1.155 (9b869eb + lokální změny)** kontrolou
konfigurace a spuštěním `npm test`. Prošlo všech 290 testů.

### ✅ A014 – Jednotlivé DB

Aplikace aktuálně podporuje tyto databáze:

- ORACLE
- Postgress
- SQLlite

Aplikace je modulárná, tekže v budoucnu nebude problém přidat podporu dalších
databází.

**Stav** ✅ **SPLNĚNO**

Oracle, PostgreSQL a SQLite mají každý vlastní adresář pod stejným klíčem v
`client/`, `server/` i `shared/`. Klíč profilu `type` propojuje všechny tři
vrstvy. [Testy adaptérů](tests/adapters.test.js) kontrolují shodu registrů,
podporovaných funkcí a SQL dialektů.

[Registr serveru](server/adapters.js) podle typu profilu vybere modul. Neznámý
typ odmítne. Každý modul zajišťuje validaci údajů, test dostupnosti, připojení,
SQL, transakce, katalog objektů, metadata, DDL a sledování relací.

| Modul                                  | Ovladač       | Příklady specifických funkcí                    |
| -------------------------------------- | ------------- | ----------------------------------------------- |
| [Oracle](server/oracle/index.js)       | `oracledb`    | TNS, proxy, DBMS_OUTPUT, utPLSQL                |
| [PostgreSQL](server/postgres/index.js) | `pg`          | pg_isready, přerušení dotazu přes druhé spojení |
| [SQLite](server/sqlite/index.js)       | `node:sqlite` | Kontrola hlavičky souboru, katalog přes PRAGMA  |

[Společné rozhraní](server/create-adapter.js) zpřístupňuje po připojení
`execute`, `commit`, `rollback`, `getSchemas`, `getObjects`, `getMetadata`,
`getDDL` a `disconnect`. [Správa oken](server/worksheet-sessions.js) odděluje
transakce jednotlivých editorů. Interní úložiště SQLDB zůstává samostatné, takže
vypnutí adaptéru SQLite neovlivní nastavení ani uložené profily.

Klient i server čtou [společný popis funkcí](shared/database-engines.js). Podle
něj se zobrazují například akce DB Exploreru, přepínač DBMS_OUTPUT, změna hesla
a dostupné typy objektů. Sdílené moduly určují také výchozí hodnoty, parametry
cíle připojení a dostupné volby DDL.

[Klientský registr](client/adapters.js) vybírá pravidla pro připojení, relace,
porovnání, migrace a export. Editor používá samostatné registry
[SQL dialektů](client/dialects.js) a [formátovačů](client/format-statement.js).
[Dialog spojení](client/components/ConnectionModal.vue) načítá pole podle
[typu databáze](client/database-components.js). Test cíle a
[ukládání parametrů](server/connection-hierarchy.js) používají společný seznam
polí. Postup pro všechny tři vrstvy popisuje [database.md](database.md).

**Rozšíření o další databázi** – Moduly se registrují ručně. Nové funkce mohou
vyžadovat úpravy společného kódu. Například
[Session Browser](client/components/SessionBrowser.vue) přímo zapojuje
statistiky a plán SQL pro Oracle a [úložiště](server/store.js) řeší vytváření
souborů SQLite. Přidání čtvrté databáze jsme zatím nezkoušeli.

**Ověřeno 1. 1. 2027 · SQLDB 1.155 (9b869eb + lokální změny)** kontrolou kódu a
spuštěním `node --test tests/adapters.test.js`. Prošly všechny tři testy. Při
předchozím ověření na lokálních databázích Oracle 26ai, PostgreSQL a SQLite u
všech tří proběhlo připojení, SQL dotaz, načtení schémat, objektů, metadat a
DDL. Transakční zápis, COMMIT a ROLLBACK jsem ověřil v dočasné SQLite databázi.
