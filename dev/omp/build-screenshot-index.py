"""Build a browsable gallery from an explicit evidence audit and readiness ledger."""
import argparse
from html import escape
import json
import os
from pathlib import Path
from urllib.parse import quote


ROOT = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--audit', type=Path, required=True)
parser.add_argument('--output', type=Path, default=ROOT / 'reports/omp-readiness/index.html')
args = parser.parse_args()
args.output = args.output.resolve()
audit = json.loads(args.audit.read_text())
ledger = json.loads((ROOT / 'dev/omp/readiness/omp-package-readiness.json').read_text())
packages = {row['path']: row for row in ledger['packages'] if row['applicable']}
rows = sorted(audit['packages'], key=lambda row: row['package'])
covered = {row['package'] for row in rows}
if len(covered) != len(rows):
    parser.error('Saved audit contains duplicate package rows; regenerate the audit')
outside_inventory = sorted(covered - set(packages))
if outside_inventory:
    parser.error('Saved audit includes packages outside current applicable inventory: '
                 + ', '.join(outside_inventory) + '; regenerate the audit')
verified = sum(row['reviewStatus'] == 'verified-local' for row in rows)


def link(relative):
    return quote(relative, safe='/')


sections = []
registry_html = ''
registry = audit.get('registryPrerequisites')
if registry:
    report = Path(os.path.relpath(ROOT / registry['report'], args.output.parent)).as_posix()
    registry_html = (
        '<aside id="registry-prerequisites"><h2>Registry installation gates</h2>'
        f'<p>{escape(registry["summary"])}</p>'
        f'<p>Registry checked: <time>{escape(registry["checkedAt"])}</time>. '
        f'<a href="{link(report)}">Dependency and lockfile evidence</a>. '
        'Local review and screenshot counts remain separate from registry availability.</p></aside>'
    )
supplement = audit.get('workingTreeRevalidation')
supplement_html = ''
if supplement:
    report = Path(os.path.relpath(ROOT / supplement['report'], args.output.parent)).as_posix()
    captures = []
    for name in supplement.get('screenshots', []):
        relative = Path(os.path.relpath(ROOT / name, args.output.parent)).as_posix()
        captures.append(
            f'<figure><a href="{link(relative)}"><img loading="lazy" src="{link(relative)}" '
            f'alt="{escape(Path(name).name, quote=True)}"></a>'
            f'<figcaption>{escape(Path(name).name)}</figcaption></figure>'
        )
    supplement_html = (
        '<aside id="working-tree-revalidation"><h2>Current working files</h2>'
        f'<p>{escape(supplement["summary"])}</p>'
        f'<p><a href="{link(report)}">Working-file verification report</a>. '
        'These supplementary checks do not change the accepted package or screenshot counts above.</p>'
        f'<details><summary>{len(captures)} supplementary prompt captures</summary>'
        f'<div class="gallery">{"".join(captures)}</div></details></aside>'
    )
for row in rows:
    package = row['package']
    evidence = Path(os.path.relpath(ROOT / 'reports/omp-readiness/screenshots' / Path(package).name,
                                   args.output.parent)).as_posix()
    images = ''.join(
        f'<figure><a href="{link(evidence + "/" + name)}"><img loading="lazy" src="{link(evidence + "/" + name)}" '
        f'alt="{escape(package + ": " + name, quote=True)}"></a><figcaption>{escape(name)}</figcaption></figure>'
        for name in row['screenshots']
    )
    status = row['reviewStatus']
    sections.append(
        f'<details id="{escape(Path(package).name, quote=True)}"><summary><strong>{escape(package)}</strong> '
        f'<span>{escape(row["version"])} · {escape(status)} · {len(row["screenshots"])} captures</span></summary>'
        f'<p><a href="{link(evidence + "/provenance.json")}">Source, artifact and capture provenance</a></p>'
        f'<div class="gallery">{images}</div></details>'
    )
missing_packages = sorted(set(packages) - covered)
missing = ''.join(f'<li>{escape(name)}</li>' for name in missing_packages)
errors = ''.join(f'<li>{escape(json.dumps(error))}</li>' for error in audit['errors'])
complete = (bool(packages) and audit['status'] == 'complete' and covered == set(packages)
            and verified == len(packages) and not errors
            and not audit.get('missingEvidence') and not audit.get('reviewIncomplete'))
title = 'Complete' if complete else 'Incomplete'
document = f'''<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>OMP package verification — {title.lower()}</title>
<style>
:root{{color-scheme:light dark;font:16px/1.5 system-ui,sans-serif}}
body{{max-width:1100px;margin:40px auto;padding:0 20px}}h1{{line-height:1.15}}
.status{{padding:18px;border:2px solid #c88623;border-radius:8px}}a{{color:#387ed3}}
details{{border-bottom:1px solid #8886;padding:14px 0}}summary{{cursor:pointer}}
summary span{{display:block;margin-left:20px;font-size:.9rem;opacity:.8}}
.gallery{{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:14px}}
figure{{margin:0}}img{{display:block;width:100%;height:260px;object-fit:contain;background:#10141b}}
figcaption{{overflow-wrap:anywhere;font-size:.85rem}}li{{overflow-wrap:anywhere}}
code{{overflow-wrap:anywhere}}
</style>
<header><h1>OMP package verification</h1>
<p class="status"><strong>{title}: {len(rows)} of {len(packages)} applicable packages have evidence in this audit.</strong><br>
{verified} packages in this audit have completed both review slots. {audit['pngCount']} accepted screenshots; {len(audit['errors'])} audit errors.</p>
<p>Linux · OMP {escape(ledger['ompVersion'])}. These are actual terminal or browser captures. Open a package to inspect its images and provenance.
Screenshots do not establish model compliance. Platform, runtime and release limits remain in each package's evidence.</p>
<p>Recorded audit revision: <code>{escape(audit['revision'])}</code>. This is a saved evidence snapshot, not a live installation check.
Regenerate the audit after package or evidence changes.</p></header>
<main>{registry_html}{supplement_html}<h2>Packages with evidence</h2>{''.join(sections)}
<h2>Applicable packages absent from this audit ({len(missing_packages)})</h2><ul>{missing}</ul>
<h2>Audit errors</h2>{'<ul>' + errors + '</ul>' if errors else '<p>None in this recorded audit.</p>'}</main>
</html>
'''
args.output.parent.mkdir(parents=True, exist_ok=True)
args.output.write_text(document)
print(json.dumps({'output': str(args.output), 'packages': len(rows), 'verified': verified,
                  'screenshots': audit['pngCount'], 'complete': complete}))
