# Terpsi Desktop Companion

Terpsi is a 3D desktop companion built with Electron, React, Three.js, and native OS audio capture. It dances in real time to your system music, performs 100+ interactive and full-skeleton motions, chats with customizable personas and offline voice wake words, extends capabilities through an RPG-style skill tree, and adapts to your OS language with live switching between English, Simplified Chinese, and Japanese.

![Terpsi built-in 3D avatars lineup](docs/screenshots/avatars-lineup.png)

## Highlights

- **Four built-in 3D avatars** include Lacrimosa, Shibahu, Hitori Gotou, and Nanally. All four have full-body animation, 30 articulated finger joints, hair and clothing physics, and foot IK. All except Shibahu also support facial expressions.
- **Custom Model Import & Embedded Full-Skeleton Playback**: Drag or import self-contained `.vrm`, `.glb`, or `.gltf` models (up to **256 MB** per file) with automatic skeleton matching, 90° facing rotation, and native playback of embedded full-skeleton animations inside imported GLBs.
- **100+ motions** include four signature clips that work across avatars. On their original characters, the clips use native `.tmot` tracks for hands, facial expressions, clothing, and accessories.
- **Music Stage & Beat Choreography**: Captures live system audio via Windows WASAPI or macOS Core Audio Tap alongside built-in groove tracks, local audio files, and microphone input. Import `VRMA`, `GLB`, `BVH`, or `VMD` clips to build beat-synced choreography and fullscreen concerts.
- **RPG Skill Tree & Extensions**: Manage reminders, workspace file tools, Agent Skills (`SKILL.md` / ZIP), external HTTP/Stdio MCP servers, realtime WebRTC voice calls, and image generation through a 3×3 core talent tree with dedicated detail pages.
- **Trilingual UI & OS Language Auto-Detection**: Automatically selects **English**, **Simplified Chinese**, or **Japanese** from your operating system language on first launch, with instant switching in **Settings → Desktop Habits** or the Partner Handbook header—updating UI, tray menus, and companion replies.
- **Customizable Persona & Local Wake Word**: Configure companion name, preset personalities, `SOUL.md` character prompts, long-term memory diary, interactive chatter, and offline local custom wake-word detection.

---

## Previews

### Fullscreen 3D Live Stage
Click the companion 10 times quickly (under 340 ms between clicks) to launch a fullscreen 3D concert stage on the active monitor, featuring a beat-reactive spectrum ring, dual 3D subwoofers, LED wall columns, and sweeping spotlights.

<a href="docs/media/concert-stage.mp4">
  <picture>
    <source media="(prefers-reduced-motion: no-preference)" type="image/avif" srcset="docs/media/concert-stage.avif">
    <img src="docs/media/concert-stage.webp" alt="Lacrimosa dances and spins inside a pulsing spectrum ring as spotlights sweep across the stage." width="768" height="480">
  </picture>
</a>

[Download the stage demo (MP4, 7 seconds, 330 KB, silent)](docs/media/concert-stage.mp4?raw=true)

### My Companion · 3D Avatar Selection
Choose a character under **My Companion → 3D Avatar Selection**. Open **Motion Library → Built-in Motions** to try the character’s signature moves, or use **Beat Choreography** to arrange a performance.

![Partner Handbook - 3D Avatar Selection](docs/screenshots/panel-avatars.png)

### Skill Tree · Core Abilities & Extensions
Awaken or pause core talents across **Companionship**, **Music & Expression**, and **Creative & Utility**, and drill into detail pages for reminders, file management, Agent Skills, and external MCP servers.

![Partner Handbook - Skill Tree](docs/screenshots/panel-skills.png)

### Music Stage · Real-Time Spectrum & Dance Library
Drive dances from live system audio or built-in groove tracks, preview signature combos and street moves, or import motion-capture clips to author beat-synced concert routines.

![Partner Handbook - Music Stage and Dance Library](docs/screenshots/panel-music.png)

---

## Desktop Interactions

- **Direct Interaction & Chat**: Click the head, torso, arms, or legs for distinct animations and reactions; drag to reposition anywhere on screen; double-click, `Ctrl+Click`, or press `Alt+Shift+Space` to toggle the inline chat bar; right-click or use the system tray / macOS menu bar to open the Partner Handbook, toggle window layering, rest, or quit.
- **Paginated Speech Bubbles**: Long replies paginate smoothly with one-click copy and full-card expansion inside the Partner Handbook, with spam suppression during rapid clicks or drags.
- **Fullscreen Concert Stage**: Rapidly left-click 10 times to enter fullscreen concert mode with optional bass drum accompaniment; press `Esc` or click **Exit Fullscreen** to return to your desktop.
- **Desktop Habits**: Scale from 65% to 200% (`Alt` + scroll wheel), switch **Window Layer** between **Always on Top** (high-priority anti-occlusion keep-alive) and **Desktop Layer** (stays behind work/media windows), pick from 7 stage lighting & particle themes (including Butterfly Garden, Cherry Blossom, Starlight Night, and Pine Snowfall), toggle the audio ring, desktop roaming, quiet mode, and launch at login.

---

## Partner Handbook Modules

| Module | Capabilities |
| --- | --- |
| **My Companion** | Choose one of four avatars or import a VRM, GLB, or glTF file up to 256 MB. Customize the companion’s name, personality, `SOUL.md`, and local wake words. |
| **Motion Library** | Play built-in and imported motions, try the four signature clips, or arrange a beat-synced routine. |
| **Desktop Habits** | Switch interface language (`English` / `简体中文` / `日本語`), adjust scale and placement, toggle window layering (`Always on Top` / `Desktop Layer`), choose lighting/particle themes, audio ring, desktop roaming, quiet companion, system audio preference, and launch at login. |
| **Music Stage** | Switch between built-in tracks, live system audio, local audio files, and microphone input with real-time Bass/Mid/High meters; import `VRMA` / `GLB` / `BVH` / `VMD` motions (up to 192 MiB / 180 s) and arrange beat-synced routines in the Dance Motion Library. |
| **Skill Tree** | Central RPG talent tree managing reminders, hourly chimes, stretch nudges, poses/avatars, music DJ, realtime voice, companion settings, image brush, workspace file manager, Agent Skills (folder / `SKILL.md` / ZIP), and external HTTP/Stdio MCP servers. |
| **Brain & Voice** | Configure OpenAI-compatible (chat, image, TTS, STT, WebRTC realtime) and Anthropic-compatible (`/messages`) providers and slot routing. API keys are encrypted via OS keychain storage in the local app data directory. |
| **Diary & Memory** | Search, edit, and export long-term memories, run periodic organizer summaries and skill drafts, track anniversaries and interaction habits, and edit/lock/rollback chatter lines per persona and scene. |
| **Privacy & Data** | Toggle confirmation prompts before sensitive tool actions (reminders, file writes, settings changes), clear chat history, and reset preferences. |
| **About** | View version, platform, and chat trigger details, and check for or install software updates. |

---

## Installation & Development

### Desktop Installers

- **Windows (x64)**: Run `Terpsi-Setup-0.1.3-x64.exe`. Terpsi starts near the bottom-right corner of your primary monitor and is always reachable from the system tray.
- **macOS (Apple Silicon, macOS 14.2+)**: Open `Terpsi-0.1.3-mac-arm64.dmg` and drag Terpsi to **Applications**. Grant Screen & System Audio Recording permission when enabling live system audio capture.

### Desktop Updates

Installed Windows x64 and Apple Silicon builds check GitHub Releases 30 seconds after startup and every 6 hours. Terpsi downloads updates in the background and asks before installing. Choose **Later** to postpone reminders for 24 hours. Closing Terpsi does not install an update. Use the tray menu or **Partner Handbook → About** to check or review a download.

Users of v0.1.2 and earlier need to install the first updater-enabled version manually. macOS builds retain their ad-hoc signature. Run Terpsi from a writable Applications folder. A protected installation may require system authorization or a manual update.

### GitHub Actions Packaging

Pushing to `main` automatically triggers the **Package desktop app** workflow (`.github/workflows/package.yml`), and you can also launch it manually from **Actions → Package desktop app → Run workflow**. Once complete, download the build outputs under **Artifacts**:

- `Terpsi-Windows-x64`: Windows x64 NSIS installer (`.exe`, unsigned), `.exe.blockmap`, and `latest.yml`.
- `Terpsi-macOS-arm64`: Apple Silicon disk image (`.dmg`, ad-hoc signed, not notarized by Apple), update `.zip`, `.zip.blockmap`, and `latest-mac.yml`.

Pushing a stable `vX.Y.Z` tag matching the package version builds and checks both platforms, then publishes a single GitHub Release. Keep each installer and its metadata from the same build.

### Building from Source

Prerequisites:
- **Node.js 22.12+**
- **Windows**: Rust stable (`x86_64-pc-windows-msvc`) and Visual Studio C++ Build Tools (for the native WASAPI audio helper)
- **macOS**: Xcode Command Line Tools with macOS 14.2+ SDK (for the native Core Audio Tap helper)

```bash
npm ci
npm run dev          # Start Vite dev server and Electron desktop app
npm run lint         # Run TypeScript type checking
npm test             # Run unit test suite
npm run build        # Build renderer production bundle
npm run package:win  # Package Windows installer (on macOS: npm run package:mac)
```

Utility scripts:
- `npm run icons`: Regenerate window, tray, and installer icons from `assets/icon.svg` and `assets/tray.svg`.
- `node tools/capture-readme-screenshots.mjs` captures the four built-in avatars and Partner Handbook screenshots.
- `python tools/optimize-glb.py <in.glb> <out.glb>`: Strip unused morph targets, restore symmetric A-pose, and optimize GLB assets.

### Project Structure

```text
├── .github/workflows/    # GitHub Actions CI packaging workflow (Windows x64 & macOS arm64)
├── desktop/              # Electron main process, tray/menu i18n, IPC, keychain storage, AI & SQLite
├── native/system-audio/  # Native Windows WASAPI and macOS Core Audio Tap spectrum capture
├── src/                  # React UI, i18n bundles, Three.js 3D stage, skeleton/motion engine, audio
├── assets/               # App icons, model credits, and local offline voice wake-word model
├── docs/media/           # Live stage video, animated preview, and poster
├── docs/screenshots/     # Avatar lineup and Partner Handbook screenshots
└── tools/                # Icon builder, GLB/motion extractors, benchmarks, and screenshot scripts
```

---

## Asset Credits

Built-in 3D models retain their original meshes, textures, skin weights, and skeletons, with unused unnamed morph targets stripped and standard front-facing bind poses calibrated. Showcase motions are extracted into Terpsi's normalized humanoid and native `.tmot` motion formats. Full attributions are preserved inside GLB metadata and [assets/model-credits.txt](assets/model-credits.txt).

- **Lacrimosa** — Jun Hungry · [Original Model](https://sketchfab.com/3d-models/lacrimosa-animated-neverness-to-everness-b7efadb938ee4d1687b3aae214aeafc6) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- **Shibahu** — 腱鞘炎の人 · [Original Model](https://sketchfab.com/3d-models/shibahu-2e9dffd948f747668609a5a477daad86) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) · [VN3 Template](https://www.vn3.org/)
- **Hitori Gotou** — Ramram3d · [Original Model](https://sketchfab.com/3d-models/hitori-gotou-bocchi-the-rock-c5d77b9e7777479b8a85ab12a1456bf9) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- **Nanally Coluccisre** — Jun Hungry · [Original Model](https://sketchfab.com/3d-models/nanally-coluccisre-neverness-to-everness-c294214794904fd8866880c15886cf67) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- **Offline Local Wake-Word Model** — See [assets/voice-wake/README.md](assets/voice-wake/README.md)

This project is intended for non-commercial learning and personal desktop companionship. Please contact the maintainers if any asset attribution issue arises.
