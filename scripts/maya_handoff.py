#!/usr/bin/env python3
"""Turn draft handoffs into local ledger entries. Never sends messages."""
import argparse, csv, json, os, pathlib, subprocess, tempfile, urllib.request
from datetime import datetime
from zoneinfo import ZoneInfo

FIELDS = 'thread_id,mailbox,lane,from,subject,last_inbound_pt,last_sent_pt,owner_bot,next_action,draft_due_pt,status,proof,abraham_ask_at,draft_path,escalate,reminded_at,next_nudge_mt,nudge_step,nudge_anchor_mt,blocked_by,ack_inbound_id'.split(',')
p = argparse.ArgumentParser(description=__doc__)
g = p.add_mutually_exclusive_group(required=True)
g.add_argument('--from-url'); g.add_argument('--from-file')
p.add_argument('--drafts-dir', default=None); p.add_argument('--ledger', default=None)
p.add_argument('--jev-cmd'); p.add_argument('--live', action='store_true')
a = p.parse_args()
ledger = pathlib.Path(a.ledger or (pathlib.Path(tempfile.mkdtemp(prefix='chef-ledger-')) / 'email_ledger.csv'))
if str(ledger.resolve()).endswith('shared/open_loops/email_ledger.csv') and not a.live:
    p.error('the shared ledger requires --live')
if a.from_url:
    req = urllib.request.Request(a.from_url, headers={'x-desk-key': os.environ.get('DESK_KEY', '')})
    with urllib.request.urlopen(req, timeout=15) as response: data = json.load(response)
else:
    with open(a.from_file, encoding='utf-8') as f: data = json.load(f)
if isinstance(data, dict): data = data.get('handoffs', [])
if not isinstance(data, list): p.error('input must be a JSON list of handoffs')
ledger.parent.mkdir(parents=True, exist_ok=True)
existing = []
if ledger.exists() and ledger.stat().st_size:
    with ledger.open(newline='', encoding='utf-8') as f:
        reader = csv.DictReader(f)
        if reader.fieldnames != FIELDS: p.error('ledger header does not match required format')
        existing = list(reader)
else:
    with ledger.open('w', newline='', encoding='utf-8') as f: csv.DictWriter(f, fieldnames=FIELDS).writeheader()
seen = {token[8:] for row in existing for token in row['proof'].split() if token.startswith('handoff:')}
drafts = pathlib.Path(a.drafts_dir or tempfile.mkdtemp(prefix='chef-drafts-')); drafts.mkdir(parents=True, exist_ok=True)
added = []
import shlex
for item in data:
    ident = str(item.get('id', ''))
    if not ident or ident in seen: continue
    if not all(c.isalnum() or c in '-_' for c in ident): raise ValueError('invalid handoff id')
    contact = item.get('contact') or {}; email = contact.get('email') if isinstance(contact, dict) else None
    email = email or item.get('email') or 'unknown@pending.invalid'
    draft = drafts / ('chef_' + ident + '.body.txt')
    draft.write_text(str(item.get('draft_text') or item.get('draft') or item.get('enquiry') or ''), encoding='utf-8')
    verdict = 'NOT_RUN'
    if a.jev_cmd:
        code = subprocess.run(shlex.split(a.jev_cmd) + ['draft', '--to', email, '--from', 'hello@bowtoplates.com', '--brand', 'btp', '--file', str(draft)], check=False).returncode
        verdict = {0:'PASS', 2:'STOP', 3:'FAIL', 4:'HOLD'}.get(code, 'EXIT_' + str(code))
    try: when = datetime.fromisoformat(item['created_at'].replace('Z', '+00:00')).astimezone(ZoneInfo('America/Edmonton')).strftime('%Y-%m-%d %H:%M MT')
    except (KeyError, ValueError): when = ''
    row = dict.fromkeys(FIELDS, '')
    row.update({'thread_id':'chef-'+ident, 'mailbox':'chef-on-call', 'lane':'corporate_private_party' if item.get('quote_result') else 'btp', 'from':email if email != 'unknown@pending.invalid' else 'web chat', 'subject':str(item.get('enquiry') or 'Chef on Call enquiry').replace('\n',' ')[:100], 'last_inbound_pt':when, 'owner_bot':'Maya', 'next_action':'Chef on Call draft: check calendar, Jev, show Abraham exact text', 'status':'waiting_us', 'proof':'handoff:'+ident+' jev:'+verdict, 'draft_path':str(draft), 'escalate':'money' if item.get('quote_result') else ''})
    with ledger.open('a', newline='', encoding='utf-8') as f: csv.DictWriter(f, fieldnames=FIELDS).writerow(row)
    seen.add(ident); added.append({'id':ident, 'jev':verdict})
print(json.dumps({'added':added, 'ledger':str(ledger), 'drafts_dir':str(drafts), 'sends':False}))
