import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const mainSource = await readFile(new URL('../js/dogewallet-desktop.js', import.meta.url), 'utf8');
const amountSource = await readFile(new URL('../html/fields/amount-doge.html', import.meta.url), 'utf8');
const sendSource = await readFile(new URL('../html/send.html', import.meta.url), 'utf8');
const historySource = await readFile(new URL('../html/history/send.html', import.meta.url), 'utf8');
const issuanceSource = await readFile(new URL('../html/issuance/token.html', import.meta.url), 'utf8');
const tokenSelectSource = await readFile(new URL('../html/fields/token-name-select.html', import.meta.url), 'utf8');
const indexSource = await readFile(new URL('../index.html', import.meta.url), 'utf8');

async function readHtmlSources(directory){
    const sources = [];
    for(const entry of await readdir(directory, { withFileTypes: true })){
        const url = new URL(entry.name + (entry.isDirectory() ? '/' : ''), directory);
        if(entry.isDirectory())
            sources.push(...await readHtmlSources(url));
        else if(entry.name.endsWith('.html'))
            sources.push(await readFile(url, 'utf8'));
    }
    return sources;
}

const tooltipSources = [indexSource, mainSource, ...await readHtmlSources(new URL('../html/', import.meta.url))];

function loadFunction(source, name){
    const start = source.indexOf('function ' + name + '(');
    assert.notEqual(start, -1, name + ' must exist');
    const bodyStart = source.indexOf('{', start);
    let depth = 0;
    for(let i=bodyStart; i<source.length; i++){
        if(source[i]=='{') depth++;
        if(source[i]=='}'){
            depth--;
            if(depth==0)
                return vm.runInNewContext('(' + source.slice(start, i + 1) + ')');
        }
    }
    assert.fail(name + ' must have a complete function body');
}

test('sub-cent DOGE fiat values retain useful precision', function(){
    const formatDOGEFiatValue = loadFunction(amountSource, 'formatDOGEFiatValue');
    assert.equal(formatDOGEFiatValue(0.007), '0.00700000');
    assert.equal(formatDOGEFiatValue(1.5), '1.50');
});

test('fitted row count rejects missing heights and enforces a usable minimum', function(){
    const getFittedRowCount = loadFunction(mainSource, 'getFittedRowCount');
    assert.equal(getFittedRowCount(undefined, 110, 31), null);
    assert.equal(getFittedRowCount(120, 110, 31), 5);
    assert.equal(getFittedRowCount(420, 110, 31), 10);
});

test('indexed address records must match the address derived from the active seed', function(){
    const isIndexedAddressMatch = loadFunction(mainSource, 'isIndexedAddressMatch');
    assert.equal(isIndexedAddressMatch({ type: 1, address: 'Dold' }, 'Dnew', 'doge1new'), false);
    assert.equal(isIndexedAddressMatch({ type: 1, address: 'Dnew' }, 'Dnew', 'doge1new'), true);
    assert.equal(isIndexedAddressMatch({ type: 7, address: 'doge1new' }, 'Dnew', 'doge1new'), true);
    assert.equal(isIndexedAddressMatch({ type: 2, address: 'Dimported' }, null, null), true);
});

test('Multi Send stays available as in 0.9.34', function(){
    assert.match(sendSource, /id="send-button-multiple"/);
    assert.doesNotMatch(sendSource, /Multi Send is disabled/);
});

test('address copy dialog provides the selector used by its button', function(){
    assert.match(mainSource, /id="viewAddress"/);
    assert.match(mainSource, /\$\('#viewAddress'\)\.text\(\)/);
});

test('DOGE history fallback uses the live SoChain v3 transaction API', function(){
    assert.match(historySource, /sochain\.com\/api\/v3\/transaction/);
    assert.doesNotMatch(historySource, /chain\.so\/api\/v2/);
});

test('asset balances keep DOGE first and XDP second', function(){
    const orderAssetBalances = loadFunction(mainSource, 'orderAssetBalances');
    const balances = [
        { asset: 'ZETA' },
        { asset: 'XDP' },
        { asset: 'DOGE' },
        { asset: 'ALPHA' }
    ];
    assert.deepEqual(
        Array.from(orderAssetBalances(balances), function(item){ return item.asset; }),
        ['DOGE', 'XDP', 'ZETA', 'ALPHA']
    );
    assert.deepEqual(balances.map(function(item){ return item.asset; }), ['ZETA', 'XDP', 'DOGE', 'ALPHA']);
    assert.match(mainSource, /info\.data = orderAssetBalances\(info\.data\)/);
    assert.match(mainSource, /orderAssetBalances\(info\.data\)\.forEach/);
    assert.match(tokenSelectSource, /orderAssetBalances\(balances\.data\)\.forEach/);
});

test('named assets and subasset parents allow up to 12 characters', function(){
    assert.match(issuanceSource, /vals\.name\.length<4 \|\| vals\.name\.length>12/);
    assert.match(issuanceSource, /parts\[0\]\.length<4 \|\| parts\[0\]\.length>12/);
    assert.match(issuanceSource, /Token name must be between 4 and 12 characters!/);
    assert.match(issuanceSource, /Parent token name must be between 4 and 12 characters!/);
});

test('Bootstrap tooltips never enable HTML rendering', function(){
    for(const source of tooltipSources)
        assert.doesNotMatch(source, /^[^/\n]*\.tooltip\(\{[\s\S]{0,100}?html:\s*true/m);
});
