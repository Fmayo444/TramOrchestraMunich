const svg = d3.select("#map");
const width = window.innerWidth;
const height = window.innerHeight;
const projection = d3.geoMercator();
const pathGenerator = d3.geoPath().projection(projection);

// We will track active visual trams in a local state map
const activeTrams = new Map();

// --- D3 ZOOM SETUP ---
// Create an inner group that holds everything, so we can zoom/pan it
const mapContainer = svg.append("g").attr("id", "map-container");

// Global reference for rendering tiles dynamically on zoom
let renderTiles = null;

const zoom = d3.zoom()
    .scaleExtent([0.5, 10]) // Allow zoom from 0.5x to 10x
    .on("zoom", (event) => {
        mapContainer.attr("transform", event.transform);
        
        // Transform the clipping path and the tiles to match the map container
        const clipTransform = d3.select("#clip-transform");
        if (!clipTransform.empty()) {
            clipTransform.attr("transform", event.transform);
        }
        if (renderTiles) {
            renderTiles(event.transform);
        }

        // Maintain visual size of the stations and trams on zoom
        const stationRadius = Math.max(1, 3 / event.transform.k);
        const tramRadius = Math.max(0.6, 2 / event.transform.k);
        d3.selectAll("#stations-layer circle").attr("r", stationRadius);

        // Dynamically update radius of all active tram circles
        for (const tram of activeTrams.values()) {
            d3.select(tram.element).attr("r", tramRadius);
        }
    });

svg.call(zoom);

// We will build this dynamically now
let STATION_COORDS = {};
let STATION_PIXELS = {}; // Stores the exact screen pixels for collision detection
const loggedStationArrivals = new Set(); // Prevents a tram from logging the same station 60 times a second

// --- LINE COLOR DICTIONARY (Matching A4-Tramnetz-2026-Web.pdf) ---
const LINE_COLORS = {
    "12": "#8c28a2ff", // Glowing Violet/Purple
    "14": "#cd2478ff", // Glowing Pink
    //  "15": "#00e676", // Glowing Green
    "16": "#1a66bdff", // Glowing Light Blue
    "17": "#c2523071", // Glowing Terracotta/Bronze
    "18": "#0dba4dff", // Glowing Emerald Green
    "19": "#ff1744", // Glowing Bright Red
    "20": "#1bcaffff", // Glowing Teal/Turquoise
    "21": "#a67e1fff", // Glowing Gold/Yellow
    // "22": "#1de9b6", // Glowing Teal/Turquoise (shares color with 20)
    "23": "#b6f23eff", // Glowing Lime Green
    "25": "#e491abff", // Glowing Raspberry Pink
    "27": "#fea127ff", // Glowing Orange
    "28": "#fea127ff"  // Glowing Yellow-Orange
};

function getLineColor(line) {
    return LINE_COLORS[line] || "#0a0537ff"; // Fallback to classic neon pink
}

// --- GENERATIVE AUDIO SYSTEM (Tone.js) ---
// Warm jazz string ensemble triggered by tram arrivals
let audioInitialized = false;
let soundMode = "jazz"; // "jazz" or "bavarian"
let synth; // Jazz strings
let delay;
let reverb;
let chorus;

// Bavarian Synths
let tubaSynth, accordionSynth, zitherSynth, clarinetSynth, glockSynth;

// F Major Pentatonic Scale (traditional, consonant Bavarian harmony)
// F, G, A, C, D across multiple octaves
const BAVARIAN_SCALE = [
    "F2", "G2", "A2", "C3", "D3",
    "F3", "G3", "A3", "C4", "D4",
    "F4", "G4", "A4", "C5", "D5",
    "F5", "G5", "A5", "C6", "D6"
];

// Simple string hash function to map a station name to an index
function hashString(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
        hash = str.charCodeAt(i) + ((hash << 5) - hash);
    }
    return Math.abs(hash);
}

// Bb Jazz Minor Pentatonic Scale (warm, soulful, noir-ish)
// Bb - Db - Eb - F - Ab across 3 octaves
const JAZZ_PENTATONIC = [
    "Bb2", "Db3", "Eb3", "F3", "Ab3",
    "Bb3", "Db4", "Eb4", "F4", "Ab4",
    "Bb4", "Db5", "Eb5", "F5", "Ab5"
];

// Map each tram line to a unique root note in the jazz scale
const LINE_NOTES = {
    "12": "Bb2",  // Deep warm bass
    "14": "Db3",  // Moody minor 3rd
    //   "15": "Eb3",  // Mellow 4th
    "16": "F3",   // Soulful 5th
    "17": "Ab3",  // Bluesy minor 7th
    "18": "Bb3",  // Warm mid bass
    "19": "Db4",  // Silky tenor
    "20": "Eb4",  // Gentle mid
    "21": "F4",   // Smooth alto
    //  "22": "Ab4",  // Airy upper
    "23": "Bb4",  // Bright soprano
    "25": "Db5",  // Shimmering high
    "27": "Eb5",  // Crystal high
    "28": "F5"    // Sparkling top
};

function getNoteForLine(line) {
    const note = LINE_NOTES[line];
    if (note) return note;
    const num = parseInt(line) || 0;
    return JAZZ_PENTATONIC[num % JAZZ_PENTATONIC.length];
}

function playAudioForLine(line) {
    if (!audioInitialized || !synth) return;
    if (Tone.context.state !== "running") return;

    try {
        const rootNote = getNoteForLine(line);
        const root = Tone.Frequency(rootNote);
        const minor3rd = root.transpose(3);  // Minor 3rd — jazz warmth
        const minor7th = root.transpose(10); // Minor 7th — jazzy color

        const now = Tone.now();
        const vel = 0.25 + Math.random() * 0.15; // Soft humanized velocity

        // Lush jazz voicing: arpeggiated root → minor 3rd → minor 7th
        synth.triggerAttackRelease(root.toNote(), "1n", now, vel);
        synth.triggerAttackRelease(minor3rd.toNote(), "1n", now + 0.06, vel * 0.9);
        synth.triggerAttackRelease(minor7th.toNote(), "1n", now + 0.12, vel * 0.8);
    } catch (e) {
        console.error("Tone.js play error:", e);
    }
}

function playBavarianAudio(line, stationName) {
    if (!audioInitialized) return;
    if (Tone.context.state !== "running") return;

    try {
        // Hash the station name to pick a deterministic note in F Major Pentatonic
        const hash = hashString(stationName);
        
        // Pick an instrument and octave offset based on line number
        let instSynth;
        let octaveOffset = 0;
        let duration = "4n";

        switch(line) {
            case "12": case "14": case "16":
                instSynth = tubaSynth; 
                octaveOffset = 0; // Bass
                duration = "8n";
                break;
            case "17": case "18": case "19":
                instSynth = accordionSynth;
                octaveOffset = 5; // Mid
                duration = "4n";
                break;
            case "20": case "21": case "23":
                instSynth = zitherSynth;
                octaveOffset = 5; // Mid-high
                duration = "8n";
                break;
            case "25": case "27":
                instSynth = clarinetSynth;
                octaveOffset = 10; // High
                duration = "4n";
                break;
            case "28":
                instSynth = glockSynth;
                octaveOffset = 15; // Very high
                duration = "16n";
                break;
            default:
                instSynth = accordionSynth;
                octaveOffset = 5;
                duration = "4n";
        }

        const noteIndex = (hash % 5) + octaveOffset; // Map to the right octave range
        const note = BAVARIAN_SCALE[noteIndex % BAVARIAN_SCALE.length];
        
        const vel = 0.4 + Math.random() * 0.2;
        instSynth.triggerAttackRelease(note, duration, Tone.now(), vel);
    } catch (e) {
        console.error("Bavarian Tone.js error:", e);
    }
}

// Bind audio initializer to button click
document.getElementById("audio-toggle").addEventListener("click", async () => {
    const btn = document.getElementById("audio-toggle");
    const icon = document.getElementById("audio-icon");
    const label = document.getElementById("audio-label");

    if (!audioInitialized) {
        // Start Tone.js
        await Tone.start();
        console.log("Web Audio Context started.");

        // Setup warm spatial ambient effects
        delay = new Tone.FeedbackDelay("4n", 0.3).toDestination();
        reverb = new Tone.Reverb({ decay: 8, wet: 0.6 }).toDestination();
        chorus = new Tone.Chorus(3, 2.5, 0.5).toDestination().start();

        // FM Synth — warm bowed string timbre
        synth = new Tone.PolySynth(Tone.FMSynth, {
            harmonicity: 2,        // Octave overtone for string richness
            modulationIndex: 1.5,  // Subtle FM wobble like a bowed string
            oscillator: { type: "sine" },
            modulation: { type: "triangle" },
            envelope: {
                attack: 0.4,   // Slow bow attack
                decay: 0.6,
                sustain: 0.5,
                release: 3.0   // Long resonant tail
            },
            modulationEnvelope: {
                attack: 0.3,
                decay: 0.4,
                sustain: 0.3,
                release: 2.0
            }
        }).connect(delay).connect(reverb).connect(chorus);
        synth.volume.value = -10; // Keep it gentle and ambient

        // --- BAVARIAN INSTRUMENTS ---
        
        // 1. Tuba (Deep brassy bass)
        tubaSynth = new Tone.FMSynth({
            harmonicity: 0.5,
            modulationIndex: 1,
            oscillator: { type: "sine" },
            modulation: { type: "square" },
            envelope: { attack: 0.1, decay: 0.2, sustain: 0.1, release: 0.5 }
        }).connect(reverb);
        tubaSynth.volume.value = -5;

        // 2. Accordion (Reed-like, slight detune)
        accordionSynth = new Tone.PolySynth(Tone.AMSynth, {
            harmonicity: 2.01, // Slight detune for that accordion waver
            oscillator: { type: "square" },
            modulation: { type: "triangle" },
            envelope: { attack: 0.05, decay: 0.1, sustain: 0.8, release: 0.4 }
        }).connect(reverb).connect(chorus);
        accordionSynth.volume.value = -12;

        // 3. Zither (Plucky acoustic string)
        zitherSynth = new Tone.PolySynth(Tone.Synth, {
            oscillator: { type: "triangle" },
            envelope: { attack: 0.01, decay: 0.5, sustain: 0, release: 0.1 }
        }).connect(reverb);
        zitherSynth.volume.value = -8;

        // 4. Clarinet (Hollow woodwind)
        clarinetSynth = new Tone.FMSynth({
            harmonicity: 2,
            modulationIndex: 0.5,
            oscillator: { type: "square" },
            modulation: { type: "sine" },
            envelope: { attack: 0.05, decay: 0.2, sustain: 0.8, release: 0.1 }
        }).connect(reverb);
        clarinetSynth.volume.value = -12;

        // 5. Glockenspiel (Bright metallic strike)
        glockSynth = new Tone.FMSynth({
            harmonicity: 3.5,
            modulationIndex: 2,
            oscillator: { type: "sine" },
            modulation: { type: "triangle" },
            envelope: { attack: 0.01, decay: 0.8, sustain: 0, release: 1.2 }
        }).connect(delay).connect(reverb);
        glockSynth.volume.value = -15;

        // Trigger Spencer Evans' iOS Mute Switch Bypass hack
        if (window.unmute) {
            window.unmute(Tone.getContext().rawContext);
            console.log("iOS mute switch bypass activated.");
        }

        audioInitialized = true;
        btn.classList.add("active");
        icon.innerText = "🔊";
        label.innerText = "Sound active";
    }
});

// Load the GeoJSON data files
Promise.all([
    d3.json("munich_trams.geojson"),
    d3.json("tram_stations.geojson"),
    d3.json("munich_routes.geojson"),
    d3.json("munich_boundary.geojson")
]).then(([trackData, stationData, routeData, boundaryData]) => {

    projection.fitSize([width, height], trackData);

    // --- Build the dynamic stations dictionary ---
    stationData.features.forEach(feature => {
        if (feature.properties && feature.properties.name) {
            const name = feature.properties.name;
            const coords = feature.geometry.coordinates;

            STATION_COORDS[name] = coords;
            STATION_PIXELS[name] = projection(coords);
        }
    });
    console.log(`Successfully mapped ${Object.keys(STATION_COORDS).length} stations!`);

    // Fit the map projection
    projection.fitSize([width, height], trackData);

    // CLIP PATH SETUP: Restrict tiles to Munich boundary
    const defs = svg.append("defs");
    const clipPath = defs.append("clipPath").attr("id", "munich-clip");
    const clipTransform = clipPath.append("g").attr("id", "clip-transform");
    clipTransform.selectAll("path")
        .data(boundaryData.features)
        .enter()
        .append("path")
        .attr("d", pathGenerator);

    // LAYER -2: The OpenStreetMap Tiles (Bottom background, behind mapContainer)
    // We place it in svg (not mapContainer) so it handles its own tile calculations
    const tilesLayer = svg.insert("g", "#map-container")
        .attr("id", "tiles-layer")
        .attr("clip-path", "url(#munich-clip)");

    // Initialize d3-tile
    const tile = d3.tile()
        .size([width, height])
        .scale(projection.scale() * 2 * Math.PI)
        .translate(projection([0, 0]));

    // Render Tiles function (assign to global variable for zoom handler)
    renderTiles = function(transform) {
        try {
            const tiles = tile
                .scale(transform.k * projection.scale() * 2 * Math.PI)
                .translate([
                    transform.x + transform.k * projection([0, 0])[0],
                    transform.y + transform.k * projection([0, 0])[1]
                ])();

            console.log("Tiles generated:", tiles.length, tiles.translate, tiles.scale);

            const image = tilesLayer.selectAll("image")
                .data(tiles, d => d.join(",")); // use comma separated string as key

            image.exit().remove();

            image.enter().append("image")
                .attr("href", d => `https://tile.openstreetmap.org/${d[2]}/${d[0]}/${d[1]}.png`)
                .merge(image)
                .attr("x", d => Math.round((d[0] + tiles.translate[0]) * tiles.scale))
                .attr("y", d => Math.round((d[1] + tiles.translate[1]) * tiles.scale))
                .attr("width", tiles.scale)
                .attr("height", tiles.scale);
        } catch (e) {
            console.error("renderTiles Error:", e);
        }
    }

    // Call it initially
    renderTiles(d3.zoomIdentity);

    // LAYER -1: The City Boundary Outline (Inside mapContainer)
    mapContainer.append("g").attr("id", "boundary-layer")
        .selectAll("path")
        .data(boundaryData.features)
        .enter()
        .append("path")
        .attr("d", pathGenerator)
        .attr("class", "city-boundary")
        .attr("opacity", 1) // Rely on CSS fill rgba for transparency
        .attr("stroke", "#666666")
        .attr("stroke-width", 1.5)
        .attr("stroke-dasharray", "4,4") // elegant dashed border!
        .style("pointer-events", "none");

    // Map is visible by default

    // LAYER 0: Invisible Route Rails (for mathematical path interpolation)
    mapContainer.append("g").attr("id", "routes-layer")
        .selectAll("path")
        .data(routeData.features)
        .enter()
        .append("path")
        .attr("d", pathGenerator)
        .attr("id", d => `route-${d.properties.shape_id}`)
        .attr("fill", "none")
        .attr("stroke", "none")
        .attr("opacity", 0)
        .style("pointer-events", "none");

    // LAYER 1: The Tracks (Bottom)
    mapContainer.append("g").attr("id", "tracks-layer")
        .selectAll("path")
        .data(trackData.features)
        .enter()
        .append("path")
        .attr("d", pathGenerator)
        .attr("class", "track-line");

    // LAYER 2: The Static Stations (Middle)
    mapContainer.append("g").attr("id", "stations-layer")
        .selectAll("circle")
        .data(stationData.features)
        .enter()
        .append("circle")
        .attr("r", 3) // Very small dots
        .attr("fill", "#555555") // Subtle grey, darker than the glowing trams
        .attr("stroke", "transparent")
        .attr("stroke-width", 10) // Large invisible hit area
        .style("cursor", "pointer")
        .attr("cx", d => projection(d.geometry.coordinates)[0])
        .attr("cy", d => projection(d.geometry.coordinates)[1])
        .on("mouseover", (event, d) => {
            const transform = d3.zoomTransform(svg.node());
            const tooltip = d3.select("#tooltip");
            tooltip.style("opacity", 1)
                .html(d.properties.name);
            d3.select(event.currentTarget)
                .transition()
                .duration(150)
                .attr("r", 5 / transform.k)
                .attr("fill", "#3374ffff");
        })
        .on("mousemove", (event) => {
            d3.select("#tooltip")
                .style("left", (event.pageX + 12) + "px")
                .style("top", (event.pageY - 12) + "px");
        })
        .on("mouseout", (event) => {
            const transform = d3.zoomTransform(svg.node());
            d3.select("#tooltip").style("opacity", 0);
            d3.select(event.currentTarget)
                .transition()
                .duration(150)
                .attr("r", 3 / transform.k)
                .attr("fill", "#555555");
        });

    // LAYER 3: The Live Trams (Top)
    mapContainer.append("g").attr("id", "trams-layer");

    // 2. Start the live data loop (polls every 15 seconds to sync data state)
    fetchLiveTrams();
    setInterval(fetchLiveTrams, 15000);

    // --- Launch 60fps physics render loop ---
    startPhysicsGliderLoop();

}).catch(error => console.error("Error loading map data:", error));

// --- The Core Logic --- //

async function fetchLiveTrams() {
    try {
        const response = await fetch("http://localhost:3000/api/trams");
        const liveTrams = await response.json();

        console.log(`Fetched ${liveTrams.length} active trams from backend.`);
        drawTrams(liveTrams);

    } catch (error) {
        console.error("Failed to fetch live tram data:", error);
    }
}

function drawTrams(tramsData) {
    const transform = d3.zoomTransform(svg.node());
    const currentRadius = Math.max(0.6, 2 / transform.k);

    // Update live tram counter
    const counterEl = document.getElementById("tram-count");
    if (counterEl) counterEl.innerText = tramsData.length;

    // Keep track of incoming active trip IDs
    const incomingIds = new Set(tramsData.map(t => t.tripId));

    // A. Process incoming tram states
    tramsData.forEach(tram => {
        if (activeTrams.has(tram.tripId)) {
            // Update metadata for existing active tram
            const state = activeTrams.get(tram.tripId);
            state.departureTime = tram.departureTime;
            state.station = tram.station;
            state.mappedShapeId = tram.mappedShapeId;
            state.isRemoving = false;
            state.targetOpacity = 1;
        } else {
            // Append a new circle element to the map
            const color = getLineColor(tram.line);
            const circle = d3.select("#trams-layer").append("circle")
                .attr("r", currentRadius)
                .attr("fill", color)
                .attr("filter", typeof neonActive !== "undefined" && neonActive ? "url(#bloom)" : null)
                .attr("opacity", 0) // Start completely invisible for smooth fade-in
                .style("pointer-events", "none");

            // Initialize local tracking state
            const tramState = {
                tripId: tram.tripId,
                line: tram.line,
                destination: tram.destination,
                station: tram.station,
                mappedShapeId: tram.mappedShapeId,
                departureTime: tram.departureTime,
                element: circle.node(),
                opacity: 0,
                targetOpacity: 1,
                isRemoving: false
            };

            activeTrams.set(tram.tripId, tramState);
        }
    });

    // B. Mark missing trams for soft removal (fade out)
    for (const [tripId, tram] of activeTrams.entries()) {
        if (!incomingIds.has(tripId)) {
            tram.isRemoving = true;
            tram.targetOpacity = 0;
        }
    }
}

// --- 60FPS PHYSICS GLIDER ENGINE ---
function startPhysicsGliderLoop() {
    d3.timer(() => {
        const now = Date.now();

        for (const [tripId, tram] of activeTrams.entries()) {

            // 1. Interpolate opacity for buttery-smooth fading transitions
            const fadeSpeed = 0.05;
            if (tram.opacity < tram.targetOpacity) {
                tram.opacity = Math.min(tram.targetOpacity, tram.opacity + fadeSpeed);
            } else if (tram.opacity > tram.targetOpacity) {
                tram.opacity = Math.max(tram.targetOpacity, tram.opacity - fadeSpeed);
            }

            d3.select(tram.element).attr("opacity", tram.opacity);

            // Clean up completely faded out trams
            if (tram.isRemoving && tram.opacity <= 0) {
                d3.select(tram.element).remove();
                activeTrams.delete(tripId);
                continue;
            }

            // 2. Continuous position calculation
            if (!tram.mappedShapeId) {
                // Parking fallback if shape is missing
                const coords = STATION_COORDS[tram.station];
                if (coords) {
                    const pixels = projection(coords);
                    d3.select(tram.element).attr("transform", `translate(${pixels[0]}, ${pixels[1]})`);
                }
                continue;
            }

            const pathNode = document.getElementById(`route-${tram.mappedShapeId}`);
            if (!pathNode) {
                // Parking fallback if rails are not yet loaded
                const coords = STATION_COORDS[tram.station];
                if (coords) {
                    const pixels = projection(coords);
                    d3.select(tram.element).attr("transform", `translate(${pixels[0]}, ${pixels[1]})`);
                }
                continue;
            }

            const totalLength = pathNode.getTotalLength();
            const speedFactorPixelsPerMinute = 15; // physical pixels per minute scale

            // Calculate precise decimal minutes remaining using high-resolution milliseconds
            const minutesRemaining = (tram.departureTime - now) / 60000;

            // Continuous movement path position
            const currentLength = totalLength - (minutesRemaining * speedFactorPixelsPerMinute);
            const clampedLength = Math.max(0, Math.min(totalLength, currentLength));

            // Position and move the tram circle
            const point = pathNode.getPointAtLength(clampedLength);
            d3.select(tram.element).attr("transform", `translate(${point.x}, ${point.y})`);

            // 3. COLLISION DETECTION ENGINE (Running at 60fps)
            for (const [stationName, stationPixels] of Object.entries(STATION_PIXELS)) {
                const dx = stationPixels[0] - point.x;
                const dy = stationPixels[1] - point.y;
                const distance = Math.hypot(dx, dy);

                // If within 3 pixels, log collision (tight precision)
                if (distance < 3) {
                    const hitId = `${tram.tripId}-${stationName}`;
                    if (!loggedStationArrivals.has(hitId)) {
                        logArrival({ line: tram.line, destination: stationName });
                        loggedStationArrivals.add(hitId);

                        // Route the audio based on selected mode
                        if (soundMode === "jazz") {
                            playAudioForLine(tram.line);
                        } else if (soundMode === "bavarian") {
                            playBavarianAudio(tram.line, stationName);
                        }

                        // Pulse the station dot with the tram's color
                        const color = getLineColor(tram.line);
                        const transform = d3.zoomTransform(svg.node());
                        const baseRadius = Math.max(0.6, 3 / transform.k);
                        const glowRadius = Math.max(2, 6 / transform.k);

                        // Find the matching station circle by position
                        d3.selectAll("#stations-layer circle")
                            .filter(d => d.properties.name === stationName)
                            .transition("glow")
                            .duration(200)
                            .attr("r", glowRadius)
                            .attr("fill", color)
                            .attr("stroke", color)
                            .attr("stroke-width", 4 / transform.k)
                            .attr("stroke-opacity", 0.6)
                            .attr("filter", "url(#bloom)")
                          .transition()
                            .duration(800)
                            .attr("r", baseRadius)
                            .attr("fill", "#555555")
                            .attr("stroke", "transparent")
                            .attr("stroke-width", 10)
                            .attr("stroke-opacity", 1)
                            .attr("filter", null);
                    }
                }
            }
        }
    });
}

function logArrival(tram) {
    const container = document.getElementById("recent-arrivals");

    // Create a new row
    const row = document.createElement("div");
    row.className = "arrival-row";

    // Create the line number badge
    const badge = document.createElement("div");
    badge.className = "line-badge";
    badge.innerText = tram.line;

    // Style badge dynamically matching the official map color
    const color = getLineColor(tram.line);
    badge.style.backgroundColor = color;
    badge.style.boxShadow = typeof neonActive !== "undefined" && neonActive ? `0 0 10px ${color}` : "none";

    // Create the destination text
    const text = document.createElement("div");
    text.className = "destination-text";
    text.innerText = tram.destination;

    row.appendChild(badge);
    row.appendChild(text);

    // Add to the top of the list
    container.prepend(row);

    // Keep the list from getting infinitely long (max 6 items)
    if (container.children.length > 6) {
        container.removeChild(container.lastChild);
    }
}
// --- INFO MODAL TOGGLE ---
document.getElementById("info-toggle").addEventListener("click", () => {
    document.getElementById("info-modal").style.display = "block";
});
document.getElementById("info-close").addEventListener("click", () => {
    document.getElementById("info-modal").style.display = "none";
});

// --- SOUND THEME TOGGLE ---
document.getElementById("sound-theme-toggle").addEventListener("click", () => {
    const btn = document.getElementById("sound-theme-toggle");
    if (soundMode === "jazz") {
        soundMode = "bavarian";
        btn.innerText = "\uD83C\uDFBA";
        btn.classList.remove("active");
    } else {
        soundMode = "jazz";
        btn.innerText = "\u266B";
        btn.classList.add("active");
    }
});

// --- MAP & NEON TOGGLES ---
let mapActive = true;
document.getElementById("map-toggle").addEventListener("click", () => {
    const btn = document.getElementById("map-toggle");
    mapActive = !mapActive;

    const layers = ["#boundary-layer"];

    if (mapActive) {
        layers.forEach(sel => {
            d3.select(sel)
                .style("display", "block")
                .transition()
                .duration(400)
                .attr("opacity", 1);
        });
        btn.classList.add("active");
        btn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"/><line x1="8" y1="2" x2="8" y2="18"/><line x1="16" y1="6" x2="16" y2="22"/></svg>';
    } else {
        layers.forEach(sel => {
            d3.select(sel)
                .transition()
                .duration(400)
                .attr("opacity", 0)
                .on("end", function () {
                    d3.select(this).style("display", "none");
                });
        });
        btn.classList.remove("active");
        btn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"/><line x1="8" y1="2" x2="8" y2="18"/><line x1="16" y1="6" x2="16" y2="22"/></svg>';
    }
});

let neonActive = false;
document.getElementById("neon-toggle").addEventListener("click", () => {
    const btn = document.getElementById("neon-toggle");
    neonActive = !neonActive;

    if (neonActive) {
        d3.selectAll("#trams-layer circle").attr("filter", "url(#bloom)");
        d3.selectAll(".line-badge").style("box-shadow", function () {
            const bg = d3.select(this).style("background-color");
            return `0 0 10px ${bg}`;
        });
        btn.classList.add("active");
        btn.innerText = "\u2726";
    } else {
        d3.selectAll("#trams-layer circle").attr("filter", null);
        d3.selectAll(".line-badge").style("box-shadow", "none");
        btn.classList.remove("active");
        btn.innerText = "\u2727";
    }
});

let isLightMode = true;
document.getElementById("theme-toggle").addEventListener("click", () => {
    const btn = document.getElementById("theme-toggle");
    isLightMode = !isLightMode;

    if (isLightMode) {
        document.body.classList.add("light-mode");
        btn.classList.remove("active");
        btn.innerText = "\u2600";
    } else {
        document.body.classList.remove("light-mode");
        btn.classList.add("active");
        btn.innerText = "\uD83C\uDF19";
    }
});

// --- LINE DESTINATIONS DICTIONARY ---
const LINE_DESTINATIONS = {
    "12": "Schwabing Nord - Romanplatz",
    "14": "Max-Weber-Platz - St.-Veit-Straße",
    // "15": "Max-Weber-Platz - Großhesseloher Br.",
    "16": "Romanplatz - Effnerplatz",
    "17": "Amalienburgstraße - St. Emmeram",
    "18": "Gondrellplatz - Schwanseestraße",
    "19": "Pasing Bf. - Berg am Laim Bf.",
    "20": "Moosach Bf. - Karlsplatz (Stachus)",
    "21": "Westfriedhof - St.-Veit-Straße",
    //"22": "Lothstraße - Karlsplatz (Stachus)",
    "23": "Schwabing Nord - Münchner Freiheit",
    "25": "Max-Weber-Platz - Grünwald",
    "27": "Petuelring - Sendlinger Tor",
    "28": "Scheidplatz - Sendlinger Tor"
};

function renderLegend() {
    const list = document.getElementById("legend-list");
    if (!list) return;

    list.innerHTML = "";

    // Sort keys logically
    const lines = Object.keys(LINE_DESTINATIONS).sort((a, b) => parseInt(a) - parseInt(b));

    lines.forEach(line => {
        const item = document.createElement("div");
        item.className = "legend-item";

        const badge = document.createElement("div");
        badge.className = "line-badge";
        badge.innerText = line;

        const color = getLineColor(line);
        badge.style.backgroundColor = color;
        badge.style.boxShadow = typeof neonActive !== "undefined" && neonActive ? `0 0 10px ${color}` : "none";

        const text = document.createElement("div");
        text.className = "legend-text";
        text.innerText = LINE_DESTINATIONS[line];

        item.appendChild(badge);
        item.appendChild(text);
        list.appendChild(item);
    });
}
// Render the legend immediately
renderLegend();