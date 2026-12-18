# Molecule viewer

A web app that makes a 3D model of a chemical from the name that you type.

- Accepts common names, IUPAC names, formulas, SMILES, InChI and CAS numbers. It corrects small spelling errors.
- Uses CPK colours. Grey rods show the bonds: 2 rods for a double bond, 3 for a triple bond, and a dashed rod for an aromatic bond.
- Highlights atoms and bonds: for example `hydrogen`, `double bonds`, `C=O` or `oxygen, nitrogen`.
- Has 5 styles: ball and stick, sticks, space-filling, wireframe and glass.
- Has 2 renderers: Studio (Three.js, the default) and Classic (3Dmol.js).
- Has a periodic table with all 118 elements (IUPAC 2021 layout).

## Run the app

1. Open a terminal in this folder.
2. Run `python3 -m http.server 8765`.
3. Open `http://localhost:8765` in a browser.

The app must run from a web server, because it gets data from PubChem, OPSIN and NCI CACTUS.

## Files

| File | Purpose |
|---|---|
| `index.html` | Page layout |
| `style.css` | Styles |
| `cpk.js` | CPK colours and element names |
| `resolve.js` | Changes the typed text into a structure (PubChem, OPSIN, NCI CACTUS) |
| `highlight.js` | Bond orders, aromatic rings and the highlight search |
| `app.js` | Main app, Classic renderer and side panel |
| `studio.js` | Studio and Glass renderer (Three.js) |
| `ptable.js` | Periodic table view |
| `data/elements.json` | Data for the 118 elements |
| `tools/gen_elements.py` | Makes `data/elements.json` again: `python3 tools/gen_elements.py > data/elements.json` |

## Project status

- Done: M1 (name to 3D model), M2 (highlights), M3 (periodic table), Studio and Glass modes.
- Open: M4 (isotopes and ions), M5 (polish and QA), Glass design review, test on a real phone.

The project plan and the discussion are in the Jetpost project note.
