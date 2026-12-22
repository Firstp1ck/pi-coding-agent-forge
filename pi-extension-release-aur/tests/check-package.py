"""Repeatable private source/archive/package checks. Invoke via the build launcher and env -i."""
import argparse, hashlib, json, os, re, shutil, subprocess, tarfile, tempfile
from pathlib import Path
PI_BIN = os.environ.get('PI_BIN') or shutil.which('pi') or 'pi'
OMP_BIN = os.environ.get('OMP_BIN') or shutil.which('omp') or 'omp'
PI_ROOT = os.environ.get('PI_ROOT') or next((p for p in Path(PI_BIN).resolve().parents if p.name == 'pi-coding-agent'), None)
if PI_ROOT is None:
    raise SystemExit(f'Set PI_ROOT to the installed pi-coding-agent folder; {PI_BIN} does not lead to one')
PI_ROOT = Path(PI_ROOT).resolve()
p=argparse.ArgumentParser(description=__doc__);p.add_argument('--package',type=Path,required=True);p.add_argument('--utils',type=Path,required=True);p.add_argument('--omp-packages',type=Path,required=True,help='packages directory of an OMP source checkout');p.add_argument('--out',type=Path,required=True);a=p.parse_args()
out=a.out.resolve();out.mkdir(parents=True,exist_ok=False);scratch=Path(tempfile.mkdtemp(prefix='release-aur-checks-'));pkg=scratch/'package';utils=scratch/'pi-utils'
shutil.copytree(a.package,pkg,ignore=shutil.ignore_patterns('node_modules'));shutil.copytree(a.utils,utils,ignore=shutil.ignore_patterns('node_modules'))
modules=scratch/'node_modules';(modules/'@firstpick').mkdir(parents=True);(modules/'@firstpick/pi-utils').symlink_to(utils,target_is_directory=True)
pi=PI_ROOT;omp=a.omp_packages.resolve()
for name,target in {'@earendil-works/pi-coding-agent':pi,'@earendil-works/pi-tui':pi/'node_modules/@earendil-works/pi-tui','@oh-my-pi/pi-coding-agent':omp/'coding-agent','@oh-my-pi/pi-tui':omp/'tui','@types/node':pi/'node_modules/@types/node'}.items():
 q=modules/name;q.parent.mkdir(parents=True,exist_ok=True);q.symlink_to(target,target_is_directory=True)
records=[]
def run(name,cmd,cwd=pkg,extra=None,required=True):
 env=dict(os.environ);env.update(extra or {});result=subprocess.run(cmd,cwd=cwd,env=env,capture_output=True,text=True,timeout=90)
 (out/(name+'.stdout')).write_text(result.stdout);(out/(name+'.stderr')).write_text(result.stderr)
 records.append({'name':name,'command':cmd,'cwd':str(cwd),'env':env,'status':result.returncode,'required':required});(out/'commands.json').write_text(json.dumps(records,indent=2)+'\n')
 if required:assert result.returncode==0,(name,result.returncode,result.stderr)
 return result
run('tests-source',['node','--experimental-strip-types','--test',*[str(q) for q in sorted((pkg/'tests').glob('*.test.mjs'))]])
run('shell-syntax',['bash','-n','aur-release-workflow.sh'])
run('shellcheck',['shellcheck','aur-release-workflow.sh'],required=False)
run('pi-version',[PI_BIN,'--version'])
run('omp-version',[OMP_BIN,'--version'])
manifest=json.loads((pkg/'package.json').read_text());assert manifest['dependencies']['@firstpick/pi-utils']=='^0.3.3';assert json.loads((utils/'package.json').read_text())['version']=='0.3.3'
imports=re.search(r'import \{ (.*?) \} from "@firstpick/pi-utils";', (pkg/'core.ts').read_text()).group(1)
names=[v.strip().split(' as ')[0] for v in imports.split(',') if not v.strip().startswith('type ')]
check='import * as utils from "@firstpick/pi-utils";\n'+''.join(f'if(typeof utils[{json.dumps(n)}]!=="function")throw Error({json.dumps(n)});\n' for n in names)
(scratch/'minimum.mjs').write_text(check);run('local-minimum-exports',['node','--experimental-strip-types',str(scratch/'minimum.mjs')])
dry=run('pack-dry',['npm','pack','--ignore-scripts','--offline','--dry-run','--json']);actual=run('pack',['npm','pack','--ignore-scripts','--offline','--json','--pack-destination',str(out)])
def packed(text):
 value=json.loads(text);return value[0] if isinstance(value,list) else next(iter(value.values()))
archive=out/packed(actual.stdout)['filename'];extract=scratch/'extracted';extract.mkdir()
comparisons={}
with tarfile.open(archive) as tar:
 for member in tar.getmembers():
  assert member.name.startswith('package/') and '..' not in Path(member.name).parts
  if not member.isfile():continue
  relative=str(Path(member.name).relative_to('package'));data=tar.extractfile(member).read();assert data==(pkg/relative).read_bytes(),relative
  comparisons[relative]=hashlib.sha256(data).hexdigest()
 tar.extractall(extract,filter='data')
assert set(comparisons)=={row['path'] for row in packed(dry.stdout)['files']}
required=['index.ts','core.ts','omp.ts','omp-ui.ts','native-lifetime.mjs','README.md','TECHNICAL.md','DEVELOPMENT.md','aur-release-workflow.sh','skills/release-aur/SKILL.md','templates/pkgbuild/go.PKGBUILD.tmpl','templates/pkgbuild/python.PKGBUILD.tmpl','templates/pkgbuild/rust.PKGBUILD.tmpl']
assert all(n in comparisons for n in required)
shutil.copytree(pkg/'tests',extract/'package/tests');run('tests-archive',['node','--experimental-strip-types','--test',*[str(q) for q in sorted((extract/'package/tests').glob('*.test.mjs'))]],cwd=extract/'package')
for guide in ['README.md','TECHNICAL.md','DEVELOPMENT.md']:
 text=(pkg/guide).read_text();assert sum(1 for line in text.splitlines() if line.startswith('```'))%2==0
 for target in re.findall(r'\]\(([^)]+)\)',text):
  if ':' not in target and not target.startswith('#'):assert (pkg/target.split('#')[0]).exists(),(guide,target)
 for line in text.splitlines():assert line==line.rstrip(),(guide,line)
assert not re.search(r'(^|\n)## (API|Architecture|Tests|Development setup)',(pkg/'TECHNICAL.md').read_text())
run('pi-typecheck',['tsc','--noEmit','--skipLibCheck','--target','ES2022','--module','NodeNext','--moduleResolution','NodeNext','--allowImportingTsExtensions','--types','node','index.ts','core.ts'],required=False)
run('native-typecheck',['tsc','--noEmit','--skipLibCheck','--target','ESNext','--module','ESNext','--moduleResolution','Bundler','--allowImportingTsExtensions','--allowJs','--types','node','omp.ts'],required=False)
# A published minimum check cannot be satisfied for the known unpublished 0.3.3;
# keep offline registry diagnostics without allowing a network request.
run('registry-minimum-offline',['npm','view','@firstpick/pi-utils@0.3.3','version','--offline','--json'],required=False)
(out/'summary.json').write_text(json.dumps({'ok':True,'scratch':str(scratch),'archive':str(archive),'extracted':str(extract/'package'),'archiveSha256':hashlib.sha256(archive.read_bytes()).hexdigest(),'members':comparisons,'minimum':{'required':'^0.3.3','localExports':names,'published':False},'commands':records},indent=2)+'\n')
print(json.dumps({'ok':True,'archive':str(archive),'extracted':str(extract/'package'),'commands':len(records)}))
