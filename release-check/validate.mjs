import { createRequire } from "node:module";
import { validateTransactionPolicy } from "./lib.mjs";

const require = createRequire(import.meta.url);
const bitcore = require("bitcore-lib");
const Interpreter = bitcore.Script.Interpreter;
const consensusFlags = Interpreter.SCRIPT_VERIFY_P2SH | Interpreter.SCRIPT_VERIFY_DERSIG;
const standardFlags = consensusFlags | Interpreter.SCRIPT_VERIFY_STRICTENC | Interpreter.SCRIPT_VERIFY_MINIMALDATA |
  Interpreter.SCRIPT_VERIFY_NULLDUMMY | Interpreter.SCRIPT_VERIFY_DISCOURAGE_UPGRADABLE_NOPS |
  Interpreter.SCRIPT_VERIFY_CLEANSTACK | Interpreter.SCRIPT_VERIFY_MINIMALIF | Interpreter.SCRIPT_VERIFY_NULLFAIL |
  Interpreter.SCRIPT_VERIFY_CHECKLOCKTIMEVERIFY | Interpreter.SCRIPT_VERIFY_CHECKSEQUENCEVERIFY |
  Interpreter.SCRIPT_VERIFY_LOW_S | Interpreter.SCRIPT_VERIFY_WITNESS | Interpreter.SCRIPT_VERIFY_SIGPUSHONLY;

function scriptType(script) {
  if (script.isPublicKeyHashOut()) return "p2pkh";
  if (script.isScriptHashOut()) return "p2sh";
  if (script.isDataOut()) return "nulldata";
  if (script.isMultisigOut()) return "multisig";
  return "nonstandard";
}

export function validateSignedTransaction(hex, prevouts) {
  const tx = new bitcore.Transaction(hex);
  if (tx.inputs.length !== prevouts.length) throw new Error("prevout count does not match inputs");
  const inputs = tx.inputs.map((input, index) => {
    const prevout = prevouts[index];
    const scriptPubKey = new bitcore.Script(prevout.script);
    const verify = (flags) => {
      const manualClean = !scriptPubKey.isScriptHashOut() && Boolean(flags & Interpreter.SCRIPT_VERIFY_CLEANSTACK);
      const effectiveFlags = manualClean ? (flags & ~Interpreter.SCRIPT_VERIFY_CLEANSTACK) : flags;
      const interpreter = new Interpreter();
      let ok = interpreter.verify(input.script, scriptPubKey, tx, index, effectiveFlags, [], prevout.value);
      if (ok && manualClean) {
        const clean = new Interpreter();
        clean.set({ script: input.script, tx, nin: index, flags: effectiveFlags, satoshis: prevout.value });
        const sigOk = clean.evaluate();
        const stack = clean.stack;
        clean.initialize();
        clean.set({ script: scriptPubKey, stack, tx, nin: index, flags: effectiveFlags, satoshis: prevout.value });
        const pubkeyOk = clean.evaluate();
        ok = sigOk && pubkeyOk && clean.stack.length === 1;
      }
      return ok;
    };
    return {
      pushOnly: input.script.isPushOnly(),
      scriptSigBytes: input.script.toBuffer().length,
      consensus: verify(consensusFlags),
      standard: verify(standardFlags),
    };
  });
  const outputs = tx.outputs.map((output) => {
    const type = scriptType(output.script);
    let standardShape;
    if (type === "multisig") {
      const chunks = output.script.chunks;
      const m = chunks[0].opcodenum - 80, n = chunks[chunks.length - 2].opcodenum - 80;
      standardShape = n >= 1 && n <= 3 && m >= 1 && m <= n;
    }
    return { type, value: output.satoshis, scriptBytes: output.script.toBuffer().length, standardShape };
  });
  const inValue = prevouts.reduce((sum, x) => sum + x.value, 0);
  const outValue = tx.outputs.reduce((sum, x) => sum + x.satoshis, 0);
  const policy = validateTransactionPolicy({ version: tx.version, bytes: Buffer.from(hex, "hex").length, fee: inValue - outValue, inputs, outputs });
  return { ...policy, bytes: Buffer.from(hex, "hex").length, fee: inValue - outValue, inputs, outputs };
}

export function validateProofRows(rows) {
  return rows.map((row, index) => {
    try { return { index, ...validateSignedTransaction(row.signed, row.prevouts) }; }
    catch (error) { return { index, ok: false, problems: [error.message] }; }
  });
}
