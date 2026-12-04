const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { CHECKSUM_FILE, writeReleaseChecksums } = require('../../scripts/write-release-checksums.js');

function releaseDir(t, files) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'widget-release-checksums-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), content);
    return dir;
}

test('SHA256SUMS lists every release file in sorted order and passes a checksum tool', t => {
    const dir = releaseDir(t, { 'widget_editor_plus_1_0_0.zip': 'zip', 'sys_remote_update_set_widget_editor_plus_1_0_0.xml': '<xml/>' });
    fs.mkdirSync(path.join(dir, 'nested'));
    fs.writeFileSync(path.join(dir, CHECKSUM_FILE), 'stale');
    const file = writeReleaseChecksums(dir);
    assert.equal(file, path.join(dir, 'SHA256SUMS'));
    assert.equal(fs.readFileSync(file, 'utf8'), [
        '6eb820e0f9762c611c2a77189f686afeca64dfb212e023017e0346e7ab826c39  sys_remote_update_set_widget_editor_plus_1_0_0.xml\n',
        '4a70fe9aa6436e02c2dea340fbd1e352e4ef2d8ce6ca52ad25d4b95471fc8bf2  widget_editor_plus_1_0_0.zip\n',
    ].join(''));
    const [tool, args] = spawnSync('sha256sum', ['--version']).status === 0 ? ['sha256sum', ['-c']] : ['shasum', ['-a', '256', '-c']];
    assert.match(execFileSync(tool, [...args, CHECKSUM_FILE], { cwd: dir, encoding: 'utf8' }), /zip: OK/);
});

test('SHA256SUMS refuses an empty release directory', t => {
    assert.throws(() => writeReleaseChecksums(releaseDir(t, {})), /No release files found/);
});

test('packing writes SHA256SUMS after the update set XML', () => {
    const pack = JSON.parse(fs.readFileSync('package.json', 'utf8')).scripts.pack;
    assert.match(pack, /generate-update-set-xml\.js && node scripts\/write-release-checksums\.js$/);
});
