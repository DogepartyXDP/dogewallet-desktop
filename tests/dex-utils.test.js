import assert from 'node:assert/strict';
import test from 'node:test';

await import('../js/dex-utils.js');

const dex = globalThis.DogeWalletDex;

test('divisible integer-looking amounts are scaled to protocol units', function(){
    assert.equal(dex.toProtocolQuantity('1', true), 100000000);
    assert.equal(dex.toProtocolQuantity('1.5', true), 150000000);
    assert.equal(dex.toProtocolQuantity('2', false), 2);
});

test('protocol quantities reject values beyond exact integer precision', function(){
    assert.equal(dex.toProtocolQuantity('90071992.54740991', true), Number.MAX_SAFE_INTEGER);
    assert.equal(Number.isNaN(dex.toProtocolQuantity('90071992.54740992', true)), true);
    assert.equal(Number.isNaN(dex.toProtocolQuantity('9007199254740992', false)), true);
});

test('asset divisibility is cached under requested and canonical names', function(){
    const cache = {};
    assert.equal(dex.cacheAssetDivisibility(cache, 'PARENT.CHILD', {
        asset: 'A123456789',
        asset_longname: 'PARENT.CHILD',
        divisible: false
    }), true);
    assert.equal(cache['PARENT.CHILD'], false);
    assert.equal(cache.A123456789, false);
});

test('market formats wait for both assets and preserve indivisible units', function(){
    assert.equal(dex.getMarketFormats('RAREPEPE/DOGE', { DOGE: true }), null);
    assert.deepEqual(dex.getMarketFormats('RAREPEPE/DOGE', {
        RAREPEPE: false,
        DOGE: true
    }), {
        amount: '0,0',
        total: '0,0.00000000',
        price: '0,0.00000000'
    });
});

test('a DOGEpay order match can only be claimed once and completion is idempotent', function(){
    const inFlight = {};
    const match = { tx0_hash: 'aaa', tx1_hash: 'bbb' };
    assert.equal(dex.claimDogepay(inFlight, 'mainnet', match), true);
    assert.equal(dex.claimDogepay(inFlight, 'mainnet', match), false);
    assert.equal(dex.claimDogepay(inFlight, 'mainnet', { tx0_hash: 'bbb', tx1_hash: 'aaa' }), false);
    assert.equal(dex.completeDogepay(inFlight, 'mainnet', match), true);
    assert.equal(dex.completeDogepay(inFlight, 'mainnet', match), false);
    assert.equal(dex.claimDogepay(inFlight, 'mainnet', match), true);
});
