# SQLDB – analýza rozhraní, funkcí a ovládání

31. 12. 2026 · 105 návrhů

Body 1–60 hodnotí rozhraní a ovládání.
[Body 61–105](#10-co-ještě-přesunout-z-kódu-do-nastavení) se věnují parametrům
aplikace a serveru.

SQLDB má dobrý funkční základ. Největší prostor ke zlepšení je v
předvídatelnosti chování, orientaci v aplikaci a sjednocení jednotlivých
nástrojů.

Analýza vychází z kontroly rozhraní, zdrojového kódu a 11 vybraných
automatizovaných testů. Všechny prošly. Testy využívaly SQLite a simulované
scénáře Oracle. Živé produkční transakce nebyly testovány. Doplňující analýza
parametrů vychází z kontroly zdrojového kódu.

Bez označení čeká návrh na rozhodnutí. **IN PROGRESS** zahrnuje i čekání na
otestování uživatelem. **DONE** znamená potvrzení uživatelem. **WONT DO** se
přeškrtnutým nadpisem označuje vyřazené návrhy.

- 🔴 Vysoká priorita – bezpečnost práce, možné chyby nebo ztráta práce
- 🟠 Střední priorita – každodenní použitelnost
- 🟢 Nižší priorita – komfort a vizuální sjednocení

## 1. Bezpečnost a funkční konzistence

- [ ] **1. Kontrola otevřených transakcí při odpojení** 🔴 **IN PROGRESS**  
      Při zavírání SQL okna kontrolu máme, při odpojování uživatele nebo celé
      databáze chybí. Zobrazit seznam dotčených oken a nabídnout Commit,
      Rollback nebo Cancel.

- [ ] **2. Oddělit zastavení dotazu od odpojení databáze** 🔴 **IN PROGRESS**  
      Ukončení běžícího dotazu nyní odpojí celé připojení. Doplnit samostatné
      Cancel query tam, kde to ovladač umožňuje, a ponechat nouzové ukončení
      spojení.

- [ ] **3. Opravit tlačítko Retry při chybách** 🔴 **IN PROGRESS**  
      Globální Retry podle stavu aplikace obnovuje objekty nebo zkouší první
      připojení, i když chyba vznikla jinou operací. Opakovat konkrétní
      bezpečnou operaci, která selhala.

- [ ] **4. Jednoznačná identifikace cílové databáze** 🔴  
      SQL editor, DB Explorer a SQL Activity mohou pracovat s různými
      připojeními. Všude zobrazovat jednotnou identifikaci databáze, prostředí,
      uživatele a proxy.

- [ ] **5. Ochrana produkčních databází** 🔴  
      Do definice Database Category přidat možnost označit kategorii jako
      rizikovou. U takového připojení výrazně označit editor a volitelně
      potvrzovat DML, DDL nebo zapnutí Autocommit.

- [ ] **6. Rozlišovat chyby připojení** 🟠  
      Při některých chybách spojení aplikace rovnou nabízí zadání hesla.
      Rozlišit nesprávné heslo, nedostupný server, timeout, zamčený účet a chybu
      načítání metadat.

- [ ] **7. Pravdivě informovat o odpojení** 🟠  
      Při odpojení jednotlivého účtu se případná chyba serveru ignoruje a
      aplikace oznámí úspěch. Sjednotit chování s hromadným odpojováním.

- [ ] **8. Rozlišit kopírování výsledku a opakované spuštění SQL** 🔴  
      U zkráceného výsledku může kopírování i export znovu spustit dotaz.
      Nabídnout explicitně kopírování načtených řádků nebo získání všech dat
      novým spuštěním.

## 2. Jednotný způsob ovládání

- [ ] **9. Jednotné ovládání stromů a seznamů** 🟠  
      Pro Connections, Projects, File Explorer a DB Explorer sjednotit
      následující pravidla. Část už funguje, ale rozsah podpory se mezi
      komponentami liší.

| Akce              | Chování                                  |
| ----------------- | ---------------------------------------- |
| Kliknutí          | Označení položky                         |
| Dvojklik          | Otevření položky                         |
| Kliknutí na šipku | Rozbalení nebo sbalení                   |
| Pravé tlačítko    | Kontextové menu                          |
| Ctrl + kliknutí   | Přidání nebo odebrání z výběru           |
| Shift + kliknutí  | Výběr rozsahu                            |
| Ctrl + A          | Výběr všech položek v aktuálním kontextu |
| Ctrl + C          | Kopírování výběru                        |
| Enter             | Otevření položky                         |
| F2                | Přejmenování, pokud je podporované       |
| F5                | Obnovení aktuálního kontextu             |
| Escape            | Zrušení výběru nebo probíhající akce     |
| Šipky             | Navigace ve stromu                       |

- [ ] **10. Kontextová menu** 🟠  
      Doplnit jednotné menu pravého tlačítka pro databáze, uživatele, objekty,
      soubory, projekty a záložky. Obsah přizpůsobit typu položky.

- [ ] **11. Jednotné chování vícenásobného výběru** 🟠  
      Session Browser, Compare a DB Explorer pracují s výběrem rozdílně. Vždy
      zobrazovat počet vybraných položek a informovat, pokud jsou některé skryté
      filtrem.

- [ ] **12. Jednotné vyhledávání a filtrování** 🟠  
      Sjednotit vzhled hledání, mazání filtru, počet nalezených položek a
      klávesové zkratky. Ve výsledcích je například zobrazena zkratka `/`, ale
      její obsluha chybí.

- [ ] **13. Jednotné tooltipy** 🟢  
      Každá ikona bude mít popis funkce a případnou klávesovou zkratku. U
      neaktivních tlačítek vysvětlit důvod nedostupnosti.

- [ ] **14. Klávesové zkratky podle aktivní části aplikace** 🟠  
      Například Ctrl+C musí pracovat s obsahem editoru, výsledků nebo DB
      Exploreru podle toho, kde je aktuálně fokus.

- [ ] **15. Command Palette po vzoru VS Code** 🟢  
      Přes Ctrl+Shift+P zobrazit vyhledávací seznam dostupných příkazů včetně
      jejich zkratek.

## 3. DB Explorer

- [ ] **16. Obnovovat pouze dotčené objekty** 🔴  
      Po kompilaci nebo Drop se může znovu načíst kompletní katalog všech
      připojení v Exploreru, dokonce i při vypnutém automatickém načítání.
      Obnovit pouze dotčené schéma a potřebné typy objektů.

- [ ] **17. Rozlišit nenačtenou a prázdnou skupinu** 🟠  
      Prázdný počet, nula a dosud nenačtená data nejsou dostatečně rozlišeny.
      Zavést jednoznačné stavy uvedené níže.

- [ ] **18. Vyhledávání i v nenačtených objektech** 🟠  
      Současné hledání filtruje načtené položky. Doplnit možnost hledat přímo v
      databázi, aby uživatel nemusel nejprve načíst celé rozsáhlé schéma.

- [ ] **19. Oddělit připojení od načítání objektů** 🟠  
      Po úspěšném přihlášení okamžitě zpřístupnit SQL editor. Metadata načítat
      na pozadí s vlastní indikací průběhu a možností přerušení.

- [ ] **20. Zachovat stav Exploreru při obnově** 🟠  
      Pamatovat rozbalené větve, pozici posuvníku, výběr a filtr samostatně pro
      každé připojení.

- [ ] **21. Zobrazovat počet nevalidních objektů** 🟢  
      Vedle celkového počtu objektů ve skupině zobrazit červený počet
      nevalidních, pokud existují. Přidat možnost filtrovat pouze nevalidní.

- [ ] **22. Sjednotit význam ikon Refresh** 🟢  
      Na úrovni objektu, skupiny, schématu a celého Exploreru musí být zřejmé,
      jaký rozsah dat bude obnoven. Uvést rozsah také v tooltipu.

### Příklad návrhů 17 a 21

```text
⌄  GCEN_OWN                         11 667   ↻
   ›  Tables                         3 488   ↻
   ›  Views                            421   ↻
   ›  Packages                    1 256  8✕  ↻
   ›  Procedures                       125   ↻
   ›  Functions                          0   ↻
   ›  Triggers                           —   ↻
   ›  Synonyms                           ◌   ↻
   ›  DB Links                           ⚠   ↻
```

- `0` – načteno, žádné objekty
- `—` – dosud nenačteno
- `◌` – probíhá načítání
- `⚠` – načtení selhalo
- `8✕` – osm nevalidních objektů

U částečně načteného schématu do tooltipu doplnit například „Načteno 12 z 24
typů objektů“.

## 4. Pracovní plocha a záložky

Máme tři úrovně záložek pro projekty, připojení a jednotlivá pracovní okna.
Funkčně to dává smysl, vizuálně se ale jejich hierarchie začíná ztrácet.

- [ ] **23. Vizuálně odlišit tři úrovně záložek** 🟠  
      Projekt, databázové připojení a dokument mají dnes velmi podobný vzhled.
      Každé úrovni dát mírně odlišnou výšku, pozadí a způsob zvýraznění aktivní
      položky.

- [ ] **24. Jednotný význam zavíracího křížku** 🟠  
      Jasně rozlišit zavření dokumentu, odebrání připojení z pracovní plochy a
      skutečné odpojení databáze.

- [ ] **25. Správa záložek přes kontextové menu** 🟠  
      Nabídnout Close, Close Others, Close to the Right, Close All, Duplicate,
      Pin, Rename a Reopen Closed Tab.

- [ ] **26. Přehled otevřených oken** 🟠  
      Na konci řádku záložek přidat dropdown se seznamem všech otevřených
      dokumentů a vyhledáváním. Dlouhé názvy a velký počet oken dnes komplikují
      orientaci.

- [ ] **27. Plnohodnotná navigační cesta v horní liště** 🟢  
      Současné `Workspace / customers` využít pro navigaci mezi projektem,
      databází, schématem a objektem.

- [ ] **28. Jednotná indikace stavu dokumentu** 🟠  
      Odlišit neuložené změny, probíhající SQL, chybu, aktivní transakci a
      odpojenou session. Nespoléhat pouze na různobarevné tečky.

### Příklad návrhu 27

```text
AHOLD  /  (DEV) ahg5czdev  /  GCEN_OWN  /  Packages  /  PKG_ORDERS
```

Jednotlivé části by byly klikatelné. Kliknutím na schéma uživatel přejde na
odpovídající místo v DB Exploreru.

## 5. SQL editor a výsledky

- [ ] **29. Viditelný stav ukládání SQL souboru** 🟠  
      Zobrazovat Uloženo, Ukládám, Neuloženo nebo Chyba ukládání. Umožnit snadno
      zjistit fyzickou cestu k souboru.

- [ ] **30. Inteligentní potvrzování zavření SQL okna** 🟠  
      Dnes se potvrzuje zavření i neprázdného automaticky uloženého editoru.
      Rozlišit uložený dokument, neuložené změny a otevřenou transakci.

- [ ] **31. Jednotná informační lišta výsledků** 🟠  
      U každého výsledku zobrazit počet řádků, dobu provádění, dobu načítání,
      případné omezení výsledku a čas posledního spuštění.

- [ ] **32. Sjednotit práci s tabulkami** 🟢  
      SQL Results, Session Browser, Compare, Network a History by měly sdílet
      stejná pravidla řazení, změny šířky sloupců, filtrování a kopírování, kde
      jsou tyto operace relevantní.

- [ ] **33. Přesnější informace o chybě SQL** 🟠  
      Jednotná prezentace kódu chyby, zprávy, pozice v SQL, databáze a možnosti
      zkopírovat podrobnosti. Pokud je pozice dostupná, umožnit přechod přímo na
      chybný řádek.

## 6. Dialogy a nastavení

- [x] **34. Nahradit systémové dialogy prohlížeče** 🟠 **DONE**  
      Stále se používají nativní `confirm()` a `prompt()` například při mazání,
      zavírání nebo některých exportech. Nahradit je společným dialogem SQLDB
      respektujícím téma a jazyk.

- [x] **35. Standardizovat spodní řádek dialogů** 🟠 **DONE**  
      Vlevo destruktivní akce, uprostřed doplňkové akce a vpravo Cancel a
      primární akce. Automaticky přizpůsobovat šířku dialogu obsahu.

- [ ] **36. Ochrana rozpracovaných formulářů** 🟠  
      Pokud uživatel změní nastavení a zavře dialog křížkem, Escape nebo
      kliknutím mimo dialog, nabídnout uložení nebo zahození změn.

- [ ] **37. Odstranit ukázkové nastavení** 🟢  
      V sekci Obecné stále existuje ukázková volba, která nemá žádný funkční
      efekt. Odstranit ji a případně prázdnou sekci reorganizovat.

- [ ] **38. Vyhledávání v nastavení** 🟠  
      Počet nastavení už začíná být vysoký. Přidat vyhledávací pole nad seznamem
      kategorií po vzoru VS Code.

- [ ] **39. Jasně definovat rozsah nastavení** 🟠  
      Rozlišit globální nastavení, nastavení konkrétního prohlížeče, projektu,
      databáze a uživatele. U každé relevantní volby umožnit zjistit, kde se
      ukládá.

- [ ] **40. Obnovení výchozích hodnot** 🟢  
      Umožnit reset konkrétního nastavení, celé sekce nebo všech uživatelských
      předvoleb. Zachovat definice databází a projektů.

### Doporučený standard dialogů

```text
┌─────────────────────────────────────────────────────────────┐
│  Edit user                                               ×  │
│                                                             │
│  Obsah formuláře                                            │
│                                                             │
│  ─────────────────────────────────────────────────────────  │
│  Delete     Test connection   Change password   Cancel Save │
└─────────────────────────────────────────────────────────────┘
```

U všech dialogů zachovat stejné rozestupy, výšky polí, velikosti tlačítek a
chování klávesnice.

## 7. Historie, Network a monitorování

- [ ] **41. Sjednotit SQL History, SQL Activity a Network** 🟠  
      Zachovat jejich rozdílné účely, ale sjednotit ovládací lišty, filtrování,
      seskupování, časové údaje a detail záznamu.

- [ ] **42. Zpřesnit informace o seskupených SQL dotazech** 🔴  
      SQL Activity ukazuje počet spuštění, ale dobu posledního spuštění. To může
      být matoucí, jak jsme viděli u problému s GCEN_OWN. Zobrazit celkovou,
      poslední, průměrnou a maximální dobu.

- [ ] **43. Rozlišit důvod ukončení dotazu** 🟠  
      Místo obecného Cancelled zobrazovat User cancelled, Timeout, Connection
      closed, Connection lost nebo Server error podle skutečné příčiny.

- [ ] **44. Sjednotit informace o uchovávání historie** 🟢  
      Přímo v jednotlivých nástrojích uvést, jak dlouho jsou data dostupná a zda
      jsou uložena v prohlížeči nebo na serveru.

- [ ] **45. Zpřesnit název akce kill_session** 🟠  
      V Session Browseru tlačítko pouze připravuje SQL příkazy. Přejmenovat
      například na Generate Kill Script, aby bylo zřejmé, že se příkazy okamžitě
      nevykonají.

- [ ] **46. Provázat jednotlivé historie** 🟢  
      Z konkrétního SQL v Activity umožnit přejít na související HTTP požadavek
      v Network a opačně, pokud jsou oba záznamy ještě dostupné.

## 8. Vizuální konzistence

Aplikace má už nyní poměrně jednotný vizuální základ. Doporučuji zachovat její
kompaktnost, která je u databázového nástroje důležitá.

- [ ] **47. Přesunout notifikace mimo pracovní obsah** 🟠  
      Současná oznámení uprostřed spodní části pracovní plochy překrývají SQL,
      DDL a výsledky. Běžné informace přesunout do stavového řádku, důležitá
      upozornění do pravého dolního rohu.

- [ ] **48. Sjednotit stavový řádek** 🟠  
      Využít jej pro informace o aktivním připojení, přihlášeném uživateli,
      transakci, Autocommit, Read Only, probíhající operaci a stavu ukládání.

- [ ] **49. Sjednotit barevné významy** 🟢  
      Oddělit barvu tématu, barvu databáze a systémové významy barev. Červená
      pro chybu, oranžová pro upozornění, zelená pro úspěch. Význam doplnit
      ikonou.

- [ ] **50. Sjednotit vzhled aktivního výběru** 🟠  
      Aktivní položka, vícenásobný výběr, položka pod myší a položka s
      klávesovým fokusem musí být rozeznatelné ve všech šesti tématech.

- [ ] **51. Sjednotit velikosti ovládacích prvků** 🟢  
      Definovat jednotné výšky řádků, dropdownů, tlačítek, ikon a odsazení.
      Aktuálně jsou mezi jednotlivými nástroji drobné rozdíly.

- [ ] **52. Nastavitelná hustota rozhraní** 🟢  
      Přidat do nastavení režimy Compact, Standard a Comfortable. Ovlivnit
      stromy, tabulky, záložky i formuláře.

- [ ] **53. Lepší práce s dlouhými názvy** 🟠  
      Sjednotit zkracování názvů databází, projektů, Git větví a souborů. Celý
      název zobrazit v tooltipu a umožnit jeho kopírování.

- [ ] **54. Sjednotit prázdné a chybové stavy** 🟢  
      Každý panel by měl stejným způsobem prezentovat stav bez dat, bez
      připojení, probíhající načítání, nenalezené výsledky a chybu.

- [ ] **55. Aktualizovat nápovědu a terminologii** 🟢  
      Nápověda stále popisuje například otevření objektu jedním kliknutím a
      ukládání rozepsaného SQL pouze do prohlížeče. Obě informace už
      neodpovídají současnému chování.

## 9. Vnitřní sjednocení aplikace

Tyto změny uživatel přímo neuvidí, ale pomohou zabránit dalšímu vzniku
nekonzistencí.

- [ ] **56. Vytvořit společnou sadu UI komponent** 🟠  
      Sdílený Dialog, ConfirmationDialog, Toolbar, SearchBox, IconButton,
      Dropdown, ContextMenu, StatusBadge a EmptyState.

- [ ] **57. Společná komponenta stromového zobrazení** 🟠  
      Sdílet výběr, klávesovou navigaci, rozbalování a kontextové menu mezi
      jednotlivými Explorery.

- [ ] **58. Společný základ datových tabulek** 🟠  
      Sdílet řazení, filtry, výběr, seskupování a ukládání nastavení sloupců
      mezi nástroji.

- [x] **59. Vytvořit interní UI katalog** 🟢 **DONE**  
      Vývojářská stránka se všemi komponentami a jejich stavy, kde jednoduše
      zkontrolujeme vzhled ve všech barevných tématech.

- [ ] **60. Automatizované testy konzistence ovládání** 🟠  
      Ověřovat společná pravidla kliknutí, dvojkliku, výběru, klávesových
      zkratek, ukládání a zavírání dialogů napříč aplikací.

## Doporučené pořadí realizace

Začít etapou A a následně etapou B. Tím odstraníme nejrizikovější nedostatky a
vytvoříme společný základ pro další vývoj.

- **A – Bezpečnost a opravy funkčních nedostatků**  
  1, 2, 3, 4, 6, 7, 8, 16, 42, 43
- **B – Společné komponenty a ovládání**  
  9, 10, 11, 12, 13, 14, 34, 35, 36, 56, 57, 60
- **C – DB Explorer a připojení**  
  5, 17, 18, 19, 20, 21, 22
- **D – Pracovní plocha a SQL editor**  
  23–31, 33
- **E – Tabulky a monitorování**  
  32, 41, 44, 45, 46, 58
- **F – Nastavení a vizuální sjednocení**  
  37–40, 47–55
- **G – Volitelná rozšíření**  
  15, 59

Příklad výběru „Realizuj A, B kromě 10 a 14, dále 21, 25 a 48“.

## 10. Co ještě přesunout z kódu do nastavení

Doplněno 31. 12. 2026 podle zdrojového kódu klienta a serveru. Hodnoty níže jsou
výchozí hodnoty nebo pevné limity, nikoli výpis osobních nastavení. Každý bod
lze vybrat samostatně. Cesty k souborům u skupin ukazují, kde se chování dnes
určuje.

**Nejdůležitější zjištění.** Změna timeoutu dotazu neprodlouží přihlašování ani
životnost nečinné relace. Stejně tak změna systémové dávky nezmění počet řádků
na stránce ani dávku exportu. V nastavení potřebujeme u každé hodnoty vysvětlit,
co přesně řídí a kdy se projeví.

**Co už máme.** V `server/settings.js`, `shared/explorer-options.js` a
`shared/grid.js` už jsou volby pro systémovou dávku (2 000), čas systémového a
uživatelského dotazu (oba 30 s, 0 znamená bez omezení), načítání a typy objektů,
oddělení balíčků, automatické připojení při spuštění SQL, složku editorů a
vzhled výsledků včetně náhledu LOB. Tyto volby zachovat. U níže uvedených
přepínačů, které už nástroje mají, doplnit zejména trvalou výchozí hodnotu.

### 10.1 Jak nastavení uspořádat

- [x] **61. Přehled všech parametrů pro pokročilé** 🟠 **DONE**  
      Vedle běžných sekcí přidat tabulku s názvem, klíčem, aktuální a výchozí
      hodnotou, jednotkou, rozsahem a zdrojem hodnoty. Filtry „Pouze změněné“ a
      „Vyžaduje restart“. Umožnit kopírovat klíč i návrat k výchozí hodnotě.
      Navazuje na body 38–40.

- [ ] **62. Dědění hodnot a výjimky** 🟠  
      Pro připojení nabídnout pořadí od obecného ke konkrétnímu – globální
      nastavení, typ DB, kategorie, databáze, účet. Pro pracovní nástroje
      globální nastavení, projekt, okno. Prázdná výjimka znamená „Dědit“. Nula a
      vypnuto jsou platné hodnoty tam, kde to dává smysl. Zobrazit výslednou
      hodnotu i její původ.

- [ ] **63. Přenos předvoleb a pojmenované profily** 🟢  
      Nastavení jsou dnes rozdělená mezi SQLite a úložiště prohlížeče. Nabídnout
      export a import vybraných sekcí do verzovaného JSON s náhledem změn.
      Umožnit profily například pro lokální práci a pomalou VPN. Vynechat hesla,
      klíče, historii a obsah editorů. Lokální cesty přenášet jen na vyžádání.

### 10.2 Připojení a životnost relací

Zdroje v `client/components/ConnectionModal.vue`, `server/sessions.js`,
`server/worksheet-sessions.js`, `server/adapters.js` a `server/oracle.js`.

- [ ] **64. Šablona nové databáze** 🟠  
      Formulář začíná s PostgreSQL, hostem `localhost`, zelenou barvou, bez
      kategorie a lokace. Port je 5432 pro PostgreSQL a 1521 pro Oracle. V
      Připojeních umožnit zvolit výchozí typ, host, port podle typu, barvu,
      kategorii, lokaci a použití SSL. Použít jen pro nové záznamy.

- [ ] **65. Výchozí prostředí Oracle** 🟠  
      Dnes Thin, přímé spojení a prázdné cesty. V sekci Oracle nabídnout výchozí
      Thin/Thick, přímé spojení/TNS, složku Instant Client a složku konfigurace
      TNS. Zachovat možnost přepsání u konkrétní DB.

- [ ] **66. Výchozí režim nových účtů** 🔴  
      Formulář začíná s Read Only zapnutým a Autocommit vypnutým. Při vytváření
      souboru SQLite se režim zápisu mění. Nastavit výchozí režim podle
      kategorie a typu DB, s viditelnou výjimkou při vytvoření souboru. Neměnit
      otevřené transakce ani existující účty. Souvisí s bodem 5.

- [ ] **67. Čas na navázání spojení** 🔴  
      Přímé Oracle a PostgreSQL používají 10 s. Server čeká na připravenost
      procesu 20 s. Nabídnout obě hodnoty v sekundách, hlídat jejich vztah a
      vysvětlit odlišné chování TNS. Test spojení má používat stejný profil jako
      běžné přihlášení.

- [ ] **68. Čekání na zámek SQLite** 🟠  
      Ovladač SQLite má pevně 5 000 ms. Zpřístupnit u databáze jako „Čekání na
      uvolnění zámku“ a odlišit od maximální doby vykonávání SQL.

- [ ] **69. Automatické odpojení při nečinnosti** 🔴  
      Server po 30 minutách bez práce uzavírá relace, kontrola běží jednou za
      minutu. Zpřístupnit dobu v minutách, volbu bez automatického odpojení a
      předstih varování. Před nasazením výslovně řešit otevřené transakce, aby
      změna limitu nezpůsobila nečekaný rollback.

- [ ] **70. Počet souběžných spojení** 🟠  
      Server připouští 12 hlavních relací a až 20 samostatných spojení
      pracovních oken v jedné relaci. V pokročilém nastavení serveru nabídnout
      oddělené stropy a zobrazit aktuální využití. Snížení uplatnit na další
      připojování bez odpojování aktivních oken.

### 10.3 Editor, soubory a pracovní plocha

Zdroje v `client/App.vue`, `client/components/SqlEditor.vue`,
`client/workspace.js`, `client/worksheet-files.js`, `shared/worksheet-name.js`,
`client/workspace-layout.js` a `client/components/SidebarPanes.vue`.

- [ ] **71. Chování po startu** 🟠  
      Při splnění podmínek se připojí ukázkové SQLite a spustí výchozí ukázkový
      SQL. V Obecných nabídnout prázdnou plochu, obnovu poslední práce nebo
      demo. Oddělit otevření projektu, připojení a spuštění ukázky. Obnovený
      vlastní SQL automaticky nespouštět.

- [ ] **72. Odsazování a zobrazení tabulátorů** 🟠  
      Tab vkládá dvě mezery. Editor, DDL a porovnání zobrazují tabulátor široký
      dva znaky, náhled projektových souborů čtyři. Nastavit šířku, mezery nebo
      znak Tab a případnou výjimku podle přípony. Při změně nepřepisovat
      existující soubory.

- [ ] **73. Vlastní klávesové zkratky a šablony SQL** 🟠  
      Ctrl+Enter, F8 a F9 jsou pevně přiřazené. Ctrl+D vkládá
      `DBMS_OUTPUT.PUT_LINE('');`. Přidat editor zkratek s kontrolou kolizí a
      šablony podle typu DB s pozicí kurzoru. Zkratky v nápovědě číst ze
      stejného zdroje. Navazuje na bod 14.

- [ ] **74. Interval automatického ukládání** 🟠  
      První uložení se plánuje ihned, další po 650 ms klidu, nejpozději po 5 s
      průběžného psaní. Po chybě se zkouší znovu za 15 s. Zpřístupnit prodlevu,
      maximální interval a opakování. Zachovat pokus o uložení při zavírání a
      upozornění na neúspěch.

- [ ] **75. Časové limity práce se soubory** 🟢  
      Načtení SQL má 6 s, zápis 10 s a výběr adresáře 10 s. V pokročilé sekci
      Soubory nabídnout delší čekání pro síťové složky. Při timeoutu zápisu
      nejprve ověřit stav souboru, než se zápis zopakuje. Viz také
      `client/components/DirectoryPicker.vue`.

- [ ] **76. Šablona názvu SQL souboru** 🟠  
      Dnes například `DB_login[proxy]_sqleditor_20261231_153000_1.sql`. Vedle
      volby složky přidat skládání názvu z databáze, účtu, proxy, projektu,
      patche, data, času a pořadí. Nabídnout živý náhled a zachovat ochranu před
      kolizí jmen.

- [ ] **77. Výchozí rozložení panelů** 🟢  
      Editor a výsledky začínají v poměru 50/50. Výchozí výšky panelů Připojení,
      DB Explorer a Projekty jsou 210, 160 a 100 px. Rozložení se již pamatuje
      lokálně. Nabídnout „Uložit jako výchozí“, varianty podle šířky obrazovky a
      reset rozložení bez ztráty ostatních předvoleb.

- [ ] **78. Délka oznámení a animace** 🟢  
      Oznámení mizí za 3,5 s, potvrzení kopírování za 2,5 s. Animace větví a
      panelů mají 155, 175 a 200 ms. Nabídnout dobu zobrazení, rychlost animací
      a vypnutí pohybu s respektováním předvolby systému. Viz `SlideBranch.vue`,
      `PaneToggle.vue` a `DataGrid.vue`.

### 10.4 Dotazy, výsledky a export

Zdroje v `client/App.vue`, `client/components/DataGrid.vue`, `server/app.js`,
`server/adapters.js`, `client/utils.js`, `client/exports.js`,
`server/dbms-output.js` a `shared/dbms-output.js`.

- [ ] **79. Vlastní limity načítaných řádků** 🟠  
      Nabídka je 100, 1 000 a 10 000, výchozí hodnota 1 000. Server pro běžný
      náhled povoluje 1 až 10 000. Umožnit upravit nabídku i výchozí limit a
      pamatovat poslední volbu podle připojení. Vyšší serverový strop řešit
      odděleně od volby v editoru.

- [ ] **80. Výchozí stránkování výsledků** 🟠  
      Na stránce je 50 řádků, nabídka 25, 50 a 100. V Tabulkovém zobrazení
      umožnit vlastní nabídku a výchozí počet. Změna stránky nemá znovu spustit
      SQL.

- [ ] **81. Dávky a velikost úplného exportu** 🔴  
      Oracle čte neomezený uživatelský výsledek po 1 000 řádcích a skládá jej v
      paměti. Nabídnout velikost čtecí dávky, varování a limit exportu podle
      počtu řádků nebo objemu dat. Menší dávka sama neomezí celkovou paměť. Pro
      velké exporty doporučuji průběžný zápis. Navazuje na bod 8.

- [ ] **82. Výchozí formát a název exportu** 🟢  
      Výchozí formát je CSV, soubor má název `sqldb-results-RRRR-MM-DD` s
      příponou a datem UTC. Nastavit formát pro stažení i schránku, časové pásmo
      a název z databáze, tabulky, projektu, data a času. Nabízet jen použitelné
      formáty.

- [ ] **83. Profil CSV** 🟠  
      Dnes UTF-8 s BOM, středník, CRLF, hlavička, všechna pole v uvozovkách a
      NULL jako prázdná hodnota. Nabídnout tyto volby včetně oddělovače Tab a
      rozlišení NULL od prázdného textu. Zachovat ochranu před spuštěním vzorců
      v tabulkovém procesoru.

- [ ] **84. Profil XLSX** 🟢  
      Šířka sloupce se odhaduje z prvních 101 řádků matice s rezervou 2 znaky,
      minimem 14 a maximem 48. Hlavička je zelená. Nastavit automatickou nebo
      pevnou šířku, rozsah vzorku a styl hlavičky. Respektovat limity formátu
      Excel.

- [ ] **85. Výchozí DBMS_OUTPUT** 🟠  
      Nové okno má výstup vypnutý, u uloženého Oracle okna se volba obnovuje.
      Doplnit výchozí stav na úrovni účtu a volbu, zda po běhu přepnout na kartu
      výstupu, nebo zachovat aktuální kartu.

- [ ] **86. Kapacita DBMS_OUTPUT** 🟠  
      Načítá se po 100 řádcích, společný limit je 20 000 řádků nebo 2 000 000
      znaků i pro kombinovaný výstup skriptu F9. V Oracle nastavit dávku a oba
      stropy. Jednoznačně označit zkrácení a ponechat technický limit jednoho
      řádku ovladači.

### 10.5 Historie, Network a Session Browser

Zdroje v `server/store.js`, `server/sessions.js`, `server/activity-routes.js`,
`server/session-browser.js`, `client/App.vue`, `client/network-history.js`,
`client/workspace-tabs.js` a komponentách `QueryActivity.vue`,
`ActivityRuns.vue`, `NetworkHistory.vue`, `SessionBrowser.vue` a
`SessionGrid.vue`.

- [ ] **87. Uchovávání historie SQL** 🔴  
      Server při přidání záznamu maže vše nad posledních 500 položek napříč
      účty. Klient také počítá s 500 položkami, spodní log zobrazuje 100.
      Oddělit kapacitu historie od počtu zobrazených řádků, nabídnout dobu
      uchování a možnost historii pro účet vypnout. Před snížením ukázat počet
      záznamů, které by se smazaly.

- [ ] **88. SQL Activity po odpojení** 🟠  
      Archiv je po uzavření relace dostupný v paměti 30 minut. Zpřístupnit
      samostatnou dobu uchování včetně možnosti nearchivovat. Přidat volitelný
      strop záznamů za aktivní relaci s indikací, od kdy jsou údaje úplné.
      Nespojovat s dobou nečinnosti v bodě 69.

- [ ] **89. SQL Activity při otevření a hledání** 🟢  
      Výchozí filtr je vše. Skupiny i jednotlivé běhy se načítají po 100, API
      dovolí nejvýše 500. Vyhledávání čeká 200 ms po změně. Nabídnout výchozí
      zdroj SQL, počet záznamů v dávce a v pokročilých volbách prodlevu hledání.

- [ ] **90. Rozsah lokálního záznamu Network** 🔴  
      Historie obsahuje hlavičky i těla volání a resetuje se o místní půlnoci.
      Zachovat pouze aktuální den a lokální uložení. Nabídnout vypnutí záznamu,
      jen metadata, výběr hlaviček a těl, vyloučení cest, další maskované
      položky a limit velikosti na volání i den. Základní maskování citlivých
      údajů ponechat povinné.

- [ ] **91. Výchozí zobrazení Network** 🟢  
      Seskupení je vypnuté, předvolená je metoda, detail začíná odpovědí. Seznam
      přidává po 100 záznamech a detail stránkuje po 100 000 znacích. Pamatovat
      filtr, Group by, metodu nebo URL, kartu detailu a velikosti stránek.
      Velikost stránky není limit uchovávaných dat.

- [ ] **92. Výchozí profil Session Browseru** 🟠  
      Automatická obnova je vypnutá, interval 120 s lze v okně měnit od 5 do 3
      600 s. Detail je zapnutý, poměr 55/45, seskupení podle programu mimo
      SQLite. Filtry aktivních, interních a připojených relací začínají vypnuté.
      Nabídnout uložení výchozího pohledu pro každý typ DB. Zachovat pozastavení
      obnovy na skryté kartě.

- [ ] **93. Kapacita Session Browseru** 🟠  
      Server vrací nejvýše 5 000 řádků, tabulka vykresluje po 200. Nastavit
      zvlášť limit dotazu a velikost kroku zobrazení. Při automatické obnově
      ukázat upozornění na kombinaci krátkého intervalu a velkého objemu.

- [ ] **94. Šablona příkazu pro ukončení Oracle relace** 🟠  
      Generátor používá pevné `exec db_kill_session(sid,serial_no);`. Umožnit
      šablonu pro konkrétní databázi, například s vlastní procedurou nebo
      schématem. Vybírat proměnné pouze z dostupných polí a ukázat náhled.
      Zachovat ruční spuštění mimo generátor. Souvisí s bodem 45.

### 10.6 DB Explorer, Compare a utPLSQL

Zdroje v `client/definition-settings.js`, `client/use-comparison.js`,
`client/components/SchemaCompare.vue`, `server/comparison.js`,
`server/object-actions.js`, `server/sessions.js` a `server/utplsql.js`.

- [ ] **95. Sdílené výchozí profily generování DDL** 🟠  
      Volby definice už existují. U Oracle se pamatují v prohlížeči podle
      připojení a typu objektu s globální náhradou. Také Compare má vlastní
      předvolby podle typu DB. Umožnit v Nastavení pojmenovat a spravovat
      profily pro prohlížení, porovnání a export. Zachovat místní výjimky a
      nezkracovat zálohu před DROP podle voleb náhledu.

- [ ] **96. Velikost dávek Compare** 🟠  
      Definice stejného typu se načítají po 8 pro Oracle a po 20 pro ostatní
      podporované DB. Server přijímá nejvýše 20 jmen, seznam výsledků se
      rozšiřuje po 200. Nabídnout dávku 1–20 podle typu DB a samostatný krok
      zobrazení výsledků.

- [ ] **97. Umístění a název zálohy před DROP** 🔴  
      Dnes je složka `backup` relativní k pracovnímu adresáři serveru. Název
      obsahuje `drop-`, čas UTC a UUID. Nabídnout kořenovou složku, podsložky
      podle projektu, DB a schématu a šablonu jména. Zobrazit výslednou cestu
      před potvrzením. Zachovat unikátnost, ověření zápisu a zákaz DROP bez
      úspěšné zálohy.

- [ ] **98. Oddělit časové limity servisních operací** 🔴  
      Správa objektů, ukončovací operace a běh utPLSQL sdílejí v serveru limit
      odvozený od testů, tedy 15 minut plus 30 s. Změna systémového timeoutu je
      proto neovlivní. Oddělit limit kompilace a DROP od testů a interního
      úklidu. Po timeoutu nejdřív ověřit výsledek operace, neopakovat DROP
      automaticky.

- [ ] **99. Limity testů utPLSQL** 🟠  
      Oracle má pro běh testu nastaveno 15 minut na volání. Report se čte po 500
      řádcích s limitem 33 554 432 jednotek délky textu. Nabídnout dobu podle
      projektu, krok čtení a strop reportu. Sladit s bodem 98, aby server
      neukončil delší test předčasně.

### 10.7 Projekty, Git a File Explorer

Zdroje v `server/project-git.js`, `server/project-files.js`,
`client/components/ProjectFiles.vue` a `client/components/DirectoryPicker.vue`.

- [ ] **100. Pravidla vyhledávání Git větví** 🟠  
      Dnes se hledá přesný název patche, poté `feature/{patch}` a
      `hotfix/{patch}`. Explicitní prefix feature nebo hotfix se už nerozšiřuje.
      Umožnit uspořádaný seznam šablon podle projektu, například i
      `release/{patch}` a `bugfix/{patch}`. Ukázat nalezenou větev před
      přepnutím. Bez patche ponechat výchozí větev repozitáře.

- [ ] **101. Časové limity Gitu** 🟠  
      Test vzdáleného spojení má 30 s, ostatní operace přes vzdálený Git 10
      minut a lokální příkazy 2 minuty. Zpřístupnit tři hodnoty s výjimkou pro
      velké projekty. Timeout nemá měnit ověřování SSH serveru ani oprávnění
      klíčů.

- [ ] **102. Náhled souborů projektu** 🟠  
      Náhled používá pevný seznam textových přípon, UTF-8 a nejvýše 1 MiB.
      Nabídnout vlastní textové přípony, limit a kódování projektu, například
      Windows-1250 pro starší SQL skripty. Zachovat kontrolu binárního obsahu a
      omezení na adresář projektu.

- [ ] **103. Řazení a skrytí souborů** 🟢  
      Složky jsou první, názvy se řadí podle jazyka s číselným porovnáním.
      Přidat volbu pořadí, masky pro skrytí souborů a složek a výjimky pro
      projekt. Zákaz přístupu do `.git` na serveru ponechat nezávislý na filtru.

### 10.8 Provoz serveru

Zdroje v `server/app.js`, `server/worksheet-files.js`, `server/index.js` a
`server/store.js`.

- [ ] **104. Velikost SQL a pracovních souborů** 🟠  
      Příkaz má limit 200 000 znaků, běžný JSON požadavek 256 KiB. Soubor
      editoru má limit 4 000 000 znaků a jeho JSON požadavek 24 MiB. U
      vícebajtového textu lze narazit na limit přenosu dříve. Ukázat obě
      jednotky, kontrolovat velikost před odesláním a umožnit správci měnit
      související stropy společně.

- [ ] **105. Přehled provozních parametrů** 🟢  
      Port 3001 a datovou složku `data` lze už změnit přes `PORT` a
      `SQLDB_DATA_DIR`. V diagnostice zobrazit skutečný port, absolutní cestu
      dat, umístění SQLite a zdroj hodnot. Uvést, jak je změnit při startu.
      Přesun databáze za běhu neřešit běžným tlačítkem Uložit.

### Co ponechat pod kontrolou aplikace

- **Bezpečnost.** Zachovat povinné maskování tajných údajů, ověřování SSH
  hostitele, ochranu souborových cest, kontrolu zálohy před DROP a místní
  omezení přístupu. Uživatel může pravidla zpřísnit.
- **Technické meze.** Limity názvů objektů, velikosti datových typů a formátů
  XLSX nebo Oracle zobrazovat v nápovědě. Neumožnit nastavit hodnotu, kterou
  cílový formát nebo ovladač nepodporuje.
- **Výkon.** Zpřístupnit i pokročilé parametry, ale s validací na serveru. U
  každého popsat dopad na paměť, čas nebo počet spojení. Nulu chápat jako
  neomezenou jen tam, kde to volba výslovně uvádí.
- **Ukládání.** Respektovat Zrušit a Uložit změny. Nové výchozí hodnoty mají
  zachovat dnešní chování. Při zavedení předvoleb převzít dosavadní uložené
  volby a nezměnit rozpracovaná okna bez vědomí uživatele.

### Doporučený výběr pro první etapu nastavení

Začal bych body **61 a 62** společně s původními **38–40**. Pro každodenní práci
s Oracle bych následně vybral **65, 67, 69, 79, 80, 85, 97 a 100**. Nejdřív tak
bude možné nastavit připojení a jeho životnost, práci s výsledky, zálohování a
hledání větví bez jednotlivých zásahů do kódu.

Další skupiny lze vybírat nezávisle podle čísel 61–105. U bodů **67, 69, 70, 81,
87, 90, 98, 99 a 104** doporučuji před změnou výchozích hodnot otestovat i
pomalé připojení, velké objemy dat a chování při překročení limitu.
