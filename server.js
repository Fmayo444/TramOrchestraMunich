const express = require('express');
const cors = require('cors');
const fs = require('fs'); // Added filesystem module

const app = express();
app.use(cors());

function normalizeName(name) {
    return name.toLowerCase()
        .replace(/\b(bf|bahnhof|s)\b\.?/g, '') 
        .replace(/str\.?/g, 'straße')
        .replace(/[\s\.\-\,]/g, ''); 
}

// 1. Load the dictionary into the server's memory
let routeLookup = {};
try {
    routeLookup = JSON.parse(fs.readFileSync('tram_lookup.json', 'utf8'));
    console.log("Loaded GTFS route dictionary.");
} catch (err) {
    console.error("Warning: tram_lookup.json not found. Run build_lookup.js first!");
}

const STATIONS = {
    "Hauptbahnhof": "de:09162:6",
    "Sendlinger Tor": "de:09162:2",
    "Stachus": "de:09162:1",
    "Max-Weber-Platz": "de:09162:12",
    "Pasing Bf.": "de:09162:13",
    "Moosach Bf.": "de:09162:30",
    "Schwabing Nord": "de:09162:108",
    "St. Emmeram": "de:09162:115",
    "Berg am Laim Bf.": "de:09162:22",
    "Grünwald, Derbolfinger Platz": "de:09162:201",
    "Gondrellplatz": "de:09162:70",
    "Romanplatz": "de:09162:45"
};

app.get('/api/trams', async (req, res) => {
    try {
        let activeTrams = [];

        for (const [stationName, id] of Object.entries(STATIONS)) {
            const url = `https://www.mvg.de/api/bgw-pt/v3/departures?globalId=${id}`;
            const response = await fetch(url, {
                method: 'GET',
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
                    'Accept': 'application/json'
                }
            });
            
            if (!response.ok) continue; 
            
            const rawData = await response.json();
            const tramDepartures = rawData
                .filter(vehicle => vehicle.transportType === 'TRAM')
                .map(tram => {
                    const cleanDest = normalizeName(tram.destination);
                    const lookupKey = `${tram.label}-${cleanDest}`;
                    
                    // 1. THE FIX: Create a 100% unique ID using the planned departure time
                    const uniqueTripId = `${tram.label}-${tram.destination}-${tram.plannedDepartureTime || tram.realtimeDepartureTime}`;

                    return {
                        tripId: uniqueTripId, // Attach it to the payload
                        line: tram.label,                      
                        destination: tram.destination,         
                        station: stationName,
                        mappedShapeId: routeLookup[lookupKey] || null, 
                        departureTime: tram.realtimeDepartureTime || tram.plannedDepartureTime,
                        timeRemainingMinutes: tram.realtimeDepartureTime 
                            ? Math.round((tram.realtimeDepartureTime - Date.now()) / 60000)
                            : null
                    };
                })
                // 2. THE FIX: Ignore trams that are too far away (> 30 mins) or already gone (< -2 mins)
                .filter(tram => tram.timeRemainingMinutes !== null && tram.timeRemainingMinutes >= -2 && tram.timeRemainingMinutes <= 30);
                

            activeTrams = activeTrams.concat(tramDepartures);
        }

        res.json(activeTrams);

    } catch (error) {
        console.error("Error fetching MVG data:", error.message);
        res.status(500).json({ error: "Failed to fetch live data" });
    }
});

const PORT = 3000;
app.listen(PORT, () => {
    console.log(`Backend relay server running at http://localhost:${PORT}`);
});