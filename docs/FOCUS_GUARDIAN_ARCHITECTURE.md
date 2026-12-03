# Prompt 05: AI Focus Guardian

Status: camera-free and smart-activity modes implemented on 2026-12-02. Optional webcam vision remains unavailable pending privacy and model-provenance review.

## Implementation

- Added Focus Guardian to Student Workspace → Student Academic Analytics → Progress.
- Monitoring begins only after an explicit click. It records a coarse estimate of visible-tab seconds, visibility changes, optional self-reported focus, and whether the user entered a task-progress note. User-entered note content remains transient and is not stored in Guardian summaries or sent to NALI.
- Browser visibility and recent input are labeled as measured/weak contextual signals with qualitative confidence. Self-report stays distinct from measured values. The UI does not infer attention, comprehension, sleep, cheating, effort, or mental state.
- Summaries are account-keyed and kept in the browser. NALI receives coarse start/completion activity events only after the user starts monitoring. The delete control clears local summaries and requests deletion of the account's `focus_guardian` learning events; it reports if cloud deletion could not be confirmed.
- Camera-free monitoring remains useful. No webcam permission is requested, no raw frames or biometric templates are processed or stored, and there is no background camera activation.
- Study Locker and Pomodoro emit their own typed session events. Guardian data is available in the Tracker progress view and does not create mastery evidence or XP.

## Vision review and upstream comparison

Reviewed 2026-12-02. The official [MediaPipe Tasks Vision web README](https://github.com/google-ai-edge/mediapipe/blob/master/mediapipe/tasks/web/vision/README.md) says image/video processing occurs on-device but also says the API sends performance/utilization metrics to Google. The prompt's [WebGazer repository](https://github.com/brownhci/WebGazer) states in its February 2026 release that official maintenance has ended and updates are not guaranteed. [FocusTide](https://github.com/Cryptoteep/focustide) is a local-first timer/analytics architecture reference. Reddit links in the prompt are personal reports, not validation of attention models.

I did not add vision code or a package. The exact MediaPipe model artifact's provenance/terms were not established sufficiently for this privacy-sensitive use, and telemetry disclosure needs a product choice. Current interface marks vision mode unavailable and continues with camera-free estimates.

## Changed files

- `src/components/home/FocusGuardian.tsx`: opt-in camera-free Tracker panel.
- `src/services/focusGuardian.ts`: owner-scoped summary storage and bounded visible-tab timing.
- `src/components/workspace/StudentWorkspace.tsx`: Tracker integration.
- `src/services/learningIntelligence.ts`, `src/services/naliIntegrations.ts`: coarse event and user deletion paths.
- `tests/focus-guardian.test.ts`, updated NALI integration tests.

## Validation

- Full suite: 106 passed; TypeScript check passed; production build passed; `git diff --check` passed. Existing Vite config and large chunk warnings remain.
- Focus model tests cover hidden tabs, long-suspended gaps, clock reversal, owner isolation, and local deletion.
- Camera permission denial, unavailable device, low light, and vision stop scenarios need no special behavior because this version never requests or starts a camera.
