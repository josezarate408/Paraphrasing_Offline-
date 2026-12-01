#!/usr/bin/env python3
"""Assemble bank v4: carry bank v3 forward in full, merge parts-v4, validate.

Adapted from scripts/assemble-bank.py (the v3 pipeline) for the bank4
working copy. Differences from v3: the base is the assembled bank-v3.json
(v2 + v3 parts are already inside it), new and deepening parts live in
data/parts-v4, and the output is data/bank-v4.json plus the research copy.
Merge rule: a part entry merges into the existing entry with the same
headword AND group (alternatives appended, deduped, self-alternatives
dropped; a part note is adopted only if the target has none). If no
same-group entry exists, the part becomes a new entry; if the headword
already exists under a different group, that is logged as a warning.
"""
import json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BASE = ROOT / 'data' / 'bank-v3.json'
PARTS_DIR = ROOT / 'data' / 'parts-v4'
OUT_REPO = ROOT / 'data' / 'bank-v4.json'
OUT_RESEARCH = Path('/home/hatch/workspace/research/argument-library-feedback-2026-11-29/our-bank-v4.json')

REGISTERS = {'Academic', 'General', 'Formal', 'Informal', 'Professional'}

def clean(s):
    return re.sub(r'\s+', ' ', str(s)).strip()

base = json.loads(BASE.read_text())
entries = []
for item in base['entries']:
    e = {'headword': clean(item['headword']), 'register': item['register'],
         'group': clean(item['group']),
         'alternatives': [clean(a) for a in item['alternatives']]}
    if item.get('note'):
        e['note'] = clean(item['note'])
    entries.append(e)
base_count = len(entries)
base_alts = sum(len(e['alternatives']) for e in entries)

def find(hw_lower, group):
    for e in entries:
        if e['headword'].lower() == hw_lower and e['group'] == group:
            return e
    return None

stats = {'merged': 0, 'added': 0}
warnings = []
deepened = {}  # (headword, group) -> alternatives added
for pf in sorted(PARTS_DIR.glob('q*.json')):
    for pe in json.loads(pf.read_text()):
        hw, register, group, alts = pe[0], pe[1], pe[2], pe[3]
        note = pe[4] if len(pe) > 4 else None
        hw_c = clean(hw)
        target = find(hw_c.lower(), group)
        if target is not None:
            have = {a.lower() for a in target['alternatives']}
            added_here = 0
            for a in alts:
                a_c = clean(a)
                if a_c.lower() == hw_c.lower() or a_c.lower() in have:
                    continue
                target['alternatives'].append(a_c)
                have.add(a_c.lower())
                added_here += 1
            if note and not target.get('note'):
                target['note'] = clean(note)
            if added_here:
                deepened[(target['headword'], group)] = added_here
            stats['merged'] += 1
        else:
            if any(e['headword'].lower() == hw_c.lower() for e in entries):
                warnings.append(f'cross-group new entry: {hw_c} ({group})')
            e = {'headword': hw_c, 'register': register, 'group': group,
                 'alternatives': [clean(a) for a in alts]}
            if note:
                e['note'] = clean(note)
            entries.append(e)
            stats['added'] += 1

# ---- validate and clean ----------------------------------------------------
problems = []
seen_pairs = set()
for e in entries:
    pair = (e['headword'].lower(), e['group'])
    if pair in seen_pairs:
        problems.append(f'duplicate entry pair: {pair}')
    seen_pairs.add(pair)
    if e['register'] not in REGISTERS:
        problems.append(f'bad register: {e["headword"]} -> {e["register"]}')
    if not e['group']:
        problems.append(f'empty group: {e["headword"]}')
    seen, out = set(), []
    for a in e['alternatives']:
        k = a.lower()
        if k == e['headword'].lower() or k in seen:
            continue
        seen.add(k)
        out.append(a)
    e['alternatives'] = out
    if len(out) < 2:
        problems.append(f'too few alternatives: {e["headword"]} ({e["group"]}) -> {out}')

if problems:
    print('PROBLEMS:')
    for p in problems:
        print(' -', p)
    sys.exit(1)

total_alts = sum(len(e['alternatives']) for e in entries)
distinct_hw = len({e['headword'].lower() for e in entries})
acad_entries = [e for e in entries if e['register'] == 'Academic']
acad_hw = len({e['headword'].lower() for e in acad_entries})
acad_alts = sum(len(e['alternatives']) for e in acad_entries)

doc = {
    'bank': 'Your Friendly Developer original word bank',
    'version': '4.0',
    'created': '2026-11-30',
    'provenance': ('Written from knowledge of the language by Muse (The Dude) for Jason Ramirez. '
                   'Version 4.0 (2026-11-30) carries bank v3 forward in full and deepens the academic '
                   'side at Jason\'s direction: "We need to add more synonyms for academic writing." '
                   'Thin academic entries were extended and roughly 320 academic headwords were added '
                   '(academic adverbs and connectives, research and methods vocabulary, argument and '
                   'stance vocabulary, and academic word families). The Academic Word List\'s families '
                   'were used only as a headword coverage checklist, the same checklist-only precedent '
                   'as the reference shelf in v3; every alternative, register label, sense grouping, '
                   'and usage note was selected and written fresh for this file. No published thesaurus '
                   'or word list text was copied.'),
    'entries': entries,
}
text = json.dumps(doc, indent='\t', ensure_ascii=False) + '\n'
OUT_REPO.write_text(text)
OUT_RESEARCH.write_text(text)

print(f'base v3: {base_count} entries, {base_alts} alternatives')
print(f'parts: {stats}')
print(f'entries deepened: {len(deepened)} (alternatives added by deepening: {sum(deepened.values())})')
print(f'v4 total: {len(entries)} entries, {distinct_hw} distinct headwords, {total_alts} alternatives')
print(f'academic: {len(acad_entries)} entries, {acad_hw} distinct headwords, {acad_alts} alternatives')
if warnings:
    print('WARNINGS:')
    for w in warnings:
        print(' -', w)
