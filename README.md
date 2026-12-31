# Top 100: the party quiz

Teams take turns naming something from a top-100 list. An answer scores its rank: #80 gives 80 points. Anything outside the top 100 scores 0, so the best answers are the ones just inside the list.

## At the party

1. Copy `dist/top100.html` to the computer you'll use, by USB stick, email, Google Drive or AirDrop. It is one file. It needs no installation and no internet.
2. Double-click it. It opens in the browser (Chrome, Edge, Firefox or Safari).
3. Connect the computer to the TV and click **Full screen** at the top right.
4. Add the teams, press **Start game** and pick a category.

The game saves itself in that browser as you play, so a reload or a closed tab picks up where it left off. **New game** (under Teams) wipes the scores and keeps the teams.

Try it once on the party computer before the night, to check the screen size and that the sound comes through the TV.

## Hosting a round

- When a team gives its answer, type it and press Enter. A counter climbs and stops at the answer's rank. If the answer isn't in the top 100, the counter runs past 100 instead. Press Enter again to move on.
- Spelling is forgiving: a surname alone works ("Shearer"), accents are optional ("Odegaard"), and a typo in a longer name is caught too. If a name could mean several entries ("Cole"), you pick which one. A first name on its own ("Harry") or a misspelled name asks you to confirm, since two real surnames can be one letter apart: press 1 for the suggestion, or 0 if they meant someone else.
- An answer already given this round doesn't count; the team tries again.
- **Pass** gives 0 points. **Undo** (or Ctrl+Z) takes back the last answer. Click a team's score to add or remove points.
- Correct answers stay on the board for the whole round, with their number (goals, followers, streams). The reveal shows the number in full; the board shortens big ones (5.72B). When the round ends, **Show the whole list** fills in the rest.
- Tied entries share a rank and score the same. A tie at #100 lets all of them in, so that board has a few more than 100 slots.
- Before a round starts, each team can play its one joker to double its points for that round. When you pick a category you can also make that round the double-points final. A joker in the final makes ×4.

## The categories

| File | Category | Source | Checked |
|---|---|---|---|
| `01-pl-goals.txt` | Premier League: most goals | Premier League official stats | 16 Dec 2026 |
| `02-pl-appearances.txt` | Premier League: most appearances | Premier League official stats | 16 Dec 2026 |
| `03-highest-paid-athletes.txt` | Highest-paid athletes (2025 earnings) | Sportico's top 100, published Jan 2026 | 14 Jan 2026 |
| `04-instagram-followers.txt` | Most followers on Instagram (all accounts) | NoxInfluencer and Social Blade | 16 Dec 2026 |
| `05-spotify-most-streamed.txt` | Most streamed songs on Spotify | kworb.net (Spotify's own counts) | 16 Dec 2026 |
| `06-highest-market-value.txt` | Highest market value ever (each player's peak) | Transfermarkt's record market values, from pages saved by hand | 17 Dec 2026 |
| `07-imdb-films.txt` | Highest-rated films on IMDb (English-language, at least 100,000 votes) | IMDb's own datasets; language from Wikidata, a few corrected by hand | 31 Dec 2026 |
| `08-boys-names-norway.txt` | Most common boys' names in Norway (everyone alive, all ages) | Statistics Norway, table 10501 | end of 2025 |
| `09-girls-names-norway.txt` | Most common girls' names in Norway (everyone alive, all ages) | Statistics Norway, table 10501 | end of 2025 |
| `10-countries-population.txt` | Countries by population (no territories) | World Bank, 2025; Taiwan and Vatican City via Wikipedia | 31 Dec 2026 |

First names must be spelled the way the team means them: Kristian and Christian are separate entries, as in the official statistics.

The Premier League lists change every matchday, so check them again shortly before the party.

Transfermarkt blocks automated access, so its list was made from pages saved by hand. To save a page, open its address directly (`...marktwertetop?page=2`, `?page=3`, ...) and press Cmd+S. Clicking the page numbers on the site changes the table without changing the address, so every save would be page 1.

## Adding a category

Each `.txt` file in `categories/` is one category. `categories/01-pl-goals.txt` is a good example.

```
title: Shown on the category card and above the board
description: One line under the title (optional)
source: Where the list comes from (optional)
updated: When it was checked (optional)
match: names
unit: goals
---
1. Full Name | Other spelling | Nickname = 260 = English forward
2. Next Name = 213
2. Tied Name = 213
4. Name After The Tie = 208
```

- The line order is the rank. The leading number is optional. If you include it, it must match the line, which catches a missing or duplicated line. A tie repeats the number of the line above, and the next line skips ahead (2, 2, 4).
- Other accepted answers go after `|`.
- After ` = ` comes the number, shown on the board and on the reveal, followed by `unit` ("260 goals"). A second ` = ` adds a note for the reveal only. Both are optional, and so is `unit`.
- `match: names` (the default) also accepts surnames, for lists of people. Use `match: exact` for things like song titles, where only the full name or a listed alternative should count.
- A list needs at least 100 lines. Lines ranked past 100 are near misses: guessing one still scores 0, but the reveal shows its real rank and number.
- File names set the order on the category screen (`01-...`, `02-...`).

Then run:

```bash
python3 build.py
```

It checks every category file and rebuilds `dist/top100.html` (add `--open` to open it afterwards). The party computer only ever needs that one file.

## Files

- `categories/`: the lists
- `src/`: the game itself (`app.js`, `style.css`, `template.html`)
- `build.py`: bundles everything into `dist/top100.html`
