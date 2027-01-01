# SQLDB – uživatelské scénáře

Každý scénář popisuje jeden pracovní cíl. Stačí napsat vlastními slovy, odkud
začínám, co udělám a podle čeho poznám, že se mi to povedlo. Pokud záleží na
typu databáze nebo nastavení, uvedu je přímo v popisu.

Při ověřování zůstává původní popis zachovaný. Pod něj se doplní stav, datum a
způsob ověření. U každého data ověření uveď verzi testované aplikace SQLDB a
krátký hash commitu, pokud je dostupný. Pokud sestavení obsahuje změny mimo
commit, připiš „+ lokální změny“.

Při každé změně stavu aktualizuj také ikonu před číslem scénáře v nadpisu podle
řádku **Stav**. Číslo scénáře se nemění. Odkazy na [analýzu](analyza.md)
používají její vlastní číslování.

Po opravě ponech původní stav a přidej poznámku **Čeká na ověření uživatelem**.
Výsledky vlastních testů zapiš zvlášť. Na **SUPPORTED** přepni scénář až poté,
co uživatel opravu sám otestuje a výslovně potvrdí.

## Význam stavů

| Stav                 | Kdy ho použít                                       |
| -------------------- | --------------------------------------------------- |
| ✅ **SUPPORTED**     | Celý postup funguje podle očekávání.                |
| 🟡 **PARTIAL**       | Funguje jen část postupu nebo jen některé varianty. |
| ❌ **NOT SUPPORTED** | Aplikace požadovanou funkci nenabízí.               |
| 🐛 **BUG**           | Aplikace funkci nabízí, ale chová se chybně.        |
| ⏸️ **ON HOLD**       | Uživatel odložil opravu nebo implementaci.          |
| ⚪ **NOT TESTED**    | Scénář zatím čeká na ověření.                       |

U stavů **PARTIAL**, **NOT SUPPORTED**, **BUG** a **ON HOLD** se vždy doplní
krátké shrnutí **Co nefunguje**. Pokud existuje náhradní postup, uvede se
zvlášť.

Stav **ON HOLD** použij jen na výslovné rozhodnutí uživatele u scénáře, který
nefunguje vůbec nebo jen částečně. Zachovej výsledek posledního ověření a
případný důvod odložení. K opravě nebo implementaci se vrať až na pokyn
uživatele.

## Statistika scénářů

Počítají se pouze skutečné scénáře Sxxx. Při přidání nebo odebrání scénáře a při
změně stavu aktualizuj počty v tabulce.

| Stav                 |  Počet |
| -------------------- | -----: |
| ✅ **SUPPORTED**     |     16 |
| 🟡 **PARTIAL**       |      0 |
| ❌ **NOT SUPPORTED** |      0 |
| 🐛 **BUG**           |      0 |
| ⏸️ **ON HOLD**       |      0 |
| ⚪ **NOT TESTED**    |      0 |
| **Celkem**           | **16** |

## Demo Scénáře

### ✅ D001 – Zrušení odpojení s rozpracovanými změnami

V SQLite mám u jednoho účtu otevřená dvě SQL okna. V obou mám otevřenou
transakci. Kliknu na odpojení účtu. Chci vidět obě okna a mít možnost stisknout
Escape. Potom chci dál pracovat se stejným připojením a o obou transakcích
rozhodnout později.

**Stav** ✅ **SUPPORTED**

**Ověřeno 31. 12. 2026 · SQLDB 1.155 (9b869eb + lokální změny)** v Edge nad
testovací SQLite databází. Po stisknutí Escape zůstalo spojení aktivní a při
dalším pokusu o odpojení se znovu zobrazily obě transakce.

[Automatický test](tests/browser/session-safety.spec.js) · Analýza č. 1

### 🟡 D002 – Zastavení dlouhého dotazu bez odpojení

Pracuji s Oracle, PostgreSQL i SQLite. Když spustím příliš dlouhý dotaz, chci ho
zastavit a ve stejném SQL okně hned spustit jiný dotaz bez nového přihlášení.
Očekávám stejný postup u všech tří databází.

**Stav** 🟡 **PARTIAL**

**Co nefunguje** – U SQLite lze běžící dotaz zastavit pouze ukončením celého
připojení. Tím se odpojí i ostatní okna stejného účtu.

**Ověřeno 31. 12. 2026 · SQLDB 1.155 (9b869eb + lokální změny)** na lokálním
Oracle 26ai a PostgreSQL. Po přerušení šlo spustit další dotaz ve stejném
spojení. U SQLite bylo omezení ověřeno v kódu editoru a ovladače.

Analýza č. 2

### ❌ D003 – Vyhledání příkazu bez procházení nabídek

V SQL editoru chci stisknout Ctrl+Shift+P, napsat část názvu příkazu „Porovnání“
a klávesou Enter otevřít porovnání schémat. Nechci si pamatovat, ve které
nabídce nebo pod kterou ikonou příkaz najdu.

**Stav** ❌ **NOT SUPPORTED**

**Co nefunguje** – SQLDB nemá paletu příkazů s vyhledáváním podle názvu. Zkratka
Ctrl+Shift+P takovou nabídku v aplikaci neotevře.

**Náhradní postup** – V připojeném SQL okně kliknu na **Porovnání**.

**Ověřeno 31. 12. 2026 · SQLDB 1.155 (9b869eb + lokální změny)** kontrolou
příkazů a klávesových zkratek v kódu.

Analýza č. 15

### 🐛 D004 – Přesun do filtru výsledků klávesou /

V [ukázce výsledků](http://127.0.0.1:3001/demo#results) kliknu do buňky tabulky.
U filtru vidím zkratku `/`. Stisknu ji a začnu psát `Nov`. Očekávám, že kurzor
přejde do filtru a tabulka se zúží na odpovídající řádky.

**Stav** 🐛 **BUG**

**Co nefunguje** – Po stisknutí `/` se kurzor do filtru nepřesune, přestože
aplikace tuto zkratku u pole zobrazuje.

**Náhradní postup** – Kliknu přímo do filtru a napíšu `Nov`.

**Ověřeno 31. 12. 2026 · SQLDB 1.155 (9b869eb + lokální změny)** v Edge v
katalogu UI. Po ručním zadání textu se počet zobrazených řádků na stránce snížil
z 50 na 16.

Analýza č. 12

### ⚪ D005 – Návrat k rozpracovanému projektu po restartu

V jednom projektu si otevřu dvě SQL okna, každé pro jiné proxy schéma Oracle. Do
každého napíšu jiný dotaz, ale ani jeden nespustím. Zavřu aplikaci a restartuji
počítač. Po otevření projektu chci najít oba rozepsané dotazy u správných
schémat. Žádný z nich se nesmí automaticky spustit.

**Stav** ⚪ **NOT TESTED**

### ⏸️ D006 – Klonování databázového spojení

Při zakládání spojení pro druhé testovací prostředí chci zkopírovat existující
definici databáze. V kopii změním jen název a adresu serveru.

**Stav** ⏸️ **ON HOLD**

**Co nefunguje** – SQLDB nenabízí vytvoření kopie existující definice.

**Náhradní postup** – Přes **Nová databáze** zadám údaje ručně.

**Důvod odložení** – Nová prostředí zakládám jen párkrát ročně. Ruční zadání mi
zatím stačí.

## Šablona pro další scénář

Zkopíruj blok nad tento nadpis a použij další volné číslo.

```markdown
### ⚪ Sxxx – Krátký název

Pracuji s … Udělám … Očekávám, že …

**Stav** ⚪ **NOT TESTED**
```

## Scénáře

### ✅ S001 – Vytvoření db spojeni

Uživatel vytvoři db spojeni pro jednu ze tří podporovaných databazí (oracle,
postgress, sqllite). Dané db spojení může pojmenovat, toto spojení přiřadit do
kategorie a také zvolit lokalitu databáze.

**Stav** ✅ **SUPPORTED**

**Ověřeno 31. 12. 2026 · SQLDB 1.155 (9b869eb + lokální změny)** v Edge na
samostatném testovacím serveru SQLDB. Přes **Nová databáze** jsem pro Oracle,
PostgreSQL i SQLite vytvořil a uložil definici s vlastním názvem, kategorií
**DEV** a lokací **LOCAL**. Po obnovení stránky se u všech tří položek v panelu
Připojení zobrazil správný název ve tvaru `(DEV) název (LOCAL)`.

Scénář ověřuje vytvoření definice databáze. Přihlášení konkrétního uživatele je
samostatný krok.

### ✅ S002 – Smazání db spojeni

Uživatel může otevřít existující db (edit) a následně smazat. Aplikace se ho
zeptá na potvrzení. Pokud odpoví záporně nic se nezmaže, pokud odpoví kladně
databaze bude vymazána (včetně všech napojených uživatelů a schémat). Uživatel
může také databázi smazat kliknutím na ikonu kose na řádku s databází, chování
stejné jako požadavek na smazání z edit okna. V případě, že db je aktuálně
připojena, smazání nebude povoleno, uživatel bude vyzván nejdříve na ukončení
všech spojení.

**Stav** ✅ **SUPPORTED**

**Ověřeno 31. 12. 2026 · SQLDB 1.155 (9b869eb + lokální změny)** v Edge na
testovacím serveru. Koš ve stromu i tlačítko **Smazat** v editoru žádají
potvrzení. Zrušení ponechalo konfiguraci beze změny. Po potvrzení zmizela
definice SQLite s oběma účty a při samostatném testu definice Oracle s
uživatelem a dvěma proxy schématy. Aktivní spojení blokovalo smazání v obou
místech i přes API. SQLDB vyzvala k odpojení všech účtů. Mazání se týká pouze
konfigurace v SQLDB.

### ✅ S003 – Editace db spojení - základní údaje

Uživatel klikem na ikonu edit otevře edit okno s definicí dané databáze. Zde
může db přejmenovat, změnit kategorii, změnit lokalitu. Toto může udělat
kdykoli, tedy i v případě, že databáze je připojená. V případě zmeny názvu
databáze, promítne se tato změna i sql oknech pro danou databázi. V edit okně je
pole/drop down menu s volbou db systému, nicméně je disabled, toto pole u
vytvořené db již nelze změnit.

**Stav** ✅ **SUPPORTED**

**Ověřeno 31. 12. 2026 · SQLDB 1.155 (9b869eb + lokální změny)** v Edge se dvěma
aktivními účty SQLite. Po úpravě názvu, kategorie a lokace zůstala obě spojení
otevřená. Nový název se promítl do SQL okna i při přejmenování z jiné karty
prohlížeče. Následný dotaz proběhl bez nového přihlášení. Výběr databázového
systému zůstal zamčený.

### ✅ S004 – Klonování db spojení

Uživatel může vytvořit nové db spojení jako klon některého z existujících, musí
ale změnit název, není možné mít dvě db spojení se stejným názvem. Užvatel kduž
ovetře existující spojení, klikne na tlačítko klonovat (mezi test connection a
cancel), to způsobi, že se otevře dialog pro nové db spojení, do kterého se
zkopírují veškeré údaje, do názvu databáze se přídá (1), pokud takvý název už
existuje tak se číslo zvýší. Uživatel pak může libovolný údaj editovat a to
včetně typu databáze. Kdyz naklonuji databázove spojení, které obsahuje i
uživatele/proxy uživatelé, budou taky zkopírovány a to včetně hesel (pokud
uživatel nezměníl typ databáze, pokud ano uživatelé se nekopírují).

**Stav** ✅ **SUPPORTED**

**Upřesnění zadání** – Při změně serveru a zachování typu databáze rozhoduje
volba **Nastavení → Připojení → Při klonování kopírovat hesla i při změně cíle
připojení**. Ve výchozím stavu je vypnutá.

**Ověřeno 1. 1. 2027 · SQLDB 1.155 (9b869eb + lokální změny)** – V Edge na
samostatném testovacím serveru jsem třikrát naklonoval stejnou definici Oracle.
Tabulka zachycuje výchozí chování bez přenosu hesel na jiný server.

| Definice   | Změna oproti originálu      | Účty | Proxy schémata | Uložená hesla |
| ---------- | --------------------------- | ---: | -------------: | ------------: |
| `S004`     | Originál Oracle             |    1 |              2 |             1 |
| `S004 (1)` | Pouze název                 |    1 |              2 |             1 |
| `S004 (2)` | Jiný hostitel, stále Oracle |    1 |              2 |             0 |
| `S004 (3)` | Změna typu na PostgreSQL    |    0 |              0 |             0 |

**Potvrzeno uživatelem 1. 1. 2027 · SQLDB 1.155 (9b869eb + lokální změny)** –
Tlačítko **Klonovat** mezi **Test připojení** a **Zrušit** otevře nový formulář
s hodnotami z původního dialogu a prvním volným názvem s příponou `(1)`, `(2)`
atd. Při stejném cíli se přenesou i účty, proxy schémata a uložená hesla. Při
změně cíle se hesla přenesou jen se zapnutou volbou. Při změně typu databáze se
přenese jen definice. U SQLite se kopírují přístupy a cesta, nikoli obsah
souboru.

**Vlastní testy 1. 1. 2027 · SQLDB 1.155 (9b869eb + lokální změny)** – V Edge
jsem ověřil upozornění pro obě polohy přepínače, přenos uloženého hesla na jiný
server PostgreSQL po zapnutí volby a vynechání účtů při změně typu na Oracle.
Test úložiště ověřil obě polohy také pro Oracle se dvěma proxy schématy.

**Vlastní testy 1. 1. 2027 · SQLDB 1.155 (9b869eb + lokální změny)** – Po
rozšíření měl klon Oracle v Edge stejný počet účtů (1), proxy schémat (2) a
uložených hesel (1) jako originál.
[Testy úložiště](tests/connection-hierarchy.test.js) ověřily nezávislost klonu
po smazání originálu, přenos režimů účtu a zrušení celé operace při chybě čtení
hesla.

**Vlastní testy 1. 1. 2027 · SQLDB 1.155 (9b869eb + lokální změny)** –
[Test v Edge](tests/browser/database-clone.spec.js) ověřil přenos nastavení,
číslování, zrušení bez uložení a uložení klonu PostgreSQL jako Oracle. Formulář
i API kontrolují názvy bez ohledu na velikost písmen a mezery na okrajích. API
při kolizi při vytvoření i přejmenování vrací HTTP 409.

**Před zavedením klonování 1. 1. 2027 · SQLDB 1.155 (9b869eb + lokální změny)**
v Edge na samostatném testovacím serveru. V
[dialogu úprav](client/components/ConnectionModal.vue) za tlačítkem Test
připojení následovalo přímo Zrušit. V novém formuláři šel typ databáze změnit.
Dvakrát jsem uložil spojení PostgreSQL s názvem `S004`. API v obou případech
vrátilo HTTP 201 a v seznamu byly dvě různé definice.

**Ověřeno 31. 12. 2026 · SQLDB 1.155 (9b869eb + lokální změny)** v Edge a
kontrolou kódu. Formulář přijal stejný název pro Oracle, PostgreSQL i SQLite.
Testovací API přijalo také dvě stejnojmenné definice SQLite.

### ✅ S005 – Editace db spojení - technické údaje

Uživatel může kliknou na ikonu edit a otevře edit okno s danou databází.
Uživatel může měnit technické atributy spojení, jako host, port, service, name,
typ spojnei, tls, mode, typ spojení, cestu k souboru (pro sql lite) jen v
případě že je db odpojená. v případě že je připojená, budou tyto technické
atributy disabled. Pokud uživatel chce některých z technický atributů změnit,
musí nejprve odpojit všechny aktivní spojení. Základní udaje a technické údaje
jsou v edit okně jasně oddělené (pojmenované) sekce.

**Stav** ✅ **SUPPORTED**

**Ověřeno 31. 12. 2026 · SQLDB 1.155 (9b869eb + lokální změny)** v Edge a testy
serveru. Editor odděluje **Základní údaje** a **Technické údaje**. U SQLite byla
cesta k souboru zamčená i při připojení v jiné kartě. Po odpojení všech účtů šla
opět upravit. U Oracle a PostgreSQL jsem zamčení technických polí ověřil se
simulovaným připojením. Serverové testy ověřily odmítnutí změn technických údajů
u všech tří typů.

### ✅ S006 – Vytvoření sqllite databaze

Uživatel při vytváření db spojení pro sqllite databázi může zadat cestu k
neexistujícímu souboru. Při pokusu o uložení se aplikace zepta zda při
neexistujícím souboru si uživatel přeje databázi vytvořit (pokud zaškrtnul
vytvořeni db, bude vytvořena bez ptaní), pokud odpoví kladně, bude databáze
vytvořena a dialog se uzavře a uloží. V případě že odpoví záporně dialog se
nezavře a uživatel může pokračovat v zadávání/editaci. Např. opravě cesty k
souboru. Pro pole s cestou k sqllite souboru, existuje tlačítko pro výběr cesty
k sqllite souboru. Po tom co uživatel provede výběr souboru, aplikace ověří zda
se jedna o sqllite databázový soubor, v případě že ano, udělá zelenou fajfku
vedle pole se souborem. V případě že je vybrán neexistující soubor, bude vedle
žlutá indikace nenalezeno. v případě že soubor existuje, ale není to sqllite
databaze bude zde červená ikona stop a uživatel bude informován, že vybral
nekompatibilní soubor. Žádný existující soubor nebude nikdy přepsán.

**Stav** ✅ **SUPPORTED**

**Ověřeno 31. 12. 2026 · SQLDB 1.155 (9b869eb + lokální změny)** v Edge na
testovacím serveru. Výběr souboru rozlišil platnou databázi, textový soubor a
chybějící cestu. Odmítnutí vytvoření ponechalo dialog otevřený, potvrzení
vytvořilo soubor i přístup. Při výslovné volbě vytvoření se další dotaz
nezobrazil. Existující soubor zůstal beze změny.

### ✅ S007 – Vytvoření/editace defaultních hodnot pro připojení

Vytvářeci i editační okno pro db spojení bude obsahovat další sekci s
volitelnými defaultními atributy spojení, jako read only, auto commit. Uživatel
si zaškrtávatkem zvoli zda chce definovat defaultni hodnoty spojení, pokud ne,
atributy read only a auto commit budou disablovane. Pokud zvoli, že chce
defaultni hodnoty nastavit, budou tyto přepínače přístupné. Změna je možna jak
při připojené tak i nepřipojené databázi. Tyto defaultní hodnoty se použijí jen
při vytváření nových uživatelů, jako výchozí hodnoty, které uživatel může před
uložením změnit.

**Stav** ✅ **SUPPORTED**

**Ověřeno 31. 12. 2026 · SQLDB 1.155 (9b869eb + lokální změny)** v Edge a
serverovým testem. Nový uživatel převzal výchozí hodnoty a mohl je před uložením
změnit. Vypnutí výchozích hodnot zachovalo nastavení uloženého účtu. Server
přijal změnu i při aktivním spojení bez odpojení uživatelů.

### ✅ S008 – Testování spojení při vátváření a editaci db spojení

Dokud nevyplní povinné údaje při zadávání/editaci spojení, bude tlačítko test
connection disablováno. Test connection neznamená, že proběhne úplné přihlášení
do cílové db, ale jde spíše o ověření zda zadané údaje jsou vpořídku a daný
host(soubor u sql lite) je dostupný. Pokud daná databáze takový to PING
podporuje použije se tato metoda, pokud ne zkusí se na daném portu navázet tcp
spojeni. Pokud bude spojení, nebo ping úspěšné, bude tlačíto test connection
zelené, pokud se nepovede, bude červené a bude zobrazena chyba. U sqllite
databáze ověřuje tlačítko existenci soubor a zda je správného formátu.

**Stav** ✅ **SUPPORTED**

**Ověřeno 31. 12. 2026 · SQLDB 1.155 (9b869eb + lokální změny)** v Edge a
serverovými testy. Ověřil jsem povinná pole, barvy výsledků, chyby a kontrolu
souborů SQLite. TCP spojení fungovalo s místním PostgreSQL i Oracle 26ai, včetně
TNS aliasu. Nástroje `tnsping` a `pg_isready` nebyly v cestě serveru, proto jsem
jejich volání a zpracování výsledků ověřil simulací.

### ✅ S009 – Volba jazyka

Uživatel si může zvolik jazyk aplikace, aktuálně mezi angličtinou a češtinou
přes ikonu vravo nahoře. Volba jazyk je uložena v prohližeči, takže při příští
návštěvě uživatel vidí aplikaci ve svém zvoleném jazice a nemusí si přepínat
znovu. V případě, že je to nové okno/čistý přohlížeč, bude zvolený jazyk
angličtina.

**Stav** ✅ **SUPPORTED**

Uživatel opravu výchozího jazyka otestoval a potvrdil.

**Ověřeno 1. 1. 2027 · SQLDB 1.155 (9b869eb + lokální změny)** v Edge na
testovacím serveru. V čistém profilu se zobrazila angličtina. Po přepnutí přes
ikonu zeměkoule se čeština zachovala po obnovení stránky i v novém okně stejného
profilu.

### ✅ S010 – Volba tématu

Uživatel si může vybrat vizuální téma, je k dispozici několik svatlých a tmavých
témat. Volba uživatele je uložena v prohlížeči, takže při příští návštěvě
uživatel vidí aplikaci ve svém zvoleném tématu a nemusí si přepínat znovu. V
případě, že je to nové okno/čistý přohlížeč, bude zvolený první téma.

**Stav** ✅ **SUPPORTED**

**Ověřeno 1. 1. 2027 · SQLDB 1.155 (9b869eb + lokální změny)** v Edge na
testovacím serveru. Čistý profil použil první položku **Tmavý zelený motiv**.
Ověřil jsem světlou i tmavou variantu zeleného, modrého a švestkového motivu.
Světlý zelený motiv zůstal vybraný po obnovení stránky i v novém okně stejného
profilu.

### ✅ S011 – Volba zvýraznění syntaxe

Uživatel si může vybrat vizuální zvýraznění syntaxe, je k dispozici několik
variant. Volba uživatele je uložena v prohlížeči, takže při příští návštěvě
uživatel vidí aplikaci ve svém zvoleném zvýraznění syntaxe a nemusí si přepínat
znovu. V případě, že je to nové okno/čistý přohlížeč, bude zvolený první
zvýraznění syntaxe.

**Stav** ✅ **SUPPORTED**

**Ověřeno 1. 1. 2027 · SQLDB 1.155 (9b869eb + lokální změny)** v Edge na
testovacím serveru. Čistý profil použil první paletu **Výchozí tmavé**. Volba
**Výchozí světlé** se zachovala po obnovení stránky i v novém okně stejného
profilu. U palety **SQL Navigator** jsem ověřil i barvy SQL v editoru a
zachování volby po obnovení stránky.

### ✅ S012 – Práce s panelem

V levé části aplikace je zobrazen panel, který může obsahovat několik sekcí.
Panel je možné schovat ikonou v pravém horním rohu panelu. Po schování panelu,
zustane viditelná ikona pro jeho následné rozbalení. Akce sbaleni a rozbalení je
anymována. Aktuálně v panelu jsou čtyři sekce:

- Connections
- Database explorer
- Projects
- File explorer Jednotlivé sekce se zabírají je možné přesouvet mezi sebou, akce
  je animována. Každá sekce má svou hlavičku, kde je definová název sekce
  (vlevo) a ovládací ikony zarovnány napravo. Sekce může být "zbalena"
  příslušnou ikonou, nebo naopak "rozbalena". Mezi sekcemi je oddělovač, pomocí
  kterého uživatel může měnit velikost sekce. Pokud se obsah sekce nevleze do
  vymezeného prostoru, je zobrazen posuvník, platí jak pro horizontální tak
  vertikální rozměr. Šířku panelu si uživatel může měnit tažením za pravý okraj.
  Každá sekce panelu má v levé liště ikonu, kdy klikem na tuto ikonu se sekce v
  panelu objeví, nebo schová (ikona v liště indikuje zda je sekce aktivní nebo
  ne) Uživatel si tak může upravovat obsah a skrývat sekce v panelu které
  aktuálně nepotřebuje. V hlavičce sekce kromě ikony pro rozbaleni a sbaleni
  sekce, ikona pro maximalizaci dané sekce, po jejim kliknuti, se ostatni sekce
  sbali a celý prostor dostane k dispozici zvolená sekce.

**Stav** ✅ **SUPPORTED**

Uživatel opravy ovládání panelu otestoval a potvrdil.

**Ověřeno 1. 1. 2027 · SQLDB 1.155 (9b869eb + lokální změny)** v Edge na
testovacím serveru. Ověřil jsem samostatné skrytí všech tří sekcí, indikaci v
liště, uložení viditelnosti a přesun při skryté sekci. Maximalizace každé sekce
sbalila ostatní a druhé kliknutí obnovilo původní rozložení. Ověřil jsem také
změnu šířky panelu, oba oddělovače, sbalování a přesouvání sekcí. U dlouhých
testovacích řádků fungoval svislý i vodorovný posuv ve všech třech sekcích.

### ✅ S013 – Levá lišta

Levá lišta má tři části.

1. Pevná část, v horní části lišty je ikona aplikace SQLDB
2. Volitelná číst (pod ikonou aplikace), zobrazuje ikony jednotlivých sekcí pro
   levý panel, tyto sekce se dají klikem aktivovat, případně schovávat. Případně
   další ikony pro další okna/moduly. Nastavení jaké ikony jsou v této části si
   uživatel může nastavit v nastavení, kde je sekce nastavení lišty. Uživtel si
   bude moci zvolit jaké ikony a v jakem pořadí se v liště budou zobrazovat.
   Bude také možn zde zvolit i "oddělovač" Seznam dostupných ikon:

- Connections
- Database explorer
- Projects
- File explorer
- Network statistics
- SQL history

3. Pevná část, ve spodní části lišty, bude obsahovat:

- Ikonu pro nastavení
- Ikonu pro instalaci PWA aplikace (jen pokud je apliave v prohlížeči, pokud už
  je apliakace spuštěna přes PWA ikona zobrazena nebude)
- Ikona nápovědy
- Ikona propojení, indikuje zda je aktivní spojeni se server části aplikace
  Kulatá ikona s písmenem L má při dostupném serveru tečku v barvě motivu, při
  nedostupném serveru je tečka červená.

Ikony Connections, Database explorer, Projects a File explorer se chovají
stejně. Každá zobrazuje nebo skrývá vlastní sekci ve společném panelu. Každý
oddělovač lze samostatně skrýt a znovu zobrazit na původním místě. Po uložení
nastavení mohou v panelu zůstat jen sekce s ikonou v levé liště. V levé liště se
nezobrazují posuvníky.

**Stav** ✅ **SUPPORTED**

Uživatel úpravy levé lišty otestoval a potvrdil.

**Ověřeno 1. 1. 2027 · SQLDB 1.155 (9b869eb + lokální změny)** v Edge na
testovacím serveru. Ověřil jsem zrušení a uložení změn, přetažení ikon, šipky,
více oddělovačů, obnovu výchozích hodnot a zachování nastavení po obnovení
stránky. Simuloval jsem výpadek API a ověřil obnovení spojení. Skrytí instalace
jsem otestoval simulací samostatného režimu PWA. U všech čtyř sekcí jsem ověřil
přepínání viditelnosti a maximalizaci s návratem k původnímu rozložení. U
průzkumníku souborů jsem navíc ověřil přesun, změnu výšky a náhled souboru.
Ověřil jsem také skrytí, návrat a smazání oddělovače, zavření sekcí při vypnutí
ikon a načtení souborů při skryté sekci Projekty po obnovení stránky.

V Edge jsem ověřil samostatný dialog instalace bez otevření nápovědy. Předání
požadavku prohlížeči a dokončení instalace jsem ověřil simulací událostí PWA.

V Edge i Chrome jsem při šířkách okna 1280, 800 a 390 px změřil nulový vodorovný
přesah levé lišty.

### ✅ S014 – Název aplikace

Aplikace se plným jménem jmenuje "SQLDB Explorer", krátký název je "SQLDB". Plný
nýzev aplikace je zobrazen v hlavičce okna prohlížeče. Krátý název aplikace je
také zobrazen v pravém dolním rohu obrazovky, vedle něj je verze aplikace a
commit id. Když je panel aplikace otevřen, je plný název aplikace zobrazen v
hlavičce panelu, zarovnaný vlevo. Když je panel aplikace uzavřen, je plný název
aplikace zobrazen v hlavičce sql editoru.

**Stav** ✅ **SUPPORTED**

Uživatel zobrazení názvu aplikace otestoval a potvrdil.

**Ověřeno 1. 1. 2027 · SQLDB 1.155 (9b869eb + lokální změny)** v Edge na
testovacím serveru. Zkontroloval jsem název v titulku, v záhlaví otevřeného
panelu a po jeho skrytí v záhlaví editoru včetně šířky 320 px. Ověřil jsem i
zápatí a oba názvy v manifestu PWA. Ve všech šesti vestavěných motivech jsem
ověřil stejnou barvu textu i zvýraznění „DB“ v obou záhlavích.

### ✅ S015 – Databáze

Podporované databáze si uživatel může změnit v nastavení, kde bude moci
aktivovat/deaktivovat pododporu pro jednotlivé DB. V připadě, že deaktivuje
podporu DB, pro ktere existuje otevřené spojení, aplikace se jej zepta zda si je
přeje ukončit, pokud odpoví kladně, budou spojení ukončena a db deaktivovana. V
případě že deaktivuje danou DB, pro kterou existují nejaké db spojeni v
connections, tyto zustanou nedotčeny, ale nebude možne se na ne připojit.

**Stav** ✅ **SUPPORTED**

Uživatel otestoval a potvrdil zapínání a vypínání podpory databází.

**Ověřeno 1. 1. 2027 · SQLDB 1.155 (9b869eb + lokální změny)** kontrolou
[nastavení](client/components/AppSettings.vue),
[seznamu typů databází](client/connection-tree.js) a otevření relace na
[klientovi](client/App.vue) i [serveru](server/app.js).

V **Nastavení → Podporované databáze** lze zapnout nebo vypnout PostgreSQL,
Oracle a SQLite. Změny se provedou až po uložení. Pokud jsou otevřená spojení,
zrušení potvrzení ponechá nastavení i relace beze změny. Potvrzení ukončí
dotčené relace ve všech oknech. Profily zůstávají v Connections a po zapnutí je
lze znovu použít. V dialogu Nová databáze se nabízejí pouze zapnuté typy
databází.

**Vlastní testy 1. 1. 2027 · SQLDB 1.155 (9b869eb + lokální změny)** – V Edge
jsem se SQLite ověřil zrušení i potvrzení odpojení, blokování připojení ve dvou
kartách, zachování nastavení po obnovení a dotaz po opětovném zapnutí. Test API
ověřil zachování profilů, odmítnutí připojení i testu spojení a nutnost nového
potvrzení, pokud mezitím přibyla další relace.

### ✅ S016 – Atributy readonly, autocommit

Na urovni databázového spojeni může uživatel definovat default hodnoty pro
readonly a autocomit (volitelně). Na urovni definice uživatele, se při nové
definic přeberou atributy readonly, autocommit podle databazoveho spojeni, ale
uživatel je může libovolně měnit. Na urovni sql editoru se převezmou readonly,
autocomit podle příslušného uživatele, ale uživatel může tyto přepínače v sql
editoru změnit.

**Stav** ✅ **SUPPORTED**

**Ověřeno 1. 1. 2027 · SQLDB 1.155 (9b869eb + lokální změny)** v Edge a
kontrolou [SQL editoru](client/App.vue).
[Test výchozích hodnot](tests/browser/connection-test.spec.js) ověřil, že nový
uživatel přebírá volitelné nastavení databáze a může ho před uložením změnit.
[Test se SQLite](tests/browser/sqlite-create.spec.js) ověřil změnu Autocommitu
pro jednotlivá SQL okna účtu s povoleným zápisem. Při otevřené transakci je před
zapnutím Autocommitu nutný COMMIT nebo ROLLBACK.

**Potvrzeno uživatelem 1. 1. 2027 · SQLDB 1.155 (9b869eb + lokální změny)** – V
liště SQL okna jsou ikony Zastavit při chybě, Pouze pro čtení a Autocommit. Účet
s povoleným zápisem lze v konkrétním okně přepnout na čtení po ukončení
transakce. Po vypnutí se obnoví předchozí volba Autocommitu. Omezení účtu pouze
pro čtení zůstává závazné.

**Vlastní testy 1. 1. 2027 · SQLDB 1.155 (9b869eb + lokální změny)** – V Edge
jsem ověřil stav ikon, nezávislost dvou oken SQLite, obnovení Autocommitu a
zastavení i pokračování skriptu po chybě. Test API ověřil odmítnutí zápisu v
režimu čtení a zachování otevřené transakce při pokusu o změnu režimu.
