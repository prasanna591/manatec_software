# Manatec Mobile

Expo (React Native) app for Manatec Digital (Android/iOS primary; web preview).

## Dev
```bash
npm install
npx expo start --host lan
```

Backend must run on plain HTTP `:8099` (same LAN). In dev the app resolves
`http://<metro-host>:8099/api/v1`; override with `EXPO_PUBLIC_API_URL` when needed.

## Checks
```bash
npm run typecheck
npm test -- --runInBand
npm run check:api
```

## Build (EAS)
```bash
npx eas build --profile preview --platform android
npx eas build --profile production --platform android
```

Config: `app.json`, `eas.json`. Deep link scheme: `manatec://`.
Notes: push token is unregistered on sign-out; query cache is cleared on sign-out.
Web preview stores tokens in localStorage (not production-hardened).
