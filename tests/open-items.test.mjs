import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const mainSource = fs.readFileSync(new URL('../js/dogewallet-desktop.js', import.meta.url), 'utf8');

function loadFunction(source, name, sandbox){
    const start = source.indexOf('function ' + name + '(');
    assert.notEqual(start, -1, name + ' must exist');
    const bodyStart = source.indexOf('{', start);
    let depth = 0;
    for(let i=bodyStart; i<source.length; i++){
        if(source[i]=='{') depth++;
        if(source[i]=='}'){
            depth--;
            if(depth==0){
                vm.runInNewContext(source.slice(start, i + 1), sandbox);
                return sandbox[name];
            }
        }
    }
    assert.fail(name + ' must have a complete function body');
}

function loadBitcoinJs(){
    const sandbox = {};
    vm.runInNewContext(
        fs.readFileSync(new URL('../js/bitcoinjs-lib.min.js', import.meta.url), 'utf8'),
        sandbox
    );
    sandbox.bitcoinjs.networks.dogemainnet = {
        messagePrefix: '\x19Dogecoin Signed Message:\n',
        bip32: { public: 0x02facafd, private: 0x02fac398 },
        pubKeyHash: 0x1e,
        scriptHash: 0x16,
        wif: 0x9e
    };
    sandbox.makeArray = vm.runInNewContext(
        '(function(){ return Array.prototype.slice.call(arguments); })',
        sandbox
    );
    return sandbox;
}

test('P2SH reveal scriptSig contains only signature, data, and redeem-script pushes', function(){
    const sandbox = loadBitcoinJs();
    const bitcoinjs = sandbox.bitcoinjs;
    const makeArray = sandbox.makeArray;
    const BufferImpl = bitcoinjs.script.compile(makeArray()).constructor;
    const network = bitcoinjs.networks.dogemainnet;
    const keyPair = bitcoinjs.ECPair.fromPrivateKey(BufferImpl.alloc(32, 1), { network: network });
    const dataChunk = BufferImpl.from('584450000102030405', 'hex');
    const redeemScript = bitcoinjs.script.compile(makeArray(
        bitcoinjs.opcodes.OP_DROP,
        keyPair.publicKey,
        bitcoinjs.opcodes.OP_CHECKSIGVERIFY,
        bitcoinjs.opcodes.OP_0,
        bitcoinjs.opcodes.OP_DROP,
        bitcoinjs.opcodes.OP_DEPTH,
        bitcoinjs.opcodes.OP_0,
        bitcoinjs.opcodes.OP_EQUAL
    ));
    const temporaryOutput = bitcoinjs.payments.p2sh({
        redeem: { output: redeemScript, network: network },
        network: network
    }).output;
    const fixtureScript = BufferImpl.concat([
        bitcoinjs.script.compile(makeArray(dataChunk, redeemScript)),
        temporaryOutput
    ]);
    assert.ok(bitcoinjs.script.decompile(fixtureScript).some(function(chunk){
        return typeof chunk === 'number';
    }));
    const fixtureTx = new bitcoinjs.Transaction();
    fixtureTx.addInput(BufferImpl.alloc(32, 2), 0);
    fixtureTx.ins[0].script = fixtureScript;
    fixtureTx.addOutput(bitcoinjs.script.compile(makeArray(bitcoinjs.opcodes.OP_RETURN)), 0);

    sandbox.bj = bitcoinjs;
    sandbox.getPrivateKey = function(){ return keyPair.toWIF(); };
    sandbox.DWPrivateKey = function(wif){ this.getWIF = function(){ return wif; }; };
    const signP2SHTransaction = loadFunction(mainSource, 'signP2SHTransaction', sandbox);
    let signedHex;
    signP2SHTransaction('mainnet', 'fixture-source', [], fixtureTx.toHex(), function(hex){ signedHex = hex; });

    const signedTx = bitcoinjs.Transaction.fromHex(signedHex);
    const chunks = bitcoinjs.script.decompile(signedTx.ins[0].script);
    assert.equal(chunks.length, 3);
    assert.ok(chunks.every(function(chunk){ return typeof chunk !== 'number'; }));
    assert.equal(chunks[1].toString('hex'), dataChunk.toString('hex'));
    assert.equal(chunks[2].toString('hex'), redeemScript.toString('hex'));

    const decoded = bitcoinjs.script.signature.decode(chunks[0]);
    const digest = signedTx.hashForSignature(0, redeemScript, decoded.hashType);
    assert.equal(keyPair.verify(digest, decoded.signature), true);
});

test('message signing uses the Dogecoin domain and restores the library default', function(){
    const bitcoinMagic = { toString: function(){ return 'Bitcoin Signed Message:\n'; } };
    let observedMagic;
    function FakeBuffer(value){ this.value = value; }
    FakeBuffer.prototype.toString = function(){ return this.value; };
    function Message(){
        return {
            sign: function(){
                observedMagic = Message.MAGIC_BYTES.toString();
                return 'fixture-signature';
            }
        };
    }
    Message.MAGIC_BYTES = bitcoinMagic;
    const sandbox = {
        bc: {
            Message: Message,
            PrivateKey: { fromWIF: function(){ return {}; } },
            deps: { Buffer: FakeBuffer }
        },
        getPrivateKey: function(network){
            assert.equal(network, 'mainnet');
            return 'fixture-wif';
        }
    };
    const signMessage = loadFunction(mainSource, 'signMessage', sandbox);
    assert.equal(signMessage('mainnet', 'fixture-source', 'hello doge'), 'fixture-signature');
    assert.equal(observedMagic, 'Dogecoin Signed Message:\n');
    assert.equal(Message.MAGIC_BYTES, bitcoinMagic);
});

test('market refresh reuses its DataTable and preserves the current page', function(){
    const updateMarketsView = mainSource.slice(
        mainSource.indexOf('function updateMarketsView('),
        mainSource.indexOf('// Handle removing a market')
    );
    assert.match(updateMarketsView, /DataTable\.isDataTable\(el\[0\]\)/);
    assert.match(updateMarketsView, /el\.DataTable\(\) : el\.DataTable\(DW\.MARKETS_DATATABLE_CONFIG\)/);
    assert.match(updateMarketsView, /table\.draw\(false\)/);
});
