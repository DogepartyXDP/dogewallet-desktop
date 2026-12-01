(function(root){
    'use strict';

    function toProtocolQuantity(amount, divisible){
        var value = String(amount).replace(/,/g, '').trim();
        if(!/^\d+(\.\d+)?$/.test(value))
            return NaN;
        var parts = value.split('.'),
            fraction = parts[1] || '';
        if(divisible){
            if(fraction.length>8)
                return NaN;
            fraction = (fraction + '00000000').slice(0, 8);
            return (Number(parts[0]) * 100000000) + Number(fraction);
        }
        if(fraction && !/^0+$/.test(fraction))
            return NaN;
        return Number(parts[0]);
    }

    function cacheAssetDivisibility(cache, requestedAsset, info){
        if(!info || !info.asset || typeof info.divisible !== 'boolean')
            return false;
        cache[requestedAsset] = info.divisible;
        cache[info.asset] = info.divisible;
        if(info.asset_longname)
            cache[info.asset_longname] = info.divisible;
        return true;
    }

    function getMarketFormats(market, cache){
        var assets = String(market).split('/');
        if(assets.length!=2 || typeof cache[assets[0]] !== 'boolean' || typeof cache[assets[1]] !== 'boolean')
            return null;
        return {
            amount: cache[assets[0]] ? '0,0.00000000' : '0,0',
            total: cache[assets[1]] ? '0,0.00000000' : '0,0',
            price: '0,0.00000000'
        };
    }

    function getDogepayKey(network, match){
        var hashes = [match.tx0_hash, match.tx1_hash].sort();
        return network + ':' + hashes[0] + ':' + hashes[1];
    }

    function claimDogepay(inFlight, network, match){
        var key = getDogepayKey(network, match);
        if(inFlight[key])
            return false;
        inFlight[key] = true;
        return true;
    }

    function completeDogepay(inFlight, network, match){
        var key = getDogepayKey(network, match);
        if(!inFlight[key])
            return false;
        delete inFlight[key];
        return true;
    }

    root.DogeWalletDex = {
        toProtocolQuantity: toProtocolQuantity,
        cacheAssetDivisibility: cacheAssetDivisibility,
        getMarketFormats: getMarketFormats,
        claimDogepay: claimDogepay,
        completeDogepay: completeDogepay
    };
})(typeof globalThis !== 'undefined' ? globalThis : this);
