const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const originalRoot = fs.mkdtempSync(path.join(root, 'tmp', 'release-fixes-'));

function materializeHeadFile(file){
    const destination = path.join(originalRoot, file);
    if(fs.existsSync(destination))
        return destination;
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, execFileSync('git', ['show', 'HEAD:' + file], { cwd: root }));
    return destination;
}

function readCurrent(file){
    return fs.readFileSync(path.join(root, file), 'utf8');
}

function readOriginal(file){
    return fs.readFileSync(materializeHeadFile(file), 'utf8');
}

function loadFunction(source, name, sandbox){
    const start = source.indexOf('function ' + name + '(');
    assert.notEqual(start, -1, name + ' must exist');
    const openingBrace = source.indexOf('{', start);
    let depth = 0;
    for(let index = openingBrace; index < source.length; index++){
        if(source[index] === '{') depth++;
        if(source[index] === '}'){
            depth--;
            if(depth === 0){
                vm.runInNewContext(source.slice(start, index + 1), sandbox);
                return sandbox[name];
            }
        }
    }
    assert.fail(name + ' must have a complete function body');
}

function loadDex(source){
    const sandbox = {};
    vm.runInNewContext(source, sandbox);
    return sandbox.DogeWalletDex;
}

function loadTransactionHelpers(source){
    const sandbox = { module: { exports: {} } };
    vm.runInNewContext(source, sandbox);
    return sandbox.module.exports;
}

function runMultiSend(source, helpers, quantity){
    const result = { calls: [], messages: [], invalid: false };
    const sandbox = {
        DW: {
            WALLET_NETWORK: 1,
            MPMA_ASSET_INFO: { TOKEN: { divisible: true } }
        },
        DogeWalletTransactionHelpers: helpers,
        array2Object: function(){
            return { type: 'multiple', source: 'source', amount: '0', 'fee-amount': '1' };
        },
        getSatoshis: function(){ return 1; },
        dialogMessage: function(title, message){ result.messages.push(message); },
        $: function(selector){
            if(selector==='#send-form')
                return { serializeArray: function(){ return []; } };
            if(selector==='#send-list'){
                return {
                    val: function(){ return 'destination, TOKEN, ' + quantity; },
                    closest: function(){
                        return { addClass: function(){ result.invalid = true; } };
                    }
                };
            }
            throw new Error('Unexpected selector: ' + selector);
        },
        createMultiSend: function(network, sourceAddress, destinations, memos, memoIsHex, assets, quantities){
            result.calls.push({ network, sourceAddress, destinations, memos, memoIsHex, assets, quantities });
        },
        cpMultiSend: function(){ assert.fail('broadcast is not expected'); }
    };
    const generateTransaction = loadFunction(source, 'generateTransaction', sandbox);
    generateTransaction(function(){}, false);
    return result;
}

test('MPMA compose sends safe JSON integers and rejects unsafe quantities', function(){
    const originalHelpers = loadTransactionHelpers(readOriginal('js/transaction-helpers.js'));
    const currentHelpers = loadTransactionHelpers(readCurrent('js/transaction-helpers.js'));
    const originalSend = readOriginal('html/send.html');
    const currentSend = readCurrent('html/send.html');

    assert.equal(originalHelpers.mpmaQuantityToSafeInteger, undefined);
    assert.equal(currentHelpers.mpmaQuantityToSafeInteger('1', true), 100000000);
    assert.throws(function(){
        currentHelpers.mpmaQuantityToSafeInteger('90071992.54740992', true);
    }, /too large/i);

    const originalSafe = runMultiSend(originalSend, originalHelpers, '1');
    assert.equal(typeof originalSafe.calls[0].quantities[0], 'string');
    const currentSafe = runMultiSend(currentSend, currentHelpers, '1');
    assert.equal(typeof currentSafe.calls[0].quantities[0], 'number');
    assert.equal(currentSafe.calls[0].quantities[0], 100000000);

    const originalUnsafe = runMultiSend(originalSend, originalHelpers, '90071992.54740992');
    assert.equal(originalUnsafe.calls.length, 1);
    const currentUnsafe = runMultiSend(currentSend, currentHelpers, '90071992.54740992');
    assert.equal(currentUnsafe.calls.length, 0);
    assert.equal(currentUnsafe.invalid, true);
    assert.match(currentUnsafe.messages[0], /quantity.*too large/i);
});

test('DEX conversion and market validation reject inexact protocol quantities', function(){
    const originalDex = loadDex(readOriginal('js/dex-utils.js'));
    const currentDex = loadDex(readCurrent('js/dex-utils.js'));
    const inexact = '90071992.54740993';

    assert.equal(originalDex.toProtocolQuantity(inexact, true), 9007199254740992);
    assert.equal(Number.isNaN(currentDex.toProtocolQuantity(inexact, true)), true);
    assert.equal(currentDex.toProtocolQuantity('90071992.54740991', true), Number.MAX_SAFE_INTEGER);

    const originalMarket = readOriginal('html/exchange/market.html');
    const currentMarket = readCurrent('html/exchange/market.html');
    assert.match(originalMarket, /!DW\.ASSET_DIVISIBLE\[asset1\].*toProtocolQuantity\(vals\[id \+ '-amount'\], false\)/);
    assert.match(originalMarket, /!DW\.ASSET_DIVISIBLE\[asset2\].*toProtocolQuantity\(vals\[id \+ '-total'\], false\)/);
    assert.doesNotMatch(currentMarket, /!DW\.ASSET_DIVISIBLE\[asset[12]\].*toProtocolQuantity/);
    assert.match(currentMarket, /toProtocolQuantity\(vals\[id \+ '-amount'\], DW\.ASSET_DIVISIBLE\[asset1\]\)/);
    assert.match(currentMarket, /toProtocolQuantity\(vals\[id \+ '-total'\], DW\.ASSET_DIVISIBLE\[asset2\]\)/);
});

function runSecondSend(source, response, count){
    const result = { errors: [], scheduled: [], statuses: [] };
    const sandbox = {
        DW: {},
        updateTransactionStatus: function(status, message){ result.statuses.push({ status, message }); },
        createMultiSend: function(network, sourceAddress, destination, memo, memoIsHex, asset, quantity, fee, txid, callback){
            callback(response);
        },
        signP2SHTransaction: function(){ assert.fail('signing is not expected in an error-path test'); },
        broadcastTransaction: function(){ assert.fail('broadcast is not expected in an error-path test'); },
        cbError: function(object, message){ result.errors.push({ object, message }); },
        setTimeout: function(callback, milliseconds){ result.scheduled.push({ callback, milliseconds }); }
    };
    const cpMultiSecondSend = loadFunction(source, 'cpMultiSecondSend', sandbox);
    cpMultiSecondSend('mainnet', 'source', ['destination'], ['memo'], [false], ['ASSET'], ['1'], 1, 'first-txid', count, function(){});
    result.leakedGlobals = ['cnt', 'max', 'ms'].filter(function(name){
        return Object.prototype.hasOwnProperty.call(sandbox, name);
    });
    return result;
}

test('MPMA second transaction handles null responses, selective retries, and exhaustion', function(){
    const original = readOriginal('js/dogewallet-desktop.js');
    const current = readCurrent('js/dogewallet-desktop.js');

    assert.throws(function(){ runSecondSend(original, null, 1); }, /Cannot read properties of null/);
    assert.throws(function(){ runSecondSend(original, null, 11); }, /o is not defined/);
    assert.throws(function(){ runSecondSend(original, null, undefined); }, /o is not defined/);
    assert.throws(function(){ runSecondSend(original, { error: { message: 'API error' } }, 1); }, /message/);

    const nullResponse = runSecondSend(current, null, 1);
    assert.equal(nullResponse.errors.length, 1);
    assert.match(nullResponse.errors[0].message, /create second transaction/);

    const missingErrorData = runSecondSend(current, { error: { message: 'API error' } }, 1);
    assert.equal(missingErrorData.errors.length, 1);
    assert.equal(missingErrorData.scheduled.length, 0);

    const propagation = runSecondSend(current, {
        error: { data: { message: 'No such mempool or blockchain transaction: first-txid' } }
    }, 1);
    assert.equal(propagation.scheduled.length, 1);
    assert.equal(propagation.scheduled[0].milliseconds, 3000);
    assert.equal(propagation.errors.length, 0);
    assert.deepEqual(propagation.leakedGlobals, []);

    const originalPropagation = runSecondSend(original, {
        error: { data: { message: 'No such mempool or blockchain transaction: first-txid' } }
    }, 1);
    assert.deepEqual(originalPropagation.leakedGlobals, ['cnt', 'max', 'ms']);

    const unrelated = runSecondSend(current, {
        error: { data: { message: 'Insufficient funds' } }
    }, 1);
    assert.equal(unrelated.scheduled.length, 0);
    assert.equal(unrelated.errors.length, 1);

    const exhausted = runSecondSend(current, null, 11);
    assert.equal(exhausted.errors.length, 1);
    assert.match(exhausted.errors[0].message, /first transaction was broadcast/i);
    assert.match(exhausted.errors[0].message, /10 attempts/);

    const defaultCount = runSecondSend(current, null, undefined);
    assert.equal(defaultCount.errors.length, 1);
});

function bitcoreContext(){
    const context = vm.createContext({ console: { log: function(){} } });
    context.global = context;
    return context;
}

function loadBitcoreBundle(context, bundle){
    vm.runInContext(bundle, context);
    return context.require('bitcore-lib');
}

test('reload clears the shared bitcore instance marker before loading the bundle', function(){
    const bundle = readCurrent('js/bitcore-lib.min.js');
    const originalIndex = readOriginal('index.html');
    const currentIndex = readCurrent('index.html');
    const guardPattern = /<script type="text\/javascript">([^<]*global\._bitcore[^<]*)<\/script>\s*<script type="text\/javascript" src="js\/bitcore-lib\.min\.js"><\/script>/;

    assert.doesNotMatch(originalIndex, guardPattern);
    const match = guardPattern.exec(currentIndex);
    assert.ok(match, 'bitcore guard must run immediately before the bundle');

    const unguarded = bitcoreContext();
    loadBitcoreBundle(unguarded, bundle);
    assert.throws(function(){ loadBitcoreBundle(unguarded, bundle); }, /More than one instance of bitcore-lib/);

    const guarded = bitcoreContext();
    loadBitcoreBundle(guarded, bundle);
    vm.runInContext(match[1], guarded);
    assert.doesNotThrow(function(){ loadBitcoreBundle(guarded, bundle); });
});

function runUriSigning(source){
    const result = { keyNetworks: [], signNetworks: [], confirmed: false };
    const sandbox = {
        console: { log: function(){} },
        DW: { WALLET_NETWORK: 2, WALLET_ADDRESS: 'wallet-address', DIALOG_DATA: null },
        DWBitcore: { isValidAddress: function(){ return false; } },
        dialogCheckLocked: function(){ return false; },
        beginURIAction: function(){ return true; },
        finishURIAction: function(){},
        getUrlHostname: function(){ return 'callback'; },
        getPrivateKey: function(network){ result.keyNetworks.push(network); return 'key'; },
        signMessage: function(network){ result.signNetworks.push(network); return 'signature'; },
        dialogConfirmCallback: function(){ result.confirmed = true; },
        dialogMessage: function(){ assert.fail('signing should succeed'); },
        dialogSignMessage: function(){},
        dialogBroadcastMessage: function(){},
        dialogSignTransaction: function(){},
        dialogSend: function(){},
        setTimeout: function(){}
    };
    const processURIData = loadFunction(source, 'processURIData', sandbox);
    processURIData('dogewallet:?action=sign&callback=x&message=hello');
    return result;
}

test('URI callback signing uses the textual wallet network', function(){
    const original = runUriSigning(readOriginal('js/dogewallet-desktop.js'));
    assert.deepEqual(original.keyNetworks, [2]);
    assert.deepEqual(original.signNetworks, [2]);

    const current = runUriSigning(readCurrent('js/dogewallet-desktop.js'));
    assert.deepEqual(current.keyNetworks, ['testnet']);
    assert.deepEqual(current.signNetworks, ['testnet']);
    assert.equal(current.confirmed, true);
});

function runWatchOnlyEstimate(source){
    const result = { fields: {}, signed: 0, feeUpdates: 0, statuses: [], enabled: false };
    const sandbox = {
        DW: {
            WALLET_NETWORK: 1,
            WALLET_ADDRESS: 'watch-address',
            SEND_DESTINATIONS: false,
            TRANSACTION_SIZE_GUARD: { isCurrent: function(){ return true; } },
            ADS_DISABLE: false,
            IGNORE_SUBMIT: true
        },
        beginTransactionSizeUpdate: function(){ return 1; },
        generateTransaction: function(callback){ callback({ result: 'unsigned-transaction' }); },
        getWalletAddressInfo: function(){ return { type: 3 }; },
        signTransaction: function(){ result.signed += 1; throw new Error('private-key derivation attempted'); },
        bitcoinjs: { Transaction: { fromHex: function(){ return { virtualSize: function(){ return 100; } }; } } },
        updateTransactionStatus: function(status){ result.statuses.push(status); },
        updateMinersFee: function(){ result.feeUpdates += 1; },
        $: function(selector){
            if(selector==='#btn-submit'){
                return { removeClass: function(){ result.enabled = true; } };
            }
            return { val: function(value){ result.fields[selector] = value; } };
        }
    };
    const updateTransactionSize = loadFunction(source, 'updateTransactionSize', sandbox);
    updateTransactionSize(5);
    result.adsDisabled = sandbox.DW.ADS_DISABLE;
    result.ignoreSubmit = sandbox.DW.IGNORE_SUBMIT;
    return result;
}

function runWatchOnlyPrivateKey(source){
    const result = { messages: [], shown: 0 };
    const sandbox = {
        DW: { WALLET_ADDRESS: 'watch-address', WALLET_NETWORK: 1 },
        ss: { getItem: function(){ return 'unlocked'; } },
        getWalletAddressInfo: function(){ return { type: 3 }; },
        dialogCheckAddressAccess: function(){ return false; },
        dialogMessage: function(title, message){ result.messages.push({ title, message }); },
        getPrivateKey: function(){ throw new Error('private-key derivation attempted'); },
        $: function(){ return { append: function(){} }; },
        BootstrapDialog: {
            show: function(options){
                result.shown += 1;
                options.message({});
            }
        }
    };
    const dialogViewPrivateKey = loadFunction(source, 'dialogViewPrivateKey', sandbox);
    dialogViewPrivateKey('watch-address');
    return result;
}

test('watch-only fee estimation uses unsigned size and private-key view explains the limitation', function(){
    const original = readOriginal('js/dogewallet-desktop.js');
    const current = readCurrent('js/dogewallet-desktop.js');

    assert.throws(function(){ runWatchOnlyEstimate(original); }, /private-key derivation attempted/);
    const estimate = runWatchOnlyEstimate(current);
    assert.equal(estimate.signed, 0);
    assert.equal(estimate.fields['#tx-size'], 305);
    assert.equal(estimate.fields['#tx-hex'], 'unsigned-transaction');
    assert.equal(estimate.feeUpdates, 1);
    assert.equal(estimate.statuses.at(-1), 'clear');
    assert.equal(estimate.enabled, true);
    assert.equal(estimate.adsDisabled, false);
    assert.equal(estimate.ignoreSubmit, false);

    assert.throws(function(){ runWatchOnlyPrivateKey(original); }, /private-key derivation attempted/);
    const privateKey = runWatchOnlyPrivateKey(current);
    assert.equal(privateKey.shown, 0);
    assert.equal(privateKey.messages.length, 1);
    assert.match(privateKey.messages[0].title, /watch-only/i);
    assert.match(privateKey.messages[0].message, /private key is not stored/i);
});

function decodeClassicSend(source){
    const payload = '444f474550525459' + '00000000' + '0000000000000001' + 'ffffffffffffffff';
    const sandbox = {
        console: { log: function(){} },
        xcp_rc4: function(){ return payload; },
        ascii2hex: function(value){ return Buffer.from(value, 'ascii').toString('hex'); },
        getSourceAddress: function(network, input, callback){ callback('source-address'); },
        hex2address: function(){ return 'destination-address'; },
        hex2ascii: function(){ return ''; },
        hex2subasset: function(){ return ''; },
        numeral: function(){ return { format: function(){ return '0.00000000'; } }; }
    };
    vm.runInNewContext(source, sandbox);
    let decoded;
    sandbox.decodeXCPTransaction('mainnet', {
        vin: [{ txid: 'fixture-txid', vout: 0 }],
        vout: [{ n: 0, value: 0, scriptPubKey: { type: 'nulldata', hex: '6a00', address: 'change-address' } }]
    }, function(result){ decoded = result; });
    return decoded;
}

test('XCP decoder preserves uint64 quantities and large asset identifiers exactly', function(){
    const originalXcp = readOriginal('js/BTNS-Decoder/xcp.js');
    const currentXcp = readCurrent('js/BTNS-Decoder/xcp.js');
    assert.equal(decodeClassicSend(originalXcp).quantity, 18446744073709552000);
    assert.equal(decodeClassicSend(currentXcp).quantity, '18446744073709551615');

    const floatSandbox = {};
    const decodeFloat = loadFunction(currentXcp, 'float64HexToNumber', floatSandbox);
    assert.notEqual(parseInt('3ff8000000000000', 16), 1.5);
    assert.equal(decodeFloat('3ff8000000000000'), 1.5);

    const assetHex = (95428956661682177n - 1n).toString(16).padStart(16, '0');
    const originalTransaction = readOriginal('js/BTNS-Decoder/transaction.js');
    const currentTransaction = readCurrent('js/BTNS-Decoder/transaction.js');
    const originalSandbox = {};
    const currentSandbox = {};
    const originalGetAssetName = loadFunction(originalTransaction, 'getAssetName', originalSandbox);
    const currentGetAssetName = loadFunction(currentTransaction, 'getAssetName', currentSandbox);
    assert.notEqual(originalGetAssetName(assetHex), currentGetAssetName(assetHex));
    assert.doesNotMatch(currentGetAssetName(assetHex), /^(A|max int error)/);
});

test('MPMA asset lookup failure completes validation with a visible error', function(){
    const original = readOriginal('html/fields/send-list.html');
    const current = readCurrent('html/fields/send-list.html');
    for(const source of [original, current]){
        assert.match(source, /getAssetInfo\(asset, function\(info\)[\s\S]*next\(null, info\);[\s\S]*false, function\(\)[\s\S]*next\(null, \{ error: true \}\);/);
        assert.match(source, /info\.error[\s\S]*Unable to determine divisibility/);
        assert.match(source, /if\(errors\.length\)\{[\s\S]*finishInvalid\(\);/);
    }
});

function loadEventHandler(source, marker, sandbox){
    const markerIndex = source.indexOf(marker);
    assert.notEqual(markerIndex, -1, marker + ' must exist');
    const functionIndex = source.indexOf('function(', markerIndex);
    const openingBrace = source.indexOf('{', functionIndex);
    let depth = 0;
    for(let index = openingBrace; index < source.length; index++){
        if(source[index] === '{') depth++;
        if(source[index] === '}'){
            depth--;
            if(depth === 0)
                return vm.runInNewContext('(' + source.slice(functionIndex, index + 1) + ')', sandbox);
        }
    }
    assert.fail(marker + ' handler must have a complete body');
}

function runTokenNameChange(source, type, initialValue){
    const state = { requestedUrl: '', value: initialValue };
    const input = {};
    function jquery(selector){
        if(selector==='#token-type')
            return { val: function(){ return type; } };
        if(selector===input){
            return {
                val: function(value){
                    if(arguments.length)
                        state.value = value;
                    return state.value;
                }
            };
        }
        throw new Error('Unexpected selector: ' + selector);
    }
    jquery.getJSON = function(url){ state.requestedUrl = url; };
    const sandbox = {
        DW: { EXPLORER_API: 'https://explorer.example' },
        $: jquery,
        name: 'last_updated'
    };
    const handler = loadEventHandler(source, "$('#token-name').change(function", sandbox);
    handler.call(input, {});
    return {
        globalName: sandbox.name,
        leakedValue: Object.prototype.hasOwnProperty.call(sandbox, 'val'),
        requestedUrl: state.requestedUrl,
        value: state.value
    };
}

test('numeric token names ignore stale globals and market iteration keeps names local', function(){
    const originalToken = readOriginal('html/issuance/token.html');
    const currentToken = readCurrent('html/issuance/token.html');
    const numericName = 'A1662057062116639700';

    const originalNumeric = runTokenNameChange(originalToken, 'Numeric', numericName);
    assert.equal(originalNumeric.value, 'last_updated');
    assert.equal(originalNumeric.leakedValue, true);

    const currentNumeric = runTokenNameChange(currentToken, 'Numeric', numericName);
    assert.equal(currentNumeric.value, numericName);
    assert.equal(currentNumeric.requestedUrl, 'https://explorer.example/api/asset/' + numericName);
    assert.equal(currentNumeric.leakedValue, false);

    const originalNamed = runTokenNameChange(originalToken, 'Named', 'freshname');
    assert.equal(originalNamed.globalName, 'FRESHNAME');
    const currentNamed = runTokenNameChange(currentToken, 'Named', 'freshname');
    assert.equal(currentNamed.globalName, 'last_updated');

    const originalMain = readOriginal('js/dogewallet-desktop.js');
    const currentMain = readCurrent('js/dogewallet-desktop.js');
    assert.match(originalMain, /for\( name in DW\.EXCHANGE_MARKETS\)/);
    assert.match(currentMain, /for\(var name in DW\.EXCHANGE_MARKETS\)/);
});

function assetLookupHarness(source){
    const requests = [];
    const sandbox = {
        DW: {
            WALLET_NETWORK: 1,
            NETWORK_INFO: { network_info: { mainnet: { block_height: 100 } } },
            ASSET_INFO: {},
            EXPLORER_API: 'https://explorer.invalid'
        },
        $: {
            getJSON: function(url, success){
                const failures = [];
                const request = {
                    url,
                    fail: function(callback){ failures.push(callback); return request; },
                    resolve: function(value){ success(value); },
                    reject: function(value){ failures.forEach(function(callback){ callback(value); }); }
                };
                requests.push(request);
                return request;
            }
        }
    };
    const getAssetInfo = loadFunction(source, 'getAssetInfo', sandbox);
    return { sandbox, requests, getAssetInfo };
}

function amountWithoutEstimate(source, functionName){
    const values = {};
    const sandbox = {
        DW: { ASSET_INFO: {} },
        doge_info: { price_usd: 1 },
        isFinite,
        numeral: function(value){
            return {
                value: function(){ return Number(value); },
                format: function(){ return String(value); }
            };
        },
        $: function(selector){
            return {
                prop: function(){ return false; },
                val: function(value){
                    if(arguments.length) values[selector] = value;
                    return values[selector];
                }
            };
        }
    };
    const fn = loadFunction(source, functionName, sandbox);
    fn('1');
    return values;
}

test('asset lookup failures are evicted, coalesced, and safe for fiat readers', function(){
    const originalJs = readOriginal('js/dogewallet-desktop.js');
    const currentJs = readCurrent('js/dogewallet-desktop.js');
    const original = assetLookupHarness(originalJs);
    let originalErrors = 0;
    original.getAssetInfo('TOKEN', function(){}, false, function(){ originalErrors++; });
    assert.equal(Object.prototype.hasOwnProperty.call(original.sandbox.DW.ASSET_INFO, 'TOKEN'), true);
    original.requests[0].reject({ status: 429 });
    assert.equal(originalErrors, 1);
    assert.equal(Object.prototype.hasOwnProperty.call(original.sandbox.DW.ASSET_INFO, 'TOKEN'), true);

    const current = assetLookupHarness(currentJs);
    let successes = 0;
    let failures = 0;
    current.getAssetInfo('TOKEN', function(){ successes++; }, false, function(){ failures++; });
    current.getAssetInfo('TOKEN', function(){ successes++; }, false, function(){ failures++; });
    assert.equal(current.requests.length, 1);
    assert.equal(Object.prototype.hasOwnProperty.call(current.sandbox.DW.ASSET_INFO, 'TOKEN'), false);
    current.requests[0].reject({ status: 429 });
    assert.equal(failures, 2);
    assert.equal(successes, 0);
    assert.equal(Object.prototype.hasOwnProperty.call(current.sandbox.DW.ASSET_INFO, 'TOKEN'), false);

    current.getAssetInfo('TOKEN', function(){ successes++; }, false, function(){ failures++; });
    assert.equal(current.requests.length, 2);
    current.requests[1].resolve({ asset: 'TOKEN', divisible: true });
    assert.equal(successes, 1);
    assert.equal(current.sandbox.DW.ASSET_INFO.TOKEN.block, 100);

    const originalAmount = readOriginal('html/fields/amount.html');
    const currentAmount = readCurrent('html/fields/amount.html');
    assert.throws(function(){ amountWithoutEstimate(originalAmount, 'updateSendValue'); }, /reading 'doge'/);
    assert.throws(function(){ amountWithoutEstimate(originalAmount, 'updateSendAmount'); }, /reading 'doge'/);
    assert.equal(amountWithoutEstimate(currentAmount, 'updateSendValue')['#amount-value'], '');
    assert.equal(amountWithoutEstimate(currentAmount, 'updateSendAmount')['#amount'], '');

    const originalSelect = readOriginal('html/fields/token-name-select.html');
    const currentSelect = readCurrent('html/fields/token-name-select.html');
    assert.match(originalSelect, /if\(o\.estimated_value\.doge==/);
    assert.doesNotMatch(currentSelect, /if\(o\.estimated_value\.doge==/);
    assert.match(currentSelect, /!o\.estimated_value \|\| typeof o\.estimated_value\.doge === 'undefined'/);
});

function issuanceHarness(source, form){
    const result = { composed: [], lookups: [], messages: [], callbackValues: [] };
    const selector = form==='description' ? '#change-description-form' : '#lock-supply-form';
    const values = form==='description'
        ? { name: 'TOKEN', source: 'source', amount: '0', description: 'new description', 'fee-amount': '0.01' }
        : { name: 'TOKEN', source: 'source', 'fee-amount': '0.01' };
    const sandbox = {
        DW: { WALLET_NETWORK: 1, ASSET_INFO: {} },
        Math,
        array2Object: function(){ return values; },
        getSatoshis: function(){ return 1; },
        escapeHtml: function(value){ return value; },
        dialogMessage: function(title, message){ result.messages.push(message); },
        getAssetInfo: function(asset, success, force, failure){ result.lookups.push({ asset, success, force, failure }); },
        createIssuance: function(){ result.composed.push(Array.from(arguments)); },
        cpIssuance: function(){ result.composed.push(Array.from(arguments)); },
        $: function(value){
            assert.equal(value, selector);
            return { serializeArray: function(){ return []; } };
        }
    };
    const generateTransaction = loadFunction(source, 'generateTransaction', sandbox);
    generateTransaction(function(value){ result.callbackValues.push(value); }, false);
    return result;
}

test('description change and supply lock wait for authoritative divisibility', function(){
    for(const fixture of [
        { file: 'html/issuance/description.html', form: 'description' },
        { file: 'html/issuance/lock.html', form: 'lock' }
    ]){
        const original = issuanceHarness(readOriginal(fixture.file), fixture.form);
        assert.equal(original.lookups.length, 0);
        assert.equal(original.composed.length, 1);
        assert.equal(original.composed[0][4], false);

        const current = issuanceHarness(readCurrent(fixture.file), fixture.form);
        assert.equal(current.composed.length, 0);
        assert.equal(current.lookups.length, 1);
        assert.equal(current.lookups[0].force, true);
        current.lookups[0].success({ divisible: true, description: 'preserved description' });
        assert.equal(current.composed.length, 1);
        assert.equal(current.composed[0][4], true);
        if(fixture.form==='lock'){
            assert.equal(current.composed[0][5].lock, true);
            assert.equal(current.composed[0][5].value, 'preserved description');
        }

        const failed = issuanceHarness(readCurrent(fixture.file), fixture.form);
        failed.lookups[0].failure({ status: 429 });
        assert.equal(failed.composed.length, 0);
        assert.equal(failed.callbackValues[0], false);
        assert.match(failed.messages[0], /Unable to retrieve current token information/);
    }
});

function feeHarness(source, feeInfo, priority='High'){
    const result = { amount: '', statusHtml: '', changes: 0 };
    const sandbox = {
        DW: { NETWORK_INFO: { fee_info: feeInfo }, MINIMUM_TX_FEE: 1000000, MINIMUM_TX_FEE_DEFAULT: 1000000 },
        lastFeePriority: null,
        lastFeeInfo: null,
        minersFeeNotice: '',
        isFinite,
        numeral: function(value){
            if(value===undefined || !Number.isFinite(Number(value)))
                throw new Error('formatNumber received an unavailable value');
            return { format: function(){ return Number(value).toFixed(8); } };
        },
        $: function(selector){
            if(selector==='#fee-priority')
                return { val: function(){ return priority; } };
            if(selector==='#tx-size')
                return { val: function(){ return '500'; } };
            if(selector==='#fee-amount'){
                return {
                    val: function(value){ if(arguments.length) result.amount = value; return result.amount; },
                    change: function(){ result.changes++; }
                };
            }
            if(selector==='#transaction-status'){
                return {
                    removeClass: function(){ return this; },
                    html: function(value){ result.statusHtml = value; return this; }
                };
            }
            throw new Error('Unexpected selector: ' + selector);
        }
    };
    loadFunction(source, 'displayMinersFeeInfo', sandbox);
    const updateMinersFee = loadFunction(source, 'updateMinersFee', sandbox);
    return { result, sandbox, updateMinersFee };
}

test('miner fee calculation retains a usable fallback and displays a notice', function(){
    const originalSource = readOriginal('html/fields/tx-fee.html');
    const currentSource = readCurrent('html/fields/tx-fee.html');
    const original = feeHarness(originalSource, undefined);
    assert.throws(function(){ original.updateMinersFee(); }, /optimal/);

    const current = feeHarness(currentSource, undefined);
    assert.doesNotThrow(function(){ current.updateMinersFee(); });
    assert.equal(current.result.amount, '0.01000000');
    assert.match(current.result.statusHtml, /minimum transaction fee/);

    current.sandbox.DW.NETWORK_INFO.fee_info = { optimal: 2000000, low_priority: 1000000 };
    current.updateMinersFee();
    current.sandbox.DW.NETWORK_INFO.fee_info = undefined;
    current.updateMinersFee();
    assert.equal(current.result.amount, '0.02000000');
    assert.match(current.result.statusHtml, /last known fee rate/);

    const low = feeHarness(currentSource, { optimal: 3000000, low_priority: 1000000 }, 'Low');
    assert.doesNotThrow(function(){ low.updateMinersFee(); });
    assert.equal(low.result.amount, '0.01000000');

    const medium = feeHarness(currentSource, { optimal: 3000000, low_priority: 1000000 }, 'Medium');
    assert.doesNotThrow(function(){ medium.updateMinersFee(); });
    assert.equal(medium.result.amount, '0.02000000');
});

function walletOptionsHarness(source){
    const values = {};
    const chain = {
        removeClass: function(){ return this; },
        addClass: function(){ return this; },
        attr: function(){ return this; },
        val: function(){ return this; },
        text: function(value){ values.lastText = value; return this; },
        empty: function(){ return this; },
        append: function(){ return this; },
        hide: function(){ return this; },
        show: function(){ return this; }
    };
    const sandbox = {
        DW: { WALLET_NETWORK: 1, NETWORK_INFO: { network_info: { mainnet: {} } }, WALLET_ADDRESS: 'address' },
        ss: { getItem: function(){ return null; } },
        ls: { getItem: function(){ return ''; } },
        shouldRefreshNetworkInfo: function(){ return false; },
        getAssetPrice: function(){ return false; },
        getWalletAddressInfo: function(){ return { type: 1 }; },
        canAccessWalletAddress: function(){ return true; },
        document: { createTextNode: function(value){ return value; } },
        isFinite,
        numeral: function(value){
            if(value===undefined)
                throw new Error('formatNumber received undefined');
            return { format: function(){ return String(value); } };
        },
        $: function(selector){
            if(selector==='.footer-current-block'){
                return Object.assign({}, chain, { text: function(value){ values.block = value; return this; } });
            }
            return chain;
        }
    };
    const updateWalletOptions = loadFunction(source, 'updateWalletOptions', sandbox);
    return { updateWalletOptions, values };
}

test('startup and fee formatting avoid undefined numeral inputs', function(){
    const originalWallet = walletOptionsHarness(readOriginal('js/dogewallet-desktop.js'));
    assert.throws(function(){ originalWallet.updateWalletOptions(); }, /formatNumber received undefined/);
    const currentWallet = walletOptionsHarness(readCurrent('js/dogewallet-desktop.js'));
    assert.doesNotThrow(function(){ currentWallet.updateWalletOptions(); });
    assert.equal(currentWallet.values.block, 'Block NA');

    const originalFee = feeHarness(readOriginal('html/fields/tx-fee.html'), {});
    assert.throws(function(){ originalFee.updateMinersFee(); }, /formatNumber received an unavailable value/);
    const currentFee = feeHarness(readCurrent('html/fields/tx-fee.html'), {});
    assert.doesNotThrow(function(){ currentFee.updateMinersFee(); });
});

function inspectWatchOnlyKeys(source){
    const result = { seedReads: 0, wifReads: 0 };
    const sandbox = {
        DW: {
            WALLET_KEYS: {},
            WALLET_ADDRESSES: [{ address: 'watch-address', type: 3, index: null }]
        },
        getWalletAddressInfo: function(){ return { address: 'watch-address', type: 3, index: null }; },
        getWallet: function(){
            result.seedReads += 1;
            throw new Error('watch-only key lookup reached the wallet seed');
        },
        isBech32: function(){ return false; },
        bc: {
            PrivateKey: {
                fromWIF: function(){
                    result.wifReads += 1;
                    throw new Error('watch-only key lookup attempted WIF parsing');
                }
            },
            HDPrivateKey: { fromSeed: function(){ throw new Error('HD derivation attempted'); } },
            Networks: { dogemainnet: {} },
            Address: function(){}
        },
        bj: { networks: { dogemainnet: {} } },
        bitcoinjs: { payments: { p2wpkh: function(){ return {}; } } }
    };
    loadFunction(source, 'getPrivateKey', sandbox);
    loadFunction(source, 'getPublicKey', sandbox);
    try {
        result.privateKey = sandbox.getPrivateKey('mainnet', 'watch-address');
    } catch(error) {
        result.privateError = error;
    }
    try {
        result.publicKey = sandbox.getPublicKey('mainnet', 'watch-address');
    } catch(error) {
        result.publicError = error;
    }
    return result;
}

function composeWatchOnlyMultiSend(source){
    const result = { requests: 0, response: null };
    const sandbox = {
        getPublicKey: function(){ return false; },
        getWalletAddressInfo: function(){ return { type: 3 }; },
        cpRequest: function(network, data, callback){
            result.requests += 1;
            callback({ result: 'unsigned-transaction' });
        }
    };
    const createMultiSend = loadFunction(source, 'createMultiSend', sandbox);
    createMultiSend('mainnet', 'watch-address', ['destination'], [''], [false], ['TOKEN'], [1], 1, null, function(response){
        result.response = response;
    });
    return result;
}

function renderTransactionGenerationError(source, response){
    const result = { statuses: [], disabled: false };
    const sandbox = {
        DW: {
            TRANSACTION_SIZE_GUARD: { isCurrent: function(){ return true; } },
            ADS_DISABLE: false,
            IGNORE_SUBMIT: false
        },
        beginTransactionSizeUpdate: function(){
            sandbox.DW.IGNORE_SUBMIT = true;
            result.disabled = true;
            result.statuses.push({ status: 'pending', message: 'Calculating transaction fees...' });
            return 1;
        },
        generateTransaction: function(callback){ callback(response); },
        updateTransactionStatus: function(status, message){ result.statuses.push({ status, message }); },
        $: function(selector){
            assert.equal(selector, '#btn-submit');
            return { removeClass: function(){ result.disabled = false; } };
        }
    };
    const updateTransactionSize = loadFunction(source, 'updateTransactionSize', sandbox);
    updateTransactionSize();
    result.ignoreSubmit = sandbox.DW.IGNORE_SUBMIT;
    return result;
}

function callMissingKeyConsumers(source){
    const result = { transactionCallbacks: [], p2shCallbacks: [] };
    const sandbox = {
        checkDonate: function(network, sourceAddress, destination, transaction){ return transaction; },
        isHardwareWallet: function(){ return false; },
        getPrivateKey: function(){ return false; },
        signHardwareWalletTransaction: function(){ assert.fail('hardware signing is not expected'); },
        DWPrivateKey: function(){ throw new Error('missing private key reached DWPrivateKey'); },
        bc: {
            Networks: { dogemainnet: {} },
            PrivateKey: { fromWIF: function(){ throw new Error('missing private key reached WIF parsing'); } },
            Message: { MAGIC_BYTES: 'magic' },
            deps: { Buffer: function(){} }
        },
        bj: { networks: { dogemainnet: {} } },
        bitcoinjs: {}
    };
    const signTransaction = loadFunction(source, 'signTransaction', sandbox);
    const signP2SHTransaction = loadFunction(source, 'signP2SHTransaction', sandbox);
    const signMessage = loadFunction(source, 'signMessage', sandbox);
    try {
        signTransaction('mainnet', 'watch-address', 'destination', 'unsigned', function(value){ result.transactionCallbacks.push(value); });
    } catch(error) {
        result.transactionError = error;
    }
    try {
        signP2SHTransaction('mainnet', 'watch-address', ['destination'], 'unsigned', function(value){ result.p2shCallbacks.push(value); });
    } catch(error) {
        result.p2shError = error;
    }
    try {
        result.messageSignature = signMessage('mainnet', 'watch-address', 'message');
    } catch(error) {
        result.messageError = error;
    }
    return result;
}

test('watch-only keys and Multi Send fail safely with a visible status', function(){
    const originalSource = readOriginal('js/dogewallet-desktop.js');
    const currentSource = readCurrent('js/dogewallet-desktop.js');

    const originalKeys = inspectWatchOnlyKeys(originalSource);
    assert.match(originalKeys.privateError.message, /wallet seed/);
    assert.match(originalKeys.publicError.message, /wallet seed/);

    const currentKeys = inspectWatchOnlyKeys(currentSource);
    assert.equal(currentKeys.privateKey, false);
    assert.equal(currentKeys.publicKey, false);
    assert.equal(currentKeys.privateError, undefined);
    assert.equal(currentKeys.publicError, undefined);
    assert.equal(currentKeys.seedReads, 0);
    assert.equal(currentKeys.wifReads, 0);

    const originalConsumers = callMissingKeyConsumers(originalSource);
    assert.match(originalConsumers.transactionError.message, /DWPrivateKey/);
    assert.match(originalConsumers.p2shError.message, /DWPrivateKey/);
    assert.match(originalConsumers.messageError.message, /WIF parsing/);

    const currentConsumers = callMissingKeyConsumers(currentSource);
    assert.deepEqual(currentConsumers.transactionCallbacks, [false]);
    assert.deepEqual(currentConsumers.p2shCallbacks, [false]);
    assert.equal(currentConsumers.messageSignature, false);
    assert.equal(currentConsumers.transactionError, undefined);
    assert.equal(currentConsumers.p2shError, undefined);
    assert.equal(currentConsumers.messageError, undefined);

    const originalMultiSend = composeWatchOnlyMultiSend(originalSource);
    assert.equal(originalMultiSend.requests, 1);
    assert.equal(originalMultiSend.response.result, 'unsigned-transaction');

    const currentMultiSend = composeWatchOnlyMultiSend(currentSource);
    assert.equal(currentMultiSend.requests, 0);
    assert.equal(currentMultiSend.response.error.code, 'missing_source_public_key');
    assert.match(currentMultiSend.response.error.message, /watch-only addresses cannot send/i);

    const originalStatus = renderTransactionGenerationError(originalSource, currentMultiSend.response);
    assert.equal(originalStatus.statuses.at(-1).status, 'clear');

    const currentStatus = renderTransactionGenerationError(currentSource, currentMultiSend.response);
    assert.equal(currentStatus.statuses.at(-1).status, 'error');
    assert.match(currentStatus.statuses.at(-1).message, /watch-only addresses cannot send/i);
    assert.equal(currentStatus.disabled, false);
    assert.equal(currentStatus.ignoreSubmit, false);
});

function exhaustDogeBalanceProviders(source){
    const result = { sources: [], balance: undefined };
    const sandbox = {
        getDOGEBalance: function(address, provider, callback){
            result.sources.push(provider);
            callback(false);
        }
    };
    const updateDOGEBalance = loadFunction(source, 'updateDOGEBalance', sandbox);
    updateDOGEBalance('address', function(balance){ result.balance = balance; });
    return result;
}

test('DOGE balance fallback no longer calls the retired Addrindexrs host', function(){
    const originalSource = readOriginal('js/dogewallet-desktop.js');
    const currentSource = readCurrent('js/dogewallet-desktop.js');

    assert.match(originalSource, /api1\.dogeparty\.net/);
    assert.deepEqual(exhaustDogeBalanceProviders(originalSource).sources, ['blockcypher', 'dogechain', 'addrindexrs']);

    assert.doesNotMatch(currentSource, /api1\.dogeparty\.net/);
    const current = exhaustDogeBalanceProviders(currentSource);
    assert.deepEqual(current.sources, ['blockcypher', 'dogechain']);
    assert.equal(current.balance, 0);
});

function showWatchOnlyPrivateKeyDialog(source){
    const result = { dialogs: [] };
    const sandbox = {
        DW: { WALLET_ADDRESS: 'watch-address', WALLET_NETWORK: 1 },
        ss: { getItem: function(){ return 'unlocked'; } },
        getWalletAddressInfo: function(){ return { type: 3 }; },
        dialogCheckAddressAccess: function(){ return false; },
        escapeHtml: function(value){ return value; },
        BootstrapDialog: {
            show: function(options){ result.dialogs.push(options); }
        }
    };
    loadFunction(source, 'dialogMessage', sandbox);
    const dialogViewPrivateKey = loadFunction(source, 'dialogViewPrivateKey', sandbox);
    dialogViewPrivateKey('watch-address');
    return result.dialogs.at(-1);
}

test('watch-only private-key dialog keeps its explanatory title and message', function(){
    const original = showWatchOnlyPrivateKeyDialog(readOriginal('js/dogewallet-desktop.js'));
    assert.doesNotMatch(original.title, /watch-only/i);

    const current = showWatchOnlyPrivateKeyDialog(readCurrent('js/dogewallet-desktop.js'));
    assert.match(current.title, /watch-only address/i);
    assert.doesNotMatch(current.title, /error/i);
    assert.equal(current.message, 'This is a watch-only address. Its private key is not stored in this wallet.');
});

function strictNumeral(value){
    const numeric = Number(String(value).replace(/,/g, ''));
    return {
        format: function(pattern){
            if(!Number.isFinite(numeric))
                throw new TypeError('numeral cannot format a non-finite value');
            const decimals = pattern.includes('.') ? pattern.length - pattern.indexOf('.') - 1 : 0;
            return numeric.toFixed(decimals);
        },
        value: function(){ return numeric; }
    };
}

function runMissingFeeDisplay(source){
    const state = {
        '#fee-priority': 'High',
        '#tx-size': '',
        '#fee-amount': '',
        '#transaction-status': ''
    };
    const sandbox = {
        DW: { NETWORK_INFO: {}, MINIMUM_TX_FEE: 1000000, MINIMUM_TX_FEE_DEFAULT: 1000000 },
        lastFeePriority: null,
        lastFeeInfo: null,
        minersFeeNotice: '',
        numeral: strictNumeral,
        $: function(selector){
            return {
                val: function(value){
                    if(arguments.length){ state[selector] = value; return this; }
                    return state[selector];
                },
                change: function(){ return this; },
                removeClass: function(){ return this; },
                html: function(value){ state[selector] = value; return this; }
            };
        }
    };
    loadFunction(source, 'displayMinersFeeInfo', sandbox);
    const updateMinersFee = loadFunction(source, 'updateMinersFee', sandbox);
    updateMinersFee();
    return state;
}

function runWatchOnlyEstimateFailure(source){
    const result = { enabled: false, error: null };
    const sandbox = {
        DW: {
            WALLET_NETWORK: 1,
            WALLET_ADDRESS: 'watch-address',
            SEND_DESTINATIONS: false,
            TRANSACTION_SIZE_GUARD: { isCurrent: function(){ return true; } },
            ADS_DISABLE: false,
            IGNORE_SUBMIT: true
        },
        beginTransactionSizeUpdate: function(){ return 1; },
        generateTransaction: function(callback){ callback({ result: 'unsigned-transaction' }); },
        getWalletAddressInfo: function(){ return { type: 3 }; },
        signTransaction: function(){ throw new Error('private-key derivation attempted'); },
        bitcoinjs: { Transaction: { fromHex: function(){ return { virtualSize: function(){ return 100; } }; } } },
        updateTransactionStatus: function(){},
        updateMinersFee: function(){ throw new Error('fee display failed'); },
        $: function(selector){
            if(selector==='#btn-submit')
                return { removeClass: function(){ result.enabled = true; } };
            return { val: function(){} };
        }
    };
    const updateTransactionSize = loadFunction(source, 'updateTransactionSize', sandbox);
    try {
        updateTransactionSize();
    } catch(error){
        result.error = error.message;
    }
    result.adsDisabled = sandbox.DW.ADS_DISABLE;
    result.ignoreSubmit = sandbox.DW.IGNORE_SUBMIT;
    return result;
}

test('missing fee data falls back to the minimum and watch-only submit is restored', function(){
    const originalJs = readOriginal('js/dogewallet-desktop.js');
    const currentJs = readCurrent('js/dogewallet-desktop.js');
    const originalFee = readOriginal('html/fields/tx-fee.html');
    const currentFee = readCurrent('html/fields/tx-fee.html');

    assert.throws(function(){ runMissingFeeDisplay(originalFee); }, { name: 'TypeError' });
    const display = runMissingFeeDisplay(currentFee);
    assert.equal(display['#fee-amount'], '0.01000000');
    assert.match(display['#transaction-status'], /fee data is unavailable/i);
    assert.match(display['#transaction-status'], /minimum.*fee/i);

    const originalFinish = runWatchOnlyEstimateFailure(originalJs);
    assert.equal(originalFinish.error, 'private-key derivation attempted');
    assert.equal(originalFinish.enabled, false);

    const currentFinish = runWatchOnlyEstimateFailure(currentJs);
    assert.equal(currentFinish.error, 'fee display failed');
    assert.equal(currentFinish.enabled, true);
    assert.equal(currentFinish.adsDisabled, false);
    assert.equal(currentFinish.ignoreSubmit, false);
});

function runNetworkRetry(source){
    const result = { calls: 0, failures: [], timers: [] };
    const sandbox = {
        DW: { EXPLORER_API: 'https://explorer.invalid', NETWORK_INFO: {} },
        ls: {
            getItem: function(){ return 0; },
            setItem: function(){}
        },
        $: {
            getJSON: function(url){
                result.calls += 1;
                return {
                    fail: function(callback){ result.failures.push(callback); }
                };
            }
        },
        setTimeout: function(callback, delay){
            result.timers.push({ callback, delay });
            return result.timers.length;
        },
        clearTimeout: function(){},
        updateWalletOptions: function(){}
    };
    loadFunction(source, 'shouldRefreshNetworkInfo', sandbox);
    const updateNetworkInfo = loadFunction(source, 'updateNetworkInfo', sandbox);
    updateNetworkInfo();
    if(result.failures[0])
        result.failures[0]();
    if(result.timers[0])
        result.timers[0].callback();
    result.nextDelay = sandbox.DW.NETWORK_INFO_RETRY_DELAY;
    return result;
}

function each(collection, callback){
    if(Array.isArray(collection)){
        collection.forEach(function(value, index){ callback(index, value); });
    } else if(collection){
        Object.keys(collection).forEach(function(key){ callback(key, collection[key]); });
    }
}

function runOrderReadsWithoutNetwork(source){
    const sandbox = {
        DW: {
            NETWORK_INFO: {},
            DOGEPAY_QUEUE: {
                mainnet: [{ expire_index: 100 }],
                testnet: []
            },
            DOGEPAY_ORDERS: { mainnet: {}, testnet: {} },
            DOGEPAY_MATCHES: { mainnet: {}, testnet: {} },
            DOGEPAY_INFLIGHT: {}
        },
        ls: {
            getItem: function(){ return Date.now(); },
            setItem: function(){}
        },
        ss: { getItem: function(){ return null; } },
        $: { each },
        getExplorerAPI: function(){ return ''; },
        DogeWalletDex: { claimDogepay: function(){ return false; } }
    };
    const cleanupDogepay = loadFunction(source, 'cleanupDogepay', sandbox);
    const autoDogepay = loadFunction(source, 'autoDogepay', sandbox);
    cleanupDogepay();
    autoDogepay('mainnet', { tx0_hash: 'a', tx1_hash: 'b' });
    return sandbox.DW.DOGEPAY_QUEUE.mainnet.length;
}

test('network lookup failures retry with backoff and order queues tolerate absent data', function(){
    const original = readOriginal('js/dogewallet-desktop.js');
    const current = readCurrent('js/dogewallet-desktop.js');

    const originalRetry = runNetworkRetry(original);
    assert.equal(originalRetry.calls, 1);
    assert.equal(originalRetry.timers.length, 0);

    const currentRetry = runNetworkRetry(current);
    assert.equal(currentRetry.calls, 2);
    assert.equal(currentRetry.timers[0].delay, 5000);
    assert.equal(currentRetry.nextDelay, 10000);

    assert.throws(function(){ runOrderReadsWithoutNetwork(original); }, { name: 'TypeError' });
    assert.equal(runOrderReadsWithoutNetwork(current), 1);
});

function runBalanceWithoutDogePrice(source){
    const sandbox = {
        DW: { WALLET_ADDRESS: 'address', WALLET_BALANCES: [] },
        getAddressBalance: function(){ return false; },
        getAssetPrice: function(asset){
            return asset==='DOGE' ? false : { price_doge: 2 };
        },
        updateBalances: function(address, network, force, callback){ callback(); },
        updateDOGEBalance: function(address, callback){ callback(100000000); },
        updateBalancesList: function(){},
        ls: { setItem: function(){} },
        numeral: strictNumeral
    };
    loadFunction(source, 'orderAssetBalances', sandbox);
    const updateWalletBalances = loadFunction(source, 'updateWalletBalances', sandbox);
    updateWalletBalances('address', true);
    return sandbox.DW.TEMP_BALANCES.data.find(function(item){ return item.asset==='DOGE'; });
}

test('missing DOGE price leaves balance and donation USD values blank', function(){
    const originalJs = readOriginal('js/dogewallet-desktop.js');
    const currentJs = readCurrent('js/dogewallet-desktop.js');
    assert.throws(function(){ runBalanceWithoutDogePrice(originalJs); }, TypeError);
    assert.equal(runBalanceWithoutDogePrice(currentJs).estimated_value.usd, '');

    const originalSettings = readOriginal('html/settings.html');
    const currentSettings = readCurrent('html/settings.html');
    assert.match(originalSettings, /usd\.val\(numeral\(val \* doge \.price_usd\)\.format\('0\.00'\)\)/);
    assert.doesNotMatch(currentSettings, /doge \.price_usd/);
    assert.match(currentSettings, /usd\.val\(isFinite\(dogePrice\).*: ''\)/);
});

test('empty token selectors skip asset lookup and tolerate absent estimates', function(){
    const original = readOriginal('html/fields/token-name-select.html');
    const current = readCurrent('html/fields/token-name-select.html');
    function verify(source){
        assert.match(source, /if\(!o \|\| !o\.estimated_value \|\|[^\n]*o\.estimated_value\.doge==/);
        assert.match(source, /if\(!val\)\{\s*cb\(null\);\s*return;/);
        assert.ok(source.indexOf('if(!val){') < source.indexOf('getAssetInfo(val, cb)'));
    }

    assert.throws(function(){ verify(original); });
    assert.doesNotThrow(function(){ verify(current); });
});

test('settings reject malformed DOGE amounts and restore locked pickers', function(){
    const original = readOriginal('html/settings.html');
    const current = readCurrent('html/settings.html');
    function verify(source){
        assert.match(source, /function parseDogeAmountToSatoshis/);
        assert.match(source, /Minimum Fee must be a DOGE amount with up to 8 decimal places/);
        assert.match(source, /selectpicker\('val', String\(DW\.WALLET_NETWORK\)\)/);
        assert.match(source, /selectpicker\('val', String\(DW\.WALLET_AUTOLOCK\)\)/);
    }

    assert.throws(function(){ verify(original); });
    assert.doesNotThrow(function(){ verify(current); });
    const parseAmount = loadFunction(current, 'parseDogeAmountToSatoshis', {});
    assert.equal(parseAmount('0.01000000'), 1000000);
    assert.equal(parseAmount('10'), 1000000000);
    assert.equal(Number.isNaN(parseAmount('0.01oops')), true);
    assert.equal(Number.isNaN(parseAmount('0.000000001')), true);
    assert.equal(Number.isNaN(parseAmount('1e-2')), true);
});

test('numeric asset names use exact uint64 generation and range validation', function(){
    const originalUtil = readOriginal('js/util.generic.js');
    const currentUtil = readCurrent('js/util.generic.js');
    function verify(utilSource, readFile){
        assert.match(utilSource, /function generateNumericAssetName/);
        assert.match(utilSource, /function isValidNumericAssetName/);
        for(const file of files)
            assert.doesNotMatch(readFile(file), /Math\.floor\(Math\.random\(\) \* 9999999999999999999\)/);
        assert.match(readFile('html/issuance/token.html'), /isValidNumericAssetName\(vals\.name\)/);
    }
    const files = [
        'html/issuance/token.html',
        'html/issuance/description.html',
        'html/send.html'
    ];
    assert.throws(function(){ verify(originalUtil, readOriginal); });
    assert.doesNotThrow(function(){ verify(currentUtil, readCurrent); });

    const generate = loadFunction(currentUtil, 'generateNumericAssetName', {});
    const validate = loadFunction(currentUtil, 'isValidNumericAssetName', {});
    const minimum = 95428956661682177n;
    const maximum = 18446744073709551615n;
    function sourceFor(values){
        let index = 0;
        return {
            getRandomValues: function(words){
                const value = values[index++];
                assert.notEqual(value, undefined, 'random source exhausted');
                words[0] = Number(value >> 32n);
                words[1] = Number(value & 0xffffffffn);
                return words;
            }
        };
    }

    assert.equal(generate(sourceFor([0n, minimum])), 'A' + minimum);
    assert.equal(generate(sourceFor([maximum])), 'A' + maximum);
    assert.equal(validate('A' + minimum), true);
    assert.equal(validate('A' + maximum), true);
    assert.equal(validate('A' + (minimum - 1n)), false);
    assert.equal(validate('A' + (maximum + 1n)), false);
    assert.equal(validate('A0' + minimum), false);

    for(const file of files){
        assert.match(readOriginal(file), /Math\.floor\(Math\.random\(\) \* 9999999999999999999\)/);
    }
});

test('an empty token list keeps the asset cache an object so later lookups do not throw', () => {
    const source = require('fs').readFileSync(require('path').join(__dirname, '..', 'html', 'fields', 'token-name-select.html'), 'utf8');
    assert.match(source, /DW\.ASSET_INFO = o \|\| \{\};/);
    assert.doesNotMatch(source, /DW\.ASSET_INFO = o;/);
    const DW = { ASSET_INFO: { XDP: { block: 1 } } };
    const assign = new Function('DW', 'o', 'DW.ASSET_INFO = o || {}; return DW.ASSET_INFO;');
    assert.doesNotThrow(() => assign(DW, null)['A8493771163618443057']);
});

test('the market view does not call the depth chart before its partial loads', () => {
    const source = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'dogewallet-desktop.js'), 'utf8');
    assert.match(source, /if\(typeof updateMarketDepthChart === 'function'\)\n\s+updateMarketDepthChart\(market, o\);/);
});

function runAssetArtwork(source, description){
    const selections = new Map();
    const validationCalls = [];
    let draggableDispatches = 0;

    class Element {
        constructor(tag, selector){
            this.tag = tag;
            this.selector = selector || '';
            this.attrs = {};
            this.children = [];
            this.rawHtml = '';
        }
    }

    class Wrapper {
        constructor(element){ this.element = element; }
        addClass(){ return this; }
        append(child){
            this.element.children.push(child instanceof Wrapper ? child.element : child);
            return this;
        }
        attr(name, value){
            if(typeof name === 'object'){
                Object.keys(name).forEach((key) => { this.element.attrs[key] = name[key]; });
            } else if(value === undefined){
                return this.element.attrs[name];
            } else {
                this.element.attrs[name] = value;
            }
            return this;
        }
        css(){ return this; }
        draggable(){
            draggableDispatches += 1;
            throw new Error('jQuery UI draggable dispatch');
        }
        empty(){ this.element.children = []; this.element.rawHtml = ''; return this; }
        hide(){ return this; }
        html(value){ this.element.rawHtml = value; return this; }
        off(){ return this; }
        on(){ return this; }
        one(){ return this; }
        parent(){ return this; }
        show(){ return this; }
        text(){ return this; }
    }

    function $(selector, props){
        let wrapper;
        if(/^<[^>]+>$/.test(selector)){
            wrapper = new Wrapper(new Element(selector.slice(1, -1)));
            if(props){
                Object.keys(props).forEach(function(key){
                    if(typeof wrapper[key] === 'function')
                        wrapper[key](props[key]);
                    else
                        wrapper.attr(key, props[key]);
                });
            }
            return wrapper;
        }
        if(!selections.has(selector))
            selections.set(selector, new Element('', selector));
        return new Wrapper(selections.get(selector));
    }
    $.get = function(url, callback){ callback('image-bytes'); };

    const sandbox = {
        $,
        DW: { NFT_DATA: false, EXPLORER_API: 'https://explorer.example' },
        URL,
        document: { createTextNode: function(value){ return String(value); } },
        getArrayItemByType: function(){ return false; },
        safeHttpUrl: function(value){
            validationCalls.push(value);
            if(!value)
                return '';
            try {
                const parsed = new URL(String(value));
                return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : '';
            } catch(_){
                return '';
            }
        }
    };
    if(source.includes('function getMediaExtension(')){
        loadFunction(source, 'getMediaExtension', sandbox);
        loadFunction(source, 'isVideoMedia', sandbox);
        loadFunction(source, 'getVideoMimeType', sandbox);
    }
    const showAssetArtwork = loadFunction(source, 'showAssetArtwork', sandbox);
    showAssetArtwork({
        description,
        images: [],
        audio: [],
        video: [],
        html: false
    });
    return { selections, validationCalls, draggableDispatches };
}

function renderedVideo(result){
    const wrapper = result.selections.get('#video-wrapper');
    return wrapper && wrapper.children.find(function(child){ return child.tag === 'video'; });
}

test('imgur and direct video descriptions render all supported video extensions through URL validation', function(){
    const original = readOriginal('js/dogewallet-desktop.js');
    const current = readCurrent('js/dogewallet-desktop.js');
    const oldImgur = runAssetArtwork(original, 'imgur/3jCTuL4.mp4');
    assert.equal(renderedVideo(oldImgur), undefined);
    assert.equal(oldImgur.selections.get('#artwork-image').attrs.src, 'https://i.imgur.com/3jCTuL4.mp4');

    const expectedTypes = {
        mp4: 'video/mp4',
        webm: 'video/webm',
        mov: 'video/mp4',
        m4v: 'video/mp4',
        ogv: 'video/ogg'
    };
    Object.keys(expectedTypes).forEach(function(extension){
        const description = extension === 'mp4'
            ? 'imgur/3jCTuL4.' + extension
            : 'https://media.example/token.' + extension + '?download=1';
        const result = runAssetArtwork(current, description);
        const video = renderedVideo(result);
        assert.ok(video, extension + ' should render a video');
        assert.equal(video.attrs.draggable, 'false');
        assert.equal(video.children[0].attrs.type, expectedTypes[extension]);
        assert.equal(result.validationCalls.includes(video.children[0].attrs.src), true);
    });

    const unsafe = runAssetArtwork(current, 'httpjavascript://attacker.example/token.mp4');
    assert.equal(renderedVideo(unsafe), undefined);
});

test('QuickTime video sources use the Chromium-compatible MP4 MIME type', function(){
    const original = runAssetArtwork(readOriginal('js/dogewallet-desktop.js'), 'https://media.example/token.mov');
    assert.match(original.selections.get('#video-wrapper').rawHtml, /type="video\/quicktime"/);

    const currentSource = readCurrent('js/dogewallet-desktop.js');
    const current = runAssetArtwork(currentSource, 'https://media.example/token.mov');
    assert.equal(renderedVideo(current).children[0].attrs.type, 'video/mp4');
    const sandbox = {};
    loadFunction(currentSource, 'getMediaExtension', sandbox);
    const getVideoMimeType = loadFunction(currentSource, 'getVideoMimeType', sandbox);
    assert.equal(getVideoMimeType('video/quicktime'), 'video/mp4');
});

test('video construction sets draggable with attr without invoking jQuery UI', function(){
    const original = runAssetArtwork(readOriginal('js/dogewallet-desktop.js'), 'https://media.example/token.mp4');
    assert.equal(renderedVideo(original), undefined);
    assert.match(original.selections.get('#video-wrapper').rawHtml, /<video draggable="false"/);

    const currentSource = readCurrent('js/dogewallet-desktop.js');
    const current = runAssetArtwork(currentSource, 'https://media.example/token.mp4');
    assert.ok(renderedVideo(current));
    assert.equal(current.draggableDispatches, 0);
    assert.equal(renderedVideo(current).attrs.draggable, 'false');
    assert.doesNotMatch(currentSource, /\$\('<video>',\s*\{[^}]*draggable/);
});

test('the DOGE balance estimate tolerates missing XDP price data', () => {
    const source = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'dogewallet-desktop.js'), 'utf8');
    assert.match(source, /xdp: \(xdp_info && Number\(xdp_info\.price_doge\) > 0\)/);
});

test('dogechain balance fallback reads the current string balance shape', () => {
    require(path.join(root, 'js', 'dex-utils.js'));
    const dex = globalThis.DogeWalletDex;
    const run = (source, response) => {
        let result = 'unset';
        const sandbox = {
            DW: { WALLET_NETWORK: 1, WALLET_ADDRESS: 'DAddr' },
            DogeWalletDex: dex,
            $: { getJSON: (url, success) => { success(response); return { always: (done) => done() }; } }
        };
        sandbox.getSatoshis = loadFunction(readCurrent('js/dogewallet-desktop.js'), 'getSatoshis', sandbox);
        loadFunction(source, 'getDOGEBalance', sandbox)('DAddr', 'dogechain', (value) => { result = value; });
        return result;
    };
    const current = readCurrent('js/dogewallet-desktop.js');
    const previous = current.replace(/\n\s*\/\/ Read the current API shape:[^\n]*\n\s*else if\(o && o\.success==1[^\n]*\n\s*bal = getSatoshis\(o\.balance, true\);/, '');
    assert.notEqual(previous, current, 'pre-change source must differ from the current source');
    const shape = { balance: '6.08555208', confirmed: '6.08555208', unconfirmed: '0', success: 1 };
    assert.equal(run(previous, shape), false, 'control: the old parser lost the balance');
    assert.equal(run(current, shape), 608555208);
    assert.equal(run(current, { confirmed_balance: 5, mempool_balance: 2 }), 7);
    assert.equal(run(current, { success: 0, error: 'rate limited' }), false);
});

test('description fee estimate without a token name composes a placeholder and shows no error', () => {
    const run = (source, broadcast) => {
        const dialogs = [], composed = [], lookups = [], results = [];
        const sandbox = {
            $: () => ({ serializeArray: () => [{ name: 'name', value: '' }, { name: 'source', value: 'DAddr' }, { name: 'amount', value: '0' }, { name: 'fee-amount', value: '1' }, { name: 'description', value: 'new' }] }),
            array2Object: (list) => Object.fromEntries(list.map((item) => [item.name, item.value])),
            DW: { WALLET_NETWORK: 1 },
            getSatoshis: () => 100000000,
            generateNumericAssetName: () => 'A12345678901234567',
            escapeHtml: (value) => value,
            getAssetInfo: (asset, success, force, failure) => { lookups.push(asset); if (typeof failure === 'function') failure(); else success({}); },
            createIssuance: (...args) => { composed.push(args[2]); args[9](true); },
            cpIssuance: () => { throw new Error('never broadcast in a test'); },
            dialogMessage: (title, message) => dialogs.push(message)
        };
        loadFunction(source, 'generateTransaction', sandbox)((value) => results.push(value), broadcast);
        return { dialogs, composed, lookups, results };
    };
    const current = readCurrent('html/issuance/description.html');
    const previous = current.replace(/\n\s*\/\/ Estimate the size with a placeholder[\s\S]*?return;\n\s*\}\n/, '\n');
    assert.notEqual(previous, current, 'pre-change source must differ from the current source');
    const control = run(previous, false);
    assert.equal(control.dialogs.length, 1, 'control: the pre-change form popped an error on open');
    assert.deepEqual(run(current, false), { dialogs: [], composed: ['A12345678901234567'], lookups: [], results: [true] });
    assert.deepEqual(run(current, true), { dialogs: [], composed: [], lookups: [], results: [false] });
});

test('market price chart draws after its partial loads, and never before', () => {
    const source = fs.readFileSync(path.join(root, 'js/dogewallet-desktop.js'), 'utf8');
    const market = fs.readFileSync(path.join(root, 'html/exchange/market.html'), 'utf8');
    assert.match(market, /market-chart-container'\)\.load\('html\/exchange\/charts\/' \+ chart \+ '\.html', drawLoadedMarketChart\)/);
    const run = (withData, defined) => {
        const drawn = [];
        const sandbox = { DW: { MARKET_NAME: 'XCP/BTC', MARKET_DATA: { 'XCP/BTC': withData ? { chart: [[1, 2]] } : {} } } };
        if (defined) sandbox.updateMarketChart = (name) => drawn.push(name);
        const draw = loadFunction(source, 'drawLoadedMarketChart', sandbox);
        draw();
        return drawn;
    };
    assert.deepEqual(run(true, true), ['XCP/BTC']);
    assert.deepEqual(run(false, true), []);
    assert.deepEqual(run(true, false), []);
});
