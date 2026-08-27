# Translation catalogs

The editor currently supports these locale codes:

- `en` — English and the authoritative key list;
- `ja` — Japanese;
- `zh-TW` — Traditional Chinese.

All catalogs must contain the same keys and the same `{placeholder}` names.
Static HTML uses `data-i18n="key"` for text and
`data-i18n-aria-label="key"` for accessible labels. JavaScript-generated text
uses `I18N.t("key", { placeholder: value })` through the local `tr()` helper.

To add another language:

1. Copy `en.json` to `<locale>.json` and translate every value.
2. Add the locale code to `supported` and `normalizeLocale()` in `../i18n.js`.
3. Add a native-language option to `#language-select` in `../index.html`.
4. Verify that its keys and placeholders exactly match `en.json`.

Serve the `html/` directory over HTTP while testing because catalogs are
loaded with `fetch()`.
