# Manatec Mobile

Expo (React Native) app for Manatec Digital.

## Dev
```bash
npm install
npx expo start --host lan
```

Set `EXPO_PUBLIC_API_URL=http://<lan-ip>:8099/api/v1` when running on a physical device.

## Checks
```bash
npm run typecheck
npm test -- --runInBand
```

## Build (EAS)
```bash
npx eas build --profile preview --platform android
npx eas build --profile production --platform android
```

Config: `app.json`, `eas.json`. Deep link scheme: `manatec://`.
