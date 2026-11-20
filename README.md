# Keystone CRM dashboard

Owner dashboard for the Keystone Overseas B2B outreach CRM. It uses the
[Gentelella v4](https://github.com/ColorlibHQ/gentelella) admin look, reads live
data from the existing Supabase project, and sits behind a password.

This is a working prototype. It is separate from the caller app in
`keystone-2026/crm` and does not change it or the database.

## What it shows

| Screen | Contents |
| --- | --- |
| Sign in | One password field, on a liquid-glass card |
| Dashboard | Totals, call outcomes, activity chart, recent call notes, eager centers, follow-up queue, districts, carriers, caller hubs |
| Centers | Sortable, searchable, filterable table of every center; click a row for its call notes; CSV export |

Every number comes from the `b2b_partners` table. The app only reads; it never
writes. Panels for call logs, the proposal review queue and students say
"No data yet" until those tables have rows.

"Called" means a center's status is no longer `new`. Activity is counted from
the dated call notes stored on each center.

## Run it locally

```bash
npm install
cp .env.example .env.local   # then set DASHBOARD_PASSWORD
npm run dev                  # http://localhost:5173
```

Other commands:

```bash
npm test         # unit tests for the data calculations
npm run build    # type-check and build into dist/
npm run preview  # serve the built app, including the sign-in API
```

## Deploy to Vercel

1. In Vercel, choose **Add New → Project** and import this repository.
2. Leave the detected settings as they are (framework Vite, output `dist`).
3. Under **Environment Variables**, add `DASHBOARD_PASSWORD` with the password.
4. Deploy.

`vercel.json` already routes every page to the app and leaves `/api/*` to the
sign-in functions. Changing `DASHBOARD_PASSWORD` later signs everyone out; redeploy
after changing it.

## How sign-in works

`api/login.js` compares the submitted password with `DASHBOARD_PASSWORD` on the
server and sets a signed, HTTP-only cookie that lasts 12 hours. The password is
never in the repository or in the browser code.

## Security limits to know about

- **The sign-in hides the screens, not the data.** The browser reads Supabase
  directly with the project's publishable key, and the database currently allows
  public read and write on every table. Until row-level security is tightened,
  anyone with that key can read the data without signing in here.
- **A short numeric password can be guessed.** Failed attempts are slowed down,
  but there is no lockout. Use a longer password if the address becomes known.

## How it is built

- React 19, Vite 8, TypeScript.
- `src/styles/gentelella/` is Gentelella v4's SCSS, unmodified. Pages reuse its
  markup and class names, so the look is the template's own. `src/styles/app.scss`
  adds a small layer on top.
- Charts use ECharts with the same options as Gentelella's dashboard.
- [liquid-glass-react](https://github.com/rdev/liquid-glass-react) renders the
  sign-in card, top bar, menus and the center pop-up. The bending effect shows in
  Chrome and Edge; Safari and Firefox show frosted blur.
- Inter and Noto Sans Bengali are bundled, so nothing loads from a font CDN.

## Credits

- Gentelella v4 © Aigars Silkalns & Colorlib, MIT. Licence text:
  `src/styles/gentelella/LICENSE.txt`.
- liquid-glass-react © Max Rovensky, MIT.
- ECharts, Apache-2.0.
