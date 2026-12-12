# TipeCraft 🌍✨

[English](#english) | [Deutsch](#deutsche-version)

---

## English

👉 **Play TipeCraft directly in your browser:** [tipecraft.onrender.com](https://tipecraft.onrender.com)  

💾 **Download Windows Desktop App:** [Download via OneDrive](https://1drv.ms/u/c/2F9E4450505DFC5F/IQCvZdv41cG-RL1qJnpOGwWRAcWeVJTZ-6YaHs7yndEXEqg)  

🐧 **Download Linux Desktop-App :** [Download via OneDrive](https://1drv.ms/u/c/2F9E4450505DFC5F/IQB0AeFc9EQ0TryuSAIG7FXcAWXAty7RBXHPLS1LIZGaEtk)

🍎 **macOS App (Apple Silicon M1/M2/M3):** [Download via OneDrive](https://1drv.ms/u/c/2F9E4450505DFC5F/IQDAG6msVvHKTqZ2AN1vb8GvASQVuzLbb610zuBHhTY0QXs)  

(you can download them also in repleases)
*⏳ Coming soon: iOS and android versions!*

**TipeCraft** is a fully functional, high-performance 3D sandbox  **minecraft** like game in the browser, built completely from scratch! **TipeCraft** features a massive, procedurally generated voxel world with endless possibilities for building, exploring, and surviving.

The project is cross-platform optimized and runs smoothly in web browsers, as a Windows application, and on Android smartphones (fully responsive with custom touch controls).

### 🚀 Features
- **Procedural World Generation:** Endless hills, valleys, and landscapes based on mathematical noise algorithms (perfectly playable up to a limit of 1,048,576 blocks!).
- **10 Unique Biomes:** Explore Forests, Autumn Forests, Mountains, High Mountains, Rivers, Deserts, Jungles, Stony Peaks, Tundras, and Plains (Forest Clearings).
- **Procedural Structures:** Discover generated Desert Pyramids, Underwater Ruins, unique biome-specific Wachtowers, and Abandoned Houses with chests and crafting tables.
- **Living World:** Fully functional 5-minute day/night cycle (updating to 20 mins soon), hostile Zombies spawning in the dark, and an integrated chat command system (`/help`, `/tp`, `/time day/night`).
- **Custom Save System:** Worlds will be saved using a custom-built, highly efficient file format (`.tipeworld`).
- **Cross-Platform:** Optimized controls for keyboard/mouse (PC) and dynamic touch overlays for mobile devices.
- **Ore Generation & Smelting:** Natural underground ore veins and a fully functional furnace logic to smelt items.
- **Tool-Tier System:** Pickaxes with specific mining tiers required to get block drops.

### 🛠️ Roadmap 

- [ ] Add `/health` route in the backend & set up a cron job (e.g., cron-job.org every 10–14 min) to prevent the Render "Waking Up" screen
- [ ] Set up Google Site Indexing (`sitemap.xml`, `robots.txt` & Google Search Console for `tipecraft.onrender.com`)
- [ ] Better GUI (cleaner HUD, inventory & menus)
- [ ] Fix: Closing inventory → properly re-lock/display cursor (`PointerLock`)
- [ ] Fix: Prevent X-ray when stuck inside blocks (display block overlay)
- [ ] Fix: Block mobile scrolling to the website description during gameplay (`touch-action: none`)
- [ ] Fix: Resolve buggy loading screen on mobile for web worlds (add timeout & cancel button)
- [ ] Fix: Render desktop Windows icons sharply and properly
- [ ] Fix: Web worlds stopping randomly (implement WebSocket ping/pong heartbeat)
- [ ] Fix: Synchronize time of day in web worlds
- [ ] Fix: Reliably synchronize chat in web worlds + add basic profanity filter & kick/ban
- [ ] Fix: Enforce world border server-/host-side in web worlds (not bypassable client-side)
- [ ] Fix: Structures generate properly across chunk borders
- [ ] Fix: Correct mob 3D models (pivot points & UV mapping)
- [ ] Fix: Resolve random crashes caused by memory leaks (`geometry.dispose()` / `material.dispose()`)
- [ ] Connect Supabase database to Render backend (for accurate unique player counts & persistent data)
- [ ] Free 100-minute singleplayer demo per device without an account (`localStorage` + `IndexedDB`)
- [ ] Account system for multiplayer & unlimited play
- [ ] Age verification (13+) upon registration (under 13: singleplayer only or parent account + 2h cooldown & liability notice)
- [ ] F3 Debug Screen (FPS, XYZ coordinates, chunk info)
- [ ] Debug world (flat test world for blocks & mechanics)
- [ ] Standalone server software (`wss://`) for free download
- [ ] World setting `isLobby: true | false` for server worlds
- [ ] First-person arms & held blocks/items in hand
- [ ] Offhand slot & shield mechanics
- [ ] Armor system
- [ ] Ranged weapons
- [ ] Better 3D mob models & more mobs
- [ ] Better crafting (more accurate recipes)
- [ ] XP system
- [ ] Enchanting
- [ ] Achievements
- [ ] Infinite Crafting *(bonus feature)*
- [ ] More blocks & biomes
- [ ] Better structures
- [ ] Dimensions
- [ ] Command & Barrier blocks
- [ ] Resource packs (load custom textures)
- [ ] Shader support
- [ ] Mod support *(if technically feasible via plugin/script API)*

## after more than 1000 players
- [ ] Add Legal Notice / Imprint (with parents as legal guardians), Privacy Policy & Terms of Service to the website
- [ ] Set up shop system (cosmetics, voluntary donations & 1-click server hosting only)
- [ ] Introduce ranks: **Premium** (monthly subscription) & **VIP** (one-time annual pass) with chat colors & lobby flight
- [ ] Add transparency notice in the shop (*"At least 25% of revenue goes toward maintenance & further development"* incl. estimation footnote)
- [ ] Change license

### 📄 License & Open Source Guidelines
This project is **Open Source** under the **Creative Commons Attribution-NonCommercial-ShareAlike (CC BY-NC-SA)** license. The game is 100% free and will always remain completely ad-free! No commercial use allowed.

---

## Deutsche Version

👉 **Spiele TipeCraft direkt im Browser:** [tipecraft.onrender.com](https://tipecraft.onrender.com)  

💾 **Windows Desktop-App herunterladen:** [Download via OneDrive](https://1drv.ms/u/c/2F9E4450505DFC5F/IQCvZdv41cG-RL1qJnpOGwWRAcWeVJTZ-6YaHs7yndEXEqg)  

🐧 **Linux Desktop-App herunterladen:** [Download via OneDrive](https://1drv.ms/u/c/2F9E4450505DFC5F/IQCqbTC_JD3jSbIPg-KmnJPHAQWWRj6GpJ_CjXQpXMxkdI0)

🍎 **macOS App (Apple Silicon M1/M2/M3):** [Download via OneDrive](https://1drv.ms/u/c/2F9E4450505DFC5F/IQDAG6msVvHKTqZ2AN1vb8GvASQVuzLbb610zuBHhTY0QXs)  

(man kann die Dateien auch in releases runterladen)
*⏳ Demnächst verfügbar: Versionen für Android und iOS!*

**Tipecraft** ist ein voll funktionsfähiges, performantes **Minecraft** artiges 3D-Sandbox-Spiel im Browser, komplett von Grund auf selbst programmiert! **TipeCraft** bietet eine riesige, prozedural generierte Voxel-Welt mit unzähligen Möglichkeiten zum Bauen, Erkunden und Überleben.

Das Projekt ist plattformübergreifend optimiert und läuft flüssig im Webbrowser, als Windows-Applikation und auf Android-Smartphones (vollständig responsive mit Touch-Steuerung).

### 🚀 Features
- **Prozedurale Weltgenerierung:** Endlose Hügel, Täler und Landschaften basierend auf mathematischen Noise-Algorithmen (spielbar bis zu einer Grenze von 1,048,576 Blöcken!).
- **10 einzigartige Biome:** Entdecke Wälder, Herbstwälder, Berge, Hohe Berge, Flüsse, Wüsten, Dschungel, Felsregionen, Tundras und Plains (Waldlichtungen).
- **Generierte Strukturen:** Erkunde Wüstenpyramiden, Unterwasser-Ruinen, biom-spezifische Wachtürme und verlassene Hütten mit Truhen und Werkbänken.
- **Lebendige Welt:** Funktionierendes Tag/Nacht-System (aktuell 5 Minuten, bald 20), angreifende Zombies in der Nacht und ein integriertes Befehlssystem (`/help`, `/tp`, `/time day/night`).
- **Eigenes Speichersystem:** Welten werden in einem eigens dafür entwickelten, hocheffizienten Dateiformat (`.tipeworld`) gesichert.
- **Cross-Platform:** Optimierte Steuerung für Tastatur/Maus (PC) sowie dynamische Touch-Overlays für Mobilgeräte.
- **Erzgenerierung & Ofen:** Natürliche Erze unter Tage und eine funktionierende Schmelzlogik für den Ofen.
- **Werkzeug-Stufe (Tool-Tiers):** Spitzhaken, die benötigt werden, damit bestimmte Blöcke überhaupt Items droppen.
- **World-Border(2^20):** Die Worldborder schütz Spieler vor floating Point Fehlern
- **Speichersystem(.tipeworld):** so verliert man seinen Fortschritt nicht
### 🛠️ Nächste Features (Geplant)

- [ ] `/health`-Route im Backend einbauen & Cronjob (z. B. cron-job.org alle 10–14 Min.) einrichten, damit der Render „Waking Up“-Screen verschwindet
- [ ] Google Site Indexierung einrichten (`sitemap.xml`, `robots.txt` & Google Search Console für `tipecraft.onrender.com`)
- [ ] Besseres GUI (übersichtlicheres HUD, Inventar & Menüs)
- [ ] Fix: Inventar schliessen → Cursor wieder korrekt sperren/anzeigen (`PointerLock`)
- [ ] Fix: X-Ray verhindern, wenn man in Blöcken steckt (Block-Overlay einblenden)
- [ ] Fix: Mobile Scrollen zur Website-Beschreibung während des Spiels blockieren (`touch-action: none`)
- [ ] Fix: Verbuggten Loading-Screen auf Mobile bei Web-Welten beheben (Timeout & Abbrechen-Button)
- [ ] Fix: Desktop-Windows-Icons scharf und korrekt rendern
- [ ] Fix: Web-Welten stoppen random (WebSocket Ping/Pong-Heartbeat einbauen)
- [ ] Fix: Tageszeiten in Web-Welten synchronisieren
- [ ] Fix: Chat in Web-Welten zuverlässig synchronisieren + einfachen Wortfilter & Kick/Ban einbauen
- [ ] Fix: Worldborder in Web-Welten server-/hostseitig absichern (nicht clientseitig umgehbar)
- [ ] Fix: Strukturen generieren an Chunk-Grenzen korrekt
- [ ] Fix: Mob-3D-Modelle (Pivot-Punkte & UV-Mapping) korrigieren
- [ ] Fix: Random Crashes durch Speicherlecks (`geometry.dispose()` / `material.dispose()`) beheben
- [ ] Supabase-Datenbank mit Render-Backend verbinden (für echte Unique-Player-Zahlen & dauerhafte Daten)
- [ ] Kostenlose 100-Minuten-Singleplayer-Demo pro Gerät ohne Account (`localStorage` + `IndexedDB`)
- [ ] Account-System für Multiplayer & unbegrenztes Spielen
- [ ] Altersabfrage ab 13 Jahren bei Registrierung (unter 13: nur Singleplayer oder Eltern-Account + 2h-Cooldown & Haftungshinweis)
- [ ] F3 Debug Screen (FPS, XYZ-Koordinaten, Chunk-Infos)
- [ ] Debug-Welt (flache Testwelt für Blöcke & Mechaniken)
- [ ] Eigenständige Server-Software (`wss://`) zum kostenlosen Download
- [ ] Welt-Einstellung `isLobby: true | false` für Server-Welten
- [ ] First-Person-Arme & gehaltene Blöcke/Items in der Hand
- [ ] Offhand-Slot & Schild-Logik
- [ ] Rüstungssystem
- [ ] Fernkampfwaffen
- [ ] Bessere 3D-Mob-Modelle & mehr Mobs
- [ ] Better Crafting (akkuratere Rezepte)
- [ ] XP-System
- [ ] Verzaubern (Enchanting)
- [ ] Achievements (Erfolge)
- [ ] Infinite Crafting *(Zusatz-Feature)*
- [ ] Mehr Blöcke & Biome
- [ ] Bessere Strukturen
- [ ] Dimensionen
- [ ] Command- & Barrier-Blöcke
- [ ] Resource Packs (eigene Texturen laden)
- [ ] Shader-Unterstützung
- [ ] Mod-Support *(falls technisch über Plugin-/Script-API möglich)*

##  Ab 1'000 Spielern 
- [ ] Impressum (mit Eltern als gesetzliche Vertreter), Datenschutzerklärung & Nutzungsbedingungen auf der Website einbinden
- [ ] Shop-System einrichten (nur Cosmetics, freiwillige Spenden & 1-Klick-Server-Hosting)
- [ ] Ränge einführen: **Premium** (monatliches Abo) & **VIP** (einmaliger Jahrespass) mit Chat-Farben & Lobby-Fliegen
- [ ] Transparenz-Hinweis im Shop einbauen (*„Mindestens 25 %* der Einnahmen fliessen in Instandhaltung & Weiterentwicklung“* inkl. Schätzungs-Fussnote)
- [ ] Lizenz ändern

### Backend-Konfiguration für Accounts

Für den API-Server müssen in Render `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `ADMIN_ACCOUNT_PASSWORD` und `JWT_SECRET` gesetzt sein. `ADMIN_ACCOUNT_PASSWORD` muss 12–72 Bytes lang sein; `JWT_SECRET` muss mindestens 32 Bytes lang und zufällig sein. Beim Start wird der Admin-Account `TipeCraft` angelegt bzw. aktualisiert. Multiplayer-Verbindungen und Admin-Commands werden serverseitig anhand der angemeldeten Account-Session autorisiert.

 
### 📄 Lizenz & Open Source Richtlinien
Dieses Projekt ist **Open Source** unter der **Creative Commons Attribution-NonCommercial-ShareAlike (CC BY-NC-SA)** Lizenz. Das Spiel ist und bleibt zu 100% kostenlos und komplett werbefrei! Jede kommerzielle Nutzung ist verboten.
