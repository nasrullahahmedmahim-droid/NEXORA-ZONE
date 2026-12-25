# Tutor execution and performance

## Request paths

The previous Study AI send handler awaited a history save, then two cloud
learning-signal reads and a memory read before opening the chat stream.
The two signal reads run in parallel. The memory read follows them. A slow
history save or learning read could therefore hold up even a greeting.
Previously, any prior in-session image was also attached to later requests,
which could trigger UVIE and vision inference for unrelated text.

The conversation list previously fetched up to 4,000 document chunks on
opening the tutor, even though the tutor only consumed conversation metadata
and messages. The metadata request now skips this chunk query. The list still
loads up to 50 conversations and 2,000 messages on opening the tutor.

On the previous signed-in greeting path, the browser made one history-save
request and one chat request, plus three learning-table reads directly through
the Supabase client. The history endpoint performs its own database work.
The three reads and save were on the generation critical path. The new
greeting path retains the history request in the background, issues one chat
request, and performs zero learning-table reads for context. The learning
event outbox can still write in the background. These counts are from the
code path, excluding session refreshes and retries.

New documents still require upload and extraction before the attachment,
context and history requests. An explicit follow-up reuses the existing
attachment and retrieves passages only when the session cache misses.
Image requests run UVIE followed by the existing vision provider route.
Provider fallback runs on failure, with local evidence retained.

| Request | Current foreground path |
| --- | --- |
| Greeting | Local classification, short prompt, one chat stream. History save runs concurrently. |
| Ordinary text, math or code | Recent conversation and one chat stream. No cloud learning snapshot or document lookup. |
| Recommendation | Cached or local learning evidence, background snapshot refresh, chat stream. |
| Explicit document follow-up | Retrieve selected document passages, using a short-lived versioned session cache where available, then stream. |
| New document | Existing upload, extraction, attachment and retrieval path, then stream. |
| Image | Existing UVIE and vision routing, with qualified natural-language fallback when interpretation fails. |

The user message save precedes the assistant save. Learning events continue
to enter the existing outbox, with concurrent flushes coalesced. A background
snapshot may take time to appear on the first personalized request.

## Measurements

Local CPU benchmark: `node --import tsx scripts/benchmark-tutor-routing.mjs`.
On this machine, greeting classification p50 was below 0.001 ms and p95
0.001 ms. Retrieval over 1,000 synthetic chunks was p50 25.43 ms and p95
28.95 ms. These exclude network and model time.

The isolated live HTTP benchmark uses
`node --import tsx scripts/benchmark-tutor-live.mjs --live --image`.
Three direct greeting requests before the short-token provider budget change
had first-token p50 2,751 ms and p95 3,479 ms. Three after had p50 1,120 ms
and p95 3,838 ms. These small samples vary substantially and exclude the
previous browser's history and learning waits, so they do not establish an
end-to-end speedup. One factual request took 6,695 ms to first token. Two
image requests completed in 11.9 and 18.8 seconds, with the latter identifying
the synthetic fixture's expected heading. No two-minute greeting was
reproduced in the direct HTTP benchmark.

For browser timings, set `sessionStorage.nexora_tutor_perf = '1'` and reload.
The console reports stage times and rolling p50/p95/p99 by intent. Set
`AI_PERF_TRACE=1` on the server for request-ID-correlated server timings.
Neither trace includes prompt text or images. Remove the flag to stop tracing.

## Decisions and remaining work

The existing lexical/trigram retrieval stays in place. A bounded 30-second
cache reuses nonempty results for the same conversation, document versions,
query and reading boundary. No embedding or model is added. OpenRouter
reasoning models retain extra token budget for short replies.

[OpenRouter prompt caching](https://openrouter.ai/docs/guides/best-practices/prompt-caching)
depends on model and provider support. No cache-hit claim is made here.
[pgvector](https://github.com/pgvector/pgvector),
[Haystack](https://github.com/deepset-ai/haystack) and
[ColBERT](https://github.com/stanford-futuredata/ColBERT) remain candidates
for measured retrieval needs. The [reranking discussion](https://www.reddit.com/r/Rag/comments/1yg3iht/are_rerankers_worth_the_extra_cost_and_latency/)
illustrates why quality and latency should be evaluated together.

Background document ingestion, learned embeddings and reranking, durable job
progress and authenticated browser benchmarks remain open. Existing document
uploads still wait for processing before answering. No new service, migration
or environment variable is required for normal operation. Restart the local
server and reload the browser to use the changes. Deployment is manual.
