/* AddressFix drop-in SDK
 * <script src="https://YOUR_API/sdk/addressfix.js"></script>
 * const r = await AddressFix.validate({ apiKey, addressLines: ['221b baker stret'], postalCode: 'NW1 6XE', regionCode: 'GB' });
 * r.score (0-100) · r.advice.level ('good'|'check'|'risky') · r.advice.issues · r.advice.suggested · r.billing
 */
(function (w) {
  var base = (document.currentScript && new URL(document.currentScript.src).origin) || '';
  w.AddressFix = {
    baseUrl: base,
    validate: function (o) {
      return fetch(this.baseUrl + '/v1/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': o.apiKey },
        body: JSON.stringify({
          address: o.address, addressLines: o.addressLines, locality: o.locality,
          postalCode: o.postalCode, regionCode: o.regionCode,
        }),
      }).then(function (r) { return r.json(); });
    },
  };
})(window);
