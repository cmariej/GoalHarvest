# GoalHarvest

Plant your goals. Harvest your growth.

Eine mobile OKR-Webapp ohne Server oder Datenbank. Ziele, Erfolgskriterien, Aufgaben und Messverläufe werden im lokalen Browser gespeichert.

## Starten und veröffentlichen

Node.js und npm installieren und anschließend im Projektverzeichnis ausführen:

```bash
npm install
npm start
```

Die App ist dann unter `http://localhost:4173` erreichbar. Der Server wird mit `Strg+C` beendet. JavaScript-Module werden beim direkten Öffnen der `index.html` über `file://` von Browsern normalerweise blockiert.

Für die Veröffentlichung unter **Settings → Pages → Build and deployment → Source** einmalig **GitHub Actions** auswählen. Der Workflow in `.github/workflows/deploy.yml` veröffentlicht danach jeden Push auf `main`; er kann auch unter **Actions → Deploy to GitHub Pages → Run workflow** manuell gestartet werden. Ein Build-Schritt oder zusätzliches Secret ist nicht erforderlich. Den Status und die tatsächliche Seitenadresse zeigt der Workflow auf GitHub an.

Für die Installation als App und Offline-Unterstützung ist HTTPS erforderlich; GitHub Pages stellt HTTPS bereit.

## Automatischer Status

Ohne Messwert gilt ein Kriterium als „Nicht begonnen“, bei erreichtem Ziel als „Erfüllt“. Für On/Off Track wird der bisher erreichte Fortschritt durch die seit dem Start verstrichene Zeit geteilt und dieses durchschnittliche Tempo bis zur Deadline fortgeschrieben. Erreicht die Prognose mindestens 90 % des Zielwegs, ist das Kriterium „On Track“; andernfalls „Off Track“. Am und nach dem Zieldatum ist ein nicht erfülltes Kriterium „Off Track“. Ein unveränderter Messwert verschlechtert die Prognose mit der Zeit. Frühere manuelle Statuswerte bleiben in alten Sicherungen lesbar, beeinflussen die Anzeige aber nicht mehr.

## Aufgaben sortieren

In der Aufgabenliste lassen sich Aufgaben am Griff ziehen; mit fokussiertem Griff funktionieren auch die Pfeiltasten. Die individuelle Reihenfolge wird mit den App-Daten gespeichert. In der Detailansicht eines Ziels erscheinen seine Aufgaben alphabetisch.

## Synchronisation mit Nextcloud

Unter **Einstellungen** auf jedem Gerät einmalig die Nextcloud-Adresse, den Benutzernamen und ein in Nextcloud unter **Einstellungen → Sicherheit** erzeugtes App-Passwort eingeben. Die App speichert die Datei unter `GoalHarvest/data/GoalHarvest.json` und synchronisiert Änderungen automatisch sowie beim Öffnen, bei Rückkehr zur App und regelmäßig, solange die App geöffnet ist. Eine vorhandene Datei `GoalHarvest.json` im Hauptverzeichnis wird in den neuen Ordner verschoben, sofern dort noch keine Datei liegt. Wenn Nextcloud das Verschieben ablehnt, wird die Datei stattdessen sicher kopiert und das Original bleibt erhalten. Ohne Internet werden Änderungen lokal vorgemerkt. Der Status steht unter **Einstellungen**. Auf dem iPhone muss die App nach einer längeren Pause geöffnet werden; eine ständige Synchronisation im Hintergrund ist nicht garantiert.

Die Zugangsdaten einschließlich App-Passwort werden im Browser auf dem jeweiligen Gerät gespeichert. Nutze ein eigenes, widerrufbares App-Passwort. Jede Änderung erhält einen Zeitstempel. Beim Abgleich gewinnt der neuere **gesamte Datenstand**; Änderungen werden nicht einzeln zusammengeführt. Ältere, noch nicht synchronisierte Änderungen können dadurch überschrieben werden. Die Geräteuhren sollten automatisch eingestellt sein. Bei unterschiedlichen älteren Daten ohne vergleichbare Zeitstempel oder gelöschter Cloud-Datei ist weiterhin eine einmalige Entscheidung erforderlich, damit nicht ohne Grundlage Daten verloren gehen. Nach der Entscheidung wird der ausgewählte Stand mit einer neuen Änderungszeit gespeichert.

**Voraussetzung für GitHub Pages:** Der Nextcloud-Server muss browserseitige WebDAV-Anfragen von der Origin der App über CORS erlauben. Die Freigabe muss unter anderem `GET`, `PUT`, `MKCOL`, `MOVE`, `OPTIONS`, `Authorization`, `Content-Type`, `If-Match`, `If-None-Match`, `Destination` und `Overwrite` erlauben und den Antwortheader `ETag` freigeben. Die notwendige Konfiguration hängt von der Nextcloud-Installation beziehungsweise dem vorgeschalteten Webserver ab. Ohne passende CORS-Freigabe kann GitHub Pages nicht direkt auf Nextcloud zugreifen. Ein eigener Proxy ist in diesem Projekt nicht enthalten.

Eine Möglichkeit ist die Nextcloud-App **WebAppPassword**: Als Administratorin installieren und in ihren Administrationseinstellungen unter den erlaubten WebDAV/CalDAV-Origins `https://cmariej.github.io` eintragen. Die Origin enthält weder den Repository-Namen noch einen abschließenden Schrägstrich. Für den lokalen Entwicklungsserver muss dessen Origin bei Bedarf separat freigegeben werden. Anschließend unter den persönlichen Nextcloud-Sicherheitseinstellungen ein eigenes App-Passwort für GoalHarvest erzeugen und dieses auf jedem Gerät in GoalHarvest hinterlegen. App-Passwörter nicht im Repository speichern.

Für lokale Tests muss zusätzlich die tatsächlich im Browser verwendete Adresse freigegeben werden: `http://127.0.0.1:4173` oder `http://localhost:4173`. Diese beiden Adressen gelten als unterschiedliche Origins. Sie können zusätzlich zur GitHub-Pages-Origin eingetragen werden.

Die anonymen CORS-Vorabfragen lassen sich ohne Zugangsdaten prüfen mit:

```bash
node scripts/check-nextcloud-cors.mjs https://cloud.example.com https://cmariej.github.io
```

Dieser Test überprüft nur die Vorabfreigabe. Die Anmeldung und der tatsächliche Datei-Zugriff müssen anschließend in GoalHarvest geprüft werden.

Zusätzliche JSON-Sicherungen können weiterhin unter **Einstellungen** exportiert und importiert werden. Auf dem iPhone lässt sich die App in Safari über **Teilen → Zum Home-Bildschirm** installieren.

## Projektstruktur

- `src/model.js`: Datenmodell, Speicherung und Fortschrittsberechnung
- `src/helpers.js`: gemeinsame Darstellungs- und Formatierungsfunktionen
- `src/view.js`: Seiten, Karten und Diagramme
- `src/forms.js`: Dialoge und Formulare
- `src/app.js`: Ereignisse und App-Steuerung
- `src/sync.js`: Nextcloud-Verbindung und Konflikterkennung
- `style.css`: responsive Gestaltung; `sw.js`: Offline-Cache
