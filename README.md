# Munich Tram Live Map & Orchestra

A live visualization of Munich's tram network, featuring real-time tracking, an interactive map, and generative audio (Jazz or Bavarian themes) that responds to tram arrivals. 

## Features
- **Real-time Tram Tracking**: Fetches live data from MVG to animate trams on the map.
- **Generative Audio**: Plays dynamic, harmonious sounds when trams arrive at stations.
- **Dynamic Map Filtering**: Toggle between light and dark (neon) themes, and enable/disable the map layer.

## Prerequisites
- **Node.js** (v14 or higher recommended)

## Deployment / How to Run

1. **Install Dependencies**
   The backend relay server uses `express` and `cors` to avoid CORS issues when fetching data from the MVG API.
   ```bash
   npm install
   ```

2. **(Optional) Rebuild the Tram Lookup Data**
   If you need to refresh the lookup data, you can run the build script:
   ```bash
   node build_lookup.js
   ```

3. **Start the Backend Proxy Server**
   Start the Node.js relay server which fetches live tram data and exposes it on `http://localhost:3000/api/trams`.
   ```bash
   node server.js
   ```

4. **Serve the Frontend Application**
   The frontend is a static web application (`index.html`, `app.js`, `style.css`). You need to serve it using a local web server (opening the file directly via `file://` may cause issues with fetching local JSON files or modules).

   You can use any local server, for example:
   - **Python**: `python3 -m http.server 8000` (then visit `http://localhost:8000`)
   - **VS Code Live Server**: Right-click `index.html` and select "Open with Live Server"
   - **Node.js `http-server`**: Run `npx http-server` in the project directory.

## Project Structure
- `server.js`: The Express proxy server to fetch MVG live tram data.
- `app.js`: Main client-side logic using D3.js for rendering and Tone.js for the generative audio.
- `index.html` / `style.css`: The frontend UI.
- `*.geojson`: Geographic data for Munich's boundaries, tram tracks, and stations.
- `tram_lookup.json`: Precomputed route dictionary.

## Screenshots
<img width="1915" height="952" alt="Screenshot From 2026-05-26 20-24-24" src="https://github.com/user-attachments/assets/cb1ec66a-1069-4155-a431-a26bf5809fac" />

## Notes
- To hear the generative audio, make sure to click the sound icon and interact with the page to initialize the Web Audio API. iOS users should make sure their device is not muted via the hardware switch.
