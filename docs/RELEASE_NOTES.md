# Heist Duo 1.0.0, CrazyGames Basic launch build

## Upload
- File: `release/heist-duo-crazygames-1.0.0.zip` (`npm run release`). `index.html` sits at the zip root and every path is relative.
- 29 files, 7.16 MB unpacked, 2.37 MB initial download, 1.99 MB zipped (budgets: 20 MB target, 50 MB hard limit, 1,500 files).
- **Lobby size: 8 players** (4 duos of 2). Empty duo slots are filled by bots.
- Settings to choose on upload: multiplayer game with a single-player component (bots), saves progress (Data module), no ads, no in-game purchases.

## What's in it
- An open-city heist loop: rob enemy shops, carry the money bag home, deposit it, upgrade your shop (Levels 1 to 10), and defend your own shop.
- Duos: play with a friend or with a bot partner. Bot duos run their own shops and rob yours.
- Cars with handbrake drift, four weapons with aim, recoil and spread, health regen, kill feed and hit markers.
- Offline income and offline raids: your shop earns while you are away, and other players can rob its stored vault.
- Desktop (mouse and keyboard, key rebinding) and mobile (touch controls, low quality tier, rotate-to-landscape hint).
- Tutorial straight into gameplay, minimap with a pulse on the nearest enemy, and a card for nearby enemy shops.
- CrazyGames SDK v3: loading and gameplay events, user account and username, Data module saves, invite links, Update Room, instant multiplayer, settings (mute). Details in `docs/CRAZYGAMES_QA.md`.

## Known limits
- **Online play across devices is not live yet.** Rooms connect inside one browser only. Cross-device play needs the Supabase backend and a TURN server, which wait until online multiplayer testing starts (`docs/BACKEND.md`).
- Progress is saved per browser (local mock backend) until the Supabase backend is switched on.
- Ads are built in but switched off (`FEATURE_FLAGS.adsEnabled`).
- Economy, weapons, vehicles and the map layout use placeholder values, because the Roblox scripts and map were not available. See the placeholder list in `ASSETS.md`.
- Some art is a placeholder: the Level 1 shop reuses the Level 2 model, and cars, weapons, characters and audio are generated in code.

## Testing done
- 43 unit tests, 33 browser checks (desktop, driving, combat, mobile, two-tab co-op over BroadcastChannel and WebRTC, CrazyGames SDK events with a recording fake).
- The release zip was unpacked and booted with the CrazyGames SDK unreachable: no errors and no missing files.
- Not done yet: a run inside the CrazyGames QA tool (needs a developer account and game entry).
