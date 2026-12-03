'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');

// List every file under a directory, relative to the repo root
function walk(dir) {
    return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
        const relative = path.join(dir, entry.name);
        return entry.isDirectory() ? walk(relative) : [relative];
    });
}

test('every images/icons reference matches a file name exactly (Linux file names are case-sensitive)', () => {
    const present = new Set(fs.readdirSync(path.join(root, 'images/icons')));
    const sources = ['index.html', ...walk('html'), ...walk('js').filter((file) => !file.includes('/lib/'))]
        .filter((file) => /\.(html|js)$/.test(file));
    const missing = [];
    for (const file of sources) {
        const text = fs.readFileSync(path.join(root, file), 'utf8');
        for (const match of text.matchAll(/images\/icons\/([A-Za-z0-9_.-]+\.png)/g)) {
            if (!present.has(match[1]))
                missing.push(`${file}: ${match[1]}`);
        }
    }
    assert.deepEqual(missing, []);
});
