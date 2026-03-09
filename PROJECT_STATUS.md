# Wuhan Mahjong Web Game - Project Status and Plan

Last updated: 2026-03-09

## Completed

### Core Architecture
- FastAPI backend with static frontend pages.
- Session-based in-memory storage (no database).
- WebSocket synchronization for room state and hand updates.
- Modular backend structure: `backend/app.py`, `backend/routes.py`, `backend/game.py`, `backend/win.py`, `backend/tiles.py`, `backend/state.py`.

### Rules and Gameplay
- Wuhan Mahjong rules with pizi (`zhong` / `fa`) and laizi support.
- Single-gang allowed for pizi and laizi.
- Players must be "open" before they can win.
- Full claim flow: eat / peng / gang / hu / pass.
- Auto-draw flow enabled (no manual draw action required).
- Laizi and pizi reveal flow implemented.
- Session restore after refresh/disconnect via `localStorage`.

### Scoring Rules (Config-Driven)
Config file: `backend/config.py`
- Base hu fan: 1
- Extra fan:
  - Pizi gang +1
  - Laizi gang +1
  - Dealer win +1
  - Pengpeng hu +1
  - Has laizi but does not use laizi +1
- Score formula: base score x `2^(total fan)`
- Rule tuning is configuration-driven in `config.py`.

### Dealer Logic
- Added `dealer_id` as the true dealer marker.
- Initial dealer is the room creator.
- After a win:
  - If dealer wins -> dealer stays.
  - Otherwise -> dealer changes to the winner.

### Frontend UI/UX
- Lobby main page with tabs and search modal.
- Room UI uses a table layout (top/bottom/left/right seats).
- Current-turn player card uses highlight and breathing effect.
- Discard pile, wall, laizi, and pizi are visualized.
- Tile rendering uses image assets (`static/images`).
- Drag-and-drop discard to discard area.
- Drag placeholder visualization for better feedback.
- Melds (peng / gang / chi) rendered on each player card.

### Frontend Migration (Next.js)
- Added a new Next.js frontend project at `frontend/`.
- Phase 1 migration implemented:
  - Lobby room list with realtime updates via `/ws/lobby`.
  - Create room / join room flow.
  - Session restore (localStorage) and auto-rejoin.
  - Basic room page with websocket state, ready, and leave actions.
- Legacy static frontend in `static/` is still available during migration.

### Interaction and Stability Improvements
- Claim modal is center aligned.
- Auto-skip players with no valid claim options (deadlock prevention).
- Duplicate claim prevention (frontend lock + backend duplicate status response).
- Prompt system for turn and action updates.

### Debug and Explainability
- Hu-check panel includes open-status / hand-validity / fan / pizi conditions.
- Fan-detail logs explain the source of each fan.
- Round-end modal shows winner and fan details, with next-round or leave actions.

---

## Pending / Extensible

### Rules and Validation
- Add richer Wuhan Mahjong fan types (for example: Qing Yi Se, Jiang Yi Se, Feng Yi Se).
- Improve hu validation depth (currently standard hand check + rule constraints).
- Expand dealer handling details (consecutive dealer, round rotation, draw handling).
- The "minimum 5 fan" rule now uses `self_fan + other_player_current_fan >= 5`; threshold can be adjusted in `backend/config.py`.

### UI/UX
- Continue migrating advanced game table features from `static/` to `frontend/`:
  - Seat layout, discard/wall visualization, meld rendering.
  - Claim modal flow (eat/peng/gang/hu/pass).
  - Hu-check/fan-detail panels and round-end modal.
- Make meld visuals closer to real Mahjong layout (gang offset / directional cues).
- Improve discard pile layout realism.
- Add stronger animations (dealing, peng/gang/hu effects).
- Further responsive layout improvements for mobile.
- Improve win celebration effects.

### Feature Extensions
- Chat / voice.
- Spectator mode.
- Room password.
- Room list filtering.
- Round/game statistics.

---

## Important File Index

- Backend
  - `backend/app.py`
  - `backend/routes.py`
  - `backend/game.py`
  - `backend/win.py`
  - `backend/tiles.py`
  - `backend/config.py`

- Frontend
  - `frontend/app/page.js`
  - `frontend/app/room/[roomId]/page.js`
  - `frontend/lib/api.js`
  - `frontend/.env.local.example`
  - `static/index.html`
  - `static/app.js`
  - `static/images/*`

---

## Development Convention
- Any gameplay feature or rule change must be reflected in this document.
