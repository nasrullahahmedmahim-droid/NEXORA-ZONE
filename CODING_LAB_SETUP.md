# NEXORA Coding Lab setup

The project is a React/Vite application served by Express, so Coding Lab is integrated into the current tab navigation and also supports `/coding-lab` as a direct route. It uses the existing Supabase client and existing NEXORA AI router.

## Local use and static hosting

1. Install the pinned dependencies from `package-lock.json` or the existing Bun lockfile.
2. Run `npm run dev` (or the matching package-manager `dev` command). The `predev` script copies the pinned Pyodide and Clang assets from `node_modules`.
3. Build with `npm run build`; `prebuild` copies the same assets before Vite creates `dist/`. The generated runtime files are ignored by Git and must be regenerated during deployment.
4. The first Python run loads Pyodide. The first C/C++ run fetches approximately 29 MB of compressed Clang, linker, and WASI system-library assets. Later runs benefit from the browser cache. These files do not enter the initial JavaScript bundle.
5. For signed-in cloud saves, apply `supabase/migrations/20261107110000_coding_lab.sql` in the existing Supabase SQL editor. Guest projects stay in browser local storage.

## Execution model and limits

- Python 3 runs in Pyodide in a dedicated Web Worker. `input()` reads the supplied stdin textarea; EOF is delivered after the supplied bytes. Standard-library packages are available. Arbitrary `pip` package support is not implied.
- C uses Clang in `gnu11` mode; C++ uses Clang in `gnu++17` mode. Compiled WebAssembly programs run with WASI stdin/stdout/stderr inside the dedicated worker. The current editor compiles one source file at a time.
- A 20-second worker timeout, worker termination, 512 KB source cap, 200 KB stdin cap, and 32 KB displayed-output cap are enforced. Browser memory use cannot be authoritatively limited or reported, and a WebAssembly worker is not equivalent to an isolated remote judge.
- Interactive prompts are handled through pre-supplied stdin (including `scanf`, `cin`, and Python `input()`), not a live terminal that can ask for more input after execution starts.
- WASI limits host filesystem, networking, threads, and native operating-system integrations. The trimmed toolchain's actual headers/libraries are determined by the pinned runtime, not advertised as a native GCC install.
- Practice sample checks execute the student's current code and expose their expected output; they are not secret tests. Submission rows retain execution summaries for at most 30 days and 100 most recent rows per student when new submissions are recorded.
- Saving code, names, stdin, and visible test cases to a signed-in student's private Supabase row is intentional. Running code does not upload the code to a judge. AI assistance sends code and selected diagnostics to the configured NEXORA AI provider only when requested.

## AI and database

Coding Lab AI actions use the existing server provider router; keys remain in server environment variables. No separate AI key is requested from the student. The Supabase migration enables RLS and limits project/submission reads and writes to the owning authenticated user.

## Reproducible runtime checks

Run `npm run verify:coding-runtime` to execute actual Python, C11, and C++17 stdin/stdout/compiler-diagnostic smoke programs in Node. This checks the pinned engines, but the web-worker lifecycle and the target browser still need browser-level testing.
