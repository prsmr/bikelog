"""Lists German checklist/wear texts in frontend/checklist.json that have no entry in a language file.

Usage: python3 tools/check_i18n.py [en]   (default: en)
After editing frontend/checklist.json, run this and add the missing
texts under "strings" in frontend/i18n/<lang>.json (key = original German text).
"""
import json, sys
lang = sys.argv[1] if len(sys.argv) > 1 else "en"
ck = json.load(open("frontend/checklist.json"))
strings = json.load(open(f"frontend/i18n/{lang}.json"))["strings"]
FIELDS = {"name", "how", "limit", "tool", "who", "title", "sub", "text", "min", "note"}
found = set()
def walk(o):
    if isinstance(o, dict):
        for k, v in o.items():
            if k in FIELDS and isinstance(v, str): found.add(v)
            else: walk(v)
    elif isinstance(o, list):
        for x in o: walk(x)
walk(ck)
# language-neutral values (units, numbers, dashes) need no translation
skip = lambda s: not any(c.isalpha() for c in s.replace("km", "").replace("mm", "").replace("h", "").replace("Hz", ""))
missing = sorted(s for s in found if s not in strings and not skip(s))
print(f"{len(missing)} of {len(found)} texts missing in {lang}.json")
for s in missing: print(" ", s)
sys.exit(1 if missing else 0)
