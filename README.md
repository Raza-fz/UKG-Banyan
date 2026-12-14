# UKG Banyan Star Tracker

A daily check-in website for parents of UKG Banyan. Parents enter their child's PIN and score five areas (homework, general studies, prayer, household chores, discipline) at 0, 5 or 10 points, once per school day. Parents see their child's points against the class average, streaks and badges. The admin PIN opens the full scores.

- **Website:** this repo, served by GitHub Pages (`index.html`, `config.js`).
- **Data:** the Google Sheet "UKG Banyan Star Tracker" (tabs: Students, Responses, Holidays, Settings). No student data is stored in this repo.
- **Connection:** a small Google Apps Script attached to the Sheet (`apps-script/`) checks PINs, blocks second submissions and saves answers.

## One-time setup

1. Open the Google Sheet, then **Extensions → Apps Script**.
2. Replace the contents of `Code.gs` with `apps-script/Code.gs`. Add a script file named `Logic` and paste `apps-script/Logic.gs`. Save.
3. **Project Settings (⚙️)** → Time zone: **(GMT+05:30) India Standard Time**.
4. Choose `setup` in the function dropdown and press **Run**. Approve the permissions. Existing data is kept.
5. **Deploy → New deployment → Web app**. Execute as: **Me**. Who has access: **Anyone**. Deploy and copy the URL ending in `/exec`.
6. In this repo, edit `config.js` and paste that URL between the quotes. Commit.
7. Open https://raza-fz.github.io/ukg-banyan/ and log in with a sample PIN (e.g. 1503) or the Admin PIN from the Settings tab.

## Day to day

- Students, PINs, holidays and settings are edited in the Sheet. No redeploy needed.
- To fix an entry, edit or delete its row in the Responses tab.
- After changing the Apps Script code: **Deploy → Manage deployments → ✏️ → Version: New version → Deploy**. The `/exec` URL stays the same.
