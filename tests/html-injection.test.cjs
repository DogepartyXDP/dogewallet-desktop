const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const tmpDir = path.join(root, 'tmp', 'fix-out');
const currentUtil = fs.readFileSync(path.join(root, 'js', 'util.generic.js'), 'utf8');
const currentWallet = fs.readFileSync(path.join(root, 'js', 'dogewallet-desktop.js'), 'utf8');
const originalUtil = execFileSync('git', ['show', 'HEAD:js/util.generic.js'], { cwd: root, encoding: 'utf8' });
const originalWallet = execFileSync('git', ['show', 'HEAD:js/dogewallet-desktop.js'], { cwd: root, encoding: 'utf8' });
const useHead = process.env.HTML_INJECTION_SOURCE === 'HEAD';
const targetUtil = useHead ? originalUtil : currentUtil;
const targetWallet = useHead ? originalWallet : currentWallet;

fs.mkdirSync(tmpDir, { recursive: true });
fs.writeFileSync(path.join(tmpDir, 'original-util.generic.js'), originalUtil);
fs.writeFileSync(path.join(tmpDir, 'original-dogewallet-desktop.js'), originalWallet);

function loadSecurityHelpers(source) {
  const context = {
    module: { exports: {} },
    exports: {},
    URL,
    Storage: function Storage() {},
  };
  context.Storage.prototype = {};
  vm.runInNewContext(source, context, { filename: 'util.generic.js' });
  return {
    escapeHtml: context.escapeHtml,
    escapeHtmlAttribute: context.escapeHtmlAttribute,
    safeHttpUrl: context.safeHttpUrl,
  };
}

function extractBetween(source, startText, endText) {
  const start = source.indexOf(startText);
  const end = source.indexOf(endText, start);
  assert.notEqual(start, -1, `missing start marker: ${startText}`);
  assert.notEqual(end, -1, `missing end marker: ${endText}`);
  return source.slice(start, end);
}

function runWalletFunction(source, startText, endText, functionName, input, helpers) {
  const context = {
    input,
    result: undefined,
    DW: { ASSET_INFO: {}, EXPLORER_API: 'https://explorer.example' },
    escapeHtml: helpers.escapeHtml,
    escapeHtmlAttribute: helpers.escapeHtmlAttribute,
    safeExplorerUrl: (kind, value) => `https://explorer.example/${kind}/${encodeURIComponent(String(value))}`,
    isFinite,
  };
  const snippet = extractBetween(source, startText, endText);
  vm.runInNewContext(`${snippet}\nresult = ${functionName}(input);`, context);
  return context.result;
}

function readTarget(relativePath) {
  if (!useHead)
    return fs.readFileSync(path.join(root, relativePath), 'utf8');
  return execFileSync('git', ['show', `HEAD:${relativePath}`], { cwd: root, encoding: 'utf8' });
}

const helpers = loadSecurityHelpers(targetUtil);
const tagPayload = '<img src=x onerror=alert(1)>';
const attributePayload = '\"><script>alert(1)</script>';

test('shared HTML escaping makes tag and attribute payloads inert', () => {
  assert.equal(helpers.escapeHtml(tagPayload), '&lt;img src=x onerror=alert(1)&gt;');
  assert.equal(helpers.escapeHtmlAttribute(attributePayload), '&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;');
  assert.equal(typeof loadSecurityHelpers(originalUtil).escapeHtml, 'undefined');
});

test('remote URL helper permits only HTTP and HTTPS', () => {
  assert.equal(helpers.safeHttpUrl('javascript:alert(1)'), '');
  assert.equal(helpers.safeHttpUrl('data:text/html,<script>alert(1)</script>'), '');
  assert.equal(helpers.safeHttpUrl('https://example.com/a'), 'https://example.com/a');
  assert.equal(helpers.safeHttpUrl('http://example.com/a'), 'http://example.com/a');
});

test('Counterparty error payload was raw on HEAD and is escaped now', () => {
  const start = 'function getCpErrorMessage(';
  const end = '\n/*\n * Dogeparty related functions';
  const oldResult = runWalletFunction(originalWallet, start, end, 'getCpErrorMessage', { message: tagPayload }, {});
  const newResult = runWalletFunction(targetWallet, start, end, 'getCpErrorMessage', { message: tagPayload }, helpers);
  assert.equal(oldResult, tagPayload);
  assert.equal(newResult, '&lt;img src=x onerror=alert(1)&gt;');
});

test('balance renderer escaped external asset fields that were raw on HEAD', () => {
  const input = {
    value: '0.00', collapsed: false, isParent: false, isSearch: false,
    parent: '', cls: '', asset: tagPayload, type: attributePayload,
    icon: attributePayload, quantity: tagPayload,
  };
  const start = 'function getBalanceHtml(';
  const end = '\n// Handle updating the history list';
  const oldHtml = runWalletFunction(originalWallet, start, end, 'getBalanceHtml', input, {});
  const newHtml = runWalletFunction(targetWallet, start, end, 'getBalanceHtml', input, helpers);
  assert.match(oldHtml, /<img src=x onerror=alert\(1\)>/);
  assert.doesNotMatch(newHtml, /<img src=x onerror=/);
  assert.match(newHtml, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(newHtml, /<script>/);
});

test('history renderer escaped transaction attributes and labels that were raw on HEAD', () => {
  const input = {
    type: 'send', tx: attributePayload, asset: tagPayload,
    icon: attributePayload, quantity: '1', timestamp: attributePayload, cls: '',
  };
  const start = 'function getHistoryHtml(';
  const end = '\n// Handle resetting the asset information';
  const oldHtml = runWalletFunction(originalWallet, start, end, 'getHistoryHtml', input, {});
  const newHtml = runWalletFunction(targetWallet, start, end, 'getHistoryHtml', input, helpers);
  assert.match(oldHtml, /<script>alert\(1\)<\/script>/);
  assert.doesNotMatch(newHtml, /<script>/);
  assert.match(newHtml, /&lt;img src=x onerror=alert\(1\)&gt;/);
});

test('external detail views and metadata paths use safe sinks', () => {
  const historyFiles = [
    'bet.html', 'broadcast.html', 'burn.html', 'cancel.html', 'destruction.html',
    'dividend.html', 'dogepay.html', 'issuance.html', 'order.html', 'send.html', 'sweep.html',
  ];
  for (const file of historyFiles) {
    const source = readTarget(path.join('html', 'history', file));
    assert.doesNotMatch(source, /\.html\(o(?:\.|\[)/, `${file} still inserts an API field as HTML`);
  }
  assert.match(targetWallet, /columnDefs: \[\{ targets: '_all', render: \$\.fn\.dataTable\.render\.text\(\) \}\]/);
  const signTransaction = readTarget(path.join('html', 'sign', 'transaction.html'));
  assert.match(signTransaction, /escapeHtml\(JSON\.stringify\(tx\.xcp/);
  const send = readTarget(path.join('html', 'send.html'));
  assert.match(send, /escapeHtml\(vals\.amount\).*escapeHtml\(vals\.name\).*escapeHtml\(vals\.destination\)/s);
  assert.doesNotMatch(targetWallet, /table\.append\('<tr><th>' \+ item\.type/);
  assert.doesNotMatch(targetWallet, /\.html\('<a href="' \+ url/);
});

test('transaction confirmation dialogs escape form and URI values', () => {
  const expectations = {
    'html/send.html': ['vals.amount', 'vals.name', 'vals.destination'],
    'html/address/sweep.html': ['vals.destination'],
    'html/address/add.html': ['vals.addressCount'],
    'html/dispensers/buy.html': ['vals.amount', 'data.name', "vals['doge-amount']"],
    'html/dispensers/dispenser-buy.html': ['vals.amount', 'data.name', "vals['doge-amount']"],
    'html/dispensers/dispenser.html': ["vals['escrow-amount']", 'vals.name', 'vals.destination', "vals['give-amount']", "vals['doge-amount']"],
    'html/issuance/transfer.html': ['vals.name', 'vals.destination'],
  };
  for (const [file, values] of Object.entries(expectations)) {
    const source = readTarget(file);
    for (const value of values)
      assert.ok(source.includes(`escapeHtml(${value})`), `${file} does not escape ${value}`);
  }

  for (const file of [
    'html/dispensers/close.html', 'html/exchange/cancel.html',
    'html/issuance/description.html', 'html/issuance/lock.html',
    'html/issuance/reset.html', 'html/issuance/supply.html', 'html/issuance/token.html',
  ])
    assert.match(readTarget(file), /getConfirmationMessage\([\s\S]*escapeHtml\(/, `${file} has no escaped confirmation value`);
});
