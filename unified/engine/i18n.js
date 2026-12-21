// 言語リソースの実体（STRINGS・ラベル表・保存キー）は各地図の config.js が持つ。
import {
  STRINGS, TYPE_LABELS, GROUP_LABELS, CONF_LABELS,
  STORAGE_KEY, EN_GUIDE_CHARS_PER_SEC,
} from '../config.js';

export const LANGS = ['ja', 'en'];
export { STORAGE_KEY, EN_GUIDE_CHARS_PER_SEC, STRINGS };

function assertLang(lang) {
  if (!Object.hasOwn(STRINGS, lang)) {
    throw new Error(`Unknown language: ${String(lang)}`);
  }
}

export function pickLang({ saved, browser } = {}) {
  if (saved === 'ja' || saved === 'en') return saved;
  if (typeof browser === 'string' && /^en(?:-|$)/i.test(browser.trim())) return 'en';
  return 'ja';
}

export function t(lang, key, ...args) {
  assertLang(lang);
  const table = STRINGS[lang];
  if (!Object.hasOwn(table, key)) {
    throw new Error(`Unknown i18n key: ${String(key)}`);
  }
  const val = table[key];
  return typeof val === 'function' ? val(...args) : val;
}

// 地図の STRINGS にないエンジン追加の文言用。登録があればそちらを優先する。
// 文言が関数のとき（fallback も同様）は args を渡して呼ぶ。
export function tOr(lang, key, fallback, ...args) {
  assertLang(lang);
  if (Object.hasOwn(STRINGS[lang], key)) return t(lang, key, ...args);
  return typeof fallback === 'function' ? fallback(...args) : fallback;
}

export function typeLabel(lang, type) {
  assertLang(lang);
  if (!Object.hasOwn(TYPE_LABELS, type)) {
    throw new Error(`Unknown edge type: ${String(type)}`);
  }
  return TYPE_LABELS[type][lang];
}

export function groupLabel(lang, group) {
  assertLang(lang);
  if (!Object.hasOwn(GROUP_LABELS, group)) {
    throw new Error(`Unknown group: ${String(group)}`);
  }
  return GROUP_LABELS[group][lang];
}

// 凡例と詳細ではラベル未登録の分野も表示する。
export function groupDisplayName(lang, group) {
  assertLang(lang);
  return GROUP_LABELS[group]?.[lang] ?? String(group);
}

export function confLabel(lang, conf) {
  assertLang(lang);
  if (!Object.hasOwn(CONF_LABELS, conf)) {
    throw new Error(`Unknown yearConf: ${String(conf)}`);
  }
  return CONF_LABELS[conf][lang];
}

export function sourceLabel(lang, source) {
  assertLang(lang);
  if (source === null || source === undefined || source === '') return '';
  const s = String(source);
  if (lang === 'ja') return s;
  return s.replace(/(\d{4}-\d{2}-\d{2})補遺/g, '$1 addendum');
}

export function nodeText(lang, n) {
  assertLang(lang);
  if (!n) {
    return { name: '', desc: '', field: '', epoch: null, nobel: null, source: '', wiki: null };
  }
  if (lang === 'ja') {
    return {
      name: n.name ?? n.id ?? '',
      desc: n.desc ?? '',
      field: n.field ?? '',
      epoch: n.epoch || null,
      nobel: n.nobel || null,
      source: sourceLabel('ja', n.source),
      wiki: n.wiki || null,
    };
  }
  return {
    name: n.name_en || n.id || '',
    desc: n.desc_en || '',
    field: n.field_en || '',
    epoch: n.epoch_en || null,
    nobel: n.nobel_en || null,
    source: sourceLabel('en', n.source),
    wiki: n.wiki_en || null,
  };
}

export function edgeBasis(lang, e) {
  assertLang(lang);
  if (!e) return '';
  if (lang === 'ja') return e.basis || '';
  return e.basis_en || '';
}

export function localizeStories(stories, lang) {
  assertLang(lang);
  if (lang === 'ja') {
    return stories.map(s => ({ ...s }));
  }
  return stories.map(s => ({
    ...s,
    title: s.title_en,
    text: s.text_en,
    charsPerSec: EN_GUIDE_CHARS_PER_SEC,
  }));
}
