# Chemistry accuracy review (19 December 2026, branch redesign/ui at 5a762ad)

Method: code read, plus the app modules run in Node `vm` with real PubChem 2D/3D SDF files and properties, and CACTUS 3D for salts. No app file was changed. The tests passed (m4 79/79, struct2d 39/39, bonds, atom-view).

Severity: **A** = the user sees wrong data. **B** = correct data that can mislead a chemist. **C** = cosmetic or unconventional.

| # | Sev | Molecule | View | Problem | Evidence | File / function | Fix |
|---|---|---|---|---|---|---|---|
| 1 | A | Any, after the user picks an isotope | Facts | Exact mass stays the unlabelled value | Water + ²H: 18.010565 shown, correct 20.02312. Glucose + ¹³C₆: 180.0634, correct 186.0835 | app.js `renderFacts` | Monoisotopic mass from the chosen isotopes − charge × mₑ |
| 2 | A | Any | Highlight | The typo fallback reads chemistry words as elements | "carbonyl" → all C. "ring" → Zn. "CO" → Co. "NO" → No. "OH"/"hydroxyl" unknown | highlight.js `elementFromWord`, `parseTerm` | Functional-group words first. Read an all-capitals pair as a bond. Edit distance 1 only |
| 3 | A | Sodium acetate, NH₄Cl, Me₄NCl | Facts "Ions" | Counts charged atoms, not ions | "O⁻ × 1, Na⁺ × 1" | app.js `ionText` | One entry per connected part: formula + charge sum |
| 4 | A | Sodium acetate | 3D | Na⁺ is placed next to the methyl group | Na–H 2.80 Å, O⁻ farther away | isotopes.js `separateIons` | Move the counter-ion along the bond to the oppositely charged atom (Na–O ≈ 2.35 Å) |
| 5 | A | Nitromethane, HNO₃, H₃PO₄ | Condensed | A bare terminal "O" on N or P reads as a peroxide | `CH₃N⁺OO⁻`, `O⁻N⁺OOH`, `HOP(OH)OOH` | struct2d.js `condensedFormula` / `subText` | Bare =O only on C or S. Write NO₂ and PO(OH)₃ |
| 6 | A | Trifluoroacetic acid | Condensed | The backbone starts at F | `FC(F)₂COOH` (expected CF₃COOH) | struct2d.js `condensedFormula` | No halogen ends when a C end exists. Fold halogens into CF₃, CCl₃ |
| 7 | A | Glycine, malonic acid, oxalic acid | Condensed | A leading COOH is written "HOCO" | `HOCOCH₂NH₂` | struct2d.js `condensedFormula` | Write "HOOC" or put COOH at the end |
| 8 | A | NH₄⁺, R–NH₃⁺, H₃O⁺, OH⁻ | Skeletal | The charge is drawn between the symbol and the H group | "N⁺H₄" | struct2d.js `drawStructure` | Draw Hₙ first, then the charge |
| 9 | B | Amides, anilines (browser-made 3D, e.g. semaglutide) | 3D | Amide N is pyramidal. N-rings pucker | Sum of angles at N 329–330° (planar 360°). Caffeine ring 0.25 Å out of plane | geom3d.js `idealAngle`, `relaxGeometry` | 120° for N/O next to a double or aromatic bond. Add a planarity term |
| 10 | B | Nitro, carboxylate, carbonate, sulfate (browser-made) | 3D | Resonance bonds get different lengths | Nitro 1.34/1.17 Å (PubChem 1.255 both) | geom3d.js `idealLength` | Order 1.5 for X=O / X–O⁻ on the same atom |
| 11 | B | All (browser-made) | 3D | Radius sums are not standard lengths | C–H 1.07 vs 1.09, C–O 1.38 vs 1.43, C:C 1.42 vs 1.39, C–C 1.50 vs 1.53 | geom3d.js `idealLength` | Table of standard lengths for common pairs. Pyykkö sum for the rest |
| 12 | B | Any | Highlight | "hydrogen bonds" means covalent X–H bonds | Ethanol: 6 bonds | highlight.js `parseTerm` | Show donors and acceptors, or a note |
| 13 | B | Na⁺, SO₄²⁻, NH₄⁺ | Facts | Exact mass has no electron-mass correction | SO₄²⁻ 11 ppm off | app.js `renderFacts` | ExactMass − charge × 0.000548579909 |
| 14 | B | NaCl, sulfate, ammonium | Facts "Formula" | Hill order for inorganics | "ClNa", "O₄S²⁻", "H₄N⁺" | isotopes.js `pubchemFormulaText` | Usual order when there is no C |
| 15 | B | D₂O, CDCl₃ | Condensed | Labelled H counts as a heavy atom | `²HO²H`, `ClC(Cl)(²H)Cl` | struct2d.js `condensedFormula` | Treat every H isotope as H |
| 16 | B | Carbonate, nitro, acetate, ozone, sulfate | 3D, bond legend | One Lewis structure; legend "Double × 1, Single × 2" | Carbonate 3 × 1.288 Å | app.js `drawBonds`, `renderLegend` | Draw delocalised groups as order 1.5, with a note |
| 17 | B | E/Z alkenes | Condensed | No stereo note | trans-2-pentene | struct2d.js `hasStereo2d` | Flag stereogenic double bonds |
| 18 | C | Water | Skeletal | "OH₂" | — | struct2d.js `sidePref` | H on the left for an isolated O/S/halogen |
| 19 | C | Neopentane, Me₃N, HCN, urea, EtOAc, DMF | Condensed | Correct but unusual form | `CH₃C(CH₃)₂CH₃`, `CH≡N` | struct2d.js `condensedFormula` | Group identical groups ((CH₃)₃C) |
| 20 | C | Cholesterol | Skeletal, Displayed | Stereo H labels overlap | up to 60.8 px² | struct2d.js layout | Add CID 5997 to the overlap test |
| 21 | C | Isotope records | Facts name | Isotope check also matches "(3R" | regex `\(\d+[A-Z]`/i | app.js `recordNameIsIsotopic` | Match mass number + element symbol |
| 22 | C | Glucose + isotope | Facts name | Descriptor before the stereo block | "(²H₁₂)(3R,4S,…)" | app.js `iupacName` | Put it after the leading stereo block |
| 23 | C | Semaglutide | 2D views | Too small to read when fitted | 2577 × 1698 px | app.js `renderFlat` | Readable scale with pan above ~150 heavy atoms |
| 24 | C | Azulene, selenophene | Aromatic | Strict aromaticity model | Azulene 0 aromatic bonds | highlight.js `markAromatic` | Optional |
| 25 | C | Browser-made models | `modelQuality` | Flat test uses only z. 2% bad bonds allowed | Semaglutide: 11 allowed | geom3d.js `modelQuality` | Smallest principal axis, 0.15 Å limit |

## Checked and correct
- Bond orders and aromaticity: benzene, pyridine, naphthalene, aspirin, caffeine, plus 23 more rings (furan, indole, adenine, quinoline…; cyclopentadiene, uracil, benzoquinone are correctly not aromatic).
- Charges: nitrobenzene, carbonate, ozone, sulfate. Salts are separate parts (NaCl gap 2.80 Å, rock salt 2.82 Å).
- Pyykkö–Atsumi 2009 radii match the published table.
- relaxGeometry keeps chirality (glucose 6/6, cholesterol 25/25) and planar aromatic rings (≤ 0.08 Å).
- usable3d rejects the flat CACTUS semaglutide file.
- About 60 condensed formulas are correct and conventional. Rings and salts are correctly refused.
- Heteroatom H counts, charges and wedges in Skeletal and Displayed (ethanol, glucose, fructose, caffeine, aspirin, cholesterol, glycine, water, semaglutide).
- Isotope masses match AME2020. Standard weights are IUPAC abridged values. Isotope formulas and charged formula text are correct.
- Name resolution (glucose, fructose, carbonate, semaglutide). atom-view.js shell sums equal Z for all 118 elements.
