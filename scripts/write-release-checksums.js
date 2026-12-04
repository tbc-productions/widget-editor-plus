const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const CHECKSUM_FILE = 'SHA256SUMS';

/**
 * Writes SHA256SUMS for every release file in a directory, in the format `sha256sum -c` reads.
 * @param {string} directory Release directory.
 * @returns {string} Path of the checksum file.
 */
function writeReleaseChecksums(directory) {
    const lines = fs
        .readdirSync(directory)
        .filter((name) => name !== CHECKSUM_FILE && fs.statSync(path.join(directory, name)).isFile())
        .sort()
        .map((name) => {
            const hash = crypto
                .createHash('sha256')
                .update(fs.readFileSync(path.join(directory, name)))
                .digest('hex');
            return `${hash}  ${name}\n`;
        });
    if (!lines.length) throw new Error(`No release files found in ${directory}`);
    const checksumPath = path.join(directory, CHECKSUM_FILE);
    fs.writeFileSync(checksumPath, lines.join(''));
    return checksumPath;
}

if (require.main === module) {
    const checksumPath = writeReleaseChecksums(path.resolve(process.argv[2] || 'target'));
    console.log(`Wrote ${path.relative(process.cwd(), checksumPath)}`);
}

module.exports = { CHECKSUM_FILE, writeReleaseChecksums };
