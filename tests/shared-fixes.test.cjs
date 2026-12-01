const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');

function loadFunction(file, name, sandbox = {}){
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    const start = source.indexOf('function ' + name + '(');
    assert.notEqual(start, -1, name + ' must exist in ' + file);
    const openingBrace = source.indexOf('{', start);
    let depth = 0;
    let end = openingBrace;
    for(; end < source.length; end++){
        if(source[end] === '{') depth++;
        if(source[end] === '}') depth--;
        if(depth === 0) break;
    }
    vm.runInNewContext(source.slice(start, end + 1), sandbox);
    return sandbox[name];
}

test('network cache refresh rejects malformed and future timestamps', function(){
    const shouldRefresh = loadFunction('js/dogewallet-desktop.js', 'shouldRefreshNetworkInfo');
    const now = 2_000_000;
    assert.equal(shouldRefresh('not-a-number', now), true);
    assert.equal(shouldRefresh('-1', now), true);
    assert.equal(shouldRefresh(String(now + 1), now), true);
    assert.equal(shouldRefresh(String(now - 299_999), now), false);
    assert.equal(shouldRefresh(String(now - 300_000), now), true);
});

test('URI actions serialize dialogs and retain only the newest pending event', function(){
    const handled = [];
    const sandbox = {
        DW: { URI_DIALOG_ACTIVE: false, URI_PENDING: null },
        processURIData: function(data){ handled.push(data); },
        setTimeout: function(callback){ callback(); }
    };
    const begin = loadFunction('js/dogewallet-desktop.js', 'beginURIAction', sandbox);
    const finish = loadFunction('js/dogewallet-desktop.js', 'finishURIAction', sandbox);
    assert.equal(begin('first'), true);
    assert.equal(begin('second'), false);
    assert.equal(begin('third'), false);
    assert.equal(sandbox.DW.URI_PENDING, 'third');
    finish();
    assert.deepEqual(handled, ['third']);
    assert.equal(sandbox.DW.URI_PENDING, null);
    assert.equal(begin('fourth'), true);
});

test('decoder completes with an error when the proxy response is invalid', function(){
    const sandbox = {
        console: { log: function(){} },
        clearTimeout,
        setTimeout,
        $: {
            ajax: function(options){
                assert.equal(options.timeout, 15000);
                options.complete({ responseJSON: {} }, 'success');
            }
        },
        decodeXCPTransaction: function(){ assert.fail('XCP decoding must not run without a decoded Dogecoin transaction'); },
        decodeBTNSTransaction: function(){}
    };
    vm.runInNewContext(fs.readFileSync(path.join(root, 'js/BTNS-Decoder/transaction.js'), 'utf8'), sandbox);
    let result;
    sandbox.decodeTransaction('mainnet', '00', function(tx, error){ result = { tx, error }; });
    assert.equal(result.tx, null);
    assert.match(result.error, /decode/i);
});

test('source lookup completes with an error when a previous transaction is unavailable', function(){
    const sandbox = {
        console: { log: function(){} },
        clearTimeout,
        setTimeout,
        $: { ajax: function(){} }
    };
    vm.runInNewContext(fs.readFileSync(path.join(root, 'js/BTNS-Decoder/transaction.js'), 'utf8'), sandbox);
    sandbox.getRawTransaction = function(network, txid, callback){ callback(null, 'Previous transaction lookup failed.'); };
    let result;
    sandbox.getSourceAddress('mainnet', { txid: 'abc', vout: 0 }, function(address, error){ result = { address, error }; });
    assert.equal(result.address, false);
    assert.match(result.error, /previous transaction/i);
});

test('broadcast errors surface common server fields and HTTP status', function(){
    const getCpErrorMessage = loadFunction('js/dogewallet-desktop.js', 'getCpErrorMessage');
    assert.equal(getCpErrorMessage({
        status: 400,
        statusText: 'Bad Request',
        responseJSON: { message: 'Transaction rejected by node' }
    }, 'Broadcast failed'), 'Transaction rejected by node (HTTP 400 Bad Request)');
    assert.equal(getCpErrorMessage({ responseJSON: { errors: [{ error: 'Missing inputs' }] } }, 'Broadcast failed'), 'Missing inputs');
    assert.equal(getCpErrorMessage({ responseJSON: { error: { data: { message: 'Dust output' } } } }, 'Broadcast failed'), 'Dust output');
    assert.equal(getCpErrorMessage({ responseText: 'Node is warming up' }, 'Broadcast failed'), 'Node is warming up');
});

test('broadcast errors do not expose raw transaction hex', function(){
    const getCpErrorMessage = loadFunction('js/dogewallet-desktop.js', 'getCpErrorMessage');
    const rawTransaction = '00'.repeat(300);
    assert.equal(getCpErrorMessage({ status: 500, responseText: rawTransaction }, 'Broadcast failed'), 'Broadcast failed (HTTP 500)');
});

test('dispenser selection prefills close hash and legacy oracle entry is absent', function(){
    const index = fs.readFileSync(path.join(root, 'html/dispensers/index.html'), 'utf8');
    const close = fs.readFileSync(path.join(root, 'html/dispensers/close.html'), 'utf8');
    const dispenser = fs.readFileSync(path.join(root, 'html/dispensers/dispenser.html'), 'utf8');
    assert.match(index, /tx_hash: data\[6\]/);
    assert.match(close, /trigger\('change'\)/);
    assert.doesNotMatch(dispenser, /oracle-select-field|getOracleAddress|fiat-amount-field/);
});
