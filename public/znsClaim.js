// Buying a Zcash Name is an ordinary shielded payment to the mint's treasury
// with a memo that says which name, for how long and for which address. This
// builds that payment as a ZIP-321 URI; the wallet sends it from Send.
//
// The treasury address comes from the SDK, never from the resolver's answer.
const { ZNS_NETWORKS, buildClaimMemo, buildZip321Uri } = require("zcashname-sdk");

/**
 * @param network "mainnet" or "testnet"
 * @param claim name, ua (the address the name will point to), term
 *   (`{ years }` or "forever") and amount (decimal ZEC, at most 8 places)
 * @throws when the SDK refuses the name, the address, the term or the amount
 */
function buildClaimUri(network, { name, ua, term, amount }) {
  if (!(Number(amount) > 0)) throw new Error("ZNS: a claim needs an amount");
  return buildZip321Uri({
    address: ZNS_NETWORKS[network].treasuryAddress,
    amount,
    memo: buildClaimMemo({ name, ua, term }),
  });
}

module.exports = { buildClaimUri };
