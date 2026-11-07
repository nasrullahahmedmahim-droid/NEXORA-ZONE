# Third-Party Notices & Data Attribution

NEXORA integrates functionality and data derived from two open-source projects.
Neither upstream repository currently ships a `LICENSE` file; the data is used
here with attribution, and NEXORA does not claim ownership of it.

## 1. DIU Question Bank — `SourovCodes/DIUQBank`

- Repository: https://github.com/SourovCodes/DIUQBank
- Live public API consumed (read-only, proxied via `/api/qbank/*`):
  https://diuqbank.com (`/api/v1/taxonomy`, `/api/v1/questions`, `/api/v1/questions/{id}`)
- Paper PDFs are served from the project's public file host
  (`files.ourdiu.com`) and re-hosted through NEXORA's download proxy.
- All papers remain the property of their original uploaders / DIU. NEXORA
  displays them for study purposes only and labels every record as an
  "Official DIU exam paper". AI explanations, solutions, MCQs, notes and
  flashcards generated inside NEXORA are always labeled as AI-generated and
  are never presented as official university material.

## 2. DIU Class Routine — `pbs002-s/diu-routine`

- Repository: https://github.com/pbs002-s/diu-routine
- Original data source: https://routine.diuhub.bd
- Routine JSON snapshots (departments, sections index, per-department
  schedules) ship under `public/diu-routine/` and were generated from the
  project's bundled dataset. NEXORA displays the upstream source and the
  dataset's last-updated timestamp in the UI.
- Only departments with actually published routine data (CSE, SWE, THM, BRE,
  NFE at time of extraction) return schedules; other selections show an
  honest "no routine published" state instead of invented timings.
- Faculty names, rooms and timings are reproduced as published upstream;
  students should verify critical details with their department office.

## License note

If either upstream project later publishes a license, NEXORA will comply with
its terms. Until then, usage is limited to personal educational integration
with clear attribution, consistent with the projects' intent as free DIU
student resources.


## Browser Coding Lab runtimes

- Pyodide 314.0.7: CPython compiled to WebAssembly. The project ships the upstream, unmodified runtime assets generated from the `pyodide` npm package. Licensed under MPL-2.0; source and license: https://github.com/pyodide/pyodide . Packages not included in the Pyodide distribution are not claimed as supported.
- `@live-codes/clang-wasm` 0.3.0: Clang/LLD in WebAssembly for C11 and C++17. Licensed MIT. Its asset bundle includes upstream LLVM/Clang components and individual notices; the versioned notices are copied to `public/vendor/coding-runtimes/clang-THIRD-PARTY-NOTICES.md` during dev/build. Source: https://github.com/live-codes/clang-wasm .
- CodeMirror 6 and `@uiw/react-codemirror`: MIT-licensed editor and language extensions; their npm package metadata and license files are included in the dependency tree.

Generated compiler assets in `public/vendor/coding-runtimes/` are excluded from Git and recreated from the exact package-lock versions by `predev` and `prebuild`. The production bundle contains these assets as static files, but the application fetches them only after a student runs that language in Coding Lab.
