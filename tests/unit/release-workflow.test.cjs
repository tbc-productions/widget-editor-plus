const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const workflow = fs.readFileSync('.github/workflows/release.yaml', 'utf8');
const publishingStep = workflow.split('      - name: Create or Update Release\n')[1];
const script = publishingStep.split('        run: |\n')[1]
    .split('\n').map(line => line.startsWith('          ') ? line.slice(10) : line).join('\n');
const notes = '## Widget Editor+\n- Improve formatting.\n\n## General\n- Update tooling.\n';
const keyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'widget-release-keys-'));
process.on('exit', () => fs.rmSync(keyDir, { recursive: true, force: true }));
const signingKey = name => {
    const file = path.join(keyDir, name);
    if (!fs.existsSync(file)) execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', name, '-f', file]);
    return { file, publicKey: fs.readFileSync(file + '.pub', 'utf8').trim() };
};

function runPublisher(t, platform, existing, options = {}) {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'widget-release-test-'));
    t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
    const env = {
        ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
        GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid',
        GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid',
        TAG_NAME: 'v1.2.3', REPO: 'example/widget-editor-plus', TOKEN: 'test-token',
        GH_TOKEN: 'test-token', SERVER_URL: platform === 'github' ? 'https://github.com' : 'https://git.example.invalid',
        GITEA_SERVER_URL: '', GITHUB_API_URL: 'https://api.github.com',
        EXISTING: String(existing), LOOKUP_STATUS: String(options.lookupStatus || 404),
        LOG_FILE: path.join(cwd, 'requests.jsonl'),
        PATH: `${cwd}:${path.dirname(process.execPath)}:${process.env.PATH}`
    };
    const git = (...args) => execFileSync('git', args, { cwd, env, stdio: 'pipe' });
    git('init');
    git('commit', '--allow-empty', '-m', 'Fixture');
    const trusted = signingKey('trusted');
    if (options.lightweight) git('tag', env.TAG_NAME);
    else {
        fs.writeFileSync(path.join(cwd, 'notes'), notes);
        if (options.unsigned) git('tag', '-a', '--cleanup=verbatim', '-F', 'notes', env.TAG_NAME);
        else {
            const key = options.untrusted ? signingKey('untrusted') : trusted;
            git('-c', 'gpg.format=ssh', '-c', `user.signingkey=${key.file}`, 'tag', '-s', '--cleanup=verbatim', '-F', 'notes', env.TAG_NAME);
        }
    }
    if (!options.noAllowedSigners) {
        fs.mkdirSync(path.join(cwd, '.github'));
        fs.writeFileSync(path.join(cwd, '.github', 'allowed_signers'), `release@example.invalid namespaces="git" ${trusted.publicKey}\n`);
    }
    const remote = path.join(cwd, 'remote.git');
    git('clone', '--bare', cwd, remote);
    git('remote', 'add', 'origin', remote);
    if (options.checkoutReplacedTag) git('update-ref', `refs/tags/${env.TAG_NAME}`, git('rev-parse', 'HEAD').toString().trim());
    fs.mkdirSync(path.join(cwd, 'target'));
    fs.writeFileSync(path.join(cwd, 'target', 'application.zip'), 'zip');
    fs.writeFileSync(path.join(cwd, 'target', 'update-set.xml'), 'xml');
    fs.writeFileSync(path.join(cwd, 'gh'), `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
const i = args.indexOf('--notes-file');
fs.appendFileSync(process.env.LOG_FILE, JSON.stringify({ args, notes: i < 0 ? null : fs.readFileSync(args[i + 1], 'utf8') }) + '\\n');
if (args.includes('--notes-from-tag')) process.exit(2);
if (args[1] === 'view' && process.env.EXISTING !== 'true') process.exit(1);
`, { mode: 0o755 });
    const preload = path.join(cwd, 'fetch.cjs');
    fs.writeFileSync(preload, `
const fs = require('node:fs');
global.fetch = async (url, options = {}) => {
    const method = options.method || 'GET';
    fs.appendFileSync(process.env.LOG_FILE, JSON.stringify({ url, method, body: typeof options.body === 'string' ? JSON.parse(options.body) : null }) + '\\n');
    if (url.includes('/releases/tags/')) return process.env.EXISTING === 'true'
        ? Response.json({ id: 7 }) : new Response('', { status: Number(process.env.LOOKUP_STATUS) });
    if (method === 'POST' && url.endsWith('/releases')) return Response.json({ id: 7 });
    if (method === 'GET' && url.endsWith('/assets')) return Response.json([]);
    return Response.json({});
};
`);
    env.NODE_OPTIONS = `--require=${preload}`;
    const result = spawnSync('sh', ['-c', script], { cwd, env, encoding: 'utf8' });
    const requests = fs.existsSync(env.LOG_FILE)
        ? fs.readFileSync(env.LOG_FILE, 'utf8').trim().split('\n').map(JSON.parse) : [];
    return { result, requests };
}

for (const existing of [false, true]) {
    test(`GitHub release ${existing ? 'update' : 'creation'} uses exact tag notes and explicit repository`, t => {
        const { result, requests } = runPublisher(t, 'github', existing);
        assert.equal(result.status, 0, result.stderr);
        for (const request of requests) {
            assert.ok(request.args.includes('--repo'));
            assert.ok(request.args.includes('example/widget-editor-plus'));
        }
        const publishing = requests.find(r => r.args[1] === (existing ? 'edit' : 'create'));
        assert.equal(publishing.notes, notes);
        if (existing) assert.ok(requests.some(r => r.args[1] === 'upload' && r.args.includes('--clobber')));
        else assert.ok(publishing.args.includes('--verify-tag'));
    });
    test(`Gitea release ${existing ? 'update' : 'creation'} uses exact tag notes and uploads both assets`, t => {
        const { result, requests } = runPublisher(t, 'gitea', existing);
        assert.equal(result.status, 0, result.stderr);
        const publishing = requests.find(r => r.method === (existing ? 'PATCH' : 'POST') && r.body);
        assert.equal(publishing.body.body, notes);
        assert.equal(requests.filter(r => r.method === 'POST' && r.url.includes('/assets?')).length, 2);
    });
}

test('Publishing rejects lightweight tags before contacting a release service', t => {
    const { result, requests } = runPublisher(t, 'github', false, { lightweight: true });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /annotated tag/);
    assert.deepEqual(requests, []);
});

test('signed tag notes exclude the signature block', t => {
    const { result, requests } = runPublisher(t, 'gitea', false);
    assert.equal(result.status, 0, result.stderr);
    const published = requests.find(r => r.method === 'POST' && r.body).body.body;
    assert.equal(published, notes);
    assert.doesNotMatch(published, /SIGNATURE/);
});

for (const [name, options, message] of [
    ['unsigned tags', { unsigned: true }, /not signed by a key in \.github\/allowed_signers/],
    ['tags signed by an untrusted key', { untrusted: true }, /not signed by a key in \.github\/allowed_signers/],
    ['releases without an allowed signers file', { noAllowedSigners: true }, /allowed_signers is missing/],
]) {
    for (const platform of ['github', 'gitea']) {
        test(`Publishing rejects ${name} on ${platform} before contacting a release service`, t => {
            const { result, requests } = runPublisher(t, platform, false, options);
            assert.notEqual(result.status, 0);
            assert.match(result.stderr, message);
            assert.deepEqual(requests, []);
        });
    }
}

test('Both release workflows can verify SSH signatures', () => {
    const install = /- name: Install signature verification tools\n\s+run: command -v ssh-keygen >\/dev\/null \|\| \(apt-get update && apt-get install -y --no-install-recommends openssh-client\)/;
    assert.match(workflow, install);
    assert.ok(workflow.indexOf('Install signature verification tools') < workflow.indexOf('Create or Update Release'));
    const checks = fs.readFileSync('.github/workflows/checks.yaml', 'utf8');
    assert.match(checks, install);
    assert.ok(checks.indexOf('Install signature verification tools') < checks.indexOf('Run unit tests'), 'unit tests sign fixture tags');
});

test('Gitea lookup errors do not create a replacement release', t => {
    const { result, requests } = runPublisher(t, 'gitea', false, { lookupStatus: 403 });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Failed to find release: 403/);
    assert.equal(requests.length, 1);
});

test('Publishing restores an annotated tag replaced with the event commit during checkout', t => {
    const { result, requests } = runPublisher(t, 'github', false, { checkoutReplacedTag: true });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(requests.find(r => r.args[1] === 'create').notes, notes);
});
