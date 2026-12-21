"""Local MMFF94 worker. Coordinates in angstroms, energies in kcal/mol."""
import json
import math
import sys

MAX_BYTES = 262144
MAX_ATOMS = 256  # Includes temporary hydrogens.
MAX_ITERATIONS = 500


def positions(mol):
    conf = mol.GetConformer()
    coords = [list(conf.GetAtomPosition(i)) for i in range(mol.GetNumAtoms())]
    for i, point in enumerate(coords):
        if not all(math.isfinite(x) and abs(x) <= 10000 for x in point):
            raise ValueError("Invalid coordinates")
        if any(math.dist(point, other) < 0.25 for other in coords[:i]):
            raise ValueError("Overlapping atoms")
    return coords


def optimize(data):
    if len(data) > MAX_BYTES:
        raise ValueError("SDF exceeds byte limit")
    lines = data.decode("utf-8").splitlines()
    for i, line in enumerate(lines):
        if line.strip() == "$$$$":
            if any(s.strip() for s in lines[i + 1:]):
                raise ValueError("Expected one SDF record")
            lines = lines[:i]
            break
    if sum(s.rstrip() == "M  END" for s in lines) != 1 or len(lines) < 5:
        raise ValueError("Invalid SDF record")
    if lines[1][20:22] != "3D":
        raise ValueError("Expected a 3D molfile header")

    from rdkit import Chem
    from rdkit.Chem import rdForceFieldHelpers as ff

    mol = Chem.MolFromMolBlock("\n".join(lines) + "\n", sanitize=False,
                               removeHs=False, strictParsing=True)
    if mol is None:
        raise ValueError("Invalid molfile")
    count = mol.GetNumAtoms()
    if not 2 <= count <= MAX_ATOMS or mol.GetNumBonds() > MAX_ATOMS * 2:
        raise ValueError("Unsupported molecule size")
    if len(Chem.GetMolFrags(mol)) != 1:
        raise ValueError("Expected one connected molecule")
    start = positions(mol)
    z = [p[2] for p in start]
    if not mol.GetConformer().Is3D() or max(z) - min(z) < 1e-4:
        raise ValueError("Expected 3D coordinates with depth")
    Chem.SanitizeMol(mol)
    if count + sum(a.GetTotalNumHs() for a in mol.GetAtoms()) > MAX_ATOMS:
        raise ValueError("Too many atoms including hydrogens")

    # Preserve explicit H atoms and verify the original index prefix after AddHs.
    for atom in mol.GetAtoms():
        atom.SetIntProp("_inputIndex", atom.GetIdx())
    mol = Chem.AddHs(mol, addCoords=True)
    if positions(mol)[:count] != start or any(
        mol.GetAtomWithIdx(i).GetIntProp("_inputIndex") != i for i in range(count)
    ):
        raise ValueError("Atom order changed")
    props = ff.MMFFGetMoleculeProperties(mol, mmffVariant="MMFF94")
    if props is None:
        raise ValueError("Missing MMFF94 parameters")
    field = ff.MMFFGetMoleculeForceField(mol, props)
    field.Initialize()
    initial = field.CalcEnergy()
    status = field.Minimize(maxIts=MAX_ITERATIONS)
    final = field.CalcEnergy()
    if status not in (0, 1) or not all(map(math.isfinite, (initial, final))):
        raise ValueError("MMFF94 optimization failed")
    return dict(coords=positions(mol)[:count], initial=initial, final=final,
                converged=status == 0)


if __name__ == "__main__":
    try:
        result = optimize(sys.stdin.buffer.read(MAX_BYTES + 1))
    except ImportError:
        result = {"error": "RDKit unavailable"}
    except ValueError as exc:
        result = {"error": str(exc)[:200] or "Invalid input"}
    except Exception:
        result = {"error": "MMFF94 optimization failed"}
    print(json.dumps(result, allow_nan=False))
