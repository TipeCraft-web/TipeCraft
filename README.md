# TipeCraft 🌍✨

[English](#english) | [Deutsch](#deutsche-version)

---

## English

👉 **Play TipeCraft directly in your browser:** [tipecraft.onrender.com](https://tipecraft.onrender.com)  
💾 **Download Windows Desktop App:** [Download via OneDrive](https://1drv.ms/u/c/2F9E4450505DFC5F/IQCvZdv41cG-RL1qJnpOGwWRAcWeVJTZ-6YaHs7yndEXEqg)  
🐧 **Download Linux Desktop App:** [Download via OneDrive](https://1drv.ms/u/c/2F9E4450505DFC5F/IQB0AeFc9EQ0TryuSAIG7FXcAWXAty7RBXHPLS1LIZGaEtk)  
🍎 **Download macOS App (Apple Silicon M1/M2/M3):** [Download via OneDrive](https://1drv.ms/u/c/2F9E4450505DFC5F/IQDAG6msVvHKTqZ2AN1vb8GvASQVuzLbb610zuBHhTY0QXs)  

*(Desktop builds are also available in the GitHub Releases section. Mobile apps for iOS and Android are coming soon!)*

**TipeCraft** is a high-performance, 3D voxel sandbox game inspired by Minecraft, built completely from scratch for the web. Explore a massive, procedurally generated world with endless possibilities for building, crafting, and surviving—either solo or with friends.

### 🚀 Features
- **Procedural World Generation:** Endless hills, valleys, and flat grass worlds based on mathematical noise algorithms (playable up to a world border of 1,048,576 blocks / $2^{20}$).
- **Diverse Biomes:** Explore Forests, Autumn Forests, Mountains, High Mountains, Rivers, Deserts, Jungles, Stony Peaks, Tundras, Swamps, Savannas, Mesas, and Plains.
- **Procedural Structures:** Discover Desert Pyramids, Underwater Ruins, biome-specific Watchtowers, and Abandoned Houses with chests and crafting tables.
- **Living World:** 20-minute day/night cycle, hostile zombies spawning in the dark, health and hunger mechanics, and an integrated chat command system (`/help`, `/tp`, `/time day/night`).
- **Multiplayer & 24/7 Server:** Host a web world using a 6-digit room code or join the permanent community server with code **`999999`**.
- **Custom Save System:** Export and import your worlds anytime using the efficient `.tipeworld` file format.
- **Cross-Platform Controls:** Optimized for keyboard/mouse on PC and dynamic touch overlays on mobile browsers.
- **Mining & Smelting:** Underground ore veins (coal, iron, diamonds), tool-tier pickaxe requirements, and functional furnaces.
- *Note: Block textures are currently being reworked for higher visual quality.*

### 🛠️ Roadmap
- [ ] Set up Google Site Indexing (`sitemap.xml`, `robots.txt` & Google Search Console for `tipecraft.onrender.com`)
- [ ] Improved GUI (cleaner HUD, inventory & menus)
- [ ] Fix: Prevent X-ray vision when stuck inside blocks (display block overlay)
- [ ] Fix: Resolve buggy loading screen on mobile devices for web worlds (add timeout & cancel button)
- [ ] Fix: Render Windows desktop icons sharply and properly
- [ ] Fix: Enforce world border server-/host-side in web worlds
- [ ] Fix: Resolve random crashes caused by memory leaks (`geometry.dispose()` / `material.dispose()`)
- [ ] Debug world (flat test world for blocks & mechanics)
- [ ] Standalone server software (`wss://`) for free download
- [ ] World setting `isLobby: true | false` for server worlds
- [ ] Shield mechanics
- [ ] Improved crafting (more accurate recipes)
- [ ] XP system & Enchanting
- [ ] Achievements
- [ ] Infinite Crafting *(bonus feature)*
- [ ] More blocks, biomes & better structures
- [ ] Dimensions
- [ ] Command & Barrier blocks
- [ ] Resource packs (load custom textures) & Shader support
- [ ] Mod support *(via plugin/script API)*

### 📈 Milestones (1,000+ Players)
- [ ] Add Legal Notice / Imprint, Privacy Policy & Terms of Service to the website
- [ ] Set up shop system (cosmetics, voluntary donations & 1-click server hosting only)
- [ ] Introduce ranks: **Premium** (monthly subscription) & **VIP** (one-time annual pass) with chat colors & lobby flight
- [ ] Add transparency notice in the shop (*"At least 25% of revenue goes toward maintenance & further development"*)
- [ ] Re-evaluate licensing model

### 📄 License & Open Source Guidelines
This project is **Open Source** under the **Creative Commons Attribution-NonCommercial-ShareAlike (CC BY-NC-SA)** license. The game is 100% free and ad-free. Commercial use is not permitted.

### 👨‍💻 Developers
- **TipeCraft-web**
- **TipeCraftchimeratroy** *(alias)*

---

## Deutsche Version

👉 **Spiele TipeCraft direkt im Browser:** [tipecraft.onrender.com](https://tipecraft.onrender.com)  
💾 **Windows Desktop-App herunterladen:** [Download via OneDrive](https://1drv.ms/u/c/2F9E4450505DFC5F/IQCvZdv41cG-RL1qJnpOGwWRAcWeVJTZ-6YaHs7yndEXEqg)  
🐧 **Linux Desktop-App herunterladen:** [Download via OneDrive](https://1drv.ms/u/c/2F9E4450505DFC5F/IQCqbTC_JD3jSbIPg-KmnJPHAQWWRj6GpJ_CjXQpXMxkdI0)  
🍎 **macOS App (Apple Silicon M1/M2/M3):** [Download via OneDrive](https://1drv.ms/u/c/2F9E4450505DFC5F/IQDAG6msVvHKTqZ2AN1vb8GvASQVuzLbb610zuBHhTY0QXs)  

*(Die Dateien können auch direkt unter „Releases“ heruntergeladen werden. Versionen für Android und iOS sind in Planung!)*

**TipeCraft** ist ein performantes, von Grund auf selbst programmiertes 3D-Voxel-Sandbox-Spiel im Browser, inspiriert von Minecraft. Erkunde eine riesige, prozedural generierte Welt mit unzähligen Möglichkeiten zum Bauen, Craften und Überleben – allein oder gemeinsam mit Freunden.

### 🚀 Features
- **Prozedurale Weltgenerierung:** Endlose Hügel, Täler und flache Graswelten auf Basis mathematischer Noise-Algorithmen (spielbar bis zur World-Border von 1'048'576 Blöcken / $2^{20}$ gegen Floating-Point-Fehler).
- **Abwechslungsreiche Biome:** Entdecke Wälder, Herbstwälder, Berge, Hohe Berge, Flüsse, Wüsten, Dschungel, Felsregionen, Tundras, Sümpfe, Savannen, Tafelberge und Waldlichtungen.
- **Generierte Strukturen:** Erkunde Wüstenpyramiden, Unterwasser-Ruinen, biomspezifische Wachtürme und verlassene Hütten mit Truhen und Werkbänken.
- **Lebendige Welt:** 20-minütiger Tag-Nacht-Zyklus, feindliche Zombies bei Nacht, Gesundheits- und Hungersystem sowie integrierte Chat-Befehle (`/help`, `/tp`, `/time day/night`).
- **Multiplayer & 24/7-Server:** Starte eigene Web-Welten mit einem 6-stelligen Code oder spiele auf dem dauerhaften Server mit dem Code **`999999`**.
- **Eigenes Speichersystem:** Exportiere und importiere deinen Spielfortschritt jederzeit als `.tipeworld`-Datei.
- **Cross-Platform-Steuerung:** Optimiert für Tastatur und Maus am PC sowie dynamische Touch-Steuerung auf Mobilgeräten.
- **Erzgenerierung & Ofen:** Natürliche Erzvorkommen (Kohle, Eisen, Diamanten), Werkzeug-Stufen (Tool-Tiers) für Spitzhacken und eine funktionierende Schmelzlogik im Ofen.
- *Hinweis: Die Block-Texturen werden aktuell für eine noch bessere Qualität überarbeitet.*

### 🛠️ Roadmap & Geplante Features
- [ ] Google Site Indexierung einrichten (`sitemap.xml`, `robots.txt` & Google Search Console für `tipecraft.onrender.com`)
- [ ] Besseres GUI (übersichtlicheres HUD, Inventar & Menüs)
- [ ] Fix: X-Ray verhindern, wenn man in Blöcken steckt (Block-Overlay einblenden)
- [ ] Fix: Verbuggten Loading-Screen auf Mobilgeräten bei Web-Welten beheben (Timeout & Abbrechen-Button)
- [ ] Fix: Desktop-Windows-Icons scharf und korrekt rendern
- [ ] Fix: World-Border in Web-Welten server-/hostseitig absichern (nicht clientseitig umgehbar)
- [ ] Fix: Zufällige Abstürze durch Speicherlecks (`geometry.dispose()` / `material.dispose()`) beheben
- [ ] Debug-Welt (flache Testwelt für Blöcke & Mechaniken)
- [ ] Eigenständige Server-Software (`wss://`) zum kostenlosen Download
- [ ] Welt-Einstellung `isLobby: true | false` für Server-Welten
- [ ] Schild-Logik (Shield-Mechaniken)
- [ ] Verbessertes Crafting (akkuratere Rezepte)
- [ ] XP-System & Verzaubern (Enchanting)
- [ ] Achievements (Erfolge)
- [ ] Infinite Crafting *(Zusatz-Feature)*
- [ ] Mehr Blöcke, Biome & verbesserte Strukturen
- [ ] Dimensionen
- [ ] Command- & Barrier-Blöcke
- [ ] Resource Packs (eigene Texturen laden) & Shader-Unterstützung
- [ ] Mod-Support *(über Plugin-/Script-API)*

### 📈 Meilensteine (ab 1'000 Spielern)
- [ ] Impressum, Datenschutzerklärung & Nutzungsbedingungen auf der Website einbinden
- [ ] Shop-System einrichten (nur Cosmetics, freiwillige Spenden & 1-Klick-Server-Hosting)
- [ ] Ränge einführen: **Premium** (monatliches Abo) & **VIP** (einmaliger Jahrespass) mit Chat-Farben & Lobby-Fliegen
- [ ] Transparenz-Hinweis im Shop einbauen (*„Mindestens 25 % der Einnahmen fliessen in Instandhaltung & Weiterentwicklung“* inkl. Schätzungs-Fussnote)
- [ ] Lizenzmodell anpassen

### 📄 Lizenz & Open-Source-Richtlinien
Dieses Projekt ist **Open Source** unter der **Creative Commons Attribution-NonCommercial-ShareAlike (CC BY-NC-SA)** Lizenz. Das Spiel ist und bleibt zu 100 % kostenlos und komplett werbefrei. Jede kommerzielle Nutzung ist untersagt.

### 👨‍💻 Entwickler
- **TipeCraft-web**
- **TipeCraftchimeratroy** *(Pseudonym)*
