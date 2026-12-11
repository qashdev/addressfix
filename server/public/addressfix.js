/* AddressFix drop-in SDK
 * <script src="https://YOUR_API/sdk/addressfix.js"></script>
 * const r = await AddressFix.validate({ apiKey, address: '10 Downing St London', regionCode: 'GB' });
 * if (r.decision === 'ship') submitOrder(); else showSuggestion(r.formattedAddress);
 */
(function (w) {
  var base = (document.currentScript && new URL(document.currentScript.src).origin) || '';
  w.AddressFix = {
    baseUrl: base,
    validate: function (opts) {
      return fetch(this.baseUrl + '/v1/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': opts.apiKey },
        body: JSON.stringify({ address: opts.address, addressLines: opts.addressLines, regionCode: opts.regionCode }),
      }).then(function (r) {
        return r.json();
      });
    },
  };
})(window);
