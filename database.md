# Databáze v SQLDB Exploreru

SQLDB podporuje tři typy cílových databází. Každý má vlastní klientský a
serverový adaptér. Klient i server používají stejné
[identifikátory a seznam funkcí](shared/database-engines.js).

| Databáze                               | Klíč profilu | Ovladač       | Připojení                                                      |
| -------------------------------------- | ------------ | ------------- | -------------------------------------------------------------- |
| [Oracle](server/oracle/index.js)       | `oracle`     | `oracledb`    | Host, port 1521 a služba nebo alias TNS. Režimy Thin a Thick.  |
| [PostgreSQL](server/postgres/index.js) | `postgres`   | `pg`          | Host, port 5432, databáze a uživatel. Volitelné SSL.           |
| [SQLite](server/sqlite/index.js)       | `sqlite`     | `node:sqlite` | Cesta k souboru na počítači serveru. Lze vytvořit nový soubor. |

Porty v tabulce jsou výchozí. Návod pro místní testovací prostředí najdeš v
README v částech [PostgreSQL](README.md#testovací-postgresql-v-dockeru) a
[Oracle](README.md#testovací-oracle-v-dockeru). Pro SQLite je připravené spojení
**Demo · E-shop**.

## Co jednotlivé adaptéry umějí

Všechny tři podporují SQL editor, režim pouze pro čtení, automatické i ruční
potvrzování změn, DB Explorer, metadata, DDL, porovnání objektů a export dat.
Rozsah dostupných metadat závisí také na oprávněních přihlášeného uživatele.

| Funkce v SQLDB                                        | Oracle                  | PostgreSQL              | SQLite            |
| ----------------------------------------------------- | ----------------------- | ----------------------- | ----------------- |
| Tabulky, pohledy, indexy a triggery                   | Ano                     | Ano                     | Ano               |
| Další schémata a komentáře objektů                    | Ano                     | Ano                     | Ne                |
| Funkce, procedury, sekvence a materializované pohledy | Ano                     | Ano                     | Ne                |
| Balíčky, synonyma, DB linky a koš                     | Ano                     | Ne                      | Ne                |
| Kompilace a odstranění objektů ze stromu              | Ano                     | Ne                      | Ne                |
| Přerušení dotazu bez odpojení                         | Ano                     | Ano                     | Ne                |
| Session Browser                                       | Relace a jejich detaily | Relace a jejich detaily | Připojené soubory |
| Proxy schémata, změna hesla, DBMS_OUTPUT a utPLSQL    | Ano                     | Ne                      | Ne                |

V **Nastavení → Podporované databáze** lze každý typ vypnout. Po uložení zmizí z
nabídky pro nová spojení. Uložené profily zůstanou v seznamu, ale server odmítne
připojení. Ukončení otevřených relací vyžaduje potvrzení. Podrobnosti popisuje
scénář S015 v [scenare.md](scenare.md).

**Interní SQLite** v souboru `data/sqldb.sqlite` slouží mimo jiné k ukládání
profilů a nastavení. Spravuje ji [úložiště aplikace](server/store.js). Vypnutí
cílového adaptéru SQLite nemá na toto úložiště vliv.

## Kde najdu implementaci

| Databáze   | Společná pravidla                  | Klient                             | Server                             |
| ---------- | ---------------------------------- | ---------------------------------- | ---------------------------------- |
| Oracle     | [shared](shared/oracle/index.js)   | [client](client/oracle/index.js)   | [server](server/oracle/index.js)   |
| PostgreSQL | [shared](shared/postgres/index.js) | [client](client/postgres/index.js) | [server](server/postgres/index.js) |
| SQLite     | [shared](shared/sqlite/index.js)   | [client](client/sqlite/index.js)   | [server](server/sqlite/index.js)   |

Moduly ve `shared/` určují výchozí hodnoty, parametry cíle, podporované funkce a
volby DDL. [Klientský registr](client/adapters.js) vybírá podle `profile.type`
pravidla pro uživatelské rozhraní a práci s SQL. Databázové ovladače načítá
pouze server.

### Co patří do klientského modulu

| Soubor v `client/<typ>/`                                   | Úkol                                                                            |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `index.js`                                                 | Zpřístupní části adaptéru včetně společné definice `engine`.                    |
| `components/*ConnectionFields.vue`, `components/*Mark.vue` | Pole formuláře a kresba ikony databáze.                                         |
| `connection.js`                                            | Kontrola vyplnění, popis adresy, výchozí schéma a případné kroky před uložením. |
| `dialect.js`                                               | Pravidla pro dělení příkazů a zvýraznění SQL.                                   |
| `formatter.js`                                             | Dialekt knihovny `sql-formatter` a případné zvláštní formátování.               |
| `sessions.js`                                              | Pohledy, seskupení a filtrování v Session Browseru.                             |
| `comparison.js`, `migrations.js`                           | Výběr schématu a typů pro porovnání, pravidla tvorby migračního SQL.            |
| `export.js`                                                | Zápis hodnot do exportovaného SQL.                                              |

Například při přepnutí typu v
[dialogu spojení](client/components/ConnectionModal.vue) se vymění část
formuláře podle [registru komponent](client/database-components.js). Oracle a
PostgreSQL sdílejí [síťová pole](client/components/NetworkFields.vue). Oracle
navíc nabízí TNS a volbu Thin nebo Thick. SQLite pracuje s cestou k souboru a
před uložením může nabídnout jeho vytvoření.

Oracle má navíc pravidla [DB Exploreru](client/oracle/explorer.js),
[úpravy DDL](client/oracle/definition.js) a
[komponenty](client/oracle/components/) pro proxy, změnu hesla, DBMS_OUTPUT a
utPLSQL.

## Jak vznikne spojení

1. [Formulář](client/components/ConnectionModal.vue) předá typ databáze a údaje
   profilu serveru. [Registr](server/adapters.js) podle `profile.type` vybere
   adaptér. Neznámý typ odmítne. Funkce `configure` ověří a doplní údaje.
2. [Test dostupnosti](server/database-probe.js) volá `testConnection`. Pro
   síťové databáze používá `tnsping` nebo `pg_isready`, při chybějícím nástroji
   zkusí TCP. SQLite kontroluje soubor. Úspěšný síťový test sám nepotvrzuje
   platnost přihlašovacích údajů.
3. [Test uživatele](server/connection-test.js) otevře dočasnou relaci, případně
   zavolá `verifySession` a relaci uzavře. Běžné připojení ponechá relaci
   otevřenou pro další práci.
4. [Proces relace](server/worker.js) přes
   [správu SQL oken](server/worksheet-sessions.js) volá `connectAdapter`.
   Adaptér sestaví [společné rozhraní](server/create-adapter.js) pro práci s
   daty. U zapisovatelných spojení mohou mít jednotlivá SQL okna vlastní
   transakce.

## Jak přidat další databázi

Pro síťový systém začni podle [PostgreSQL](server/postgres/index.js). Pro
souborovou databázi použij jako vzor [SQLite](server/sqlite/index.js). V
následujících krocích je `mssql` pouze příklad nového klíče.

### 1. Zvol klíč a ovladač

- Používej stejný stabilní klíč v profilu, registru, nastavení i klientovi. Klíč
  se ukládá do profilů a rozpracovaných oken.
- Ověř kompatibilitu ovladače s Node.js 24. Externí balíček přidej pomocí
  `npm install` a zahrň změny v `package.json` i `package-lock.json`. Ovladač
  importuj pouze na serveru.

### 2. Vytvoř serverový modul

Založ `server/mssql/`. Vstupním bodem je `index.js`. Názvy pomocných souborů
odpovídají současným adaptérům.

| Soubor                             | Odpovědnost                                                                                              |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `index.js`                         | Exporty modulu a sestavení adaptéru přes `createAdapter`.                                                |
| `profile.js`                       | `configure(profile, input, text)` doplní výchozí hodnoty a ověří vstup.                                  |
| `probe.js`                         | `testConnection` ověří dostupnost. Volitelná `verifySession` ověří otevřenou relaci.                     |
| `connection.js`, `transactions.js` | Otevření a zavření spojení, provádění SQL, stav transakce, časové limity a přerušení dotazu.             |
| `catalog.js`                       | `createCatalog` vrátí funkce `currentSchema`, `schemas` a `objects`. Respektuj filtr typu a skryté typy. |
| `metadata.js`, `table-objects.js`  | Sloupce, datové typy, primární klíče, komentáře, indexy a triggery.                                      |
| `definition.js`                    | Původní definice přes `source` a generování DDL s volbami přes `generateDefinition`.                     |
| `comparison.js`, `export-key.js`   | Pravidla porovnání a zjištění sloupců primárního klíče ve správném pořadí.                               |
| `sessions.js`                      | Data pro Session Browser a ověření podporovaných požadavků.                                              |

Zkontroluj exporty proti [testu rozhraní](tests/adapters.test.js). Funkce
`connect(profile, password, onActivity)` vrací objekt spojení. Na něm jsou
metody `execute`, `commit`, `rollback`, `getSchemas`, `getObjects`,
`getMetadata`, `getDDL` a `disconnect`. Pro stávající volání z procesu relace
zachovej také názvy `schemas`, `objects`, `details` a `close`.

Výsledek `execute` obsahuje `columns`, `rows`, `rowCount` a `truncated`. Řádky
jsou pole hodnot v pořadí sloupců. Pro převod velkých čísel, binárních hodnot a
dat použij [normalizaci výsledků](server/query-results.js). Přes
[sledování dotazů](server/query-activity.js) rozlišuj uživatelské a interní SQL.
Hodnoty předávej jako vázané parametry a názvy objektů uvozuj podle pravidel
příslušného dialektu.

### 3. Zaregistruj adaptér a jeho funkce

V [server/adapters.js](server/adapters.js) přidej import a rozšiř existující
registr. Příklad po dokončení modulu vypadá takto.

```js
import * as mssql from './mssql/index.js';

export const adapters = Object.freeze({ oracle, postgres, sqlite, mssql });
```

Vytvoř `shared/mssql/index.js` podle [PostgreSQL](shared/postgres/index.js).
Exportuj `name`, `defaults`, `endpointKeys`, `capabilities` a
`definitionOptions`. V [shared/database-engines.js](shared/database-engines.js)
přidej modul do `engines` a jeho funkce do `capabilities`. Názvy v
`databaseNames` se odvodí automaticky. Na serveru exportuj stejné
`capabilities`. Nastav `objectTypes` na skutečně podporované typy a zapni jen
implementované funkce. Například `cancelQuery` vyžaduje možnost přerušit dotaz
bez ztráty spojení.

Pro nové druhy objektů doplň [DB Explorer](shared/explorer-options.js), ikony a
překlady. Zkontroluj také [volby DDL](shared/definition-options.js). Příznak v
klientovi pouze řídí zobrazení funkce. Server musí sám kontrolovat platnost
operací a omezení režimu pouze pro čtení.

Do `endpointKeys` patří jen parametry cíle bez hesla a údajů uživatele. Seznam
používají [test dostupnosti](client/database-probe.js) i
[hierarchie spojení](server/connection-hierarchy.js). Pokud cíl určuje také
speciální parametr jako alias TNS, doplň `identity` podle
[Oracle](shared/oracle/settings.js). Ověř [uložení profilu](server/store.js),
[vazbu SQL oken](client/workspace.js) a
[ochranu uloženého hesla](server/credentials.js) při změně cíle.

### 4. Přidej klientský modul

1. Založ `client/mssql/` podle [PostgreSQL](client/postgres/index.js).
   Implementuj části z tabulky výše. Importuj modul v
   [client/adapters.js](client/adapters.js) a přidej jej do `adapters`.
2. Přidej komponentu polí s obousměrnou vazbou `v-model` na profil a komponentu
   ikony. Zaregistruj je v `connectionFields` a `databaseMarks` v
   [client/database-components.js](client/database-components.js).
3. Doplň [registr dialektů](client/dialects.js) i
   [registr formátovačů](client/format-statement.js). Editor používá pravidla
   dialektu i před načtením knihovny pro formátování.
4. V [aplikaci](client/App.vue) ověř dostupnost akcí podle podporovaných funkcí.
   Pro novou specializovanou akci přidej komponentu do
   `client/mssql/components/` a napoj ji ve společném rozhraní. Doplň
   [české](shared/locales/cs.json) a [anglické](shared/locales/en.json) texty.
5. Připrav [ukázková data](demo/fixtures.js), [scénu](demo/scenes.js) a
   [náhled](demo/preview.js) pro `/demo`.
   [Test dema](tests/browser/ui-demo.spec.js) kontroluje pokrytí komponent i v
   podadresářích klienta.

### 5. Ověř nový adaptér

Rozšiř [testy adaptérů](tests/adapters.test.js),
[testy API](tests/integration.test.js) a
[test zapínání databází](tests/browser/database-engines.spec.js). V kořeni
projektu spusť následující příkazy.

```sh
npm run check
npm test
npm run build
npm run test:e2e -- connection-test.spec.js database-engines.spec.js ui-demo.spec.js
```

Na testovací databázi ověř také tyto případy.

- [ ] Vytvoření, úprava a obnovení profilu po restartu včetně vazby SQL okna.
- [ ] Dostupný server se špatným heslem a nedostupný server.
- [ ] Čtení, zápis, zákaz zápisu v režimu pouze pro čtení, COMMIT a ROLLBACK.
- [ ] Dvě SQL okna s nezávislými transakcemi, limit řádků a časový limit.
- [ ] Načtení schémat, filtr objektů, detail tabulky, DDL, porovnání a export.
- [ ] Vypnutí typu při otevřené relaci, zrušení i potvrzení odpojení, zachování
      profilů a opětovné zapnutí podle S015.

Po ověření aktualizuj přehled nahoře, [README](README.md) a požadavek A014 v
[architektura.md](architektura.md). Uveď, které verze databází byly skutečně
vyzkoušeny.
