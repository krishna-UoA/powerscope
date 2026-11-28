#!/usr/bin/env python3
"""Rebuild index.html after editing plan_engine.js, psse_engine.js, plan_studies.js or psse_studies.js.

index.html is the only app file: this script removes the previously injected extension code
(between the PS-EXT markers), restores the original catalogue entries, and injects the current .js files.
Usage:  python3 build.py
"""
import pathlib

HERE = pathlib.Path(__file__).resolve().parent
HTML = HERE / 'index.html'
FILES = ['plan_engine.js', 'psse_engine.js', 'plan_studies.js', 'psse_studies.js']
B, E = '/*PS-EXT-BEGIN*/', '/*PS-EXT-END*/'

# (original text, text with the extension) pairs patched into PowerScope's app shell
NEW_IDS = ['capexp', 'prodcost', 'pasa', 'market', 'risk', 'gasel', 'transfer', 'raw']
PATCHES = [
    ('valid:"valid"}', 'valid:"valid",' + ','.join(f'{k}:"{k}"' for k in NEW_IDS) + '}'),
    ('["pf3","Unbalanced three-phase power flow",7]]',
     '["pf3","Unbalanced three-phase power flow",7],["transfer","Sensitivities PTDF / LODF · transfer capability (ATC / TTC)",12],["raw","PSS®E RAW import / export · round-trip check",12]]'),
    ('{cat:"Validation",items:',
     '{cat:"Planning & markets",items:['
     '["capexp","Capacity expansion · long-term plan (LT)",12],'
     '["prodcost","Annual production cost · 8760 h chronological",12],'
     '["pasa","Resource adequacy · PASA · LOLE / EUE · ELCC",12],'
     '["market","Market simulation · bidding · market power",12],'
     '["risk","Price forecasting · portfolio risk · asset valuation",12],'
     '["gasel","Gas–electric–hydrogen co-optimisation",12]]},{cat:"Validation",items:'),
    ('"Hz")})),d}(),ms:performance.now()-t}}',
     '"Hz")})),(window.PSValidExtra&&window.PSValidExtra(u,p)),d}(),ms:performance.now()-t}}'),
]
SHELL = 'function(){"use strict";const e=(()=>{try{return["#app","#dlgExport","#toast"]'

s = HTML.read_text(encoding='utf-8')
# 1. back to the original app
if B in s:
    i, j = s.index(B), s.index(E) + len(E)
    s = s[:i] + s[j:]
for orig, new in PATCHES:
    if new in s:
        s = s.replace(new, orig)
# 2. inject the current extension code
mods = []
for f in FILES:
    code = (HERE / f).read_text(encoding='utf-8')
    assert '</script' not in code.lower(), f + ' must not contain a closing script tag'
    mods.append('(function(){' + code + '\n})()')
assert s.count(SHELL) == 1, 'app shell not found'
s = s.replace(SHELL, B + ','.join(mods) + ',' + E + SHELL)
for orig, new in PATCHES:
    assert s.count(orig) == 1, 'anchor not found: ' + orig[:40]
    s = s.replace(orig, new)
HTML.write_text(s, encoding='utf-8')
print(f'index.html rebuilt with {len(mods)} extension files')
