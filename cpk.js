// CPK colours (classic Corey–Pauling–Koltun scheme as used by physical model kits).
// Elements not listed fall back to the Jmol colour set that 3Dmol.js ships with.
// Geeps' elements.json (milestone M3) will replace the name table below.
const CPK = {
  H: '#FFFFFF', C: '#303030', N: '#2233FF', O: '#FF2200', F: '#1FF01F', Cl: '#1FF01F',
  Br: '#992200', I: '#6600BB', He: '#00FFFF', Ne: '#00FFFF', Ar: '#00FFFF', Kr: '#00FFFF',
  Xe: '#00FFFF', P: '#FF9900', S: '#DDDD00', B: '#FFAA77', Li: '#7700FF', Na: '#7700FF',
  K: '#7700FF', Rb: '#7700FF', Cs: '#7700FF', Be: '#007700', Mg: '#007700', Ca: '#007700',
  Sr: '#007700', Ba: '#007700', Ra: '#007700', Ti: '#999999', Fe: '#DD7700'
};

const ELEMENT_NAMES = {
  H:'Hydrogen',He:'Helium',Li:'Lithium',Be:'Beryllium',B:'Boron',C:'Carbon',N:'Nitrogen',O:'Oxygen',
  F:'Fluorine',Ne:'Neon',Na:'Sodium',Mg:'Magnesium',Al:'Aluminium',Si:'Silicon',P:'Phosphorus',S:'Sulfur',
  Cl:'Chlorine',Ar:'Argon',K:'Potassium',Ca:'Calcium',Sc:'Scandium',Ti:'Titanium',V:'Vanadium',Cr:'Chromium',
  Mn:'Manganese',Fe:'Iron',Co:'Cobalt',Ni:'Nickel',Cu:'Copper',Zn:'Zinc',Ga:'Gallium',Ge:'Germanium',
  As:'Arsenic',Se:'Selenium',Br:'Bromine',Kr:'Krypton',Rb:'Rubidium',Sr:'Strontium',Y:'Yttrium',Zr:'Zirconium',
  Nb:'Niobium',Mo:'Molybdenum',Tc:'Technetium',Ru:'Ruthenium',Rh:'Rhodium',Pd:'Palladium',Ag:'Silver',Cd:'Cadmium',
  In:'Indium',Sn:'Tin',Sb:'Antimony',Te:'Tellurium',I:'Iodine',Xe:'Xenon',Cs:'Caesium',Ba:'Barium',
  La:'Lanthanum',Ce:'Cerium',Pr:'Praseodymium',Nd:'Neodymium',Pm:'Promethium',Sm:'Samarium',Eu:'Europium',Gd:'Gadolinium',
  Tb:'Terbium',Dy:'Dysprosium',Ho:'Holmium',Er:'Erbium',Tm:'Thulium',Yb:'Ytterbium',Lu:'Lutetium',Hf:'Hafnium',
  Ta:'Tantalum',W:'Tungsten',Re:'Rhenium',Os:'Osmium',Ir:'Iridium',Pt:'Platinum',Au:'Gold',Hg:'Mercury',
  Tl:'Thallium',Pb:'Lead',Bi:'Bismuth',Po:'Polonium',At:'Astatine',Rn:'Radon',Fr:'Francium',Ra:'Radium',
  Ac:'Actinium',Th:'Thorium',Pa:'Protactinium',U:'Uranium',Np:'Neptunium',Pu:'Plutonium',Am:'Americium',Cm:'Curium',
  Bk:'Berkelium',Cf:'Californium',Es:'Einsteinium',Fm:'Fermium',Md:'Mendelevium',No:'Nobelium',Lr:'Lawrencium',
  Rf:'Rutherfordium',Db:'Dubnium',Sg:'Seaborgium',Bh:'Bohrium',Hs:'Hassium',Mt:'Meitnerium',Ds:'Darmstadtium',
  Rg:'Roentgenium',Cn:'Copernicium',Nh:'Nihonium',Fl:'Flerovium',Mc:'Moscovium',Lv:'Livermorium',Ts:'Tennessine',Og:'Oganesson'
};

function cpkColor(elem) {
  if (CPK[elem]) return CPK[elem];
  const j = $3Dmol.elementColors.Jmol[elem] ?? $3Dmol.elementColors.Jmol[elem.toUpperCase()];
  return j != null ? '#' + j.toString(16).padStart(6, '0') : '#FF1493';
}

// 3Dmol colorfunc: atom -> colour
function cpkColorFunc(atom) { return cpkColor(atom.elem); }
