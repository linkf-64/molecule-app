import json, sys
syms = "H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og".split()
names = "Hydrogen Helium Lithium Beryllium Boron Carbon Nitrogen Oxygen Fluorine Neon Sodium Magnesium Aluminium Silicon Phosphorus Sulfur Chlorine Argon Potassium Calcium Scandium Titanium Vanadium Chromium Manganese Iron Cobalt Nickel Copper Zinc Gallium Germanium Arsenic Selenium Bromine Krypton Rubidium Strontium Yttrium Zirconium Niobium Molybdenum Technetium Ruthenium Rhodium Palladium Silver Cadmium Indium Tin Antimony Tellurium Iodine Xenon Caesium Barium Lanthanum Cerium Praseodymium Neodymium Promethium Samarium Europium Gadolinium Terbium Dysprosium Holmium Erbium Thulium Ytterbium Lutetium Hafnium Tantalum Tungsten Rhenium Osmium Iridium Platinum Gold Mercury Thallium Lead Bismuth Polonium Astatine Radon Francium Radium Actinium Thorium Protactinium Uranium Neptunium Plutonium Americium Curium Berkelium Californium Einsteinium Fermium Mendelevium Nobelium Lawrencium Rutherfordium Dubnium Seaborgium Bohrium Hassium Meitnerium Darmstadtium Roentgenium Copernicium Nihonium Flerovium Moscovium Livermorium Tennessine Oganesson".split()
# IUPAC abridged standard atomic weights; [n] = mass number of longest-lived isotope.
w = "1.008 4.0026 6.94 9.0122 10.81 12.011 14.007 15.999 18.998 20.180 22.990 24.305 26.982 28.085 30.974 32.06 35.45 39.95 39.098 40.078 44.956 47.867 50.942 51.996 54.938 55.845 58.933 58.693 63.546 65.38 69.723 72.630 74.922 78.971 79.904 83.798 85.468 87.62 88.906 91.222 92.906 95.95 [97] 101.07 102.91 106.42 107.87 112.41 114.82 118.71 121.76 127.60 126.90 131.29 132.91 137.33 138.91 140.12 140.91 144.24 [145] 150.36 151.96 157.25 158.93 162.50 164.93 167.26 168.93 173.05 174.97 178.49 180.95 183.84 186.21 190.23 192.22 195.08 196.97 200.59 204.38 207.2 208.98 [209] [210] [222] [223] [226] [227] 232.04 231.04 238.03 [237] [244] [243] [247] [247] [251] [252] [257] [258] [259] [266] [267] [268] [269] [270] [269] [278] [281] [282] [285] [286] [289] [290] [293] [294] [294]".split()
en = "2.20 - 0.98 1.57 2.04 2.55 3.04 3.44 3.98 - 0.93 1.31 1.61 1.90 2.19 2.58 3.16 - 0.82 1.00 1.36 1.54 1.63 1.66 1.55 1.83 1.88 1.91 1.90 1.65 1.81 2.01 2.18 2.55 2.96 3.00 0.82 0.95 1.22 1.33 1.6 2.16 1.9 2.2 2.28 2.20 1.93 1.69 1.78 1.96 2.05 2.1 2.66 2.6 0.79 0.89 1.10 1.12 1.13 1.14 - 1.17 - 1.20 - 1.22 1.23 1.24 1.25 - 1.27 1.3 1.5 2.36 1.9 2.2 2.20 2.28 2.54 2.00 1.62 2.33 2.02 2.0 2.2 2.2 0.7 0.9 1.1 1.3 1.5 1.38 1.36 1.28 1.3 1.3 1.3 1.3 1.3 1.3 1.3 1.3".split()
# Single-bond covalent radii in pm, Z = 1-118 (one value per element).
# Source: P. Pyykko and M. Atsumi, "Molecular Single-Bond Covalent Radii for
# Elements 1-118", Chem. Eur. J. 15, 186-197 (2009), doi:10.1002/chem.200800987.
cov = """32 46
133 102 85 75 71 63 64 67
155 139 126 116 111 103 99 96
196 171 148 136 134 122 119 116 111 110 112 118 124 121 121 116 114 117
210 185 163 154 147 138 128 125 125 120 128 136 142 140 140 136 133 131
232 196 180 163 176 174 173 172 168 169 168 167 166 165 164 170 162 152 146 137 131 129 122 123 124 133 144 144 151 145 147 142
223 201 186 175 169 170 171 172 166 166 168 168 165 167 173 176 161 157 149 143 141 134 129 128 121 122 136 143 162 175 165 157""".split()
assert len(cov)==118, len(cov)
assert len(syms)==len(names)==len(w)==118, (len(syms),len(names),len(w))
en += ['-']*(118-len(en))

def pos(z):
    if z==1: return 1,1
    if z==2: return 18,1
    for p,(a,b) in enumerate([(3,10),(11,18)],start=2):
        if a<=z<=b:
            i=z-a; return (i+1 if i<2 else i+11), p
    for p,a in [(4,19),(5,37)]:
        if a<=z<a+18: return z-a+1, p
    for p,a in [(6,55),(7,87)]:
        if not (a<=z<a+32): continue
        i=z-a
        if i<2: return i+1,p
        if 2<=i<=15:
            if i==16-0: pass
        if z in (71,103): return 3,p
        if a+2<=z<=a+15: return None,p   # f-block row (La–Yb, Ac–No)
        return z-(a-1)-14, p
noble=[2,10,18,36,54,86,118]
halogen={9,17,35,53,85,117}
metalloid={5,14,32,33,51,52}
post={13,31,49,50,81,82,83,84,113,114,115,116}
nonmetal={1,6,7,8,15,16,34}
def category(z,g):
    if 57<=z<=71: return 'lanthanide'
    if 89<=z<=103: return 'actinide'
    if z in noble: return 'noble gas'
    if z in halogen: return 'halogen'
    if z in metalloid: return 'metalloid'
    if z in nonmetal: return 'reactive nonmetal'
    if z in post: return 'post-transition metal'
    if g==1: return 'alkali metal'
    if g==2: return 'alkaline earth metal'
    return 'transition metal'
gas={1,2,7,8,9,10,17,18,36,54,86}; liquid={35,80}
order=[(1,0),(2,0),(2,1),(3,0),(3,1),(4,0),(3,2),(4,1),(5,0),(4,2),(5,1),(6,0),(4,3),(5,2),(6,1),(7,0),(5,3),(6,2),(7,1)]
L='spdf'
exc={'Cr':'[Ar] 3d5 4s1','Cu':'[Ar] 3d10 4s1','Nb':'[Kr] 4d4 5s1','Mo':'[Kr] 4d5 5s1','Ru':'[Kr] 4d7 5s1','Rh':'[Kr] 4d8 5s1','Pd':'[Kr] 4d10','Ag':'[Kr] 4d10 5s1','La':'[Xe] 5d1 6s2','Ce':'[Xe] 4f1 5d1 6s2','Gd':'[Xe] 4f7 5d1 6s2','Pt':'[Xe] 4f14 5d9 6s1','Au':'[Xe] 4f14 5d10 6s1','Ac':'[Rn] 6d1 7s2','Th':'[Rn] 6d2 7s2','Pa':'[Rn] 5f2 6d1 7s2','U':'[Rn] 5f3 6d1 7s2','Np':'[Rn] 5f4 6d1 7s2','Cm':'[Rn] 5f7 6d1 7s2','Lr':'[Rn] 5f14 7s2 7p1'}
def config(z):
    s=syms[z-1]
    if s in exc: return exc[s]
    core=max([n for n in noble if n<z],default=0)
    left=z; full=[]
    for n,l in order:
        if left<=0: break
        k=min(left,2*(2*l+1)); full.append((n,l,k)); left-=k
    # remove core electrons
    c=core; shell=[]
    for n,l,k in full:
        if c>=k: c-=k; continue
        shell.append((n,l,k-c)); c=0
    shell.sort()
    pre=f'[{syms[core-1]}] ' if core else ''
    return pre+' '.join(f'{n}{L[l]}{k}' for n,l,k in shell)
blk=lambda z,g: 'f' if (57<=z<=70 or 89<=z<=102) else 's' if g in (1,2) or z==2 else 'd' if 3<=g<=12 else 'p'
out=[]
for i in range(118):
    z=i+1; g,p=pos(z)
    wt=w[i]
    out.append({'z':z,'symbol':syms[i],'name':names[i],
      'weight':float(wt) if wt[0]!='[' else None,'massNumber':int(wt[1:-1]) if wt[0]=='[' else None,
      'group':g,'period':p,'block':blk(z,g),'category':category(z,g),
      'state':'gas' if z in gas else 'liquid' if z in liquid else ('unknown' if z>=100 else 'solid'),
      'electronegativity':None if en[i]=='-' else float(en[i]),
      'config':config(z),'predicted':z>=104,'covalentRadius':int(cov[i])})
sys.stdout.write('[\n'+',\n'.join(json.dumps(o,ensure_ascii=False) for o in out)+'\n]\n')
