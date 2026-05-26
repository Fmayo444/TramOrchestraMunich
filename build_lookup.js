const fs = require('fs');
const readline = require('readline');

// 1. The Fuzzy Matcher Helper
function normalizeName(name) {
    return name.toLowerCase()
        // Strip out "bf", "bahnhof", and "s" (often used for S-Bahn transfers)
        .replace(/\b(bf|bahnhof|s)\b\.?/g, '') 
        // Strip out "str" or "straße"
        .replace(/str\.?/g, 'straße')
        // Strip all remaining spaces, dots, dashes, and commas
        .replace(/[\s\.\-\,]/g, ''); 
}

async function buildLookup() {
    const fileStream = fs.createReadStream('trips.txt');
    const rl = readline.createInterface({ input: fileStream, crlfDelay: Infinity });

    let isFirstLine = true;
    let headers = [];
    let lookup = {};

    for await (const line of rl) {
        const cleanLine = line.replace(/"/g, '');
        
        if (isFirstLine) {
            headers = cleanLine.split(',');
            isFirstLine = false;
            continue;
        }

        const parts = cleanLine.split(',');
        
        const headsignIdx = headers.indexOf('trip_headsign');
        const shapeIdIdx = headers.indexOf('shape_id');

        if (headsignIdx === -1 || shapeIdIdx === -1) continue;

        // The variable is declared and assigned here
        const headsign = parts[headsignIdx];
        const shapeId = parts[shapeIdIdx];

        if (!shapeId || !headsign) continue;

        const shapeParts = shapeId.split('-');
        if (shapeParts.length < 2) continue;
        
        const lineNum = shapeParts[1];
        const isTram = /^(1[2-9]|2[0-8])$/.test(lineNum);

        if (isTram) {
            // 2. Apply the fuzzy matching to the headsign
            const cleanHeadsign = normalizeName(headsign);
            const key = `${lineNum}-${cleanHeadsign}`;
            
            if (!lookup[key]) {
                lookup[key] = shapeId;
            }
        }
    }

    fs.writeFileSync('tram_lookup.json', JSON.stringify(lookup, null, 2));
    console.log(`Successfully mapped ${Object.keys(lookup).length} unique tram routes!`);
    console.log('Saved to tram_lookup.json');
}

buildLookup();