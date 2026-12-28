# Pravidla zdrojového kódu

- Maximální délka řádku zdrojového kódu je 80 znaků.
- Používej Prettier podle `.prettierrc.json` a dvě mezery pro odsazení.
- Dlouhé výrazy, SQL, řetězce a regulární výrazy rozděl na čitelné části.
  Zachovej jejich výslednou hodnotu a chování aplikace.
- Neschovávej dlouhé řádky za potlačení kontroly formátování.
- Datové JSON soubory (překlady, manifesty, lockfile) mohou obsahovat
  nedělitelné řetězce delší než 80 znaků. Jejich hodnoty kvůli šířce neměň.
- Vygenerované soubory, závislosti a lokální data se neformátují.
- Před dokončením změny spusť `npm run format:check` a příslušné kontroly.
