const fs = require('fs');
const readline = require('readline');

async function processShapes() {
    // Make sure your file is actually named 'shapes.txt'
    const fileStream = fs.createReadStream('shapes.txt');
    const rl = readline.createInterface({ input: fileStream, crlfDelay: Infinity });

    let shapes = {};
    let isFirstLine = true;
    let tramsFound = 0;
    let otherRoutesSkipped = 0;

    for await (const line of rl) {
        if (isFirstLine) { isFirstLine = false; continue; } 
        
        // 1. Strip the quotes out of the line, then split by comma
        const cleanLine = line.replace(/"/g, '');
        const parts = cleanLine.split(',');
        
        if (parts.length < 4) continue; // Skip broken lines

        const id = parts[0]; // e.g., 1-U1-G-016-1.12.R
        
        // 2. Extract the line number (it's the second item when split by '-')
        const idSegments = id.split('-');
        if (idSegments.length < 2) continue;
        
        const lineName = idSegments[1]; 
        
        // 3. Strict filter: Is it exactly a number from 12 to 28?
        // This regex ensures no letters (like U1 or S2) or bus numbers (like 53) pass through.
        const isTram = /^(1[2-9]|2[0-8])$/.test(lineName);

        if (!isTram) {
            otherRoutesSkipped++;
            continue; 
        }

        const lat = parseFloat(parts[1]);
        const lon = parseFloat(parts[2]);
        const seq = parseInt(parts[3]);

        if (!shapes[id]) {
            shapes[id] = [];
            tramsFound++;
        }
        
        shapes[id].push({ seq, coords: [lon, lat] }); // [Longitude, Latitude]
    }

    console.log(`Finished reading. Skipped ${otherRoutesSkipped} non-tram points.`);
    console.log(`Processing ${tramsFound} unique tram shapes...`);

    // 4. Convert to GeoJSON
    const geojson = { type: "FeatureCollection", features: [] };
    
    for (const [id, points] of Object.entries(shapes)) {
        points.sort((a, b) => a.seq - b.seq);
        const coordinates = points.map(p => p.coords);

        geojson.features.push({
            type: "Feature",
            properties: { 
                shape_id: id,
                line: id.split('-')[1] // Save the tram number (e.g., "19") as a clean property
            },
            geometry: { type: "LineString", coordinates: coordinates }
        });
    }

    fs.writeFileSync('munich_routes.geojson', JSON.stringify(geojson));
    console.log('Success! munich_routes.geojson has been created.');
}

processShapes();