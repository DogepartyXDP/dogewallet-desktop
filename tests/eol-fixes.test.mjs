import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const mainSource = await readFile(new URL('../js/dogewallet-desktop.js', import.meta.url), 'utf8');
const amountSource = await readFile(new URL('../html/fields/amount-doge.html', import.meta.url), 'utf8');
const sendSource = await readFile(new URL('../html/send.html', import.meta.url), 'utf8');
const historySource = await readFile(new URL('../html/history/send.html', import.meta.url), 'utf8');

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

test('unsafe Multi Send UI and generation path are disabled', function(){
    assert.doesNotMatch(sendSource, /id="send-button-multiple"/);
    assert.match(sendSource, /Multi Send is disabled/);
});

test('address copy dialog provides the selector used by its button', function(){
    assert.match(mainSource, /id="viewAddress"/);
    assert.match(mainSource, /\$\('#viewAddress'\)\.text\(\)/);
});

test('DOGE history fallback uses the live SoChain v3 transaction API', function(){
    assert.match(historySource, /sochain\.com\/api\/v3\/transaction/);
    assert.doesNotMatch(historySource, /chain\.so\/api\/v2/);
});
