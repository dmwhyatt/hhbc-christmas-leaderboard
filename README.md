# HHBC Christmas Leaderboard 🎄

A festive training leaderboard for Hughes Hall Boat Club. Rowers log water, erg, run, bike, swim, gym and mobility sessions from their phones, and everything converts to **erg-equivalent metres**:

| Activity | Counts as |
|---|---|
| Water, Erg | 1 m = 1 erg m |
| Run | ×2 |
| Bike / Watt bike | ÷2 |
| Swim | ×4 |
| Gym / Circuits / HIIT | 1 min = 150 erg m |
| Yoga / Pilates / Mobility | 1 min = 50 erg m |
| Skiing / Snowboarding (time on the slopes) | 1 min = 75 erg m |

The challenge runs from after Christmas Head (**6 Dec 2026**) to the start of the Lent trial period (**16 Jan 2027**). Rowers can backdate sessions to 6 Dec, but can't log future dates. A "How it works" pop-up explains this on each phone's first visit. The site shows an individual leaderboard (filterable by squad), a squad table ranked by average per rower, fun awards (Elf of the day, Erg monster, Christmas Day heroes…) and a feed of recent sessions.

- **Site:** static HTML/CSS/JS, hosted on GitHub Pages.
- **Data:** two tabs in the club Google Sheet (`Xmas Roster`, `Xmas Log`), read and written by a small standalone Apps Script web app (`apps-script/Code.gs`). It touches no other tab and is separate from any script already on the sheet.

Open the site with no sheet connected (or add `?demo` to the URL) to see it with made-up data.

## Setup (about 10 minutes, once)

### 1. Create the script (as its own project)
The club sheet may already have a script attached, so this runs as a **separate** Apps Script project and can't clash with it.
1. Go to [script.google.com](https://script.google.com) → **New project**. Rename it "HHBC Christmas Leaderboard".
2. Replace everything in `Code.gs` with the contents of [`apps-script/Code.gs`](apps-script/Code.gs).
3. **Project Settings (⚙️) → Script properties → Add property**: name `SHEET_URL`, value the club sheet's URL. (Keeping it here rather than in the code means you can paste in a new version of `Code.gs` without editing it.) Save.
4. In the function dropdown at the top, choose **`setupLeaderboard`** and click **Run**. Approve the permissions prompt (Advanced → Go to project). This creates the `Xmas Roster` and `Xmas Log` tabs in the club sheet. You need edit access to the sheet.

### 2. Fill the roster
In the `Xmas Roster` tab, put names in column A and squads in column B (one of `Novice Men`, `Senior Men`, `Novice Women`, `Senior Women`; there's a dropdown). Rows without a valid squad are ignored, so you can leave someone's squad blank until it's confirmed. Add or remove people any time: the site picks up changes on the next refresh.

### 3. (Optional) Set a club code
To stop strangers posting, set a code that rowers type once: in the leaderboard's Apps Script project go to **Project Settings (⚙️) → Script properties → Add property**, name `CLUB_CODE`, value e.g. `merrychristmas`. Share it in the club group chat.

### 4. Deploy the web app
1. **Deploy → New deployment → ⚙️ Select type → Web app**.
2. *Execute as:* **Me**. *Who has access:* **Anyone**.
3. Click **Deploy** and copy the **Web app URL** (ends in `/exec`).
4. Put it in [`config.js`](config.js) as `API_URL` and commit.

> If you edit `Code.gs` later, use **Deploy → Manage deployments → ✏️ → Version: New version** so the URL stays the same.

## Speed
- The script keeps a copy of the leaderboard in Apps Script's cache, rebuilt on every add or delete, so most page loads don't have to open the club sheet. If a captain edits the `Xmas Log` tab directly, the change shows within 5 minutes.
- Each phone keeps the last leaderboard it saw, so the page appears instantly and then refreshes.
- A new session appears on the board as soon as it's tapped, and is confirmed with the sheet in the background. If saving fails, it's removed again and the form is refilled.

### 5. Turn on GitHub Pages
Repo **Settings → Pages → Build and deployment → Deploy from a branch → `main` / root**. The site appears at `https://<your-username>.github.io/<repo-name>/` after a minute.

## Fixing mistakes
- Rowers can delete their own entries from the **Recent** tab, on the device they logged from.
- Captains can edit or delete any row in the `Xmas Log` tab directly. The `Points (erg m)` column is what counts.

## Changing the rules
Activities, conversion rates, squads and dates (including the earliest backdate, `earliest`) live at the top of `apps-script/Code.gs`. Change them there and redeploy a new version. The site reads them from the script, so there's nothing to change in the site itself. Also update `__HHBC_DEFAULT_ACTIVITIES` in `app.js` if you want demo mode to match.
