import assert from 'node:assert/strict';
import test from 'node:test';

await import('../js/dex-utils.js');

const dex = globalThis.DogeWalletDex;

test('divisible integer-looking amounts are scaled to protocol units', function(){
    assert.equal(dex.toProtocolQuantity('1', true), 100000000);
    assert.equal(dex.toProtocolQuantity('1.5', true), 150000000);
    assert.equal(dex.toProtocolQuantity('2', false), 2);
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
