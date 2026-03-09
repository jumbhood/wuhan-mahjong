.PHONY: dev dev-backend dev-frontend

dev:
	./scripts/dev.sh

dev-backend:
	@if [ -x .venv/bin/python ]; then \
		.venv/bin/python -m uvicorn backend.main:app --reload --host 0.0.0.0 --port 8000; \
	else \
		python -m uvicorn backend.main:app --reload --host 0.0.0.0 --port 8000; \
	fi

dev-frontend:
	cd frontend && npm run dev
