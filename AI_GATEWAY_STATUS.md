# NEXORA AI gateway — current state

## Phase A diagnosis

- This repository is a React/Vite application served by an Express server, not a Next.js app. AI requests go from `src/services/api.ts` to `/api/or/*` and `/api/ai/*` routes in `server.ts`.
- The browser reported `Failed to fetch` because port 3000 was serving a stale server process launched from the separate `Downloads\nexo` copy. That process's health endpoints timed out. It was stopped; port 3000 now serves `Documents\nexo`.
- The primary project's server has a configured OpenRouter key. A read-only OpenRouter key-status request accepted it. A real, short NEXORA streaming request returned HTTP 200, SSE data, the `[DONE]` terminator, and the expected answer text after the correct server was started.
- OpenRouter and Groq credentials are configured only in the server `.env`. Groq was verified with a real short completion using `openai/gpt-oss-120b`. Gemini key discovery succeeded, but this Google project returns HTTP 403 because Gemini API free-tier access is unavailable; Gemini is deliberately gated off with `GEMINI_ENABLED=false` to prevent accidental paid use.
- The OpenRouter key is on its free tier. Free-model availability and request limits are external and can change. OpenRouter currently documents 20 requests/minute and 50 requests/day for free variants; its free-model router can select an eligible model, but all requests still use the same account quota.
- NEXORA's local request limiter is an in-memory per-network limit. It is not a shared, persistent quota ledger and cannot safely coordinate capacity across server replicas or survive restarts.

## Changes in this increment

- Added an ordered OpenRouter model list using `OPENROUTER_FALLBACK_MODELS`, retaining compatibility with the old single fallback variable. If not configured, the list falls back to OpenRouter's `openrouter/free` router.
- Chat streaming, document vision, document AI, and the shared academic text-generation helper now send the same model list to OpenRouter.
- Added a bounded AI stream timeout and cancellation when the browser disconnects.
- Corrected `/api/health` so `aiConfigured` reflects any provider key configured for the server, including OpenRouter.
- Updated `.env.example` and provider documentation with server-side Groq configuration, Gemini gating, and provider quota limits.
- Removed provider selection and personal API key entry from the student AI screen.
- Added Groq as an independent text fallback for shared academic generation and Study AI chat. It is skipped for image prompts. Gemini fallback remains implemented but disabled because this project has no free generation entitlement.
- Added provider cooldown handling after HTTP 429, using `Retry-After` when present; cooldown state is in memory only.

## Verified in this increment

- TypeScript check: `tsc --noEmit` passed.
- Server health: `/api/health` returned `status: ok`.
- Provider readiness: `/api/health` returned `openrouter` and `groq`; `/api/or/status` reported the preferred OpenRouter model plus `openrouter/free`.
- Streaming smoke check after restart: HTTP 200, real reply `READY`, and valid `[DONE]` terminator.
- Groq model discovery and a real short completion: HTTP 200 with expected response.
- Gemini model discovery succeeded, but generation was rejected by Google with HTTP 403 due to the project's free-tier eligibility; left disabled.

## Still required for the production-grade specification

1. Add another independently available no-cost provider only after its account entitlement and model are verified. The configured Groq account has model-specific free limits; Gemini is gated off because this project is not eligible for free generation.
2. Replace per-process rate accounting with a persistent atomic quota/reservation ledger and recovery windows. The current code does not yet predict or reserve provider request/token quotas.
3. Extend shared provider routing to every legacy Gemini-only academic endpoint and the existing AI tutor JSON endpoint; current Study AI streaming and shared academic generation use OpenRouter/Groq, while legacy endpoints still depend on their own provider paths.
4. Persist usage metadata, per-provider cooldowns, fair per-user concurrency, and admin monitoring with honest authoritative/estimated/unknown labels.
5. Recheck provider policies and free-tier rules before public deployment. The OpenRouter free-tier limits cited here are a current snapshot, not a permanent promise.

No mock AI responses or unlimited-capacity claims should be added to fill these gaps.
