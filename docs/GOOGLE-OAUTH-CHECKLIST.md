# Google-OAuth-Checkliste (P0-3)

Die GUI verbindet Google über einen **eingebauten OAuth-Web-Client**
(`BUILTIN_GOOGLE_CLIENT_ID` in `converter/src/google.js` und
`src/loga3-settings.js` — Projekt „ShiftPlanConverter"). Kein Service Account
für Endnutzer nötig — aber der Consent-Screen braucht Arbeit, sonst zeigt Google
im kritischen Moment **„Google hat diese App nicht überprüft"** und Laien brechen ab.

## 1. Bestandsaufnahme (Google Cloud Console)

- [ ] Projekt der Client-ID `443643010945-…apps.googleusercontent.com` öffnen
      (APIs & Dienste → Anmeldedaten).
- [ ] OAuth-Zustimmungsbildschirm prüfen: **Extern** (nicht intern — sonst nur
      Workspace-Nutzer desselben Google-Konts).

## 2. Zustimmungsbildschirm ausfüllen

- [ ] App-Name: z. B. **„LOGA3 Dienstplan"** (der Name, den Nutzer im Google-Popup sehen).
- [ ] Unterstützte E-Mail-Adresse (echtes Postfach — reviewer@… reicht nicht).
- [ ] **Datenschutzrichtlinien-URL** (Pflichtfeld; für die Verifizierung zwingend).
      Eine einfache Seite auf shift.fr4iser.com oder GitHub Pages tut es:
      „Die App speichert Zugangsdaten und PDFs nur lokal; Google-Nutzer werden
      ausschließlich zum Kalender-Sync autorisiert."
- [ ] Autorisierte JavaScript-Originen müssen beides enthalten:
      - `http://127.0.0.1:3847` (Desktop-GUI)
      - `https://shift.fr4iser.com` (PDF-only Web-Converter, gleicher Client)
- [ ] Scopes: `calendar` und `calendar.events` (werden vom Code angefragt).

## 3. Zwischenlösung ohne Verifizierung: Testnutzer

Solange die App nicht verifiziert ist, können **nur Testnutzer** (max. 100)
sich anmelden. Für den eigenen Arbeitgeber (St. Elisabeth) realistisch:

- [ ] Alle Kolleginnen/Kollegen, die die App nutzen sollen, als **Testnutzer**
      im Zustimmungsbildschirm eintragen (Google-Konten der Nutzer).
- [ ] damit sehen diese Nutzer **keine** „unverified"-Warnung.

⚠️ Nicht-endnutzbar für Öffentlichkeit: Fremde Nutzer sähen die Warnmaske.
Für offene Distribution ist Schritt 4 Pflicht.

## 4. Verifizierung beantragen (für offene Distribution)

- [ ] „Verifizierung anfordern" im Zustimmungsbildschirm.
- [ ] Benötigt: Datenschutz-URL, Screencast der Anmeldung (Popup → Kalender-
      Auswahl → Sync), kurze Begründung der Scopes.
- [ ] Prüfzeit: Tage bis Wochen. Bis dahin läuft die App nur mit Testnutzern.
- [ ] Nach Erfolg: Warning verschwindet für alle.

## 5. Prüfen nach jeder Änderung

1. `npm run gui` → http://127.0.0.1:3847 → „Mit Google verbinden".
2. Google-Popup muss den App-Namen „LOGA3 Dienstplan" zeigen.
3. Kalenderauswahl + „Kalender synchronisieren" durchspielen.

## Hinweis: Daily-/CLI-Pfad bleibt Service-Account

Der headless tägliche Lauf (`LOGA3_DAILY_AT`, Docker) nutzt weiterhin
`GOOGLE_CALENDAR_ID` + `GOOGLE_SERVICE_ACCOUNT_FILE` — für Laien ist das nichts.
Ein Tutorial dafür (`docs/TUTORIAL-google-service-account.md`, P1-6) soll zeigen,
wie man das Google-Cloud-Projekt, die Calendar API und den Service Account
Schritt für Schritt anlegt. Bis dahin nur für Docker-/Power-User relevant.