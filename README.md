# TubeGuide EPG

TubeGuide EPG turns YouTube videos into a scrolling TV guide. Browse the built-in stations as a guest, or sign in with Google to build a guide from your subscriptions and save a personal viewing lineup.

[Quick start](#quick-start) · [Viewer guide](docs/readme/usage/README.md) · [Developer guide](docs/readme/development/README.md)

## See it in action

![Live Guide showing station call signs, program titles and six half-hour columns](docs/readme/assets/guide.webp)

Read across a station row to see its next three hours. A program that spans two columns occupies an hour in the guide. Select its title to see the actual video runtime.

## Key capabilities

- Find a program by creator, call sign, title or genre. Select a block to tune the YouTube preview.
- Bring recent uploads from your subscriptions into the grid. The **Recommendations** view also includes popular videos when available.
- Reserve a 30-, 60- or 90-minute viewing slot, add a note and mark the appointment watched in **Scheduled Lineup**. Open the [illustrated scheduling walkthrough](docs/readme/usage/README.md#schedule-a-video).

<details>
<summary>See the viewing scheduler</summary>

![Viewing scheduler with a selected program, station, airtime and duration, plus the guest sign-in prompt](docs/readme/assets/schedule.webp)

</details>

## Quick start

With Node.js 24.12 or newer and Bun installed, run these commands from a terminal.

```sh
git clone https://github.com/otey247/YTGuide.git
cd YTGuide
bun install --frozen-lockfile
bun run dev
```

Open the local address Vite prints (normally `http://localhost:3000`). In **Live Guide**, enter `MKBHD` in **Filter channels or videos...**. The grid narrows to Marques Brownlee. Select another program in the row and its title appears under **Now Previewing**.

## Prerequisites and compatibility

| To do this | You need |
| --- | --- |
| Run the guest guide | Git, Node.js 24.12 or newer, Bun and a browser. The build was checked with Node.js 24.22.3 and Bun 1.4.5. |
| Play a preview | A browser that can reach YouTube and a video that permits embedding. |
| Import subscriptions or save appointments | A Google account and a configured Firebase project. Subscription import also needs YouTube Data API v3. See the [account setup guide](docs/readme/development/README.md#configure-account-features). |

## Architecture

```mermaid
flowchart LR
    lineup["Built-in stations"] --> guide["React guide in the browser"]
    guide -->|Google sign-in| auth["Firebase Authentication"]
    auth -->|YouTube access token| guide
    guide <-->|Subscriptions and video metadata| api["YouTube Data API v3"]
    guide <-->|Personal channels and schedules| db["Cloud Firestore"]
    guide -->|Selected video| player["Embedded YouTube player"]
```

The guide aligns each station's programs to six half-hour slots on the viewer's local clock. When a subscription import returns channels, they take the place of the built-in stations. Personal custom channels are appended to either lineup. [How the guide is assembled](docs/readme/development/README.md#how-the-guide-is-assembled)

## Development and testing

Run `bun run lint` for the TypeScript check and `bun run build` to produce the site in `dist/`. Run `bun run preview` to open that build locally. The repository also contains 12 Firestore rules fixtures. Running them requires an emulator test harness. [Developer checks and troubleshooting](docs/readme/development/README.md#build-and-test)

## Configuration and security

The guest guide works with the checked-in web configuration. For a separate deployment, point the Firebase web app and named Firestore database at your own project. The app requests read-only YouTube access and keeps the access token in memory. The supplied Firestore rules restrict personal channels and schedules to their verified owner. [Firebase initialization](src/firebase.ts) · [Firestore rules](firestore.rules)

## Documentation and support

- Tune a station, reconnect a feed, schedule a video or add a channel. [Viewer guide](docs/readme/usage/README.md)
- Configure integrations, check a build and diagnose import or sign-in problems. [Developer guide](docs/readme/development/README.md)
- Report a problem with steps to reproduce it. Include the view you were using and whether you were browsing as a guest. [Issue tracker](https://github.com/otey247/YTGuide/issues)

## Contributing

Open a pull request describing what changed and how you checked it. For a change to the guide or scheduler, include a screenshot of the affected view. [Pull requests](https://github.com/otey247/YTGuide/pulls)

## License

The repository has no top-level license file. The main React component carries an Apache-2.0 SPDX identifier. [Component header](src/App.tsx)
