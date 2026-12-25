<p align="center">
  <img src="public/icon.svg" width="88" alt="">
</p>

<h1 align="center">Ordi</h1>

<p align="center">
  Your <strong>contracts, insurance policies and subscriptions</strong> in one place:<br>
  what you pay each month, and when you have to cancel.
</p>

<p align="center">
  <a href="#android-app">Android app</a> ·
  <a href="#sync-with-your-own-server">Host it yourself</a> ·
  <a href="#run-it-from-source">Source code</a> ·
  <a href="#made-with-ai">Made with AI</a> ·
  <a href="#credits">Credits</a>
</p>

![Overview on a desktop screen: monthly costs, costs by category and upcoming deadlines](docs/screenshots/desktop-overview.png)

<p align="center">
  <img src="docs/screenshots/phone-overview.png" width="23%" alt="Overview on a phone, light theme">
  <img src="docs/screenshots/phone-insurance.png" width="23%" alt="List of insurance policies with cancellation dates, dark theme">
  <img src="docs/screenshots/phone-subscriptions.png" width="23%" alt="List of subscriptions, pure black theme">
  <img src="docs/screenshots/phone-edit.png" width="23%" alt="Form for editing an electricity contract">
</p>

<p align="center">
  <sub>Overview (light), insurance (dark), subscriptions (black) and editing an entry.<br>
  The screenshots show the fictional sample data that comes with the app.</sub>
</p>

## Features

- **Three categories**, each with its own types: contracts (electricity, gas, internet, …),
  insurance (legal protection, health, liability, …) and subscriptions (Netflix, Prime Video,
  Google One, …). Anything that is missing can be added as a custom type.
- **Overview**: monthly and yearly cost, the split by category, your most expensive entries,
  and upcoming cancellation deadlines, renewals and payments.
- **Deadlines worked out for you** from the end of the term, the notice period and the
  renewal period.
- **Reminders** before a deadline, as a notification on your phone or in your browser.
- **Three themes**: light, dark and pure black (for OLED screens), or follow the system.
- **English by default**, German included. More languages are one file each.
- **Profiles**: keep entries for different people or homes apart, such as your parents or a second
  household, and view one profile or all of them together.
- **Suggestions from your bank transactions**: from a file of your online banking, or automatically through
  your own server. You decide what to add.
- **Private by design**: no account needed, no tracking, no ads. Data stays on the device and can be
  exported and imported as a JSON backup.
- **Optional sync with your own server**: keep phone and website in sync through a small Ordi
  server that you host yourself. There is no central server; everyone runs their own. One server
  can have several accounts, for example for family members.

Ordi runs as a **website** that can be installed as an app from the browser, and as a native
**Android app** built from the same code.

### Reminders

Switch them on under **Settings > Reminders**, on each device where you want them. Ordi then reminds you
7 to 90 days before a cancellation deadline or the end of an entry, and again 7 days and 1 day before.
Reminders for payments are optional. They arrive from 9:00 in the morning, for all profiles.

- **Android app**: the phone plans the reminders itself. No server and no internet connection needed.
- **Browser**: your own Ordi server sends them, so you have to be signed in, and the page must use HTTPS.
  They also arrive while Ordi is closed. On iPhone and iPad, add Ordi to the Home Screen first.

Browser reminders travel through the push service of the browser maker (Google, Mozilla, Apple or
Microsoft). They are encrypted, so that service cannot read them. The server needs outgoing internet access
for this.

## Android app

Ordi is also available as an Android app for version 8.0 and newer. It is not in the Play Store.

1. On your phone, open the [latest release](https://github.com/KaZo58/ordi/releases/latest) and download
   the file `ordi-<version>.apk`.
2. Open it. Android asks once whether your browser may install apps from this source; allow it.
3. To update, install the newer file over the old one. Your entries are kept. The app can look for new
   versions under **Settings > App updates**, on request or once a day.

The app uses internet access only for your own sync server and, if you want, to look for updates on GitHub.
The automatic check is off by default. The app asks for permission to show notifications when you switch
reminders on.
Android's automatic cloud backup is switched off for Ordi, so your entries stay on the phone. Use the
JSON backup in the settings, or your own server, before you change phones.

The app was tested in an emulator with Android 15, not yet on many real phones. Please open an issue if
something does not work on yours.

If you do not want to install an APK, open the website in Chrome and choose **Install app**.

## Run it from source

Requirements: [Node.js](https://nodejs.org) 22.18 or newer. Download or clone this repository, then
run this in its folder:

```sh
npm install
npm run dev        # start the app at http://localhost:5173
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server with live reload |
| `npm run build` | Type-check and build the website into `dist/` |
| `npm run preview` | Serve the built website locally |
| `npm test` | Run the unit tests |
| `npm run server` | Start the sync server (serves `dist/` too, if built) |
| `npm run licenses` | Regenerate the open-source licence list |
| `npm run icons` | Regenerate the app icons from the artwork in `scripts/generate-icons.mjs` |
| `npm run android:sync` | Build the website and copy it into the Android project |
| `npm run android:open` | Open the Android project in Android Studio |

## Publishing the website

`npm run build` produces a static site in `dist/`. Upload that folder to any static host
(GitHub Pages, Netlify, Cloudflare Pages, your own web space). It works from any path, needs no
server-side code, and must be served over HTTPS for the "install app" option and offline use.

## Building the Android app

The Android app is the same web app inside a native shell
([Capacitor](https://capacitorjs.com)). The project lives in `android/`.

1. Install [Android Studio](https://developer.android.com/studio) (it brings the Android SDK).
2. Run `npm run android:sync`, then `npm run android:open`.
3. In Android Studio, press **Run** to start the app on a phone or an emulator, or use
   **Build > Generate Signed App Bundle / APK** for a release build.

The version comes from `package.json`. To sign a release build from the command line, set
`ORDI_KEYSTORE` (path to your key store, with a key named `ordi`) and `ORDI_KEYSTORE_PASSWORD`, then
run `./gradlew assembleRelease` in `android/`.

If you publish your own version, give it its own application id, because `io.github.kazo58.ordi`
belongs to this project. Change `appId` in `capacitor.config.ts`, `namespace` and `applicationId` in
`android/app/build.gradle`, the two ids in `android/app/src/main/res/values/strings.xml`, and
the package of `MainActivity.java` (including its folder).

## Sync with your own server

Ordi has no central server. If you want the same data on your phone and on the website, you run
a small Ordi server for yourself, or use an account on the server of someone you trust. It stores
the entries in files and also serves the website, so one server gives you both.

### 1. Start the server

**With Docker** (recommended). The image is made for 64-bit PCs and servers (`amd64`) and 64-bit ARM
boards such as the Raspberry Pi (`arm64`):

```sh
docker run -d --name ordi --restart unless-stopped \
  -p 8080:8080 -v ordi-data:/data ghcr.io/kazo58/ordi:latest
docker logs ordi             # shows name and password after the first start
```

Or with Docker Compose, using [docker-compose.yml](docker-compose.yml) from this repository:

```sh
docker compose up -d
docker compose logs ordi     # shows name and password after the first start
```

To update, run `docker compose pull` and `docker compose up -d`. Your data is kept in the volume.

**Without Docker** (Node.js 22.18 or newer):

```sh
npm install
npm run build
npm run server               # prints name and password on the first start
```

| Setting | Default | Meaning |
| --- | --- | --- |
| `PORT` | `8080` | Port to listen on |
| `HOST` | `0.0.0.0` | Address to listen on |
| `DATA_DIR` | `./data` (`/data` in Docker) | Where the accounts and their data are kept |
| `ORDI_ADMIN` | `admin` | Name of the first account. Only used on the very first start |
| `ORDI_ADMIN_PASSWORD` | generated | Password of the first account, at least 10 characters. Only used on the very first start. When not set, a random one is generated and shown once in the log |

### 2. Make it reachable over HTTPS

The Android app only connects over HTTPS. Two simple ways:

- **Only for you, not on the public internet:** install [Tailscale](https://tailscale.com) on the
  server and your phone, then run `tailscale serve --bg 8080` on the server. Your server is then
  reachable at `https://<machine>.<tailnet>.ts.net` from your own devices only.
- **Public address with your own domain:** put a reverse proxy in front of it. With
  [Caddy](https://caddyserver.com), which gets the certificate automatically, the whole
  configuration is:

  ```
  ordi.example.com {
      reverse_proxy localhost:8080
  }
  ```

### 3. Sign in on your devices

Open the website from your server (or any copy of Ordi, including the Android app), go to
**Settings > Account and sync**, enter the server address, account name and password, and press
**Sign in**. Do the same on every device. Entries already on a device are merged with those in the
account. Devices stay signed in until you sign out.

From then on, changes are sent a moment after you make them, and each device fetches news when
it starts, when it comes back to the foreground and every few minutes. If the same entry is
changed on two devices, the later change wins; deletions are synced too.

### Accounts

The first account is the administrator. Under **Settings > Accounts on this server** it can

- create accounts for other people. The server makes a random password for each new account and
  shows it once, so you can pass it on;
- reset a forgotten password. This makes a new random password and signs out all devices of that
  account;
- delete an account together with its data on the server.

Everyone can change their own password under **Settings > Account and sync**. Accounts cannot see
each other's entries in Ordi. If you only want to keep things apart for yourself, use profiles
instead: they belong to one account and need no extra sign-in.

If the administrator password is lost, set a new random one on the server:

```sh
docker exec ordi node server/index.js reset-password admin    # Docker
node server/index.js reset-password admin                     # without Docker
```

### Bank accounts

**Without a server**, open **Settings > Bank accounts** and choose a file with transactions that you
downloaded in your online banking: CSV, CAMT or a ZIP archive with these. Ordi reads it on your device
only and does not store it.

**With your own server**, Ordi can show balances and transactions of your bank accounts. It fetches them, read only,
through [Enable Banking](https://enablebanking.com), a licensed service that is free for your own
accounts and individual non-commercial use. The server needs an HTTPS address.

1. Sign in to Ordi as the administrator and open **Settings > Bank accounts**. Three steps lead
   you through the setup, with the texts for the form at Enable Banking ready to copy.
2. Create an account at Enable Banking and add an application of the type **Production**. Let the
   browser generate the key, and enter the redirect address.
3. Choose **Activate by linking accounts** and link every account you want to see. Ordi can only
   read accounts that are linked there, also those of other people on your server.
4. Choose the downloaded key file in Ordi, then connect your bank. You sign in on the page of the bank.

Banks allow access for up to 180 days; after that, connect the bank again. How far back the
transactions go depends on the bank. New ones are fetched when you press **Refresh**.

In both cases, Ordi looks for regular payments in the transactions and suggests them as contracts, insurance
or subscriptions. You choose which ones to add and can correct how they are sorted. Ordi
remembers corrections. Companies it knows but that were paid only once, irregularly or not for a while
are listed separately as uncertain. Payments between your connected accounts, shopping and savings plans are left
out. This happens on your device; only your corrections are stored, on your server if you have one.

The key (`bank.json`) and the transactions (folder `bank`) are stored unencrypted in the data folder.
The app does not keep transactions on the device, and they are not part of the JSON backup.

### Updating from version 0.3 or older

Older versions had one access token instead of accounts. On the first start, the server moves your
entries to the account `admin`, and your **access token becomes its password**. Devices that are
already connected stay connected. Change the password afterwards, and turn on **Sign out all other
devices** if someone else may know the old token. Update the app on all your devices: older apps
keep syncing, but editing an entry in one of them moves it back to the default profile.

### Good to know

- Anyone who knows the address, an account name and its password can read and change the entries of
  that account, so use generated passwords. After 10 wrong passwords, an account name is blocked
  from signing in for up to 15 minutes; devices that are signed in are not affected.
- Passwords are stored as hashes. Entries are not encrypted on the server: whoever runs it can
  technically read them.
- Back up the whole data folder like any other file. The JSON backup in the app still works as before.
- Settings such as theme, language and currency stay per device.
- Device clocks should be roughly correct, because the newest change wins.

## Project layout

```
src/
  data/catalog.ts     the selectable types per category
  data/sample.ts      fictional sample data for new users
  i18n/               translations (en.ts is the source, de.ts must have the same keys)
  lib/calc.ts         costs, terms, deadlines, upcoming events
  lib/dates.ts        calendar-date maths
  lib/storage.ts      saving, loading and validating data and backups
  lib/platform.ts     differences between browser and Android
  lib/sync.ts         talking to the sync server
  state/sync.tsx      when to sync
  state/store.tsx     app state
  components/, pages/ the user interface
  styles.css          all styling, including the three themes
public/               icon, web app manifest, service worker
scripts/              licence list, icon and test helpers
server/               the self-hosted sync server (Node.js, no dependencies)
shared/               merge rules and password generator, used by both the app and the server
docs/screenshots/     the pictures in this README
licenses/             licence texts of the Android components and company names
android/              the Android project (generated by Capacitor, then customised)
```

### Adding a type

Add an entry to the right list in `src/data/catalog.ts`. A generic type needs an id, an icon
and a translation named `type.<id>` in every file in `src/i18n/`. A named service is added with
the `brand(...)` helper and is shown as plain text.

### Adding a language

Copy `src/i18n/de.ts`, translate the values, and register the language in `src/i18n/index.ts`
and in `LANGUAGES` in `src/types.ts`. TypeScript reports any key that is missing.

## Made with AI

Ordi was built with [Claude](https://claude.com), the AI model by
[Anthropic](https://www.anthropic.com), working in
[Claude Code](https://claude.com/claude-code). The models used were Claude Fable 5.2,
Claude Opus 5.5 and Claude Opus 5.6.

- **KaZo** came up with the idea, set the requirements, made the product decisions
  and runs the app.
- **Claude** wrote the source code, the tests, the English and German texts, the app icon and this
  documentation.

The calculations, the backup format, the merge rules and the sync server have automated tests
(`npm test`). Even so, AI-written code can contain mistakes. Please check important dates against
your contract, and look at the code yourself before you put a server on the public internet.

## Credits

Ordi stands on the work of many open-source projects. Thank you to everyone who maintains them.

**Part of the app**

| Project | Used for | Licence |
| --- | --- | --- |
| [React](https://react.dev) | User interface | MIT |
| [Lucide](https://lucide.dev) | All icons except the Ordi icon; some are derived from [Feather](https://feathericons.com) | ISC, Feather icons MIT |
| [Capacitor](https://capacitorjs.com) with the Filesystem and Share plugins | Android app, saving and sharing backups | MIT |
| [tslib](https://github.com/Microsoft/tslib) | Helper code used by Capacitor | 0BSD |
| [AndroidX](https://developer.android.com/jetpack/androidx), [Kotlin](https://kotlinlang.org), [Guava](https://github.com/google/guava), JetBrains and [JSpecify](https://jspecify.dev) annotations | Android app only | Apache-2.0 |

**Used to build and run it**

| Project | Used for | Licence |
| --- | --- | --- |
| [TypeScript](https://www.typescriptlang.org) | Language and type checks | Apache-2.0 |
| [Vite](https://vite.dev) with its React plugin | Development server and build | MIT |
| [Vitest](https://vitest.dev) | Tests | MIT |
| [sharp](https://sharp.pixelplumbing.com) | Drawing the app icons | Apache-2.0 (its libvips library: LGPL-3.0-or-later) |
| [Node.js](https://nodejs.org) | Build tools and sync server | MIT |
| [Gradle](https://gradle.org) | Android build; its wrapper is included in `android/` | Apache-2.0 |
| [Docker](https://www.docker.com) | Optional way to run the server | |

The exact versions, copyright notices and licence texts of the software inside the app are in
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) and in the app under
**Settings > Open-source licences**. Both are generated by
`npm run licenses`, which runs automatically before every build.

The names of companies in `src/data/companies.json` come from the company directory of
[Datenanfragen.de](https://github.com/datenanfragen/data) (CC0 1.0) and from the
[Name Suggestion Index](https://github.com/osmlab/name-suggestion-index) of the OpenStreetMap community
(BSD 3-Clause). Thank you!

Ordi loads no web fonts and uses no stock images. The Ordi icon was made for this project.

### Trademarks

Names of third-party services that can be selected in the app are trademarks of their
respective owners. They appear as plain text only, to describe which service an entry refers
to. Ordi does not use their logos; every type is shown with a generic Lucide icon. The names of the
tools listed above, and Claude and Anthropic, are trademarks of their owners as well. Ordi is not
affiliated with, sponsored by or endorsed by any of these companies.

## Disclaimer

Deadlines are calculated from the dates you enter and are only a reminder. Ordi does not give
legal or financial advice. Always check the terms of your contract.

## Licence

Ordi is free software under the [GNU Affero General Public License, version 3](LICENSE), © 2026 KaZo,
with the additional terms in [NOTICE](NOTICE). In short:

- You may use, change and share Ordi, also commercially.
- Keep the copyright notice and name the author where users can see it: “Based on Ordi by KaZo”, with a
  link to <https://github.com/KaZo58/ordi>.
- Mark changed versions as changed.
- If you pass on a version or let others use a changed one over a network, give them its complete
  source code under the same licence.

Only the licence text itself is binding. Versions up to and including 0.6.0 were published under the MIT
licence.

The open-source software used by Ordi keeps its own licences, see [Credits](#credits).
