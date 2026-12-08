"""Read assessment components in the order explicitly printed in the ledger."""
import re

HEADINGS = {
    'OR': 'oral', 'TW': 'termWork', 'PR': 'practical',
    'INSEM': 'insem', 'ESE': 'endsem', 'ENDSEM': 'endsem',
    'ATTD': None, 'CIE': None,
}
CELL = re.compile(r'(?:[0-9]+(?:\.\d+)?|AB|ABS)/\d+(?:\.\d+)?|AB|ABS|-+', re.I)


def component_rows(text):
    result = {}
    headers = []
    seat = None
    for line in text.splitlines():
        tokens = line.upper().split()
        match = re.search(r'\bSEAT NO\s*:\s*([\w-]+)', line, re.I)
        if match:
            seat = match[1].upper()
        if 'TOTAL' in tokens and ('COURSE' in tokens or 'SUBJECT' in tokens):
            headers = [HEADINGS[t] for t in tokens[:tokens.index('TOTAL')] if t in HEADINGS]
            continue
        if not seat or not headers or not tokens or not re.fullmatch(r'\d{3,}[\w()-]*', tokens[0]):
            continue
        # A complete sequence includes one entry per heading and the total.
        count = len(headers) + 1
        for start in range(1, len(tokens) - count + 1):
            cells = [value.strip("$#*") for value in tokens[start:start + count]]
            if all(CELL.fullmatch(v) for v in cells):
                record = result.setdefault(seat, {}).setdefault(tokens[0], {})
                for key, raw in zip(headers, cells):
                    if key and not raw.startswith('-'):
                        record[key] = raw
                break
    return result
