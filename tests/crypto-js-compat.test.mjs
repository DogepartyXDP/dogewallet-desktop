import assert from 'node:assert/strict';
import { createDecipheriv, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import CryptoJS from 'crypto-js';

const fixtures = JSON.parse(
    await readFile(new URL('./crypto-js-compat.fixtures.json', import.meta.url), 'utf8')
);

function decryptWithLegacyEvpKdf(ciphertext, passphrase) {
    const input = Buffer.from(ciphertext, 'base64');
    assert.equal(input.subarray(0, 8).toString('ascii'), 'Salted__');

    const salt = input.subarray(8, 16);
    const password = Buffer.from(passphrase, 'utf8');
    const derived = [];
    let previous = Buffer.alloc(0);
    let length = 0;

    while (length < 48) {
        previous = createHash('md5')
            .update(Buffer.concat([previous, password, salt]))
            .digest();
        derived.push(previous);
        length += previous.length;
    }

    const keyAndIv = Buffer.concat(derived);
    const decipher = createDecipheriv(
        'aes-256-cbc',
        keyAndIv.subarray(0, 32),
        keyAndIv.subarray(32, 48)
    );

    return Buffer.concat([
        decipher.update(input.subarray(16)),
        decipher.final()
    ]).toString('utf8');
}

for (const fixture of fixtures.cases) {
    test(`${fixture.name}: 3.1.9-1 ciphertext decrypts under 4.2.0`, () => {
        const plaintext = CryptoJS.AES.decrypt(
            fixture.oldCiphertext,
            fixtures.passphrase
        ).toString(CryptoJS.enc.Utf8);

        assert.equal(plaintext, fixture.plaintext);
        assert.equal(fixture.currentDecryptsOld, fixture.plaintext);
    });

    test(`${fixture.name}: 4.2.0 ciphertext decrypts under 3.1.9-1`, () => {
        const ciphertext = CryptoJS.AES.encrypt(
            fixture.plaintext,
            fixtures.passphrase
        ).toString();

        assert.equal(fixture.oldDecryptsCurrent, fixture.plaintext);
        assert.equal(
            decryptWithLegacyEvpKdf(ciphertext, fixtures.passphrase),
            fixture.plaintext
        );
        assert.equal(
            decryptWithLegacyEvpKdf(fixture.currentCiphertext, fixtures.passphrase),
            fixture.plaintext
        );
    });
}
