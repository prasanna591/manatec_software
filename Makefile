.PHONY: backend dashboard mobile seed test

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

# Reset the dev database from seed data (see backend/app/seed.py).
seed:
	cd backend && python -m app.seed