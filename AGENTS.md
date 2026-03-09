# AGENTS Guide

This repository is a 4-player Wuhan Mahjong web game.

## Tech Stack
- Backend: FastAPI + WebSocket (`backend/`)
- Frontend: static HTML/CSS/JS (`static/`)
- Storage: in-memory room/session state (no database)

## Run
```bash
cd /Users/bohaozhang/python/wuhan-mahjong
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn backend.main:app --reload --host 0.0.0.0 --port 8000
```

## Working Rules
- Keep gameplay logic authoritative in backend code.
- Keep frontend as state rendering + interaction layer.
- Avoid breaking websocket event payload shapes unless both backend and frontend are updated together.
- Preserve session restore behavior (`localStorage`) unless explicitly changing reconnect design.
- Update `PROJECT_STATUS.md` when rule/scoring/game-flow behavior changes.

## Scope Notes
- For backend-specific guidance, see `backend/AGENTS.md`.
- For Next.js frontend migration guidance, see `frontend/AGENTS.md`.
- For legacy static frontend guidance, see `static/AGENTS.md`.
