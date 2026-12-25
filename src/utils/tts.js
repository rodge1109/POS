// Text-to-speech helper using the browser's built-in speechSynthesis.
// On Microsoft Edge this uses the free Microsoft "Natural" (Edge TTS) voices.
// Settings are stored per device so kitchen and cashier can differ.

const KEY = 'pos_tts_settings';
const DEFAULTS = {
  enabled: false,
  lang: 'en', // 'en' | 'fil'
  voiceName: '',
  rate: 1,
  kitchen: true,
  ready: true,
  checkout: true,
};

export const getTtsSettings = () => {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; }
  catch { return { ...DEFAULTS }; }
};

export const saveTtsSettings = (s) => localStorage.setItem(KEY, JSON.stringify(s));

export const isTtsSupported = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

export const getVoices = () => (isTtsSupported() ? window.speechSynthesis.getVoices() : []);

const pickVoice = (s) => {
  const voices = getVoices();
  if (s.voiceName) {
    const v = voices.find(v => v.name === s.voiceName);
    if (v) return v;
  }
  const prefix = s.lang === 'fil' ? 'fil' : 'en';
  const matches = voices.filter(v => v.lang.toLowerCase().startsWith(prefix));
  return matches.find(v => /natural/i.test(v.name)) || matches[0] || null;
};

/** Speak text. `category` (kitchen|ready|checkout) is checked against settings unless force=true. */
export const speak = (text, category, force = false) => {
  if (!isTtsSupported() || !text) return;
  const s = getTtsSettings();
  if (!force && (!s.enabled || (category && s[category] === false))) return;
  const u = new SpeechSynthesisUtterance(text);
  const voice = pickVoice(s);
  if (voice) { u.voice = voice; u.lang = voice.lang; }
  u.rate = Number(s.rate) || 1;
  window.speechSynthesis.speak(u); // browser queues utterances automatically
};

const peso = (n) => {
  const v = Math.round(Number(n || 0) * 100) / 100;
  return Number.isInteger(v) ? `${v}` : v.toFixed(2);
};

// Speak only the last 4 characters of the order number (e.g. ORD-MY2II9P7-NF83 -> "N F 8 3").
// Purely numeric numbers (e.g. 25) stay as a normal spoken number.
const num = (orderNumber) => {
  const last4 = String(orderNumber ?? '').trim().slice(-4);
  if (!last4) return '';
  return /^\d+$/.test(last4) ? String(parseInt(last4, 10)) : last4.toUpperCase().split('').join(' ');
};

export const phrases = {
  newOrder: (count = 1) => {
    const { lang } = getTtsSettings();
    if (lang === 'fil') return count > 1 ? `May ${count} bagong order.` : 'May bagong order.';
    return count > 1 ? `${count} new orders received.` : 'New order received.';
  },
  orderReady: (orderNumber, customerName) => {
    const { lang } = getTtsSettings();
    const who = customerName ? `, ${customerName}` : '';
    if (lang === 'fil') return `Order number ${num(orderNumber)}${who}, handa na po.`;
    return `Order number ${num(orderNumber)}${who}, is ready.`;
  },
  paid: (total, change, method) => {
    const { lang } = getTtsSettings();
    const hasChange = method === 'cash' && Number(change) > 0;
    if (lang === 'fil') {
      return `Total ${peso(total)} pesos.` + (hasChange ? ` Sukli ${peso(change)} pesos.` : '') + ' Salamat po!';
    }
    return `Total ${peso(total)} pesos.` + (hasChange ? ` Your change is ${peso(change)} pesos.` : '') + ' Thank you!';
  },
};

// Some browsers load voices asynchronously; warm the list.
if (isTtsSupported()) {
  window.speechSynthesis.getVoices();
  window.speechSynthesis.onvoiceschanged = () => window.speechSynthesis.getVoices();
}
