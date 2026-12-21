// The visible boundary of the union of van der Waals spheres. A depth
// pass selects the nearest face so internal overlaps never add opacity.
export function createSurface(THREE, atoms, radiusOf) {
  if (!atoms.length) return null;
  const geometry = new THREE.SphereGeometry(1, 64, 48);
  // Bias both passes equally to avoid coplanar flicker in space-fill mode.
  const bias = { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 };
  const depth = new THREE.MeshBasicMaterial({
    ...bias,
    transparent: true, colorWrite: false, depthWrite: true
  });
  const tint = new THREE.MeshStandardMaterial({
    ...bias,
    color: 0x50caca, roughness: 0.48, transparent: true, opacity: 0.36,
    depthFunc: THREE.EqualDepth, depthWrite: false
  });
  const layers = [depth, tint].map((material, i) => {
    const mesh = new THREE.InstancedMesh(geometry, material, atoms.length);
    mesh.renderOrder = 10 + i;
    const matrix = new THREE.Matrix4();
    atoms.forEach(({x,y,z,elem}, index) => {
      const r = radiusOf(elem);
      matrix.makeScale(r,r,r).setPosition(x,y,z);
      mesh.setMatrixAt(index, matrix);
    });
    mesh.computeBoundingSphere();
    return mesh;
  });
  return {
    layers,
    dispose() {
      for (const mesh of layers) {
        mesh.removeFromParent();
        mesh.dispose();
        mesh.material.dispose();
      }
      geometry.dispose();
    }
  };
}
