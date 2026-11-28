# Developing YTGuide

Use the bundled channel lineup to work on the guide, filters and player without signing in. To develop subscription import or saved schedules, connect your own Firebase project and Google account.

## Run the guide locally

Use Node.js 24.12 or newer for the locked Firebase packages. The commands below were checked with Node.js 24.22.3 and Bun 1.4.5. From the repository root, install the locked dependencies and start Vite.

```sh
bun install --frozen-lockfile
bun run dev
```

Open the local URL printed by Vite (normally `http://localhost:3000`). Enter `MKBHD` in **Filter channels or videos...**. The guide should narrow to the Marques Brownlee row. Select a program to update the **Now Previewing** title. The embedded player also needs access to YouTube.

## How the guide is assembled

| Component | What it does |
| --- | --- |
| [Guide data](../../../src/data/guideData.ts) | Computes six slots from the device's local half-hour. Each station fills the window in sequence, repeating programs when needed and trimming the final block to fit. |
| [YouTube import](../../../src/services/youtubeService.ts) | Reads subscriptions, looks up recent uploads and maps video runtimes to guide blocks. Keeps a separate runtime label for the preview. |
| [Main view](../../../src/App.tsx) | Combines the selected feed with personal channels, filters the rows and points the embedded player at the selected video. After sign-in, Firestore listeners update the channel list and scheduled lineup. |
| [Scheduling form](../../../src/components/ScheduleModal.tsx) | Prefills the selected program and collects its station, time, duration and optional note. The main view writes the appointment to Firestore. |

## Configure account features

1. Register a web app in your development Firebase project. Copy its web configuration into `firebase-applet-config.json` in your checkout. Set `firestoreDatabaseId` to the exact ID of your development database. The app passes this ID to `getFirestore`. [Firebase initialization](../../../src/firebase.ts)
2. Enable the Google sign-in provider in Firebase Authentication. Add your development host to the project's authorized domains, including `localhost` if needed. The app opens Google's consent screen in a popup. [Firebase Google sign-in guide](https://firebase.google.com/docs/auth/web/google-signin)
3. Enable YouTube Data API v3 in the same Google Cloud project. Configure the OAuth consent screen for the read-only YouTube scope, and add your account as a test user if the app uses external testing mode. The browser uses the resulting access token to read subscriptions and video metadata. [YouTube API setup](https://developers.google.com/youtube/data/getting-started)
4. Apply the repository's Firestore rules to the development database you selected. The client queries `channels` and `schedules` by the signed-in user's ID. The rules require a verified email and restrict reads and writes to the owner. [Firestore rules](../../../firestore.rules)

The Firebase web configuration ships in the browser bundle. Keep service-account keys and OAuth client secrets out of that file. The app keeps the YouTube access token in memory. [Authentication code](../../../src/firebase.ts)

| Setting | Where it applies |
| --- | --- |
| `DISABLE_HMR` | Setting the process environment variable to `true` disables hot module replacement and file watching. Leave it unset for local development. |
| `GEMINI_API_KEY`, `APP_URL` | These are placeholders in `.env.example`. The current guide reads neither value. You can run it without an environment file. |

## Build and test

| Command | What to check |
| --- | --- |
| `bun run lint` | Runs the TypeScript compiler with `--noEmit`. A successful type check exits without diagnostics. |
| `bun run build` | Bundles the site into `dist/`. |
| `bun run preview` | Serves the last build. Open the local URL it prints and repeat the guide filter check. |

The Firestore test file exports 12 fixtures with expected permission outcomes. To execute them, a test runner must load the rules in the Firestore emulator and assert each outcome. The repository currently has neither an emulator configuration nor a test script. [Fixtures](../../../firestore.rules.test.ts) · [Security specification](../../../security_spec.md) · [Firebase rules testing guide](https://firebase.google.com/docs/firestore/security/test-rules-emulator)

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| The Google popup is blocked or reports an unauthorized domain | Allow sign-in popups for the development host and check its entry in Firebase Authentication's authorized domains. |
| After reloading, saved slots are visible but subscriptions need reconnecting | Select **Connect YouTube Feed** to obtain a fresh in-memory token. Firebase can remember the account across reloads. |
| YouTube reports an API access error | Check the error shown in the guide, the enabled YouTube Data API, and consent for the read-only YouTube scope. |
| A Firestore read or save reports insufficient permissions | Check the account's verified-email status, the configured database ID, and the rules applied to that database. |
| Local edits appear only after a restart | Check the environment of the Vite process. Unset `DISABLE_HMR` and restart the dev server. |
| npm reports a peer dependency conflict between Vite and esbuild | Use `bun install --frozen-lockfile` with the committed Bun lockfile. |

[Project overview](../../../README.md) · [Using the guide](../usage/README.md)
