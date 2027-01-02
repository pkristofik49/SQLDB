# Ukládání dat v aplikaci SQLDB

**K záloze rozpracovaných dotazů nestačí soubor `sqldb.sqlite`.** SQLDB ukládá
text SQL oken do souborů `.sql` na počítači serveru. Prohlížeč si pamatuje,
která okna má otevřít a ke kterým projektům a připojením patří.

Stav k 1. 1. 2027 · SQLDB 1.155 (9b869eb + lokální změny).

| Co hledáte                                           | Kde to najdete                                                                   |
| ---------------------------------------------------- | -------------------------------------------------------------------------------- |
| Text uloženého dotazu                                | V souboru `.sql`. Úplnou cestu zobrazíte najetím na záložku SQL okna.            |
| Seznam otevřených SQL oken a rozložení panelů        | V `localStorage` prohlížeče.                                                     |
| Profily, projekty, globální nastavení a historii SQL | V interní databázi `sqldb.sqlite`.                                               |
| Uložená hesla                                        | V šifrované podobě v `sqldb.sqlite`. K obnovení potřebujete i `credentials.key`. |
| Dnešní síťovou komunikaci                            | V přehledu Network ve stejném profilu prohlížeče.                                |
| DDL před odstraněním objektů Oracle                  | V souboru `backup/drop-*.sql` v pracovní složce serveru.                         |

## SQL okna a soubory

### Kam se dotaz uloží

Výchozí složku pro nová okna změníte v **Nastavení → SQL editor → Výchozí složka
pro SQL okna**. Volba **Obnovit výchozí** vrátí ukládání do podsložky
`worksheets` v datové složce serveru.

| SQL okno                      | Umístění nového souboru při výchozím nastavení                                 |
| ----------------------------- | ------------------------------------------------------------------------------ |
| Bez projektu                  | `data/worksheets/`                                                             |
| V projektu bez vlastní složky | Podsložka podle názvu projektu, například `data/worksheets/Měsíční uzávěrka/`. |
| V projektu s vlastní složkou  | Přímo ve složce projektu. Ta se může lišit od složky klonu Git.                |

Pod uvedenou základní složkou vzniká při prvním neprázdném zápisu cesta
`databáze/uživatel/sqleditor_číslo.sql`. Pro Oracle proxy je uživatelská složka
`uživatel[schéma]`. Mezery v názvech složek se nahrazují podtržítky. Nepřiřazené
okno ukládá soubor přímo do kořene výchozí složky. V každé složce se samostatně
vybírá nejnižší volné číslo od 1. V úvahu se berou také ostatní otevřená
neuložená okna stejného připojení a projektu.

Dvojklikem na záložku přejmenujete okno a existující soubor. Příponu `.sql`
SQLDB doplní samo. Název zvolený před prvním zápisem se uchová v prohlížeči.
Ručně zadaný název nesmí být obsazený. Každé nové okno má vlastní identifikátor,
takže stejný název souboru v různých složkách nevede k záměně obsahu.

**Zavřením SQL okna se soubor nesmaže.** Změna výchozí složky ani přejmenování
projektu už přiřazené soubory nepřesune. U starších projektových oken bez vazby
na projektovou složku se při první úpravě uloží aktuální verze do cílové složky
projektu. Původní soubor zůstane na disku.

### Kdy se změny uloží

- Nové okno se ukládá až po zadání obsahu. Samotné mezery a prázdné řádky k
  vytvoření souboru nestačí. Další zápis se plánuje po 650 ms nečinnosti, při
  nepřetržitém psaní nejpozději po 5 sekundách. SQLDB se pokusí změny uložit
  také při přepnutí okna a opuštění stránky.
- Soubory jsou v UTF-8. Limit jednoho okna je 4 000 000 znaků. Při konfliktu s
  externí úpravou se SQLDB pokusí uložit rozepsanou verzi do dalšího souboru.
- Při selhání zápisu může poslední verze zůstat jen v prohlížeči. **Před
  vymazáním dat webu ověřte stav uložení každého důležitého okna.** Pokud zápis
  selhal, zkopírujte rozepsaný text do samostatného souboru.

Ukládání souboru řeší [klient](client/worksheet-files.js) a
[server](server/worksheet-files.js). Uložení textu SQL nepotvrzuje otevřenou
databázovou transakci.

## Co ukládá prohlížeč

Data patří ke konkrétnímu profilu prohlížeče a adrese aplikace včetně protokolu,
názvu hostitele a portu. Například `http://localhost:3001` a
`http://127.0.0.1:3001` mají oddělená úložiště, i když obě adresy vedou na
stejný server.

### Klíče v localStorage

| Klíč                                                  | Uložené údaje                                                                                                                                  |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `sqldb-tabs`                                          | Seznam otevřených SQL oken, soubory a jejich revize, vazby na projekty a připojení, volby Zastavit při chybě, Pouze pro čtení a Server Output. |
| `sqldb-current-tab`                                   | Index naposledy aktivního SQL okna.                                                                                                            |
| `sqldb-pending:…`                                     | Dočasná kopie SQL a revize souboru pro případ nedokončeného zápisu.                                                                            |
| `sqldb-tab-order`, `sqldb-closed-tabs`                | Pořadí a skryté záložky projektů a připojení.                                                                                                  |
| `sqldb-layout`                                        | Velikosti panelů, pořadí, viditelnost a sbalení sekcí, strom nebo seznam připojení a zobrazení kategorií a lokací.                             |
| `sqldb-locale`                                        | Jazyk rozhraní.                                                                                                                                |
| `sqldb-theme-id`, `sqldb-theme`, `sqldb-syntax-theme` | Vybraný motiv, základní režim a paleta zvýraznění SQL.                                                                                         |
| `sqldb-theme-cache`, `sqldb-syntax-cache`             | Místní kopie knihoven motivů a palet.                                                                                                          |
| `sqldb-definition-options…`                           | Volby DDL, u Oracle také podle připojení a typu objektu.                                                                                       |
| `sqldb-compare:…`                                     | Režim porovnání, typy objektů, filtry a pravidla podle databázového systému.                                                                   |
| `sqldb-columns-…`, `sqldb-format-session-sql`         | Sloupce Session Browseru a automatické formátování SQL.                                                                                        |
| `sqldb-expiry-…`                                      | Den, pro který uživatel potlačil upozornění na vypršení hesla Oracle.                                                                          |

Tři tečky označují proměnlivou část klíče. [Vazba SQL okna](client/workspace.js)
obsahuje také údaje o cíli, například hostitele, port, účet, proxy schéma, TNS
alias nebo cestu k SQLite. Heslo se do této vazby neukládá. U starších oken nebo
při potížích s místní zálohou může být v `sqldb-tabs` přímo text SQL.

Volba **Autocommit** změněná v editoru platí pro dané okno do odpojení nebo
obnovení stránky. Potom se znovu použije nastavení účtu. Volba **Pouze pro
čtení** se s oknem ukládá. Omezení účtu zůstává závazné.

### Obnova a práce offline

Při obnově okna má přednost neodeslaná verze ze `sqldb-pending:…`. Jinak se
klient pokusí načíst soubor ze serveru a při nedostupnosti použije místní kopii
ze soukromého souborového systému prohlížeče (OPFS), pokud existuje. Po úspěšném
uložení aktuálního textu dočasný záznam zmizí. V soukromém režimu nemusí být
OPFS dostupné.

Produkční PWA ukládá do mezipaměti soubory rozhraní. Offline lze upravovat
dostupné kopie SQL. Spouštění dotazů vyžaduje server. Service worker neukládá
odpovědi API do mezipaměti.

### Network

[Network](client/network-history.js) ukládá dnešní volání API a události SQL
Activity (SSE) do místní IndexedDB `sqldb-network`. Při nedostupnosti úložiště
zůstávají záznamy jen v paměti. Při změně místního data nebo při dalším otevření
aplikace se starší záznamy odstraní. Koš v Network vymaže síťové záznamy
nezávisle na historii SQL.

Záznamy mohou obsahovat hlavičky, těla požadavků a odpovědí, SQL, výsledky
dotazů i obsah souborů. SQLDB maskuje pole s hesly a identifikátory relací.
Citlivé hodnoty vložené přímo do SQL nebo výsledků mohou zůstat čitelné.

## Data na serveru

Výchozí datová složka je `data/` v pracovní složce serveru. V tomto projektu je
výchozí cesta k interní databázi `C:\Sluno\Projects\SQLDB\data\sqldb.sqlite`.
Jinou datovou složku lze zvolit při spuštění proměnnou `SQLDB_DATA_DIR`. Soubor
`demo.sqlite` obsahuje samostatnou ukázkovou databázi.

### Obsah interní SQLite databáze

| Tabulka                                                        | Uložené údaje                                                                                                                                         |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `databases`                                                    | Definice databází, cíle připojení, nastavení TNS, zařazení a volitelné výchozí hodnoty pro nové uživatele.                                            |
| `database_groups`, `database_categories`, `database_locations` | Složky připojení, kategorie a lokace databází.                                                                                                        |
| `connections`                                                  | Účty, proxy schémata, vazby na databáze, režim čtení a Autocommit.                                                                                    |
| `credentials`                                                  | Šifrovaná hesla účtů, u kterých bylo povoleno uložení.                                                                                                |
| `projects`, `project_connections`                              | Projekty, Jira, patch, přiřazené účty, adresa Git a cesty ke složce projektu, klonu a SSH klíči.                                                      |
| `worksheet_locations`                                          | Vazby souborů SQL na složky a projekty. U souborů ve výchozí složce bez projektu nemusí záznam existovat.                                             |
| `app_settings`                                                 | Uložené globální volby včetně nastavení editoru, limitů dotazů a DBMS_OUTPUT, DB Exploreru, lišt, výsledkové mřížky a vypnutých databázových systémů. |
| `display_themes`, `syntax_palettes`                            | Definice motivů rozhraní a barevných palet SQL.                                                                                                       |
| `history`                                                      | Posledních 500 záznamů historie SQL za všechna připojení dohromady.                                                                                   |
| `legacy_ids`                                                   | Převod původních identifikátorů při migraci starších dat.                                                                                             |

U voleb bez uložené hodnoty používá server
[výchozí nastavení](shared/settings-defaults.js). Vypnutí podpory cílových
databází SQLite neovlivní interní úložiště SQLDB.

### Hesla, klíče a soubory mimo databázi

[Úložiště hesel](server/credentials.js) používá AES-256-GCM. Při prvním uložení
hesla vznikne vedle databáze soubor `credentials.key`. Chraňte jej i zálohu
databáze. K obnovení hesel potřebujete odpovídající dvojici souborů.

Soukromý klíč SSH pro Git je samostatný soubor. SQLDB si v projektu ukládá jeho
cestu. Stejně tak je nutné samostatně zálohovat projektové soubory, místní změny
v repozitářích a cílové soubory SQLite.

Při odstranění objektů Oracle z DB Exploreru ukládá SQLDB
[zálohu DDL](server/oracle/object-actions.js) do `backup/drop-*.sql` vzhledem k
pracovní složce serveru. Změna `SQLDB_DATA_DIR` tuto složku nepřesune. DDL
obsahuje definice objektů. Pro obnovu řádků tabulek potřebujete zálohu dat
cílové databáze.

### Historie SQL a SQL Activity

**Historie SQL** v [interní databázi](server/store.js) přežije restart. Obsahuje
SQL, identifikaci připojení, čas, stav, dobu běhu, počet řádků nebo chybu.
Zahrnuje i neúspěšné pokusy a dotazy pro export. Výsledné řádky se do tabulky
`history` neukládají. Text SQL v historii i v souborech `.sql` je čitelný bez
šifrování.

**SQL Activity** obsahuje i interní dotazy, jednotlivá spuštění a hodnoty bind
proměnných. [Server](server/sessions.js) uchovává aktivitu v paměti po dobu
spojení a přibližně 30 minut po jeho ukončení. Nečinnou relaci bez probíhajícího
požadavku ukončí přibližně po 30 minutách. Restart serveru ukončí živá spojení a
smaže jejich aktivitu.

## Co se zachová po restartu

Přehled předpokládá stejnou datovou složku serveru a dostupné původní cesty k
souborům. U změny profilu nebo adresy jde o nový profil nebo adresu bez
vlastních uložených dat.

| Událost                                    | Profily, projekty, globální nastavení a historie SQL | Uložené soubory SQL | Seznam otevřených SQL oken a místní volby | Dnešní Network     |
| ------------------------------------------ | ---------------------------------------------------- | ------------------- | ----------------------------------------- | ------------------ |
| Obnovení stránky                           | Ano                                                  | Ano                 | Ano                                       | Ano                |
| Restart serveru nebo počítače              | Ano                                                  | Ano                 | Ano                                       | Ano, ve stejný den |
| Jiný prohlížeč, profil, hostitel nebo port | Ano                                                  | Ano                 | Ne                                        | Ne                 |
| Vymazání všech dat webu                    | Ano                                                  | Ano                 | Ne                                        | Ne                 |

Po změně adresy nebo profilu lze původní místní data znovu použít návratem k
původní adrese a profilu. Vymazání dat webu odstraní také offline kopie a dosud
neodeslané změny. Server ze samotných souborů seznam otevřených oken automaticky
nesestaví.

Po obnovení stránky se neobnovují výsledkové mřížky, načtená struktura databáze,
otevřené definice, výsledky porovnání, obsah DBMS_OUTPUT, výstupy utPLSQL ani
obsah Session Browseru. Případná kopie odpovědi v Network tyto pohledy neobnoví.

## Záloha a přenos na jiný počítač

1. **Dokončete práci v editorech.** Ověřte uložení posledních změn a
   poznamenejte si cesty k důležitým SQL oknům. Výsledky, které chcete zachovat,
   exportujte. Otevřené transakce vědomě potvrďte nebo vraťte zpět.
2. **Zastavte server SQLDB a zkopírujte datovou složku.** Zahrňte
   `sqldb.sqlite`, odpovídající `credentials.key`, pokud existuje, a složku
   `worksheets`. Původní kopii ponechte do ověření obnovy.
3. **Zahrňte soubory mimo datovou složku.** Zkontrolujte vlastní výchozí složku
   editorů, všechny dříve použité složky, projekty, klony Git, `backup/`,
   externí SQLite databáze, konfiguraci TNS a případné SSH klíče. Přístup k
   zálohám omezte stejně jako k původním datům.
4. **Obnovte cesty a spusťte SQLDB.** Pokud je to možné, zachovejte původní
   absolutní cesty. Na novém počítači ověřte datovou složku, připojení,
   dostupnost souborů a cestu zkušebního nového SQL okna. Změna výchozí složky
   neopraví vazby na dříve uložené soubory.
5. **Zkontrolujte pracovní plochu.** Nový profil prohlížeče má vlastní seznam
   oken a místní předvolby. Potřebné dotazy můžete znovu otevřít ze souborů nebo
   jejich text vložit do SQL okna se správným připojením.
