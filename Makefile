.PHONY: backend dashboard migrate mobile openapi seed test

# Backend bound to 0.0.0.0:8099 so phones/emulators on the LAN can reach it.
backend:
	cd backend && uvicorn app.main:app --host 0.0.0.0 --port 8099 --reload

dashboard:
	cd dashboard && npm run dev

# Expo dev server. `--host lan` makes hostUri carry the machine's LAN IP, which
# the app then reuses for the API base (physical devices only).
mobile:
	cd mobile && npx expo start --host lan

test:
	cd backend && python -m pytest -q

# Apply database migrations (production deploy step; dev also runs them on startup).
migrate:
	cd backend && python -m alembic upgrade head

# Regenerate the OpenAPI document + dashboard TypeScript types.
# Mobile validates its client against backend/openapi.json via `npm run check:api`
# (mobile/src/api/generated is intentionally not tracked/used).
openapi:
	cd backend && python scripts/export_openapi.py
	cd dashboard && npm run gen:api

# Reset the dev database from seed data (see backend/app/seed.py).
seed:
	cd backend && python -m app.seed