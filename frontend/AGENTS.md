# Frontend (Next.js) Agent Notes

## Goal
Incrementally migrate the legacy static frontend to Next.js while preserving existing backend API and WebSocket contracts.

## Current Migration Scope
- Phase 1 in `frontend/`:
  - Lobby room list with realtime updates via `/ws/lobby`
  - Create/join room
  - Session restore with `localStorage`
  - Basic room page with websocket state, ready, and leave

## Rules For Changes
- Keep backend endpoint payloads unchanged unless backend and both frontends are updated together.
- Read backend state from websocket `state` messages; request hand data via `{type: \"hand\"}`.
- Use environment variables for backend hosts:
  - `NEXT_PUBLIC_API_BASE`
  - `NEXT_PUBLIC_WS_BASE`
- Keep migration incremental and testable; avoid large all-at-once rewrites.
