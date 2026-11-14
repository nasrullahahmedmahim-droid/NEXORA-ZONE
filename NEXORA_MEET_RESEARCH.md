# NEXORA MEET — Research and Architecture Decision

Research date: 2026-11-14. This is a focused design report only; no meeting feature, dependency, or migration has been added.

## Existing NEXORA architecture inspected

- React 19 + TypeScript + Vite frontend, served with the Express/Node backend in `server.ts` (`npm run dev`, `npm start`). This is a web service design, not a static-only app in the checked-in deployment guide.
- One browser Supabase client in `src/services/supabase.ts`, using the Vite URL and anon/publishable key; Google OAuth and persisted auth state are managed in `src/App.tsx`. DIU registration identity is retained in the authenticated profile.
- Supabase is used for account-data sync, study-library APIs, and real-time messaging. Realtime subscriptions use `supabase.channel()`; no raw application WebSocket server or WebRTC implementation was found in the focused paths.
- No meeting implementation or existing storage bucket use was found in the application source. Storage bucket inventory and quotas cannot be verified without the Supabase dashboard.
- Local `.env` contains no configured values for Supabase URLs/keys or `APP_URL` (only variable names were inspected). Production Render environment, service type/plan, deployment settings and Supabase plan cannot be read from this workspace. Production host lookup failed from this environment. Therefore Render may be a free web service or paid web service; that fact is **unknown**, not assumed.

## Video options and decision

### Selected candidate: LiveKit Cloud Build, conditional small-meeting SFU

Official current documentation lists a hard-capped free Build allowance: 5,000 WebRTC participant-minutes/month, 50 GB downstream data/month, 100 connected participants maximum, and 100 audio/video track subscriptions per participant. Allowances are shared across free projects and reset monthly. At quota, new requests fail instead of incurring overage charges. For example, 5 people in a 60-minute call use 300 participant-minutes. These quotas make a **small-meeting pilot** feasible at $0 when the account remains on Build and paid features/agents are not enabled; they do not provide unlimited free meetings. Project/account terms and any payment-card requirement must be confirmed during account creation; not verifiable without account access. LiveKit SDK credentials must be used server-side to sign access tokens and never exposed in browser code.

LiveKit Cloud provides an SFU, avoiding full-mesh browser media. Its Build concurrency ceiling does not mean 100 participants can all publish video: media subscription and network constraints require classroom mode with cameras off, teacher video/screen share, selective subscriptions and audio-first fallback. **100+ is not available under the documented 100 connected participant Build cap**, and even 100 connected users is only a provider ceiling, not a tested NEXORA capacity guarantee. LiveKit Cloud service location/edge selection is provider-managed; actual room placement should be checked in the project configuration.

Other video findings:

- **Daily Video:** 10,000 participant-minutes/month then $0.004/min, with no hard stop; the service explicitly says calls continue and overages are billed. It conflicts with the no-bill requirement.
- **Whereby Embedded:** Explore free plan offers 2,000 participant-minutes/month, max 200 participants/24 active videos, and no extra minutes; Build is paid usage-based. Must confirm commercial embedding terms and card/account requirements before selection. It is not a sustainable guaranteed free university service.
- **meet.jit.si:** Terms permit only 25 aggregate active endpoints/month at no cost; operator can limit use or require paid service. Not suitable as NEXORA’s embedded university service.
- **Self-hosted LiveKit / plugNmeet / Jitsi / BigBlueButton / MiroTalk:** open-source code is not hosting. Render is not a reliable SFU host: free web services spin down after 15 minutes without inbound HTTP/WebSocket activity, may restart, have ephemeral disks and a single instance; a media SFU needs public UDP, bandwidth, stable uptime and TURN fallback. OCI Always Free offers up to 2 OCPUs/12 GB A1 plus limited resources in a home region, but capacity can be unavailable, public networking/firewall setup is required, and instances meeting 7-day idle CPU/network/memory thresholds may be reclaimed. It requires account sign-up (usually phone and card); therefore it is not a reliable, zero-risk media-hosting recommendation. No separate self-hosted video engine is selected.
- **Browser P2P:** WebRTC needs signaling plus STUN/TURN for NAT/firewall traversal. Full-mesh is suitable only for a small experimental group, depends on peer uplink and free TURN is not guaranteed. It is not selected as the primary production design.

## Whiteboard decision

Select **Excalidraw (`@excalidraw/excalidraw`) + Supabase Realtime**. Excalidraw is MIT-licensed, embeds in React, provides editable drawing scenes and supports PNG/SVG/native scene export. It does not provide host-app collaboration by itself, so NEXORA must implement scene/element synchronization, presence/cursors, permissions, conflict handling and persistence. Its scene format is suitable for editable JSON snapshots. A truthful PDF export should be generated from vector SVG/print output, not a renamed screenshot. Full requested table editing is not a native Excalidraw feature; do not claim it until a compatible extension or explicit table implementation is designed and verified.

Supabase Free currently documents 200 peak Realtime connections, 2 million messages/month, 100 messages/second, 100 channel joins/second, and 256 KB broadcast payloads. Exceeding free Realtime quotas is not stated as an automatic charge on Free, but it can reject/disconnect traffic; plan limits and current project usage must be checked. Supabase Free also documents 500 MB database, 1 GB storage, 5 GB egress, 50,000 MAU and project pausing after one week inactive. Free has no uptime SLA or automatic database backups. The project’s actual plan, usage, storage buckets, and spend-cap configuration are **unknown**. Boards should store editable elements in authorized rows, with size/rate limits and debounced snapshots; images belong in Supabase Storage only after quota and bucket policy review. Do not put image binaries in Realtime messages or ordinary rows.

Excalidraw is the selected board engine. tldraw is not selected because its current SDK license prohibits production use absent a license key/agreement. Frappe Draw is an AGPL-3.0 Vue/Frappe app (not a drop-in React component), and WBO is AGPL-3.0 with an independent server/persistence requirement; neither is as direct a fit for this app.

## Cost, billing and operations

- **Expected added monthly cost:** $0 / ৳0 only if remaining on LiveKit Build within hard caps (or leaving the video integration disabled), using existing Supabase Free within quotas, and not adding hosted infrastructure. No paid upgrade, card, or billing setting was changed.
- **Billing risk:** Daily overages bill automatically; do not use it. LiveKit Build is documented as hard-capped, but selecting/upgrading plans or enabling separately metered features can change this. Disable/omit agents, recording, ingress/egress, phone, and paid plan features by default. Confirm dashboard plan and billing account before connecting keys. Supabase Free usage can fail at limits; paid upgrades/add-ons could cost money, so do not enable them.
- **Uptime/availability:** Supabase Free has no uptime SLA and may pause after inactivity. Render free web services spin down and can restart. LiveKit Build has free-tier service limits; uptime and availability are provider-controlled. No meeting can be promised to run indefinitely.
- **Meeting duration:** No application duration timer should be added. A call may continue while provider/session and monthly quotas permit it; it can fail when technical or provider limits are reached. This is not unlimited free hosting.
- **Required external setup if proceeding:** create/verify a LiveKit Cloud Build project, confirm the free tier and hard-cap behavior for this account, supply server-only LiveKit URL/key/secret through Render’s secret manager (never chat or `VITE_` variables), and confirm Supabase plan/quota, RLS policies and authorized board storage. Google OAuth/Supabase NEXORA identity remains authoritative. No credentials are requested here.
- **Capacity conclusion:** small calls are feasible in principle; 100+ attendees are not supported by the documented LiveKit Build 100 participant cap. Even below that, NEXORA must load-test real media before claiming a limit. 100 WebSocket clients would not verify video capacity.

## Architecture decision

1. Reuse NEXORA Google-authenticated identity and Supabase.
2. For video, use LiveKit Cloud Build only as a voluntary, hard-capped small-meeting provider; issue short-lived room grants through an authenticated Express endpoint. Do not fall back to a paid service. If provider configuration is absent or the quota is exhausted, show an explicit unavailable message and leave NEXORA auth untouched.
3. For boards, use Excalidraw editable scene data with Supabase Realtime presence/broadcast and RLS-protected persistence. Enforce quotas and autosave limits.
4. Keep the design modular so NEXORA can still provide meeting scheduling/chat/board tools when video is unavailable, while clearly separating those implemented features from media connectivity.

## Implementation status

- IMPLEMENTED: Research report and architecture decision only.
- TESTED LOCALLY: Not applicable; no feature code changed.
- DEPLOYED: No.
- VERIFIED IN PRODUCTION: No; production host was not resolvable in this environment.
- NOT YET VERIFIED: Render plan/service variables, Supabase project plan/usage/storage, LiveKit account requirements, any real call, and all proposed feature behavior.

No source files, environment variables, database migrations, external accounts, or services have been changed. This report follows the instruction to complete research before implementation. Feature implementation is intentionally pending this architecture decision and required provider-account facts.

## Official sources

- [LiveKit quotas and limits](https://docs.livekit.io/deploy/admin/quotas-and-limits/)
- [LiveKit billing](https://docs.livekit.io/deploy/admin/billing/)
- [LiveKit token generation](https://docs.livekit.io/home/server/generating-tokens)
- [Daily video pricing](https://www.daily.co/pricing/video-sdk/)
- [Whereby Embedded pricing](https://whereby.com/information/embedded/pricing)
- [Whereby free plan](https://support.whereby.com/en/articles/4403394)
- [Whereby terms](https://whereby.com/information/tos)
- [meet.jit.si terms](https://jitsi.org/meet-jit-si-terms-of-service/)
- [Render free service limits](https://render.com/docs/free)
- [Render WebSocket spin-down change](https://render.com/changelog/free-web-services-now-remain-active-while-receiving-websocket-messages)
- [Supabase Realtime limits](https://supabase.com/docs/guides/realtime/limits)
- [Supabase pricing and Free quotas](https://supabase.com/pricing)
- [Oracle Always Free resource limits](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm)
- [Oracle Free Tier reclamation](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier.htm)
- [Excalidraw MIT license](https://github.com/excalidraw/excalidraw/blob/master/LICENSE)
- [Excalidraw collaboration FAQ](https://github.com/excalidraw/excalidraw/blob/master/dev-docs/docs/%40excalidraw/excalidraw/faq.mdx)
- [Excalidraw export API](https://github.com/excalidraw/excalidraw/blob/master/packages/excalidraw/README.md)
- [tldraw production license](https://github.com/tldraw/tldraw/blob/main/LICENSE.md)
- [WBO AGPL-3.0 repository](https://github.com/lovasoa/whitebophir)
- [WebRTC STUN/TURN and signaling](https://developers.google.com/codelabs/webrtc-web)
