# DartsLive

Live darts scoring for clubs. Tablets score at each oche; TVs show the boards live with no sign-in.
© 2026 Adrian Stillwell. All rights reserved.

## Pages

| Page | Used on | What it does |
|---|---|---|
| `index.html` | Anywhere | All boards with live scores, Score / Big screen buttons, recent results |
| `score.html?board=1` | Tablet at the oche | Board PIN, then 301/501/701 scoring, legs and sets, checkouts, stats, undo |
| `tv.html?board=1` | TV for one board | Big live scoreboard with "Game shot" banners |
| `tv.html` | TV for the room | Every board on one screen |
| `admin.html` | Club admin | Club name, colours, logo, boards and their PINs, admin PIN, all the links |

## Set up (about 10 minutes)

**Turpin's IBC: steps 1 and 2 are already done** – the DartsLive Supabase project (London) is set up and
`config.js` is filled in. Start at step 3.

1. **Database** – create a new Supabase project. Open *SQL Editor → New query*, paste all of
   `supabase/schema.sql` and press *Run*.
2. **Connect the site** – in Supabase open *Project Settings → API* and copy the **Project URL** and the
   **publishable (anon) key** into `config.js`. The publishable key is safe to put in the site; PINs are
   checked inside the database.
3. **Publish** – push this folder to GitHub and link the repo to a new Netlify site (or drag the folder
   onto Netlify). No build step is needed.
4. **First visit to `admin.html`** – choose the admin PIN. Do this straight after publishing: until an
   admin PIN exists, the first person to open the page can set it.
5. In Admin, set your club details and logo, then give each board a PIN (4+ digits).
6. On each tablet open `score.html`, tap which board it is (Board 1, 2 or 3), enter that board's PIN once,
   and add it to the home screen. The tablet remembers its board and PIN; change it from *Menu → Change board*.
   On each TV open the `tv.html` link from Admin and press *Full screen* (move the mouse to show the button).

## How it works

- Each tablet keeps the match on the device and sends the board to Supabase after every visit, so a
  dropped connection never loses the match; it resends when the signal returns.
- All tablets share one database: three boards come set up, and you can add more in Admin.
- Only one tablet can score a board at a time. If a second tablet opens a board that's in use it is asked
  whether to take over; the first tablet then stops and says so. So a tablet set to the wrong board can't
  overwrite another board's match.
- If a tablet dies, open the same board on another tablet with the PIN and choose **Carry on**.
- Big screens get live updates instantly and also refresh every 30 seconds as a safety net.
- 8 wrong PINs in 10 minutes locks that board (or admin) for 10 minutes.
- Finished matches are saved to `results` and shown on the home page.

## For another club

Give them their own Supabase project and Netlify site, run the same schema, and they set their own
name, colours and logo in Admin. Screens show the club's name first and "Powered by DartsLive".
