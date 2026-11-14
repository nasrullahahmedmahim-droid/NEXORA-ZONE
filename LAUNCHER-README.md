# NEXORA desktop launcher

NEXORA is a Vite + Express app (not Next.js). It uses `package-lock.json`/npm, `server.ts`, and port 3000. No separate local Supabase, DIUQBank, AI, or document service is required; those integrations use the existing cloud APIs and the same NEXORA server. Node.js 22 or newer is required (Vite 8).

## First use

Dependencies are already included in this project. If the launcher says they are missing, install Node.js 22+ and run `npm install` once from this project folder. The launcher never installs or updates packages automatically and never edits `.env`.

Double-click `NEXORA-Launcher.bat`. It checks dependencies and port 3000, reuses an already healthy NEXORA server, starts the existing `server.ts` if needed, waits for `/api/health`, and opens Brave (or the default browser). Logs are stored under `logs`. Errors remain visible in the launcher window.

Run `Stop-NEXORA.ps1` to stop only the server process recorded as started by this launcher. A server that was already running before launch is not stopped. If another application owns port 3000, the launcher reports that and leaves it alone.

To create a desktop shortcut, double-click `Create-NEXORA-Shortcut.ps1` or run it from PowerShell. The shortcut is named **NEXORA**. There is no standalone EXE in this delivery; the BAT/PowerShell launcher is the supported entry point.
