"""Create an explicit, deterministic runtime-source archive. Never builds/uploads."""
from pathlib import Path
import argparse, datetime, gzip, hashlib, json, re, subprocess, tarfile

ROOT_FILES = ['Dockerfile', '.dockerignore', 'package.json', 'package-lock.json', 'index.mjs']
CONFIG_FILES = ['gcp-storage.json', 'gcp-vertex-ai.json', 'model-acceptance.json', 'approved-photos.json', 'condition-ranges.json', 'weather.json', 'arc-models.json', 'arc.json', 'arc-scope.json', 'arc-metrics.json', 'gemini-prices.json', 'model-version-binding.json', 'account-limits.json', 'release-checks.json', 'photo-accuracy.json']

EVIDENCE_FILES = ['config/release-checks.json', 'config/photo-accuracy.json']
# web/ is not shipped itself, but public/app is built from it.
BUILD_OUTPUT = 'public/app/'

def digest(data):
    return hashlib.sha256(data).hexdigest()

def recorded_commit(data):
    try:
        record = json.loads(data)
    except ValueError:
        return None
    if not isinstance(record, dict) or record.get('status') != 'recorded':
        return None
    commit = record.get('testedCommit')
    if not isinstance(commit, str) or not re.fullmatch('[0-9a-f]{40}', commit):
        raise ValueError('A recorded evidence file does not name its tested commit.')
    return commit

def git_paths(root, *args):
    try:
        listed = subprocess.check_output(['git', '-C', str(root), *args], stderr=subprocess.DEVNULL)
    except (OSError, subprocess.CalledProcessError):
        raise ValueError('The release tree could not be compared with the tested commit.')
    return [name for name in listed.decode().split('\0') if name]

def require_tested_tree(root, payload):
    """Recorded evidence may ship only with the code it was recorded on (ADR-0019)."""
    shipped = ROOT_FILES + ['src', 'public', 'assets', 'sql', 'prompts', 'ops/cloudbuild-private.yaml'] + ['config/' + name for name in CONFIG_FILES]
    for evidence in EVIDENCE_FILES:
        commit = recorded_commit(payload[evidence]) if evidence in payload else None
        if commit is None:
            continue
        changed = git_paths(root, 'diff', '--name-only', '--no-renames', '-z', commit, '--', *shipped, 'web')
        # Ignored files count too: the snapshot copies whatever is in a shipped directory.
        changed += git_paths(root, 'ls-files', '--others', '-z', '--', *shipped)
        changed += git_paths(root, 'ls-files', '--others', '--exclude-standard', '-z', '--', 'web')
        other = sorted({name for name in changed if name not in EVIDENCE_FILES and not name.startswith(BUILD_OUTPUT)})
        if other:
            raise ValueError(evidence + ' was recorded on ' + commit + ', but these paths differ from it: ' + ', '.join(other))

def prepare_snapshot(root, output, head):
    root, output = Path(root).resolve(), Path(output).resolve()
    if output.exists() or Path(str(output) + '.tar.gz').exists():
        raise ValueError('Snapshot output/archive already exists; refusing overwrite.')
    selected = {name: root / name for name in ROOT_FILES}
    for directory in ['src', 'public', 'assets', 'sql', 'prompts']:
        for path in sorted((root / directory).rglob('*')):
            if path.is_symlink():
                raise ValueError('Release symlinks are not supported.')
            if path.is_file():
                selected[str(path.relative_to(root))] = path
    for name in CONFIG_FILES:
        selected['config/' + name] = root / 'config' / name
    selected['cloudbuild.yaml'] = root / 'ops/cloudbuild-private.yaml'
    payload = {}
    for name, path in sorted(selected.items()):
        if path.is_symlink() or not path.is_file():
            raise ValueError('Required regular release file missing: ' + name)
        base = path.name.lower()
        if base in ['.env', '.npmrc', 'env.sh'] or base.startswith('.env.') or path.suffix.lower() in ['.pem', '.key', '.p12', '.pfx'] or any(marker in base for marker in ['credentials', 'service-account', 'service_account']):
            raise ValueError('Credential-like file rejected from release input: ' + name)
        data = path.read_bytes()
        if path.suffix in ['.js', '.mjs', '.json', '.yaml'] and any(marker in data for marker in [b'-----BEGIN PRIVATE KEY-----', b'-----BEGIN RSA PRIVATE KEY-----']):
            raise ValueError('Private-key material rejected from release input.')
        payload[name] = data
    require_tested_tree(root, payload)
    output.mkdir(parents=True, exist_ok=False)
    hashes = {name: digest(data) for name, data in payload.items()}
    manifest = json.dumps(hashes, sort_keys=True, separators=(',', ':')).encode()
    for name, data in {**payload, 'SOURCE_MANIFEST.json': manifest}.items():
        destination = output / name
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_bytes(data)
    archive = Path(str(output) + '.tar.gz')
    with archive.open('xb') as raw:
        with gzip.GzipFile(filename='', fileobj=raw, mode='wb', mtime=0) as gz:
            with tarfile.open(fileobj=gz, mode='w') as tar:
                for path in sorted(output.rglob('*')):
                    if not path.is_file():
                        continue
                    info = tar.gettarinfo(str(path), arcname=str(path.relative_to(output)))
                    info.uid = info.gid = info.mtime = 0
                    info.uname = info.gname = ''
                    info.mode = 0o644
                    with path.open('rb') as file:
                        tar.addfile(info, file)
    return {'createdAt': datetime.datetime.now(datetime.timezone.utc).isoformat(), 'head': head,
            'sourceManifestSha256': digest(manifest), 'archiveSha256': digest(archive.read_bytes()),
            'files': hashes, 'snapshotPath': str(output), 'archivePath': str(archive),
            'buildPerformed': False, 'uploaded': False,
            'scope': 'Explicit runtime sources and approved samples; excludes docs/tools/test/env/keys/.git. Uncommitted source is identified by the complete manifest, never HEAD alone.'}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output-dir', required=True)
    parser.add_argument('--evidence', required=True)
    args = parser.parse_args()
    evidence = Path(args.evidence)
    if evidence.exists():
        raise ValueError('Evidence file already exists; refusing overwrite.')
    root = Path.cwd()
    head = subprocess.check_output(['git', 'rev-parse', 'HEAD'], text=True).strip()
    result = prepare_snapshot(root, args.output_dir, head)
    result['gitStatusShort'] = subprocess.check_output(['git', 'status', '--short'], text=True).splitlines()
    result['dependencyLockSha256'] = result['files']['package-lock.json']
    evidence.write_text(json.dumps(result, indent=2) + '\n')
    print(json.dumps({key: result[key] for key in ['sourceManifestSha256', 'archiveSha256', 'buildPerformed', 'uploaded']}))

if __name__ == '__main__':
    main()
