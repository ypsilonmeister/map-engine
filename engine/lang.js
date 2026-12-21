// DOM 側の言語切替状態・静的文言の適用・保存（three.js 非依存）
import { STORAGE_KEY, pickLang, t } from './i18n.js';

function readSavedLang() {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function saveLang(lang) {
  try {
    window.localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // ストレージ不可の環境でも動作を続ける
  }
}

let currentLang = pickLang({
  saved: readSavedLang(),
  browser: typeof navigator !== 'undefined' ? navigator.language : undefined,
});

const listeners = new Set();

function applyStaticTranslations(lang) {
  document.documentElement.lang = lang;
  document.title = t(lang, 'docTitle');

  const metaDesc = document.querySelector('meta[name="description"]');
  if (metaDesc) metaDesc.setAttribute('content', t(lang, 'metaDescription'));

  for (const el of document.querySelectorAll('[data-i18n]')) {
    el.textContent = t(lang, el.dataset.i18n);
  }
  for (const el of document.querySelectorAll('[data-i18n-html]')) {
    el.innerHTML = t(lang, el.dataset.i18nHtml);
  }
  for (const el of document.querySelectorAll('[data-i18n-aria-label]')) {
    el.setAttribute('aria-label', t(lang, el.dataset.i18nAriaLabel));
  }
  for (const el of document.querySelectorAll('[data-i18n-placeholder]')) {
    el.setAttribute('placeholder', t(lang, el.dataset.i18nPlaceholder));
  }

  const langBtn = document.getElementById('langBtn');
  if (langBtn) {
    const targetLang = lang === 'ja' ? 'en' : 'ja';
    langBtn.setAttribute('lang', targetLang);
    langBtn.setAttribute('aria-label', t(lang, 'langSwitchAria'));
    for (const opt of langBtn.querySelectorAll('.lang-opt')) {
      opt.classList.toggle('is-active', opt.dataset.lang === lang);
    }
  }
}

export function getLang() {
  return currentLang;
}

export function setLang(nextLang, { persist = false } = {}) {
  const normalized = nextLang === 'en' ? 'en' : 'ja';
  if (persist) saveLang(normalized);
  if (normalized === currentLang) {
    applyStaticTranslations(currentLang);
    return currentLang;
  }
  currentLang = normalized;
  applyStaticTranslations(currentLang);
  for (const fn of listeners) fn(currentLang);
  return currentLang;
}

export function onLangChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// 起動時に即時適用（app.js の three.js / data.json 読込より前に走らせる）
applyStaticTranslations(currentLang);

const langBtn = document.getElementById('langBtn');
if (langBtn) {
  langBtn.addEventListener('click', () => {
    setLang(currentLang === 'ja' ? 'en' : 'ja', { persist: true });
  });
}
