# Usability-Report: LOGA3 Automation — für alle nutzbar, egal ob jung oder alt

Stand: 14.12.2026 · Analyse des Repos `main` (v1.2.0)

## Status-Update 14.12.2026 (P0-Schwung)

| Punkt | Status |
|---|---|
| P0-4 Konsole verstecken | ✅ `scripts/pe-gui-subsystem.js` patcht die Windows-exe auf GUI-Subsystem (3→2, lokal am Fake-PE verifiziert); `desktop-entry.js` schreibt Child-Output nach `logs/console.log` (`LOGA3_CONSOLE=1` = alter Modus). **Muss mit `package:win` auf einem Windows-Runner verifiziert werden.** |
| P0-5 Login-Test | ✅ `POST /api/settings/test` nutzt den echten Login-Flow (Browser → Seite → Credentials, kein Download); Button „Verbindung testen" im Einstellungs-Dialog testet auch **ungespeicherte** Formularwerte; 2FA wird erkannt und gemeldet; Playwright-Browser-Fehler werden auf eine benutzerfreundliche Meldung gemappt. Smoke-getestet. |
| P0-1 Installer | ✅ vorbereitet: `scripts/installer/loga3-setup.iss` (Per-User, kein UAC, Desktop-Icon, DE-Oberfläche); `build-desktop.js` baut ihn, wenn Inno Setup existiert; CI installiert es und hängt ihn an den Release an. **Noch nie durchlaufen — erster Windows-CI-Llauf prüfen.** Signierung: CI-Step läuft erst mit Secrets (siehe P0-1 unten). |
| P0-2 Signierung/Notarisierung | ✅ vorbereitet: Windows-Sign-Step + `scripts/macos-sign-notarize.sh` (alle Mach-O signen → notarytool → staple), beides gated über Secrets. **Braucht von dir:** Code-Signing-Zertifikat + Apple Developer Account — Anleitung `docs/CODE-SIGNING.md`. |
| P0-3 Google-OAuth | 📋 Checkliste `docs/GOOGLE-OAUTH-CHECKLIST.md` — inkl. Zwischenlösung: Kolleginnen als **Testnutzer** eintragen (max. 100), dann keine „unverified"-Warnung ohne komplette Verifizierung. Verifizierung selbst = Google-Prozess. |
| Wartungs-Kommunikation | ✅ README DE/EN: „Wartung & Ehrlichkeit über die Technik" (keine LOGA3-API → PDF-Lesen → bei Changes muss gepatcht werden; Wartung Patrick Böhme, KI-gestützt, lokal gehostet). GUI-Footer mit derselben Zeile. |
| Tenants | ✅ Entscheidung: Multi-Tenant-Struktur **bleibt** (sie ist die Basis der geplanten KI-Mapping-Pipeline); St. Elisabeth bleibt Default; für Endnutzer wird es im Wizard (P1-1) so wirken, als gäbe es nur einen AG. |

Noch offen: P0-1/P0-2 brauchen Zertifikate + Secrets (deine Entscheidung),
P0-3 braucht den Google-Prozess. P1/P2 wie unten.

## Status-Update 2 (14.12.2026, P1-Schwung)

**Entscheidung Signierung:** Der Owner trägt keine weiteren Kosten → P0-1/P0-2
bleiben ungesignt; die CI-Steps sind gated und sprungbereit, falls später doch.
Freie Mitigationen (Doku „Run anyway" / „Immö Öffnen") offen.

| Punkt | Status |
|---|---|
| P1-1 Erststart-Wizard | ✅ Einstellungs-Dialog ist jetzt ein 3-Schritte-Wizard: **1 Zugang** (URL+Help-Text statt .env-Wording, Login-Test) → **2 Arbeitgeber** (Mapping, voreingestellt St. Elisabeth — für den Owner-AG ein reiner „Weiter"-Klick) → **3 Automatik & mehr** (Daily-Toggle, Sprache, „Für Fortgeschrittene"-Details mit Headless + Packs). Schritt-Navi oben, Validierung bei Schritt 1, Speichern aus jedem Schritt möglich. Alle Element-IDs unverändert → `convert-tab.js` unberührt. |
| P1-3 Daily-Toggle in GUI | ✅ Settings-Feld `dailyAt` (`''` = aus, `null` = nie gesetzt → Docker-/CLI-Env bleibt gültig, verifiziert). Toggle + Uhrzeit in Schritt 3; Speichern startet/stoppt den Scheduler **sofort** (`restartDailySchedule`); Daily-Output läuft jetzt per `onLog`-Hook ins GUI-Live-Log statt nur in die Konsole. Hinweis im UI: „Die App muss zu dieser Zeit laufen — sie startet sich nicht selbst" (Autostart bleibt P2-1). |
| P1-2 URL-Hilfe | ✅ (Teil) Help-Text in Schritt 1; `.env`-Wording aus dem Endnutzer-UI entfernt (P1-8 teilweise). Known-Tenant-Autocomplete bleibt offen. |
| Verifikation | `npm test` grün; dailyAt-Logik als Unit-Check (gültig/ungültig/aus/null-Env-Erhalt); GUI-Smoke mit isoliertem `LOGA3_PORTABLE_ROOT`: Save → Scheduler-Log „Täglicher Lauf um 07:30" im SSE, Disable → „aus", Datei-Persistenz ok. |

Noch offen aus P1: P1-4 Refresh-Token-Sync (Architektur-Entscheidung), P1-5
Kalender-Schutz, P1-6 Service-Account-Tutorial, P1-7 In-App-FAQ.

Zielgruppe: **Jeder soll die App selbst installieren und nutzen können — egal ob
jung oder alt, mit oder ohne technisches Vorwissen.** Blickwinkel der Analyse:
Installation, Einrichtung, Google-Kalender-Anbindung, tägliche Automatisierung.

---

## 1. Was heute schon gut ist

| Bereich | Was funktioniert |
|---|---|
| Erststart GUI | Ohne Konfiguration öffnet sich der Einstellungen-Dialog automatisch und **nicht schließbar** (`openSettings({required:true})` in `gui/app.js`) — man kann nicht versehentlich ohne Zugangsdaten weitermachen |
| Setup-Banner | Sichtbarer Hinweis "Bitte einmal Benutzername und Passwort speichern" mit Button "Jetzt einrichten" |
| Geführter Ablauf | 2-Schritte-Leiste (1 · Monate laden → 2 · Kalender), automatisch zu Schritt 2 gescrollt nach erfolgreichem Download |
| Download | Buttons "Alle fehlenden laden", "Aktueller Monat", Auswahl mit Zählstand; Live-Log; Abbrechen-Button; 2FA-Hinweis ("Bei 2FA im Browserfenster bestätigen") |
| Auto-Konvertierung | Nach Download läuft die Umwandlung automatisch — kein zweiter Handgriff |
| Google (GUI-Pfad) | Eingebauter OAuth-Web-Client: "Mit Google verbinden" → Google-Popup → Kalenderauswahl → "Neuer Kalender"-Button. **Kein Service Account nötig** |
| `.ics`-Export | Button mit Klartext-Hinweis ("Apple Kalender, Outlook …"), für Nicht-Google-Nutzer |
| Unbekannte Schicht-Codes | User-Mapping direkt in der UI (Codes eintragen, speichern) + "Unterstützung anfragen"-Formular für fremde Arbeitgeber |
| Updates | Update-Prüfung mit Consent ("Download nur nach deiner Zustimmung") |
| Zugangsdaten | Passwort nur lokal (`data/loga3-settings.json`, Mode 0600), Converter sieht keine Credentials; GUI-Text sagt das bereits |
| Sprache | DE/EN i18n, Deutsch als Default — passt zur Zielgruppe |
| Desktop-App | Chromium ins Bundle gepackt (kein `playwright install` nötig), Browser öffnet automatisch (`LOGA3_OPEN_BROWSER=1`), PDF-Ordner per Button öffnbar |
| Portable | Daten neben der App (`LOGA3_PORTABLE_ROOT`), AppImage schreibt `loga3-data/` daneben |

**Fazit Teil 1:** Der manuelle Kernfluss (einmalig laden → Kalender) ist für
Menschen ohne technisches Vorwissen überraschend gut durchdacht. Die Löcher sitzen überwiegend bei **Installation**,
**Vertrauen (Signierung)** und **Automatisierung**.

---

## 2. Schwachstellen nach Schweregrad

### A. Installation / Download (schwerwiegend)

1. **Kein echter Installer.** Windows = ZIP entpacken + `Loga3.exe`; Linux = `tar.gz`
   (entpackt + chmod +x nötig) oder AppImage; Mac = ZIP. Viele Menschen ohne technisches Vorwissen scheitern regelmäßig an
   "Entpacken", "Datei ist blockiert", "chmod".
2. **Windows SmartScreen:** Die `.exe` ist **unsigniert** (kein signtool/codesign im
   Build-Script). Endnutzer sehen "Microsoft Defender SmartScreen schützte Ihren PC" und
   brechen ab. Gleiches Problem auf macOS (Gatekeeper; "Rechtsklick → Öffnen" steht
   nur im README, den der Nutzer nie liest).
3. **Konsole bleibt offen:** `desktop-entry.js` startet mit `windowsHide: false` und
   `stdio: inherit` — unter Windows bleibt ein schwarzes Konsolenfenster stehen, das
   Viele halten das für einen Fehler.
4. **Kein Autostart.** Wer die App tglich nutzen will, muss sie manuell starten.
5. **Datenort unklar:** Daten liegen neben der `.exe`. Wer aus "Downloads" entpackt und
   später aufräumt, verliert Zugangsdaten + PDFs ohne Warnung.
6. **Große Downloads** (Chromium im Bundle) ohne Vorwarnung auf der Release-Seite.

### B. Erste Einrichtung in der GUI (mittel)

7. **LOGA3-URL-Rätsel:** Das Einstellungs-Feld verlangt die Tenant-URL, der Hinweis
   lautet "Tenant-URL deines Arbeitgebers (aus .env: LOGA3_BASE_URL oder hier speichern)"
   — **.env-Wording unverständlich für Nicht-Techniker**, und woher bekommt eine
   Kollegin im Pflegedienst die URL? Keine Hilfe, keine Known-Tenant-Liste, kein
   "Frag deine Administration".
8. **Kein Login-Test:** Fehler beim Passwort/der URL fallen erst beim nächsten Download.
   Ein "Verbindung testen"-Button im Dialog fehlt.
9. **Dev-Wording lekt ins UI:** `.env`-Hints im Einstellungsdialog (`baseUrlHint`),
   "Erweitert: PDFs manuell wählen", Pack-ZIP-Installation im normalen Einstellungs-
   modal — für die meisten Endnutzer nur Noise.
10. **Kein Willkommens-Tutorial/Wizard:** Der Setup-Dialog ist eine Formularwand aus 4
    Fieldsets (Zugang, Mapping, Packs). Hilfreich wäre ein geführter 3-Schritt-
    Wizard: URL → Login testen → fertig. Mapping/Packs erst im 2. Schritt.

### C. Google Kalender (mittel — aber vertrauenskritisch)

11. **OAuth-Bildschirm "Unverified app":** Der eingebaute Web-Client ist (vermutlich)
    nicht bei Google verifiziert. Nutzer sehen dann "Google hat diese App nicht überprüft"
    und brechen ab — genau der Moment, in dem das Projekt stirbt. Either OAuth-
    verification durchlaufen, oder Consent-Screen mit App-Name/Logo/Privacy-Policy
    sauber einreichen.
12. **Service-Account-Tutorial fehlt komplett** (per grep bestätigt): Der tägige
    Headless-Sync (`src/loga3-calendar-sync.js`) braucht `GOOGLE_CALENDAR_ID` +
    `GOOGLE_SERVICE_ACCOUNT_FILE` als Env-Variablen. Wie man ein Google-Cloud-Projekt
    anlegt, Calendar API aktiviert, einen Service Account erzeugt und die JSON herunterlädt
    — **steht nirgends**. Nur ein Satz im README. Für Docker-/Power-User relevant, für
    Menschen ohne IT-Vorwissen praktisch nicht zu bewerkstelligen.
13. **Gefährlicher Sync-Default:** "Sync löscht im gewählten Kalender alle Termine im
    Schicht-Zeitraum und legt sie neu an." Wählt der Nutzer versehentlich seinen
    Hauptkalender, verschwinden private Termine im Zeitraum. Schutz nötig: nur
    app-eigene Kalender anbieten / Bestätigungsdialog bei fremdem Kalender.
14. **GUI-Verbindung bricht nach Neustart auf frische OAuth-Session:** Token wird nicht
    gespeichert, nur stilles Re-Auth solange die Browser-Session gilt. Auf dem
    Desktop-PC (eigener Browser-Profil-Flow) unklar verhalten — im Daily-Pfad gar
    nicht möglich (Node ohne Browser).

### D. Einmalig vs. tglich automatisiert (strukturelle Lücke)

15. **Zwei Welten, keine Brücke:**
    - **Einmalig/manuell:** funktioniert gut über die GUI.
    - **Tglich:** existiert nur als `LOGA3_DAILY_AT` Env-Variable (Docker) bzw. CLI.
      Der Scheduler (`startDailySchedule`) hängt zwar am GUI-Server-Prozess, aber es
      gibt **keine GUI-Oberschfläche** — kein Toggle "täglich automatisch um HH:MM",
      keine Statusanzeige "zuletzt erfolgreich: …", kein Fehler-Benachrichtigung.
    - Desktop-Nutzer haben keinen Weg, die App tglich laufen zu lassen.
      Autostart + GUI-Toggle + Google-Sync ohne Service Account (Refresh-Token-Flow
      oder Google-Verknüpfung im Browser-Profil) wären das fehlende Stück.
16. **Kein Erfolgs-/Fehlerfeedback für Automation:** Läuft der Daily-Job nachts fehl
    (Passwort geändert, 2FA), erfährt der Nutzer davon nichts — Log steht in `logs/`.

### E. Dokumentation / Support (mittel)

17. `docs/` enthält nur `MOBILE.md`. **Keine Nutzer-Doku**: kein FAQ, kein Tutorial,
    keine Screenshots. Troubleshooting steht nur im README (3 Zeilen).
18. Fehlermeldungen teils DE teils EN; Konsolen-Meldungen ("Port 3847 is already in
    use", "LOGA3 bundle: …") sieht der GUI-Nutzer nie — Fehler müssen in der GUI
    landen, nicht im Terminal.
19. Kein "Fehler melden"-Knopf mit gebündeltem Log (das Parser-Support-Formular existiert,
    ein allgemeines Problem-Report nicht).

### F. Sicherheit/Vertrauen (hinnehmbar, erwähnenswert)

20. Passwort liegt als Klartext-JSON lokal (0600). Für Einzelfall-Nutzung ok, aber der
    Einstellungs-Text sollte es ehrlicher einordnen ("nur auf diesem PC lesbar").
21. GUI ohne Auth auf `127.0.0.1` — okay; README warnt vor Netzwerk-Freigabe.

---

## 3. Was-added werden muss — priorisiert

### P0 — ohne die springen viele Nutzer ab

| # | Maßnahme | Aufwand |
|---|---|---|
| P0-1 | **Windows-Installer** (Inno Setup/MSIX) statt ZIP + **Code-Signing-Zertifikat**; alternativ mindestens SmartScreen-Anleitung mit Screenshot im Release | Mittel (Zertifikat kostet) |
| P0-2 | **macOS notarization** (Developer-Account, `notarytool` im `desktop.yml`); Linux: AppImage von Anfang an als Empfohlenes bewerben, `.deb` als Secondarie | Mittel |
| P0-3 | **Google-OAuth-Verification** (oder Consent-Screen mit Logo, App-Name, Datenschutz-Seite) — sonst "Unverified app"-Warnung im kritischen Moment | Mittel (Prozess, keine Code) |
| P0-4 | **Konsolenfenster unter Windows verstecken/minimieren** (`windowsHide: true` bzw. minimierter Start) | Klein |
| P0-5 | **"Verbindung testen"-Button** im Einstellungen-Dialog (Login durchspielen, Ergebnis inline) | Klein–Mittel |

### P1 — macht es wirklich benutzerfreundlich

| # | Maßnahme | Aufwand |
|---|---|---|
| P1-1 | **Erststart-Wizard** statt Formularwand: Schritt 1 URL+Login, Schritt 2 Mapping (mit Vorschlag "dein Arbeitgeber?"), Schritt 3 "Fertig". Packs/Headless/Erweitertes hinter "Für Fortgeschrittene" | Mittel |
| P1-2 | **URL-Hilfe:** Known-Tenant-Autocomplete (Pflegeklinik-Ketten etc.) + Fallback-Text "Die Adresse steht in deinem LOGA3-Lesezeichen / frag deine Planung" | Klein |
| P1-3 | **Tglich-Modus in der GUI:** Toggle "Automatisch täglich um __ Uhr holen" (schreibt `LOGA3_DAILY_AT` in die Settings statt nur Env), Statuskarte "Letzter Lauf: ✓ 06:00 / ✗ Fehler — Log öffnen" | Mittel |
| P1-4 | **Google-Sync ohne Service Account für Desktop:** OAuth mit `access_type=offline` + Refresh-Token lokal speichern, damit der Daily-Job den GUI-OAuth-Weg nutzen kann. Damit brauchen Endnutzer **nie** einen Service Account; der bleibt nur für Docker | Mittel–Groß |
| P1-5 | **Kalender-Schutz:** Sync nur auf app-eigene/neu angelegte Kalender erlauben oder harte Bestätigung ("Dieser Kalender enthält 143 Termine — wirklich überschreiben?") bei Auswahl eines Hauptkalenders | Klein–Mittel |
| P1-6 | **Service-Account-Tutorial** (`docs/TUTORIAL-google-service-account.md`, DE+EN, mit Screenshots) — für Docker-/Power-User; im README nur als Link | Klein |
| P1-7 | **In-App-FAQ / Troubleshooting-Center:** Fehler → passende Hilfe mit "Log öffnen", "PDF-Ordner öffnen", "Support-Formular" | Klein–Mittel |
| P1-8 | Alle Dev-Wording-Teile aus dem Endnutzer-UI entfernen (`.env`-Hints, ZIP-Installation im Standard-Dialog) | Klein |

### P2 — Komfort

| # | Maßnahme |
|---|---|
| P2-1 | Autostart-Option (Registry/Launchd/Systemd) im Einstellungs-Dialog |
| P2-2 | Self-Update der Binary (aktuell: nur Release-Seite öffnen, manuelles Entpacken) |
| P2-3 | Autostart-Warnt wenn Datenordner z. B. in "Downloads" liegt (" verschieben?") |
| P2-4 | Fehler-Benachrichtigung im GUI wenn der Daily-Job fehlschlägt (Toast, nicht nur Log) |
| P2-5 | "Fehler melden"-Button mit gebündeltem anonymisiertem Log |
| P2-6 | `.deb`/`.rpm`-Pakete für Linux |

---

## 4. Antwort auf die Kernfrage: "einmalig oder tglich automatisiert?"

Beide Nutzungsprofile existieren heute, sind aber ungleich behandelt:

| Profil | Heute | Zielbild |
|---|---|---|
| **Einmalig** (z. B. Qualifikationsnachweis, einzelner Monat) | ✅ funktioniert (GUI → .ics oder Google-Popup) | unverändert, aber mit P0-3 (OAuth-Verifizierung) damit es durchgeht |
| **Regelmäßig manuell** (Monatlich selbst klicken) | ✅ funktioniert | + Wizard, + Login-Test |
| **Voll automatische tglich** | ❌ nur Docker-Env/CLI, mit Service Account | GUI-Toggle (P1-3) + Refresh-Token-Sync (P1-4) + Autostart (P2-1) + Fehler-Toast (P2-4) |

Die Empfehlung: **Einmalig/monatlich ist der Hauptanwendungsfall und fast fertig** —
P0-Punkte + Wizard reichen. **Tglich-Automatik ist ein eigenes Feature-Paket
(P1-3/P1-4/P2-1)** und lohnt sich als zweite Ausbaustufe, weil sie entweder den
OAuth-Refresh-Token-Flow (etwas Architektur) oder zwingend Service Accounts (für
Endnutzer untauglich) braucht.