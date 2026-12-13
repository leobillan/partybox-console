# PartyBox Console

Console DJ / contrôleur lumière 100 % navigateur (HTML/CSS/JS ES modules, aucun build, aucun backend).

- **Web Bluetooth** → JBL PartyBox (protocole `AA <cmd> <len> <payload>`, cf. [BaggaBruh/jbl-partybox-ha](https://github.com/BaggaBruh/jbl-partybox-ha) `PROTOCOL.md`)
- **Web Serial** → ESP32/Arduino (JSON lines, CSV ou binaire `AA 4C 08 …`), sketch dans `firmware/`
- **Web Audio** : micro ou audio d'onglet/système, FFT 4096, bandes basses/médiums/aigus, détection kick + BPM
- Effets : Rainbow HSV, auto-strobe sur drop, pads live, motifs JBL 0–13

Nécessite Chrome/Edge desktop en **HTTPS**. Déploiement : GitHub Pages (workflow inclus) ou Vercel (`vercel --prod`, dossier racine statique).

Notes protocole : le protocole documenté n'a **pas de checksum**. Si le haut-parleur est déjà connecté en Bluetooth classique à l'ordinateur, il peut ne pas exposer le GATT BLE : déconnectez-le d'abord de l'OS.
