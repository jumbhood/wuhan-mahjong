# Backend Agent Notes

## Goal
Keep room state, turn flow, claim resolution, hu/fan validation, and scoring deterministic and server-authoritative.

## Key Files
- `app.py`, `main.py`: FastAPI app/bootstrap
- `routes.py`: HTTP + WebSocket endpoints
- `state.py`: in-memory room/session state
- `game.py`: game flow and action handling
- `win.py`: hu check and fan/scoring rules
- `config.py`: scoring and threshold configuration
- `models.py`: request/response models

## Rules For Changes
- If changing websocket payloads, update frontend handlers in `static/app.js` in the same change.
- If changing fan/hu thresholds, keep display and backend check logic consistent.
- Prefer config-driven rule toggles in `config.py` over hard-coded constants.
- Keep no-database assumption intact unless explicitly requested.

## Validation
- Verify create/join/ready/start/discard/claim/hu/pass flow for 4 players.
- Verify reconnect and session restore still work.
