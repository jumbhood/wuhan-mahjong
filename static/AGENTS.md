# Frontend Agent Notes

## Goal
Provide responsive, clear room/lobby UI that reflects backend state accurately and quickly.

## Key Files
- `index.html`: layout and modal structure
- `app.js`: state management, websocket handlers, rendering, interactions
- `images/`: tile and icon assets

## Rules For Changes
- Treat backend as source of truth for game state.
- Keep reconnect/session-restore behavior stable (`localStorage` keys and restore flow).
- When changing room/lobby rendering, verify both HTTP fetch and WebSocket push paths.
- Keep status indicators aligned: seat badges, ready overlay, action buttons, and hu-check panel.
- Prefer compact UI improvements that preserve gameplay clarity.

## Validation
- Check ready button state transition and visibility after join/refresh.
- Check lobby room list stability (no flash/disappear).
- Check claim modal visibility and action disable states.
