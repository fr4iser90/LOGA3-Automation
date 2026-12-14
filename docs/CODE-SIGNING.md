# Code-Signierung & Notarisierung (P0-1 / P0-2)

Ohne Signierung zeigen Windows SmartScreen („unbekannter Herausgeber") und macOS
Gatekeeper Warnungen — für computer-unerfahrene Endnutzer ein Abbruchgrund.
Die CI-Steps sind schon eingebaut und **laufen erst, wenn die Secrets gesetzt sind**.

## Was nötig ist

| Ziel | Account / Ware | CI-Secrets |
|------|----------------|------------|
| Windows | Code-Signing-Zertifikat (OV oder EV). Aktueell günstigste Option ohne Hardware-Token: **Azure Trusted Signing** (~9,99 $/Monat) oder ein Certum/OpenSource-Zertifikat. Alternative mit Hardware: SafeNet/Keyless | `WINDOWS_SIGNING_PFX_B64` (Base64 der `.pfx`), `WINDOWS_SIGNING_PASSWORD` |
| macOS | **Apple Developer Program** (99 $/Jahr) + „Developer ID Application"-Zertifikat, als `.p12` exportiert; App-spezifisches Passwort von appleid.apple.com; Team-ID | `MACOS_SIGNING_P12_B64`, `MACOS_SIGNING_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` |

## Einrichten

1. Secrets in GitHub unter **Settings → Secrets and variables → Actions** anlegen
   (Repository-Secrets reichen).
2. `.pfx`/`.p12` base64-kodieren:
   ```bash
   base64 -w0 cert.pfx   # Windows
   base64 -i cert.p12 | pbcopy   # macOS
   ```
3. Nächster Push auf `main` bzw. Tag `v*` — die Steps
   „Sign Windows binaries" / „Sign & notarize" laufen dann automatisch.

## Wichtig zu wissen

- **Windows:** Auch ein gültiges Zertifikat braucht „Reputation" — SmartScreen
  stuf die neue Signatur erst über die ersten Tage/Wochen als vertrauenswürdig ein.
  Azure Trusted Signing umgeht das Hardware-Token-Hindernis bei OV-Zertifikaten.
- **macOS:** Der Sign-Step signiert **alle** Mach-O-Dateien im Bundle (node,
  Launcher, Chromium + Helper), zippt neu, reicht bei notarytool ein und stapleet
  das Zip. Ohne diesen Schritt bleibt der alte ZIP-Weg mit „Rechtsklick → Öffnen".
- Beides ist **additiv**: Fehlen die Secrets, bauen die Jobs genau wie vorher
  (unsignde ZIPs). Nichts bricht.

## Verifikation nach dem ersten signierten Release

- Windows: Rechtsklick auf `Loga3.exe` / Installer → Eigenschaften →
  „Digitale Signaturen" → Vorhanden, Herausgeber = eigener Name.
- macOS: `spctl -a -t open --context context:primary-signature -v dist/loga3-mac-arm64.zip`
  bzw. Doppelklick ohne Gatekeeper-Warnung auf einem frischen Nutzer-Account.