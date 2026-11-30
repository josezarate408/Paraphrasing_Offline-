#!/usr/bin/env python3
"""Assemble bank v3: carry v2 forward, merge curated part files, validate."""
import json, re, sys
from pathlib import Path

V2 = Path('/home/hatch/workspace/research/argument-library-feedback-2026-11-29/our-bank-v2.json')
PARTS_DIR = Path('/home/hatch/workspace/academic-writing-panel/data/parts')
OUT_REPO = Path('/home/hatch/workspace/academic-writing-panel/data/bank-v3.json')
OUT_RESEARCH = Path('/home/hatch/workspace/research/argument-library-feedback-2026-11-29/our-bank-v3.json')

SKIP = {('hence', 'Academic adjectives')}  # covered by the Linking phrases entry

def clean(s):
    return re.sub(r'\s+', ' ', str(s)).strip()

def family(group):
    if group in ('Academic verbs', 'General verbs'):
        return 'verbs'
    if group in ('Academic nouns', 'General nouns'):
        return 'nouns'
    if group in ('Academic adjectives', 'General adjectives'):
        return 'adjectives'
    if group == 'General adverbs':
        return 'adverbs'
    if group == 'Linking phrases':
        return 'linking'
    return group  # Synonyms, professional groups: their own family

entries = []  # each: dict with headword, register, group, alternatives, note?, _absorbed flag

def add_entry(headword, register, group, alternatives, note=None):
    e = {'headword': clean(headword), 'register': register, 'group': group,
         'alternatives': [clean(a) for a in alternatives]}
    if note:
        e['note'] = clean(note)
    entries.append(e)
    return e

# ---- 1. carry v2 forward -------------------------------------------------
v2 = json.loads(V2.read_text())
for hw, item in v2['synonyms'].items():
    add_entry(hw, 'Academic', 'Synonyms', item['alternatives'], item.get('note'))
for gname, mp in v2['professional'].items():
    for hw, item in mp.items():
        add_entry(hw, 'Professional', gname, item['alternatives'], item.get('note'))
for hw, alts in v2['connectives'].items():
    add_entry(hw, 'General', 'Linking phrases', alts)

v2_count = len(entries)

# ---- 2. merge parts --------------------------------------------------------
def merge_part(pe):
    hw, register, group, alts = pe[0], pe[1], pe[2], pe[3]
    note = pe[4] if len(pe) > 4 else None
    hw_c = clean(hw)
    if (hw_c.lower(), group) in SKIP:
        return 'skipped'
    cands = [e for e in entries if e['headword'].lower() == hw_c.lower()]
    target = None
    # (a) same group wins
    for e in cands:
        if e['group'] == group:
            target = e
            break
    # (b) v2 'Synonyms' entries absorb the first matching part entry
    if target is None:
        for e in cands:
            if e['group'] == 'Synonyms' and not e.get('_absorbed'):
                target = e
                e['_absorbed'] = True
                break
    # (c) same family, not an absorbed v2 entry
    if target is None:
        for e in cands:
            if not e.get('_absorbed') and family(e['group']) == family(group):
                target = e
                break
    if target is not None:
        have = {a.lower() for a in target['alternatives']}
        for a in alts:
            a_c = clean(a)
            if a_c.lower() not in have:
                target['alternatives'].append(a_c)
                have.add(a_c.lower())
        if note and not target.get('note'):
            target['note'] = clean(note)
        return 'merged'
    add_entry(hw_c, register, group, alts, note)
    return 'added'

stats = {'merged': 0, 'added': 0, 'skipped': 0}
part_files = sorted(PARTS_DIR.glob('p*.json'))
for pf in part_files:
    for pe in json.loads(pf.read_text()):
        stats[merge_part(pe)] += 1

# ---- 3. validate and clean -------------------------------------------------
problems = []
for e in entries:
    hw = e['headword']
    seen, out = set(), []
    for a in e['alternatives']:
        k = a.lower()
        if k == hw.lower():
            continue  # drop self-alternative
        if k in seen:
            continue
        seen.add(k)
        out.append(a)
    e['alternatives'] = out
    if len(out) < 2:
        problems.append(f'too few alternatives: {hw} ({e["group"]}) -> {out}')
    e.pop('_absorbed', None)

if problems:
    print('PROBLEMS:')
    for p in problems:
        print(' -', p)
    sys.exit(1)

total_alts = sum(len(e['alternatives']) for e in entries)
distinct_hw = len({e['headword'].lower() for e in entries})
acad = len({e['headword'].lower() for e in entries if e['register'] == 'Academic'})
gen = len({e['headword'].lower() for e in entries if e['register'] in ('General', 'Formal', 'Informal')})

doc = {
    'bank': 'Your Friendly Developer original word bank',
    'version': '3.0',
    'created': '2026-11-30',
    'provenance': ('Written from knowledge of the language by Muse (The Dude) for Jason Ramirez. '
                   'Version 3.0 (2026-11-30) grows the v2 bank (95 entries) into a full academic-plus-general '
                   'bank for Reword 1.1.0 at Jason\'s direction: "We need more synonyms, for all sorts of '
                   'writing but mainly academic." A supplied categorized vocabulary reference was used only '
                   'as a coverage checklist for which headwords exist (the standing D5 precedent); every '
                   'alternative, register label, sense grouping, and usage note was selected and written '
                   'fresh for this file. No published thesaurus text was copied.'),
    'entries': entries,
}
OUT_REPO.parent.mkdir(parents=True, exist_ok=True)
OUT_REPO.write_text(json.dumps(doc, indent='\t', ensure_ascii=False) + '\n')
OUT_RESEARCH.write_text(json.dumps(doc, indent='\t', ensure_ascii=False) + '\n')
print(f'v2 carried: {v2_count} entries; parts: {stats}')
print(f'v3 total: {len(entries)} entries, {distinct_hw} distinct headwords, {total_alts} alternatives')
print(f'academic distinct headwords: {acad}; general/formal distinct headwords: {gen}')
