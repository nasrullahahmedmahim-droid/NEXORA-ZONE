# NEXORA responsive layout audit

## Scope and safety boundary

This pass changes the shared visual shell only. It does not modify React state flows, service modules, API contracts, Supabase files, migrations, realtime event handling, or execution workers. The repository already contained extensive uncommitted edits before this pass; those edits were preserved.

## Shared changes

- The root no longer enforces a 320 CSS pixel minimum or clips horizontal overflow globally. Narrow viewports can size to their actual width, and content problems are not hidden at the document boundary.
- Root elements use border-box sizing and a small viewport height floor for mobile browser chrome behavior.
- Normal route content uses one fluid, max-width page frame. Its width, gutters, and vertical spacing scale intrinsically, with container-relative units where supported and viewport-relative fallbacks.
- Focus-visible outlines are consistent, and reduced-motion preferences suppress nonessential animation and transition timing.
- Classroom remains a dedicated full-viewport workspace because its board and room controls use a bounded stage; it bypasses the normal document page frame.
- The existing navigation state and routes remain authoritative. The existing mobile drawer, compact tablet rail, and expandable desktop sidebar are retained.

## Route surface reviewed

`src/services/appRouting.ts` and the route dispatch in `src/App.tsx` were reviewed. The application exposes Home (`/`), Workspace (`/workspace`), Study Workspace (`/study-workspace`), Study AI (`/study-ai`), Coding Lab (`/coding-lab`), Calculator (`/calculator`), Games (`/games`), QBank (`/qbank`), Routine (`/routine`), Messages (`/messages`), Live Classroom (`/classroom` and room codes), Smart Board (`/meet`), Profile (`/profile`), and About (`/about`). Study AI query tools include tutor, document/RAG, flashcards, notes, MCQ, library, editor, and Canva. Dashboard, authentication, settings, student directory, and document viewers are nested in these views or overlays rather than standalone route IDs.

This is a source-level route and shell audit, not a claim that every authenticated screen, overlay, or realtime workflow received a visual browser pass. Narrow module-specific sizing issues still require route-by-route viewport review.

## Patterns reviewed

- Every Layout: composition-first Stack, Sidebar, Switcher, Grid, and Center ideas; no upstream code was copied. The repository listing did not expose a license, so its source was not reused.
- CSS Layout: standalone Grid/Flex layout examples; the repository identifies an MIT license. Only the general pattern of allowing tracks and flex children to shrink was applied.
- Open Props: custom-property based tokens for fluid sizing and consistent spacing; the repository identifies a license file. NEXORA-specific tokens were added instead of importing the package or its code.
- Playwright: viewport and device emulation guidance was reviewed. Playwright is not declared in this project’s dependencies, so no new test framework was installed.
- The requested `utopia-xyz/utopia` GitHub URL could not be verified as the fluid type/spacing project described in the brief. The approach used here is the general `clamp()` fluid sizing pattern; no Utopia code or dependency was copied.

## Next responsive pass

Review each route at representative and intermediate widths, including open menus, modals, narrow sidebars, landscape, and browser zoom. For each remaining issue, fix the sizing constraint at the owning component (intrinsic Grid/Flex tracks, `min-width: 0`, wrapping, aspect ratio, or a component container query) rather than applying document-level clipping. Preserve horizontal scrolling only for intentionally scrollable content such as code, math, document tabs, and data tables.

