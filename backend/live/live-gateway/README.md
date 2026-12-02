# Live Gateway (Go)

The streaming entry point for live cooking. Kitchen owns the session state, and AI Core owns the assistant. The Live Gateway connects the two.

- `POST /v1/live/tickets {session_id}`: reached through the API gateway with a customer token. Kitchen confirms the session belongs to the caller. The answer is a single-use ticket (default 60 s) and the `ws_url`. Tickets live in Redis (`GETDEL`), so any replica accepts them. Without `REDIS_URL` they are kept in memory, which only works with one instance.
- `GET /v1/live/ws?ticket=..&lang=..`: the WebSocket. The app dials it directly. The protocol is in `contracts/openapi/live.json` (`info.description`).

Rules it enforces:
- A new utterance or `interrupt` cancels the answer in flight. A late answer is never sent and never changes the step (FR-COOK-03).
- A spoken "next" that passes AI Core's safety gate is applied by Kitchen as an `advance` from `source: assistant`. It is applied against the session version read before the AI call, so it cannot land on a state that moved meanwhile. The Kitchen action id is derived from the request id, so a retry is not applied twice.
- A camera frame never moves the step by itself (FR-COOK-02). The app gets `requires_confirmation` and the cook taps.
- Frames: at most one in flight and one per `LIVE_FRAME_INTERVAL_MS` (default 1000). Extra frames are dropped, not queued.
- Quota or AI failure turns into `degraded` with `allowed_mode: manual`.
- A change made from one device is pushed to the session's other devices on the same instance. Several replicas will need a pub/sub fan-out, which is not built yet.

Environment: `INTERNAL_TOKEN` (at least 32 characters), `KITCHEN_URL`, `AI_URL`, `REDIS_URL`, `LIVE_PUBLIC_URL` (what the app dials, default `ws://localhost:8100`), `LIVE_ALLOWED_ORIGINS` (browser origins; native apps send none), `LIVE_TICKET_TTL_SECONDS`, `AI_TIMEOUT_SECONDS` (15), `PORT` (8100).

```bash
go test -race ./...     # fake Kitchen and AI Core: tickets, interruption, frames, two devices, quota
go run .                # with the env above
```

The end-to-end test with real Keycloak, Kitchen and AI Core is in `backend/api/gateway/test/gateway.test.ts`.
