# Release check

Run the quick check, which normally takes about 10 to 15 minutes, against a finished macOS build:

```sh
npm run release-check -- --app /absolute/path/to/DogeWallet.app
```

Add `--previous /path/to/previous.app --profile /path/to/old-profile --keys /path/to/test-keys.json` for signing compatibility (`--keys` defaults to `tests/signing-harness/fixtures/test-keys.json`), `--assets /path/to/release-assets` for two-DMG (`DogeWallet.osx64.dmg` universal and `DogeWallet.osxarm64.dmg` Apple Silicon: signature, notarization, mounted layout, app architecture), checksum, and version checks, and `--full` for the testnet probe plus offline signed-transaction proof. Results are written to `tmp/release-check/<UTC timestamp>/REPORT.md`; any FAIL makes the command exit non-zero.

The stages run the unit suite, compare signing and old-wallet unlock behavior, sweep every main navigation page and Actions/Address menu, compose every supported unsigned transaction shape without signing or broadcasting, validate macOS release files, audit libraries and NW.js freshness, and perform the optional testnet fallback proof under Dogecoin Core 1.14.9 consensus and standardness rules.

This does not cover Windows UI, Linux launch, hardware wallets, or mainnet activity beyond unsigned compose requests.
