# Chemicule

A web app that makes a 3D model of a chemical from the name that you type.

**[Open Chemicule](https://linkf-64.github.io/molecule-app/)** — it runs in the browser. You do not need to install anything.

![Chemicule showing a 3D model of caffeine with its facts](docs/screenshots/molecule.png)

| Periodic table | Proteins: haemoglobin and GFP side by side | Phone |
|---|---|---|
| ![Periodic table with the atoms of caffeine outlined](docs/screenshots/periodic-table.png) | ![Haemoglobin and green fluorescent protein compared by secondary structure](docs/screenshots/proteins-compare.png) | ![Citric acid in 3D on a phone](docs/screenshots/phone.png) |

- Accepts common names, IUPAC names, formulas, SMILES, InChI and CAS numbers. It corrects small spelling errors.
- Uses CPK colours. Grey rods show the bonds: 2 rods for a double bond, 3 for a triple bond, and a dashed rod for an aromatic bond.
- Use `bonds` for all model bonds or `hydrogen bonds` for bonds to H. The search uses explicit model bonds only. It does not infer intermolecular hydrogen bonds.
- Use `hydrogen` for atoms, `double bonds` for bond order or `C=O` for a specific pair.
- Has 5 styles: ball and stick, glass, sticks, space-filling and wireframe. The settings wheel holds labels, hydrogens, spin and the renderer switch.
- A compound with no 3D record (for example semaglutide) shows as a flat 2D layout, with bonds scaled to 1.5 Å.
- Has 2 renderers: Studio (Three.js, the default) and Classic (3Dmol.js).
- Has a periodic table with all 118 elements (IUPAC 2021 layout).
- Uses the Cryo look: white surfaces, a white-to-ice-blue gradient stage and light-blue accents. Cryo sets `--stage-clear:1`, so the Studio canvas is see-through and the stage gradient shows; Classic keeps a solid ice-blue colour.
- Shows charges on atoms (N⁺ in ammonium). Shows salts such as sodium chloride as separate ions, 2.8 Å apart, with no covalent bond.
- Has an isotope picker for each element. The app calculates the molar mass again and shows the isotope on the atom label (for example ²H). "Reset" goes back to the record (heavy water keeps ²H) or to natural composition.
- Shows the IUPAC name. For isotope records and for picked isotopes, the app makes the IUPAC isotope name from the parent name: `(²H₂)oxidane` for heavy water, `(²H₆)benzene` (IUPAC 2013, P-82). The formula shows the nuclides, for example `²H₂O`.
- Accepts Unicode formulas (`H₂O`, `NH₄⁺`, `CO₃²⁻`), charged formulas (`CO3^2-`, `CO3 2-`, `Fe3+`) and the prefixes `cid:`, `smiles:` and `inchi:`. A charged formula is matched by formula and charge, so `CO₃²⁻` gives carbonate, not bicarbonate.

## Run the app on your own computer (optional)

The [live app](https://linkf-64.github.io/molecule-app/) needs no steps. Use these steps only to change the code.

1. Open a terminal in this folder.
2. Run `python3 -m http.server 8765`.
3. Open `http://localhost:8765` in a browser.

The app must run from a web server, because it gets data from PubChem, OPSIN and NCI CACTUS.

## Files

| File | Purpose |
|---|---|
| `index.html` | Page layout |
| `style.css` | Styles (the Lab bench theme; all colours are custom properties) |
| `cryo.css` | The Cryo look (sets the colour properties of `style.css`, plus its details) |
| `cpk.js` | CPK colours and element names |
| `resolve.js` | Changes the typed text into a structure (PubChem, OPSIN, NCI CACTUS) |
| `highlight.js` | Bond orders, aromatic rings and the highlight search |
| `app.js` | Main app, Classic renderer and side panel |
| `isotopes.js` | Charges and isotopes from the SDF, ion layout, isotope data and molar mass estimate |
| `studio.js` | Studio and Glass renderer (Three.js) |
| `ptable.js` | Periodic table view |
| `protein.js`, `protein.css` | Proteins tab: loads an RCSB PDB entry (mmCIF, GraphQL facts, full-text search) and shows primary, secondary, tertiary and quaternary structure with 3Dmol.js |
| `protein-core.js` | Proteins tab helpers without DOM or network (tested in `tests/protein.test.mjs`) |
| `data/elements.json` | Data for the 118 elements |
| `data/isotopes.json` | Isotope masses (u), abundance (%) and half-lives. Source: Mendeleev 1.4.0 (see `data/Mendeleev-LICENSE.txt`), from Geeps' Orbit archive |
| `tests/m4.test.mjs` | M4 checks: `node tests/m4.test.mjs` (needs network access to PubChem) |
| `tools/gen_elements.py` | Makes `data/elements.json` again: `python3 tools/gen_elements.py > data/elements.json` |

## Project status

- Done: M1 (name to 3D model), M2 (highlights), M3 (periodic table), Studio and Glass modes, M4 (isotopes and ions).
- Open: M5 (polish and QA), Glass design review (overlaps in citric acid, bond lines over symbols), test on a real phone.

## Molar mass with isotopes

The estimate adds the isotope mass for each changed atom and the standard atomic weight for the other atoms. It subtracts the electron mass for each positive charge. PubChem gives its own value for the record, so the last digit can differ: heavy water is 20.027 g/mol here and 20.028 g/mol in PubChem.

The project plan and the discussion are in the Jetpost project note.

## Ask AI with ChatGPT

Ask AI is not available on the live site, because the ChatGPT sign-in needs a local server on your computer.

Use Node.js 22 or later, npm, Git and a desktop browser on Linux or macOS.
1. Run `./start-chatgpt.sh` in the project folder.
2. Open the local URL from the terminal.
3. Select **Ask AI**.
4. Select **Sign in with ChatGPT**.
5. Review the requested permissions.

The first start downloads and builds the [OpenAI devkit](https://github.com/openai/sign-in-with-chatgpt-devkit) under its separate noncommercial license.
The local server supports one browser session. Sign out before you stop the server.
The encryption key expires when the process stops. Your ChatGPT plan limits apply.
Each question includes the current molecule data. ChatGPT returns text only.
The optional API key mode still supports viewer actions. Static sites only show local setup instructions.

## Analysis and export

The facts panel lists possible functional groups. Select a group to highlight its atoms.
The detector uses local bond patterns. It assumes normal valence and can misidentify ions,
resonance structures or incomplete records. It does not perform energy minimisation.

Select **Settings → Share and export**.

- **Transparent PNG** saves the current view. Studio gives the cleanest edges. Classic removes the connected background colour.
- **HTML** saves an interactive 3D view of the first structure. It needs WebGL and internet access for 3Dmol.js. It approximates the display style.
- **STL** and **OBJ** use the full molecule and model coordinates in angstroms. Check scale, wall thickness and disconnected components before print. Join intersecting shells in your mesh editor. These files do not include labels, colours or material effects.

Ask AI includes the molecule facts, stereochemistry and current measurement with your question.
A suggested SMILES string requires confirmation before the viewer sends it to structure lookup services.

## Molecule tools

Use **Sketch** to draw a connected molecule. Select an element and tap the canvas to add atoms.
Tap the selected atom to end a chain. Select **Load 3D** to send the SMILES to the usual structure lookup services.
The editor does not assign stereochemistry.

**Surface** shows the van der Waals boundary of visible atoms in Studio. It does not show electrostatic potential.
**SMARTS** searches the original SDF record on your device. The first search downloads RDKit.js from jsDelivr.
For example, C=O selects carbonyl atoms. Shared links omit temporary SMARTS results.

### Optional local MMFF94 comparison

Use Linux or macOS with Node 22+, Python 3.11 or later, venv and pip.
The first start installs RDKit 2026.9.3 into a separate environment.

1. Run `sh start-lab.sh` or `sh start-lab.sh --chatgpt` for optional ChatGPT support.
2. Open the local URL from the terminal.
3. Load aspirin.
4. Select **Minimise**.
5. Move the slider to compare the original and final shapes.

The local worker requires a single connected 3D structure with explicit 3D metadata.
It accepts up to 256 atoms including added hydrogens. The server limits input to 128 KiB.
It uses the original structure record and ignores viewer isotope edits.
The calculation stops after 500 iterations or convergence. A local minimum need not be the lowest possible energy.
The slider interpolates coordinates. It does not show the actual minimisation path.
