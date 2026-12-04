# CrazyGames QA checklist (P10)

Checked against the CrazyGames HTML5 SDK v3 docs (docs.crazygames.com/sdk/html5-v3, read 2026-12-04)
and the multiplayer requirements page. "Verified" means covered by `npm test` or `npm run e2e`
(section 7 of the e2e run replaces the SDK script with a recording fake).

Status: ✅ done and verified · ⏳ waiting for online multiplayer testing (needs Supabase/TURN, not requested yet)

## SDK basics
| Requirement | Status | How |
|---|---|---|
| SDK v3 script `https://sdk.crazygames.com/crazygames-sdk-v3.js` loaded | ✅ | Loaded by `CrazyGamesPlatform.init()` only in `npm run build:crazygames` builds (or `?platform=crazygames`) |
| `await SDK.init()` before any other SDK call | ✅ | e2e: `init` is the first call (this caught `loadingStart` running too early, fixed) |
| `environment === 'disabled'` (other domains) does not break the game | ✅ | Unit test: behaves like the local platform |
| `loadingStart` / `loadingStop` around the initial load | ✅ | e2e order: init, loadingStart, loadingStop, gameplayStart |
| `gameplayStart` when play starts, `gameplayStop` on every break (menus, hidden tab, round end, ads) | ✅ | e2e: opening a menu sends gameplayStop, closing sends gameplayStart; calls are de-duplicated |
| `happytime` used sparingly | ✅ | Only on shop upgrades to Level 5 and above |
| Every SDK call guarded (no crash if a member is missing) | ✅ | `safe()` wrapper and optional members |

## User and data
| Requirement | Status | How |
|---|---|---|
| CrazyGames username shown in game | ✅ | Display name comes from `user.getUser().username` |
| Guest play without an account | ✅ | Falls back to a local guest id |
| Account id taken from the user token, never trusted on the client | ✅ | Client reads `userId` from the token only as a hint; the Edge Function verifies RS256 against `https://sdk.crazygames.com/publicKey.json` and re-fetches the key once on failure |
| Guest progress merges into the account on first login | ✅ | Unit test (GameServer) |
| Small saves use the Data module (`getItem` / `setItem`, 1 MB limit) | ✅ | Settings and guest id only; game progress lives in the backend |
| Auth listener | ✅ | Hooked if present; docs say login reloads the game when the Data module is used |

## Multiplayer
| Requirement | Status | How |
|---|---|---|
| Update Room: `roomId`, `isJoinable`, `inviteParams` | ✅ | Sent when a room starts; `leftRoom()` on page hide |
| Instant multiplayer: start straight into a new private room, joinable at once | ✅ | e2e: `isInstantMultiplayer` true → hosts a room and reports it joinable |
| Invite link from the SDK (`inviteLink({ coop })`) | ✅ | e2e: co-op link is the SDK link |
| Joining from an invite (`getInviteParam` / `inviteParams`) skips onboarding | ✅ | `coop` invite param puts the player straight into that room |
| Room join listener while already playing | ✅ | Reloads into the friend's room (if the SDK exposes `addJoinRoomListener`) |
| Players actually connect across devices | ⏳ | Needs online signaling (Supabase) and TURN. Today rooms connect within one browser only |
| Lobby size noted for upload | ✅ | 8 players (4 duos) per room; noted again in the P11 release notes |
| Chat disabled by setting, moderation | ✅ | No chat of any kind in the game (`freeTextChat: false`) |

## Ads
| Requirement | Status | How |
|---|---|---|
| Ads behind a flag, off for the Basic launch | ✅ | `FEATURE_FLAGS.adsEnabled = false`; e2e and unit tests confirm no `requestAd` |
| When enabled: gameplayStop during ads, resume only if play was running | ✅ | Implemented and unit tested through the fake SDK |
| Every placement is a named constant | ✅ | `src/content/adPlacements.ts` |

## Mobile, performance and size
| Requirement | Status | How |
|---|---|---|
| Relative paths only | ✅ | `vite base './'`; `scripts/size-budget.mjs` fails the build on absolute paths |
| Initial download ≤ 20 MB target (50 MB hard) | ✅ | 3.62 MB initial, 8.41 MB total |
| ≤ 1,500 files | ✅ | 44 files |
| Touch controls, safe areas, no page scroll or text selection | ✅ | e2e mobile section; `touch-action: none`, safe-area insets |
| Portrait phones asked to rotate | ✅ | Rotate overlay in portrait on touch screens |
| Low quality tier on phones | ✅ | e2e: mobile starts on the low tier |
| No external requests except the SDK | ✅ | Only `sdk.crazygames.com` is referenced |
| Right-click menu blocked in game | ✅ | `InputManager` prevents `contextmenu` |
| In-game purchases | ✅ | Off (`iapEnabled: false`); interface stub only |

## Before submitting
- Run `npm run build:crazygames` and upload `dist-crazygames/` (P11 adds the zip).
- Open the build in the CrazyGames QA tool (`SDK.isQaTool`) and check the gameplay and loading events show up there.
- Online rows (⏳) turn green after online multiplayer testing.
