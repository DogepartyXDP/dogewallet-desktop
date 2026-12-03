/*********************************************************************
 * dogewallet-desktop.js 
 *
 * Custom javascript for DogeWallet (desktop version)
 *********************************************************************/

// Setup some short aliases
var ls = localStorage,
    ss = sessionStorage,
    bc = bitcore,
    bj = bitcoinjs;

// Define DogeWallet namespace
DW = {};

// Define object to hold data for dialog boxes
DW.DIALOG_DATA = {};

// Track URI dialogs so repeated app-open events cannot create duplicate dialog ids
DW.URI_DIALOG_ACTIVE = false;
DW.URI_PENDING = null;

// Define list of API keys used
DW.API_KEYS = {};

// Load wallet network (1=Mainnet, 2=Testnet)
DW.WALLET_NETWORK = ls.getItem('walletNetwork') || 1;

// Load latest network information (DOGE/XDP price, fee info, block info)
DW.NETWORK_INFO =  JSON.parse(ls.getItem('networkInfo')) || {};

// Wallet format (0=Counterwallet, 1=BIP39)
DW.WALLET_FORMAT = ls.getItem('walletFormat') || 0;

// Wallet encryption status (0=default, 1=encrypted with password)
DW.WALLET_ENCRYPTED = parseInt(ls.getItem('walletEncrypted')) || 0;

// Minimum transaction fee
DW.MINIMUM_TX_FEE_DEFAULT = 1000000; // (0.001 DOGE)
DW.MINIMUM_TX_FEE = ls.getItem('feeMinimum') || DW.MINIMUM_TX_FEE_DEFAULT;

// Load current wallet address and address label
DW.WALLET_ADDRESS       = ls.getItem('walletAddress') || null;
DW.WALLET_ADDRESS_LABEL = ls.getItem('walletAddressLabel') || null;

// Array of the known wallet addresses any labels
DW.WALLET_ADDRESSES = JSON.parse(ls.getItem('walletAddresses')) || [];
// Example record
// {
//         address: '14PPCFzhQbMFyuUTRRqDnbt1gTVnXcCETi',
//         label: 'My Wallet Address'
//         network: 1,              // 1=Mainnet, 2=Testnet
//         type: 1,                 // 1=indexed, 2=imported (privkey), 3=watch-only, 4=trezor, 5=ledger, 6=keepkey
//         index: 0                 // The index of the address
//         path: "m/44'/0'/0"       // Node path for address (ex: m/44'/0'/0)
// }
DW.WALLET_KEYS      = {}; // Address/Private keys
DW.EXCHANGE_MARKETS = {}; // DEX Markets cache
DW.DISPENSERS       = {}; // Dispensers cache

// Load the last known wallet balances and history
DW.WALLET_BALANCES = JSON.parse(ls.getItem('walletBalances')) || [];
DW.WALLET_HISTORY  = JSON.parse(ls.getItem('walletHistory'))  || [];

// Define default server info
DW.WALLET_SERVER_INFO_DEFAULT = {
    mainnet: {
        host: 'public.tokenscan.io',
        port: 4006,
        user: 'rpc',
        pass: 'rpc',
        ssl: true,
        api_host: 'dogeparty.tokenscan.io',
        api_ssl: true
    },
    testnet: {
        host: 'public.tokenscan.io',
        port: 14006,
        user: 'rpc',
        pass: 'rpc',
        ssl: true,
        api_host: 'dogeparty-testnet.tokenscan.io',
        api_ssl: true
    }
};

// Set server info to default server info
DW.WALLET_SERVER_INFO = DW.WALLET_SERVER_INFO_DEFAULT;

// Define the default and base markets for the Decentralized Exchange (DEX)
DW.DEFAULT_MARKETS = ['DOGE','XDP'];
DW.BASE_MARKETS    = JSON.parse(ls.getItem('walletMarkets')) || DW.DEFAULT_MARKETS;
DW.MARKET_OPTIONS  = JSON.parse(ls.getItem('walletMarketOptions')) || [1,2]; // 1=named, 2=subasset, 3=numeric 
DW.BASE_MARKETS    = DW.BASE_MARKETS.slice(0, 10); // Limit exchange market list to 10

// Define default dispenser watchlist assets
DW.DEFAULT_DISPENSERS = ['XDP'];
DW.BASE_DISPENSERS    = JSON.parse(ls.getItem('walletDispensers')) || DW.DEFAULT_DISPENSERS;
DW.DISPENSER_OPTIONS  = JSON.parse(ls.getItem('walletDispenserOptions')) || []; // 1=hide closed 
DW.BASE_DISPENSERS    = DW.BASE_DISPENSERS.slice(0, 10); // Limit dispenser watchlist to 10
// Define arrays to hold DOGEpay information
DW.DOGEPAY_ORDERS  = JSON.parse(ls.getItem('dogepayOrders'))  || {}; // array of order tx_hashes to monitor for DOGEpay transactions
DW.DOGEPAY_MATCHES = JSON.parse(ls.getItem('dogepayMatches')) || {}; // array of order matches that have seen/processed
DW.DOGEPAY_QUEUE   = JSON.parse(ls.getItem('dogepayQueue'))   || {}; // Array of dogepay transactions to process
DW.DOGEPAY_INFLIGHT = {}; // Active automatic payments, keyed by network and order match
// Example of how DOGEPAY data is stored 
// DW.DOGEPAY_ORDERS[network][address][order_hash] = autopay;                        // (autopay 0=false, 1=true)
// DW.DOGEPAY_MATCHES[network][order_hash]         = [order_match1, order_match2];   // Array of order match transactions that have been seen/added to queue
// DW.DOGEPAY_QUEUE[network]                       = [{ tx_info },{ tx_info }];      // Array of dogepay transactions to process

// Define cache for asset information
// We cache the data in order to reduce duplicate API calls as much as possible
DW.ASSET_INFO  = {};
DW.ASSET_INFO_REQUESTS = {};
DW.TRANSACTION_SIZE_GUARD = DogeWalletTransactionHelpers.createLatestRequestGuard();
// Example of cached asset data
// DW.ASSET_INFO['DOGE'] = {
//     block:     0, // Block # when data was last updated
//     ...
// }

// Define cache for reputation information ()
// We cache the data in order to reduce duplicate API calls as much as possible
DW.REPUTATION_INFO  = {};
// Example of cached reputation data
// DW.REPUTATION_INFO['DOGE'] = {
//     block:     0, // Block # when data was last updated
//     ...
// }

// Define cache for market information
// We cache the data in order to reduce duplicate API calls as much as possible
DW.MARKET_DATA = {}; 
// Example of cached market data
// DW.MARKET_DATA['DOGE/XDP'] = {
//     block:      0, // Block # when data was last updated
//     basics:    {}, // Basics (last price, high/low, volume)
//     orderbook: {}, // Full Orderbook
//     history:   {}, // Full History
//     trades:    {}, // My Trades
//     orders:    {}, // My Open Orders
//     chart:     {}, // Chart data
// }

// Define cache for oracles
DW.ORACLES = {}; 

// Placeholder for NFT data
DW.NFT_DATA = false;

// Load any dust data encoding preferences (stored in sats)
DW.DUST_SIZE_REGULAR  = JSON.parse(ls.getItem('dustSizeRegular')) || false;
DW.DUST_SIZE_MULTISIG = JSON.parse(ls.getItem('dustSizeMultisig')) || false;

// Define balance viewing options
DW.BALANCE_OPTIONS  = JSON.parse(ls.getItem('walletBalanceOptions')) || [1,2,3]; // 1=named, 2=subasset, 3=numeric 

// Lazy Loader config
DW.LAZY_LOAD_CONFIG = {
    effect: 'fadeIn',
    visibleOnly: true
};

// Define vars for donation system and load any saved preferences
DW.DONATE         = {};                               // donation causes cache
DW.DONATE_DEFAULT = 100000000;                        // 100000000  sats (1 DOGE)
DW.DONATE_TRIGGER = 2500000000;                       // 2500000000 sats (25 DOGE - amount at which donation is actually added to a tx)
DW.DONATE_TOTAL   = ls.getItem('donateTotal')   || 0; // Track total donation until we hit DW.DONATE_TRIGGER
DW.DONATE_COUNT   = ls.getItem('donateCount')   || 0; // Track number of transactions
DW.DONATE_STATUS  = ls.getItem('donateStatus')  || 1; // 1=enabled, 0=disabled, #=% of txs
DW.DONATE_ADDRESS = ls.getItem('donateAddress') || 'DDonateSk9p1NNwH4dur1Kev3YvSv349hQ';
DW.DONATE_AMOUNT  = ls.getItem('donateAmount')  || DW.DONATE_DEFAULT;

// Load any auto-lock settings (default to 15 minutes)
DW.WALLET_AUTOLOCK      = ls.getItem('walletAutoLock') || 15;
DW.WALLET_LAST_UNLOCKED = Date.now();

// Load UTXO usage preferences (default to use all UTXOS)
DW.UNCONFIRMED_UTXOS = ls.getItem('unconfirmedUtxos') || 1;

// Define cache for asset divisibility
DW.ASSET_DIVISIBLE = {};
DW.ASSET_DIVISIBLE['DOGE'] = true;
DW.ASSET_DIVISIBLE['XDP'] = true;

// Start loading the wallet 
$(document).ready(function(){

    // Quick hack to blow away any old data from browser
    var old = ls.getItem("Balances");
    if(old){
        ls.clear();
        ss.clear();
        window.location.reload();
    }

    // If user has not already agreed to license agreement, display it
    if(parseInt(ls.getItem('licenseAgreementAccept'))!=1)
        dialogLicenseAgreement();

    // If user has not already agreed to Automatic Donation System (ADS) agreement, display it
    if(parseInt(ls.getItem('donateAgreementAccept'))!=1)
        dialogDonateAgreement();

    // Load the server information
    var info = ls.getItem('serverInfo');
    if(info)
        DW.WALLET_SERVER_INFO = JSON.parse(info);

    // Setup the explorer API url
    setExplorerAPI(DW.WALLET_NETWORK);

    // Initialize the wallet 
    initWallet();

});

// Handle changing theme
function setTheme( theme ) {
    var body = $('body');
    body.removeClass();
    body.addClass(theme);        
}

// Handle getting explorer API url for given network
function getExplorerAPI( network ){
    var name = (network==2||network=='testnet') ? 'testnet' : 'mainnet',
        o    = DW.WALLET_SERVER_INFO[name],
        url  = ((o.api_ssl) ? 'https' : 'http') + '://' + o.api_host;
    return url;
}

// Handle setting server information based off current network
function setExplorerAPI( network ){
    DW.EXPLORER_API = getExplorerAPI(network);
}

// Handle checking for an updated wallet version
function checkWalletUpgrade(version, message){
    $.ajax({
        url: "https://dogeparty.net/dogewallet-desktop/releases/current",
        cache: false
    }).done(function(current){
        // Only proceed if we have a response/version
        if(current){
            var a  = version.trim().split('.'),
                b  = current.trim().split('.'),
                majorA = parseInt(a[0]),
                majorB = parseInt(b[0]),
                minorA = parseInt(a[1]),
                minorB = parseInt(b[1]),
                patchA = parseInt(a[2]),
                patchB = parseInt(b[2]),
                update = false;
            // Check for any semantic versioning differences
            if(majorA < majorB){ // Major
                update = true;
            } else if(majorA == majorB && minorA < minorB){ // Minor
                update = true;
            } else if(majorA == majorB && minorA == minorB && patchA < patchB){ // Patch
                update = true;
            }
            // If an update is available, handle notifying the user
            if(update)
                dialogUpdateAvailable(current.trim());
            else if(message)
                dialogMessage('Current Release', 'You are running the latest version of DogeWallet', false, true);

        }
    });
}

// Handle loading content into the main panel
function loadPage(page, callback){
    var html = page + '.html';
    // Handle mapping pages to correct content
    if(page=='betting'){
        // html = (checkTokenAccess()) ? 'betting/index.html' : 'betting/betting.html';
        html = 'betting/betting.html';
    }
    if(page=='dispensers')  html = 'dispensers/index.html';
    if(page=='exchange')    html = 'exchange/markets.html';
    if(page=='market')      html = 'exchange/market.html';
    // Load the page content and switch the tab to active
    $('#main-content-panel').load('html/' + html, callback);
    $('.header .navbar-nav li > a').removeClass('active');
    $('#' + page).addClass('active');
}

// Initialize / Load the wallet
function initWallet(){
    if(ss.getItem('wallet') == null){
        if(ls.getItem('wallet')){
            if(DW.WALLET_ENCRYPTED){
                // Try to unlock the wallet when app first opens
                // if(parseInt(ss.getItem('skipWalletAuth'))!=1)
                //     dialogPassword();
            } else {
                decryptWallet();
            }
        } else {
            dialogWelcome();
        }
    } else {
        // Decrypt the wallet using the current password (do this so we populate DW.WALLET_KEYS)
        decryptWallet(getWalletPassword());
    }
    // Check if we have everything needed to authorize Auto-DOGEpay transactions
    checkDogepayAuth();
    // Trigger an immediate check of if we need to update the wallet information (prices/balances)
    checkUpdateWallet();
    // Check every 60 seconds if we should update the wallet information
    setInterval(checkUpdateWallet, 60000);
    updateWalletOptions();
    // Populate the oracle list
    updateOracleList();
    // Populate the donation list
    updateDonationList();
}

// Reset/Remove wallet
function resetWallet(){
    ls.removeItem('wallet');
    ls.removeItem('walletKeys');
    ls.removeItem('walletPassword');
    ls.removeItem('walletEncrypted');
    ls.removeItem('walletAddress');
    ls.removeItem('walletAddresses');
    ls.removeItem('walletAddressLabel');
    ls.removeItem('walletBalances');
    ls.removeItem('walletBalanceOptions');
    ls.removeItem('walletFormat');
    ls.removeItem('walletHistory');
    ls.removeItem('walletNetwork');
    ls.removeItem('walletMarkets');
    ls.removeItem('walletMarketOptions');
    ls.removeItem('walletDispeners');
    ls.removeItem('walletDispenserOptions');
    ls.removeItem('dogepayOrders');
    ls.removeItem('dogepayMatches');
    ls.removeItem('dogepayQueue');
    ss.removeItem('dogepayWallet');
    ss.removeItem('wallet');
    ss.removeItem('walletPassword');
    ss.removeItem('skipWalletAuth');
    DW.WALLET_ADDRESS   = null;
    DW.WALLET_ADDRESSES = []
    DW.WALLET_BALANCES  = [];
    DW.WALLET_HISTORY   = [];
    DW.WALLET_KEYS      = {};
    DW.WALLET_FORMAT    = 0;
    DW.WALLET_ENCRYPTED = 0;
    DW.DOGEPAY_ORDERS   = {};
    DW.DOGEPAY_MATCHES  = {};
    DW.DOGEPAY_QUEUE    = {};
    DW.DOGEPAY_INFLIGHT = {};
    DW.BASE_MARKETS     = DW.DEFAULT_MARKETS;
    DW.BASE_DISPENSERS  = DW.DEFAULT_DISPENSERS;
}

// Function to handle generating a passphrase
function generateWalletPassphrase(isBip39=false){
    var passphrase = false;
    if(isBip39){
        passphrase = bip39.generateMnemonic();
    } else {
        passphrase = new Mnemonic(128).toWords().toString().replace(/,/gi, " ");
    }
    return passphrase;
}


// Create HD wallet
function createWallet( passphrase, isBip39=false ){
    var wallet = false;
    // Generate a passphrase if one is not passed
    if(!passphrase)
        passphrase = generateWalletPassphrase(isBip39);
    // Support BIP39 and counterwallet's shorter wordlist
    if(isBip39){
        wallet = bip39.mnemonicToEntropy(passphrase);
    } else {
        wallet = Mnemonic.fromWords(passphrase.trim().split(" ")).toHex();
    }
    var password  = Math.random().toString(36).substring(3), // Generate random password
        privkeys  = JSON.stringify(DW.WALLET_KEYS),
        encWallet = CryptoJS.AES.encrypt(wallet, String(password)).toString(),
        encKeys   = CryptoJS.AES.encrypt(privkeys, String(password)).toString();
    ss.setItem('wallet', wallet);
    ss.setItem('walletPassword', password);
    ls.setItem('wallet', encWallet);
    ls.setItem('walletKeys', encKeys);
    ls.setItem('walletPassword', password);
    ls.setItem('walletEncrypted',0);
    ls.setItem('walletNetwork',1);
    ss.removeItem('skipWalletAuth');
    // Set the wallet format (0 = Counterwallet, 1=BIP39)
    DW.WALLET_FORMAT = (isBip39) ? 1 : 0;
    ls.setItem('walletFormat', DW.WALLET_FORMAT); // 
    // Add the first 10 addresses to the wallet (both mainnet and testnet)
    var networks = ['mainnet','testnet'];
    networks.forEach(function(net){
        for(var i=0;i<10;i++){
            addNewWalletAddress(net, 'normal');
            // addNewWalletAddress(net, 'bech32');
        }
    });
    // Set current address to first address in wallet
    // This also handles saving DW.WALLET_ADDRESSES to disk
    setWalletAddress(getWalletAddress(0), true);
}

// Handle generating a new indexed address and adding it to the wallet
function addNewWalletAddress(net=1, type='normal'){
    // Force network to numeric value and net to string value
    var ls   = localStorage;
    net      = (net=='testnet' || net==2) ? 2 : 1;
    network  = (net==2) ? 'testnet' : 'mainnet',
    bcName   = (net==2) ? 'dogetestnet' : 'dogemainnet', // Network name in bitcore
    bjName   = (net==2) ? 'dogetestnet' : 'dogemainnet', // Network name in bitcoinjs
    bcNet    = bc.Networks[bcName], // Bitcore Network
    bjNet    = bj.networks[bjName], // BitcoinJS Network;
    addrtype = 1, // 1=Normal, 7=Bech32, 8=Taproot
    address  = false;
    // Normalize types
    if(type=='p2pkh')
        type = 'normal';
    if(type=='segwit')
        type = 'bech32';
    // Set the address type
    if(type=='bech32')
        addrtype = 7;
    if(type=='taproot')
        addrtype = 8;
    // Lookup the highest indexed address so far
    var idx  = 0,
        init = true;
    DW.WALLET_ADDRESSES.forEach(function(item){
        if(item.type==addrtype && item.network==net){
            init = false;
            if(item.index>idx)
                idx = item.index;
        }
    });
    // Increase index for new address
    if(!init)
        idx++; 
    // Generate new address
    var w = getWallet(),
        s = bc.HDPrivateKey.fromSeed(w, bcNet),
        d = s.derive("m/0'/0/" + idx);
    label = 'Address #' + (idx + 1);
    // Support generating Normal Addresses (P2PKH)
    if(type=='normal')
        address = bc.Address(d.publicKey, bcNet).toString();
    // Support generating Bech32 Addresses (Segwit)
    if(type=='bech32'){
        var netname = (net==2) ? 'testnet' : 'bitcoin';
        var address = bitcoinjs.payments.p2wpkh({ pubkey: d.publicKey.toBuffer(), network: bjNet }).address;
        label = 'Segwit ' + label;
    }
    // Support generating Taproot Addresses (Segwit)
    if(type=='taproot'){
        // Coming soon
        label = 'Taproot ' + label;
    }
    // Add the address to the wallet
    addWalletAddress(network, address, label, addrtype, idx);
    // Save wallet addresses info to disk
    ls.setItem('walletAddresses', JSON.stringify(DW.WALLET_ADDRESSES));
    return address;
}


// Decrypt wallet
function decryptWallet( password ){
    var encWallet = ls.getItem('wallet'),
        encKeys   = ls.getItem('walletKeys') || '',
        password  = (password) ? password : ls.getItem('walletPassword'),
        wallet    = CryptoJS.AES.decrypt(encWallet, String(password)).toString(CryptoJS.enc.Utf8),
        privkeys  = CryptoJS.AES.decrypt(encKeys, String(password)).toString(CryptoJS.enc.Utf8);
    // Save wallet to session storage
    ss.setItem('wallet', wallet);
    // Parse private keys into DW.WALLET_KEYS
    DW.WALLET_KEYS = JSON.parse(privkeys);
    // Save the current wallet password (so we can re-encrypt things without needing to re-prompt the user for pass)
    ss.setItem('walletPassword', password);
    // Remove any skip wallet authorization flag
    ss.removeItem('skipWalletAuth');
}

// Decrypt wallet
function encryptWallet( password, skip=false ){
    var wallet    = getWallet(),
        password  = (password) ? password : ls.getItem('walletPassword'),
        privkeys  = JSON.stringify(DW.WALLET_KEYS),
        encWallet = CryptoJS.AES.encrypt(wallet, String(password)).toString(),
        encPass   = CryptoJS.AES.encrypt(password, String(password)).toString(),
        encKeys   = CryptoJS.AES.encrypt(privkeys, String(password)).toString();
    // Save the encrypted data to disk
    ls.setItem('wallet', encWallet);
    // Mark wallet as encrypted and save encrypted password unless instructed not to
    if(!skip){
        DW.WALLET_ENCRYPTED = 1;
        ls.setItem('walletEncrypted',DW.WALLET_ENCRYPTED);
        ls.setItem('walletPassword', encPass);
    }
    ls.setItem('walletKeys', encKeys);
    // Remove any skip wallet authorization flag
    ss.removeItem('skipWalletAuth');
}

// Get decrypted wallet from sessionStorage
function getWallet(){
    return ss.getItem('wallet');
}

// Get decrypted wallet password from sessionStorage
function getWalletPassword(){
    return ss.getItem('walletPassword');
}

// Get 12-word passphrase
function getWalletPassphrase(){
    var w = getWallet(),
        p = false;
    if(w){
        // Counterwallet's Mnemonic wordlist
        if(DW.WALLET_FORMAT==0)
            p = Mnemonic.fromHex(w).toWords().toString().replace(/,/gi, " ");
        // BIP39 wordlist
        if(DW.WALLET_FORMAT==1)
            p = bip39.entropyToMnemonic(w);
        if(p)
            return p;
    }
    return false;
}

// Handle locking wallet by removing decrypted wallet from sessionStorage
function lockWallet(){
    ss.removeItem('wallet');
    ss.removeItem('walletPassword')
    DW.WALLET_KEYS = {};
}

// Get wallet addresses using given index 
function getWalletAddress( index ){
    // console.log('getWalletAddress index=',index);
    // update network (used in DWBitcore)
    var net    = (DW.WALLET_NETWORK==2) ? 'testnet' : 'mainnet',
        bcName = (net=='testnet') ? 'dogetestnet' : 'dogemainnet', // Network name in bitcore
        bcNet  = bc.Networks[bcName]; // Bitcore Network
    // NETWORK = bcNet;
    if(typeof index === 'number'){
        // var type
        var w = getWallet(),
            a = null;
        if(w){
            k = bc.HDPrivateKey.fromSeed(w, bcNet),
            d = k.derive("m/0'/0/" + index),
            a = bc.Address(d.publicKey, bcNet).toString();
        } else {
            dialogMessage('<i class="fa fa-lg fa-fw fa-exclamation-circle"></i> Error(s)', errors.join('<br/>') );
        }
        return a;
    } else {
        return ls.getItem('walletAddress');
    }
}

// Check whether an indexed address matches addresses derived from the active seed.
function isIndexedAddressMatch(info, normalAddress, bech32Address){
    if(!info || [1,7].indexOf(parseInt(info.type))==-1)
        return true;
    var derivedAddress = (parseInt(info.type)==7) ? bech32Address : normalAddress;
    return info.address===derivedAddress;
}

// Verify that the unlocked seed controls an indexed wallet address.
function canAccessWalletAddress(address){
    var info = getWalletAddressInfo(address);
    if(!info)
        return false;
    if([1,7].indexOf(parseInt(info.type))==-1)
        return true;
    var wallet = getWallet();
    if(!wallet || info.index==='' || typeof info.index==='undefined')
        return false;
    try {
        var net      = (info.network==2) ? 'testnet' : 'mainnet',
            bcName   = (net=='testnet') ? 'dogetestnet' : 'dogemainnet',
            bjName   = (net=='testnet') ? 'dogetestnet' : 'dogemainnet',
            bcNet    = bc.Networks[bcName],
            bjNet    = bj.networks[bjName],
            key      = bc.HDPrivateKey.fromSeed(wallet, bcNet),
            derived  = key.derive("m/0'/0/" + info.index),
            normal   = bc.Address(derived.publicKey, bcNet).toString(),
            bech32   = null;
        if(parseInt(info.type)==7)
            bech32 = bitcoinjs.payments.p2wpkh({ pubkey: derived.publicKey.toBuffer(), network: bjNet }).address;
        return isIndexedAddressMatch(info, normal, bech32);
    } catch(e){
        return false;
    }
}

// Set wallet address
function setWalletAddress( address, load=0 ){
    // console.log('setWalletAddress address, load=',address,load);
    DW.WALLET_ADDRESS = address;
    var info = getWalletAddressInfo(address);
    if(!info)
        info = addWalletAddress(address);
    // Save the label info to disk
    if(info){
        DW.WALLET_ADDRESS_LABEL = info.label;
        ls.setItem('walletAddressLabel', DW.WALLET_ADDRESS_LABEL);
    }
    // Save updated information to disk
    ls.setItem('walletAddress', address);
    ls.setItem('walletAddresses', JSON.stringify(DW.WALLET_ADDRESSES));
    // Update the wallet display to reflect the new address
    updateWalletOptions();
    if(load)
        checkUpdateWallet();
}

// Handle adding addresses to DW.WALLET_ADDRESSES array
function addWalletAddress( network=1, address='', label='', type=1, index='', path='' ){
    // console.log('addWalletAddress network,address,label,type,index=',network,address,label,type,index, path);
    // Bail out if no address is passed
    if(address=='')
        return;
    // Bail out if address already exists
    var found = false;
    DW.WALLET_ADDRESSES.forEach(function(item){
        if(item.address==address)
            found = true;
    });
    if(found)
        return;
    // Convert network to integer value
    if(typeof network == 'string')
        network = (network=='testnet') ? 2 : 1;
    var info = {
        address: address, // Address to add
        network: network, // Default to mainnet (1=mainnet, 2=testnet)
        label: label,     // Default to blank label
        type: type,       // 1=indexed, 2=imported (privkey), 3=watch-only, 4=trezor, 5=ledger, 6=keepkey, 7=bech32, 8=taproot
        path: path,       // node path for address (ex: m/44'/0'/0)
        index: index      // wallet address index (used in address sorting)
    };
    DW.WALLET_ADDRESSES.push(info);
    return info;
}

// Handle removing an address from the wallet
function removeWalletAddress( address ){
    // Remove the address from DW.WALLET_ADDRESSES array
    var arr = [];
    DW.WALLET_ADDRESSES.forEach(function(item){
        if(item.address!=address)
            arr.push(item);
    });
    DW.WALLET_ADDRESSES = arr;
    // Remove any private keys associated with the address
    if(DW.WALLET_KEYS[address])
        delete DW.WALLET_KEYS[address];
    // Save wallet addresses info to disk
    ls.setItem('walletAddresses', JSON.stringify(DW.WALLET_ADDRESSES));
    // Re-encrypt the wallet with the last known valid password
    encryptWallet(getWalletPassword(), true);
}

// Handle returning the information from DW.WALLET_ADDRESSES for a given address
function getWalletAddressInfo( address ){
    var info = false;
    DW.WALLET_ADDRESSES.forEach(function(item){
        if(item.address==address)
            info = item;
    });
    return info;
}

// Handle updating wallet address labels (friendly names)
function setWalletAddressLabel( address, label ){
    DW.WALLET_ADDRESSES.forEach(function(item, idx){
        if(item.address==address)
            DW.WALLET_ADDRESSES[idx].label = label;
    });
    // Save the label info to disk
    DW.WALLET_ADDRESS_LABEL = label;
    ls.setItem('walletAddressLabel', label);
    // Save updated wallet addresses array to disk
    ls.setItem('walletAddresses', JSON.stringify(DW.WALLET_ADDRESSES));
}

// Handle setting the wallet network (1=mainnet/2=testnet)
function setWalletNetwork(network, load=false){
    ls.setItem('walletNetwork', network);
    DW.WALLET_NETWORK = network;
    // Reset exchange/market/asset/reputation info
    DW.EXCHANGE_MARKETS = {};
    DW.DISPENSERS       = {};
    DW.ASSET_INFO       = {};
    DW.ASSET_INFO_REQUESTS = {};
    DW.REPUTATION_INFO  = {};
    // Update the explorer API url
    setExplorerAPI(network);
    // Set current address to first address in wallet
    setWalletAddress(getWalletAddress(0), load);
}

// Handle adding private key to wallet
function addWalletPrivkey(key){
    // Verify that the private key is added
    var net     = DW.WALLET_NETWORK,                // Numeric
        network = (net==2) ? 'testnet' : 'mainnet', // Text
        bcName  = (network=='testnet') ? 'dogetestnet' : 'dogemainnet', // Network name in bitcore
        bcNet   = bc.Networks[bcName], // Bitcore Network
        ls      = localStorage,
        address = false;
   // Try to generate a public key and address using the key
    try {
        privkey = new bc.PrivateKey.fromWIF(key);
        pubkey  = privkey.toPublicKey();
        address = pubkey.toAddress(bcNet).toString();
    } catch (e){
        console.log('error : ',e);
    }
    // Add wallet to address
    if(address){
        // Check if the address has alreaday been added to the list
        var found = false,
            cnt   = 0;
        DW.WALLET_ADDRESSES.forEach(function(item){
            if(item.address==address)
                found = true;
            if(item.network==net && item.type==2)
                cnt++;
        });
        if(!found){
            // Add the address to the wallet 
            addWalletAddress(network, address, 'Imported Address #' + (cnt + 1), 2, null);
            // Save wallet addresses info to disk
            ls.setItem('walletAddresses', JSON.stringify(DW.WALLET_ADDRESSES));
            // Add address and private key to keys array
            DW.WALLET_KEYS[address] = key;
            // Re-encrypt the wallet with the last known valid password
            encryptWallet(getWalletPassword(), true);
        }
    }
    return address;
}

// Validate wallet password
function isValidWalletPassword( password ){
    var p = ls.getItem('walletPassword'),
        d = false;
    // Try to decrypt the encrypted password using the given password
    try {
        d = CryptoJS.AES.decrypt(p, String(password)).toString(CryptoJS.enc.Utf8);
    } catch(e){
    }
    if(d==password)
        return true
    return false;
}

// Validate wallet passphrase
function isValidWalletPassphrase( passphrase, isBip39=false ){
    var arr   = passphrase.trim().split(" "),
        valid = true;
    if(arr.length<12)
        valid = false;
    for(var i=0;i<arr.length;i++){
        if(isBip39){
            if($.inArray(arr[i], bip39.wordlists.english)==-1)
                valid = false;
        } else {
            if($.inArray(arr[i], Mnemonic.words)==-1)
                valid = false;
        }
    }
    return valid;
}

// Validate address
function isValidAddress(addr){
    var net    = (DW.WALLET_NETWORK==2) ? 'testnet' : 'mainnet';
        bcName = (net=='testnet') ? 'dogetestnet' : 'dogemainnet', // Network name in bitcore
        bcNet  = bc.Networks[bcName]; // Bitcore Network
    // update network (used in DWBitcore)
    NETWORK  = bcNet;
    if(DWBitcore.isValidAddress(addr))
        return true;
    return false;
}

// Validate if we are running in nwjs or not
function is_nwjs(){
    try{
        return (typeof require('nw.gui') !== "undefined");
    } catch (e){
        return false;
    }
}

// Display correct wallet options based on wallet status
function updateWalletOptions(){
    // Handle updating lock/unlock icon based on state
    var icon = $('#lock > i'),
        lock = $('#lock');
    if(!ss.getItem('wallet')){
        icon.removeClass('fa-unlock').addClass('fa-lock');
        lock.attr('data-original-title','Unlock Wallet');
    } else {
        icon.removeClass('fa-lock').addClass('fa-unlock');
        lock.attr('data-original-title', 'Lock Wallet');
    }
    // Handle updating the settings screen
    $('#settings-address').val(DW.WALLET_ADDRESS);
    $('#settings-network').val(DW.WALLET_NETWORK);
    $('#settings-address-label').val(DW.WALLET_ADDRESS_LABEL);
    // Handle updating footer info
    var net   = (DW.WALLET_NETWORK==2) ? 'testnet' : 'mainnet',
        last  = ls.getItem('networkInfoLastUpdated') || '',
        block = (DW.NETWORK_INFO.network_info && DW.NETWORK_INFO.network_info[net] && typeof DW.NETWORK_INFO.network_info[net].block_height !== 'undefined') ? Number(DW.NETWORK_INFO.network_info[net].block_height) : NaN,
        displayBlock = isFinite(block) ? numeral(block).format('0,0') : 'NA';
    if(shouldRefreshNetworkInfo(last, Date.now()))
        last = '';
    $('.footer-current-block').text('Block ' + displayBlock);
    if(last=='')
        $('.footer-last-updated').text('Last updated NA');
    else {
        var lastSeconds = Number(last.substr(0,last.length-3));
        $('.footer-last-updated').empty().append(document.createTextNode('Last updated ')).append($('<span>').attr('data-livestamp', isFinite(lastSeconds) ? lastSeconds : '').addClass('nowrap'));
    }
    $('.footer-current-price').text('$' + numeral(getAssetPrice('XDP')).format('0,0.00') + ' USD');
    var info = getWalletAddressInfo(DW.WALLET_ADDRESS),
        canAccess = canAccessWalletAddress(DW.WALLET_ADDRESS);
    if(info.type==3){
        $('#action-view-privkey').hide();
        $('#action-send').hide();
        $('#action-sign-message').hide();
        $('#action-sign-transaction').hide();
        $('#action-dividend').hide();
        $('#action-broadcast-message').hide();
        $('#header-token-actions').hide();
        $('#action-asset-create').hide();
        $('#action-asset-description').hide();
        $('#action-asset-supply').hide();
        $('#action-asset-transfer').hide();
        $('#action-asset-lock').hide();
    } else {
        $('#action-view-privkey').show();
        $('#action-send').show();
        $('#action-sign-message').show();
        $('#action-sign-transaction').show();
        $('#action-dividend').show();
        $('#action-broadcast-message').show();
        $('#header-token-actions').show();
        $('#action-asset-create').show();
        $('#action-asset-description').show();
        $('#action-asset-supply').show();
        $('#action-asset-transfer').show();
        $('#action-asset-lock').show();
    }
    // Indexed legacy records must match the active seed before sensitive actions are enabled.
    if(!canAccess){
        $('#action-view-privkey').hide();
        $('#action-send').hide();
        $('#action-sign-message').hide();
        $('#action-sign-transaction').hide();
    }
}

// Handle looking up asset price from DW.NETWORK_INFO
function getAssetPrice(id, full){
    var price = false;
    for(var key in DW.NETWORK_INFO.currency_info){
        var item = DW.NETWORK_INFO.currency_info[key];
        if(item.id==id||item.symbol==id||name==id){
            if(full)
                price = item;
            else
                price = item.price_usd;
        }
    }
    return price;
}

// Handle retrieving asset information from explorer and handing the data to a callback function
// We cache the information between blocks to reduce the number of duplicate API calls
function getAssetInfo(asset, callback, force, errorCallback){
    var net    = (DW.WALLET_NETWORK==2)  ? 'testnet' : 'mainnet',
        block  = (DW.NETWORK_INFO.network_info && DW.NETWORK_INFO.network_info[net] && typeof DW.NETWORK_INFO.network_info[net].block_height !== 'undefined') ? DW.NETWORK_INFO.network_info[net].block_height : 1,
        data   = DW.ASSET_INFO[asset] || false,
        last   = (data) ? data.block : 0,
        update = (!data || block > last || data.init || force) ? true : false,
        key    = net + ':' + asset,
        requests = DW.ASSET_INFO_REQUESTS || (DW.ASSET_INFO_REQUESTS = {});
    if(update){
        var pending = requests[key];
        if(pending){
            if(typeof callback === 'function')
                pending.callbacks.push(callback);
            if(typeof errorCallback === 'function')
                pending.errorCallbacks.push(errorCallback);
            return pending.request;
        }
        pending = {
            callbacks: (typeof callback === 'function') ? [callback] : [],
            errorCallbacks: (typeof errorCallback === 'function') ? [errorCallback] : [],
            request: null
        };
        requests[key] = pending;
        var fail = function(args){
            if(requests[key] !== pending)
                return;
            delete requests[key];
            delete DW.ASSET_INFO[asset];
            pending.errorCallbacks.forEach(function(fn){ fn.apply(null, args || []); });
        };
        var request = $.getJSON( DW.EXPLORER_API + '/api/asset/' + asset, function( o ){
            if(!o || o.error){
                fail([o]);
                return;
            }
            if(requests[key] !== pending)
                return;
            o.block = block;
            o.collapsed = data && data.collapsed;
            DW.ASSET_INFO[asset] = o;
            delete requests[key];
            pending.callbacks.forEach(function(fn){ fn(o); });
        });
        pending.request = request;
        request.fail(function(){ fail(arguments); });
        return request;
    } else {
        if(typeof callback === 'function')
            callback(data);
    }
}


// Handle retrieving asset reputation info from coindaddy and handing the data to a callback function
// We cache the information between blocks to reduce the number of duplicate API calls
function getAssetReputationInfo(asset, callback, force){
    var net    = (DW.WALLET_NETWORK==2)  ? 'testnet' : 'mainnet',
        block  = (DW.NETWORK_INFO.network_info) ? DW.NETWORK_INFO.network_info[net].block_height : 1,
        data   = DW.REPUTATION_INFO[asset] || false,
        last   = (data) ? data.block : 0,
        update = (block > last || force) ? true : false;
    // Initialize the asset data cache
    if(!DW.REPUTATION_INFO[asset])
        DW.REPUTATION_INFO[asset] = {}
    if(update){
        $.getJSON('https://reputation.coindaddy.io/api/asset/xdp/' + asset, function( data ){
            data.block = block;
            DW.REPUTATION_INFO[asset] = data;
            if(typeof callback === 'function')
                callback(data);
        });
    } else {
        callback(data);
    }
}

// Check if wallet price/balance info should be updated
function checkUpdateWallet(){
    updateNetworkInfo();
    checkDogepayTransactions();  
    var addr = getWalletAddress();
    if(addr){
        updateWalletBalances(addr);
        updateWalletHistory(addr);
        if(typeof updateDispensersLists === 'function')
            updateDispensersLists();
    }
    checkAutoLock();
};



// Check if we should auto-lock wallet based on the users preferences
function checkAutoLock(){
    // If wallet is encrypted, unlocked, auto-lock is enabled, and we are past the auto-lock time, then lock the wallet
    if(DW.WALLET_ENCRYPTED && ss.getItem('wallet') && DW.WALLET_AUTOLOCK>0 && (DW.WALLET_LAST_UNLOCKED + (DW.WALLET_AUTOLOCK * 60 * 1000)) < Date.now()){
        lockWallet();
        updateWalletOptions();
    }
}

// Handle checking for special tokens to enable access to features
// Check access each time a feature is accessed instead of setting a localStorage flag (make it a pain to access feature without access token)
function checkTokenAccess(feature){
    var assets = ['XCHAINPEPE','FULLACCESS'],
        access = false;
    // Loop through all addresses except watch-only addresses (ownership not proven)
    DW.WALLET_ADDRESSES.forEach(function(item){
        if(item.type!=3){
            DW.WALLET_BALANCES.forEach(function(itm){
                if(itm.address==item.address){
                    itm.data.forEach(function(balance){
                        if(assets.indexOf(balance.asset)!=-1 && parseFloat(balance.quantity)>=1)
                            access = true;
                    });
                }
            });
        }
    });
    return access;
}

// Handle verifying that we have wallet seed available for DOGEpay transactions
function checkDogepayAuth(){
    // console.log('checkDogepayAuth DW.DOGEPAY_ORDERS=',DW.DOGEPAY_ORDERS);
    var enabled = false;
    $.each(['mainnet','testnet'],function(ndx, network){
        $.each(DW.DOGEPAY_ORDERS[network], function(address, orders){
            $.each(orders, function(order, autopay){
                if(autopay==1)
                    enabled = true;
            });
        });
    });
    // If Auto-DOGEpay is enabled, make sure we have unlocked wallet available
    var a = ss.getItem('dogepayWallet'),
        b = ss.getItem('wallet');
    if(enabled && a==null){
        if(b){
            ss.setItem('dogepayWallet',b);
        } else {
            dialogEnableDogepay();
        }
    }
}

// Check the status of any dogepay transactions
function checkDogepayTransactions( force ){
    // console.log('checkDogepayTransactions');
    var ls   = localStorage,
        last = ls.getItem('dogepayLastUpdated') || 0,
        ms   = 60000,  // 1 minute
        save = false;
    // Handle requesting updated order match information
    if((parseInt(last) + ms)  <= Date.now() || force ){
        $.each(['mainnet','testnet'], function(idx, network){
            $.each(DW.DOGEPAY_ORDERS[network],  function(address, orders){
                // Only request data if we have orders to monitor
                if(Object.keys(orders).length){
                    // Set Explorer url
                    var info = DW.WALLET_SERVER_INFO[network],
                        host = ((info.api_ssl) ? 'https' : 'http') + '://' + info.api_host;
                        url  = host + '/api/order_matches/' + address;
                    // Request order match data for the given address
                    $.getJSON(url, function(o){
                        if(!o.error){
                            $.each(o.data,function(ndx,data){
                                $.each(orders, function(order, autopay){
                                    // Find any pending order matches that we care about
                                    if(data.status=='pending' && (data.tx0_hash==order||data.tx1_hash==order)){
                                        var tx  = (data.tx0_hash==order) ? data.tx1_hash : data.tx0_hash,           // tx hash of the other side of the order match
                                            src = (data.tx0_hash==order) ? data.tx0_address : data.tx1_address;     // source address for our order
                                        // Initialize the DOGEPAY objects if needed
                                        if(!DW.DOGEPAY_QUEUE[network])
                                            DW.DOGEPAY_QUEUE[network] = [];
                                        if(!DW.DOGEPAY_MATCHES[network])
                                            DW.DOGEPAY_MATCHES[network] = {};
                                        if(!DW.DOGEPAY_MATCHES[network][order])
                                            DW.DOGEPAY_MATCHES[network][order] = [];
                                        // Detect any orders we have not already seen
                                        if(DW.DOGEPAY_MATCHES[network][order].indexOf(tx)==-1){
                                            // Add tx hash to DOGEPAY_MATCHES so we know we have already detected this transaction
                                            DW.DOGEPAY_MATCHES[network][order].push(tx);
                                            // Add tx info to DOGEPAY_QUEUE so we can process
                                            data.autopay = autopay;
                                            data.source  = src;
                                            DW.DOGEPAY_QUEUE[network].push(data);
                                            // Set flag to indicate we should save updated data
                                            save = true;
                                        }
                                    }
                                });
                            });
                            // Save updated data to disk
                            if(save){
                                ls.setItem('dogepayMatches',JSON.stringify(DW.DOGEPAY_MATCHES));
                                ls.setItem('dogepayQueue',JSON.stringify(DW.DOGEPAY_QUEUE));
                            }
                            // Handle processing any DOGEpay transaction
                            processDogepayQueue();
                        }
                    });
                }
            });
        });
        ls.setItem('dogepayLastUpdated', Date.now());
    } else {
        // Handle processing any DOGEpay transactions in the queue
        processDogepayQueue();
    }
}

// Handle cleaning up DOGEPAY data
// - removes expired order matches from DW.DOGEPAY_QUEUE 
// - removes expired order match data from DW.DOGEPAY_MATCHES
// - removes expired orders from DW.DOGEPAY_ORDERS
function cleanupDogepay(){
    // console.log('cleanupDogepayQueue DW.DOGEPAY_QUEUE=',DW.DOGEPAY_QUEUE);
    var last = ls.getItem('dogepayLastCleanup') || 0,
        ms   = 3600000; // 60 minutes
    // Loop through queue and process
    $.each(['mainnet','testnet'], function(ndx, network){
        // Remove expired order matches from the queue
        var arr = [],
            len = (DW.DOGEPAY_QUEUE[network]) ? DW.DOGEPAY_QUEUE[network].length : 0;
        $.each(DW.DOGEPAY_QUEUE[network], function(idx, o){
            var networkInfo = DW.NETWORK_INFO.network_info && DW.NETWORK_INFO.network_info[network];
            if(!networkInfo || !isFinite(Number(networkInfo.block_height)) || Number(networkInfo.block_height) < o.expire_index)
                arr.push(o);
        });
        DW.DOGEPAY_QUEUE[network] = arr;
        // Save to disk if we detected any changes 
        if(len!=arr.length)
            ls.setItem('dogepayQueue',JSON.stringify(DW.DOGEPAY_QUEUE));
        // Remove expired orders from DOGEPAY_ORDERS and DOGEPAY_MATCHES
        if((parseInt(last) + ms)  <= Date.now()){
            var host = getExplorerAPI(network);
            $.each(DW.DOGEPAY_ORDERS[network], function(address, orders){
                $.each(orders, function(order, autopay){
                    $.getJSON( host + '/api/tx/' + order, function(data){
                        // Remove order if tx is mined and status is anything other than 'open'
                        if(data && data.block_index && data.status && data.status!='open')
                            removeFromDogepayOrders(order);
                    });
                });
            });
            // Save last time we ran order expiration check
            ls.setItem('dogepayLastCleanup', Date.now());
        }
    });
}

// Handle locating and removing a specific order from future monitoring
function removeFromDogepayOrders(order_hash){
    // console.log('removeFromDogepayOrders order_hash=',order_hash);
    $.each(['mainnet','testnet'], function(ndx, network){
        // Remove order data from DW.DOGEPAY_ORDERS
        $.each(DW.DOGEPAY_ORDERS[network], function(address, orders){
            var obj = {};
            $.each(orders, function(order, autopay){
                if(order!=order_hash)
                    obj[order] = autopay;
            });
            DW.DOGEPAY_ORDERS[network][address] = obj;
        });
        // Remove order data from DW.DOGEPAY_MATCHES
        $.each(DW.DOGEPAY_MATCHES[network], function(order, matches){
            if(DW.DOGEPAY_MATCHES[network][order])
                delete DW.DOGEPAY_MATCHES[network][order];
        });
    });
    // Save updated data to disk
    ls.setItem('dogepayOrders',JSON.stringify(DW.DOGEPAY_ORDERS));
    ls.setItem('dogepayMatches',JSON.stringify(DW.DOGEPAY_MATCHES));
}

// Handle locating and removing a specific order from the queue
function removeFromDogepayQueue(tx0_hash, tx1_hash){
    // console.log('removeFromDogepayQueue x0_hash, tx1_hash=',x0_hash, tx1_hash);
    $.each(['mainnet','testnet'], function(ndx, network){
        $.each(DW.DOGEPAY_QUEUE[network], function(idx, o){
            if((o.tx0_hash==tx0_hash && o.tx1_hash==tx1_hash)||o.tx0_hash==tx1_hash && o.tx1_hash==tx0_hash){
                DW.DOGEPAY_QUEUE[network].splice(idx,1);
                // Save the updated queue to disk and bail out
                ls.setItem('dogepayQueue',JSON.stringify(DW.DOGEPAY_QUEUE));
                return false;
            }
        });
    });
}

// Handle processing DOGEPayment queue one item at a time
function processDogepayQueue(){
    // console.log('processDogepayQueue DW.DOGEPAY_QUEUE=',DW.DOGEPAY_QUEUE);
    cleanupDogepay();
    // Set placeholder to hold data on first manual dogepay tx 
    var data = false,
        a    = ss.getItem('wallet'),
        b    = ss.getItem('dogepayWallet');
    // Loop through queue and process any valid order matches
    $.each(['mainnet','testnet'], function(ndx, network){
        $.each(DW.DOGEPAY_QUEUE[network], function(idx, o){
            if(o.autopay && (a||b)){
                autoDogepay(network, o);
            } else {
                data = o;
                data.network = network; 
                return false; // bail out on first match
            }
        });
    });
    // If we detected a transaction which needs manual processing, display the dialog box to the user
    if(data){
        // Check if the DOGEPay dialog box is visible... if so, bail out
        if($('#dogepay-form').length)
            return;
        DW.DIALOG_DATA = data;
        dialogDOGEpay(false);
    }
}

// Handle automatically generating/signing/broadcasting a DOGEpay transaction 
function autoDogepay(network, o){
    // console.log('autoDogepay network, o=', network, o);
    var a       = ss.getItem('wallet'),
        b       = ss.getItem('dogepayWallet'),
        c       = false, // Flag to indicate if we should delete wallet after tx
        id      = o.tx0_hash + '_' + o.tx1_hash,
        fee_sat = 100000000;
    if(!(a||b) || !DogeWalletDex.claimDogepay(DW.DOGEPAY_INFLIGHT, network, o))
        return;
    // Check status of the wallet and hot-swap wallet into place if needed
    if(a==null){
        ss.setItem('wallet',b);
        c = true;
    }
    // Handle automatically creating/signing/broadcasting the DOGEpay tx
    cpDogepay(network, o.source, id, fee_sat, function(tx){
        if(!DogeWalletDex.completeDogepay(DW.DOGEPAY_INFLIGHT, network, o))
            return;
        // Only proceed if we have a valid tx hash for the broadcast tx... otherwise leave in queue so we can try again
        if(tx){
            dialogMessage('<i class="fa fa-lg fa-check"></i> DOGEPay Successful', '<center>Your DOGE payment has been broadcast to the network and your order should complete shortly.' +
                          '<br/><br/><a class="btn btn-success" href="' + escapeHtmlAttribute(safeExplorerUrl('tx', tx)) + '" target="_blank">View Transaction</a></center>');
            // Remove the order match from the queue and check the queue again after a brief delay
            removeFromDogepayQueue(o.tx0_hash, o.tx1_hash);
            setTimeout(function(){ processDogepayQueue(); },1000);
        }
        // Handle removing the wallet if needed
        if(c)
            ss.removeItem('wallet');
    });      
}

// Handle loading address balance data, saving to memory, and passing to a callback function
function updateBalances(address, page, full, callback){
    var page  = (page) ? page : 1,
        limit = 500, // max records returned by explorer
        count = (page==1) ? 0 : ((page-1)*limit),
        url   = DW.EXPLORER_API + '/api/balances/' + address;
    $.getJSON(url + '/' + page + '/' + limit, function(o){
        if(o.data){
            o.data.forEach(function(item){
                DW.TEMP_BALANCES.data.push(item);
            });
            count += o.data.length;
        }
        // If a full update was requested, keep updating
        if(full && count < o.total){
            updateBalances(address, page+1, true, callback);
            return;
        }
        if(typeof callback === 'function')
            callback(DW.TEMP_BALANCES, address);
    });
}

// Handle updating DOGE balance from external source with multiple failovers
function updateDOGEBalance(address, callback){
    // Main API - Blockcypher
    getDOGEBalance(address, 'blockcypher', function(bal){
        if(typeof bal === 'number'){
            callback(bal)
        } else {
            // Failover #1 - Dogechain
            getDOGEBalance(address, 'dogechain', function(bal){
                if(typeof bal === 'number'){
                    callback(bal)
                } else {
                    callback(0);
                }
            });
        }
    });
}

// Handle getting DOGE balance (in satoshis) from various sources
function getDOGEBalance(address, source, callback){
    var addr = (address) ? address : DW.WALLET_ADDRESS,
        bal  = false; // DOGE Balance or false for failure
    // BlockCypher (mainnet only)
    if(source=='blockcypher'){
        var url = (DW.WALLET_NETWORK==1) ? 'https://api.blockcypher.com/v1/doge/main/addrs/' + addr + '/balance' : '';
        $.getJSON(url, function( o ){
            if(typeof o.balance === 'number')
                bal = o.balance + o.unconfirmed_balance;
        }).always(function(){
            callback(bal);
        });
    // Dogechain (mainnet only)
    } else if(source=='dogechain'){
        var url = (DW.WALLET_NETWORK==1) ? 'https://dogechain.info/api/v1/address/balance/' + addr : '';
        $.getJSON(url, function( o ){
            if(typeof o.confirmed_balance === 'number')
                bal = o.confirmed_balance + o.mempool_balance;
            // Read the current API shape: {"balance":"6.08555208","confirmed":...,"success":1}, in DOGE.
            else if(o && o.success==1 && isFinite(getSatoshis(o.balance, true)))
                bal = getSatoshis(o.balance, true);
        }).always(function(){
            callback(bal);
        });
    } else {
        callback(bal);
    }
}

// Keep the two protocol assets first without changing the order of other assets
function orderAssetBalances(balances){
    var doge      = [],
        xdp       = [],
        remaining = [];
    (balances || []).forEach(function(item){
        if(item && item.asset=='DOGE')
            doge.push(item);
        else if(item && item.asset=='XDP')
            xdp.push(item);
        else
            remaining.push(item);
    });
    return doge.concat(xdp, remaining);
}

// Update address balances
function updateWalletBalances( address, force ){
    var addr  = (address) ? address : DW.WALLET_ADDRESS,
        info  = getAddressBalance(addr) || {},
        last  = info.lastUpdated || 0,
        ms    = 300000, // 5 minutes
        doge  = false, // Flag to indicate if DOGE update is done
        xdp   = false;  // Flag to indicate if XDP update is done
    // Handle updating DOGE and XDP asset balances
    if((parseInt(last) + ms)  <= Date.now() || force){
        // console.log('updating wallet balances');
        // Callback to handle saving data when we are entirely done 
        var doneCb = function(){
            var info = DW.TEMP_BALANCES;
            if(doge && xdp){
                // Sort the remaining assets alphabetically before pinning DOGE and XDP
                info.data.sort(function(a,b){
                    var strA = (a.asset_longname && a.asset_longname!='') ? a.asset_longname : a.asset,
                        strB = (b.asset_longname && b.asset_longname!='') ? b.asset_longname : b.asset;
                    if(strA < strB)
                        return -1;
                    if(strA > strB)
                        return 1;
                    return 0;
                });
                info.data = orderAssetBalances(info.data);
                var arr = [info];
                DW.WALLET_BALANCES.forEach(function(item){
                    if(item.address!=addr)
                        arr.push(item);
                });
                DW.WALLET_BALANCES = arr;
                ls.setItem('walletBalances',JSON.stringify(DW.WALLET_BALANCES));
                updateBalancesList();
            }
        }
        // Define default record
        DW.TEMP_BALANCES = {
            address: addr,
            data: [],
            lastUpdated: Date.now()
        }
        // Get DOGE/XDP currency info
        var doge_info = getAssetPrice('DOGE',true),
            xdp_info  = getAssetPrice('XDP',true);
        // Update asset balances
        updateBalances(address, 1, true, function(){
            xdp = true; // Flag to indicate we are done with XDP update
            doneCb();
        });
        // Update DOGE Balance
        updateDOGEBalance(address, function(sat){
            var qty = numeral(sat * 0.00000001).format('0.00000000');
            DW.TEMP_BALANCES.data.push({
                asset: "DOGE",
                asset_longname: '',
                estimated_value: {
                    doge: numeral(qty).format('0.00000000'),
                    usd: (doge_info && isFinite(Number(doge_info.price_usd))) ? numeral(Number(doge_info.price_usd) * qty).format('0.00') : '',
                    xdp: (xdp_info && Number(xdp_info.price_doge) > 0) ? numeral(Number(String(qty).replace(/,/g,'')) / Number(xdp_info.price_doge)).format('0.00000000') : '',
                },
                quantity: qty
            });
            doge = true; // Flag to indicate we are done with DOGE update
            doneCb();
        });
    }
}

// Handle updating DOGE history from external source with multiple failovers
function updateDOGEHistory(address, callback){
    // Main API - Blockcypher
    getDOGEHistory(address, 'blockcypher', function(txs){
        if(txs instanceof Array){
            callback(txs)
        } else {
            // Failover #1 - Chain.so (no longer works... paid API)
            // getDOGEHistory(address, 'chain.so', function(txs){
            //     if(txs instanceof Array){
            //         callback(txs)
            //     } else {
            //         callback([]);
            //     }
            // });
        }
    });
}

// Handle getting DOGE transaction history from various sources
function getDOGEHistory(address, source, callback){
    var addr = (address) ? address : DW.WALLET_ADDRESS,
        data = false; // Array of history transactions
    // BlockCypher - Last 50 transactions
    if(source=='blockcypher'){
        var url = (DW.WALLET_NETWORK==1) ? 'https://api.blockcypher.com/v1/doge/main/addrs/' + addr + '/full?limit=50' : '';
        $.getJSON(url, function( o ){
            if(o.txs){
                data = [];
                o.txs.forEach(function(tx){
                    var quantity = '0.00000000';
                    // If first input is our address, assume this is a send
                    if(tx.inputs[0].addresses && tx.inputs[0].addresses[0]==addr){
                        quantity = '-' + numeral(tx.total * 0.00000001).format('0.00000000');
                    } else {
                        // If our address is included in an output, assume it is a receive
                        tx.outputs.forEach(function(out){
                            var found = false;
                            if(out.addresses){
                                out.addresses.forEach(function(addr2){
                                    if(addr2==addr)
                                        quantity = numeral(out.value * 0.00000001).format('0.00000000');
                                })
                            }
                        });
                    }
                    data.push({
                        hash: tx.hash,
                        timestamp: moment(tx.confirmed,["YYYY-MM-DDTH:m:s.SSSS[Z]"]).unix(),
                        quantity: quantity
                    });
                });
            }
        }).always(function(){
            callback(data);
        });
    }
}

// Update address history information
function updateWalletHistory( address, force ){
    // console.log('updateWalletHistory address, force=',address, force);
    var addr  = (address) ? address : DW.WALLET_ADDRESS,
        info  = getAddressHistory(addr) || {},
        last  = info.lastUpdated || 0,
        ms    = 300000; // 5 minutes
    var status = {
        doge: false,   // Flag to indicate if DOGE update is done
        xdp: false,    // Flag to indicate if XDP update is done
        mempool: false // Flag to indicate if mempool update is done
    }
    // Handle updating DOGE and XDP transaction history
    if((parseInt(last) + ms)  <= Date.now() || force){
        // console.log('updating wallet history');
        // Callback to handle saving data when we are entirely done 
        var doneCb = function(){
            var done = (status.doge && status.xdp && status.mempool) ? true : false;
            // Handle sorting/saving the history information
            if(done){
                // Sort the history by timestamp, newest first
                info.data.sort(function(a,b){
                    if(a.timestamp < b.timestamp)
                        return 1;
                    if(a.timestamp > b.timestamp)
                        return -1;
                    return 0;
                });
                var arr = [info];
                DW.WALLET_HISTORY.forEach(function(item){
                    if(item.address!=addr)
                        arr.push(item);
                });
                DW.WALLET_HISTORY = arr;
                ls.setItem('walletHistory',JSON.stringify(DW.WALLET_HISTORY));
                updateHistoryList();
            }
        }
        // Define default record
        var info = {
            address: addr,
            data: [],
            lastUpdated: Date.now()
        }
        // Function to handle adding/updating transaction history records
        var addTransaction = function(data){
            // console.log('addTransaction data=',data);
            var record = {},
                arr    = [];
            info.data.forEach(function(item, idx){
                if(item.tx==data.tx)
                    record = item;
                else 
                    arr.push(item);
            });
            // Bail out if this is already a known DOGE transaction
            if(data.asset=='DOGE' && typeof record.tx!== 'undefined')
                return;
            // Add the data to the array and save arr to info.data
            arr.push(data);
            info.data = arr;
        }
        // Handle updating DOGE history
        updateDOGEHistory(addr, function(txs){
            if(txs instanceof Array){
                txs.forEach(function(tx){
                    addTransaction({
                        type: 'send',
                        tx: tx.hash,
                        asset: 'DOGE',
                        asset_longname: '', 
                        quantity: tx.quantity,
                        timestamp: tx.timestamp
                    });                    
                });
            }
            status.doge = true; // Flag to indicate we are done with DOGE update
            doneCb();
        });
        // Handle updating XDP Transactions
        $.each(['/api/history/', '/api/mempool/'], function(idx, endpoint){
            $.getJSON(DW.EXPLORER_API + endpoint + addr, function( data ){
                data.data.forEach(function(item){
                    var quantity = item.quantity,
                        tstamp   = item.timestamp,
                        asset    = item.asset,
                        tx_type  = String(item.tx_type).toLowerCase(),
                        longname = item.asset_longname;
                    if(tx_type=='bet'){
                        asset    = 'XDP';
                        quantity = item.wager_quantity;
                    } else if(tx_type=='burn'){
                        asset    = 'DOGE';
                        quantity = item.burned;
                    } else if(tx_type=='order'){
                        asset    = item.get_asset,
                        longname = item.get_asset_longname,
                        quantity = item.get_quantity;
                    } else if(tx_type=='order'){
                        asset    = item.get_asset,
                        longname = item.get_asset_longname,
                        quantity = item.get_quantity;
                    } else if(tx_type=='send'){
                        if(item.source==address)
                            quantity = '-' + quantity;
                    } else if(tx_type=='sweep'){
                        asset    = item.source;
                    }
                    addTransaction({
                        type: tx_type,
                        tx: item.tx_hash,
                        asset: asset,
                        asset_longname: longname, 
                        quantity: quantity,
                        timestamp: tstamp
                    });
                });
                if(idx==0)
                    status.xdp = true;     // Flag to indicate we are done with XDP update
                if(idx==1)
                    status.mempool = true; // Flag to indicate we are done with mempool update
                doneCb();
            });
        });
    }
}

// Handle checking balances info for a given address 
// Optionally you can specify an asset to get back just that balance
function getAddressBalance(address, asset=''){
    var info = false;
    DW.WALLET_BALANCES.forEach(function(item){
        if(item.address==address){
            if(asset==''){
                info = item
            } else {
                item.data.forEach(function(itm){
                    if(itm.asset==asset||itm.asset_longname==asset)
                        info = itm;
                });
            }
        }
    });
    return info;
}

// Handle checking history info for a given address 
function getAddressHistory(address, asset=''){
    var info = false;
    DW.WALLET_HISTORY.forEach(function(item){
        if(item.address==address){
            if(asset==''){
                info = item
            } else {
                item.data.forEach(function(itm){
                    if(itm.asset==asset||itm.asset_longname==asset)
                        info = itm;
                });
            }
        }
    });
    return info;
}

// Determine whether cached network information is missing, stale, or invalid
function shouldRefreshNetworkInfo(last, now){
    var timestamp = Number(last),
        maxAge = 300000; // 5 minutes
    return !isFinite(timestamp) || timestamp <= 0 || timestamp > now || timestamp + maxAge <= now;
}

// Handle updating basic wallet information via a call to explorer API
function updateNetworkInfo( force ){
    var last = ls.getItem('networkInfoLastUpdated') || 0;
    if(DW.NETWORK_INFO_RETRY_TIMER && !force)
        return;
    if(shouldRefreshNetworkInfo(last, Date.now()) || force ){
        // DOGE/USD Price
        var request = $.getJSON( DW.EXPLORER_API + '/api/network', function( data ){
            if(data){
                DW.NETWORK_INFO = data;
                ls.setItem('networkInfo',JSON.stringify(data));
                ls.setItem('networkInfoLastUpdated', Date.now());
                DW.NETWORK_INFO_RETRY_DELAY = 5000;
                if(DW.NETWORK_INFO_RETRY_TIMER){
                    clearTimeout(DW.NETWORK_INFO_RETRY_TIMER);
                    DW.NETWORK_INFO_RETRY_TIMER = null;
                }
                updateWalletOptions();
            }
        });
        if(request && typeof request.fail === 'function'){
            request.fail(function(){
                if(DW.NETWORK_INFO_RETRY_TIMER)
                    return;
                var delay = Number(DW.NETWORK_INFO_RETRY_DELAY) || 5000;
                DW.NETWORK_INFO_RETRY_DELAY = Math.min(delay * 2, 300000);
                DW.NETWORK_INFO_RETRY_TIMER = setTimeout(function(){
                    DW.NETWORK_INFO_RETRY_TIMER = null;
                    updateNetworkInfo(true);
                }, delay);
            });
        }
    }
}

// Display error message and run callback (if any)
function cbError(o, msg, callback){
    var error = getCpErrorMessage(o, msg);
    dialogMessage(null, error, true, true, function(){
        // Clear out transaction status after user clicks OK
        updateTransactionStatus('clear');
    });
    if(typeof callback === 'function')
        callback();
}

// Convert an amount to satoshis
function getSatoshis(amount, divisible){
    if(typeof divisible === 'boolean')
        return DogeWalletDex.toProtocolQuantity(amount, divisible);
    var num = numeral(amount);
    if(/\./.test(amount))
        num.multiply(100000000);
    return parseInt(num.format('0'));
}


// Handle checking if addresses is bech32
function isBech32(addr) {
    try {
        bitcoinjs.address.fromBech32(addr)
        return true
    } catch (e) {
        return false
    }
}

// Handle checking if script is P2SH encoded
function isP2SH(script){
    if(script instanceof Uint8Array){
        var scriptDecompile = bitcoinjs.script.decompile(script);
        if (scriptDecompile.length == 9){
            if((scriptDecompile[1] == bitcoinjs.opcodes.OP_DROP) &&
               (scriptDecompile[3] == bitcoinjs.opcodes.OP_CHECKSIGVERIFY) &&
               (scriptDecompile[scriptDecompile.length-4] == bitcoinjs.opcodes.OP_DROP) &&
               (scriptDecompile[scriptDecompile.length-3] == bitcoinjs.opcodes.OP_DEPTH) &&
               (scriptDecompile[scriptDecompile.length-2] == 0) &&
               (scriptDecompile[scriptDecompile.length-1] == bitcoinjs.opcodes.OP_EQUAL)){
                return true;
            }
        }
    }
    return false;
}


// Get public key for a given network and address
function getPublicKey(network, address){
    var privkey = getPrivateKey(network, address);
    if(!privkey)
        return false;
    return bc.PrivateKey.fromWIF(privkey).toPublicKey().toString();
}

// Get private key for a given network and address
function getPrivateKey(network, address, prepend=false){
    var info = getWalletAddressInfo(address);
    if(info && parseInt(info.type)==3)
        return false;
    var wallet = getWallet(),
        net    = (network=='testnet') ? 'testnet' : 'mainnet',
        priv   = false,
        prependStr = 'p2wpkh:',
        bcName = (net=='testnet') ? 'dogetestnet' : 'dogemainnet', // Network name in bitcore
        bjName = (net=='testnet') ? 'dogetestnet' : 'dogemainnet', // Network name in bitcoinjs
        bcNet  = bc.Networks[bcName], // Bitcore Network
        bjNet  = bj.networks[bjName]; // BitcoinJS Network;
    // Check any we have a match in imported addresses
    if(DW.WALLET_KEYS[address]){
        priv = DW.WALLET_KEYS[address];
        if(prepend && isBech32(address))
            priv = prependStr + priv;
    }
    // Loop through HD addresses trying to find private key
    if(!priv){
        var key = bc.HDPrivateKey.fromSeed(wallet, bcNet),
            idx = false;
        DW.WALLET_ADDRESSES.forEach(function(item){
            if(item.address==address)
                idx = item.index;
        });
        // If we found the address index, use it to generate private key
        if(idx !== false){
            var d = key.derive("m/0'/0/" + idx),
                a = bc.Address(d.publicKey, bcNet).toString();
            // Handle generating the bech32 address
            if(a!=address){
                var netname = (network=='testnet') ? 'testnet' : 'bitcoin';
                a = bitcoinjs.payments.p2wpkh({ pubkey: d.publicKey.toBuffer(), network: bjNet }).address;
                if(a==address){
                    priv = d.privateKey.toWIF();
                    if(prepend)
                        priv = prependStr + priv;
                }
            } else {
                priv = d.privateKey.toWIF();
            }
        } 
    }
    return priv;
}


// Handle updating the balances list
function updateBalancesList(){
    var html    = '',
        cnt     = 0,
        subCnt  = 0,
        active  = 'DOGE', // default to DOGE being active
        addr    = DW.WALLET_ADDRESS,
        search  = $('.balances-list-search'),
        filter  = search.val(),
        info    = getAddressBalance(addr),
        doge     = getAddressBalance(addr, 'DOGE'),
        xdp      = getAddressBalance(addr, 'XDP'),
        doge_amt = (doge) ? doge.quantity : 0,
        xdp_amt  = (xdp) ? xdp.quantity : 0,
        doge_val = (doge) ? doge.estimated_value.usd : 0,
        xdp_val  = (xdp) ? xdp.estimated_value.usd : 0,
        fmt     = '0,0.00000000',
        fmt_usd = '0,0.00',
        display = [];
    if(info && info.data.length){
        // Always display DOGE balance
        display.push({ 
            asset: 'DOGE',
            icon: 'DOGE', 
            quantity: numeral(doge_amt).format(fmt), 
            value: numeral(doge_val).format(fmt_usd), 
            cls: 'active' 
        });
        // Display XDP balance if we have one
        if(xdp_amt)
            display.push({ 
                asset: 'XDP', 
                icon: 'XDP', 
                quantity: numeral(xdp_amt).format(fmt), 
                value: numeral(xdp_val).format(fmt_usd), 
                cls: '' 
            });
        // Loop through balances and add
        orderAssetBalances(info.data).forEach(function(item){
            if(item.asset.length>=4 && item.asset!='DOGE'){
                var asset   = (item.asset_longname!='') ? item.asset_longname : item.asset,
                    fmt     = (item.quantity.indexOf('.')!=-1) ? '0,0.00000000' : '0,0'
                    subOf   = (asset.indexOf('.')!=-1) ? asset.split(".")[0] : '',
                    parent   = display.find(o => o.asset === subOf) ? subOf : ''; // Only if parent exists
                display.push({ 
                    asset: asset, 
                    icon: item.asset, 
                    quantity: numeral(item.quantity).format(fmt), 
                    value: numeral(item.estimated_value.usd).format(fmt_usd), 
                    collapsed: typeof item.collapsed != 'undefined' ? item.collapsed : false,
                    parent: parent,
                    cls: '' 
                });
            }
        });
        display.forEach(function(item){
            var asset    = item.asset,
                isParent = display.find(o => o.parent === asset) ? true : false,
                type     = (asset.substr(0,1)=='A') ? 3 : (asset.indexOf('.')!=-1) ? 2 : 1; 
            if(isParent){
                item.isParent = isParent;
                // Init cache for the asset and cache the collapsed state
                if(!DW.ASSET_INFO[asset])
                    DW.ASSET_INFO[asset] = { init: true };
                DW.ASSET_INFO[asset].collapsed = item.collapsed;
            }
            var show = (filter!='') ? false : true;
            item.isSearch = (filter!='') ? true : false;
            item.type = type;
            // Filter results based on search
            if(filter!='')
                show = (asset.search(new RegExp(filter, "i")) != -1) ? true : false;
            // Filter results based on asset type viewing preferences
            if(DW.BALANCE_OPTIONS.indexOf(type)==-1)
                show = false;
            // Always show XCP and BTC unless there is a filter
            if(['BTC','XCP'].indexOf(asset)!=-1 && filter=='')
                show = true;
            if(show){
                // Striping based on whether it's a regular asset or a subasset with grail card
                if(typeof item.parent == 'undefined' || item.parent === ''){
                    if(cnt % 2)
                        item.cls += ' striped'
                    cnt++;
                    subCnt = 0;
                } else {
                    item.cls += ' balances-list-subasset'
                    if(subCnt % 2)
                        item.cls += ' striped'
                    subCnt++;
                }
                html += getBalanceHtml(item);
            }
        });
    }
    // Update balances list with completed html
    $('.balances-list-assets ul').html(html);
    $('.balances-list-item .lazy-load').Lazy(DW.LAZY_LOAD_CONFIG);
    // Handle updating the 'active' item in the balances list
    // We need to do this every time we update the balances list content
    $('.balances-list-assets ul li').off('click');
    $('.balances-list-assets ul li').click($.debounce(100,function(e){
        var target = $(e.target);
        if (target.is('a.balances-list-collapsible')) {
            var parent = $(this).attr('data-asset'),
                isCollapsed = DW.ASSET_INFO[parent].collapsed,
                subs = $('.balances-list ul li[data-parent="' + parent + '"]');
            if (isCollapsed) {
                subs.hide();
                target.text('+');
            } else {
                subs.show();
                target.html('&#8211;');
            }
            info.data.filter(obj => {
                if (obj.asset == parent) {
                    obj.collapsed = !obj.collapsed;
                    DW.ASSET_INFO[parent].collapsed = obj.collapsed;
                }
            });
        } else {
            $('.balances-list ul li').removeClass('active');
            $(this).addClass('active');
            var asset = $(this).find('.balances-list-asset').text();
            loadAssetInfo(asset);
        }
    }));
}

// Handle returning html for a asset balance item
function getBalanceHtml(data){
    var value       = (data.value!='0.00') ? '$' + data.value : '',
        isCollapsed = data.collapsed ? '&#8211;' : '+',
        isParent    = data.isParent,
        isSearch    = data.isSearch,
        parent      = data.parent,
        parentInfo  = DW.ASSET_INFO[parent];
    // Define collapse html for parent assets with subasset children
    var html_collapse = (isParent && !isSearch) ? '<td align="right"><a href="#" class="balances-list-collapsible" >' + isCollapsed + '</a></td>' : '';
    // Don't display the item if this is a subasset and the parent asset is collapsed (unless we are doing a search)
    var html_style    = (parent && parentInfo && parentInfo.collapsed == false && !isSearch) ? 'display: none;' : '';
    var iconUrl = safeExplorerUrl('icon', String(data.icon) + '.png'),
        placeholderUrl = safeExplorerUrl('icon', 'XCP.png'),
        html =  '<li class="balances-list-item ' + escapeHtmlAttribute(data.cls) + '" data-asset="' + escapeHtmlAttribute(data.asset) + '" data-type="' + escapeHtmlAttribute(data.type) + '" data-parent="' + escapeHtmlAttribute(parent) + '" style="' + html_style + '">' +
                '    <div class="balances-list-icon' + ((parentInfo && data.isSearch != true) ? ' indented' : '') + '">' +
                '        <img class="lazy-load" data-src="' + escapeHtmlAttribute(iconUrl) + '" src="' + escapeHtmlAttribute(placeholderUrl) + '">' +
                '    </div>' +
                '    <div class="balances-list-info">' +
                '        <table width="100%">' +
                '        <tr>' +
                '            <td class="balances-list-asset" colspan="' + (isParent ? 1 : 2) + '">' + escapeHtml(data.asset) + '</td>' + html_collapse +
                '        <tr>' +
                '            <td class="balances-list-amount">' + escapeHtml(data.quantity) + '</td>' +
                '            <td class="balances-list-price">' + escapeHtml(value) + '</td>' +
                '        </tr>' +
                '        </table>' +
                '    </div>' +
                '</li>';
    return html;
}

// Handle updating the history list
function updateHistoryList(){
    var html    = '',
        cnt     = 0,
        active  = 'DOGE', // default to DOGE being active
        addr    = DW.WALLET_ADDRESS,
        search  = $('.history-list-search'),
        filter  = search.val(),
        info    = getAddressHistory(addr),
        display = [];
    if(info && info.data.length){
        // Loop through history and add to display list
        info.data.forEach(function(item){
            var asset = (item.asset_longname!='') ? item.asset_longname : item.asset,
                fmt   = (item.quantity && String(item.quantity).indexOf('.')!=-1) ? '0,0.00000000' : '0,0';
            if(item.type=='sweep')
                asset = item.asset;
            display.push({ 
                type: item.type,
                tx: item.tx,
                asset: asset, 
                icon: item.asset, 
                quantity: numeral(item.quantity).format(fmt), 
                timestamp: item.timestamp,
                // value: numeral(item.estimated_value.usd).format(fmt_usd), 
                cls: '' 
            });
        });
        display.forEach(function(item){
            var show = (filter!='') ? false : true;
            if(filter!=''){
                var re = new RegExp(filter, "i");
                if(String(item.asset).search(re)!=-1||String(item.tx).search(re)!=-1)
                    show = true;
            }
            if(show){
                if(cnt % 2)
                    item.cls += ' striped'
                cnt++;
                html += getHistoryHtml(item);
            }
        });
    }
    // Update balances list with completed html
    $('.history-list-transactions ul').html(html);
    // Handle updating the 'active' item in the balances list
    // We need to do this every time we update the balances list content
    $('.history-list-transactions ul li').click($.debounce(100,function(e){
        $('.history-list-transactions ul li').removeClass('active');
        $(this).addClass('active');
        var txhash = $(this).attr('txhash'),
            txtype = $(this).attr('txtype'),
            asset  = $(this).attr('asset');
        loadTransactionInfo({
            tx: txhash, 
            type: txtype, 
            asset: asset
        });
    }));
}

// Handle returning html for a history list / transaction item
function getHistoryHtml(data){
    // Determine the correct icon to display based on type
    var type = data.type,
        src  = 'images/icons/DOGE.png';
    if(type=='bet'){
        src = 'images/icons/XDP.png';
    } else if(type=='broadcast'){
        src = 'images/icons/broadcast.png';
    } else if(type=='dividend'){
        src = 'images/icons/dividend.png';
    } else if(type=='cancel'){
        src = 'images/icons/cancel.png';
    } else if((type=='send'||type=='order'||type=='issuance'||type=='destruction') && data.asset!='BTC'){
        src = safeExplorerUrl('icon', String(data.icon).toUpperCase() + '.png');
    } else if(type=='sweep'){
        src = 'images/icons/sweep.png';
    }
    var icon = '<img src="' + escapeHtmlAttribute(src) + '"/>';
    // Determine the correct description string to show
    var str  = '',
        amt  = String(data.quantity).replace('-','');
    if(type=='send'){
        str = (/\-/.test(data.quantity)) ? 'Sent ' : 'Received ';
    } else if(type=='bet'){
        str = 'Bet ';
    } else if(type=='broadcast'){
        str = 'Dogeparty Broadcast';
    } else if(type=='burn'){
        str = 'Burned ';
    } else if(type=='dividend'){
        str = 'Paid Dividend on ';
    } else if(type=='issuance'){
        str = 'Dogeparty Issuance';
    } else if(type=='order'){
        str = 'Order - Buy ';
    } else if(type=='cancel'){
        str = 'Cancel Order ';
    } else if(type=='destruction'){
        str = 'Destroyed ';
    } else if(type=='sweep'){
        str = 'Sweep Address ';
    }
    if(type=='send'||type=='bet'||type=='burn'||type=='order'||type=='destruction')
        str += amt;
    var amount = str;
    // Determine correct class to use
    var cls  = data.cls;
    if(type=='send')
        cls += (/\-/.test(data.quantity)) ? ' history-list-sent' : ' history-list-received';
    if(type=='bet'||type=='burn')
        cls += ' history-list-sent';
    // Determine correct asset name to display (if any)
    var asset = (data.asset) ? data.asset : '';
    var timestamp = Number(data.timestamp),
        html =  '<li class="history-list-item ' + escapeHtmlAttribute(cls) + '" txhash="' + escapeHtmlAttribute(data.tx) + '" txtype="' + escapeHtmlAttribute(type) + '" asset="' + escapeHtmlAttribute(asset) + '">' +
                '    <div class="history-list-icon">' + icon + '</div>' +
                '    <div class="history-list-info">' +
                '        <table width="100%">' +
                '        <tr>' +
                '           <td>' +
                '                <div class="history-list-amount">' + escapeHtml(amount) + '</div>' +
                '                <div class="history-list-asset">' + escapeHtml(asset) + '</div>' +
                '                <div class="history-list-timestamp"><span data-livestamp="' + (isFinite(timestamp) ? timestamp : '') + '" class="nowrap"></span></div>' +
                '           </td>' +
                '        </tr>' +
                '        </table>' +
                '    </div>' +
                '</li>';
    return html;
}

// Handle resetting the asset information to a fresh/new state
function resetAssetInfo(asset){
    $('#asset-name').text(' ');
    $('#asset-value-btc').text(' ');
    $('#asset-value-xdp').text(' ');
    $('#asset-value-usd').text(' ');    
    $('#asset-total-supply').text(' ');
    $('#asset-marketcap').text(' ');
    $('#asset-last-price').text(' ')
    // Reset Market Information
    $('#market-xdp-price-xdp').text('');
    $('#market-xdp-price-usd').text('');
    $('#market-xdp-floor-xdp').text('');
    $('#market-xdp-floor-usd').text('');
    $('#market-doge-price-doge').text('');
    $('#market-doge-price-usd').text('');
    $('#market-doge-floor-doge').text('');
    $('#market-doge-floor-usd').text('');
    $('#market-marketcap-doge').text('');
    $('#market-marketcap-usd').text('');
    // Hide the extended info
    $('#additionalInfoNotAvailable').show();
    $('#additionalAssetInfo').hide();
    $('#ownerInfo').hide();
    $('#contactInfo').hide();
    $('#socialInfo').hide();
    $('#imagesInfo').hide();
    $('#audioInfo').hide();
    $('#videoInfo').hide();
    $('#fileInfo').hide();
    $('#dnsInfo').hide();
    $('#ownerInfo').hide();
    $('#ownerInfo').hide();
    // Reset the enhanced asset info fields
    $('#assetName').text('').parent().hide();
    $('#assetWebsite').text('').parent().hide();
    $('#pgpSignature').text('').parent().hide();
    $('#assetCategory').text('').parent().hide();
    $('#assetSubCategory').text('').parent().hide();
    $('#assetCategoryOther').text('').parent().hide();
    $('#assetExtendedDescription').text('').parent().hide();
    $('#ownerName').text('').parent().hide();
    $('#ownerTitle').text('').parent().hide();
    $('#ownerOrganization').text('').parent().hide();
    // Reset the digital artwork (images/audio/video) fields
    $('#officialCard').html('').hide();
    $('#digitalArtInfo').hide();
    $('#artwork-information').hide();
    $('#artwork-title').text('').parent().hide();
    $('#artwork-header').hide();
    $('#video-header').hide();
    $('#audio-header').hide();
    $('#custom-content-header').hide();
    $('#artwork-image').attr('src','images/icons/XDP.png').hide();
    $('#artwork-stamp').attr('src','images/icons/XDP.png').hide();
    $('#video-wrapper').html('').hide();
    $('#video-wrapper-youtube').html('').hide();
    $('#audio-wrapper').html('').hide();
    $('#audio-wrapper-soundcloud').html('').hide();
}

// Handle loading asset information 
// Be VERY VERY careful about how you use any data from an untrusted source!
// use .text() instead of .html() when updating DOM with untrusted data
function loadAssetInfo(asset){
    var asset    = String(asset).trim(),
        balance  = getAddressBalance(DW.WALLET_ADDRESS, asset),
        icon     = (balance && balance.asset) ? balance.asset : asset,
        feedback = $('#asset-reputation-feedback');
        // Placeholder for NFT image/data        
        DW.NFT_DATA = false; 
    if(balance){
        // Reset the asset info so we start fresh (prevent old info showing if we get failures)
        resetAssetInfo();
        // Name & Icon
        $('#asset-name').text(asset);
        $('#asset-icon').attr('src', safeExplorerUrl('icon', String(icon) + '.png'));
        $('#asset-info-more').attr('href', safeExplorerUrl('asset', asset));
        // Estimated Value
        var val = balance.estimated_value;
        $('#asset-value-doge').text(numeral(val.doge).format('0,0.00000000'));
        $('#asset-value-xdp').text(numeral(val.xdp).format('0,0.00000000'));
        $('#asset-value-usd').text(numeral(val.usd).format('0,0.00'));
        var bal = balance.quantity,
            fmt = (balance.quantity.indexOf('.')==-1) ? '0,0' : '0,0.00000000';
        $('#asset-current-balance').text(numeral(bal).format(fmt));
        // Show a blank instead of throwing when a price is missing (numeral throws on NaN, e.g. DOGE info while network info is rate limited)
        var formatAssetNumber = function(value, format){
            return (value != null && !isFinite(Number(value))) ? '' : numeral(value).format(format);
        };
        // Callback function to process asset information
        var cb = function(o){
            if(!o.error){
                var xdp_usd  = getAssetPrice('XDP'),
                    doge_usd = getAssetPrice('DOGE'),
                    fmtA    = '0,0.00000000',
                    fmtB    = '0,0.00',
                    fmt     = (String(o.supply).indexOf('.')==-1) ? '0,0' : '0,0.00000000',
                    lock    = $('#asset-locked-status'),
                    mcap    = o.market_info.doge.price * o.supply;
                $('#asset-total-supply').text(formatAssetNumber(o.supply, fmt));
                $('#market-xdp-price-xdp').text(formatAssetNumber(o.market_info.xdp.price, fmtA));
                $('#market-xdp-price-usd').text(formatAssetNumber(o.market_info.xdp.price * xdp_usd, fmtA));
                $('#market-xdp-floor-xdp').text(formatAssetNumber(o.market_info.xdp.floor, fmtA));
                $('#market-xdp-floor-usd').text(formatAssetNumber(o.market_info.xdp.floor * xdp_usd, fmtA));
                $('#market-doge-price-doge').text(formatAssetNumber(o.market_info.doge.price, fmtA));
                $('#market-doge-price-usd').text(formatAssetNumber(o.market_info.doge.price * doge_usd, fmtA));
                $('#market-doge-floor-doge').text(formatAssetNumber(o.market_info.doge.floor, fmtA));
                $('#market-doge-floor-usd').text(formatAssetNumber(o.market_info.doge.floor * doge_usd, fmtA));
                $('#market-marketcap-doge').text(formatAssetNumber(mcap, fmtA));
                $('#market-marketcap-usd').text(formatAssetNumber(mcap * doge_usd, fmtB));
                // Force locked on certain items
                if(['DOGE','XDP'].indexOf(asset)!=-1)
                    o.locked = true;
                if(o.locked){
                    lock.removeClass('fa-unlock').addClass('fa-lock');
                } else {
                    lock.removeClass('fa-lock').addClass('fa-unlock');
                }
                // // Only allow feedback on XDP and assets, not DOGE
                // if(asset=='DOGE'){
                //     feedback.hide();
                // } else {
                //     feedback.attr('href','https://reputation.coindaddy.io/xdp/asset/' + asset);
                //     feedback.show();
                // }
                // Handle loading up basic info on DOGE and XDP 
                if(asset=='DOGE'){
                    loadExtendedInfo({
                        asset: 'DOGE',
                        name: 'Dogecoin (DOGE)',
                        description: 'Dogecoin is fun digital money',
                        website: 'https://dogecoin.com/'
                    });
                } else if(asset=='XDP'){
                    loadExtendedInfo({
                        asset: 'XDP',
                        name: 'Dogeparty (XDP)',
                        description: 'Dogeparty is a free and open platform that puts powerful financial tools in the hands of everyone with an Internet connection. Dogeparty creates a robust and secure marketplace directly on the Dogecoin blockchain, extending Dogecoin\'s functionality into a full fledged peer-to-peer financial platform.',
                        website: 'https://dogeparty.net'
                    });
                } else {
                    loadExtendedInfo(o);
                }
            }
        }
        // // Callback function to process reputation information
        // var cb2 = function(o){
        //     if(!o.error){
        //         var arr = ['current','30day','6month','1year'];
        //         arr.forEach(function(name){
        //             var rating = o['rating_' + name],
        //                 text   = (rating>0) ? rating : 'NA';
        //             $('#rating_' + name).html('<a href="https://reputation.coindaddy.io/xdp/asset/' + asset + '" target="_blank"><div class="rateit" data-rateit-readonly="true" data-rateit-value="' + rating + '" data-rateit-ispreset="true"></div></a> <span class="rateit-score">' + text + '</span>')
        //         });
        //         $('.rateit').rateit();
        //     }
        // }
        // Hardcode the DOGE values.. otherwise request the asset details
        if(asset=='DOGE'){
            var doge = getAssetPrice('DOGE',true),
                xdp  = getAssetPrice('XDP',true);
            cb({
                asset: 'DOGE',
                description: "Dogecoin is fun digital money",
                estimated_value: {
                    doge: 1,
                    usd: doge.market_cap_usd,
                    xdp: 1/xdp.price_doge
                },
                market_info:{
                    doge: {
                        floor: 1,
                        price: 1,
                    },
                    xdp: {
                        floor: 1/xdp.price_doge,
                        price: 1/xdp.price_doge
                    }
                },
                supply: doge.total_supply
            });
            // cb2({
            //     asset: "DOGE",
            //     verify_status: "Not Verified",
            //     rating_current: "5.00",
            //     rating_30day: "5.00",
            //     rating_6month: "5.00",
            //     rating_1year: "5.00"
            // });
        } else {
            getAssetInfo(asset, cb);
            // getAssetReputationInfo(asset, cb2);
        }
    }
} 

// Function to handle requesting extended asset info (if any) and updating page with extended info
function loadExtendedInfo(data){
    var json  = /^(.*).json/i,
        http  = /^http:\/\//,
        https = /^https:\/\//,
        ord   = /^ord:/i,
        ipfs  = /^ipfs:/i,
        desc  = data.description,
        arr   = desc.split(';');
    // Handle displaying green banner for any projects
    if(data.projects && data.projects.length)
        showProjectInfo(data);
    // Use cached JSON if we have it
    if(data.json)
        showExtendedAssetInfo(data.json);
    // Handle loading any JSON, IPFS, Ordinals content
    if(json.test(desc) || ipfs.test(desc) || ord.test(desc)){
        if(ipfs.test(desc)){
            url = 'https://ipfs.io/ipfs/' + String(desc).replace(ipfs,'');
        } else if(ord.test(desc)){
            var hash = String(desc).replace(ord,'');
            if(hash.length!=64)
                hash = base64ToHex(hash);
            url = 'https://inscription-decoder.vercel.app/api/image?type=json&tx=' + hash;
        } else {
            url = 'https://' + arr[0].replace('https://','').replace('http://','');
        }
        // If we have an NFT image, display it immediately
        if(DW.NFT_DATA!=false)
            showExtendedAssetInfo(data);
        // Try to make a request for the JSON directly (might fail due to missing headers, etc)
        $.getJSON( url, function( o ){ 
            showExtendedAssetInfo(o);
        }).fail(function(){
            // Try to request the JSON through the explorer relay
            var url = DW.EXPLORER_API + '/relay?url=' + encodeURIComponent(String(desc));
            $.getJSON( url, function( o ){ 
                showExtendedAssetInfo(o);
            });
        }); 
    } else {
        showExtendedAssetInfo(data);
    }

}

// Hande displaying green banner for any projects associated with this asset
function showProjectInfo(info){
    var html = '';
    info.projects.forEach(function(project){
        html += '<div class="alert alert-success bold text-center" style="margin: 15px 15px 15px 15px;">';
        if(project.name=='Assetic'){
            html += 'This is officially an <a href="' + escapeHtmlAttribute(safeHttpUrl(project.site)) + '" target="_blank">ASS</a>'
        } else {
            html += '    This is an official card in the ';
            if(project.site){
                html += '<a href="' + escapeHtmlAttribute(safeHttpUrl(project.site)) + '" target="_blank">' + escapeHtml(project.name) + '</a> project';
            } else {
                html += escapeHtml(project.name);
            }
        }
        html += '</div>';
        // Store the NFT data for use 
        if(!DW.NFT_DATA && project.image)
            DW.NFT_DATA = project.image;
    });
    $('#additionalInfoNotAvailable').hide();
    $('#officialCard').html(html).show();
}

// Handle building out the HTML for the address list
function updateAddressList(){
    var html   = '',
        cnt    = 0,
        addr   = DW.WALLET_ADDRESS,
        list   = $(".address-list ul"),
        search = $('.address-list-search'),
        type   = DW.WALLET_ADDRESS_TYPE;
        filter = search.val();
    DW.WALLET_ADDRESSES.forEach(function(item){
        if(item.network==DW.WALLET_NETWORK){
            var filterMatch = (filter=='') ? true : false,
                typeMatch   = (type==0) ? true : false,
                re          = new RegExp(filter,'i');
            if(filter && (re.test(item.label) || re.test(item.address)))
                filterMatch = true;
            if(type!=0 && item.type==type)
                typeMatch = true;
            // Match all hardware wallets (Trezor, Ledger, Keepkey)
            if(type==4 && (item.type==4||item.type==5||item.type==6))
                typeMatch = true;
            // Match segwit address (Bech32)
            if(type==5 && (item.type==7))
                typeMatch = true;
            // Only display if we have both filter and type matches
            if(filterMatch && typeMatch){
                cnt++;
                var cls = (item.address==addr) ? 'active' : '';
                if(cnt==2){
                    cls += ' striped'
                    cnt = 0;
                }
                var label   = escapeHtml(item.label),
                    address = escapeHtml(item.address),
                    id      = item.address;
                // Highlight the filter/search
                if(filter){
                    var safeFilter = escapeHtml(filter);
                    label   = label.replace(safeFilter,'<span class="highlight-search-term">' + safeFilter + '</span>');
                    address = address.replace(safeFilter,'<span class="highlight-search-term">' + safeFilter + '</span>');
                }
                var doge      = getAddressBalance(address, 'DOGE'),
                    xdp      = getAddressBalance(address, 'XDP'),
                    doge_amt = (doge) ? doge.quantity : 0,
                    xdp_amt  = (xdp) ? xdp.quantity : 0,
                    fmt = '0,0.00000000';
                html += '<li class="' + cls + ' address-list-item" data-address="' + escapeHtmlAttribute(id) + '">';
                html += '    <div class="address-list-info">';
                html += '        <div class="address-list-label">' + label + '</div>';
                html += '        <div class="address-list-address">' + address + '</div>';
                html += '        <div class="address-list-amount"><div class="fw-icon-20 fw-icon-doge pull-left margin-right-5"></div> ' + numeral(doge_amt).format(fmt) + '</div>';
                html += '        <div class="address-list-amount"><div class="fw-icon-20 fw-icon-xdp pull-left margin-right-5"></div> ' + numeral(xdp_amt).format(fmt) + '</div>';
                html += '    </div>';
                html += '</li>';
            }
        }
    });
    if(html=='')
        html = '<div class="address-list-empty">No addresses found</div>';
    list.html(html);
    // Handle updating/toggling the 'active' item in the address list
    // We need to do this every time we update the address list content
    $('.address-list ul li').click($.debounce(100,function(e){
        $('.address-list ul li').removeClass('active');
        $(this).addClass('active');
        addr = $(this).find('.address-list-address').text();
        $('.selected-address').val(addr);
    }));
    // Treat double-clicks as if the user clicked the OK button
    $('.address-list ul li').dblclick($.debounce(100,function(e){
        $('.dialog-change-address .btn-ok').click();
    }));
}

// Handle loading asset information 
function loadTransactionInfo(data){
    // data = {
    //     type: 'order',
    //     tx: 'b11c049d86bc8386e42aa82b4f998062f65abb126c08155a3a443f141eabdf08',
    //     asset: ''
    // };
    var allowedTypes = ['bet', 'broadcast', 'burn', 'cancel', 'destruction', 'dividend', 'dogepay', 'issuance', 'order', 'send', 'sweep'];
    if(!data || allowedTypes.indexOf(data.type) === -1)
        return;
    DW.CURRENT_TRANSACTION = data;
    $('.history-content').load('html/history/' + data.type + '.html');
} 

// Function to handle checking if a URL is valid
function isValidUrl(url) {
    var req;
    try {
        req = new URL(url);
    } catch (_) {
        return false;
    }
    return req.protocol === "http:" || req.protocol === "https:";
}

// Function to handle making a URL a url valid by ensuring it starts with http or https
function getValidUrl( url ){
    var re1 = /^http:\/\//,
        re2 = /^https:\/\//;
    if(!(re1.test(url)||re2.test(url)))
        url = 'http://' + url;
    return url;
}

// Determine form type based on what form is visible
var getFormType = function(){
    var type = '';
    if($('#send-form').length)
        type = 'send';
    else if($('#create-token-form').length)
        type = 'create-token';
    else if($('#change-description-form').length)
        type = 'change-description';
    else if($('#issue-supply-form').length)
        type = 'issue-supply';
    else if($('#lock-supply-form').length)
        type = 'lock-supply';
    else if($('#reset-supply-form').length)
        type = 'reset-supply';
    else if($('#transfer-ownership-form').length)
        type = 'transfer-ownership';
    else if($('#dividend-form').length)
        type = 'dividend';
    else if($('#sign-message-form').length)
        type = 'sign-message';
    else if($('#sign-transaction-form').length)
        type = 'sign-transaction';
    else if($('#broadcast-message-form').length)
        type = 'broadcast';
    else if($('#callback-form').length)
        type = 'callback';
    else if($('#add-market-form').length)
        type = 'add-market';
    else if($('#create-order-form').length)
        type = 'create-order';
    else if($('#dogepay-form').length)
        type = 'dogepay';
    else if($('#burn-form').length)
        type = 'burn';
    else if($('#destroy-form').length)
        type = 'destroy';
    else if($('#sweep-form').length)
        type = 'sweep';
    else if($('#dispenser-form').length)
        type = 'dispenser';
    else if($('#add-dispensers-watchlist-form').length)
        type = 'dispenser-watchlist-add';
    else if($('#dispenser-buy-form').length)
        type = 'dispenser-buy';
    return type;
}

// Convert array of serialized form values into object with name:value pairs
function array2Object(arr){
    var vals   = {};
    for(var i=0;i<arr.length;i++){
        var o = arr[i];
        vals[o.name] = o.value;
    }
    return vals;
}

// Handle extracting error message from Counterparty API response 
function getCpErrorMessage(o, defaultMessage){
    var response = (o && o.responseJSON) ? o.responseJSON : o,
        msg = false,
        status = (o && typeof o.status === 'number' && o.status > 0) ? 'HTTP ' + o.status : '';

    function extractMessage(value){
        if(typeof value === 'string')
            return value;
        if(Array.isArray(value))
            return value.map(extractMessage).filter(Boolean).join('; ');
        if(value && typeof value === 'object'){
            if(value.data && value.data.message)
                return extractMessage(value.data.message);
            return extractMessage(value.message || value.error || value.reason);
        }
        return false;
    }

    if(response)
        msg = extractMessage(response.error || response.message || response.errors);
    if(!msg && o && o.responseText)
        msg = extractMessage(o.responseText);
    if(msg){
        msg = msg.trim().replace(/\b(?:0x)?[0-9a-f]{128,}\b/gi, '[transaction data omitted]');
        if(msg=='[transaction data omitted]')
            msg = false;
    }
    msg = msg || defaultMessage;
    if(status){
        if(o.statusText)
            status += ' ' + o.statusText;
        if(msg.indexOf(status)==-1)
            msg += ' (' + status + ')';
    }
    return String(msg)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/*
 * Dogeparty related functions
 */

// Handle generating a send transaction
function cpSend(network, source, destination, memo, memo_is_hex, currency, amount, fee, callback){
    var cb  = (typeof callback === 'function') ? callback : false;
    updateTransactionStatus('pending', 'Generating dogeparty transaction...');
    // Create unsigned send transaction
    createSend(network, source, destination, memo, memo_is_hex, currency, getSatoshis(amount), fee, function(o){
        if(o && o.result){
            updateTransactionStatus('pending', 'Signing dogeparty transaction...');
            // Sign the transaction
            signTransaction(network, source, destination, o.result, function(signedTx){
                if(signedTx){
                    updateTransactionStatus('pending', 'Broadcasting dogeparty transaction...');
                    // Broadcast the transaction
                    broadcastTransaction(network, signedTx, function(txid){
                        if(txid){
                            updateTransactionStatus('success', 'Transaction signed and broadcast!');
                            if(cb)
                                cb(txid);
                        } else {
                            updateTransactionStatus('error', 'Error broadcasting transaction!');
                            cbError(o,'Error while trying to broadcast send transaction', cb);
                        }
                    });
                } else {
                    updateTransactionStatus('error', 'Error signing transaction!');
                    cbError(o,'Error while trying to sign send transaction', cb);
                }
            });
        } else {
            updateTransactionStatus('error', 'Error generating transaction!');
            cbError(o,'Error while trying to create send transaction', cb);
        }
    });
}

// Handle generating a multi-peer-multi-asset (MPMA) send transaction
function cpMultiSend(network, source, destination, memo, memo_is_hex, asset, quantity, fee, callback){
    var cb  = (typeof callback === 'function') ? callback : false;
    updateTransactionStatus('pending', 'Generating first dogeparty transaction...');
    // Create unsigned send transaction
    createMultiSend(network, source, destination, memo, memo_is_hex, asset, quantity, fee, null, function(o){
        if(o && o.result){
            updateTransactionStatus('pending', 'Signing first dogeparty transaction...');
            // Sign the transaction
            signTransaction(network, source, destination, o.result, function(signedTx){
                if(signedTx){
                    updateTransactionStatus('pending', 'Broadcasting first dogeparty transaction...');
                    // Broadcast the transaction
                    broadcastTransaction(network, signedTx, function(txid){
                        if(txid){
                            // Start trying to generate the second MPMA transaction
                            cpMultiSecondSend(network, source, destination, memo, memo_is_hex, asset, quantity, fee,  txid, 1, callback);
                        } else {
                            updateTransactionStatus('error', 'Error broadcasting first transaction!');
                            cbError(o, 'Error while trying to broadcast first transaction', cb);
                        }
                    });
                } else {
                    updateTransactionStatus('error', 'Error signing first transaction!');
                    cbError(o,'Error while trying to sign first transaction', cb);
                }
            });
        } else {
            updateTransactionStatus('error', 'Error generating first transaction!');
            cbError(o,'Error while trying to create first transaction', cb);
        }
    });
}

// Handle generating the second MPMA transaction necessary for MPMA sends
// We have this in a separate function so we can detect when an API call fails and try again after X seconds up to Y times
// Sometimes the first mpma tx has not propagated to mempool before second mpma tx is generated, resulting in API error when tx is not found
// Now we retry the second mpma tx after a brief delay, to let the first tx propagate a bit
function cpMultiSecondSend(network, source, destination, memo, memo_is_hex, asset, quantity, fee, txid, count, callback){
    var cb  = (typeof callback === 'function') ? callback : false,
        cnt = (count) ? count : 1,
        max = 10,   // Max number of retries
        ms  = 3000; // Sleep time in milliseconds
    // Try to generate the transaction until max tries
    if(cnt <= max){
        updateTransactionStatus('pending', 'Generating second dogeparty transaction...');
        // Create unsigned send transaction
        createMultiSend(network, source, destination, memo, memo_is_hex, asset, quantity, fee, txid, function(o){
            if(o && o.result){
                updateTransactionStatus('pending', 'Signing second dogeparty transaction...');
                // Sign the transaction
                signP2SHTransaction(network, source, destination, o.result, function(signedTx){
                    if(signedTx){
                        updateTransactionStatus('pending', 'Broadcasting second dogeparty transaction...');
                        // Broadcast the transaction
                        DW.BROADCAST_LOCK = false;
                        broadcastTransaction(network, signedTx, function(txid){
                            if(txid){
                                updateTransactionStatus('success', 'Transactions signed and broadcast!');
                                if(cb)
                                    cb(txid);
                            } else {
                                updateTransactionStatus('error', 'Error broadcasting second transaction!');
                                cbError(o, 'Error while trying to broadcast second transaction', cb);
                            }
                        });
                    } else {
                        updateTransactionStatus('error', 'Error signing second transaction!');
                        cbError(o, 'Error while trying to sign second transaction', cb);
                    }
                });
            } else if(o && o.error){
                var error = (o.error.data && o.error.data.message) ? String(o.error.data.message) : '';
                // Retry if error is missing tx from mempool (wait a bit for it to propagate)
                if(error.indexOf('No such mempool or blockchain transaction') !== -1){
                    cnt++;
                    updateTransactionStatus('pending', 'Preparing to generate second transaction...');
                    // Retry in 3 seconds
                    setTimeout(function(){
                        cpMultiSecondSend(network, source, destination, memo, memo_is_hex, asset, quantity, fee,  txid, cnt, callback);
                    },ms);
                } else {
                    updateTransactionStatus('error', 'Error generating second transaction!');
                    cbError(o, 'Error while trying to create second transaction', cb);
                }
            } else {
                updateTransactionStatus('error', 'Error generating second transaction!');
                cbError(o, 'Error while trying to create second transaction', cb);
            }
        });
    } else {
        updateTransactionStatus('error', 'First transaction broadcast, but second transaction generation failed!');
        cbError(null, 'The first transaction was broadcast, but the second transaction could not be generated after ' + max + ' attempts.', cb);
    }
}

// Handle creating/signing/broadcasting an 'Issuance' transaction
function cpIssuance(network, source, asset, quantity, divisible, description, destination, fee, reset, callback){
    var cb  = (typeof callback === 'function') ? callback : false;
    updateTransactionStatus('pending', 'Generating dogeparty transaction...');
    // Create unsigned send transaction
    createIssuance(network, source, asset, quantity, divisible, description, destination, fee, reset, function(o){
        if(o && o.result){
            updateTransactionStatus('pending', 'Signing dogeparty transaction...');
            // Sign the transaction
            signTransaction(network, source, source, o.result, function(signedTx){
                if(signedTx){
                    updateTransactionStatus('pending', 'Broadcasting dogeparty transaction...');
                    // Broadcast the transaction
                    broadcastTransaction(network, signedTx, function(txid){
                        if(txid){
                            updateTransactionStatus('success', 'Transaction signed and broadcast!');
                            if(cb)
                                cb(txid);
                        } else {
                            updateTransactionStatus('error', 'Error broadcasting transaction!');
                            cbError(o, 'Error while trying to broadcast issuance transaction', cb);
                        }
                    });
                } else {
                    updateTransactionStatus('error', 'Error signing transaction!');
                    cbError(o, 'Error while trying to sign issuance transaction',cb);
                }
            });
        } else {
            updateTransactionStatus('error', 'Error generating transaction!');
            cbError(o, 'Error while trying to create issuance transaction',cb);
        }
    });
}

// Handle creating/signing/broadcasting an 'Broadcast' transaction
function cpBroadcast(network, source, text, value, feed_fee, timestamp, fee, callback){
    var cb  = (typeof callback === 'function') ? callback : false;
    updateTransactionStatus('pending', 'Generating dogeparty transaction...');
    // Create unsigned send transaction
    createBroadcast(network, source, text, value, feed_fee, timestamp, fee, function(o){
        if(o && o.result){
            updateTransactionStatus('pending', 'Signing dogeparty transaction...');
            // Sign the transaction
            signTransaction(network, source, source, o.result, function(signedTx){
                if(signedTx){
                    updateTransactionStatus('pending', 'Broadcasting dogeparty transaction...');
                    // Broadcast the transaction
                    broadcastTransaction(network, signedTx, function(txid){
                        if(txid){
                            updateTransactionStatus('success', 'Transaction signed and broadcast!');
                            if(cb)
                                cb(txid);
                        } else {
                            updateTransactionStatus('error', 'Error broadcasting transaction!');
                            cbError(o, 'Error while trying to broadcast transaction', cb);
                        }
                    });
                } else {
                    updateTransactionStatus('error', 'Error signing transaction!');
                    cbError(o, 'Error while trying to sign broadcast transaction',cb);
                }
            });
        } else {
            updateTransactionStatus('error', 'Error generating transaction!');
            cbError(o, 'Error while trying to create broadcast transaction',cb);
        }
    });
}

// Handle creating/signing/broadcasting an 'Dividend' transaction
function cpDividend(network, source, asset, dividend_asset, quantity_per_unit, fee, callback){
    var cb  = (typeof callback === 'function') ? callback : false;
    updateTransactionStatus('pending', 'Generating dogeparty transaction...');
    // Create unsigned send transaction
    createDividend(network, source, asset, dividend_asset, quantity_per_unit, fee, function(o){
        if(o && o.result){
            updateTransactionStatus('pending', 'Signing dogeparty transaction...');
            // Sign the transaction
            signTransaction(network, source, source, o.result, function(signedTx){
                if(signedTx){
                    updateTransactionStatus('pending', 'Broadcasting dogeparty transaction...');
                    // Broadcast the transaction
                    broadcastTransaction(network, signedTx, function(txid){
                        if(txid){
                            updateTransactionStatus('success', 'Transaction signed and broadcast!');
                            if(cb)
                                cb(txid);
                        } else {
                            updateTransactionStatus('error', 'Error broadcasting transaction!');
                            cbError(o, 'Error while trying to broadcast transaction', cb);
                        }
                    });
                } else {
                    updateTransactionStatus('error', 'Error signing transaction!');
                    cbError(o, 'Error while trying to sign dividend transaction',cb);
                }
            });
        } else {
            updateTransactionStatus('error', 'Error generating transaction!');
            cbError(o, 'Error while trying to create dividend transaction',cb);
        }
    });
}

// Handle creating/signing/broadcasting an 'Cancel' transaction
function cpCancel(network, source, tx_hash, fee, callback){
    var cb  = (typeof callback === 'function') ? callback : false;
    updateTransactionStatus('pending', 'Generating dogeparty transaction...');
    // Create unsigned send transaction
    createCancel(network, source, tx_hash, fee, function(o){
        if(o && o.result){
            updateTransactionStatus('pending', 'Signing dogeparty transaction...');
            // Sign the transaction
            signTransaction(network, source, source, o.result, function(signedTx){
                if(signedTx){
                    updateTransactionStatus('pending', 'Broadcasting dogeparty transaction...');
                    // Broadcast the transaction
                    broadcastTransaction(network, signedTx, function(txid){
                        if(txid){
                            updateTransactionStatus('success', 'Transaction signed and broadcast!');
                            if(cb)
                                cb(txid);
                        } else {
                            updateTransactionStatus('error', 'Error broadcasting transaction!');
                            cbError(o, 'Error while trying to broadcast transaction', cb);
                        }
                    });
                } else {
                    updateTransactionStatus('error', 'Error signing transaction!');
                    cbError(o, 'Error while trying to sign cancel transaction',cb);
                }
            });
        } else {
            updateTransactionStatus('error', 'Error generating transaction!');
            cbError(o, 'Error while trying to create a cancel transaction',cb);
        }
    });
}

// Handle creating/signing/broadcasting an 'DOGEpay' transaction
function cpDogepay(network, source, order_match_id, fee, callback){
    var cb  = (typeof callback === 'function') ? callback : false;
    updateTransactionStatus('pending', 'Generating dogeparty transaction...');
    // Create unsigned send transaction
    createDogepay(network, source, order_match_id, fee, function(o){
        if(o && o.result){
            updateTransactionStatus('pending', 'Signing dogeparty transaction...');
            // Sign the transaction
            signTransaction(network, source, source, o.result, function(signedTx){
                if(signedTx){
                    updateTransactionStatus('pending', 'Broadcasting dogeparty transaction...');
                    // Broadcast the transaction
                    DW.BROADCAST_LOCK = false;
                    broadcastTransaction(network, signedTx, function(txid){
                        if(txid){
                            updateTransactionStatus('success', 'Transaction signed and broadcast!');
                            if(cb)
                                cb(txid);
                        } else {
                            updateTransactionStatus('error', 'Error broadcasting transaction!');
                            cbError(o, 'Error while trying to broadcast transaction', cb);
                        }
                    });
                } else {
                    updateTransactionStatus('error', 'Error signing transaction!');
                    cbError('Error while trying to sign dogepay transaction. Please try again.',cb);
                }
            });
        } else {
            updateTransactionStatus('error', 'Error generating transaction!');
            var msg = (o.error && o.error.message) ? o.error.message : 'Error while trying to create a dogepay transaction';
            cbError(msg, cb);
        }
    });
}

// Handle generating a send transaction
function cpOrder(network, source, get_asset, give_asset, get_quantity, give_quantity, expiration, fee, callback){
    var cb  = (typeof callback === 'function') ? callback : false;
    updateTransactionStatus('pending', 'Generating dogeparty transaction...');
    // Create unsigned send transaction
    createOrder(network, source, get_asset, give_asset, getSatoshis(get_quantity), getSatoshis(give_quantity), expiration, fee, function(o){
        if(o && o.result){
            updateTransactionStatus('pending', 'Signing dogeparty transaction...');
            // Sign the transaction
            signTransaction(network, source, source, o.result, function(signedTx){
                if(signedTx){
                    updateTransactionStatus('pending', 'Broadcasting dogeparty transaction...');
                    // Broadcast the transaction
                    broadcastTransaction(network, signedTx, function(txid){
                        if(txid){
                            updateTransactionStatus('success', 'Transaction signed and broadcast!');
                            if(cb)
                                cb(txid);
                        } else {
                            updateTransactionStatus('error', 'Error broadcasting transaction!');
                            cbError(o, 'Error while trying to broadcast order transaction', cb);
                        }
                    });
                } else {
                    updateTransactionStatus('error', 'Error signing transaction!');
                    cbError(o, 'Error while trying to sign order transaction',cb);
                }
            });
        } else {
            updateTransactionStatus('error', 'Error generating transaction!');
            cbError(o, 'Error while trying to create order transaction',cb);
        }
    });
}

// Handle creating/signing/broadcasting an 'Burn' transaction
function cpBurn(network, source, quantity, fee, callback){
    var cb  = (typeof callback === 'function') ? callback : false;
    updateTransactionStatus('pending', 'Generating dogeparty transaction...');
    // Create unsigned send transaction
    createBurn(network, source, quantity, fee, function(o){
        if(o && o.result){
            updateTransactionStatus('pending', 'Signing dogeparty transaction...');
            // Sign the transaction
            signTransaction(network, source, source, o.result, function(signedTx){
                if(signedTx){
                    updateTransactionStatus('pending', 'Broadcasting dogeparty transaction...');
                    // Broadcast the transaction
                    broadcastTransaction(network, signedTx, function(txid){
                        if(txid){
                            updateTransactionStatus('success', 'Transaction signed and broadcast!');
                            if(cb)
                                cb(txid);
                        } else {
                            updateTransactionStatus('error', 'Error broadcasting transaction!');
                            cbError(o, 'Error while trying to broadcast transaction', cb);
                        }
                    });
                } else {
                    updateTransactionStatus('error', 'Error signing transaction!');
                    cbError(o, 'Error while trying to sign burn transaction',cb);
                }
            });
        } else {
            updateTransactionStatus('error', 'Error generating transaction!');
            cbError(o, 'Error while trying to create burn transaction',cb);
        }
    });
}

// Handle creating/signing/broadcasting an 'Destroy' transaction
function cpDestroy(network, source, asset, quantity, memo, fee, callback){
    var cb  = (typeof callback === 'function') ? callback : false;
    updateTransactionStatus('pending', 'Generating dogeparty transaction...');
    // Create unsigned send transaction
    createDestroy(network, source, asset, quantity, memo, fee, function(o){
        if(o && o.result){
            updateTransactionStatus('pending', 'Signing dogeparty transaction...');
            // Sign the transaction
            signTransaction(network, source, source, o.result, function(signedTx){
                if(signedTx){
                    updateTransactionStatus('pending', 'Broadcasting dogeparty transaction...');
                    // Broadcast the transaction
                    broadcastTransaction(network, signedTx, function(txid){
                        if(txid){
                            updateTransactionStatus('success', 'Transaction signed and broadcast!');
                            if(cb)
                                cb(txid);
                        } else {
                            updateTransactionStatus('error', 'Error broadcasting transaction!');
                            cbError(o, 'Error while trying to broadcast transaction', cb);
                        }
                    });
                } else {
                    updateTransactionStatus('error', 'Error signing transaction!');
                    cbError(o, 'Error while trying to sign destroy transaction',cb);
                }
            });
        } else {
            updateTransactionStatus('error', 'Error generating transaction!');
            cbError(o, 'Error while trying to create destroy transaction',cb);
        }
    });
}

// Handle creating/signing/broadcasting an 'Sweep' transaction
function cpSweep(network, source, destination, flags, memo, fee, callback){
    var cb  = (typeof callback === 'function') ? callback : false;
    updateTransactionStatus('pending', 'Generating dogeparty transaction...');
    // Create unsigned send transaction
    createSweep(network, source, destination, flags, memo, fee, function(o){
        if(o && o.result){
            updateTransactionStatus('pending', 'Signing dogeparty transaction...');
            // Sign the transaction
            signTransaction(network, source, destination, o.result, function(signedTx){
                if(signedTx){
                    updateTransactionStatus('pending', 'Broadcasting dogeparty transaction...');
                    // Broadcast the transaction
                    broadcastTransaction(network, signedTx, function(txid){
                        if(txid){
                            updateTransactionStatus('success', 'Transaction signed and broadcast!');
                            if(cb)
                                cb(txid);
                        } else {
                            updateTransactionStatus('error', 'Error broadcasting transaction!');
                            cbError(o, 'Error while trying to broadcast transaction', cb);
                        }
                    });
                } else {
                    updateTransactionStatus('error', 'Error signing transaction!');
                    cbError(o, 'Error while trying to sign sweep transaction',cb);
                }
            });
        } else {
            updateTransactionStatus('error', 'Error generating transaction!');
            cbError(o, 'Error while trying to create sweep transaction',cb);
        }
    });
}


// Handle creating/signing/broadcasting an 'Dispenser' transaction
function cpDispenser(network, source, destination, asset, escrow_amount, give_amount, btc_amount, status, fee, oracle_address, callback){
    var cb  = (typeof callback === 'function') ? callback : false;
    updateTransactionStatus('pending', 'Generating dogeparty transaction...');
    // Create unsigned send transaction
    createDispenser(network, source, destination, asset, escrow_amount, give_amount, btc_amount, status, fee, oracle_address, function(o){
        if(o && o.result){
            updateTransactionStatus('pending', 'Signing dogeparty transaction...');
            // Sign the transaction
            signTransaction(network, source, source, o.result, function(signedTx){
                if(signedTx){
                    updateTransactionStatus('pending', 'Broadcasting dogeparty transaction...');
                    // Broadcast the transaction
                    broadcastTransaction(network, signedTx, function(txid){
                        if(txid){
                            updateTransactionStatus('success', 'Transaction signed and broadcast!');
                            if(cb)
                                cb(txid);
                        } else {
                            updateTransactionStatus('error', 'Error broadcasting transaction!');
                            cbError(o, 'Error while trying to broadcast transaction.', cb);
                        }
                    });
                } else {
                    updateTransactionStatus('error', 'Error signing transaction!');
                    cbError(o, 'Error while trying to sign dispenser transaction',cb);
                }
            });
        } else {
            updateTransactionStatus('error', 'Error generating transaction!');
            cbError(o, 'Error while trying to create dispenser transaction',cb);
        }
    });
}

// Handle setting some 'advanced' params for counterparty API requests
// https://docs.counterparty.io/docs/develop/api#advanced-create_-parameters
function setAdvancedCreateParams(data){
    // Only apply advanced params to 'create_' requests
    if(data.method.indexOf('create_')!=-1){
        var o = data.params;
        // Pass forward UTXO usage preferences
        if(DW.UNCONFIRMED_UTXOS)
            o.allow_unconfirmed_inputs = true;
        // Pass forward dust preferences in satoshis
        if(DW.DUST_SIZE_REGULAR)
            o.regular_dust_size = parseInt(DW.DUST_SIZE_REGULAR);
        if(DW.DUST_SIZE_MULTISIG)
            o.multisig_dust_size = parseInt(DW.DUST_SIZE_MULTISIG);
        data.params = o;
    }
    return data;
}

// Handle sending request to dogeparty servers
function cpRequest(network, data, callback){
    var net  = (network=='testnet') ? 'testnet' : 'mainnet',
        info = DW.WALLET_SERVER_INFO[net],
        url  = ((info.ssl) ? 'https' : 'http') + '://' + info.host + ':' + info.port,
        auth = $.base64.btoa(info.user + ':' + info.pass);
        // console.log('info=',info);
        // console.log('url=',url);
    // Set any 'advanced' params for counterparty API requests
    data = setAdvancedCreateParams(data);
    // Send request to server, process response
    $.ajax({
        type: "POST",
        url: url,
        data: JSON.stringify(data),
        dataType: 'json',
        crossDomain: false,
        headers: {
            'Authorization': 'Basic ' + auth, 
            'Content-Type': 'application/json; charset=UTF-8'
        },
        complete: function(data, status){
            if(status=='success'){
                if(typeof callback === 'function')
                    callback(data.responseJSON);
            } else if(status=='error'){
                updateTransactionStatus('error', 'Dogeparty API communication error!');
            }
        },
    });
}


// Handle creating send transaction
function createSend(network, source, destination, memo, memo_is_hex, asset, quantity, fee, callback){
    // console.log('createSend=',network, source, destination, memo, memo_is_hex, asset, quantity, fee, callback);
    var data = {
       method: "create_send",
       params: {
            source: source,
            destination: destination,
            asset: asset,
            quantity: parseInt(quantity),
            fee: parseInt(fee)
        },
        jsonrpc: "2.0",
        id: 0
    };
    if(memo)
        data.params.memo = memo;
    if(memo_is_hex)
        data.params.memo_is_hex = true;
    cpRequest(network, data, function(o){
        if(typeof callback === 'function')
            callback(o);
    });
}

// Handle creating send transaction
function createMultiSend(network, source, destination, memo, memo_is_hex, asset, quantity, fee, txid, callback){
    // console.log('createMultiSend=',network, source, destination, memo, memo_is_hex, asset, quantity, fee, p2sh_pretx_txid);
    var data = {
       method: "create_send",
       params: {
            source: source,
            destination: destination,
            asset: asset,
            quantity: quantity,
            memo: memo,
            memo_is_hex: memo_is_hex,
            fee: parseInt(fee),
            encoding: "p2sh"
        },
        jsonrpc: "2.0",
        id: 0
    };
    // Pass forward txid if given (used in MPMA sends to reference pre-tx)
    if(txid)
        data.params.p2sh_pretx_txid = txid;
    // Pass forward public key (MPMA p2sh encoding requires one)
    var pubkey = false,
        info = getWalletAddressInfo(source),
        message;
    try {
        pubkey = getPublicKey(network, source);
    } catch(e) {
        pubkey = false;
    }
    if(!pubkey){
        message = (info && parseInt(info.type)==3)
            ? 'Watch-only addresses cannot send. Select an address whose private key is stored in this wallet.'
            : 'Unable to obtain the source address public key required for Multi Send.';
        if(typeof callback === 'function')
            callback({ error: { code: 'missing_source_public_key', message: message } });
        return;
    }
    data.params.pubkey = pubkey;
    cpRequest(network, data, function(o){
        if(typeof callback === 'function')
            callback(o);
    });
}

// Handle creating issuance transaction
function createIssuance(network, source, asset, quantity, divisible, description, destination, fee, reset, callback){
    // console.log('createIssuance=', network, source, asset, quantity, divisible, description, destination, fee, callback);
    var metadata = DogeWalletTransactionHelpers.getIssuanceMetadata(description),
        data = {
       method: "create_issuance",
       params: {
            source: source,
            asset: asset,
            quantity: parseInt(quantity),
            divisible: (divisible) ? 1 : 0,
            transfer_destination: (destination) ? destination : null,
            reset: (reset) ? true : false,
            lock: metadata.lock,
            fee: parseInt(fee)
        },
        jsonrpc: "2.0",
        id: 0
    };
    if(metadata.includeDescription)
        data.params.description = metadata.description;
    cpRequest(network, data, function(o){
        if(typeof callback === 'function')
            callback(o);
    });
}

// Handle creating broadcast transaction
function createBroadcast(network, source, text, value, feed_fee, timestamp, fee, callback){
    // console.log('createBroadcast=', network, source, text, value, feed_fee, timestamp, fee, callback);
    var data = {
       method: "create_broadcast",
       params: {
            source: source,
            text: text,
            value: value,
            fee_fraction: feed_fee,
            timestamp: timestamp,
            fee: parseInt(fee)
        },
        jsonrpc: "2.0",
        id: 0
    };
    cpRequest(network, data, function(o){
        if(typeof callback === 'function')
            callback(o);
    });
}

// Handle creating dividend transaction
function createDividend(network, source, asset, dividend_asset, quantity_per_unit, fee, callback){
    // console.log('createDividend=', network, source, asset, dividend_asset, quantity_per_unit, fee, callback);
    var data = {
       method: "create_dividend",
       params: {
            source: source,
            asset: asset,
            dividend_asset: dividend_asset,
            quantity_per_unit: quantity_per_unit,
            fee: parseInt(fee)
        },
        jsonrpc: "2.0",
        id: 0
    };
    cpRequest(network, data, function(o){
        if(typeof callback === 'function')
            callback(o);
    });
}

// Handle creating cancel transaction
function createCancel(network, source, tx_hash, fee, callback){
    // console.log('createCancel=', network, source, tx_hash, fee, callback);
    var data = {
       method: "create_cancel",
       params: {
            source: source,
            offer_hash: tx_hash,
            fee: parseInt(fee)
        },
        jsonrpc: "2.0",
        id: 0
    };
    cpRequest(network, data, function(o){
        if(typeof callback === 'function')
            callback(o);
    });
}

// Handle creating order transaction
function createOrder(network, source, get_asset, give_asset, get_quantity, give_quantity, expiration, fee, callback){
    // console.log('createOrder=', network, source, get_asset, give_asset, get_quantity, give_quantity, expiration, fee, callback);
    var data = {
       method: "create_order",
       params: {
            source: source,
            get_asset: get_asset,
            get_quantity: get_quantity,
            give_asset: give_asset,
            give_quantity: give_quantity,
            expiration: expiration,
            // Temp fix for bug in API (https://github.com/CounterpartyXCP/counterparty-lib/issues/1025)
            fee_required: 0,
            fee_provided: 0,
            fee: parseInt(fee)
        },
        jsonrpc: "2.0",
        id: 0
    };
    cpRequest(network, data, function(o){
        if(typeof callback === 'function')
            callback(o);
    });
}

// Handle creating dogepay transaction
function createDogepay(network, source, order_match_id, fee, callback){
    // console.log('createDogepay=', network, source, order_match_id, fee, callback);
    var data = {
       method: "create_dogepay",
       params: {
            source: source,
            order_match_id: order_match_id,
            fee: parseInt(fee)
        },
        jsonrpc: "2.0",
        id: 0
    };
    cpRequest(network, data, function(o){
        if(typeof callback === 'function')
            callback(o);
    });
}

// Handle creating burn transaction
function createBurn(network, source, quantity, fee, callback){
    // console.log('createBurn=',network, source, quantity, fee, callback);
    var data = {
       method: "create_burn",
       params: {
            source: source,
            quantity: parseInt(quantity),
            fee: parseInt(fee)
        },
        jsonrpc: "2.0",
        id: 0
    };
    cpRequest(network, data, function(o){
        if(typeof callback === 'function')
            callback(o);
    });
}


// Handle creating destroy transaction
function createDestroy(network, source, asset, quantity, memo, fee, callback){
    // console.log('createBurn=',network, source, quantity, fee, callback);
    var data = {
       method: "create_destroy",
       params: {
            source: source,
            asset: asset,
            quantity: parseInt(quantity),
            fee: parseInt(fee)
        },
        jsonrpc: "2.0",
        id: 0
    };
    if(memo)
        data.params.tag = memo;
    cpRequest(network, data, function(o){
        if(typeof callback === 'function')
            callback(o);
    });
}

// Handle creating sweep transaction
function createSweep(network, source, destination, flags, memo, fee, callback){
    // console.log('createSweep=',network, source, destination, flags, memo, fee, callback);
    var data = {
       method: "create_sweep",
       params: {
            source: source,
            destination: destination,
            flags: parseInt(flags),
            memo: memo,
            fee: parseInt(fee)
        },
        jsonrpc: "2.0",
        id: 0
    };
    cpRequest(network, data, function(o){
        if(typeof callback === 'function')
            callback(o);
    });
}


// Handle creating dispenser transaction
function createDispenser(network, source, destination, asset, escrow_amount, give_amount, doge_amount, status, fee, oracle_address, callback){
    // console.log('createDispenser=',network, source, destination, asset, escrow_amount, give_amount, doge_amount, status, fee, oracle_address, callback);
    var data = {
       method: "create_dispenser",
       params: {
            source: source,
            asset: asset,
            escrow_quantity: parseInt(escrow_amount),
            give_quantity: parseInt(give_amount),
            mainchainrate: parseInt(doge_amount),
            status:  parseInt(status),
            fee: parseInt(fee)
        },
        jsonrpc: "2.0",
        id: 0
    };
    // Handle opening and closing dispensers on empty addresses by passing open_address
    if(source!=destination){
        data.params.open_address = destination;
        data.params.status = (status==10) ? 10 : 1;
    }
    // Handle setting up an oracled dispenser by passing forward the oracle address
    if(oracle_address!='')
        data.params.oracle_address = oracle_address;
    cpRequest(network, data, function(o){
        if(typeof callback === 'function')
            callback(o);
    });
}



// Handle signing a transaction using a hardware wallet
function signHardwareWalletTransaction(network, source, unsignedTx, callback){
    console.log('signHardwareWalletTransaction network, source, unsignedTx=',network, source, unsignedTx);
    var info = getWalletAddressInfo(source),
        type = info.type,
        url  = 'https://freewallet.io/hardware/',
        data = 'network=' + network + '&address=' + source + '&path=' + encodeURIComponent(info.path) + '&tx=' + unsignedTx;
    if(type==4) url += 'trezor'
    if(type==5) url += 'ledger'
    if(type==6) url += 'keepkey'
    url += '/sign.html?' + data;
    // Display message 
    dialogConfirm('Sign with Hardware wallet', 'You will now be taken to freewallet.io to sign this transaction using your hardware device.', false, false, function(confirm){
        if(confirm){
            console.log('sending user to url:', url);
            // Close all open dialog boxes
            dialogClose();
            // Open external window to sign the transaction
            if(is_nwjs()){
                var nw   = require('nw.gui');
                nw.Shell.openExternal(url);
            } else {
                window.open(url,'_blank');
            }
        }
    });
}

// Handle checking if an address is a hardware wallet
function isHardwareWallet(address){
    var info  = getWalletAddressInfo(address),
        types = [4,5,6];
    if(types.indexOf(info.type)!=-1)
        return true;
    return false;
}

// Handle signing a transaction based on what type of address it is
function signTransaction(network, source, destination, unsignedTx, callback){
    // Check if this transaction should include a donation
    unsignedTx = checkDonate(network, source, destination, unsignedTx);
    if(isHardwareWallet(source)){
        signHardwareWalletTransaction(network, source, unsignedTx);
    } else {
        var net      = (network=='testnet') ? 'testnet' : 'mainnet', 
            bcName   = (net=='testnet') ? 'dogetestnet' : 'dogemainnet', // Network name in bitcore
            bcNet    = bc.Networks[bcName], // Bitcore Network
            callback = (typeof callback === 'function') ? callback : false,
            privKey  = getPrivateKey(net, source);
        if(!privKey){
            if(callback)
                callback(false);
            return;
        }
        // Set the appropriate network and get key
        NETWORK   = bcNet;
        var dwKey = new DWPrivateKey(privKey);
        // Convert destination to array if not already
        if(typeof(destination)==='string')
            destination = [destination];
        // Callback to processes response from signRawTransaction()
        var cb = function(e, signedTx){
            if(e)
                console.log('error =',e);
            if(callback)
                callback(signedTx);
        }
        // Check if first input is P2SH
        var tx             = bitcoinjs.Transaction.fromHex(unsignedTx),
            txScript       = bitcoinjs.script.decompile(tx.ins[0].script),
            sourceIsBech32 = isBech32(source),
            hasDestBech32  = destination.reduce((p, x) => p || isBech32(x), false),
            hasAnyBech32   = hasDestBech32 || sourceIsBech32,
            hasAnyP2SH     = isP2SH(txScript[0]);
        // Handle signing P2SH inputs
        if(hasAnyP2SH){
            signP2SHTransaction(network, source, destination, unsignedTx, callback);
        // Handle signing bech32 addresses
        } else if(hasAnyBech32){
            // Use bitcoinjs implementation
            var tx      = bitcoinjs.Transaction.fromHex(unsignedTx),
                netName = (net=='testnet') ? 'dogetestnet' : 'dogemainnet', // bitcoinjs
                network = bitcoinjs.networks[netName],
                txb     = new bitcoinjs.TransactionBuilder(network),
                keypair = bitcoinjs.ECPair.fromWIF(dwKey.getWIF(), network);
            // Callback to modify transaction after we get a list of UTXOs back
            var utxoCb = function(data){
                var utxoMap = {};
                data.forEach(utxo => {
                    utxoMap[utxo.txid] = utxo;
                });
                if(sourceIsBech32){
                    var input = bitcoinjs.payments.p2wpkh({ pubkey: keypair.publicKey, network: network });
                } else {
                    var input = bitcoinjs.payments.p2pkh({ pubkey: keypair.publicKey, network: network });
                }
                // Handle adding inputs
                for(var i=0; i < tx.ins.length; i++){
                    // We get reversed tx hashes somehow after parsing
                    var txhash = tx.ins[i].hash.reverse().toString('hex');
                    var prev = utxoMap[txhash];
                    if(prev)
                        txb.addInput(tx.ins[i].hash.toString('hex'), prev.vout, null, input.output);
                }
                // Handle adding outputs
                for(var i=0; i < tx.outs.length; i++){
                    var txout = tx.outs[i];
                    txb.addOutput(txout.script, txout.value);
                }
                // var signedHex = txb.build().toHex();
                // console.log('signedHex before=',signedHex);                
                // Loop through the inputs and sign
                for (var i=0; i < tx.ins.length; i++) {
                    var txhash = tx.ins[i].hash.toString('hex');
                    if(txhash in utxoMap){
                        var prev = utxoMap[txhash];
                        var redeemScript = undefined;
                        /*if (hasDestBech32) {
                          redeemScript =  // Future support for P2WSH
                        }*/
                        // Math.floor is less than ideal in this scenario, we need to get the raw satoshi value in the utxo map
                        txb.sign(i, keypair, null, null, prev.value, redeemScript);
                    } else {
                        // Throw error that we couldn't sign tx
                        console.log("Failed to sign transaction: " + "Incomplete SegWit inputs");
                        // return;
                    }
                }
                var signedHex = false,
                    error     = false;
                try {
                    signedHex = txb.build().toHex();
                } catch(e){
                    error = e;
                }
                cb(error, signedHex);
            }
            // Get list of utxo
            getUTXOs(net, source, utxoCb);
        } else {
            // Sign using bitcore
            DWBitcore.signRawTransaction(unsignedTx, dwKey, cb);
        }
    }
}

// Handle signing a transaction based on what type of address it is
function signP2SHTransaction(network, source, destination, unsignedTx, callback){
    var net        = (network=='testnet') ? 'testnet' : 'mainnet', 
        bjName     = (net=='testnet') ? 'dogetestnet' : 'dogemainnet', // Network name in bitcoinjs
        bjNet      = bj.networks[bjName], // BitcoinJS Network        
        callback   = (typeof callback === 'function') ? callback : false,
        privKey    = getPrivateKey(net, source);
    if(!privKey){
        if(callback)
            callback(false);
        return;
    }
    var dwKey      = new DWPrivateKey(privKey),
        keyPair    = bitcoinjs.ECPair.fromWIF(dwKey.getWIF(), bjNet),
        dataTx     = bitcoinjs.Transaction.fromHex(unsignedTx), // The unsigned second part of the 2 part P2SH transactions
        sigType    = bitcoinjs.Transaction.SIGHASH_ALL;         // This shouldn't be changed unless you REALLY know what you're doing
    // Loop through all inputs and sign
    for (let i=0; i < dataTx.ins.length; i++) {
        var chunks = bitcoinjs.script.decompile(dataTx.ins[i].script),
            pushes = [],
            opcodeIndex = -1;
        if(!chunks){
            if(callback)
                callback(false);
            return;
        }
        for(var j=0; j < chunks.length; j++){
            if(typeof chunks[j] === 'number'){
                opcodeIndex = j;
                break;
            }
            pushes.push(chunks[j]);
        }
        // Older servers appended the temporary P2SH output script without
        // pushing it. It is only a signing placeholder and must not appear in
        // the final scriptSig.
        if(opcodeIndex !== -1){
            var tail = chunks.slice(opcodeIndex);
            if(tail.length !== 3 ||
               tail[0] !== bitcoinjs.opcodes.OP_HASH160 ||
               !tail[1] || tail[1].length !== 20 ||
               tail[2] !== bitcoinjs.opcodes.OP_EQUAL){
                if(callback)
                    callback(false);
                return;
            }
        } else if(pushes.length > 1) {
            var possibleOutput = bitcoinjs.script.decompile(pushes[pushes.length - 1]);
            if(possibleOutput && possibleOutput.length === 3 &&
               possibleOutput[0] === bitcoinjs.opcodes.OP_HASH160 &&
               possibleOutput[1] && possibleOutput[1].length === 20 &&
               possibleOutput[2] === bitcoinjs.opcodes.OP_EQUAL)
                pushes.pop();
        }
        if(!pushes.length){
            if(callback)
                callback(false);
            return;
        }
        var redeemScript = pushes[pushes.length - 1],
            sigHash    = dataTx.hashForSignature(i, redeemScript, sigType),
            sig        = keyPair.sign(sigHash),
            encodedSig = bitcoinjs.script.signature.encode(sig, sigType);
        // Rebuild the scriptSig from stack elements so every opcode is a push.
        dataTx.ins[i].script = bitcoinjs.script.compile([encodedSig].concat(pushes));
    }
    var signedHex = dataTx.toHex();
    if(callback)
        callback(signedHex);
}

// Handle getting a list of raw UTXOs for a given address
function getUTXOs(network, address, callback){
    var utxos = [];
    var data = {
       method: "get_unspent_txouts",
       params: {
            address: address,
            unconfirmed: true
        },
        jsonrpc: "2.0",
        id: 0
    };
    cpRequest(network, data, function(o){
        if(o && o.result){
            o.result.forEach(function(utxo){
                utxos.push(utxo);
            });
        }
        if(callback)
            callback(utxos);
    });
}

// Handle signing a message and returning the signature
function signMessage(network, source, message){
    var net = (network=='testnet') ? 'testnet' : 'mainnet',
        privateKey = getPrivateKey(net, source);
    if(!privateKey)
        return false;
    var key = bc.PrivateKey.fromWIF(privateKey),
        previousMagic = bc.Message.MAGIC_BYTES;
    try {
        bc.Message.MAGIC_BYTES = new bc.deps.Buffer('Dogecoin Signed Message:\n');
        return bc.Message(message).sign(key);
    } finally {
        bc.Message.MAGIC_BYTES = previousMagic;
    }
}

// Broadcast a given transaction
function broadcastTransaction(network, tx, callback){
    // Prevent broadcasting any other transaction for 5 seconds
    // Temporary solution to prevent issue where occasionally duplicate transaction is created and broadcast
    // Remove this hack fix once we have determined why duplicate transaction is being created
    if(DW.BROADCAST_LOCK==true){
        cbError('Broadcasting another transaction too quickly',callback);
        return;
    } else {
        DW.BROADCAST_LOCK = true;
        setTimeout(function(){ 
            DW.BROADCAST_LOCK = false;
        }, 5000);
    }
    console.log('signed transaction=', tx);
    // First try to broadcast using the Explorer API
    $.ajax({
        type: "POST",
        url: DW.EXPLORER_API +  '/api/send_tx',
        data: { 
            tx_hex: tx 
        },
        complete: function(o){
            // console.log('o=',o);
            // Handle successful broadcast
            if(o && o.responseJSON && o.responseJSON.tx_hash){
                var txid = o.responseJSON.tx_hash;
                if(callback)
                    callback(txid);
                if(txid)
                    console.log('Broadcasted transaction hash=',txid);
            } else {
                // If the request to explorer API failed, fallback to blockcypher API
                var net = (network=='testnet') ? 'test3' : 'main',
                    url  = 'https://api.blockcypher.com/v1/doge/'+ net +'/txs/push';
                $.ajax({
                    type: "POST",
                    url: url,
                    data: JSON.stringify({ tx }),
                    complete: function(o){
                        // Handle successful broadcast
                        if(o && o.responseJSON && o.responseJSON.tx && o.responseJSON.tx.hash){
                            var txid = o.responseJSON.tx.hash;
                            if(callback)
                                callback(txid);
                            if(txid)
                                console.log('Broadcast transaction tx_hash=',txid);
                        } else {
                            cbError(o, 'Error while trying to broadcast signed transaction',callback);
                        }
                    }
                });
            }
        }
    });
}

/* 
 * Dialog boxes 
 * https://nakupanda.github.io/bootstrap3-dialog/
 */

// Generic dialog box to handle simple messages
function dialogMessage( title, message, error, closable, callback ){
    var title = (error) ? '<i class="fa fa-lg fa-fw fa-exclamation-circle"></i> Error' : title; 
    BootstrapDialog.show({
        type: 'type-default',
        id: 'dialog-message',
        title: title,
        message: message,
        closable: (closable==false) ? false : true,
        closeByBackdrop: false,
        buttons:[{
            label: 'Ok',
            icon: 'fa fa-lg fa-fw fa-thumbs-up',       
            cssClass: 'btn-success',
            hotkey: 13,
            action: function(msg){
                msg.close();
                if(typeof callback === 'function')
                    callback();
            }
        }]                        
    });
}

// Generic dialog box to handle simple messages
function dialogConfirm( title, message, error, closable, callback, failCb ){
    var title = (error) ? '<i class="fa fa-lg fa-fw fa-exclamation-circle"></i> Error' : title; 
    BootstrapDialog.show({
        type: 'type-default',
        title: title,
        message: message,
        closable: (closable==false) ? false : true,
        closeByBackdrop: false,
        buttons:[{
            label: 'No',
            icon: 'fa fa-lg fa-fw fa-thumbs-down',       
            cssClass: 'btn-danger',
            action: function(msg){
                msg.close();
                if(failCb==true && typeof callback === 'function')
                    callback(false); // indicate failure
            }
        },{
            label: 'Yes',
            icon: 'fa fa-lg fa-fw fa-thumbs-up',       
            cssClass: 'btn-success',
            hotkey: 13,
            action: function(msg){
                msg.close();
                if(typeof callback === 'function')
                    callback(true); // indicate success
            }
        }]                        
    });
}

// Function to handle closing dialog boxes by id
function dialogClose(id){
    $.each(BootstrapDialog.dialogs, function(dialog_id, dialog){
        if(dialog_id==id||typeof id === 'undefined')
            dialog.close();
    });
}

// 'Coming Soon' dialog box0
function dialogComingSoon(){
    dialogMessage('Coming Soon', 'The feature you are trying to access will be coming soon.', false);
}

// 'About Wallet' dialog box
function dialogAbout(){
    BootstrapDialog.show({
        type: 'type-default',
        title: '<i class="fa fa-lg fa-fw fa-info-circle"></i> About DogeWallet',
        id: 'dialog-about',
        closeByBackdrop: false,
        message: $('<div></div>').load('html/about.html')
    });
}

// 'View Address' dialog box
function dialogViewAddress(address){
    BootstrapDialog.show({
        type: 'type-default',
        cssClass: 'doge-wallet-address',
        closeByBackdrop: false,
        title: '<i class="fa fa-lg fa-fw fa-qrcode"></i> View Address',
        message: function(dialog){
            var msg = $('<div class="text-center"></div>');
            addr = (address) ? address : getWalletAddress();
            msg.qrcode({ text: addr });
            msg.append('<div id="viewAddress" style="margin-top:10px" class="doge-wallet-blackbox"></div>');
            msg.find('#viewAddress').text(addr);
            return msg;
        },
        buttons:[{
            label: 'Copy',
            icon: 'fa fa-lg fa-fw fa-save',       
            cssClass: 'btn-info', 
            action: function(dialog){
                // Handle copying the address to the system clipboard
                var address = $('#viewAddress').text();
                if(typeof nw != 'undefined'){
                    var clipboard = nw.Clipboard.get();
                    clipboard.set(address, 'text');
                }
            }
        },{
            label: 'Cancel',
            icon: 'fa fa-lg fa-fw fa-thumbs-down',       
            cssClass: 'btn-danger', 
            action: function(dialog){
                dialog.close();
            }
        },{
            label: 'Ok',
            icon: 'fa fa-lg fa-fw fa-thumbs-up',       
            cssClass: 'btn-success', 
            hotkey: 13,
            action: function(dialog){
                dialog.close();
            }
        }]
    });
}

// 'Remove Wallet Address' dialog box
function dialogRemoveWalletAddress(address){
    // Make sure wallet is unlocked
    if(dialogCheckLocked('remove an address'))
        return;
    dialogConfirm( 'Are you Sure?', 'Remove address ' + escapeHtml(address) + ' from your wallet?', false, true, function(){
        removeWalletAddress(address);
        updateAddressList();
    });
}

// View Private key for current address
function dialogViewPrivateKey(address){
    var address = (address) ? address : DW.WALLET_ADDRESS;
    // Make sure wallet is unlocked before showing send dialog box
    if(!ss.getItem('wallet')){
        dialogMessage('Wallet Locked!', 'You will need to unlock your wallet before you can view the private key', true);
        return;
    }
    var info = getWalletAddressInfo(address);
    if(info && parseInt(info.type)==3){
        dialogMessage('Watch-only address', 'This is a watch-only address. Its private key is not stored in this wallet.', false);
        return;
    }
    if(dialogCheckAddressAccess('view its private key', address))
        return;
    BootstrapDialog.show({
        type: 'type-default',
        cssClass: 'dialog-view-privkey',
        closeByBackdrop: false,
        title: '<i class="fa fa-lg fa-fw fa-user-secret"></i> Private Key for ' + escapeHtml(address),
        message: function(dialog){
            var msg  = $('<div class=""></div>'),
                net  = (DW.WALLET_NETWORK==2) ? 'testnet' : 'mainnet';
                addr = (address) ? address : DW.WALLET_ADDRESS,
                key  = getPrivateKey(net, addr, true);
            msg.append($('<div>').addClass('doge-wallet-blackbox').css('margin-top', '10px').text(key));
            msg.append('<div class="alert alert-danger fade in center bold">' +
                            '<h3>Write this private key down and keep it safe!</h3>' +
                            '<ul>' +
                                '<li>Please make sure nobody can look over your shoulder or see your screen.</li>' +
                                '<li>If someone gets this private key, they also gain access to any funds.</li>' +
                            '</ul>' +
                        '</div>');
            return msg;
        },
        buttons:[{
            label: 'Cancel',
            icon: 'fa fa-lg fa-fw fa-thumbs-down',       
            cssClass: 'btn-danger', 
            action: function(dialog){
                dialog.close();
            }
        },{
            label: 'Ok',
            icon: 'fa fa-lg fa-fw fa-thumbs-up',       
            cssClass: 'btn-success', 
            hotkey: 13,
            action: function(dialog){
                dialog.close();
            }
        }]
    });
}

// 'Change Address' dialog box
function dialogChangeAddress(){
    BootstrapDialog.show({
        type: 'type-default',
        id: 'dialog-change-address',
        cssClass: 'dialog-change-address',
        closeByBackdrop: false,
        title: '<i class="fa fa-lg fa-fw fa-bitcoin"></i> Change Wallet Address',
        message: $('<div></div>').load('html/address/change.html'),
    });
}

// 'Create/Enter Password' dialog box
function dialogPassword( enable, callback ){
    var title = (enable) ? 'Enter new wallet password' : 'Enter wallet password';
    BootstrapDialog.show({
        type: 'type-default',
        title: '<i class="fa fa-lg fa-fw fa-lock"></i> ' + title,
        cssClass: 'doge-wallet-password',
        closable: false,
        closeByBackdrop: false,
        message: function(dialog){
            var msg = $('<div></div>');
            msg.append('<input name="wallet_password" type="text" class="form-control"  placeholder="Enter Password" autocomplete="off" style="-webkit-text-security: disc;"/>');
            if(enable){
                msg.append('<input name="wallet_confirm_password" type="text" class="form-control"  placeholder="Confirm Password" autocomplete="off" style="margin: 10px 0px; -webkit-text-security: disc" />');
                msg.append('<p class="justify no-bottom-margin">This password will be used to encrypt your wallet to give you an additional layer of protection against unauthorized use.</p>')
            }
            return msg;
        },
        onshown: function(dialog){
            $('[name="wallet_password"]').focus();
        },
        buttons:[{
            label: 'Cancel',
            icon: 'fa fa-lg fa-fw fa-thumbs-down',       
            cssClass: 'btn-danger', 
            action: function(dialog){
                // Set flag to indicate user has skipped auth, and not prompt again until needed.
                if(!enable)
                    ss.setItem('skipWalletAuth',1)
                dialog.close();
                updateWalletOptions();
            }
        },{
            label: 'Ok',
            icon: 'fa fa-lg fa-fw fa-thumbs-up',       
            cssClass: 'btn-success', 
            hotkey: 13,
            action: function(dialog){
                var pass = $('[name="wallet_password"]').val(),
                    err  = false;
                // Validate that password meets minimum requirements (7 chars, 1 number)
                if(pass.length <=6){
                    err = 'Wallet password must be at least 7 characters long';
                } else if(!/\d/.test(pass)){
                    err = 'Wallet password must contain at least 1 number';
                } else if(enable){
                    var confirm = $('[name="wallet_confirm_password"]').val();
                    if(pass!=confirm)
                        err = 'Password and Confirmation password do not match!';
                }
                if(err){
                    dialogMessage(null, err, true);
                } else {
                    // Enable wallet encryption
                    if(enable){
                        encryptWallet(pass);
                        lockWallet();
                        updateWalletOptions();
                        dialog.close();
                        dialogMessage('<i class="fa fa-lg fa-fw fa-lock"></i> Wallet password enabled', 'Your wallet password is now enabled and your wallet is encrypted.');
                    } else {
                        // Validate wallet password
                        if(isValidWalletPassword(pass)){
                            decryptWallet(pass);
                            dialog.close();
                            DW.WALLET_LAST_UNLOCKED = Date.now();
                            dialogMessage('<i class="fa fa-lg fa-fw fa-unlock"></i> Wallet unlocked', 'Your wallet is now unlocked and available for use');
                            updateWalletOptions();
                        } else {
                            dialogMessage(null, 'Invalid password', true);
                        }
                    }
                    // If we have a callback, call it
                    if(typeof callback=='function')
                        callback();
                }
            }
        }]
    });    
}

// 'Lock Wallet' dialog box
function dialogLock(){
    lockWallet();
    updateWalletOptions();
    dialogMessage('<i class="fa fa-lg fa-fw fa-lock"></i> Wallet locked', 'Your wallet has been locked and is unavailable for use.');
}

// 'View Passphrase' dialog box
function dialogPassphrase(){
    BootstrapDialog.show({
        type: 'type-default',
        cssClass: 'dialog-view-passphrase',
        closeByBackdrop: false,
        title: '<i class="fa fa-lg fa-fw fa-eye"></i> View Wallet Passphrase',
        message: function(dialog){
            var msg = $('<div></div>');
            msg.append('<p>Your twelve-word wallet passphrase is shown in the black box below.</p>');
            msg.append($('<div>').addClass('doge-wallet-passphrase').text(getWalletPassphrase()));
            msg.append('<div class="alert alert-danger fade in center bold">' +
                            '<h3>Write your passphrase down and keep it safe!</h3>' +
                            '<ul>' +
                                '<li>If you lose this passphrase, you will lose access to your wallet <i>forever</i>.</p>' +
                                '<li>If someone gets your passphrase, they gain access to your wallet.</p>' +
                                '<li>We do not store your passphrase and cannot recover it if lost.</p>' +
                            '</ul>' +
                        '</div>');
            return msg;
        },
        buttons:[{
            label: 'Ok',
            icon: 'fa fa-lg fa-fw fa-thumbs-up',       
            cssClass: 'btn-success', 
            hotkey: 13,
            action: function(dialog){
                dialog.close();
            }
        }]
    });
}

// 'Enter Passphrase' dialog box
function dialogManualPassphrase(){
    BootstrapDialog.show({
        type: 'type-default',
        id: 'dialog-manual-passphrase',
        closeByBackdrop: false,
        title: '<i class="fa fa-lg fa-fw fa-keyboard-o"></i> Enter Passphrase',
        message: $('<div></div>').load('html/passphrase-existing.html')
    });
}

// 'New Wallet Passphrase' dialog box
function dialogNewPassphrase(){
    var pass = new Mnemonic(128).toWords().toString().replace(/,/gi, " ");
    BootstrapDialog.show({
        type: 'type-default',
        id: 'dialog-new-passphrase',
        cssClass: 'dialog-new-passphrase',
        title: '<i class="fa fa-lg fa-fw fa-eye"></i> New Wallet Passphrase',
        closable: false,
        closeByBackdrop: false,
        message: $('<div></div>').load('html/passphrase.html')
    });
}

// 'Import Private Keys' dialog box
function dialogImportPrivateKey(){
    // Make sure wallet is unlocked
    if(dialogCheckLocked('import private keys'))
        return;
    BootstrapDialog.show({
        type: 'type-default',
        id: 'dialog-import-privkey',
        closeByBackdrop: false,
        title: '<i class="fa fa-lg fa-fw fa-key"></i> Import Private Keys',
        message: $('<div></div>').load('html/address/import.html')
    });
}


// 'New Version Available' dialog box
function dialogUpdateAvailable(version){
    BootstrapDialog.show({
        type: 'type-default',
        closeByBackdrop: false,
        title: '<i class="fa fa-lg fa-fw fa-upload"></i> New version available!',
        message: function(dialog){
            var msg = $('<div class="center"></div>');
            msg.append($('<p>').text('A new version of DogeWallet (' + version + ') is now available for download!'));
            return msg;
        },
        buttons:[{
            label: 'Ignore',
            icon: 'fa fa-lg fa-fw fa-ban',       
            cssClass: 'btn-danger', 
            action: function(dialog){
                dialog.close();
            }
        },{
            label: 'Download Now',
            icon: 'fa fa-lg fa-fw fa-download',       
            cssClass: 'btn-success', 
            hotkey: 13,
            action: function(dialog){
                if(is_nwjs()){
                    var nw   = require('nw.gui'),
                        os   = require('os'),
                        plat = os.platform(),
                        arch = os.arch(),
                        file = 'DogeWallet.',
                        url  = 'https://github.com/DogepartyXDP/dogewallet-desktop/releases/download/v' + encodeURIComponent(String(version)) + '/';
                    // Determine the correct file to download based off platform and architecture
                    if(plat=='darwin'){
                        file += 'osx64.dmg';
                    } else if(plat=='win32'){
                        file += (arch=='x64') ? 'win64' : 'win32';
                        file += '.exe'
                    } else {
                        file += (arch=='x64') ? 'linux64' : 'linux32';
                        file += '.tgz'
                    }
                    url += file;
                    nw.Shell.openExternal(url);
                } else {
                    var url = 'https://github.com/DogepartyXDP/dogewallet-desktop/releases/tag/v' + version;
                    window.open(url);
                }
            }
        }]
    });
}


// Import Hardware wallet address dialog box
function dialogImportHardwareAddress(){
    // Make sure wallet is unlocked
    if(dialogCheckLocked('add new addresses'))
        return;
    BootstrapDialog.show({
        type: 'type-default',
        id: 'dialog-import-hardware-address',
        closeByBackdrop: false,
        title: '<i class="fa fa-fw fa-lock"></i> Choose your Hardware wallet',
        message: $('<div></div>').load('html/address/import-hardware-wallet.html'),
    });
}

// 'Add New Address' dialog box
function dialogAddAddress(){
    // Make sure wallet is unlocked
    if(dialogCheckLocked('add new addresses'))
        return;
    BootstrapDialog.show({
        type: 'type-default',
        id: 'dialog-add-new-address',
        closeByBackdrop: false,
        title: '<i class="fa fa-fw fa-plus-circle"></i> Add New Address',
        message: $('<div></div>').load('html/address/add.html'),
    });
}


// Function to handle checking if the wallet is unlocked and displaying an error, and return false if 
function dialogCheckLocked(action, callback){
    if(!ss.getItem('wallet')){
        dialogMessage('Wallet Locked!', 'You will need to unlock your wallet before you can ' + action, true, true, callback);
        return true;
    }
}

// Stop sensitive actions when a legacy indexed address does not match the active seed.
function dialogCheckAddressAccess(action, address){
    var address = address || DW.WALLET_ADDRESS;
    if(!canAccessWalletAddress(address)){
        dialogMessage('Address Unavailable', 'The active wallet seed does not derive ' + escapeHtml(address) + '. You cannot ' + escapeHtml(action) + ' with this address. Remove the stale address from the Addresses screen or reopen the wallet that controls it.', true);
        return true;
    }
    return false;
}

// 'Send Funds' dialog box
function dialogSend(){
    // Make sure wallet is unlocked
    if(dialogCheckLocked('send funds'))
        return;
    if(dialogCheckAddressAccess('send funds', DW.WALLET_ADDRESS))
        return;
    BootstrapDialog.show({
        type: 'type-default',
        id: 'dialog-send',
        cssClass: 'dialog-send-funds',
        closeByBackdrop: false,
        title: '<i class="fa fa-fw fa-paper-plane"></i> Send Funds',
        message: $('<div></div>').load('html/send.html'),
    });
}

// 'Create Token' dialog box
function dialogCreateToken(){
    // Make sure wallet is unlocked
    if(dialogCheckLocked('create a token'))
        return;
    BootstrapDialog.show({
        type: 'type-default',
        id: 'dialog-create-token',
        closeByBackdrop: false,
        title: '<i class="fa fa-fw fa-plus-circle"></i> Create a Token',
        message: $('<div></div>').load('html/issuance/token.html'),
    });
}

// 'Change Description' dialog box
function dialogChangeDescription(){
    // Make sure wallet is unlocked
    if(dialogCheckLocked('change a token description'))
        return;
    BootstrapDialog.show({
        type: 'type-default',
        id: 'dialog-change-description',
        closeByBackdrop: false,
        title: '<i class="fa fa-fw fa-edit"></i> Change Token Description',
        message: $('<div></div>').load('html/issuance/description.html'),
    });
}

// 'Issue Supply' dialog box
function dialogIssueSupply(){
    // Make sure wallet is unlocked
    if(dialogCheckLocked('issue token supply'))
        return;
    BootstrapDialog.show({
        type: 'type-default',
        id: 'dialog-issue-supply',
        closeByBackdrop: false,
        title: '<i class="fa fa-fw fa-bank"></i> Issue Supply',
        message: $('<div></div>').load('html/issuance/supply.html'),
    });
}

// 'Reset Supply' dialog box
function dialogResetSupply(){
    // Make sure wallet is unlocked
    if(dialogCheckLocked('reset token supply'))
        return;
    BootstrapDialog.show({
        type: 'type-default',
        id: 'dialog-reset-supply',
        closeByBackdrop: false,
        title: '<i class="fa fa-fw fa-refresh"></i> Reset Supply',
        message: $('<div></div>').load('html/issuance/reset.html'),
    });
}

// 'Transfer Ownership' dialog box
function dialogTransferOwnership(){
    // Make sure wallet is unlocked
    if(dialogCheckLocked('transfer ownership of a token'))
        return;
    BootstrapDialog.show({
        type: 'type-default',
        id: 'dialog-transfer-ownership',
        closeByBackdrop: false,
        title: '<i class="fa fa-fw fa-exchange"></i> Transfer Ownership',
        message: $('<div></div>').load('html/issuance/transfer.html'),
    });
}

// 'Lock Supply' dialog box
function dialogLockSupply(){
    // Make sure wallet is unlocked
    if(dialogCheckLocked('lock the supply of a token'))
        return;
    BootstrapDialog.show({
        type: 'type-default',
        id: 'dialog-lock-supply',
        closeByBackdrop: false,
        title: '<i class="fa fa-fw fa-lock"></i> Lock Supply',
        message: $('<div></div>').load('html/issuance/lock.html'),
    });
}

// 'Lock Supply' dialog box
function dialogBroadcastMessage(){
    // Make sure wallet is unlocked
    if(dialogCheckLocked('broadcast a message'))
        return;
    BootstrapDialog.show({
        type: 'type-default',
        id: 'dialog-broadcast-message',
        closeByBackdrop: false,
        title: '<i class="fa fa-fw fa-bullhorn"></i> Broadcast Message',
        message: $('<div></div>').load('html/broadcast.html'),
    });
}

// 'Create Order' dialog box
function dialogBuyAccess(){
    // Make sure wallet is unlocked
    if(dialogCheckLocked('create an order'))
        return;
    BootstrapDialog.show({
        type: 'type-default',
        id: 'dialog-buy-access',
        closeByBackdrop: false,
        title: '<i class="fa fa-fw fa-exclamation-circle"></i> Get Access Now',
        message: $('<div></div>').load('html/buyaccess.html'),
    });
}

// 'Create Order' dialog box
function dialogOrder(){
    // Make sure wallet is unlocked
    if(dialogCheckLocked('create an order'))
        return;
    BootstrapDialog.show({
        type: 'type-default',
        id: 'dialog-create-order',
        closeByBackdrop: false,
        title: '<i class="fa fa-fw fa-exclamation-circle"></i> Confirm ' + '<span class="order-type"></span>' + ' Order?',
        message: $('<div></div>').load('html/exchange/order.html'),
    });
}

// 'Sign Message' dialog box
function dialogSignMessage(uriAction){
    // Make sure wallet is unlocked
    if(dialogCheckLocked('sign a message')){
        if(uriAction)
            finishURIAction();
        return;
    }
    if(dialogCheckAddressAccess('sign a message', DW.WALLET_ADDRESS)){
        if(uriAction)
            finishURIAction();
        return;
    }
    BootstrapDialog.show({
        type: 'type-default',
        id: 'dialog-sign-message',
        closeByBackdrop: false,
        title: '<i class="fa fa-fw fa-envelope"></i> Sign Message',
        message: $('<div></div>').load('html/sign/message.html'),
        onhidden: function(){
            if(uriAction)
                finishURIAction();
        }
    });
}

// 'Sign Transaction' dialog box
function dialogSignTransaction(){
    // Make sure wallet is unlocked
    if(dialogCheckLocked('sign a transaction'))
        return;
    if(dialogCheckAddressAccess('sign a transaction', DW.WALLET_ADDRESS))
        return;
    BootstrapDialog.show({
        type: 'type-default',
        id: 'dialog-sign-transaction',
        closeByBackdrop: false,
        title: '<i class="fa fa-fw fa-file-text"></i> Sign Transaction',
        message: $('<div></div>').load('html/sign/transaction.html'),
    });
}

// 'Burn' dialog box
function dialogBurn(){
    // Make sure wallet is unlocked
    if(dialogCheckLocked('burn DOGE for XDP'))
        return;
    BootstrapDialog.show({
        type: 'type-default',
        id: 'dialog-burn',
        closeByBackdrop: false,
        title: '<i class="fa fa-fw fa-fire"></i> Burn',
        message: $('<div></div>').load('html/burn.html'),
    });
}

// 'Destroy' dialog box
function dialogDestroy(){
    // Make sure wallet is unlocked
    if(dialogCheckLocked('destroy token supply'))
        return;
    BootstrapDialog.show({
        type: 'type-default',
        id: 'dialog-destroy',
        closeByBackdrop: false,
        title: '<i class="fa fa-fw fa-trash"></i> Destroy Token Supply',
        message: $('<div></div>').load('html/destroy.html'),
    });
}

// 'Dispenser' dialog box
function dialogDispenser(){
    // Make sure wallet is unlocked
    if(dialogCheckLocked('create a dispenser'))
        return;
    BootstrapDialog.show({
        type: 'type-default',
        id: 'dialog-dispenser',
        closeByBackdrop: false,
        title: '<i class="fa fa-fw fa-arrows-h"></i> Create Dispenser',
        message: $('<div></div>').load('html/dispensers/dispenser.html'),
    });
}
// 'Dispenser Buy' dialog box
function dialogDispenserBuy(){
    // Make sure wallet is unlocked
    if(dialogCheckLocked('buy from a dispenser'))
        return;
    BootstrapDialog.show({
        type: 'type-default',
        id: 'dialog-dispenser-buy',
        closeByBackdrop: false,
        title: '<i class="fa fa-fw fa-btc"></i> Buy ' + escapeHtml(DW.DIALOG_DATA.name),
        message: $('<div></div>').load('html/dispensers/dispenser-buy.html'),
    });
}

// 'Sweep Address' dialog box
function dialogSweep(){
    // Make sure wallet is unlocked
    if(dialogCheckLocked('sweep an address'))
        return;
    BootstrapDialog.show({
        type: 'type-default',
        id: 'dialog-sweep',
        closeByBackdrop: false,
        title: '<i class="fa fa-fw fa-truck"></i> Sweep Address',
        message: $('<div></div>').load('html/address/sweep.html'),
    });
}


// 'DOGEpay' dialog box
function dialogDOGEpay(closable=true){
    // Make sure wallet is unlocked
    if(dialogCheckLocked('make a payment'))
        return;
    BootstrapDialog.show({
        type: 'type-default',
        id: 'dialog-dogepay',
        closable: closable,
        closeByBackdrop: false,
        title: '<i class="fa fa-fw fa-bitcoin"></i> Confirm DOGEpay?',
        message: $('<div></div>').load('html/dogepay.html')
    });
}


// 'Pay Distribution / Dividend' dialog box
function dialogPayDividend(){
    // Make sure wallet is unlocked
    if(dialogCheckLocked('pay dividends'))
        return;
    BootstrapDialog.show({
        type: 'type-default',
        id: 'dialog-pay-dividend',
        closeByBackdrop: false,
        title: '<i class="fa fa-fw fa-sitemap"></i> Pay Dividends',
        message: $('<div></div>').load('html/dividend.html')
    });
}

// 'Cancel Order' dialog box
function dialogCancelOrder(){
    // Make sure wallet is unlocked
    if(dialogCheckLocked('cancel an order'))
        return;
    BootstrapDialog.show({
        type: 'type-default',
        id: 'dialog-cancel-order',
        closeByBackdrop: false,
        title: '<i class="fa fa-fw fa-ban"></i> Cancel Order',
        message: $('<div></div>').load('html/exchange/cancel.html')
    });
}

// 'Close Dispenser' dialog box
function dialogCloseDispenser(){
    // Make sure wallet is unlocked
    if(dialogCheckLocked('close a dispenser'))
        return;
    BootstrapDialog.show({
        type: 'type-default',
        id: 'dialog-close-dispenser',
        closeByBackdrop: false,
        title: '<i class="fa fa-fw fa-close"></i> Close Dispenser',
        message: $('<div></div>').load('html/dispensers/close.html')
    });
}


// Confirm with user that they want to perform a callback to a remote server
function dialogConfirmCallback(uriAction){
    BootstrapDialog.show({
        type: 'type-default',
        id: 'dialog-confirm-callback',
        closeByBackdrop: false,
        title: '<i class="fa fa-fw fa-question-circle"></i> Send data to remote server?',
        message: $('<div></div>').load('html/callback.html'),
        onhidden: function(){
            if(uriAction)
                finishURIAction();
        }
    }); 
}

// 'Confirm Send' dialog box
function dialogLogout(){
    BootstrapDialog.show({
        type: 'type-default',
        closeByBackdrop: false,
        cssClass: 'dialog-logout',
        title: '<i class="fa fa-lg fa-fw fa-power-off"></i> Logout?',
        message: function(dialog){
            var msg = $('<div class="center"></div>');
            msg.append('<p>Are you sure you want to logout of Dogewallet?</p>');
            msg.append('<p>This action will remove all of your wallet information from this device.');
            msg.append('<p><div class="alert alert-danger fade in center bold">Please make sure your 12-word passphrase is written down before you logout!</p>');
            msg.append('<div class="checkbox" id="dialog-logout-confirm"><label><input type="checkbox" id="dialog-logout-confirm-checkbox"> I have <u>written down</u> or otherwise <u>securely stored</u> my passphrase before logging out.</label></div>');
            return msg;
        },
        buttons:[{
            label: 'No',
            icon: 'fa fa-lg fa-fw fa-thumbs-down',       
            cssClass: 'btn-danger', 
            action: function(dialog){
                dialog.close();
            }
        },{
            label: 'Yes',
            icon: 'fa fa-lg fa-fw fa-thumbs-up',       
            cssClass: 'btn-success', 
            hotkey: 13,
            action: function(dialog){
                if($('#dialog-logout-confirm-checkbox').is(':checked')){
                    resetWallet();
                    dialog.close();
                    dialogMessage('<i class="fa fa-lg fa-fw fa-trash"></i> Logout Complete', 'Your wallet information has been removed. You will now be returned to the setup screen.', false, false, function(){
                        dialogWelcome();
                    });
                } else {
                    $('#dialog-logout-confirm').effect( "shake", { times: 3, direction: 'up' }, 1000);
                }
            }
        }]
    });
}

// 'Enable DOGEpay' dialog box
function dialogEnableDogepay(){
    BootstrapDialog.show({
        type: 'type-default',
        title: '<i class="fa fa-lg fa-fw fa-question-circle"></i> Enable Auto-DOGEpay?',
        cssClass: 'doge-wallet-password',
        closable: false,
        closeByBackdrop: false,
        message: function(dialog){
            var msg = $('<div></div>');
            // msg.append('<div class="alert alert-info">Please enter your wallet password</div>');
            msg.append('<input name="wallet_password" type="text" class="form-control"  placeholder="Enter Password" autocomplete="off" style="-webkit-text-security: disc;"/>');
            return msg;
        },
        onshown: function(dialog){
            $('[name="wallet_password"]').focus();
        },
        buttons:[{
            label: 'Disable',
            icon: 'fa fa-lg fa-fw fa-thumbs-down',       
            cssClass: 'btn-danger', 
            action: function(dialog){
                // Confirm with user that auto-dogepay will be disabled
                dialogConfirm('Disable Auto-DOGEpay?','<div class="alert alert-danger text-center"><b>Notice</b>: Any order matches for DOGE will need to be paid manually!</div>', false, false, function(){
                    dialog.close();
                });
            }
        },{
            label: 'Enable',
            icon: 'fa fa-lg fa-fw fa-thumbs-up',       
            cssClass: 'btn-success', 
            hotkey: 13,
            action: function(dialog){
                var pass = $('[name="wallet_password"]').val(),
                    err  = false;
                // Validate that password meets minimum requirements (7 chars, 1 number)
                if(pass.length <=6){
                    err = 'Wallet password must be at least 7 characters long';
                } else if(!/\d/.test(pass)){
                    err = 'Wallet password must contain at least 1 number';
                }
                if(err){
                    dialogMessage(null, err, true);
                } else {
                    // Validate wallet password
                    if(isValidWalletPassword(pass)){
                        // Decrypt wallet and save to dogepayWallet
                        decryptWallet(pass);
                        var w = ss.getItem('wallet');
                        if(w)
                            ss.setItem('dogepayWallet',w);
                        ss.removeItem('wallet');
                        ss.removeItem('walletPassword');
                        dialog.close();
                        dialogMessage('<i class="fa fa-lg fa-fw fa-unlock"></i> Auto-DOGEpay Enabled', 'Auto-DOGEpay is now enabled and any order matches for DOGE will be automatically paid');
                    } else {
                        dialogMessage(null, 'Invalid password', true);
                    }
                    // If we have a callback, call it
                    if(typeof callback=='function')
                        callback();
                }
            }
        }]
    });  
}

// 'Add Market' dialog box
function dialogAddMarket(){
    BootstrapDialog.show({
        type: 'type-default',
        id: 'dialog-add-market',
        closeByBackdrop: false,
        title: '<i class="fa fa-fw fa-file-text"></i> Add Market',
        message: $('<div></div>').load('html/exchange/add-market.html'),
    });
}

// 'Add A Watchlist' dialog box
function dialogAddDispenserWatchlist(){
    BootstrapDialog.show({
        type: 'type-default',
        id: 'dialog-add-dispenser-watchlist',
        closeByBackdrop: false,
        title: '<i class="fa fa-fw fa-file-text"></i> Add Dispenser Watchlist',
        message: $('<div></div>').load('html/dispensers/add-watchlist.html'),
    });
}


// 'Welcome' dialog box
function dialogWelcome(){
    BootstrapDialog.show({
        type: 'type-default',
        cssClass: 'dialog-welcome',
        closable: false,
        closeByBackdrop: false,
        title: '<i class="fa fa-lg fa-fw fa-info-circle"></i> Welcome to DogeWallet',
        message: $('<div></div>').load('html/welcome.html'),
        buttons:[{
            label: 'Login to Existing Wallet',
            icon: 'fa fa-lg fa-fw fa-keyboard-o pull-left',       
            cssClass: 'btn-info pull-left', 
            action: function(dialog){
                dialogManualPassphrase();
                dialog.close();
            }
        },{
            label: 'Create New Wallet',
            icon: 'fa fa-lg fa-fw fa-plus pull-left',
            cssClass: 'btn-success pull-right', 
            hotkey: 13,
            action: function(dialog){
                dialogNewPassphrase();
                dialog.close();
            }
        }]
    });
}

// 'License Agreement' dialog box
function dialogLicenseAgreement(allowClose=false){
    BootstrapDialog.show({
        type: 'type-default',
        cssClass: 'dialog-license-agreement',
        closable: false,
        closeByBackdrop: false,
        title: '<i class="fa fa-lg fa-fw fa-info-circle"></i> License Agreement',
        message: $('<div></div>').load('html/license.html'),
        buttons:[{
            label: 'Ok',
            icon: 'fa fa-lg fa-fw fa-thumbs-up',
            cssClass: 'btn-success', 
            hotkey: 13,
            action: function(dialog){
                if(allowClose){
                    dialog.close();
                } else {
                    if($('#dialog-license-agreement-checkbox').is(':checked')){
                        ls.setItem('licenseAgreementAccept',1);
                        dialog.close();
                    } else {
                        $('#dialog-license-agreement-confirm').effect( "shake", { times: 3, direction: 'up' }, 1000);
                    }
                }
            }
        }]
    });
}


// 'Automatic Donation System (ADS) Agreement' dialog box
function dialogDonateAgreement(){
    BootstrapDialog.show({
        type: 'type-default',
        cssClass: 'dialog-donate-agreement',
        closable: false,
        closeByBackdrop: false,
        title: '<i class="fa fa-lg fa-fw fa-info-circle"></i> Automatic Donation System (ADS) Agreement',
        message: $('<div></div>').load('html/donate.html'),
        buttons:[{
            label: 'Ok',
            icon: 'fa fa-lg fa-fw fa-thumbs-up',
            cssClass: 'btn-success', 
            hotkey: 13,
            action: function(dialog){
                if($('#dialog-donate-agreement-checkbox').is(':checked')){
                    ls.setItem('donateAgreementAccept',1);
                    dialog.close();
                } else {
                    $('#dialog-donate-agreement-confirm').effect( "shake", { times: 3, direction: 'up' }, 1000);
                }
            }
        }]
    });
}

// Handle displaying a context menu based on target
function displayContextMenu(event){
   var menu = false;

    // Balances list items context menu
    var el = $( event.target ).closest('.balances-list-item');
    if(el.length!=0){
        var asset = el.attr('data-asset'),
            type  = el.attr('data-type'),
            mnu   = new nw.Menu();
        // Save asset data so it can be accessed in dialog boxes
        DW.DIALOG_DATA = { token: asset };
        mnu.append(new nw.MenuItem({ 
            label: 'View ' + asset + ' Information',
            click: function(){ loadAssetInfo(asset); }
        }));
        mnu.append(new nw.MenuItem({ 
            label: 'View ' + asset + ' Exchange Markets',
            click: function(){ 
                DW.DIALOG_DATA = { market: asset };
                loadPage('exchange'); 
            }
        }));
        if(asset!='DOGE'){
            mnu.append(new nw.MenuItem({ 
                label: 'View ' + asset + ' Dispensers',
                click: function(){ 
                    loadPage('dispensers'); 
                }
            }));
        }
        mnu.append(new nw.MenuItem({ type: 'separator' }));
        mnu.append(new nw.MenuItem({ 
            label: 'Send ' + asset + ' to...',
            click: function(){ dialogSend(); }
        }));
        if(asset=='DOGE'){
            mnu.append(new nw.MenuItem({ 
                label: 'Burn DOGE for XDP...',
                click: function(){ dialogBurn(); }
            }));
        }
        if(asset!='DOGE'){
            mnu.append(new nw.MenuItem({ 
                label: 'Create ' + asset + ' Dispenser...',
                click: function(){ dialogDispenser(); }
            }));
        }
        if(asset!='DOGE' && asset!='XDP'){
            mnu.append(new nw.MenuItem({ 
                label: 'Pay Dividends on ' + asset,
                click: function(){ dialogPayDividend(); }
            }));
        }
        if(asset!='DOGE'){
            mnu.append(new nw.MenuItem({ type: 'separator' }));
            if(asset!='XCP'){
                mnu.append(new nw.MenuItem({ 
                    label: 'Issue ' + asset + ' Supply',
                    click: function(){ dialogIssueSupply(); }
                }));
                mnu.append(new nw.MenuItem({ 
                    label: 'Lock ' + asset + ' Supply',
                    click: function(){ dialogLockSupply(); }
                }));
            }
            mnu.append(new nw.MenuItem({ 
                label: 'Destroy ' + asset + ' Supply',
                click: function(){ dialogDestroy(); }
            }));
            if(asset!='XDP'){
                mnu.append(new nw.MenuItem({ 
                    label: 'Change ' + asset + ' Description',
                    click: function(){ dialogChangeDescription(); }
                }));
                mnu.append(new nw.MenuItem({ 
                    label: 'Transfer Ownership of ' + asset,
                    click: function(){ dialogTransferOwnership(); }
                }));
            }
        }
        menu = mnu;
    }

    // History / Transaction List
    var el = $( event.target ).closest('.history-list-item');
    if(el.length!=0){
        var tx   = el.attr('txhash'),
            mnu  = new nw.Menu();
        mnu.append(new nw.MenuItem({ 
            label: 'View on TokenScan.io',
            click: function(){ 
                var url = safeExplorerUrl('tx', tx);
                if(url)
                    nw.Shell.openExternal(url);
            }
        }));
        menu = mnu;
    }

    // Address List 
    var el = $( event.target ).closest('.address-list-item');
    if(el.length!=0){
        var addr = el.attr('data-address'),
            info = getWalletAddressInfo(addr),
            mnu  = new nw.Menu();

        mnu.append(new nw.MenuItem({ 
            label: 'View Address',
            click: function(){ 
                dialogViewAddress(addr);
            }
        }));
        // Display 'View Private Key' for certain addresses (1=normal, 2=imported, 7=segwit)
        if([1,2,7].indexOf(info.type)!=-1){
            mnu.append(new nw.MenuItem({ 
                label: 'View Private Key',
                click: function(){ 
                    dialogViewPrivateKey(addr);
                }
            }));
        }
        mnu.append(new nw.MenuItem({ type: 'separator' }));
        mnu.append(new nw.MenuItem({ 
            label: 'Remove',
            click: function(){ 
                dialogRemoveWalletAddress(addr);
            }
        }));
        menu = mnu;
    }

    // Markets Tabs
    var el = $( event.target ).closest('#markets li.tab');
    if(el.length!=0){
        var mnu    = new nw.Menu(),
            market = el.attr('data-market');
        mnu.append(new nw.MenuItem({ 
            label: 'Remove Market',
            click: function(){ 
                removeMarket(market);
            }
        }));
        menu = mnu;
    }    

    // Markets row
    var el = $( event.target ).closest('tr[data-market]');
    if(el.length!=0){
        var mnu    = new nw.Menu(),
            market = el.attr('data-market');
        if(market!='XDP' && market!='DOGE'){
            mnu.append(new nw.MenuItem({ 
                label: 'Open ' + market + ' market',
                click: function(){ 
                    openMarket(market);
                }
            }));
            mnu.append(new nw.MenuItem({ 
                label: 'Open ' + market + ' market in new window',
                click: function(){ 
                    openMarket(market, true);
                }
            }));
        }
        menu = mnu;
    }    

    // Dispenser Watchlist Tabs
    var el = $( event.target ).closest('#dispensers-lists li.tab');
    if(el.length!=0){
        var mnu   = new nw.Menu(),
            asset = el.attr('data-asset');
        if(asset!='my-dispensers'){
            mnu.append(new nw.MenuItem({ 
                label: 'Remove Watchlist',
                click: function(){ 
                    removeDispenserWatchlist(asset);
                }
            }));
        }
        menu = mnu;
    }    


    // Generic context menu
    if(!menu){
        if(!nw.genericMenu){
            var mnu  = new nw.Menu(),
                clip = nw.Clipboard.get();
            mnu.append(new nw.MenuItem({ 
                label: 'Copy',
                click: function(){ document.execCommand("copy"); }
            }));
            mnu.append(new nw.MenuItem({ 
                label: 'Cut',
                click: function(){ document.execCommand("cut"); }
            }));
            mnu.append(new nw.MenuItem({ 
                label: 'Paste',
                click: function(){ document.execCommand("paste"); }
            }));
            nw.copyPasteMenu = mnu;
        }
        menu = nw.copyPasteMenu;
    }
    // Display menu at event location
    if(menu)
        menu.popup(parseInt(event.clientX), parseInt(event.clientY));
}

// Handle extracting hostname from a url
function getUrlHostname(url){
    var arr  = url.split('/');
    // Remove protocol (http/https)
    var host = (url.indexOf("://") > -1) ? arr[2] : arr[0];
    // Remove Port
    host = host.split(':')[0];
    return host;
}

// Serialize URI dialogs and retain the newest event while one is open
function beginURIAction(data){
    if(DW.URI_DIALOG_ACTIVE){
        DW.URI_PENDING = data;
        return false;
    }
    DW.URI_DIALOG_ACTIVE = true;
    return true;
}

function finishURIAction(){
    DW.URI_DIALOG_ACTIVE = false;
    if(DW.URI_PENDING){
        var data = DW.URI_PENDING;
        DW.URI_PENDING = null;
        setTimeout(function(){ processURIData(data); }, 0);
    }
}

// Handle processing any URI data that is passed
function processURIData(data){
    if(data){
        console.log('processURIData data=',data);
        var addr = data,
            doge = /^(dogecoin|dogeparty|dogewallet):/i,
            url  = /^(http|https):/i,
            o    = { valid: false };
        // Handle parsing in dogecoin and dogeparty URI data
        if(doge.test(data)){
            // Extract data into object
            var x    = data.replace(doge,'').split('?'),
                y    = (x[1]) ? x[1].split('&') : [],
                addr = x[0];
            for (var i = 0; i < y.length; i++){
                var z = y[i].split('=');
                o[decodeURIComponent(z[0])] = decodeURIComponent(z[1]).replace(/\+/g,' ').trim();
            }
        }
        // Use message since bitcoin already uses that name
        if(o.memo)
            o.message = o.memo;
        // Handle validating that the provided address is valid
        if(addr.length>25 && DWBitcore.isValidAddress(addr)){
            o.valid   = true;
            o.address = addr;
        } else {
            // If action is specified, assume valid
            if(o.action)
                o.valid = true;
            if(url.test(data)){
                o.valid = true;
                o.url   = data;
            }
        }
    }
    // If we have valid data, then process it
    if(o.valid){
        // Define callback to prompt user for password, and retry after wallet is unlocked
        var cb = function(){ 
            dialogPassword(false, function(){ 
                processURIData(data); 
            }) 
        };
        // Handle actions
        if(o.action){
            // Handle signing messages
            if(o.action=='sign'){
                // Check if wallet is locked... if so, notify user that they have to unlock wallet
                if(dialogCheckLocked('sign a message', cb))
                    return;
                if(!beginURIAction(data))
                    return;
                if(o.callback){
                    // Use given address or default to current address
                    var addr = (o.address) ? o.address : DW.WALLET_ADDRESS,
                        host = getUrlHostname(o.callback),
                        net  = (DW.WALLET_NETWORK==2) ? 'testnet' : 'mainnet',
                        key  = getPrivateKey(net, addr);
                    // Only proceed if we were able to get the key for the address
                    if(key){
                        var sig = signMessage(net, addr, o.message);
                        if(sig){
                            o.address   = addr;
                            o.signature = sig;
                            // Confirm with user that they want to perform callback to remote server
                            DW.DIALOG_DATA = o;
                            dialogConfirmCallback(true);
                        } else {
                            finishURIAction();
                            dialogMessage('Error','Error while trying to sign message!', true);
                        }
                    } else {
                        finishURIAction();
                        dialogMessage('Error','Unable to sign message with given address!', true);
                    }
                } else {
                    // Show 'Send' tool and pass forward scanned 
                    DW.DIALOG_DATA = {
                        message: o.message || '',
                    }
                    dialogSignMessage(true);
                }
            }
            // Show 'Broadcast' dialog box and pass message to broadcast
            if(o.action=='broadcast'){
                // Check if wallet is locked... if so, notify user that they have to unlock wallet
                if(dialogCheckLocked('broadcast a message', cb))
                    return;
                DW.DIALOG_DATA = {
                    message: o.message || '',
                }
                dialogBroadcastMessage();
            }
            // Show 'Sign Transaction' dialog box and pass transaction
            if(o.action=='signtx'){
                // Check if wallet is locked... if so, notify user that they have to unlock wallet
                if(dialogCheckLocked('sign a transaction', cb))
                    return;
                DW.DIALOG_DATA = {
                    tx: o.tx || '',
                }
                dialogSignTransaction();
            }
            // Handle importing wallet addresses
            if(o.action=='import'){
                // Check if wallet is locked... if so, notify user that they have to unlock wallet
                if(dialogCheckLocked('import an address', cb))
                    return;
                // Trezor Wallet
                if(o.device=='trezor'){
                    // addWalletAddress( network=1, address='', label='', type=1, index='', path='' );
                    var obj = JSON.parse(o.data),
                        txt = '',
                        net = (o.network=='testnet') ? 'testnet' : 'mainnet';
                    Object.keys(obj).forEach(function(path){
                        var addr = obj[path],
                            arr  = String(path).split('/');
                            idx  = parseInt(arr[arr.length-1]);
                        txt += addr + '<br>';
                        addWalletAddress(net, addr, 'Trezor Address #' + (idx+1), 4, idx, path );
                    });
                }
                ls.setItem('walletAddresses', JSON.stringify(DW.WALLET_ADDRESSES));
                dialogMessage('<i class="fa fa-lg fa-fw fa-info-circle"></i> Import Successful', 'The following addresses have been added to Dogewallet: <br/>' + escapeHtml(txt).replace(/&lt;br&gt;/g, '<br>'));
            }
        } else if(o.address){
            // Check if wallet is locked... if so, notify user that they have to unlock wallet
            if(dialogCheckLocked('send funds', cb))
                return;
            // Show 'Send' tool and pass forward scanned 
            DW.DIALOG_DATA = {
                destination: o.address,
                token: o.asset || 'DOGE',
                amount: o.amount || '',
                message: o.message || ''
            }
            dialogSend();
        // Handle processing URL externally
        } else if(o.url && /^(http|https):/i.test(o.url)){
            var host = getUrlHostname(o.url);
            dialogConfirm( 'Are you Sure?', 'Open url to ' + escapeHtml(host) + '?', false, true, function(){
                nw.Shell.openExternal(o.url);
            });
        } else {
            // Throw generic failure message if we were not able to 
            dialogMessage('Error','Unable to perform action using given data!', true);
        }                         
    }
}


/* 
 * Exchange / Markets / Market code
 */

// Function to handle automatically collapsing/expanding tabs to the 'More' menu item
function autoCollapseTabs(rerun=false){
    var tabs  = $('#markets-tabs'),
        more  = $('#markets-tabs-more'),
        last  = $('#markets-last-tab'),
        max   = tabs.width(),
        width = last.width(),
        main  = [],
        menu  = [];
    // Loop through items and add to the correct array 
    tabs.find('li.tab').each(function(idx, item){
        var w = $(item).width();
        width += w;
        if(width <= max){
            main.push(item);
        } else {
            menu.push(item);
        }
    });
    // Move menu items to the correct locations
    main.forEach(function(item){ $(item).insertBefore(last); });
    menu.forEach(function(item){ more.append(item); });
    // Handle hiding/showing the 'More' menu
    if(menu.length==0)
        last.hide();
    else
        last.show();
    // If the tab bar is taller than 50 pixels, we are too tall, re-run the logic
    if(tabs.height()>50 && !rerun)
        autoCollapseTabs(true);
}

// Calculate a safe DataTables page length from the available height.
function getFittedRowCount(height, offset, row){
    var rows = parseInt((height - offset) / row);
    if(!isFinite(rows))
        return null;
    return Math.max(rows, 5);
}

// Calculate how many rows fit in whichever markets view is currently present.
function getMarketsRowCount(){
    var el, offset, row;
    if($('#markets-small').length){
        el = $('#market-sidemenu-container');
        offset = 380;
        row = 25;
    } else if($('#markets').length){
        el = $('#markets');
        offset = 110;
        row = 31;
    } else {
        return null;
    }
    return getFittedRowCount(el.height(), offset, row);
}

// Handle updating the base market pairs
function updateBaseMarkets(force){
    var last   = DW.EXCHANGE_MARKETS['last_updated'] || 0,
        ms     = 300000, // 5 minutes,
        update = ((parseInt(last) + ms) <= Date.now()||force) ? true : false;
    // console.log('updateBaseMarkets update=',update);
    // Callback function to run when we are done updating the market info        
    var cb  = function(o, market){
        updateMarketsView(market);
        DW.EXCHANGE_MARKETS['last_updated'] = Date.now();
    }
    // Loop through base markets and update pairs
    DW.BASE_MARKETS.forEach(function(market){
        if(update)
            updateMarkets(market,1, true, cb);
        else
            cb(null, market);
    });
}


// Handle loading market data, saving to memory, and passing to a callback function
function updateMarkets(market, page, full, callback){
    var page  = (page) ? page : 1,
        limit = 1000,
        count = (page==1) ? 0 : ((page-1)*limit),
        url   = DW.EXPLORER_API + '/api/markets';
    if(market)
        url += '/' + market;
    $.getJSON(url + '/' + page + '/' + limit, function(o){
        if(o.data){
            o.data.forEach(function(item){
                var rec = [DW.WALLET_NETWORK, item.longname, item.price.last, item.price.ask, item.price.bid, item['24hour'].volume.split('|')[1], item['24hour'].percent];
                DW.EXCHANGE_MARKETS[item.name] = rec;
            });
            count += o.data.length;
        }
        // If a full update was requested, keep updating
        if(full && count < o.total){
            updateMarkets(market, page+1, true, callback);
            return;
        }
        if(typeof callback === 'function')
            callback(o, market);
    });
}

// Handle initializing/updating the markets tables
function updateMarketsView(market){
    var small = ($('#markets-small').length) ? true : false,
        el    = $('#' + market + ' table.datatable'),
        rows  = getMarketsRowCount();
    if(!el.length || rows===null)
        return;
    var table = $.fn.DataTable.isDataTable(el[0]) ?
        el.DataTable() : el.DataTable(DW.MARKETS_DATATABLE_CONFIG);
    // Define some random records/data for testing
    var data = [];
    // Handle looking up all market pairs for the given market
    for(var name in DW.EXCHANGE_MARKETS){
        var rec = JSON.parse(JSON.stringify(DW.EXCHANGE_MARKETS[name])),
            a   = name.split('/'),
            b   = String(rec[1]).split('/');
        // console.log('rec=',rec);
        if(rec[0]==DW.WALLET_NETWORK && (a[1]==market||b[1]==market)){
            // Set asset name to longname|name
            var asset = (rec[1]!='') ? (b[0] + '|' + a[0]) : a[0],
                type  = (asset.substr(0,1)=='A') ? 3 : (asset.indexOf('.')!=-1) ? 2 : 1;
            // Remove network and longname, and add asset
            rec.splice(0,2, asset); 
            // Remove Ask/Bid for small markets viewer
            if(small)
                rec.splice(2,2);
            // Only add record if user wants to view this type of asset
            if(DW.MARKET_OPTIONS.indexOf(type)!=-1)
                data.push(rec);
        }
    }
    // Remove all existing data, add the new data, then redraw the view
    table.clear();
    table.page.len(rows);
    table.rows.add(data);
    table.draw(false);
}

// Handle removing a market
function removeMarket(market){
    // Remove tab and tab content
    $("li.tab[data-market='" + market + "']").remove();
    $('#' + market).remove();
    // Switch back to DOGE tab
    $('#markets-tabs a[href="#DOGE"]').tab('show');
    // Handle removing from base pairs 
    if(DW.BASE_MARKETS.indexOf(market)!=-1){
        // Remove market from DW.BASE_MARKETS
        DW.BASE_MARKETS.splice(DW.BASE_MARKETS.indexOf(market),1);
        // Save data to localStorage
        ls.setItem('walletMarkets', JSON.stringify(DW.BASE_MARKETS));
    }
}


// Handle opening a market for viewing
function openMarket(market, win){
    // console.log('openMarket market, win=',market,win);
    var assets = String(market).split('/'),
        resolved = [],
        remaining = assets.length,
        failed = false;
    if(assets.length!=2)
        return;
    assets.forEach(function(asset, idx){
        getAssetInfo(asset, function(o){
            if(failed)
                return;
            if(!DogeWalletDex.cacheAssetDivisibility(DW.ASSET_DIVISIBLE, asset, o)){
                failed = true;
                dialogMessage('Error', 'Unable to retrieve asset divisibility for ' + escapeHtml(asset) + '.', true);
                return;
            }
            resolved[idx] = o.asset;
            remaining--;
            if(remaining==0){
                DW.DIALOG_DATA = { market: resolved.join('/') };
                if(!win)
                    loadPage('market');
            }
        }, false, function(){
            if(!failed){
                failed = true;
                dialogMessage('Error', 'Unable to retrieve asset divisibility for ' + escapeHtml(asset) + '.', true);
            }
        });
    });
}


// Draw the market chart from cached data after its partial loads
function drawLoadedMarketChart(){
    var data = DW.MARKET_DATA && DW.MARKET_DATA[DW.MARKET_NAME];
    if(data && data.chart && typeof updateMarketChart === 'function')
        updateMarketChart(DW.MARKET_NAME);
}

// Function to handle loading various chart types
function loadChartType(chart){
    // Handle loading the correct chart
    // Draw once the partial has loaded (it defines updateMarketChart) and chart data is cached
    $('#market-chart-container').load('html/exchange/charts/' + chart + '.html', drawLoadedMarketChart);
}



/* Market JS (market.html) */
// Quick function to handle destroying a datatable
function destroyDataTable(table){
    if($.fn.DataTable.isDataTable(table))
        $(table).DataTable().clear().destroy();
}

// Function to handle updating address balances
function updateMarketBalancesView(){
    // Update the buy/sell balances
    var asset = String(DW.MARKET_NAME).split('/'),
        a     = getAddressBalance(DW.WALLET_ADDRESS, asset[0]),
        b     = getAddressBalance(DW.WALLET_ADDRESS, asset[1]),
        balA  = (a && a.quantity) ? a.quantity : 0,
        balB  = (b && b.quantity) ? b.quantity : 0;
    $('#buy-balance').val(numeral(balB).format('0,0.00000000'));
    $('#sell-balance').val(numeral(balA).format('0,0.00000000'));
}   

function updateMarketDivisibilityState(market, error){
    var ready = DogeWalletDex.getMarketFormats(market, DW.ASSET_DIVISIBLE)!==null;
    if(market==DW.MARKET_NAME)
        $('#market-buy-form button[type="submit"], #market-sell-form button[type="submit"]').prop('disabled', !ready);
    if(error && market==DW.MARKET_NAME)
        dialogMessage('Error', 'Unable to retrieve divisibility for ' + escapeHtml(error) + '. Order entry remains disabled.', true);
    return ready;
}

// Handle updating/displaying market information
function updateMarket(market, force){
    var net    = (DW.WALLET_NETWORK==2)  ? 'testnet' : 'mainnet',
        block  = (DW.NETWORK_INFO.network_info) ? DW.NETWORK_INFO.network_info[net].block_height : 1,
        data   = DW.MARKET_DATA[market] || false,
        last   = (data) ? data.block : 0,
        update = (block > last || force) ? true : false;
    // Initialize the market data cache
    if(!DW.MARKET_DATA[market])
        DW.MARKET_DATA[market] = {}
    updateMarketDivisibilityState(market);
    //  Update the buy/sell asset balances
    updateMarketBalancesView();    
    if(update){
        // Set block height for this data so we can request new data if block changes
        DW.MARKET_DATA[market].block = block;
        // Update market data and save in DW.MARKET_DATA[market] cache
        updateMarketBasics(market);
        updateMarketAssetInfo(market);
        updateMarketOrderbook(market);
        updateMarketHistory(market);
        updateMarketHistory(market, DW.WALLET_ADDRESS);
        updateMarketOrders(market, DW.WALLET_ADDRESS);
        // Get all market chart data then update the chart
        updateMarketChartData(market, 1, true, function(data){
            DW.MARKET_DATA[market].chart = data;
            // The chart partial may not have loaded yet; its load callback draws it then
            if(typeof updateMarketChart === 'function' && $('#market-chart').length)
                updateMarketChart(market);
        });
    } else {
        // Update views using cached data
        updateMarketBasicsView(market);
        updateMarketAssetInfo(market);
        updateMarketOrderbookView(market);
        updateMarketHistoryView(market);
        updateMarketHistoryView(market, DW.WALLET_ADDRESS);
        updateMarketOrdersView(market, DW.WALLET_ADDRESS);
        if(typeof updateMarketChart === 'function' && $('#market-chart').length)
            updateMarketChart(market, 10); // delay loading by 10ms to allow chart content to load
    }
}

// Handle updating market 'basics' data
function updateMarketBasics( market ){
    $.getJSON(DW.EXPLORER_API + '/api/market/' + market, function(o){
        if(o.error){
            console.log('Error: ',o.error);
        } else {
            DW.MARKET_DATA[market].basics = o;
            updateMarketBasicsView(market);
        }
    });
}

// Handle updating market 'Orderbook' data
function updateMarketOrderbook( market ){
    $.getJSON(DW.EXPLORER_API + '/api/market/' + market + '/orderbook', function(o){
        if(o.error){
            console.log('Error: ',o.error);
        } else {
            DW.MARKET_DATA[market].orderbook = o;
            updateMarketOrderbookView(market);
        }
    });
}

// Handle updating market history/trade data
function updateMarketHistory(market, address){
    var base = DW.EXPLORER_API + '/api/market/' + market + '/history',
        url  = (address) ? base + '/' + address : base;
    // console.log('updateMarketHistory url=',url);
    $.getJSON(url, function(o){
        if(o.error){
            console.log('Error: ',o.error);
        } else {
            if(address){
                DW.MARKET_DATA[market].trades  = o;
            } else {
                DW.MARKET_DATA[market].history = o;
            }
            updateMarketHistoryView(market, address);
        }
    });
}

// Handle updating 'my open orders' data
function updateMarketOrders(market, address){
    // console.log('updateMarketOrders market,address=',market,address);
    // Get Basic Market information (name, price, volume, etc)
    $.getJSON(DW.EXPLORER_API + '/api/market/' + market + '/orders/' + address, function(o){
        if(o.error){
            console.log('Error: ',o.error);
        } else {
            DW.MARKET_DATA[market].orders = o;
            updateMarketOrdersView(market, address);
        }
    });
}

// Handle updating market 'basics' view
function updateMarketBasicsView( market ){
    var o        = DW.MARKET_DATA[market].basics,
        assets   = o.name.split('/'),
        longname = String(o.longname).split('/'),
        volume   = String(o['24hour'].volume).split('|'),
        name     = (o.longname!='') ? longname[0] : assets[0],
        fullname = (o.longname!='') ? o.longname : o.name;
        fmt      = (o.price.last.indexOf('.')!=-1) ? '0,0.00000000' : '0,0';
    $('div.market-name').text(name + ' EXCHANGE');
    $('.market-icon img').attr('src', safeExplorerUrl('icon', String(assets[0]) + '.png'));
    $('.market-pair img').attr('src', safeExplorerUrl('icon', String(assets[1]) + '.png'));
    $('.market-pair span').text(o.name);
    $('#last-price').text(numeral(o.price.last).format(fmt));
    var pct = numeral(o['24hour'].percent_change).format('0,0.00') + '%',
        cls = (pct.indexOf('-')==-1) ? 'green' : 'red';
    if(pct.indexOf('-')==-1)
        pct = '+' + pct;
    $('#24h-change').text(pct).removeClass('red green').addClass(cls);
    $('#24h-high').text(numeral(o['24hour'].high).format(fmt));
    $('#24h-low').text(numeral(o['24hour'].low).format(fmt));
    $('#24h-price').text(numeral(o['24hour'].price).format(fmt));
    var fmt = (volume[0].indexOf('.')!=-1) ? '0,0.00000000' : '0,0';
    $('#asset1-volume').text(numeral(volume[0]).format(fmt));
    var fmt = (volume[1].indexOf('.')!=-1) ? '0,0.00000000' : '0,0';
    $('#asset2-volume').text(numeral(volume[1]).format(fmt));
    $('.asset1-name').text(assets[0]);
    $('.asset2-name').text(assets[1]);
    $('.market-name-short').text(assets[0]);    
}

// Handle updating market 'Orderbook' view
function updateMarketOrderbookView( market ){
    var formats = DogeWalletDex.getMarketFormats(market, DW.ASSET_DIVISIBLE);
    if(!formats)
        return;
    var o = DW.MARKET_DATA[market].orderbook;
    // Update the market depth chart
    // The depth chart partial may not have loaded yet when the order book arrives
    if(typeof updateMarketDepthChart === 'function')
        updateMarketDepthChart(market, o);
    // Calculate amount and sum for asks
    var asks  = 0,
        bids  = 0,
        total = 0,
        ask   = '0.00000000',
        bid   = '0.00000000';
    $.each(o.asks, function(idx, data){
        if(idx==0)
            ask = numeral(parseFloat(data[0])).format('0.00000000');
        data[2] = numeral(parseFloat(data[0]) * parseFloat(data[1])).format('0.00000000');
        data[3] = numeral(parseFloat(total) + parseFloat(data[2])).format('0.00000000');
        asks    = numeral(parseFloat(asks) + parseFloat(data[1])).format('0.00000000');
        total   = data[3];
    });
    // Calculate amount and sum for bids
    $.each(o.bids, function(idx, data){
        if(idx==0)
            bid = numeral(parseFloat(data[0])).format('0.00000000');
        data[2] = numeral(parseFloat(data[0]) * parseFloat(data[1])).format('0.00000000');
        data[3] = numeral(parseFloat(bids) + parseFloat(data[2])).format('0.00000000');
        bids    = data[3];
    });
    // Initialize the sell orders table
    var table = '#orderbook-sells table.tinytable';
    destroyDataTable(table);
    $(table).DataTable({
        data:           o.asks,
        dom:            't',
        sortable:       false,
        searching:      false,
        ordering:       false,
        scrollY:        "300px",
        scrollCollapse: false,
        paging:         false,
        columnDefs: [{ targets: '_all', render: $.fn.dataTable.render.text() }],
        language: {
            emptyTable: "No sell orders found"
        },
        drawCallback: function( settings ){
            // Display total amount 
            $('#orderbook-sells .total-amount').text(numeral(asks).format(formats.amount));
            // Set default buy price  (lowest sell order)
            $('#buy-price').val(ask);
        },
        createdRow: function( row, data, idx ){
            $('td', row).eq(0).text(numeral(data[0]).format(formats.price));
            $('td', row).eq(1).text(numeral(data[1]).format(formats.amount));
            $('td', row).eq(2).text(numeral(data[2]).format(formats.total));
            $('td', row).eq(3).text(numeral(data[3]).format(formats.total));
        }
    });
    // Initialize the buy orders table
    var table = '#orderbook-buys table.tinytable';
    destroyDataTable(table);
    $(table).DataTable({
        data:           o.bids,
        dom:            't',
        sortable:       false,
        searching:      false,
        ordering:       false,
        scrollY:        "300px",
        scrollCollapse: false,
        paging:         false,
        columnDefs: [{ targets: '_all', render: $.fn.dataTable.render.text() }],
        language: {
            emptyTable: "No buy orders found"
        },
        drawCallback: function( settings ){
            // Display total amount
            $('#orderbook-buys .total-amount').text(numeral(bids).format(formats.total));
            // Set default sell price (highest buy order)
            $('#sell-price').val(bid);
        },
        createdRow: function( row, data, idx ){
            $('td', row).eq(0).text(numeral(data[0]).format(formats.price));
            $('td', row).eq(1).text(numeral(data[1]).format(formats.amount));
            $('td', row).eq(2).text(numeral(data[2]).format(formats.total));
            $('td', row).eq(3).text(numeral(data[3]).format(formats.total));
        }
    });
}

// Handle updating market history view
function updateMarketHistoryView(market, address){
    var formats = DogeWalletDex.getMarketFormats(market, DW.ASSET_DIVISIBLE);
    if(!formats)
        return;
    var info = DW.MARKET_DATA[market],
        o    = (address) ? info.trades : info.history,
        data = [];
    $.each(o.data, function(idx, item){
        var rec = [item.timestamp, item.type, item.price, item.amount, item.total, item.tx_index];
        data.push(rec);
    });
    var id = (address) ? 'my-trade-history' : 'market-trade-history',
        txt = 'No'
    var table = '#' + id + ' table';
    destroyDataTable(table)
    $(table).DataTable({
        data:           data,
        dom:            't',
        sortable:       false,
        searching:      false,
        ordering:       false,
        scrollY:        "300px",
        scrollCollapse: false,
        paging:         false,
        columns: [
            { className: "text-left nowrap" },
            null,
            null,
            null,
            null
        ],
        columnDefs: [{ targets: '_all', render: $.fn.dataTable.render.text() }],
        language: {
            emptyTable: "No trades found"
        },
        createdRow: function( row, data, idx ){
            var cls = (data[1]=='sell') ? 'red' : 'green';
            $('td', row).eq(0).empty().append($('<a>').attr({ href: safeExplorerUrl('tx', data[5]), target: '_blank' }).text(moment.unix(data[0]).format('MM/DD/YY HH:mm')));
            $('td', row).eq(1).removeClass('red green').addClass(cls);
            $('td', row).eq(2).text(numeral(data[2]).format(formats.price));
            $('td', row).eq(3).text(numeral(data[3]).format(formats.amount));
            $('td', row).eq(4).text(numeral(data[4]).format(formats.total));
        }
    });
}

// Handle updating asset information (supply, locked, price, reputation, etc)
function updateMarketAssetInfo(market){
    var market = (market) ? market : DW.MARKET_NAME;
    $.each(String(market).split('/'), function(idx, asset){
        var sel = '#asset' + (idx+1) + '-info';
        // Handle requesting asset info
        getAssetInfo(asset, function(o){
            if(o.asset && DogeWalletDex.cacheAssetDivisibility(DW.ASSET_DIVISIBLE, asset, o)){
                // Set quick reference flag divisibiliy
                // DW.'ASSET' + (idx+1) + '_DIVISIBLE'] = o.divisible;
                var fmt    = (o.divisible) ? '0,0.00000000' : '0,0',
                    lock   = $(sel + ' .supply-lock'),
                    icon   = $(sel + ' .asset-icon'),
                    more   = $(sel + ' .more-info'),
                    supply = $(sel + ' .supply-total'),
                    usd    = $(sel + ' .last-price-usd'),
                    xdp    = $(sel + ' .last-price-xdp');
                supply.text(numeral(o.supply).format(fmt));
                if(o.locked){
                    lock.removeClass('fa-unlock').addClass('fa-lock');
                } else {
                    lock.removeClass('fa-lock').addClass('fa-unlock');
                }
                xdp.text(numeral(o.estimated_value.xdp).format('0,0.00000000'));
                usd.text(numeral(o.estimated_value.usd).format('0,0.00'));
                icon.attr('src', safeExplorerUrl('icon', String(asset) + '.png'));
                more.attr('href', safeExplorerUrl('asset', asset));
                if(updateMarketDivisibilityState(market)){
                    if(DW.MARKET_DATA[market].orderbook)
                        updateMarketOrderbookView(market);
                    if(DW.MARKET_DATA[market].history)
                        updateMarketHistoryView(market);
                    if(DW.MARKET_DATA[market].trades)
                        updateMarketHistoryView(market, DW.WALLET_ADDRESS);
                    if(DW.MARKET_DATA[market].orders)
                        updateMarketOrdersView(market, DW.WALLET_ADDRESS);
                }
            } else {
                updateMarketDivisibilityState(market, asset);
            }
        }, false, function(){ updateMarketDivisibilityState(market, asset); });
        // Handle requesting reputation info from coindaddy.io
        getAssetReputationInfo(asset, function(o){ 
            if(!o.error){
                var rating = o['rating_current'],
                    text   = (rating>0) ? rating : 'NA',
                    html   = '<a href="https://reputation.coindaddy.io/xdp/asset/' + encodeURIComponent(String(asset)) + '" data-toggle="tooltip" data-placement="bottom" title="View Feedback" target="_blank"><div class="rateit" data-rateit-readonly="true" data-rateit-value="' + escapeHtmlAttribute(rating) + '" data-rateit-ispreset="true"></div></a> <span class="rateit-score">' + escapeHtml(text) + '</span>';
                html += '<a href="#" class="btn btn-xs btn-success pull-right" data-toggle="tooltip" data-placement="left" title="Leave Feedback" target="_blank"><i class="fa fa-lg fa-bullhorn auto-width"></i></a>'
                $(sel + ' .reputation').html(html);
                $('.rateit').rateit();
                $('[data-toggle="tooltip"]').tooltip({ html: false });
            }
        });
    });
}


// Handle updating 'my open orders' view
function updateMarketOrdersView(market, address){
    // console.log('updateMarketOrders market,address=',market,address);
    var formats = DogeWalletDex.getMarketFormats(market, DW.ASSET_DIVISIBLE);
    if(!formats)
        return;
    var o = DW.MARKET_DATA[market].orders;
    var data = [];
    $.each(o.data, function(idx, item){
        var rec = [item.timestamp, item.type, item.price, item.amount, item.total, item.tx_index, item.expires, item.tx_hash];
        data.push(rec);
    });
    var id = (address) ? 'my-trade-history' : 'market-trade-history',
        txt = 'No'
    $('#open-orders table').DataTable({
        data:           data,
        dom:            't',
        sortable:       false,
        searching:      false,
        ordering:       false,
        destroy:        true,  // automatically destroy and re-create this datatable if it has already been initialized
        scrollY:        "300px",
        scrollCollapse: false,
        paging:         false,
        columns: [
            { className: "text-left nowrap" },
            null,
            null,
            null,
            { className: "no-right-border" },
            { className: "text-right nowrap" }
        ],
        columnDefs: [{ targets: '_all', render: $.fn.dataTable.render.text() }],
        language: {
            emptyTable: "No open orders found"
        },
        drawCallback: function(){
            // Initialize any tooltips
            $('[data-toggle="tooltip"]').tooltip({ html: false });
        },
        createdRow: function( row, data, idx ){
            var cls = (data[1]=='sell') ? 'red' : 'green',
                info = $('<a>').attr({ 'data-toggle': 'tooltip', 'data-placement': 'right', title: 'Order expires at block #' + numeral(data[6]).format('0,0') }).append('<i class="fa fa-lg fa-info-circle"></i>'),
                txLink = $('<a>').attr({ href: safeExplorerUrl('tx', data[5]), target: '_blank' }).text(moment.unix(data[0]).format('MM/DD/YY HH:mm'));
            $('td', row).eq(0).empty().append(info).append(txLink);
            $('td', row).eq(1).removeClass('red green').addClass(cls);
            $('td', row).eq(2).text(numeral(data[2]).format(formats.price));
            $('td', row).eq(3).text(numeral(data[3]).format(formats.amount));
            $('td', row).eq(4).text(numeral(data[4]).format(formats.total));
            $('td', row).eq(5).empty().append($('<a>').attr({ href: '#', 'data-toggle': 'tooltip', 'data-placement': 'left', title: 'Cancel', 'data-tx': String(data[7]) }).addClass('red cancel-button').append('<i class="fa fa-lg fa-times-circle auto-width"></i>'));
        }
    });
}

// Handle loading market data, saving to memory, and passing to a callback function
function updateMarketChartData(market, page, full, callback){
    var page  = (page) ? page : 1,
        limit = 2500,
        count = (page==1) ? 0 : ((page-1)*limit),
        url   = DW.EXPLORER_API + '/api/market/' + market + '/chart';
    // Reset any stored chart data
    if(full && page==1)
        DW.RAW_CHART_DATA = [];
    $.getJSON(url + '/' + page + '/' + limit, function(o){
        if(o.data){
            o.data.forEach(function(data){
                DW.RAW_CHART_DATA.push(data);
            });
            count += o.data.length;
        }
        // If a full update was requested, keep updating
        if(full && count < o.total){
            updateMarketChartData(market, page+1, true, callback);
            return;
        }
        // Break raw data up into useful arrays 
        var data    = DW.RAW_CHART_DATA,
            trades  = [], // Time / Price
            ohlc    = [], // Time / Open / High / Low / Close
            volume  = [], // Timestamp / Volume (trades)
            volume2 = [], // Timestamp / Volume (ohlc)
            tstamp  = 0,
            open    = 0,
            high    = 0,
            low     = 0,
            close   = 0,
            vol     = 0;
        // Sort the data by date oldest to newest
        data.sort(function(a,b){
            if(a[0] < b[0]) return -1;
            if(a[0] > b[0]) return 1;
            return 0;            
        });
        // Split data into price and volume arrays
        // Multiply timestamp by 1000 to convert to milliseconds
        $.each(data,function(idx, item){
            trades.push([item[0] * 1000,item[1]]);  // Time / Price
            volume.push([item[0] * 1000,item[2]]); // Time / Volume
        });
        // Split data into ohlc and volume arrays
        $.each(data,function(idx, item){
            if(item[0]==tstamp){
                close  = item[1];
                if(item[1]>high) high = item[1];
                if(item[1]<low)  low  = item[1];
                vol = parseFloat(vol) + parseFloat(item[2]);
            } else {
                // Add data to the arrays
                if(tstamp){
                    var ms = tstamp * 1000; // Multiply timestamp by 1000 to convert to milliseconds
                    ohlc.push([ms, open, high, low, close]);
                    volume2.push([ms, vol]);
                }
                // Update stats
                tstamp = item[0];
                open   = close;
                high   = item[1];
                low    = item[1];
                close  = item[1];
                vol    = item[2];
            }
        });
        // Save the processed chart data for easy reference
        DW.CHART_DATA = {
            trades: {
                trades: trades,
                volume: volume
            },
            ohlc: {
                ohlc: ohlc,
                volume: volume2
            }
        }
        // Call the callback
        if(typeof callback === 'function')
            callback(DW.CHART_DATA);
    });
}

// Handle calculating the number of rows we can fit on screen
function getDispensersRowCount(){
    var el = $('#dispensers-lists');
    if(!el.length)
        return null;
    return getFittedRowCount(el.height(), 110, 31);
}

// Handle adding a market tab and content table
function addDispenserWatchlist(asset){
    var id      = String(asset).replace(/\./g,'-'),
        safeId  = escapeHtmlAttribute(id),
        tab     = '<li class="tab" data-asset="' + escapeHtmlAttribute(asset) +'"><a href="#' + safeId + '" data-toggle="tab"><img src="' + escapeHtmlAttribute(safeExplorerUrl('icon', String(asset) + '.png')) + '" class="fw-icon-20"> ' + escapeHtml(asset) + '</a></li>',
        content = '<div class="tab-pane" id="' + safeId + '">' +
                  '    <div class="panel panel-default table-responsive">' +
                  '        <table class="datatable table table-striped cell-border table-hover table-condensed text-right" width="100%">' +
                  '        <thead>' +
                  '            <tr class="info text-right">' +
                  '                <th>Address</th>' + 
                  '                <th>Escrowed</th>' + 
                  '                <th>Give Amount</th>' + 
                  '                <th>Give Remaining</th>' + 
                  '                <th>DOGE Price</th>' + 
                  '                <th>Status</th>' + 
                  '                <th></th>' + 
                  '            </tr>' +
                  '        </thead>' +
                  '        <tbody>' +
                  '        </tbody>' +
                  '        </table>' +
                  '    </div>' +
                  '</div>';
    $('#dispensers-tabs').append(tab);
    $('#dispensers-tabs-content').append(content);
}

// Handle removing a asset watchlist
function removeDispenserWatchlist(asset){
    // Remove tab and tab content
    $("li.tab[data-asset='" + asset + "']").remove();
    $('#' + asset).remove();
    // Switch back to 'My Dispensers' tab
    $('#dispensers-tabs a[href="#my-dispensers"]').tab('show');
    // Handle removing from base pairs 
    if(DW.BASE_DISPENSERS.indexOf(asset)!=-1){
        // Remove market from DW.BASE_DISPENSERS
        DW.BASE_DISPENSERS.splice(DW.BASE_DISPENSERS.indexOf(asset),1);
        // Save data to localStorage
        ls.setItem('walletDispensers', JSON.stringify(DW.BASE_DISPENSERS));
    }}

// Handle updating all the dispensers lists
function updateDispensersLists(force){
    updateDispensersView('#my-dispensers', DW.WALLET_ADDRESS, force);
    DW.BASE_DISPENSERS.forEach(function(query){
        updateDispensersView('#' + query, query, force);
    });
}

// Handle updating a datatable view with data from a query (address/asset)
function updateDispensersView(id, query, force){
    // console.log('updateDispensersView id, query, force=',id, query, force);
    getDispensersList(query, force, function(list){
        // console.log('DW.DISPENSERS=',DW.DISPENSERS);
        var tid    = String(id).replace(/\./g,'-'),
            rows   = getDispensersRowCount(),
            data   = [],
            isAddr = isValidAddress(query),
            hideClosed = (DW.DISPENSER_OPTIONS.indexOf(1)!=-1) ? true : false;
        list.forEach(function(o){
            // Hide Closed dispensers (view option)
            if(o.status==10 && hideClosed)
                return;
            var asset = (o.asset_longname || o.asset) + '|' + o.asset,
                name  = (!isAddr) ? o.source : asset;
            data.push([name, o.escrow_quantity, o.give_quantity, o.give_remaining, o.satoshi_price, o.status, o.tx_hash, asset, o.source]);
        });
        try {
            var el = $(tid + ' table.datatable');
            if(!el.length || rows===null)
                return;
            var table = el.DataTable(DW.DISPENSERS_DATATABLE_CONFIG);
        } catch(e){
            console.log('error e,table=',e,table);
        }
        // Remove all existing data, add the new data, then redraw the view
        if(table){
            table.clear();
            table.page.len(rows);
            table.rows.add(data);
            table.draw();
        }
    });
}

// Handle getting a list of dispensers for a given address or asset
function getDispensersList(query, force, callback){
    var info   = DW.DISPENSERS[query],
        update = (info) ? false : true;
    if(info){
        var last   = info.last_updated || 0,
            ms     = 300000, // 5 minutes,
            update = ((parseInt(last) + ms) <= Date.now()) ? true : false;
    }
    if(update || force){
        updateDispensersList(query, 1, callback)
    } else {
        if(typeof callback === 'function')
            callback(info.data);
    }
}

// Handle loading dispensers data, saving to memory, and passing to a callback function
function updateDispensersList(query, page, callback){
    var page  = (page) ? page : 1,
        limit = 100,
        count = (page==1) ? 0 : ((page-1)*limit),
        url   = DW.EXPLORER_API + '/api/dispensers/' + query + '/' + page + '/' + limit;
    // Only display open dispensers for asset watchlists
    if(!isValidAddress(query))
        url += '?status=open';
    $.getJSON(url, function(o){
        // Bail out if we encountered any error (prevents looping requests)
        if(o.error)
            return;
        if(o.data){
            // Handle setting up the basic dispenser record for this address
            if(page==1){
                DW.DISPENSERS[query] = {
                    last_updated: Date.now(),
                    data: []
                };
            }
            o.data.forEach(function(item){
                DW.DISPENSERS[query].data.push(item);
            });
            count += o.data.length;
        }
        // If a full update was requested, keep updating
        if(count < o.total){
            updateDispensersList(query, page+1, callback);
            return;
        }
        if(typeof callback === 'function')
            getDispensersList(query, null, callback);
    });
}

// Function to handle automatically collapsing/expanding tabs to the 'More' menu item
function autoCollapseWatchlistTabs(rerun=false){
    var tabs  = $('#dispensers-tabs'),
        more  = $('#dispensers-tabs-more'),
        last  = $('#dispensers-last-tab'),
        max   = tabs.width(),
        width = last.width(),
        main  = [],
        menu  = [];
    // Loop through items and add to the correct array 
    tabs.find('li.tab').each(function(idx, item){
        var w = $(item).width();
        width += w;
        if(width <= max){
            main.push(item);
        } else {
            menu.push(item);
        }
    });
    // Move menu items to the correct locations
    main.forEach(function(item){ $(item).insertBefore(last); });
    menu.forEach(function(item){ more.append(item); });
    // Handle hiding/showing the 'More' menu
    if(menu.length==0)
        last.hide();
    else
        last.show();
    // If the tab bar is taller than 50 pixels, we are too tall, re-run the logic
    if(tabs.height()>50 && !rerun)
        autoCollapseWatchlistTabs(true);
}

// Function to handle updating transaction status area with status messages
function updateTransactionStatus(status, statusText){
    var el      = $('#transaction-status'),
        html    = statusText,
        iconCss = '',
        textCss = '';
    if(el){
        if(status=='error'){
            iconCss = 'fa-exclamation-triangle';
            textCss = 'red';
        } else if(status=='success'){
            iconCss = 'fa-check';
            textCss = 'green';
        } else if(status=='pending') {
            iconCss = 'fa-spinner fa-spin';
        } else if(status=='clear'){
            html = '';
        }
        if(iconCss!='')
            html = '<i class="fa fa-lg ' + iconCss + '"></i> ' + html;
        el.removeClass('red green').addClass(textCss).html(html);
    }
}

// Function to handle converting from hex to a string
function hex2string(hexx) {
    var hex = hexx.toString();//force conversion
    var str = '';
    for (var i = 0; (i < hex.length && hex.substr(i, 2) !== '00'); i += 2)
        str += String.fromCharCode(parseInt(hex.substr(i, 2), 16));
    return str;
}

// Function to handle creating/updating the oracle list
function updateOracleList(){
    ['mainnet','testnet'].forEach(function(net){
        var coin = (net=='testnet') ? 'tdoge' : 'doge';
        $.getJSON('https://xcp.finance/api/' + coin, function(o){
            DW.ORACLES[net] = o.data;
        });
    });
}

// Function to handle getting a list of oracles for a given network
function getOracleList(network){
    var network = (network) ? network : DW.WALLET_NETWORK,
        net = (network==2||network=='testnet') ? 'testnet' : 'mainnet';
    return DW.ORACLES[net];
}

// Function to get oracle info using a given oracle address
function getOracleInfo(address){
    var info    = false,
        oracles = getOracleList();
    oracles.forEach(function(oracle){
        if(oracle.address==address)
            info = oracle;
    });
    return info;
}

// Function to handle creating/updating the donation list
function updateDonationList(){
    $.getJSON('https://freewallet.io/json/dogewallet-donation-causes.json', function(o){
        if(o && o.mainnet)
            DW.DONATE = o;
    });
}

// Function to handle getting a list of donation causes for a given network
function getDonationList(network){
    var network = (network) ? network : DW.WALLET_NETWORK,
        net     = (network==2||network=='testnet') ? 'testnet' : 'mainnet';
    return DW.DONATE[net];
}

// Function to remove html from string
function stripHtml(html){
    var tmp = document.createElement("DIV");
    tmp.innerHTML = html;
    return tmp.textContent || tmp.innerText || "";
}

// Function to handle converting any JSON to use the CIP25 standard
// https://github.com/CounterpartyXCP/cips/blob/master/cip-0025.md
function legacyJsonToCip25(o){
    var json = {},
        o    = (o) ? o : {};
    // Pass basic asset info fields forward
    ['asset','description','image','website','pgpsig','name'].forEach(function(name){ if(o[name]) json[name]=o[name]; });
    // Owner fields
    json.owner = {};
    if(o.owner)
        ['name','title','organization'].forEach(function(name){ if(o.owner[name]) json.owner[name]=o.owner[name]; });
    // Contacts Data
    json.contacts = (typeof o.contacts === 'object') ? o.contacts : [];
    if(o.contact_address_line_1)
        json.contacts.push({ type: 'address', data: o.contact_address_line_1 + ' ' + o.contact_address_line_2 + ', ' +  o.contact_city + ', ' +  o.contact_state_province + ' ' +  o.contact_postal_code + ' ' + o.contact_country });
    if(o.contact_email1)
        json.contacts.push({ type: 'email', data: o.contact_email1 });
    if(o.contact_email2)
        json.contacts.push({ type: 'email', data: o.contact_email2 });
    if(o.contact_phone)
        json.contacts.push({ type: 'phone', data: o.contact_phone });
    if(o.contact_fax)
        json.contacts.push({ type: 'fax', data: o.contact_fax });
    if(o.website_alternate1)
        json.contacts.push({ type: 'url', data: o.website_alternate1 });
    if(o.website_alternate2)
        json.contacts.push({ type: 'url', data: o.website_alternate2 });
    // Category Data
    json.categories = (typeof o.categories === 'object') ? o.categories : [];
    if(o.category)
        json.categories.push({ type: 'main', data: o.category });
    if(o.subcategory)
        json.categories.push({ type: 'sub', data: o.subcategory });
    if(o.category_custom)
        json.categories.push({ type: 'other', data: o.category_custom });
    // Social Media
    json.social = (typeof o.social === 'object') ? o.social : [];
    if(o.website_social_facebook)
        json.social.push({ type: 'facebook', data: o.website_social_facebook });
    if(o.website_social_github)
        json.social.push({ type: 'github', data: o.website_social_github });
    if(o.website_social_twitter)
        json.social.push({ type: 'twitter', data: o.website_social_twitter });
    if(o.website_social_reddit)
        json.social.push({ type: 'reddit', data: o.website_social_reddit });
    if(o.website_social_linkedin)
        json.social.push({ type: 'linkedin', data: o.website_social_linkedin });
    // Images
    json.images = (typeof o.images === 'object') ? o.images : [];
    // Add 'image' to images array if it does not already exist
    if(o.image){
        var found = false;
        json.images.forEach(function(item){
            if(item.data==o.image)
                found = true;
        });
        if(!found)
            json.images.push({ type: 'icon', data: o.image });
    }
    if(o.image_large)
        json.images.push({ type: 'large', name: o.image_title, data: o.image_large });
    if(o.image_large_hd)
        json.images.push({ type: 'hires', name: o.image_title, data: o.image_large_hd });
    // Audio
    json.audio = (typeof o.audio === 'object') ? o.audio : [];
    if(o.audio!='' && typeof o.audio === 'string')
        json.audio.push({ type: o.audio.slice(-3), data: o.audio });
    // Video
    json.video = (typeof o.video === 'object') ? o.video : [];
    if(o.video!='' && typeof o.video === 'string')
        json.video.push({ type: o.video.slice(-3), data: o.video });
    // Files
    json.files = (typeof o.files === 'object') ? o.files : [];
    // DNS
    json.dns = (typeof o.dns === 'object') ? o.dns : [];
    // Handle trying to extact image/video/audio data from the html description
    var urls   = String(o.description).match(/(((https?:\/\/)|(www\.))[^\s]+)/g),
        images = ['gif','jpg','jpeg','gif','png'],
        audios = ['m4a','mp3','wav'],
        videos = ['mp4','mov','wmv'];
    // Loop through any extracted urls and try to detect the content type and add to the appropriate array
    if(urls){
        urls.forEach(function(str){
            var [url, qs] = String(str).split('?'),
                url   = url.replace('"',''),
                arr   = url.split('.'),
                ext   = arr[arr.length-1].toLowerCase(),
                found = false;
            // Extract any images
            if(images.indexOf(ext)!=-1 && json.images){
                json.images.forEach(function(item){
                    if(item.data==url)
                        found = true;
                });
                if(!found){
                    var type = (/hires/.test(url)!=-1) ? 'hires' : 'standard';
                    json.images.push({ type: type, data: url });
                }
            }
            // Extract any videos
            if(videos.indexOf(ext)!=-1 && json.videos){
                json.videos.forEach(function(item){
                    if(item.data==url)
                        found = true;
                });
                if(!found)
                    json.videos.push({ type: ext, data: url });
            }
            // Extract any audio
            if(audios.indexOf(ext)!=-1 && json.audio){
                json.audio.forEach(function(item){
                    if(item.data==url)
                        found = true;
                });
                if(!found)
                    json.audio.push({ type: ext, data: url });
            }
        });
    }
    if(o.html)
        json.html = o.html;
    if(json.description){
        // Loop through description and detect attempts to inject HTML and javascript into description
        var filters = ['<script', '<iframe', 'onload'],
            desc    = String(json.description).replace('&lt;','<').replace('&gt;','>'),
            html    = false;
        filters.forEach(function(filter){
            var re = new RegExp(filter, 'ig');
            if(re.test(desc)){
                console.log('matched on filter =',filter);
                html = true;
            }
        });
        if(html)
            json.html = json.description;
        // Remove any attempts to inject HTML or javascript via description field
        var desc = String(json.description).replace('&lt;','<').replace('&gt;','>').replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi,'').trim();
        json.description = stripHtml(desc);
    }
    // console.log('--- Begin CIP25 JSON ---');
    // console.log(JSON.stringify(json));
    // console.log('--- End CIP25 JSON ---');
    return json;
}

// Function to handle returning specific record type from array
function getArrayItemByType(arr, type){
    rec = false;
    arr.forEach(function(item){
        if(item.type==type)
            rec = item
    });
    return rec;
}

// Function to normalize JSON and display enhanced asset info
function showExtendedAssetInfo(json){
    json = legacyJsonToCip25(json);
    cachedJson = json;          // Cache JSON so we can easily reference it again when needed
    showExtendedInfo(json);
    showAssetArtwork(json);
}

function appendMetadataLinkRow(table, type, value){
    var row = $('<tr>').append($('<th>').text(type)),
        cell = $('<td>'),
        safe = safeHttpUrl(getValidUrl(value));
    if(safe)
        cell.append($('<a>').attr({ href: safe, target: '_blank' }).text(value));
    else
        cell.text(value);
    table.append(row.append(cell));
}


 // Function to handle displaying any enhanced asset information (CIP25)
function showExtendedInfo(o){
    // Basic Asset Information
    if(o.name)          $('#assetName').text(o.name).parent().show();
    if(o.website){
        var url = getValidUrl(o.website);
        if(setSafeExternalLink('#assetWebsite', url, url)){
            $('#assetWebsite').parent().show();
        } else {
            $('#assetWebsite').text(o.website).parent().show();
        }
    }
    if(o.pgpsig){
        var url = o.pgpsig;
        if(setSafeExternalLink('#pgpSignature', url, url)){
            $('#pgpSignature').parent().show();
        } else {
            $('#pgpSignature').text(o.pgpsig).parent().show();
        }
    }   
    // Extract Categories info from categories array
    if(o.categories.length){
        var main  = getArrayItemByType(o.categories, 'main'),
            sub   = getArrayItemByType(o.categories, 'sub'),
            other = getArrayItemByType(o.categories, 'other');
        if(main)  $('#assetCategory').text(main.data).parent().show();
        if(sub)   $('#assetSubCategory').text(sub.data).parent().show();
        if(other) $('#assetCategoryOther').text(other.data).parent().show();
    }
    if(o.description){
        var json  = /^(.*).json/i,
            http  = /^http:\/\//,
            https = /^https:\/\//,
            desc  = o.description,
            el    = $('#assetExtendedDescription');
        if(json.test(desc)||http.test(desc)||https.test(desc)){
            var arr = desc.split(';'), safe = safeHttpUrl(getValidUrl(arr[0]));
            el.empty();
            if(safe)
                el.append($('<a>').attr({ href: safe, target: '_blank' }).text(arr[0]));
            else
                el.text(arr[0]);
            if(arr[1])
                el.append(document.createTextNode(';' + arr[1]));
        } else {
            el.text(desc);
        }
        el.parent().show();
        el.parent().parent().show();
    }
    if(o.name||o.website||o.pgpsig||o.description||main||sub||other)
        $('#additionalAssetInfo').show();
    // Owner Information
    if(o.owner.name)         $('#ownerName').text(o.owner.name).parent().show();
    if(o.owner.title)        $('#ownerTitle').text(o.owner.title).parent().show();
    if(o.owner.organization) $('#ownerOrganization').text(o.owner.organization).parent().show();
    if(o.owner.name||o.owner.title||o.owner.organization)
        $('#ownerInfo').show();
    // Contacts
    if(o.contacts.length){
        var table = $('#contactInfo table tbody');
        table.empty();
        o.contacts.slice(0,10).forEach(function(item){
            var type = String(item.type).toLowerCase(), row = $('<tr>'), cell = $('<td>');
            row.append($('<th>').text(item.type));
            if(type=='url'){
                var safe = safeHttpUrl(getValidUrl(item.data));
                if(safe)
                    cell.append($('<a>').attr({ href: safe, target: '_blank' }).text(item.data));
                else
                    cell.text(item.data);
            } else {
                cell.text(item.data);
            }
            table.append(row.append(cell));
        });
        $('#contactInfo').show();
    }
    // Social Media
    if(o.social.length){
        var table = $('#socialInfo table tbody');
        table.empty();
        o.social.slice(0,10).forEach(function(item){
            appendMetadataLinkRow(table, item.type, item.data);
        });
        $('#socialInfo').show();
    }
    // Images
    if(o.images.length){
        var table = $('#imagesInfo table tbody'),
            html  = false;
        table.empty();
        o.images.slice(0,10).forEach(function(item){
            if(item.data.substring(0,4)=='data')
                return;
            appendMetadataLinkRow(table, String(item.type) + (item.size ? ' (' + item.size + ')' : ''), item.data);
            html = true;
        });
        if(html)
            $('#imagesInfo').show();
    }
    // Audio
    if(o.audio.length){
        var table = $('#audioInfo table tbody');
        table.empty();
        o.audio.slice(0,10).forEach(function(item){
            appendMetadataLinkRow(table, item.type, item.data);
        });
        $('#audioInfo').show();
    }
    // Video
    if(o.video.length){
        var table = $('#videoInfo table tbody');
        table.empty();
        o.video.slice(0,10).forEach(function(item){
            appendMetadataLinkRow(table, item.type, item.data);
        });
        $('#videoInfo').show();
    }
    // Files
    if(o.files.length){
        var table = $('#fileInfo table tbody');
        table.empty();
        o.files.slice(0,10).forEach(function(item){
            appendMetadataLinkRow(table, item.type, item.data);
        });
        $('#fileInfo').show();
    }
    // DNS
    if(o.dns.length){
        var table = $('#dnsInfo table tbody');
        table.empty();
        table.append($('<tr>').append($('<th>').text('Type')).append($('<th>').text('Host')).append($('<th>').text('Value')));
        o.dns.slice(0,10).forEach(function(item){
            var row = $('<tr>').append($('<td>').text(item.type));
            if(String(item.type).toLowerCase()=='btcdns'){
                var cell = $('<td>').attr('colspan', 2), safe = safeHttpUrl(getValidUrl(item.value));
                cell.append(safe ? $('<a>').attr({ href: safe, target: '_blank' }).text(item.value) : document.createTextNode(String(item.value)));
                row.append(cell);
            } else {
                row.append($('<td>').text(item.host)).append($('<td>').text(item.value));
            }
            table.append(row);
        });
        $('#dnsInfo').show();
    }
    if(o.description)
        $('#additionalInfoNotAvailable').hide();
    // Handle 
    var icon = false;
    if(o.images.length){
        // First try to find 48x48 icon
        o.images.forEach(function(item){
            if(!icon && item.type=='icon' && item.size=='48x48')
                icon = item.data;
        });
        // If we couldn't find 48x48 icon, use the first icon in the list
        o.images.forEach(function(item){
            if(!icon && item.type=='icon')
                icon = item.data;
        });
    }
    // Use older "image" param if we couldn't find icon in the CIP25 images array
    if(!icon && o.image)
        icon = o.image;
    // Handle displaying asset icon image
    if(icon)
        setAssetIcon(icon);
}

function getMediaExtension(value){
    var path = String(value || '').split(/[?#]/)[0],
        dot  = path.lastIndexOf('.');
    return (dot==-1) ? '' : path.substring(dot + 1).toLowerCase();
}

function isVideoMedia(value){
    return ['mp4','webm','mov','m4v','ogv'].indexOf(getMediaExtension(value))!=-1;
}

function getVideoMimeType(value){
    var type = String(value || '').toLowerCase(),
        ext  = getMediaExtension(value);
    if(type=='video/quicktime'||ext=='mov'||ext=='mp4'||ext=='m4v')
        return 'video/mp4';
    if(ext=='webm')
        return 'video/webm';
    if(ext=='ogv')
        return 'video/ogg';
    if(ext=='wmv')
        return 'video/x-ms-asf';
    return '';
}

// Hande displaying any artwork associated with the asset
function showAssetArtwork(o){
    var audio = false,
        video = false,
        image = false,
        title = false;
    if(o){
        // Extract image from images array
        if(o.images.length){
            var large    = getArrayItemByType(o.images, 'large'),
                standard = getArrayItemByType(o.images, 'standard'),
                first    = o.images[0].data;
            image = (large) ? large.data : (standard) ? standard.data : first.data;
            title = (large) ? large.name : (standard) ? standard.name : first.name;
        }
        // Force usage of project NFT image if we have one
        if(DW.NFT_DATA)
            image = safeHttpUrl(String(DW.EXPLORER_API).replace(/\/+$/, '') + '/img/cards/' + encodeURIComponent(String(DW.NFT_DATA)));
        // Extract audio from audio array
        if(o.audio.length){
            var m4a   = getArrayItemByType(o.audio, 'm4a'),
                mp3   = getArrayItemByType(o.audio, 'mp3'),
                wav   = getArrayItemByType(o.audio, 'wav'),
                first = o.audio[0].data;
            audio = (m4a) ? m4a.data : (mp3) ? mp3.data : (wav) ? wav.data : first.data;
            if(!title)
                title = (m4a) ? m4a.name : (mp3) ? mp3.name : (wav) ? wav.name : first.name;
        }
        // Extract video from videos array
        if(o.video.length){
            var mp4   = getArrayItemByType(o.video, 'mp4'),
                mov   = getArrayItemByType(o.video, 'mov'),
                wmv   = getArrayItemByType(o.video, 'wmv'),
                first = o.video[0].data;
            video = (mp4) ? mp4.data : (mov) ? mov.data : (wmv) ? wmv.data : first.data;
            if(!title)
                title = (mp4) ? mp4.name : (mov) ? mov.name : (wmv) ? wmv.name : first.name;
        }
        // Some metadata puts a video URL in an image field.
        if(image && !video && isVideoMedia(image)){
            video = image;
            image = false;
        }
    }
    // Try to decode asset description using one of the CIP25 defined formats
    if(!audio && !video && !image){
        // Cleanup description a bit to remove leading/trailing spaces and some funky characters
        var desc = String(o.description).trim().replace('\u001e','');
        if(/^(imgur|youtube|soundcloud|stamp)/i.test(desc)){
            // service/info;title format parsing
            var [url, title, xtra] = desc.split(';'),
                [service, code]    = url.split('/'),
                title              = (xtra) ? title + ';' + xtra: title,
                service            = service.toLowerCase();
            // stamp:base64_data format parsing (assume it is an image)
            if(/^stamp:/i.test(desc)){
                service = 'stamp';
                code    = desc.replace(/^stamp:/i,'');
            }
            // Cleanup some bad formats
            if(service=='imgur.com')
                service = 'imgur';
            // Handle decoding some common characters
            if(title)
                title = title.replace('&#39;',"'");
            if(service=='imgur'){
                var imgurUrl = 'https://i.imgur.com/' + code;
                if(isVideoMedia(code))
                    video = imgurUrl;
                else
                    image = imgurUrl;
            }
            if(service=='youtube')
                video = 'https://www.youtube.com/embed/' + code;
            if(service=='soundcloud')
                audio = 'https://api.soundcloud.com/tracks/' + code;
            if(service=='stamp')
                image = 'data:image/png;base64,' + code;
            // console.log('service, code, title', service, code, title);
        }
    }
    // Handle processing descriptions that include urls
    if(!audio && !video && !image){
        if(/http/.test(desc) || /i\.imgur\.com/.test(desc)){
            var [url, qs] = desc.split('?'), // Ignore any querystring data
                arr = url.split('.'),
                url = desc,
                ext = arr[arr.length-1].toLowerCase();
            if(url.indexOf('http')==-1)
                url = 'http://' + url;
            // Handle images
            var images = ['gif','jpg','jpeg','gif','png'],
                audios = ['m4a','mp3','wav'],
                videos = ['mp4','webm','mov','m4v','ogv','wmv'];
            if(images.indexOf(ext)!=-1)
                image = url;
            if(audios.indexOf(ext)!=-1)
                audio = url;
            if(videos.indexOf(ext)!=-1)
                video = url;
        }
    }
    // If we have a title, display it
    if(title){
        var title = title.replace('&#39;',"'");
        $('#artwork-information').show();
        $('#artwork-title').text(title).parent().show();
    }
    var pngData = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(String(image)) ? String(image) : '',
        safeImage = pngData || safeHttpUrl(image),
        safeVideo = safeHttpUrl(video),
        safeAudio = safeHttpUrl(audio);
    if(safeImage||safeAudio||safeVideo){
        $('#additionalInfoNotAvailable').hide();
        $('#digitalArtInfo').show();
        if(safeImage){
            $('#artwork-header').show();
            // Show STAMP: data images in the pixelated 420px stamp frame, as before.
            var load = $('#artwork-loader'),
                img  = pngData ? $('#artwork-stamp') : $('#artwork-image');
            img.hide();
            load.show();
            img.off('error').on('error', function(){
                $('#additionalInfoNotAvailable').show();
                $('#digitalArtInfo').hide();
                img.hide();
                load.hide();
            }).one('load', function(){
                load.hide();
                img.show();
            }).attr('src', safeImage);
        }
        if(safeVideo){
            var videoUrl = new URL(safeVideo),
                isYoutube = videoUrl.hostname === 'www.youtube.com' && videoUrl.pathname.indexOf('/embed/') === 0,
                el = isYoutube ? $('#video-wrapper-youtube') : $('#video-wrapper'),
                media;
            $('#video-header').show();
            if(isYoutube){
                media = $('<iframe>').attr({ src: safeVideo, frameborder: '0', allowfullscreen: true }).addClass('embedded-video');
            } else {
                var type = getVideoMimeType(videoUrl.pathname);
                media = $('<video>').attr({ draggable: 'false', controls: true, playsinline: true, autoplay: true, loop: true, width: '100%' }).addClass('img-fluid img-responsive').css('max-width', '400px');
                media.append($('<source>').attr({ type: type, src: safeVideo }));
            }
            el.empty().append(media).show();
        }
        if(safeAudio){
            var audioUrl = new URL(safeAudio),
                isSoundcloud = audioUrl.hostname === 'api.soundcloud.com',
                el = isSoundcloud ? $('#audio-wrapper-soundcloud') : $('#audio-wrapper'),
                media;
            $('#audio-header').show();
            if(isSoundcloud){
                media = $('<iframe>').attr({ src: 'https://w.soundcloud.com/player/?url=' + encodeURIComponent(safeAudio), frameborder: '0', allowfullscreen: true }).addClass('soundcloud-audio').css('width', '100%');
            } else {
                media = $('<audio>').attr({ src: safeAudio, autoplay: true, controls: true, loop: true, preload: true });
            }
            el.empty().append(media).show();
        }
    }
    if(o.html){
        $('#custom-content-header').show();
        $('#custom-content-wrapper').show();
    }
    // console.log('audio=',audio);
    // console.log('video=',video);
    // console.log('image=',image);
    // console.log('title=',title);
}

// Handle loading remote image icon
function setAssetIcon(image){
    var url = safeHttpUrl(image);
    // var url = relay + image;
    // var url = DW.EXPLORER_API + '/relay?url=' + image;
    if(!url)
        return;
    $.get( url, function(data){
        if(/^[A-Za-z0-9+/=]+$/.test(String(data).trim()))
            $('#assetIcon').attr('src', 'data:image/png;base64,' + data);
    });
}

// Function to handle converting a base64 string to a hex
function base64ToHex(str) {
    const raw = atob(str);
    let result = '';
    for (let i = 0; i < raw.length; i++) {
        const hex = raw.charCodeAt(i).toString(16);
        result += (hex.length === 2 ? hex : '0' + hex);
    }
    return result;
}


// Handle converting data into an XML string
function xmlToString(xmlData) { 
    var xmlString;
    if(window.ActiveXObject){
        // Internet Exploder
        xmlString = xmlData.xml;
    } else {
        // Mozilla, Firefox, Opera, etc.
        xmlString = (new XMLSerializer()).serializeToString(xmlData);
    }
    return xmlString;
}   

// Handle getting an address from an output script and returning it (if any)
function getAddressFromOutputScript(script){
    var address = false;
    try {
        address = bitcoinjs.address.fromOutputScript(script);
    } catch (e){
        // console.log('caught error=',e);
    }
    return address;
}

// Handle checking if we should donate on a transaction, if so, add the donation output
// Remove this when counterparty-lib supports `custom_outputs` feature
// https://github.com/CounterpartyXCP/counterparty-lib/issues/1214
function checkDonate(network, source, destination, unsignedTx){
    console.log('checkDonate=',network, source, destination, unsignedTx);
    var net    = (network=='testnet') ? 'testnet' : 'mainnet', 
        donate = false,
        change = false;
    // Return untouched tx if the ADS system is temporarily disabled (fee calculation requests, etc)
    if(DW.ADS_DISABLE)
        return unsignedTx;
    // Increase the donation tx counter
    DW.DONATE_COUNT++;
    // If the donation system is enabled, check if we should donate on this tx
    if(DW.DONATE_STATUS!=0){
        if(DW.DONATE_STATUS==1 ||
          (DW.DONATE_STATUS==25 && DW.DONATE_COUNT==4) ||
          (DW.DONATE_STATUS==50 && [1,3].indexOf(DW.DONATE_COUNT)!=-1) ||
          (DW.DONATE_STATUS==75 && [1,2,3].indexOf(DW.DONATE_COUNT)!=-1))
            donate = true;
    }
    // Reset donation tx counter
    if(DW.DONATE_COUNT==4)
       DW.DONATE_COUNT = 0;
    // Save the current donation count
    ls.setItem('donateCount',DW.DONATE_COUNT);
    // If this is a tx the user wants to donate on, add the donation amount to DW.DONATE_TOTAL
    if(donate){
        DW.DONATE_TOTAL = parseInt(DW.DONATE_TOTAL) + parseInt(DW.DONATE_AMOUNT);
        ls.setItem('donateTotal',DW.DONATE_TOTAL);
    }
    // Only trigger actual donation once donation total is over the trigger amount
    if(DW.DONATE_TOTAL < DW.DONATE_TRIGGER)
        donate = false;
    // Handle updating the transaction to include a donation output
    if(donate){
        // Hardcode testnet donation address
        var donate_address = (DW.WALLET_NETWORK==2) ? 'niV5qKrqwsJyhR7SVrPnpuz2TC3aDKTWgU' : DW.DONATE_ADDRESS;
        // Convert destination to array if not already
        if(typeof(destination)==='string')
            destination = [destination];
        // Check if any of the addresses are bech32
        var sourceIsBech32 = isBech32(source),
            destIsBech32   = destination.reduce((p, x) => p || isBech32(x), false),
            donateisBech32 = isBech32(DW.DONATE_ADDRESS),
            hasAnyBech32   = sourceIsBech32 || destIsBech32 || donateisBech32;
        // Handle updating transaction
        if(hasAnyBech32){
            // Handle Segwit/Bech32 transactions
            var netName = (net=='testnet') ? 'dogetestnet' : 'dogemainnet',
                tx      = bitcoinjs.Transaction.fromHex(unsignedTx);
            // Find change output / value
            tx.outs.forEach(function(output,idx){
                // Find last output with matching source address (change output)
                if(getAddressFromOutputScript(output.script)==source && idx==tx.outs.length-1){
                    // Make sure we have enough change to cover the donation and return more than dust (546 sats)
                    if(output.value > DW.DONATE_TOTAL && (output.value - DW.DONATE_TOTAL) >= 546)
                        change = output.value;
                }
            });
            // If we found a change address, add our donation output
            if(change){
                // Add our donation output
                tx.addOutput(bitcoinjs.address.toOutputScript(donate_address), DW.DONATE_TOTAL);
                // Rearrange the tx so the change output is last again
                tx.outs.splice(tx.outs.length-2,0,tx.outs.pop());
                // Reduce change amount by donation amount
                tx.outs.forEach(function(output,idx){
                    if(getAddressFromOutputScript(output.script)==source && idx==tx.outs.length-1)
                        output.value = output.value - DW.DONATE_TOTAL;
                });
                // Convert the transaction back into a hex string
                unsignedTx = tx.toHex();
            }
        } else {
            // Handle Normal transactions
            var netName = (network=='testnet') ? 'dogetestnet' : 'dogemainnet';
            NETWORK = bc.Networks[netName];
            var tx = bc.Transaction(unsignedTx);
            // Find change output / value
            tx.outputs.forEach(function(output,idx){
                // Find last output with matching source address (change output)
                if(DWBitcore.extractAddressFromTxOut(output)==source && idx==tx.outputs.length-1){
                    // Make sure we have enough change to cover the donation and return more than dust (0.01 DOGE)
                    if(output.satoshis > DW.DONATE_TOTAL && (output.satoshis - DW.DONATE_TOTAL) >= 1000000)
                        change = output.satoshis;
                }
            });
            // If we found a change address, add our donation output
            if(change){
                // Add our donation output
                tx.to(donate_address, DW.DONATE_TOTAL);
                // Rearrange the tx so the change output is last again
                tx.outputs.splice(tx.outputs.length-2,0,tx.outputs.pop());
                // Reduce change amount by donation amount
                tx.outputs.forEach(function(output,idx){
                    if(DWBitcore.extractAddressFromTxOut(output)==source && idx==tx.outputs.length-1)
                        output.satoshis = output.satoshis - DW.DONATE_TOTAL;
                });
                // Convert the transaction back into a hex string
                unsignedTx = tx.toString();
            }
        }
    }
    // Handle resetting DW.DONATE_TOTAL to 0 now that a donation has been included in a transaction
    if(donate && change){
        DW.DONATE_TOTAL = 0;
        ls.setItem('donateTotal',DW.DONATE_TOTAL);
    }
    return unsignedTx;
}

// Disable submission while transaction size inputs or estimates are pending
function beginTransactionSizeUpdate(){
    var request = DW.TRANSACTION_SIZE_GUARD.next(),
        submit = $('#btn-submit');
    DW.IGNORE_SUBMIT = true;
    submit.addClass("disabled")
    updateTransactionStatus('pending', 'Calculating transaction fees...');
    return request;
}

// Function to handle generating transactions to determine actual tx size (used in fee estimation)
function updateTransactionSize(additionalSize=0){
    var submit = $('#btn-submit'),
        request = beginTransactionSizeUpdate();
    generateTransaction(function(o){
        if(!DW.TRANSACTION_SIZE_GUARD.isCurrent(request))
            return;
        if(o && o.result){
            var network = (DW.WALLET_NETWORK==2) ? 'testnet' : 'mainnet',
                source  = DW.WALLET_ADDRESS,
                dest    = (DW.SEND_DESTINATIONS) ? DW.SEND_DESTINATIONS : source,
                info    = getWalletAddressInfo(source);
            // Set flag to disable ADS system for tx fee calculations
            DW.ADS_DISABLE = true;
            var finish = function(signedTx){
                if(!DW.TRANSACTION_SIZE_GUARD.isCurrent(request))
                    return;
                try {
                    var txHex = (signedTx) ? signedTx : o.result,
                        tx    = bitcoinjs.Transaction.fromHex(txHex),
                        sz    = tx.virtualSize();
                    if(!signedTx)
                        sz = sz + 200;
                    if(additionalSize > 0)
                        sz = sz + additionalSize;
                    $('#tx-size').val(sz);
                    $('#tx-hex').val(o.result);
                    updateTransactionStatus('clear');
                    updateMinersFee();
                } finally {
                    DW.ADS_DISABLE = false;
                    DW.IGNORE_SUBMIT = false;
                    submit.removeClass("disabled")
                }
            };
            if(info && parseInt(info.type)==3){
                finish(false);
                return;
            }
            // Sign the tx, so we can get the actual transaction size
            signTransaction(network, source, dest, o.result, finish);
        } else {
            DW.ADS_DISABLE = false;
            var message = (o && o.error && o.error.code=='missing_source_public_key')
                ? o.error.message
                : '';
            updateTransactionStatus(message ? 'error' : 'clear', message);
            // Enable submit button and set flag to ignore clicks
            DW.IGNORE_SUBMIT = false;
            submit.removeClass("disabled")
        }
    });
}

// Handle determing any additional data encoding costs above the miners fee
function getDataEncodingCost(txHex){
    // decode the transaction
    var tx  = bitcoinjs.Transaction.fromHex(txHex),
        num = 0;
    // Loop through outputs and sum up values (assume last output is change and ignore it)
    tx.outs.slice(0, -1).forEach(function(out){
        num += out.value;
    });
    return num;
}

// Handle getting a confirmation message which includes any additional data encoding costs
function getConfirmationMessage(msg=null, data=null){
    var msg = (msg) ? msg : '',        
        doge = getAssetPrice('DOGE',true),
        fee = 0,
        usd = 0;
    if(data && data['tx-hex'])
        fee = getDataEncodingCost(data['tx-hex']);
    // If there are data encoding fees associated with this tx, display them to user
    if(fee){
        fee = numeral(fee * 0.00000001).format('0,0.00000000');
        usd = numeral(fee * doge.price_usd).format('0,0.00');
        msg += '<br><div class="alert alert-warning text-center" role="alert">This will include an additional fee of ' + fee + ' DOGE ($' + usd + ') <br>needed to encode the data to the Dogecoin (DOGE) blockchain.</div>';
    }
    return msg;
}

