import json
import math
from pathlib import Path
import subprocess
import sys
import unittest

try:
    from rdkit import Chem
except ImportError:
    Chem = None

WORKER = Path(__file__).resolve().parents[1] / "optimize.py"


def run(data):
    process = subprocess.run([sys.executable, str(WORKER)], input=data,
                             capture_output=True, text=True, check=True, timeout=15)
    return json.loads(process.stdout)


def record(points, smiles="CO"):
    mol = Chem.MolFromSmiles(smiles)
    conf = Chem.Conformer(len(points))
    for i, point in enumerate(points):
        conf.SetAtomPosition(i, point)
    mol.AddConformer(conf)
    return Chem.MolToMolBlock(mol) + "$$$$\n"


@unittest.skipIf(Chem is None, "Optional RDKit dependency")
class OptimizeTests(unittest.TestCase):
    def test_implicit_hydrogens(self):
        result = run(record([(0, 0, 0), (1.6, 0, 0.4)]))
        self.assertEqual(set(result), {"coords", "initial", "final", "converged"}, result)
        self.assertIs(result["converged"], True)
        self.assertLess(result["final"], result["initial"])
        self.assertEqual(len(result["coords"]), 2)
        self.assertAlmostEqual(math.dist(*result["coords"]), 1.43, delta=0.07)

    def test_explicit_hydrogen_first(self):
        data = record([(0, 0, 0), (1.6, 0, 0.4)])
        mol = Chem.AddHs(Chem.MolFromMolBlock(data), addCoords=True)
        mol = Chem.RenumberAtoms(mol, [2, 1, 0, 3, 4, 5])
        coords = run(Chem.MolToMolBlock(mol) + "$$$$\n")["coords"]
        self.assertEqual(len(coords), 6)
        for point in coords:
            self.assertEqual(len(point), 3)
        for h in (0, 3, 4):
            self.assertAlmostEqual(math.dist(coords[h], coords[2]), 1.09, delta=0.05)
        self.assertAlmostEqual(math.dist(coords[5], coords[1]), 0.97, delta=0.05)
        self.assertAlmostEqual(math.dist(coords[1], coords[2]), 1.43, delta=0.07)

    def test_errors(self):
        points = [(0, 0, 0), (1, 0, 1)]
        data = record(points)
        for bad in ("", "invalid", data * 2, data.replace("3D", "2D"),
                    record([(0, 0, 0), (1, 0, 0)]), record(points, "C.O"),
                    record([(0, 0, 0), (0, 0, 0.01)]), data + " " * 262144,
                    record([(i, 0, i) for i in range(90)], "C" * 90)):
            with self.subTest(data=bad[:80]):
                result = run(bad)
                self.assertEqual(set(result), {"error"})
                self.assertIsInstance(result["error"], str)
