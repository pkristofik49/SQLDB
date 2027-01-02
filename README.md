# SQLDB Explorer

Databázový workspace ve Vue 3 v češtině a angličtině, se světlým a tmavým
vzhledem. Procházení Oracle, PostgreSQL a SQLite, SQL editor a instalace na
plochu jako PWA. Součástí je skutečná ukázková SQLite databáze e-shopu s
tabulkami, pohledy, indexy a triggerem.

Přehled funkcí jednotlivých databází a postup pro přidání dalšího adaptéru
najdeš v [database.md](database.md).

## Katalog UI

Zdrojové soubory klienta jsou v [client/](client/). Samostatný adresář
[demo/](demo/) obsahuje katalog, náhledy a ukázková data. Obě části používají
stejné [komponenty](client/components/) a sestavují se společně.

Po spuštění otevři [katalog komponent](http://127.0.0.1:3001/demo). Ukázky lze
hledat i podle názvu souboru Vue a odkazovat na ně přímo pomocí `/demo#editor`
nebo `/demo#dialogs`. Vyzkoušej různé motivy, jazyky a šířky náhledu. U
vybraných ukázek lze simulovat také chybu, prázdný výsledek nebo pomalou
odpověď. Reset obnoví výchozí ukázku.

Katalog používá komponenty SQLDB s ukázkovými daty v paměti. SQL, připojení k
databázím a operace s Gitem jsou simulované.

## Spuštění

Vyžaduje **Node.js 24 LTS** a npm. Na Windows můžete v adresáři projektu
spustit:

```powershell
.\start.ps1
```

Skript použije systémový Node.js nebo přenosný runtime v `.tools/`, doinstaluje
chybějící závislosti a sestaví i spustí aplikaci. Runtime v `.tools/` je lokální
pomůcka tohoto pracovního prostoru a nepatří do verzovaných souborů.

Ruční spuštění na libovolném podporovaném systému:

```sh
npm ci
npm run build
npm start
```

Otevřete **http://127.0.0.1:3001**. Při prvním spuštění server vytvoří složku
`data/` a ukázkovou databázi. Rozhraní se připojí k ukázkovému e-shopu v režimu
čtení. Pokud je v editoru výchozí ukázkový dotaz, také ho spustí.

Vpravo dole za SQLDB je verze ve formátu `1.029 · 8c57372`. První číslo je
hlavní verze z `package.json`, další číslo je počet commitů v historii aktuální
revize a za prostřední tečkou je prvních sedm znaků jejího hashe. Po commitu
stačí obnovit stránku. Offline používá PWA verzi ze sestavení. Pro správné
číslování použijte úplný klon repozitáře. Při sestavení bez Gitu a jeho historie
se použije verze balíčku.

Vývoj s automatickým obnovením:

```sh
npm run dev
```

Rozhraní běží na http://127.0.0.1:5173, Vite předává `/api` lokálnímu serveru na
portu 3001. Na Windows lze použít také `./start.ps1 -Dev`.

## Testovací PostgreSQL v Dockeru

Spusťte Docker Desktop s linuxovými kontejnery. V kořenové složce projektu před
prvním spuštěním vytvořte místní hesla a spusťte databázi.

```powershell
node scripts/prepare-postgres.js
docker compose up -d --wait
```

Příkaz `node` lze na Windows nahradit cestou
`.tools\node-v24.24.0-win-x64\node.exe`. Skript stávající hesla nepřepisuje.
Soubory v `data/postgres/` obsahují hesla v otevřené podobě. Uchovávejte je
lokálně mimo Git. Inicializace používá hesla jen při vytvoření databáze.

V SQLDB nastavte **PostgreSQL Local** s typem PostgreSQL, serverem `127.0.0.1`,
portem `5432`, databází `testdb` a vypnutým SSL. Pro přístupy použijte
následující hodnoty.

| Uživatel       | Soubor s heslem        | Pouze pro čtení |
| -------------- | ---------------------- | --------------- |
| `sqldb`        | `data/postgres/writer` | Ne              |
| `sqldb_reader` | `data/postgres/reader` | Ano             |

Schéma `public` obsahuje 2 000 zákazníků, 250 produktů, 25 000 objednávek a 75
000 položek. V **Ostatních schématech** najdete `reporting` s přehledy prodejů a
`audit` s historií změn stavu objednávek. Dotazy pro vyzkoušení jsou v souboru
[postgres/examples.sql](postgres/examples.sql).

Databázi zastavíte pomocí `docker compose stop` a znovu spustíte příkazem
`docker compose up -d`. Data zůstávají ve svazku `sqldb-pgdata`.
[Inicializační SQL](postgres/init.sql) se provádí jen při prvním spuštění s
prázdným svazkem. Soubor `data/postgres/admin` patří účtu `postgres`.

## Testovací Oracle v Dockeru

Obě služby běží nezávisle na projektu PostgreSQL a naslouchají jen na
`127.0.0.1`. Příkazy spouštějte z kořene SQLDB s Node.js 24.

| Služba   | Verze          | Port | Service name | Trvalý svazek       |
| -------- | -------------- | ---- | ------------ | ------------------- |
| oracle19 | 19c Enterprise | 1521 | ORCLPDB1     | sqldb-oracle19-data |
| oracle26 | 26ai Free      | 1522 | FREEPDB1     | sqldb-oracle26-data |

Pro Oracle 26ai Free spusťte

```powershell
docker compose -f oracle/compose.yml up -d --wait --wait-timeout 1200 oracle26
node scripts/prepare-oracle.js 26ai
```

Pro 19c potřebujete účet s přístupem k obrazu Database Enterprise v
[Oracle Container Registry](https://container-registry.oracle.com/). Přijměte
příslušné podmínky v registru a přihlaste Docker. Přihlašovací údaje zadávejte
interaktivně.

```powershell
docker login container-registry.oracle.com
docker compose -f oracle/compose.yml up -d --wait --wait-timeout 1200 oracle19
node scripts/prepare-oracle.js 19c
```

Volba `--profile-only` za verzí založí pouze definici databáze v kategorii DEV.
Bez této volby skript na prázdném profilu vytvoří testovací účty a
[vzorová data](oracle/demo.sql). Opakované spuštění s již založenými přístupy
jen ověří spojení. Hesla účtů se generují náhodně a ukládají do úložiště SQLDB.
Účty správce se do SQLDB neukládají. Správu lze provádět přímo v kontejneru přes
`docker exec -it sqldb-oracle26 sqlplus / as sysdba`.

- `SQLDB_APP` dovoluje zápis s ručním potvrzením. Obsahuje 500 zákazníků, 10 000
  objednávek, balíček SALES, trigger, synonyma, položku koše a záměrně neplatné
  objekty DEMO_INVALID_FN a DEMO_INVALID_PROC.
- `SQLDB_REPORT` nabízí v režimu čtení pohled CITY_SALES.
- `SQLDB_PROXY[SQLDB_REPORT]` zpřístupňuje stejný pohled přes proxy.

Po přidání profilů obnovte stránku SQLDB. Službu lze zastavit například pomocí
`docker compose -f oracle/compose.yml stop oracle26` a znovu spustit pomocí
`docker compose -f oracle/compose.yml start oracle26`.

## Funkce

V dialogu **Nový projekt** nebo **Upravit projekt** můžete zadat odkaz na Git
repozitář a nezávisle na složce SQL souborů zvolit **Vybrat cíl**. Cílem je
přímo kořen pracovní kopie. Prázdnou složku můžete vytvořit ve výběru složek.
Uložením projektu se nic nestahuje. V rozbaleném projektu klikněte na
**Klonovat** a potvrďte adresu a umístění. Existující soubory se nepřepisují.
Odebrání projektu nebo změna cíle ponechá pracovní kopii na disku.

Bez názvu patche se klonuje výchozí větev serveru. S patchem se hledá větev
stejného názvu, poté `feature/<patch>` a nakonec `hotfix/<patch>`. Při zadání
předpony `feature/` nebo `hotfix/` se hledá jen zadaná větev. U existující kopie
se v projektu zobrazuje aktivní větev. Po změně patche použijte **Přepnout
větev**. SQLDB nejprve hledá místní a již stažené větve. Pokud žádná neodpovídá,
vyhledá větev na serveru. Přepnutí neprovádí pull ani nezahazuje změny. Při
konfliktu Git přepnutí odmítne.

**Průzkumník souborů** otevřete ikonou dvou listů v levé liště nebo u názvu
projektu. Zobrazí místní složku a kořen repozitáře. Kliknutím rozbalíte složku,
šipkami procházíte strom a Enterem otevřete náhled textového souboru do 1 MB.
Náhled je jen pro čtení. Průzkumník vynechává symbolické odkazy a adresáře
`.git`.

**File Explorer 2** otevřete ikonou stromu složek v levé liště. Umístění
**SQLDB** ukazuje výchozí složku pro SQL okna z nastavení SQL editoru (i bez
vybraného projektu). Složky jsou ve stromu před soubory. Šipka vpravo rozbalí
složku nebo přejde na první položku, šipka vlevo ji sbalí nebo přejde na
nadřazenou složku. Tlačítko Obnovit soubory načte změny na disku.

Tlačítkem **+** v záhlaví přidáte další místní složku. Zadejte jedinečný název
(bez rozlišení velikosti písmen) a vyberte složku. Umístění se uchová i po
restartu. Koš vpravo u ručně přidaného umístění po potvrzení odebere jen odkaz z
průzkumníku. Složka i soubory zůstanou na disku. Vestavěné umístění **SQLDB**
odebrat nelze.

V obou průzkumnících **dvojklik** otevře soubor v SQL editoru bez spuštění.
Tečka u názvu označuje soubor otevřený v SQL editoru, i když je aktivní jiná
záložka. Dvojklik na otevřený soubor aktivuje jeho záložku a zachová rozepsané
změny. Úpravy SQL a PL/SQL se ukládají do původního souboru, a to i po přiřazení
připojení. Ostatní podporované texty se otevřou jen pro čtení. Editor přijímá
UTF-8 do 4 milionů znaků. Připojení se předvolí, jen když složky databáze a účtu
odpovídají právě jednomu připojení. Jinak ho vyberete v editoru.

Pravým tlačítkem na souboru nebo zkratkou `Shift+F10` otevřete nabídku
**Otevřít**, **Smazat** a **Přejmenovat**. Přejmenování zachová příponu i
otevřenou záložku. Smazání po potvrzení trvale odstraní soubor z disku a zavře
jeho záložku. Při spuštěném dotazu nebo otevřené transakci nejprve dokončete
práci v editoru.

Použijte HTTPS, HTTP nebo SSH, například `git@example.org:team/app.git`. Do
adresy nevkládejte hesla ani tokeny. Klonování používá Git na počítači se
serverem SQLDB. Pro soukromé repozitáře předem nastavte přístup ve správci
přihlašovacích údajů nebo přes SSH včetně ověření hostitele. SQLDB během
klonování nevyžaduje interaktivní přihlášení.

U SSH adresy můžete tlačítkem **Vybrat klíč** zvolit privátní klíč OpenSSH na
počítači se serverem SQLDB. Projekt ukládá jen cestu. Prázdné pole ponechá výběr
klíče na SSH. Klíč chráněný heslem nejdřív odemkněte v agentu dostupném pro Git.
Při prvním připojení ověřte otisk serveru se správcem a potvrďte ho v terminálu
SSH. **Otestovat přístup** ověří čtení repozitáře pomocí `git ls-remote` ještě
před uložením projektu a bez klonování.

Pro privátní klíče PuTTY s příponou `.ppk` používá SQLDB automaticky Plink. Na
Windows hledá `.tools/putty/plink.exe`, instalaci PuTTY v Program Files a potom
`plink` v PATH. Plink není součástí repozitáře. Klíč chráněný heslem odemkněte v
Pageantu. Pro první spojení ověřte otisk hostitele se správcem a uložte ho v
PuTTY nebo Plinku pro stejný server a port. PuTTY používá vlastní seznam známých
serverů.

- V projektu lze vybrat místní složku nebo zadat její úplnou cestu na počítači,
  kde běží SQLDB. Kliknutím na cestu v projektu otevřete správce souborů.
  Odpojení složky ani smazání projektu nemění soubory. Výběr složky probíhá
  přímo v SQLDB. Vždy načte jen seznam podsložek otevřeného adresáře. Na jiný
  disk přejdete zadáním cesty do pole nahoře. Tlačítkem **Nová složka** můžete v
  otevřeném adresáři vytvořit podsložku. Po potvrzení vznikne na disku a zůstane
  tam i při zrušení výběru.
- Vytváření, úpravy a odstranění uložených připojení. Volitelné šifrované
  uložení hesla a automatické použití při dalším připojení.
- PostgreSQL, Oracle v režimech Thin / Thick a SQLite přes vestavěný
  `node:sqlite`.
- SQL editor se zvýrazněním syntaxe, záložkami a automatickým uložením
  rozepsaných dotazů v aktuálním prohlížeči. Záložky lze přetahovat, posouvat
  kolečkem a zavírat prostředním tlačítkem myši. Horní linka označuje aktivní
  záložku. Tečka u názvu značí probíhající ukládání, červená upozorňuje na
  chybu.
- `Ctrl+Enter` / `Cmd+Enter` spustí označený text, případně celý obsah editoru.
  Jedno spuštění přijímá jeden SQL příkaz nebo celý PL/SQL blok.
- `Ctrl+D` vloží `DBMS_OUTPUT.PUT_LINE('');` a umístí kurzor mezi apostrofy.
  Využije prázdný řádek nebo přidá nový pod aktuální se stejným odsazením.
- `F8` spustí pouze příkaz pod kurzorem, i když zabírá více řádků. `F9` postupně
  spustí všechny příkazy od **začátku aktuálního řádku** do konce editoru. Obě
  akce mají také tlačítko v liště editoru.
- Výsledky SELECT i DML s RETURNING zachovávají pořadí a duplicitní názvy
  sloupců. Prázdný SELECT stále zobrazí hlavičky.
- Filtrování a řazení načtených řádků, stránkování a export filtrovaného
  výsledku do CSV, JSON, XML nebo Excelu (.xlsx).
- Nastavitelný limit 100 / 1 000 / 10 000 načtených řádků s indikací zkrácení.
  Limit platí pro náhled; export načte všechny řádky výsledku dotazu.
- Průzkumník schémat a objektů se sloupci, úplnými datovými typy včetně rozměru,
  primárními klíči, NULL a výchozími hodnotami. Oracle a PostgreSQL zobrazují
  také komentář tabulky/pohledu nad strukturou a komentáře jednotlivých sloupců.
  Tlačítko Zobrazit data připraví a spustí SELECT.
- Definice tabulek, pohledů, triggerů, funkcí, procedur, indexů a Oracle
  packages podle možností a oprávnění databáze. Definice otevřené z průzkumníku
  mají zvýraznění SQL a PL/SQL syntaxe, včetně komentářů, řetězců, klíčových
  slov a datových typů, ve světlém i tmavém režimu. Kopírování zachovává původní
  text definice.
- Trvalý log posledních 500 SQL příkazů včetně chyb, délky běhu a počtu řádků.
  Dotaz lze z historie znovu otevřít.
- Spodní stavové pole s aktuálním SQL a dobou běhu, včetně interních
  metadatových dotazů aplikace. Kliknutím se otevře celý příkaz a vázané
  parametry.
- Výchozí režim pouze pro čtení, ruční nebo automatické potvrzování zápisů,
  zastavení dotazu v Oracle a PostgreSQL a nouzové ukončení připojení.
- Responzivní rozhraní a instalovatelná PWA s lokálními fonty a ikonami.

## Datové typy a komentáře ve struktuře

Záložky **Struktura** a **Definice** se načítají samostatně až při otevření. U
tabulek za nimi následují **Triggery** a **Indexy**, které zobrazují pouze
objekty náležející vybrané tabulce. Seznam triggerů obsahuje název, schéma, stav
a dostupná metadata spuštění; seznam indexů typ, jedinečnost, vazbu na primární
klíč a uspořádané sloupce či výrazy. Kliknutí na název nebo šipku otevře
definici vybraného triggeru/indexu. Seznamy se načítají až při prvním otevření
příslušné záložky a jejich SQL se objevuje ve spodní aktivitě.

Tabulky a pohledy se otevírají na struktuře, PL/SQL objekty a ostatní objekty
bez tabulkových dat přímo na definici. Otevření struktury nenačítá DDL; definice
u Oracle nenačítá sloupce ani komentáře. Úspěšně načtená záložka zůstává v
paměti po dobu otevření objektu a přepnutí zpět neprovádí nové dotazy. Opětovné
otevření objektu načte čerstvá metadata. Pokud načtení selže, lze ho zopakovat
bez ztráty ostatních načtených záložek.

API `/api/sessions/:id/details` přijímá v těle požadavku `view: "structure"`,
`"definition"`, `"triggers"` nebo `"indexes"` a vrací pouze odpovídající část
detailu. Poslední dvě možnosti jsou dostupné jen pro `type: "TABLE"`. Bez `view`
zvolí stejnou výchozí záložku jako rozhraní. PostgreSQL sestavuje definici
tabulky z metadat sloupců, proto je pro toto zobrazení načte, ale vynechá
komentáře.

Oracle načítá seznamy z `ALL_TRIGGERS`, `ALL_INDEXES`, `ALL_IND_COLUMNS` a
`ALL_IND_EXPRESSIONS`, PostgreSQL z katalogů `pg_trigger` a `pg_index`. SQLite
používá `sqlite_schema` a tabulkové funkce `pragma_index_list` /
`pragma_index_xinfo`; zobrazuje i automatické indexy unikátních a primárních
klíčů. Ty nemají samostatnou uloženou definici a jsou označeny **Automatický
index**. Výrazový klíč SQLite bez pojmenovaného sloupce je v seznamu označen
`(expression)`; úplný výraz explicitního indexu je dostupný v jeho definici.
SQLite nemá samostatná katalogová pole pro událost a časování triggeru, proto v
seznamu zůstávají prázdná.

U Oracle se zobrazuje například `VARCHAR2(100 CHAR)`, `VARCHAR2(100 BYTE)`,
`NVARCHAR2(100)` nebo `NUMBER(12,2)`. Délka se řídí deklarovanou znakovou či
bajtovou sémantikou, nikoli odhadem podle velikosti uložených dat; názvy typů
zůstávají podle databáze. Rozměry vycházejí z
[ALL_TAB_COLUMNS](https://docs.oracle.com/en/database/oracle/oracle-database/19/refrn/ALL_TAB_COLUMNS.html),
komentáře z
[ALL_TAB_COMMENTS](https://docs.oracle.com/en/database/oracle/oracle-database/19/refrn/ALL_TAB_COMMENTS.html)
a
[ALL_COL_COMMENTS](https://docs.oracle.com/en/database/oracle/oracle-database/19/refrn/ALL_COL_COMMENTS.html).
Stejné zobrazení platí pro materializované pohledy.

PostgreSQL používá `format_type` pro úplný typ a katalogové funkce
`obj_description` / `col_description` pro komentáře. Chybějící komentář objektu
se označí **Bez komentáře.**, u sloupce se zobrazí pomlčka. Víceřádkové
komentáře zachovávají zalomení. SQLite zachovává typ deklarovaný v databázi, ale
protože nemá samostatná katalogová metadata komentářů, panel a sloupec komentářů
se u něj nezobrazují.

## Databáze, uživatelé a proxy schémata

V dialogu **Upravit databázi** otevře **Klonovat** nový formulář s první volnou
číselnou příponou názvu. Kopie vznikne až po uložení. Při zachování typu a cíle
SQLDB zkopíruje i účty, jejich režim čtení a Autocommit, proxy schémata Oracle a
uložená hesla. Hesla server znovu zašifruje pro nové účty. Proxy schémata
používají heslo nového rodičovského účtu.

Při změně cíle se účty standardně přenesou bez hesel. V **Nastavení →
Připojení** můžete zapnout **Při klonování kopírovat hesla i při změně cíle
připojení**. Při připojení ke klonu pak SQLDB použije uložená hesla i na jiném
serveru. Zapínejte jen pro důvěryhodné cíle. Volba neovlivní běžnou editaci
existujícího připojení ani dříve vytvořené klony. Při změně databázového systému
se přenese jen definice. U SQLite se kopírují přístupy a cesta k souboru. Pokud
cestu nezměníte, obě definice používají stejný soubor.

V **Nastavení → Připojení** upravíte pořadí ikon v záhlaví přetažením nebo
výběrem ikony a kliknutím na šipky. Pořadí potvrďte tlačítkem **Uložit změny**.
Dvojicí šipek v záhlaví stromu sbalíte nebo rozbalíte všechny složky najednou.

Tlačítko **Přidat oddělovač** vloží svislou čáru úplně vlevo. Oddělovačů můžete
přidat více a přesouvat je stejně jako ikony. Vybraný oddělovač odeberete ikonou
koše. **Obnovit pořadí** vrátí původní ikony bez oddělovačů.

Ve stejné části nastavení sestavíte šablonu názvu pro strom i seznam. Výchozí
tvar je `(DATABASE_CATEGORY) DATABASE_NAME (DATABASE_LOCATION)`. Klíčová slova
vložíte tlačítky na pozici kurzoru. Změny potvrďte tlačítkem **Uložit změny**.
Ikony vrstev a špendlíku v záhlaví **Připojení** nezávisle skrývají kategorii a
lokaci. Prohlížeč si obě volby pamatuje.

Ikona seznamu v záhlaví **Připojení** zobrazí účty a proxy schémata vedle názvu
databáze bez členění do složek. Ikonou stromu se vrátíte k původnímu rozbalení
větví. Prohlížeč si zvolený režim pamatuje i po obnovení stránky.

V záhlaví **Připojení** klikněte na ikonu složky s plusem a zadejte název nové
složky. Samostatné `+` v záhlaví otevře dialog **Nová databáze**. Tlačítko `+`
přímo u složky předvybere tuto složku pro novou databázi.

V **Nastavení → Podporované databáze** můžete jednotlivě zapnout nebo vypnout
Oracle, PostgreSQL a SQLite. Změna platí po uložení pro všechna okna SQLDB.
Pokud máte otevřená spojení daného typu, aplikace požádá o potvrzení jejich
ukončení. Před potvrzením uložte rozpracované transakce. Odpojení zastaví dotazy
a nepotvrzené změny se ztratí. Zrušením potvrzení se vrátíte do nastavení bez
uložení změn. Profily zůstanou v seznamu **Připojení** a po opětovném zapnutí je
můžete znovu použít.

V poli **Kategorie databáze** můžete při vytvoření nebo úpravě databáze vybrat
prostředí. Výchozí kategorie jsou **DEV**, **ACC** a **PROD**. Bez výběru
zůstane databáze bez kategorie. V **Nastavení → Kategorie databází** lze
kategorie přidávat, přejmenovat nebo smazat. Přejmenování zachová všechna
přiřazení. Před smazáním kategorie ji odeberte ze všech databází. Změna
kategorie nemění složku ani neukončuje připojení.

V **Nastavení → Lokace databází** najdete výchozí lokaci **LOCAL**. Lokace
můžete přidávat, přejmenovat a mazat stejně jako kategorie. V definici databáze
je volitelné pole **Lokace databáze**. Přejmenování lokace zachová její
přiřazení. Před smazáním ji odeberte ze všech databází.

V sekci **Připojení** vyberte složku pomocí ikony složky u názvu databáze.
Složku lze vybrat také při vytváření nebo úpravě databáze. Databázi můžete
přetáhnout za název do jiné složky, i sbalené, nebo do části **Bez složky**. Cíl
se při přetažení zvýrazní. Po puštění se složka rozbalí a přesun se uloží.
Přetažení do stejné složky neprovádí další uložení. Pokud uložení selže,
databáze zůstane v původní složce. Každá databáze patří nejvýše do jedné složky.
Složky lze přejmenovat, rozbalit, sbalit a odstranit.

Odstranění složky přesune její databáze do části **Bez složky** a zachová
uživatele i uložená hesla. Přesun databáze ani přejmenování složky neukončuje
živá spojení a nemění vazby SQL záložek. Složky a přiřazení se ukládají do
lokálního katalogu a zůstávají zachované po obnovení aplikace. API složek je
dostupné na `/api/database-groups`, přesun databáze přes
`PATCH /api/databases/:id/group` s tělem `{ "groupId": "id-slozky" }`, případně
`{ "groupId": null }`.

Uvnitř složky má strom připojení tři úrovně:

1. **Databáze** má vlastní název, typ, server a port, databázi / service name,
   SSL nebo TCPS a u Oracle také režim Thin / Thick a cestu ke klientovi. SQLite
   místo síťových parametrů používá cestu k souboru.
2. **Uživatelé** patří k databázi a obsahují pojmenování přístupu, přihlašovací
   jméno, volitelně uložené heslo a režim pouze pro čtení. Uživatelů může být
   více; společné parametry se upravují na databázi. SQLite má pojmenované
   přístupy k souboru bez přihlašovacího jména a hesla.
3. **Proxy schémata Oracle** patří k uživateli a používají jeho přihlašovací
   údaje i nastavení pouze pro čtení. Heslo se nekopíruje ke každému schématu.

Databázi vytvořte ikonou `+` v záhlaví **Připojení**. V nabídce **Databázový
systém** vyberte PostgreSQL, Oracle nebo SQLite. Po uložení se vybraný systém
zobrazuje v uzamčeném poli. V sekci **Připojení** přidejte uživatele tlačítkem
`+` u databáze. Při vytváření nebo úpravě uživatele Oracle vyplňte pole **Proxy
schémata Oracle**. Na každý řádek patří jeden název schématu bez závorek,
například `HR`. Změny se uloží společně s uživatelem. Stávající seznam otevřete
tužkou u uživatele. Po smazání řádku SQLDB při uložení požádá o potvrzení
odebrání přístupu a jeho vazeb na projekty. Pro přejmenování se zachováním vazeb
použijte tužku u konkrétního schématu. Další schémata lze přidat i samostatnou
akcí **Přidat proxy schémata**.

Databáze i seznam proxy schémat uživatele lze rozbalovat a sbalovat.

Kliknutí na uživatele nebo proxy označí řádek. Dvojklik nebo Enter otevře SQL
editor a podle potřeby naváže spojení. Oracle používá skutečné proxy přihlášení
`nadrazeny_uzivatel[schema]`, ne změnu aktuálního schématu příkazem ALTER
SESSION. V Oracle musí být předem udělené odpovídající oprávnění
`CONNECT THROUGH`; SQLDB samo oprávnění nepřidává. Viz [proxy autentizace
node-oracledb][oracle-proxy].

[oracle-proxy]:
  https://node-oracledb.readthedocs.io/en/v6.10.0/user_guide/authentication_methods.html#proxy-authentication

Každý uživatel i každé proxy schéma mají vlastní stabilní ID a SQL záložky.
Změna adresy nebo uživatele nepřesměruje staré SQL záložky na nový cíl. V části
**Základní údaje** můžete upravit název, složku, kategorii a lokaci i za běhu.
Nový název se promítne do otevřených SQL oken a spojení zůstanou aktivní. Pro
změnu v části **Technické údaje** nebo smazání definice nejdřív odpojte všechny
její uživatele a proxy schémata ve všech oknech SQLDB.

Změna jména, hesla nebo režimu transakcí uživatele ukončí jeho spojení i spojení
přes proxy. Při úpravě samotného seznamu schémat se odpojí jen odebraná
schémata. Ostatní databáze zůstávají připojené.

Typ databáze vyberete při jejím založení. Později ho nelze změnit. Databázi
odeberete ikonou koše na jejím řádku ve stromu nebo tlačítkem **Smazat** v
editoru. Obě akce vyžadují potvrzení. Smazáním odeberete ze SQLDB příslušnou
konfiguraci včetně podřízených přístupů, proxy schémat a uložených hesel.
Databáze, soubory SQLite i účty na databázovém serveru zůstanou zachované.

Složky, databáze, přístupy, projekty a historie mají v SQLite vlastní číselné
řady (`INTEGER PRIMARY KEY AUTOINCREMENT`). Nastavení se dál identifikují
názvem. API předává ID jako řetězce a pro ukázkový profil zachovává alias
`demo-sqlite`.

Při prvním spuštění nad databází s UUID server vytvoří konzistentní zálohu
`data/sqldb-before-ids-<čas>.sqlite`. V jedné transakci převede ID a vazby,
znovu zašifruje hesla s novými ID a ověří integritu. Při chybě změny vrátí. Pro
případ obnovy uchovejte také původní `credentials.key`. Po aktualizaci znovu
načtěte všechna okna SQLDB. Prohlížeč využije mapování starých ID spojení a
projektů z `legacy_ids` pro rozepsané dotazy, pořadí záložek a nastavení DDL.
SQL texty se při tom nemění.

Parametry databází jsou v tabulce `databases`, přístupy a vztahy k uživatelům v
`connections`. Starší API `/api/connections` nadále vrací jednotlivé
připojitelné profily. Strom a společné parametry spravuje `/api/databases`,
uživatele `/api/databases/:id/users` a proxy seznam
`POST /api/connections/:id/proxies` s tělem `{ "schemas": ["HR", "SALES"] }`.

## Uložení hesla

**Test připojení** se v dialogu databáze zpřístupní po vyplnění povinných údajů.
Pro Oracle používá `tnsping`, pro PostgreSQL `pg_isready`. Pokud nástroj na
serveru chybí, SQLDB zkusí TCP spojení. Zelené tlačítko znamená dostupnost cíle,
červené označuje chybu. Samotné TCP ověří jen dostupnost portu. U SQLite test
kontroluje existenci a formát souboru.

V dialogu uživatele test ověří přihlášení pomocí vyplněného nebo uloženého hesla
pro stejný cíl. Pokud heslo chybí, vyžádá si ho. Testovací spojení ihned uzavře.

Pro Oracle a PostgreSQL lze zaškrtnout **Uložit heslo** při vytváření nebo
úpravě připojení, případně při zadávání hesla v přihlašovacím dialogu. Bez
zaškrtnutí se nové heslo neukládá. V přihlašovacím dialogu se heslo uloží až po
úspěšném připojení. Příští připojení s uloženým heslem proběhne bez opětovného
zadávání; při chybě se otevře dialog pro opravu hesla.

Při upozornění Oracle na expiraci hesla (ORA-28002 nebo ORA-28011) lze
pokračovat, vypnout upozornění pro účet do konce místního dne v tomto prohlížeči
nebo změnit heslo. Tlačítko **Změnit heslo** je i v úpravě uživatele Oracle
vedle testu připojení. Uložené heslo se použije automaticky, pokud ho v dialogu
nepřepíšete. Nové heslo zadejte dvakrát. Změna proběhne ihned v odděleném
připojení pod vlastníkem přihlašovacích údajů, včetně přihlášení přes proxy.
Zrušení úprav profilu ji nevrátí. SQLDB aktualizuje místní heslo, jen pokud už
bylo uložené.

Editor uživatele zobrazuje uložené heslo jako osm teček bez ohledu na délku.
Ikonou oka můžete zobrazit a znovu skrýt zadávané i uložené heslo. Samotný
náhled ani prázdné pole uložené heslo nezmění. Nově zadané heslo ho při uložení
nahradí. Odškrtnutí **Uložit heslo** a uložení profilu heslo odstraní. Změna
typu databáze, serveru, portu, databáze, uživatele nebo nastavení SSL vyžaduje
nové zadání hesla pro jeho další uložení. SQLite tuto volbu nepotřebuje.

Hesla jsou v samostatné tabulce `credentials` v lokální databázi
`data/sqldb.sqlite`, šifrovaná pomocí AES-256-GCM přes vestavěné
[Node.js crypto](https://nodejs.org/docs/latest-v24.x/api/crypto.html). Náhodný
klíč se při prvním uložení vytvoří v souboru `data/credentials.key` (při
`SQLDB_DATA_DIR` ve zvolené složce dat). Pro přenos uložených hesel zálohujte
databázi i tento klíč. Přístup k celé složce dat umožňuje také použití hesel;
šifrování chrání samostatnou kopii databáze, nikoli celý počítač s dostupným
klíčem. Složka `data/` není součástí Gitu. Při ztrátě klíče obnovte jeho původní
soubor nebo zadejte heslo bez uložení.

Seznam připojení vrací pouze příznak `hasSavedPassword`. Až při kliknutí na oko
si editor vyžádá uložené heslo samostatným lokálním požadavkem POST. Odpověď má
zakázané ukládání do mezipaměti. Heslo se neukládá do localStorage ani neposílá
do SQL aktivity. SQLDB nemá vlastní přihlášení. Uložená hesla proto používejte
jen na počítači, kde důvěřujete všem, kdo mají přístup k místnímu serveru SQLDB.

## Stav právě prováděného SQL

Nad spodním stavovým řádkem je pole **Aktivita databáze**. Zobrazuje skutečný
SQL příkaz hlášený databázovým procesem, rozlišuje **Uživatelský dotaz / Interní
SQL** a průběžně ukazuje dobu běhu. Zahrnuje načítání katalogu objektů, sloupců
a definic i explicitní nastavení a transakční operace aplikace. Načítání i
odesílání výsledků je součástí sledované operace.

U Oracle připojení v režimu **Pouze pro čtení** běží každá celá metadatová
operace v jedné transakci: jedno `SET TRANSACTION READ ONLY`, všechny potřebné
SELECTy a jeden závěrečný `ROLLBACK`. Platí to pro všechny stránky katalogu
`ALL_OBJECTS` standardně po 2 000 objektech i pro dotazy jedné záložky detailu,
například ověření objektu, sloupce a komentář tabulky. `ROLLBACK` se provede
také při chybě během operace; pokud selže už zahájení transakce, žádné SELECTy
se nespustí. Samostatné uživatelské dotazy nadále mají vlastní transakci a
ověření režimu čtení. V tomto režimu transakce končí před vrácením výsledku.
Sémantiku ukončení transakce popisuje
[Oracle SET TRANSACTION](https://docs.oracle.com/en/database/oracle/oracle-database/19/sqlrf/SET-TRANSACTION.html).

Po dokončení zůstává poslední věcný dotaz označený **Poslední SQL**; následný
interní ROLLBACK ho nepřepíše, ale během svého běhu se zobrazí. Spodní pole
ukazuje počet různých SQL a počet jejich běhů v aktuálním připojení. Kliknutí
kamkoli na tento řádek otevře velké okno. Každý shodný text SQL má vlevo právě
jeden řádek s počtem spuštění, i když se mění bind parametry. Skupiny jsou
řazené podle prvního výskytu; další běhy aktualizují původní řádek. Shodné SQL z
editoru i interních operací patří do stejné skupiny s označením obou zdrojů.
Sloupec **Připojení** ukazuje databázi a účet včetně případného proxy schématu.
Každé připojení má vlastní historii.

Vpravo je celý text vybraného SQL a seznam jednotlivých běhů. Každý běh má
vlastní čas, stav, dobu trvání, bind parametry a případnou chybu. Zachovávají se
i opakování se stejnými hodnotami, běhy bez parametrů a neúspěšné či zrušené
pokusy. Příprava a provedení Oracle SQL tvoří jeden běh, nikoli dva podobné
záznamy. Doba běhu zahrnuje i přípravu; selhání přípravy se zobrazí jako chyba
tohoto běhu.

SQL ve spodním stavovém poli, v seznamu aktivity i v detailu používá stejné
zvýraznění SQL/PLSQL syntaxe jako editor, ve světlém i tmavém režimu. Původní
text zůstává zachovaný a řetězce či komentáře s HTML se zobrazují jako text.

Oba seznamy se průběžně aktualizují. Vyhledávání podle SQL a bind hodnot i filtr
zdroje prohledávají všechny běhy, včetně těch dosud nenačtených. Vpravo se při
filtrování zobrazují odpovídající běhy, počet spuštění u SQL zahrnuje celou
skupinu. Skupiny a běhy mají samostatné stránkování po 100 záznamech, bez
omezení celkového počtu. Starší běhy načte tlačítko **Načíst starší spuštění**.
Při ztrátě sledování pole ukáže **Stav nedostupný**.

Aktualizace se přenášejí přes SSE endpoint `/api/sessions/:id/activity`, který
posílá změněný běh, jeho skupinu a souhrn. Skupiny poskytuje
`/api/sessions/:id/activity/groups` a jednotlivé běhy
`/api/sessions/:id/activity/groups/:groupId/runs`. Původní neagregované API
`/api/sessions/:id/activity/history` zůstává dostupné. Sledování funguje i během
synchronního výpočtu SQLite v podprocesu. Přenáší se SQL a jeho parametry;
přihlašovací heslo se do událostí neposílá. Celá aktivita zůstává v paměti po
dobu připojení a ještě 30 minut po jeho ukončení. Po odpojení lze seznam nadále
otevřít, dokud se v dané záložce nepřipojíte znovu. Nové připojení má vlastní
seznam; restart serveru paměťovou historii vymaže. Interní SQL se tímto
sledováním nepřidává do trvalé historie uživatelských příkazů. Nejde o trasování
skrytých operací uvnitř databázového serveru nebo Oracle Clientu.

## Řazení struktury a nastavení definice

Ve **Struktuře** kliknutí na hlavičku seřadí sloupce podle zvolené hodnoty.
Další kliknutí obrátí směr, který ukazuje šipka. Pořadí se řadí číselně a
zůstává skutečným pořadím sloupce v databázi. Řazení probíhá lokálně bez dalších
SQL dotazů; při otevření jiného objektu se obnoví pořadí databáze.

Na záložce **Definice** rozbalte **Nastavení definice**, zvolte parametry a
klikněte na **Generovat**. Podle databáze a typu objektu jsou dostupné volby:

- název schématu u vytvářeného objektu;
- samostatné indexy tabulky;
- komentáře tabulky/view a sloupců jako příkazy `COMMENT ON`;
- omezení tabulky (primární a unikátní klíče, CHECK a cizí klíče);
- fyzické atributy a tablespace v Oracle.

Indexy potřebné pro primární a unikátní klíče patří k omezením. Volba
samostatných indexů je nepřidává podruhé. Pro definici bez těchto klíčů a jejich
indexů vypněte také omezení. SQLite nabízí samostatné indexy, ostatní volby pro
něj nejsou dostupné. PostgreSQL nabízí volby pro tabulky a pohledy; jeho
základní rekonstrukce tabulky nezahrnuje všechny speciální vlastnosti například
partitioning nebo identity sloupce.

Oracle načte při první definici každého typu objektu v daném připojení seznam
parametrů DDL z `DBMS_METADATA_TRANSFORM_PARAMS`. Nabídka a výchozí hodnoty se
proto mohou lišit podle verze Oracle. Pokud katalog chybí nebo k němu uživatel
nemá přístup, zobrazí se náhradní seznam s upozorněním.

U tabulek můžete například vypnout `STORAGE` a ponechat `TABLESPACE`. Vypnutí
`SEGMENT_ATTRIBUTES` vyřadí obě volby. Cizí klíče řídí samostatný parametr
`REF_CONSTRAINTS`. Pro samostatné příkazy `ALTER TABLE` zapněte `CONSTRAINTS` a
`CONSTRAINTS_AS_ALTER`. Pro skript s oddělovači zapněte `SQLTERMINATOR`. U
balíčků lze zvolit specifikaci, tělo nebo obojí.

Volba **Vynechat EDITIONABLE a NONEDITIONABLE** odstraní obě klíčová slova z
hlaviček příkazů `CREATE` v náhledu i při kopírování DDL. SQLDB úpravu provádí v
prohlížeči. Výchozí nastavení ponechá původní definici. Při spuštění upraveného
skriptu pro nový objekt použije Oracle výchozí chování cílové databáze, které se
může lišit od původního `NONEDITIONABLE`.

U triggerů Oracle volba **Vynechat ALTER TRIGGER … ENABLE** odstraní po kliknutí
na **Generovat** závěrečný příkaz z náhledu i kopie DDL. Zachová oddělovač `/` i
případný příkaz `DISABLE`. Výchozí volba je vypnutá. Stav triggeru v databázi
ani záloha před DROP se nemění.

Použité volby se ukládají do `localStorage` jako `sqldb-definition-options`. Pro
Oracle se ke klíči přidává `:oracle:<id připojení>:<typ objektu>`. Zaškrtnutí
volby samo nic nenačítá. **Generovat** obnoví pouze definici. **Výchozí volby**
připraví původní hodnoty, které opět použijete tlačítkem Generovat. Vygenerované
SQL se zobrazuje a kopíruje, nespouští se.

Oracle používá samostatné transformační handly balíčku
[`DBMS_METADATA`](https://docs.oracle.com/en/database/oracle/oracle-database/19/arpls/DBMS_METADATA.html).
Nastavení tak neovlivní další operace v session. Načítání včetně interního
PL/SQL pro metadata se zobrazuje v aktivitě a funguje v režimu pouze pro čtení.

## Export výsledků

Vedle filtru výsledků vyberte **CSV, JSON, XML nebo Excel (.xlsx)** a klikněte
na **Exportovat**. Export obsahuje všechny řádky výsledku odpovídající filtru ve
zvoleném pořadí, včetně řádků nad limitem náhledu 100 / 1 000 / 10 000.

Je-li náhled zkrácený, export znovu spustí původně provedené SQL na jeho
původním živém spojení, bez limitu počtu načítaných řádků. Úprava textu v
editoru nebo přepnutí záložky nezmění SQL ani cílovou databázi exportu. Filtr a
řazení se aplikují na celý načtený výsledek; tabulka nadále zobrazuje omezený
náhled. Případný `LIMIT` nebo `FETCH` zapsaný přímo v SQL zůstává součástí
dotazu.

Opakované načtení probíhá pouze pro čtení, včetně zapisovatelných profilů. DML s
`RETURNING` se kvůli exportu neopakuje; pokus o jeho úplné načtení skončí
chybou. V PostgreSQL a Oracle je před úplným exportem potřeba dokončit případnou
otevřenou transakci. Opakované SQL i jeho trvání jsou vidět v aktivitě a
historii. Data se mezi původním dotazem a exportem mohou změnit. Po odpojení či
obnovení spojení nejprve spusťte dotaz znovu. Chyba načítání nevytvoří částečný
soubor.

Soubory vznikají v prohlížeči. Celý export se zpracovává v paměti serveru a
prohlížeče a platí běžné časové limity databázových operací. Pokud už je
výsledek načtený celý, export funguje i offline; knihovna Excelu se cachuje s
PWA.

Tlačítko vedle exportu zkopíruje stejný výběr do schránky pro všechny textové
formáty. **INSERT** a **MERGE** vytvářejí soubory `.sql` a příkazy nespouštějí.
U přímého výběru z jedné tabulky se použije její jméno. U složitějších dotazů si
INSERT vyžádá cílovou tabulku. MERGE vyžaduje všechny sloupce primárního klíče,
který se při exportu ověřuje v původním spojení. Oracle a PostgreSQL 15+
používají MERGE, SQLite používá INSERT s ON CONFLICT. Před spuštěním skript
zkontrolujte, zejména generované sloupce a identity.

- **CSV:** oddělovač středník, UTF-8 BOM a ochrana před vyhodnocením textových
  hodnot jako vzorců.
- **JSON:** objekt
  `{ "columns": [{ "name": "id", "type": "INTEGER" }], "rows": [[1]] }`. Poziční
  řádky zachovávají duplicitní názvy sloupců, čísla, boolean, NULL i vnořené
  JSON hodnoty. Prázdný výsledek stále obsahuje metadata sloupců.
- **XML:** kořen `result`, metadata v `columns/column` a data v `rows/row/cell`.
  Buňky odkazují na pořadí sloupce atributem `column`; `xsi:nil="true"` označuje
  NULL. Hodnoty mají datový typ a XML znaky se escapují. Pro text nepovolený v
  XML 1.0 se použije JSON zápis s atributem `encoding="json"`, u neobvyklých
  názvů sloupců `nameEncoding="json"`.
- **Excel:** skutečný soubor `.xlsx` s hlavičkou, automatickým filtrem a
  připnutým prvním řádkem. Čísla a boolean zůstávají typované, velká celočíselná
  ID se ukládají jako text kvůli přesnosti Excelu. Texty začínající `=`
  zůstávají textem. Při překročení limitu Excelu pro délku buňky nebo
  nepodporovaných řídicích znacích se zobrazí chyba; hodnoty se tiše nezkracují.
  Pro taková data lze zvolit JSON nebo XML.

## Rozměry pracovní plochy

Šířku panelu připojení měníte tažením jeho pravého okraje. Poměr výšky SQL
editoru a výsledků upravíte tažením vodorovného oddělovače mezi nimi. Oddělovače
podporují také dotykové ovládání a šipky na klávesnici po zaměření tabulátorem.
Dvojklik obnoví výchozí rozměr. Nastavení se pamatuje v tomto prohlížeči v
`localStorage` pod klíčem `sqldb-layout`. Stejně lze v postranním panelu upravit
výšky připojení, projektů a DB exploreru. Každý oddělovač mění jen výšky dvou
sousedních rozbalených panelů. Jejich velikosti se pamatují i po změně pořadí
nebo dočasném sbalení panelu.

V **Nastavení → Levá lišta** určíte, které ikony se zobrazí mezi logem a
spodními ovládacími prvky. Pořadí změníte tažením nebo šipkami. Můžete přidat
více oddělovačů. Každý lze dočasně skrýt zaškrtávátkem bez ztráty jeho pozice.
Změny platí po uložení a ukládají se na serveru.

Vypnutím ikony sekce v nastavení zavřete i její sekci v panelu. Po opětovném
zapnutí ikony sekci otevřete kliknutím na ni. Vytvoření složky, přidání databáze
ani klonování nemění rozložení panelu. S ikonou Průzkumníku souborů se skrývá i
zkratka u názvu projektu. Kliknutím na název **SQLDB Explorer** se vrátíte do
průzkumníku.

Tečka u kulaté ikony s písmenem L ukazuje dostupnost serveru SQLDB. Při úspěšném
spojení má barvu motivu, při výpadku je červená a před prvním výsledkem šedá.
Kontrola probíhá každých 30 sekund na viditelné stránce, při návratu na stránku
i po kliknutí na ikonu. Dostupnost cílové databáze se ověřuje zvlášť. V
samostatném okně PWA se tlačítko instalace nezobrazuje.

Tlačítko **Instalovat aplikaci** spustí instalační výzvu prohlížeče, pokud ji
prohlížeč poskytl. Jinak zobrazí samostatný dialog s postupem instalace.

Pět ikon v levé liště ovládá viditelnost sekcí Připojení, Průzkumník databáze,
Projekty, Průzkumník souborů a File Explorer 2. Otevření souborů u názvu
projektu zobrazí a rozbalí sekci pro zvolený projekt. Zvýrazněné ikony označují
zobrazené sekce. Volba se ukládá v prohlížeči. Šipka v záhlaví sbalí jen obsah
sekce. Ikona maximalizace rozbalí vybranou sekci a sbalí ostatní. Dalším
kliknutím obnovíte předchozí rozložení.

## Jazyk a vzhled

Ozubené kolečko dole v levé liště otevře **Nastavení**. Mezi sekcemi můžete
přecházet bez ukládání. **Uložit změny** potvrdí všechny úpravy najednou a zavře
okno. **Zrušit**, křížek nebo Escape zahodí všechny rozpracované změny. Náhledy
v nastavení nemění otevřené editory ani tabulky.

Přepínače v částech **Obecné**, **DB Explorer** a **SQL editor** se ukládají do
`app_settings` v `data/sqldb.sqlite`. Všechna okna SQLDB na stejném serveru
načítají tyto volby při spuštění. Ukládá se i ukázková volba v části **Obecné**.

V části **SQL editor** můžete vypnout **Zobrazovat čísla řádků** pro všechny SQL
záložky. Výchozí stav je zapnuto. Barevné značky výsledků příkazů zůstanou
viditelné i při skrytém číslování.

V části **Zobrazení** vyberte zelený, modrý nebo švestkový motiv ve světlé či
tmavé variantě nebo vlastní motiv. Tlačítkem **Nová varianta** získáte
pojmenovatelnou kopii aktuálního náhledu. Můžete upravit barvy, písma, velikosti
a řádkování SQL. Hledání prochází všechny skupiny. Barvy lze zadat i jako
`#RRGGBB` nebo `#RRGGBBAA` s průhledností. Šipka u hodnoty obnoví její výchozí
stav. **Obnovit výchozí** vrátí všechny vlastnosti podle zvoleného základního
motivu. Změny potvrďte volbou **Uložit změny**. Server zapisuje motivy do
tabulky `display_themes` ve stejné SQLite databázi. Vestavěné motivy lze
upravit, smazat lze jen vlastní varianty.

V nabídce **Zobrazení → Písmo a řádkování** se řez písma rozhraní a kódu SQL
volí samostatně. Můžete vybrat normální nebo tučné písmo, kurzívu či tučnou
kurzívu. Paleta syntaxe může ke zvolenému řezu SQL přidat tučné písmo nebo
kurzívu pro jednotlivé části kódu.

Bez uložené volby se aplikace otevře v angličtině. V horní liště otevřete
klepnutím na glóbus nabídku jazyků, na paletu nabídku zvýraznění SQL a na slunce
nebo měsíc nabídku motivů aplikace. Volba jazyka a motivu platí pro tento
prohlížeč (`sqldb-locale`, `sqldb-theme-id`, `sqldb-theme`). Kopie motivů v
`sqldb-theme-cache` umožňuje přepínání i offline.

V části **SQL editor → Zvýraznění syntaxe SQL** lze upravit světlou a tmavou
paletu i **SQL Navigator**. U každé kategorie textu lze zvolit barvu, tučné
písmo a kurzívu. **Nová varianta** vytvoří vlastní paletu. V horní liště ji
vyberete nezávisle na motivu. Při prvním spuštění nebo po přechodu z volby
**Podle režimu** se vybere paleta podle aktuálního motivu. Pozdější změny motivu
výběr palety nezmění. Palety se ukládají do SQLite tabulky `syntax_palettes`. V
prohlížeči zůstává výběr `sqldb-syntax-theme` a kopie palet pro offline použití
`sqldb-syntax-cache`.

Pozadí editoru, aktivního řádku, výběru a zdrojového kódu se nastavuje pouze v
části **Zobrazení**. SQLDB upraví málo kontrastní odstíny při vykreslení pro
konkrétní pozadí. Uložené barvy palety zůstávají stejné.

V části **Tabulkové zobrazení** nastavíte odsazení buněk, výšku záhlaví,
velikost a řez písma, řádkování, mřížku a střídání barev řádků. U výsledků
dotazů lze omezit šířku buňky a zarovnat čísla vpravo. Nastavení si ověřte v
náhledu a potvrďte tlačítkem **Uložit změny**. Volby se ukládají v SQLite do
`app_settings` pod klíčem `grid`. Obnova výchozích hodnot vrátí původní
rozložení jednotlivých tabulek.

Výsledky mohou zobrazit NULL jako prázdnou buňku. U DATE lze zvolit formát s
časem, bez času nebo původní hodnotu. BLOB a CLOB mají výchozí náhled 100 znaků.
Po vypnutí náhledu otevřete obsah kliknutím na tři tečky nebo dvojklikem na
buňku. Binární data jsou v hexadecimálním tvaru. Náhled nemění exportovaná data
ani množství dat načtených z databáze.

Texty aplikace jsou v samostatných souborech **`shared/locales/cs.json`** a
**`shared/locales/en.json`** se shodnými klíči. Překlady podporují parametry
jako `{name}` a `{count}`. Společná logika je v `shared/i18n.js`, předvolby
rozhraní v `client/preferences.js` a palety v `shared/theme-colors.json`.
Aplikační hlášení z API se překládají při zobrazení; původní databázové chyby
zůstávají beze změny. Názvy uživatelských připojení, objektů, data a uložené SQL
se nepřekládají.

## Připojení databází

**SQLite** používá soubor na počítači, kde běží server SQLDB. Cestu zadejte
ručně nebo vyberte soubor v dialogu. Zelená fajfka označuje platnou databázi,
žlutá ikona chybějící soubor a červená neplatný formát. Pokud soubor při přidání
databáze chybí, SQLDB nabídne jeho vytvoření. Po odmítnutí můžete cestu opravit.
Volba **Vytvořit novou databázi SQLite** přeskočí potvrzení a umožní přes
**Vybrat složku** vytvořit cílový adresář. Existující soubor se nepřepíše. Při
vytvoření souboru vznikne i první přístup **SQLite**. Odebráním připojení ze
SQLDB se soubor z disku nesmaže. Průzkumník zobrazuje schéma `main` včetně
pohledů, indexů a triggerů.

**PostgreSQL:** server, port (výchozí 5432), databáze a uživatel. Volitelné SSL
ověřuje certifikát serveru. Pro vlastní certifikační autoritu nastavte při
spuštění standardní Node.js proměnnou `NODE_EXTRA_CA_CERTS`. Průzkumník
zobrazuje uživatelská schémata a také funkce, procedury, sekvence a
materializované pohledy. Definice tabulky je rekonstrukce sloupců a výchozích
hodnot, nikoliv kompletní migrační DDL; indexy a triggery se prohlížejí
samostatně.

**Oracle:** server, port (výchozí 1521), **service name**, uživatel. Výchozí
režim **Thin** nepotřebuje Oracle Client. Pro chybu **NJS-116** nebo databáze
vyžadující Oracle Client vyberte při úpravě připojení režim **Thick**. Zadejte
složku obsahující knihovny klienta (na Windows `oci.dll`), nebo nechte pole
prázdné pro systémové vyhledávání. Node.js a klient musí mít stejnou
architekturu. Pro plnou instalaci klienta nastavte také potřebné Oracle
prostředí; na Linuxu nakonfigurujte cestu ke knihovnám před spuštěním serveru.
Nastavení se ukládá pro každé připojení zvlášť, existující profily nadále
používají Thin. Změna nevyžaduje úpravu hesla nebo účtu v databázi a aplikace
při chybě přihlášení automaticky neopakuje pokus jiným režimem.

Pro připojení přes **tnsnames.ora** vyberte v nastavení databáze **Způsob
připojení Oracle → TNS alias**. Zadejte **Složku s tnsnames.ora** a klikněte na
**Načíst aliasy**; alias lze vybrat z návrhů nebo zadat ručně. Přijímá se také
cesta přímo k souboru `tnsnames.ora`. Jde o cestu na počítači, kde běží SQLDB
server, nikoli o nahrávání souboru z prohlížeče.

Pokud složku nevyplníte, použije se `TNS_ADMIN`. Není-li nastavený, aplikace
hledá `network/admin/tnsnames.ora` u zvoleného klienta: v adresáři Instant
Clienta, případně o úroveň nad `bin`, `lib` nebo `lib64` plného klienta. Při
systémovém vyhledávání knihoven lze použít také `ORACLE_HOME/network/admin`. Pro
jiné umístění zadejte složku výslovně. Bez nalezené složky lze alias zadáním
ručně předat standardnímu vyhledávání Oracle Clienta v režimu Thick.

V režimu Thick se nalezená konfigurace předává vybranému Oracle Clientovi při
inicializaci přes `configDir`. Thin dostává `configDir` při připojení. Alias se
předá jako celý `connectString`, bez doplňování serveru, portu, služby či TCPS;
tyto údaje zůstávají v jeho definici. Detaily popisuje [dokumentace Oracle Net
konfigurace][oracle-net-config]. Seznam aliasů načítá parser node-oracledb bez
přihlašování do databáze.

[oracle-net-config]:
  https://node-oracledb.readthedocs.io/en/v6.10.0/user_guide/initialization.html#using-optional-oracle-configuration-files

TNS nastavení je společné pro uživatele i proxy schémata databáze. Změna aliasu,
složky nebo klienta ukončí příslušná spojení a odstraní hesla uložená pro
původní cíl. Staré SQL záložky se nepřesměrují na nové připojení. Nastavení se
ukládá jako alias a cesta, obsah souboru se nekopíruje do katalogu SQLDB;
případná změna souboru se projeví při příštím načtení nebo připojení.

Volitelné zabezpečení Oracle používá **TCPS** a vyžaduje odpovídající TLS port a
konfiguraci důvěry databázového serveru. Není totožné s nativním síťovým
šifrováním Oracle přes TCP; to vyžaduje režim Thick. Průzkumník načítá všechny
typy objektů aktuálního schématu přes `ALL_OBJECTS` po stránkách bez původního
ořezání na 10 000 položek. Partitiony a další podobjekty nejsou samostatnými
položkami stromu. Základní kategorie včetně pohledů, triggerů, typů, těl typů a
synonym jsou viditelné i s nulovým počtem objektů; další kategorie se zobrazí
podle katalogu. Oracle kategorie jsou po připojení sbalené, aby seznam tabulek
nezakryl ostatní typy. DDL čte přes `DBMS_METADATA.GET_DDL`, při nedostatečných
oprávněních zkusí `ALL_SOURCE`. PL/SQL se posílá jako jeden blok. Režim pouze
pro čtení připouští SELECT; pro spuštění PL/SQL a zápisů ho v nastavení profilu
vypněte.

V horní části **Průzkumníku databáze** se každá připojená databáze nabízí
jednou. Výchozí je první připojená databáze. Dvojklikem na název uživatele v
panelu **Připojení** otevřete jeho SQL záložku i jeho databázi v průzkumníku.
Samotná změna databáze v rozbalovací nabídce nemění spojení SQL záložky. Po
odpojení posledního účtu vybrané databáze se vybere první zbývající.

Průzkumník zobrazuje přímo schémata s objekty ze všech připojených účtů včetně
proxy. Pokud je schémat více, jsou zpočátku sbalená. Stejný objekt se zobrazí
jen jednou. V projektu má přednost vybrané spojení, pokud přes něj byl objekt
nalezen, a potom další spojení projektu. Mimo projekt se použije první spojení,
přes které byl objekt nalezen. **Zobrazit data** otevře SQL záložku svázanou s
tímto spojením. Hledání a **Obnovit objekty** platí pro všechny účty vybrané
databáze.

Jedním kliknutím na název objekt vyberete. **Ctrl + kliknutí** přidá nebo
odebere objekt. **Shift + kliknutí** vybere rozsah viditelných objektů, **Ctrl +
Shift + kliknutí** rozsah přidá. **Ctrl+C** v průzkumníku zkopíruje názvy
viditelných vybraných objektů v pořadí stromu, každý na samostatný řádek bez
názvu schématu. **Esc** na objektu výběr zruší.

Detail otevřete dvojklikem na název, kliknutím na šipku vpravo nebo klávesou
Enter či šipkou doprava. Objekty se stavem `INVALID` poznáte podle červené ikony
přeškrtnuté křížkem. Ostatní objekty mají běžnou ikonu svého typu.

V Oracle jsou dostupné také tyto skupiny.

- **Databázové odkazy** obsahují viditelné odkazy schématu. V aktuálním schématu
  najdete i veřejné odkazy s předponou `PUBLIC.`. Detail ukazuje vlastnosti
  odkazu bez připojení ke vzdálené databázi.
- **Veřejná synonyma** ukazují přímé odkazy na místní objekty vybraného
  schématu. Hledat lze podle synonyma i podle názvu cílového objektu.
- **Koš** přihlášeného uživatele zobrazuje původní název. Typ a čas smazání
  uvidíte po najetí myší nebo v detailu. Každá verze má samostatný detail. Koš
  je pouze pro čtení.

V **Nastavení → DB Explorer** můžete vypnout oddělené zobrazení specifikací a
těl balíčků. Na společném řádku otevře dvojklik nebo šipka specifikaci, ikona
kódu otevře tělo. Červený křížek upozorní na chybu v kterékoli části.

Pod vyhledáváním jsou v Oracle dvě akce pro viditelné vybrané objekty jednoho
připojení s povoleným zápisem. Kladívko spustí kompilaci. U společného řádku se
kompiluje celý balíček. Ikona koše otevře potvrzení DROP. Odstranění specifikace
balíčku nebo typu odstraní i jeho tělo. Samostatně lze odstranit jen tělo. Pro
databázové odkazy a položky koše nejsou akce dostupné.

Před prvním DROP uloží server definice celé dávky do jednoho nového souboru
`backup/drop-*.sql` v pracovní složce SQLDB a ověří jeho obsah. Při chybě
exportu nebo zápisu neodstraní nic. Záloha obsahuje DDL vybraných objektů,
nezahrnuje data tabulek ani samostatné závislé objekty. Po chybě DROP se dávka
zastaví. Již provedené příkazy zůstanou v platnosti. Výsledek ukáže cestu k
záloze a stav jednotlivých objektů.

Ikona obnovení vedle počtu objektů načte z databáze jen vybranou kategorii
daného schématu. Například u tabulek se aktualizuje jejich seznam a počet.
Rozbalené větve a vyhledávací filtr zůstanou zachované.

V Oracle a PostgreSQL je na konci jediná složka **Ostatní schémata** (**Other
schemas**). Její rozbalení načte další dostupná schémata ze všech spojení a
vynechá schémata už zobrazená výše. Teprve rozbalení konkrétního schématu načte
jeho objekty. Oracle nabízí vlastníky objektů viditelných přes `ALL_OBJECTS`;
PostgreSQL nesystémová schémata s oprávněním `USAGE`. Objekty se zobrazují podle
stejných kategorií jako u aktuálního schématu. Vyhledávání filtruje již načtené
objekty. Seznamy se pamatují po dobu připojení; **Obnovit objekty** je vyprázdní
a složku opět sbalí. Dotazy zůstávají viditelné v SQL aktivitě. SQLite pracuje s
jedním databázovým souborem, proto tuto složku nenabízí.

## Režim připojení a potvrzování změn

V definici databáze můžete i během připojení zapnout **Výchozí hodnoty pro nové
uživatele**. Oba přepínače se předvyplní pouze při přidávání uživatele a před
uložením je můžete změnit. Stávající účty si zachovají své nastavení. Proxy
schémata přebírají nastavení účtu.

- **Pouze pro čtení** zakáže zápis a deaktivuje přepínač **Autocommit**.
- Při vypnutí obou přepínačů použijte v editoru ikony **Commit** pro potvrzení
  změn a **Rollback** pro jejich vrácení. Fungují i SQL příkazy `COMMIT;` a
  `ROLLBACK;`.
- **Autocommit** zapne automatické potvrzování zápisů. U nových účtů v dialogu
  je vypnutý. Starší zapisovatelné profily i starší klienti vytvářející profil
  přes `POST /api/connections` bez volby `autoCommit` si zachovávají automatické
  potvrzování.

Každé SQL okno přebírá výchozí režim z účtu. Volba **Autocommit** vedle
**Zastavit při chybě** platí jen pro toto okno do odpojení. Zapnout ji lze až po
dokončení otevřené transakce. Při zapnutém automatickém potvrzování jsou ikony
**Commit** a **Rollback** neaktivní.

Při prvním příkazu každého zapisovatelného okna otevře SQLDB samostatnou
databázovou relaci. Průzkumník a další nástroje používají původní relaci. Proces
připojení proto po dobu připojení drží heslo zapisovatelného účtu v paměti. Při
zavření okna se jeho nepotvrzené změny vrátí zpět. Odpojení účtu, zrušení
běžícího dotazu nebo vypršení spojení ukončí relace všech jeho oken. Před
obnovením stránky dokončete otevřené transakce.

V ručním režimu PostgreSQL zahájí SQLDB transakci i pro uživatelský SELECT. Po
chybě může být nutný `ROLLBACK` nebo návrat k uloženému bodu. V SQLite běžný
SELECT sám o sobě nezahajuje trvalou transakci. V Oracle se uplatňují
[pravidla transakcí Oracle](https://node-oracledb.readthedocs.io/en/latest/user_guide/txn_management.html).
DDL může potvrdit i dřívější změny a uložená procedura může obsahovat vlastní
`COMMIT`. Před spuštěním utPLSQL dokončete otevřenou transakci.

Režim čtení využívá SQLite read-only otevření a `query_only`, PostgreSQL
read-only transakce a Oracle SELECT kontrolu s read-only transakcí. Pro skutečné
omezení oprávnění použijte také databázového uživatele s právem pouze SELECT.

## Oracle Server Output

V SQL editoru Oracle zapněte **Server Output** vedle přepínače **Zastavit při
chybě**. Za logem příkazů se otevře **DBMS Output**. Stav přepínače si pamatuje
každé okno zvlášť. Na spojení umožňujícím PL/SQL zkuste spustit pomocí
`Ctrl+Enter` následující blok.

```sql
BEGIN
  DBMS_OUTPUT.PUT_LINE('Ahoj z Oracle');
END;
```

SQLDB načítá řádky po dokončení každého příkazu na jeho vlastním spojení. Při
`F9` se řádky všech příkazů spojí. Další spuštění nahradí předchozí výstup.
Obsah lze kopírovat a vymazat. Do souboru editoru ani historie se výstup
neukládá. Zobrazí se nejvýše 20 000 řádků nebo 2 miliony znaků. Režim pouze pro
čtení stále dovoluje jen SELECT.

## Spouštění sady příkazů

Při `F9` se hranice příkazů určují podle středníků mimo řetězce, komentáře a
těla bloků. Oracle PL/SQL bloky oddělujte také `/` na samostatném řádku;
oddělovač se neposílá do databáze. Rozpoznávají se běžné vnořené PL/SQL bloky a
uložené procedury, funkce, balíčky a triggery, PostgreSQL dollar-quoted těla a
SQLite triggery `BEGIN … END`. SQL*Plus příkazy jako `SET`, `SPOOL` nebo
`@soubor` nejsou implementované.

Každý příkaz se posílá jednotlivě ve stejném připojení a zaznamená se do
historie. Editor ukazuje průběh a poslední úspěšný výsledek. Přepínač **Zastavit
při chybě** je ve výchozím stavu zapnutý. Když ho vypnete, sada pokračuje i po
chybě SQL. Každá záložka si nastavení pamatuje zvlášť. Při ztrátě spojení se
sada zastaví vždy. Předchozí zápisy už mohou být potvrzené.

Zelená tečka vedle čísla prvního řádku příkazu značí úspěch, červená chybu. Po
najetí na červenou tečku se zobrazí chybová zpráva. Pokud na jednom řádku začíná
více příkazů, má chyba přednost. Úprava textu značky vymaže.

Po dokončení nebo zastavení sady se kurzor přesune na konec posledního úspěšného
příkazu. Pokud žádný neuspěl, zůstane na původním místě. Pro spuštění celého
příkazu z libovolného jeho řádku použijte `F8`. Klávesa `F9` vždy začíná
aktuálním řádkem, pokud nepokračujete od bodu zastavení.

Kliknutím vlevo před číslem řádku přidáte červenou stopku. Dalším kliknutím ji
odeberete. Při spuštění přes F9 se sada zastaví před odesláním označeného
příkazu. U víceřádkového příkazu nebo bloku PL/SQL se zastaví před celým blokem.
Značka na prázdném řádku mezi příkazy zastaví následující příkaz. Dalším F9 bez
přesunu kurzoru pokračujete až k další stopce nebo na konec. Stopky patří k
otevřené kartě. F8 a Ctrl+Enter je ignorují.

## Network

Pod ikonou Historie SQL otevřete přehled dnešních volání API a událostí SQL
Activity (SSE). Vyberte řádek a přepínejte mezi požadavkem a odpovědí. Lze
filtrovat podle URL, metody a stavu nebo zobrazit jen chyby. Volba **Seskupit
podle** rozdělí výsledky podle metody nebo zobrazené URL včetně parametrů.
Každou skupinu lze rozbalit a sbalit.

Záložka **Hlavičky** ukazuje hlavičky požadavku nastavené aplikací a hlavičky
odpovědi dostupné v prohlížeči. Přihlašovací údaje a cookies se maskují. Starší
záznamy a jednotlivé události SSE nemají hlavičky.

Záznamy jsou pouze v IndexedDB daného prohlížeče. Při změně místního data nebo
při dalším otevření aplikace se starší záznamy odstraní. Ikona koše vymaže
síťovou historii nezávisle na historii SQL. Pole s hesly a identifikátory relací
se maskují. SQL, výsledky dotazů a obsah souborů mohou obsahovat další citlivé
údaje.

## Instalace PWA

PWA je aktivní v **produkčním sestavení** (`npm run build` a `npm start`). V
Chrome / Edge použijte instalaci v adresním řádku nebo tlačítko Instalovat
aplikaci. Na iOS použijte Sdílet → Přidat na plochu. Localhost splňuje podmínku
bezpečného kontextu pro service worker.

Instalovaná aplikace vyžaduje stále spuštěný Node.js server pro práci s
databázemi. Offline zůstává dostupné rozhraní a editace uložených dotazů. API,
databázové výsledky, profily ani historie se service workerem necachují. Nová
verze se aktivuje po zavření všech oken aplikace.

## Uložení a provoz

- `data/sqldb.sqlite`: profily, historie SQL a volby z dialogu Nastavení.
- `data/demo.sqlite`: samostatná ukázková databáze.
- **Nastavení → SQL editor → Výchozí složka pro SQL okna** umožňuje vybrat nebo
  vytvořit místní složku pro nová okna. Volba **Obnovit výchozí** vrátí ukládání
  do `data/worksheets` (případně `SQLDB_DATA_DIR/worksheets`).
- Prázdné okno ani samotné mezery nevytvářejí soubor nebo složky. Při prvním
  zápisu SQL vznikne například `data/worksheets/PROD/SCOTT/sqleditor_1.sql`. Bez
  připojení se soubor uloží přímo do výchozí složky. Projekt používá vlastní
  složku nebo podsložku pojmenovanou podle projektu jako základ pro stejnou
  strukturu databáze a účtu.
- U dříve otevřených projektových oken se při první úpravě uloží aktuální verze
  do složky projektu. Původní soubor zůstane na disku. Po přejmenování projektu
  nebo změně nastavení už přiřazené soubory zůstávají na svém místě. Úplnou
  cestu ukáže záložka po najetí myší. Vazbu souboru na složku si SQLDB pamatuje
  v tabulce `worksheet_locations` v SQLite.
- Pro `sqleditor_číslo.sql` vybírá SQLDB v každé cílové složce nejnižší volné
  číslo od 1. Zohlední i ostatní otevřená prázdná okna ve stejné skupině. V
  názvech složek nahradí mezery podtržítky. Oracle proxy používá
  `uživatel[schéma]`, SQLite název přístupu nebo `SQLite`.
- Záložka ukazuje název souboru bez přípony. Dvojklikem na její název
  přejmenujete okno i jeho soubor. Přípona `.sql` se doplní automaticky.
  Obsazený název nelze použít. Prázdné okno si nový název pamatuje i před prvním
  zápisem. Starší soubory si ponechají své původní názvy.
- Soubory `.sql` v UTF-8 zůstávají na disku i po zavření okna. Jejich obsah není
  šifrovaný. Do dotazů nevkládejte hesla.
- `sqldb-tabs` v prohlížeči drží vazby na soubory, připojení a projekty. Změny
  se zapisují po 650 ms nečinnosti, při nepřetržitém psaní každých 5 sekund a
  při přepnutí nebo zavření okna. Limit souboru je 4 miliony znaků. Po externí
  úpravě se konfliktní verze uloží zvlášť. Pro offline práci se používá kopie
  souboru v soukromém souborovém systému prohlížeče (OPFS). Při opuštění stránky
  nebo nedostupnosti serveru chrání neuložené změny dočasný záznam
  `sqldb-pending:…`, který po úspěšném zápisu zmizí. Původní záložky s SQL se
  při načtení převedou automaticky.
- `SQLDB_DATA_DIR`: volitelné umístění dat serveru.
- `PORT`: port serveru, výchozí 3001. Při změně portu ve vývoji upravte i proxy
  ve `vite.config.js`.

Jde o nástroj pro jednoho uživatele na lokálním počítači. Server naslouchá na
`127.0.0.1`, kontroluje Host a původ API požadavků. Nemá víceuživatelské
přihlášení. Profily, soubory SQLite, SQL historie i rozepsané dotazy mohou
obsahovat citlivá data; spravujte přístup ke složce `data/` a profilu prohlížeče
podle toho.

Každé připojení běží ve vlastním podprocesu. Připojení má limit navázání 20
sekund. V **Nastavení → Dotazy** lze zvlášť nastavit limit systémových a
uživatelských dotazů v sekundách. Oba mají výchozí hodnotu 30. Nula vypne
příslušný časový limit SQLDB. Nastavení se použije od dalšího požadavku i na
otevřeném spojení. Pro každou stránku katalogu začíná měření znovu. Spuštění
utPLSQL a hromadné akce nad objekty mají vlastní limit. Překročení limitu ukončí
celý podproces, včetně nativního SQLite výpočtu. Je povoleno nejvýše 12
současných připojení, nečinná se ukončí po 30 minutách. Přerušený zápis může být
již potvrzený; jeho stav je potřeba ověřit v databázi. Velikost dávky katalogu
Oracle se nastavuje v **Dotazech** v rozsahu 1 až 100 000 řádků. Výchozí hodnota
je 2 000. V **Nastavení → DB Explorer** lze vypnout automatické načítání po
připojení. V ručním režimu jsou vidět všechny povolené typy bez počtu. Ikona
obnovy u typu načte jen tento typ, ikona u schématu všechny jeho povolené typy.
Obnova průzkumníku načte všechna připojená schémata. Typy lze skrýt a
přeuspořádat přetažením nebo šipkami. Pořadí platí i pro jiná schémata. Ikony
ukazují, které databáze daný typ podporují. Porovnání schémat nezávisí na
viditelnosti v průzkumníku. PostgreSQL zpracuje proud výsledku s omezenou pamětí
a do prohlížeče vrátí jen nastavený počet řádků; pro omezení práce databáze
používejte také SQL LIMIT / FETCH.

## Okna v pracovním prostoru

1. V horním řádku vyberte projekt nebo **Bez projektu**. Připojení otevřené z
   levého panelu **Projekty** patří do příslušného projektu. Přes panel
   **Připojení** otevřete účet v části **Bez projektu**.
2. Ve druhém řádku vyberte konkrétní připojení. Uživatel a jeho proxy schémata
   mají samostatné záložky. Výběrem odpojeného účtu můžete psát SQL i před
   přihlášením.
3. Třetí řádek obsahuje SQL editory a detaily objektů daného spojení. Tlačítko
   **+** otevře další editor. Kliknutí na objekt v průzkumníku otevře jeho
   detail nebo vrátí do popředí již otevřený detail. Objekt dostupný pouze přes
   účet mimo projekt se otevře v části **Bez projektu**.

Přetažením záložky na jinou ve stejném řádku změníte jejich pořadí. Připojení
můžete seřadit v každém projektu jinak. Editor při přesunu zůstává svázaný s
původním připojením i transakcí. Prohlížeč si pamatuje pořadí projektů a
připojení v `sqldb-tab-order` a pořadí SQL oken v `sqldb-tabs`.

V každém řádku můžete po zaměření záložky použít šipky doleva a doprava. Při
přepínání se vrátíte k naposledy použitému oknu. Dva projekty se stejným účtem
sdílejí přihlášení a mají vlastní transakce, výsledky a detaily. Odpojení zavře
detaily daného účtu ve všech projektech. Po odebrání účtu z projektu nebo
smazání projektu najdete rozepsané SQL pod **Bez projektu**.

## Porovnání schémat a objektů (Compare)

Po připojení otevřete **Porovnání** vedle **Prohlížeče relací**. Z detailu
objektu se jeho název, typ a zdrojové schéma předvyplní. Vyberte zdroj a cíl
mezi aktivními spojeními stejného typu. Lze použít dvě schémata jednoho spojení
i různé databáze. SQLite používá schéma `main`.

V Oracle se pro obě strany předvyplní schéma přihlášeného uživatele. Pro proxy
připojení `xxx[itfs4_own]` je to `ITFS4_OWN`. Seznam dalších schémat se načte až
při rozbalení pole **Schéma** a sdílí se pro stejné připojení na obou stranách
porovnání.

SQLDB si v prohlížeči automaticky pamatuje způsob porovnání, vybrané typy
objektů, oba filtry názvů a zaškrtnuté volby včetně pravidel SQL a PL/SQL. Nová
záložka je převezme i po opětovném spuštění aplikace. Každý typ databáze má
vlastní nastavení. Spojení, schémata a výsledky se do těchto předvoleb
neukládají. Při otevření objektu z průzkumníku má přednost jeho typ.

- **Porovnat schémata** páruje dostupné objekty podle typu a přesného názvu. Pro
  omezení výběru slouží například vzory `ORD_*, SALES_?` a výjimky
  `*_BAK, TMP_*`. Vzory nerozlišují velikost písmen.
- **Porovnat objekty** umožní zadat dva názvy stejného typu, třeba dvě tabulky v
  jednom schématu. Název v definici se při porovnání zachová.
- **Pouze názvy a typy** kontroluje přítomnost. **Struktura sloupců** porovnává
  pořadí, názvy, typy, povinnost vyplnění, příslušnost k primárnímu klíči,
  výchozí hodnoty a volitelně komentáře.
- **Definice (DDL)** porovnává text dostupný v SQLDB. U Oracle se zdrojový kód
  čte z `ALL_SOURCE`, specifikace a těla balíčků jsou samostatně. Indexy a
  triggery zvolte jako samostatné typy. Při ignorování vlastního schématu se
  vynechají jeho kvalifikátory. Řetězce se zachovají.

U indexů Oracle je při porovnání DDL ve výchozím stavu zapnutá volba **Ignorovat
názvy indexů SYS\_… a porovnat jejich strukturu**. SQLDB ověří v katalogu, zda
název vytvořil Oracle. U takových indexů ve dvou schématech porovná tabulku,
typ, jedinečnost, viditelnost, rozdělení na oddíly, pořadí sloupců, výrazy a
směr řazení. Každý index spáruje nejvýše jednou. Oba názvy najdete v přehledu
shodných objektů. Index bez protějšku zůstane mezi rozdíly. Pro systémové indexy
se při zapnuté volbě nenabízí samostatný migrační skript. Vypnutím volby se
vrátíte k párování podle názvů. Při kontrole pouze názvů a typů se vždy použijí
skutečné názvy.

Při zahrnutí komentářů do DDL je první komentář k tabulce nebo pohledu.
Komentáře ke sloupcům SQLDB řadí podle názvu sloupce. Rozdílné pořadí komentářů
v katalogu tak neovlivní porovnání. Pořadí samotných sloupců v definici zůstává
zachované.

Při porovnání DDL tabulek Oracle SQLDB sjednotí pořadí samostatně uvedených
omezení `PRIMARY KEY`, `UNIQUE`, `FOREIGN KEY` a `CHECK` na obou stranách.
Pořadí sloupců v tabulce i ve složených klíčích se dál porovnává. Řazení se týká
jen porovnání a jeho detailu. Exportované DDL se nemění.

U definic Oracle, včetně PL/SQL, pohledů a omezení CHECK, se ve výchozím
nastavení ignorují mezery, zalomení, dvojité uvozovky kolem identifikátorů a
velikost písmen. Proto `PACKAGE "ISA_PK_COMMON"` a `PACKAGE isa_pk_common`
vyjdou shodně. Pokud používáte záměrně odlišné názvy jako `"Id"` a `"ID"`,
vypněte ignorování uvozovek nebo zapněte **Rozlišovat velikost písmen**. Hodnoty
v apostrofech a literály `q'[...]'` se vždy porovnávají přesně. Komentáře v kódu
můžete vynechat samostatně.

Volba **Ignorovat podmínky uložení** je při porovnání DDL v Oracle ve výchozím
nastavení zapnutá. SQLDB požádá Oracle o definice tabulek, indexů a
materializovaných pohledů bez fyzických atributů segmentů. U tabulek navíc
vynechá z porovnání a detailu rozdílů bloky `LOB (…) STORE AS …`, včetně
generovaných názvů `SYS_LOB…`. Typy sloupců jako `CLOB` a `BLOB` se dál
porovnávají. Pro kontrolu fyzického uložení volbu vypněte a porovnání zopakujte.

U tabulek Oracle je ve výchozím nastavení zapnutá volba **Ignorovat koncové NO
INMEMORY u tabulek**. Porovnání pak vyhodnotí `) NO INMEMORY;` a `);` jako
shodný závěr definice. Zapnuté `INMEMORY` se dál zobrazí jako rozdíl. Původní
DDL se nemění.

Po výběru **Sekvence** v režimu **Definice (DDL)** můžete zvlášť zapnout
porovnání aktuální hodnoty a `MINVALUE`. Obě volby jsou ve výchozím stavu
vypnuté. SQLDB čte `START WITH` z DDL Oracle a `last_value` z `pg_sequences` v
PostgreSQL. Při použití cache se hodnoty mohou lišit od posledního vydaného
čísla. PostgreSQL může vrátit i `null`. Počáteční hodnota `start_value` v
PostgreSQL se porovnává vždy. SQLDB nevolá `NEXTVAL`.

V Oracle je ve výchozím stavu zapnutý náhled **DROP a CREATE**. Vypnuté
parametry přebírá návrh z upravované sekvence. Po vypnutí této volby se pro
rozdílné sekvence navrhne `ALTER SEQUENCE`. Před případným ručním použitím
zkontrolujte aktuální čítač, platné meze, závislosti a oprávnění.

Volba **Formátovat před porovnáním** formátuje obě strany v prohlížeči a v
detailu zobrazí upravené rozložení. Pokud formátovač nedokáže zachovat všechny
části kódu, výsledek se označí jako **Nelze porovnat**. V takovém případě
porovnání zopakujte s vypnutým formátováním.

U Oracle lze specifikaci a tělo balíčku porovnat jako jeden objekt. Stačí vybrat
jeden z těchto typů a zapnout sloučení. Obě části se načtou, pokud existují, a
zobrazí se v jednom detailu pod názvem `PACKAGE`. Výchozí porovnání je
samostatné.

Výsledky lze seskupit podle typu objektu nebo výsledku. Volba **Výsledek + typ
objektu** rozdělí každý výsledek na podskupiny typů objektů. Volba **Typ
objektu + výsledek** seskupí objekty v opačném pořadí. Každou skupinu i
podskupinu lze samostatně sbalit nebo vybrat.

Zaškrtněte řádky nebo celé skupiny a použijte **Porovnat znovu (N)**. SQLDB
načte aktuální katalog, přepočítá jen vybrané objekty a ostatní výsledky
zachová. Výběr platí i při hledání a filtrování. Zaškrtávací políčko v záhlaví
vybere všechny výsledky včetně skrytých. Při výběru všech nebo žádného řádku se
zobrazí **Porovnat vše**.

Kliknutí na řádek otevře zdroj vlevo a cíl vpravo. Sytější podklad označuje
změněné znaky. Ikonou před šipkami zapnete zhuštěný pohled se třemi řádky
kontextu před a po každé změně. Šipky v záhlaví přecházejí mezi rozdíly. U
jednostranných objektů a kontroly názvů se definice načtou až při otevření
detailu. Každý účet vidí pouze objekty dostupné v katalogu. Pokud vidí objekt
bez přístupu k definici, porovnání jej označí jako **Nelze porovnat**. Během
porovnání lze přejít na jinou záložku. Zrušení zastaví načítání po aktuální
dávce. Porovnání nemění databáze a nečte řádky porovnávaných tabulek.

### Migrační skripty v detailu rozdílu

Obě definice se posouvají společně vodorovně i svisle. Pod nimi je vlevo skript
**Cíl → Zdroj**, který upravuje zdroj podle cíle, a vpravo **Zdroj → Cíl** pro
opačný směr. Každý skript můžete samostatně zkopírovat. Kliknutím na záhlaví
panel sbalíte. SQLDB příkazy nespouští.

- U tabulek se navrhují změny sloupců, komentářů a rozpoznaných omezení. Nový
  sloupec se přidává na konec. Případné přejmenování může vypadat jako přidání a
  odebrání dvou různých sloupců.
- U sekvencí, indexů a materializovaných pohledů závisí návrh na typu databáze a
  dostupném DDL. V SQLite se podporují i pohledy a triggery. U objektů s
  `CREATE OR REPLACE` se panel nezobrazuje.
- Skripty vycházejí z metadat v okamžiku porovnání. U složitějších změn,
  například odebrání nepojmenovaného omezení nebo změny typu v SQLite, panel
  upozorní na nutnost ruční úpravy. Pro vytvoření chybějící tabulky použijte
  režim **Definice (DDL)**.

Před použitím ověřte schéma, závislosti, oprávnění a případné dopady na data.
**Opačný skript neobnovuje smazaná data.**

## Jednotkové testy Oracle (utPLSQL)

Na řádku otevřených dokumentů vedle **Porovnání** otevřete **utPLSQL**. Zvolte
schéma s testy, poté celé schéma, balíček nebo konkrétní proceduru. Šipka u
balíčku rozbalí jeho testy. Vyhledávání filtruje seznam, rozsah běhu určuje
výběr zobrazený vedle tlačítka **Spustit testy**.

Volba **Pokrytí kódu** přidá ke stejnému běhu měření pokrytí. Jako **Schéma
kódu** lze vybrat i jiné schéma než to, ve kterém jsou testy. V přehledu
klikněte na stav pro filtrování testů a na řádek pro detail. V pokrytí klikněte
na objekt pro zobrazení aktuálního zdroje z ALL_SOURCE a značek ✓ a × z běhu.
Pokud zdroj není viditelný, zůstanou dostupná čísla řádků. Ikona stažení uloží
aktuální report jako JUnit XML nebo Sonar XML. Výsledky zůstanou v záložce do
dalšího běhu, obnovy seznamu nebo odpojení.

SQLDB očekává dostupné rozhraní utPLSQL 3 (podle verze 3.1.14), UT_RUNNER,
UT_JUNIT_REPORTER a pro pokrytí UT_COVERAGE_SONAR_REPORTER. Podporuje běžné
názvy identifikátorů bez uvozovek. Instalaci ani změny oprávnění v databázi
neprovádí. Testy spouštějte na testovacím prostředí. Na spojení jen pro čtení je
běh zakázán. Na konci běhu SQLDB provede ROLLBACK, který nevrátí změny již
potvrzené testem. Limit volání je 15 minut, velikost každého XML reportu je
omezena na 32 × 1024 × 1024 znaků.

Viz
[spuštění testů v utPLSQL](https://www.utplsql.org/utPLSQL/latest/userguide/running-unit-tests.html)
a
[pokrytí kódu](https://www.utplsql.org/utPLSQL/latest/userguide/coverage.html).

## Prohlížeč relací (Session Browser)

Po připojení klikněte vpravo vedle záložek editorů na **Prohlížeč relací**. Na
úzké obrazovce má tlačítko podobu pulzní křivky. Okno patří k vybranému projektu
a účtu. Odpojením účtu se zavře. Sledování neukončuje relace ani nemění jejich
nastavení.

V horní tabulce klikněte na řádek a dole vyberte detail. Záhlaví sloupců mění
řazení. Seznam lze prohledávat, omezit na aktivní relace a seskupit podle
programu, uživatele nebo u Oracle také podle schématu. Zvolte položku v nabídce
vedle **Seskupit podle** a zaškrtněte tuto volbu. Tažením předělu změníte výšku
detailu. Přehledy a detaily mají limit 5 000 řádků na dotaz. Pokud je odpověď
delší, zobrazí se upozornění. Filtry pracují nad načtenými řádky.

Ozubené kolečko za vyhledáváním otevře **Nastavení sloupců**. Zaškrtněte
viditelné sloupce a přesuňte je tažením nebo šipkami. Tlačítkem **Uložit**
uložíte rozložení v tomto prohlížeči zvlášť pro každý typ databáze a přehled.
První sloupec v seznamu relací slouží k označení více řádků. Zaškrtávátko v
záhlaví označí všechny filtrované relace včetně těch ve sbalených skupinách.
Kliknutím na počet označených relací výběr zrušíte. Výběr nemění otevřený detail
relace.

V přehledu relací Oracle otevře tlačítko **kill_session** okno s jedním řádkem
`exec db_kill_session(SID,SERIAL);` pro každou označenou relaci, včetně těch
skrytých filtrem. SQLDB dosadí skutečné hodnoty `SID` a `SERIAL#`. Příkazy
můžete zkopírovat jednotlivě nebo všechny tlačítkem **Kopírovat**. Tlačítko
**OK** okno zavře. SQLDB žádný z těchto příkazů nespouští.

U aktuálního i posledního příkazu upraví volba **Formátovat SQL** odsazení a
zalomení řádků v náhledu. Volba platí pro všechny relace a záložky prohlížeče
relací. Ukládá se v tomto prohlížeči. Odškrtnutím obnovíte původní text.
**Kopírovat** zkopíruje právě zobrazenou verzi. Formátování probíhá v prohlížeči
a příkaz se při něm nespouští.

**Skrýt interní procesy Oracle** ponechá jen relace typu `USER` s uživatelským
jménem. Skryje účty `SYS`, `SYSTEM` a účty označené v `ALL_USERS` příznakem
`ORACLE_MAINTAINED = 'Y'`. U verzí před 12.1.0.2 nebo při chybějícím údaji
použije seznam známých systémových účtů. Název programu ani aktuální schéma
filtr neovlivní. Úlohy spuštěné pod běžnými uživateli zůstanou viditelné.

U filtru **Jen připojené** zvolte v Oracle schémata (`SCHEMANAME`) nebo
uživatele (`USERNAME`). V PostgreSQL se porovnává přihlášená role. Filtr vychází
z účtů připojených ke stejné databázi v tomto okně SQLDB. Proxy spojení přidává
cílové schéma.

Kliknutím na **SQL ID** zobrazíte statistiky Oracle pro aktuální instanci. Z
`V$SQLAREA` se načte text, počet spuštění, celkový a průměrný databázový čas,
CPU, řádky a čtení za kurzory v paměti. Časy paralelních procesů se sčítají.

- **Oracle** používá `V$SESSION` v aktuální instanci. Záložka **Plán provedení**
  načte při otevření z `V$SQL_PLAN` plán aktuálního kurzoru vybrané relace.
  Ukazuje SQL_ID, číslo kurzoru, hash plánu, strom operací, odhady a podmínky.
  Pokud se mezitím dotaz změnil, uvidíte plán právě běžícího příkazu. Pro
  neaktivní relaci nebo blok PL/SQL nemusí být plán k dispozici. SQLDB sledovaný
  příkaz nespouští. Zámky, UNDO a čekání mají samostatné přehledy. Detail
  ověřuje `SID` i `SERIAL#`. Aktivní a předchozí SQL pochází z `V$SQL`, pokud je
  tam příkaz stále dostupný. Další záložky čtou podle potřeby `V$PROCESS`,
  `V$SESS_IO`, `V$OPEN_CURSOR`, `V$ACCESS`, `V$LOCK`, `V$TRANSACTION`,
  `V$SESSION_LONGOPS`, `V$SESSTAT` a `V$STATNAME`. Nejsou-li dané pohledy účtu
  přístupné, zobrazí se chyba u příslušného přehledu nebo detailu.
- **PostgreSQL** používá `pg_stat_activity`, `pg_locks` a `pg_blocking_pids`.
  Detail rozlišuje procesy podle PID a času spuštění. Dostupnost údajů o jiných
  uživatelích závisí na oprávněních přihlášeného účtu.
- **SQLite** zobrazuje pouze spojení v tomto okně SQLDB se stejnou cestou k
  souboru, jejich poslední uživatelský dotaz a připojené soubory.

Obnovení spustíte ručně nebo zapnutím volby **Automaticky obnovovat**. Interval
lze nastavit od 5 do 3 600 sekund, výchozí je 120 sekund. Pravidelné dotazy se
spouštějí pouze ve viditelné záložce s volným spojením. Vypnutím **Načítat
detail** omezíte obnovu na horní přehled. Systémové dotazy jsou vidět ve spodní
aktivitě SQL.

## Více databází současně

Dvojklikem na další uložené připojení otevřete další databázi, aniž se předchozí
odpojí. Zelená tečka označuje všechna živá připojení. Opětovný výběr stejného
profilu použije jeho existující spojení. Celkový limit serveru je 12 spojení.

Každá SQL záložka je pevně svázaná s jedním profilem a jeho databázovým cílem.
Jméno připojení je uvedeno ve druhém řádku, pod záložkami je také adresa
databáze a stav spojení. Přepnutí SQL záložky přepne zobrazenou aktivitu. V
projektu se pro připojený účet vybere jeho databáze i v průzkumníku. Výsledky,
chyby a běžící dotazy zůstávají u příslušné záložky.

Ikona zástrčky na řádku odpojené databáze připojí postupně všechny její
uživatele i proxy schémata. SQLDB si vyžádá chybějící heslo jednou pro daného
uživatele a jeho proxy. Zrušení výzvy zastaví další připojování. Již otevřená
spojení zůstanou aktivní. Hromadné připojení zachová aktuální SQL záložku. Po
dokončení se zobrazí počet připojených účtů.

Jakmile je připojený alespoň jeden účet, ikona na řádku databáze umožní odpojit
všechna její spojení v tomto okně SQLDB. Ikona u konkrétního uživatele nebo
proxy schématu připojí či odpojí jen tento účet. V Připojeních i Projektech
zůstane při kliknutí na ikonu otevřená aktuální SQL záložka. Dvojklikem na jméno
účtu otevřete jeho SQL editor. Záložky s rozepsaným SQL zůstanou při odpojení
otevřené. Ikona tužky otevře nastavení přímo z průzkumníku.

Při ručním odpojení účtu nebo celé databáze SQLDB vypíše okna s otevřenými
transakcemi. **Commit** potvrdí změny, **Rollback** je vrátí a **Zrušit**
ponechá spojení i transakce otevřené. Každé okno má vlastní transakci. Při chybě
se zpracování zastaví před odpojením. Změny potvrzené v předchozích oknech
zůstávají potvrzené.

V různých databázích mohou běžet dotazy současně. V rámci jednoho spojení
probíhá vždy jedna běžná operace. Před odpojením počkejte na její dokončení.
**Zastavit dotaz** v Oracle a PostgreSQL požádá o přerušení aktuálního příkazu a
zastaví pokračování skriptu F9. PostgreSQL k přerušení potřebuje další krátké
spojení pod stejným účtem. Po chybě v transakci může být nutný Rollback. U
SQLite synchronní ovladač umožňuje pouze nouzovou volbu **Ukončit připojení**.
Ta u všech databází ukončí spojení pro všechna jeho okna. Stav případného zápisu
ověřte v databázi.

Globální **Zkusit znovu** opakuje jen konkrétní neúspěšné načtení nebo připojení
k původnímu cíli. SQL ani změny dat se automaticky neopakují.

Křížek u projektu nebo připojení zavře jeho okna, ale nesmaže profil ani
neodpojí databázi. Záložku znovu otevřete z levého panelu. Poslední okno editoru
lze také zavřít. SQL se ukládá do souborů, vazby do prohlížeče. Výsledky a
identifikátory živých spojení se neukládají. Po obnovení aplikace zůstávají
záložky svázané se stejnou databází a lze je znovu připojit; ukázková databáze
se připojí automaticky. Při zavření nebo obnovení aplikace se prohlížeč pokusí
ukončit její spojení. Záložky ze starší verze bez vazby vyžadují výslovný výběr
připojení.

V **Nastavení → SQL editor** můžete zapnout **Při spuštění SQL se automaticky
připojit**. Editor pak bez potvrzení obnoví spojení přiřazené k záložce a po
úspěšném přihlášení spustí SQL. Je-li potřeba heslo, vyžádá si ho. Záložka bez
přiřazené databáze vždy nabídne výběr spojení.

Ve výchozím nastavení se editor v odpojené záložce zeptá, zda se má připojit a
spustit SQL. Výchozí volbou je **Ano**. Šipkami vlevo a vpravo přepnete odpověď
a klávesou Enter ji potvrdíte. Volba **Ne** nebo Esc zachová původní stav. Po
volbě **Ano** se případně zobrazí výzva k zadání hesla. Po úspěšném připojení se
provede původní výběr, příkaz pod kurzorem (`F8`) nebo sada od aktuálního řádku
(`F9`). U záložky bez přiřazené databáze nejprve vyberte spojení v potvrzovacím
okně.

Změna adresy, databáze či uživatele uloženého profilu nepřesměruje staré SQL
záložky. Pro změněný databázový cíl otevřete novou záložku výběrem profilu.

## Formátování zdrojového kódu

Maximální délka řádku zdrojového kódu je **80 znaků**. Pravidlo platí pro
JavaScript, Vue, CSS, HTML i PowerShell, včetně testů a vývojových skriptů.
Odsazení jsou dvě mezery, v PowerShellu čtyři. Konfigurace je uložena v
`.prettierrc.json`, `.editorconfig` a `AGENTS.md`.

```sh
npm run format
npm run format:check
npm run lint:lines
```

`format` přeformátuje podporované soubory pomocí Prettieru. Jeho `printWidth`
není pevný limit, proto `format:check` spouští i samostatnou kontrolu délky
řádků. Ta vypíše soubor, číslo řádku a délku a při překročení vrátí chybu.
Stejná kontrola je součástí `npm run check`.

SQL, řetězce a regulární výrazy se rozdělují na čitelné části se zachováním
výsledné hodnoty. Datové JSON soubory s překlady, manifesty a lockfile mohou
obsahovat nedělitelné řetězce přes 80 znaků; jejich obsah se kvůli šířce nemění.
Vygenerované soubory, závislosti a lokální data jsou vyloučeny. PowerShell
Prettier nepodporuje, jeho délku řádků kontroluje `lint:lines`.

VS Code má v `.vscode/` nastavené vodítko na 80. sloupci a formátování při
uložení. Použijte doporučené rozšíření **Prettier**; pro Vue je doporučený také
**Vue - Official**.

## Ověření

```sh
npm test
npm run check
npm run build
npm run test:e2e
```

Integrační testy používají dočasnou SQLite databázi: profily bez hesel, skutečné
dotazy, metadata, read-only zápisy, DDL/DML, triggery, logování, limity, velká
celá čísla, CSV, blokování cizího původu a ukončení nekonečného nativního
dotazu.

Prohlížečové testy používají instalovaný Microsoft Edge, spouštějí vlastní
produkční server na portu 3011 a data oddělují do `data/browser-tests`. Na jiném
systému upravte `channel` v `playwright.config.js` nebo nainstalujte Chromium
pomocí `npx playwright install chromium` a použijte jeho výchozí kanál. Testy
ověřují SQL, tabulku, filtr, CSV, průzkumník, formulář připojení, historii, PWA
manifest, offline editor i mobilní rozložení.

Oracle a PostgreSQL adaptéry jsou implementované, ale živé připojení k těmto
systémům vyžaduje vlastní server a přihlašovací údaje; automatické integrační
testy zde běží nad SQLite.
