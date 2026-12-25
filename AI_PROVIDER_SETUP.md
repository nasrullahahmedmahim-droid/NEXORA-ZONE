# NEXORA — AI Provider Configuration

Study AI routes automatically through server-side providers. OpenRouter is primary; Groq is an independent text fallback. Gemini is available only when explicitly enabled on a project that can generate with its configured key. The student interface never asks for provider credentials.

## 1. OpenRouter (recommended)

Set these server environment variables (the model names can be changed to any model available to your OpenRouter account):

```bash
OPENROUTER_API_KEY="..."
OPENROUTER_BASE_URL="https://openrouter.ai/api/v1"
OPENROUTER_MODEL="nvidia/nemotron-3.5-super-vl:free"
OPENROUTER_FALLBACK_MODELS="openrouter/free"
AI_REQUEST_TIMEOUT_MS=120000
```

The API key stays on the server and is never sent to the browser. You can configure additional fallback model IDs as a comma-separated list. OpenRouter documents `models` as a list of completion models and `openrouter/free` as a router that chooses an eligible free model. Its free account limit is currently 20 requests/minute and 50/day; provider/model limits may also apply, and failed attempts count toward the daily cap. These limits can change. NEXORA does not yet have independent-provider persistent quota accounting, atomic quota reservations, or multi-provider dashboard metrics.

### Study AI image routing

Set `OPENROUTER_VISION_MODEL` to the primary image-input model ID and
`OPENROUTER_VISION_MODELS` to a comma-separated list of additional image-input
model IDs. Without these settings, the existing OpenRouter primary and bundled
vision fallbacks are considered. The server checks each candidate against the
OpenRouter model catalog's input modalities before sending images. The automatic
`openrouter/free` route is excluded from image requests. Catalog eligibility
does not guarantee an available endpoint or sufficient quota.

Check a synthetic image against the running local app with
`node scripts/test-study-vision.mjs tests/fixtures/study-vision --live --url http://localhost:3000`.
An HTTP 429 can indicate rate or quota limits. HTTP 503 indicates an upstream
availability failure. Use the server's sanitized provider diagnostics to identify
the affected route. A working image-capable endpoint with available entitlement
is required for actual visual answers.

## 2. Groq text fallback

Set `GROQ_API_KEY` and `GROQ_MODEL` in the server `.env`. The current verified model in the primary local project is `openai/gpt-oss-120b`. Groq free limits are per-account/model and may change; check the account Limits page and response headers. Groq is not used for image questions.

## 3. Optional Gemini vision fallback

Set `GEMINI_ENABLED=true`, `GEMINI_API_KEY`, and `GEMINI_MODEL` only after confirming the Google project can generate at its intended billing tier. Gemini is disabled in the current primary project: Google accepted model-list access but rejected generation with HTTP 403 because this project has no free-tier access. Enabling billing can create charges.

---

## 4. Server-Side Execution Model

Per security requirements:
- The Gemini SDK is **never** imported or run on the client/browser side.
- All requests flow through server-side proxy routes in `server.ts`:
  - `POST /api/ai/tutor`
  - `POST /api/ai/notes`
  - `POST /api/ai/flashcards`
  - `POST /api/ai/mcqs`
  - `POST /api/ai/document`
- The server initialises with `User-Agent: 'aistudio-build'` for compliance and telemetry.

---

## 5. Fallback Behavior

If no provider is configured or all routed models fail, AI routes return an explicit error. The app must not report placeholder study material as a generated answer. Streaming requests have a server timeout and abort provider work when the student disconnects.

## Current implementation boundary

- Chat streaming and shared academic text generation try the configured OpenRouter model list and then Groq for text requests.
- Image messages require a configured vision-capable provider; Groq text fallback is skipped. Gemini vision fallback exists but is disabled in the current project.
- Provider cooldowns are process-local and do not represent an authoritative quota ledger. Other adapters such as Mistral, Cloudflare, and NVIDIA are not implemented/configured.
- The per-network request limiter is still in process memory. Production multi-instance hosting needs persistent shared quotas, atomic reservations, and provider-specific usage reconciliation before it can make quota-capacity claims.
- Current readiness and outstanding work are recorded in `AI_GATEWAY_STATUS.md`.
