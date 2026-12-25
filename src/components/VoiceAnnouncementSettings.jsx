import React, { useEffect, useState } from 'react';
import { getTtsSettings, saveTtsSettings, getVoices, isTtsSupported, speak, phrases } from '../utils/tts';

const Toggle = ({ on, onClick }) => (
  <button type="button" onClick={onClick}
    className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${on ? 'bg-cyan-600' : 'bg-gray-200'}`}>
    <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${on ? 'translate-x-6' : 'translate-x-1'}`} />
  </button>
);

export default function VoiceAnnouncementSettings() {
  const [s, setS] = useState(getTtsSettings);
  const [voices, setVoices] = useState(getVoices());

  useEffect(() => {
    if (!isTtsSupported()) return;
    const load = () => setVoices(getVoices());
    load();
    window.speechSynthesis.addEventListener('voiceschanged', load);
    return () => window.speechSynthesis.removeEventListener('voiceschanged', load);
  }, []);

  const update = (patch) => {
    const next = { ...s, ...patch };
    setS(next);
    saveTtsSettings(next);
  };

  const prefix = s.lang === 'fil' ? 'fil' : 'en';
  const filtered = voices.filter(v => v.lang.toLowerCase().startsWith(prefix));

  const row = (label, desc, key) => (
    <div className="flex items-center justify-between p-3 border border-gray-100 rounded-lg">
      <div>
        <p className="text-sm font-medium text-gray-700">{label}</p>
        <p className="text-xs text-gray-400">{desc}</p>
      </div>
      <Toggle on={!!s[key]} onClick={() => update({ [key]: !s[key] })} />
    </div>
  );

  return (
    <div className="bg-white rounded-xl shadow-sm p-6 space-y-4">
      <div>
        <h3 className="font-semibold text-gray-800 text-base">Voice Announcements</h3>
        <p className="text-xs text-gray-400">Saved on this device only. Best quality on Microsoft Edge (Natural voices).</p>
      </div>
      {!isTtsSupported() ? (
        <p className="text-sm text-red-500">This browser does not support text-to-speech.</p>
      ) : (
        <div className="space-y-3">
          {row('Enable Voice Announcements', 'Speak alerts out loud on this device.', 'enabled')}
          {s.enabled && (
            <>
              {row('Kitchen: New Orders', 'Announce new orders on the Kitchen Display.', 'kitchen')}
              {row('Cashier: Order Ready', 'Announce when the kitchen marks an order ready.', 'ready')}
              {row('Cashier: Payment & Change', 'Read the total and change after payment.', 'checkout')}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <label className="text-xs text-gray-600">Language
                  <select value={s.lang} onChange={e => update({ lang: e.target.value, voiceName: '' })}
                    className="mt-1 w-full border border-gray-200 rounded-lg px-2 py-2 text-sm">
                    <option value="en">English</option>
                    <option value="fil">Filipino</option>
                  </select>
                </label>
                <label className="text-xs text-gray-600">Voice
                  <select value={s.voiceName} onChange={e => update({ voiceName: e.target.value })}
                    className="mt-1 w-full border border-gray-200 rounded-lg px-2 py-2 text-sm">
                    <option value="">Auto (best available)</option>
                    {filtered.map(v => <option key={v.name} value={v.name}>{v.name}</option>)}
                  </select>
                </label>
                <label className="text-xs text-gray-600">Speed: {Number(s.rate).toFixed(1)}x
                  <input type="range" min="0.6" max="1.6" step="0.1" value={s.rate}
                    onChange={e => update({ rate: Number(e.target.value) })} className="mt-3 w-full" />
                </label>
              </div>
              {s.lang === 'fil' && filtered.length === 0 && (
                <p className="text-xs text-amber-600">No Filipino voice found in this browser. Use Microsoft Edge for fil-PH voices.</p>
              )}
              <button type="button" onClick={() => speak(phrases.orderReady('25', 'Juan'), null, true)}
                className="border border-cyan-600 text-cyan-700 px-4 py-2 rounded-lg text-sm hover:bg-cyan-50">
                ▶ Test Voice
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
