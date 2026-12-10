# Terpsi Desktop Companion

Terpsi is a 3D desktop companion built with Electron, React, Three.js, and native OS audio capture. It dances in real time to your system music, performs 100+ interactive and full-skeleton motions, chats with customizable personas and offline voice wake words, extends capabilities through an RPG-style skill tree, and adapts to your OS language with live switching between English, Simplified Chinese, and Japanese.

![Terpsi built-in 3D avatars lineup](docs/screenshots/avatars-lineup.png)

## Highlights

- **4 Built-in Full-Rig 3D Avatars**: Includes **Lacrimosa**, **Shibahu**, **Hitori Gotou**, and **Nanally**, each supporting full-body skeletal animation, 30-finger articulation, hair/outfit spring physics, foot IK, and facial blendshapes (Lacrimosa, Hitori Gotou, and Nanally).
- **Custom Model Import & Embedded Full-Skeleton Playback**: Drag or import self-contained `.vrm`, `.glb`, or `.gltf` models (up to **256 MB** per file) with automatic skeleton matching, 90° facing rotation, and native playback of embedded full-skeleton animations inside imported GLBs.
- **100+ Motions & Native Signature Combos**: Combines 96 procedural interactive actions with 4 built-in signature motion clips usable across all avatars—automatically upgrading to 1:1 native full-skeleton tracks (`.tmot`, including 30-finger articulation, twist bones, facial expressions, and cloth keyframes) on their matching characters.
- **Music Stage & Beat Choreography**: Captures live system audio via Windows WASAPI or macOS Core Audio Tap alongside built-in groove tracks, local audio files, and microphone input. Import `VRMA`, `GLB`, `BVH`, or `VMD` clips to build beat-synced choreography and fullscreen concerts.
- **RPG Skill Tree & Extensions**: Manage reminders, workspace file tools, Agent Skills (`SKILL.md` / ZIP), external HTTP/Stdio MCP servers, realtime WebRTC voice calls, and image generation through a 3×3 core talent tree with dedicated detail pages.
- **Trilingual UI & OS Language Auto-Detection**: Automatically selects **English**, **Simplified Chinese**, or **Japanese** from your operating system language on first launch, with instant switching in **Settings → Desktop Habits** or the Partner Handbook header—updating UI, tray menus, and companion replies.
- **Customizable Persona & Local Wake Word**: Configure companion name, preset personalities, `SOUL.md` character prompts, long-term memory diary, interactive chatter, and offline local custom wake-word detection.

---

## Previews

### Fullscreen 3D Live Stage
Click the companion 10 times quickly (under 340 ms between clicks) to launch a fullscreen 3D concert stage on the active monitor, featuring a beat-reactive spectrum ring, dual 3D subwoofers, LED wall columns, and sweeping spotlights.

![Fullscreen 3D live stage](docs/screenshots/concert-stage.png)

### My Companion · Avatars & Preset Actions
Switch between built-in and imported 3D avatars, filter the unified Preset Action Library by category, play built-in signature combos or imported GLB embedded clips, and trigger random performances.

![Partner Handbook - Avatars and Actions](docs/screenshots/panel-avatars.png)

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
| **My Companion** | **Identity & Persona** configures name, personality presets, `SOUL.md`, and offline local wake words (standard voice input or realtime voice call); **Avatar & Motions** manages 4 built-in avatars, custom VRM/GLB/glTF imports (up to 256 MB), and 100+ procedural/signature/embedded actions. |
| **Desktop Habits** | Switch interface language (`English` / `简体中文` / `日本語`), adjust scale and placement, toggle window layering (`Always on Top` / `Desktop Layer`), choose lighting/particle themes, audio ring, desktop roaming, quiet companion, system audio preference, and launch at login. |
| **Music Stage** | Switch between built-in tracks, live system audio, local audio files, and microphone input with real-time Bass/Mid/High meters; import `VRMA` / `GLB` / `BVH` / `VMD` motions (up to 192 MiB / 180 s) and arrange beat-synced routines in the Dance Motion Library. |
| **Skill Tree** | Central RPG talent tree managing reminders, hourly chimes, stretch nudges, poses/avatars, music DJ, realtime voice, companion settings, image brush, workspace file manager, Agent Skills (folder / `SKILL.md` / ZIP), and external HTTP/Stdio MCP servers. |
| **Brain & Voice** | Configure OpenAI-compatible (chat, image, TTS, STT, WebRTC realtime) and Anthropic-compatible (`/messages`) providers and slot routing. API keys are encrypted via OS keychain storage in the local app data directory. |
| **Diary & Memory** | Search, edit, and export long-term memories, run periodic organizer summaries and skill drafts, track anniversaries and interaction habits, and edit/lock/rollback chatter lines per persona and scene. |
| **Privacy & Data** | Toggle confirmation prompts before sensitive tool actions (reminders, file writes, settings changes), clear chat history, reset local preferences, and view version/platform details. |

---

## Installation & Development

### Desktop Installers

- **Windows (x64)**: Run `Terpsi-Setup-0.1.1-x64.exe`. Terpsi starts near the bottom-right corner of your primary monitor and is always reachable from the system tray.
- **macOS (Apple Silicon, macOS 14.2+)**: Open `Terpsi-0.1.1-mac-arm64.dmg` and drag Terpsi to **Applications**. Grant Screen & System Audio Recording permission when enabling live system audio capture.

### GitHub Actions Packaging

Pushing to `main` automatically triggers the **Package desktop app** workflow (`.github/workflows/package.yml`), and you can also launch it manually from **Actions → Package desktop app → Run workflow**. Once complete, download the build outputs under **Artifacts**:

- `Terpsi-Windows-x64`: Windows x64 NSIS installer (`.exe`, unsigned).
- `Terpsi-macOS-arm64`: Apple Silicon disk image (`.dmg`, ad-hoc signed, not notarized by Apple).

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
- `node tools/capture-readme-screenshots.mjs`: Capture the 4-avatar lineup and Partner Handbook screenshots.
- `python tools/optimize-glb.py <in.glb> <out.glb>`: Strip unused morph targets, restore symmetric A-pose, and optimize GLB assets.

### Project Structure

```text
├── .github/workflows/    # GitHub Actions CI packaging workflow (Windows x64 & macOS arm64)
├── desktop/              # Electron main process, tray/menu i18n, IPC, keychain storage, AI & SQLite
├── native/system-audio/  # Native Windows WASAPI and macOS Core Audio Tap spectrum capture
├── src/                  # React UI, i18n bundles, Three.js 3D stage, skeleton/motion engine, audio
├── assets/               # App icons, model credits, and local offline voice wake-word model
├── docs/screenshots/     # README application and 3D stage screenshots
└── tools/                # Icon builder, GLB/motion extractors, benchmarks, and screenshot scripts
```

---

## Asset Credits

Built-in 3D models retain their original meshes, textures, skin weights, and skeletons, with unused unnamed morph targets stripped and standard front-facing bind poses calibrated. Showcase motions are extracted into Terpsi's normalized humanoid and native `.tmot` motion formats. Full attributions are preserved inside GLB metadata and [assets/model-credits.txt](assets/model-credits.txt):

- **Lacrimosa** — Jun Hungry · [Original Model](https://sketchfab.com/3d-models/lacrimosa-animated-neverness-to-everness-b7efadb938ee4d1687b3aae214aeafc6) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- **Shibahu** — 腱鞘炎の人 · [Original Model](https://sketchfab.com/3d-models/shibahu-2e9dffd948f747668609a5a477daad86) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) · [VN3 Template](https://www.vn3.org/)
- **Hitori Gotou** — Ramram3d · [Original Model](https://sketchfab.com/3d-models/hitori-gotou-bocchi-the-rock-c5d77b9e7777479b8a85ab12a1456bf9) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- **Nanally Coluccisre** — Jun Hungry · [Original Model](https://sketchfab.com/3d-models/nanally-coluccisre-neverness-to-everness-c294214794904fd8866880c15886cf67) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- **Offline Local Wake-Word Model** — See [assets/voice-wake/README.md](assets/voice-wake/README.md)

This project is intended for non-commercial learning and personal desktop companionship. Please contact the maintainers if any asset attribution issue arises.
