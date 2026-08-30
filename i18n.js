"use strict";

window.I18N = (() => {
  const supported = ["en", "de", "fr", "ja", "zh-TW"];
  let locale = "en";
  let messages = {};

  function normalizeLocale(value) {
    if (!value) return null;
    const normalized = value.replace("_", "-");
    if (/^de(?:-|$)/i.test(normalized)) return "de";
    if (/^fr(?:-|$)/i.test(normalized)) return "fr";
    if (/^ja(?:-|$)/i.test(normalized)) return "ja";
    if (/^zh(?:-|$)/i.test(normalized)) return "zh-TW";
    if (/^en(?:-|$)/i.test(normalized)) return "en";
    return supported.includes(normalized) ? normalized : null;
  }

  function initialLocale() {
    try {
      const saved = normalizeLocale(localStorage.getItem("rgr-ppu-language"));
      if (saved) return saved;
    } catch (_) {
      // Storage may be unavailable in private browsing; language switching still works.
    }
    for (const language of navigator.languages || [navigator.language]) {
      const match = normalizeLocale(language);
      if (match) return match;
    }
    return "en";
  }

  function interpolate(template, parameters = {}) {
    return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name) =>
      Object.prototype.hasOwnProperty.call(parameters, name) ? String(parameters[name]) : match
    );
  }

  function t(key, parameters) {
    return interpolate(messages[key] || key, parameters);
  }

  function translateDocument(root = document) {
    root.querySelectorAll("[data-i18n]").forEach(element => {
      element.textContent = t(element.dataset.i18n);
    });
    root.querySelectorAll("[data-i18n-aria-label]").forEach(element => {
      element.setAttribute("aria-label", t(element.dataset.i18nAriaLabel));
    });
    document.title = t("meta.title");
  }

  async function fetchMessages(requestedLocale) {
    const response = await fetch(`i18n/${requestedLocale}.json`, { cache: "no-store" });
    if (!response.ok) throw new Error(`i18n/${requestedLocale}.json: HTTP ${response.status}`);
    return response.json();
  }

  async function setLocale(requestedLocale, persist = true) {
    const nextLocale = normalizeLocale(requestedLocale) || "en";
    try {
      messages = await fetchMessages(nextLocale);
      locale = nextLocale;
    } catch (error) {
      if (nextLocale === "en") throw error;
      console.warn(error);
      messages = await fetchMessages("en");
      locale = "en";
    }

    document.documentElement.lang = locale;
    translateDocument();
    const selector = document.getElementById("language-select");
    if (selector) selector.value = locale;
    if (persist) {
      try { localStorage.setItem("rgr-ppu-language", locale); } catch (_) { /* optional */ }
    }
    window.dispatchEvent(new CustomEvent("i18nchange", { detail: { locale } }));
  }

  async function init() {
    const selector = document.getElementById("language-select");
    if (selector) {
      selector.addEventListener("change", event => {
        setLocale(event.target.value).catch(error => console.error("Language switch failed", error));
      });
    }
    await setLocale(initialLocale(), false);
  }

  function formatNumber(value) {
    return new Intl.NumberFormat(locale).format(value);
  }

  return { formatNumber, init, setLocale, t, translateDocument, get locale() { return locale; } };
})();
