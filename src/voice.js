// Push-to-talk met de ingebouwde spraakherkenning van de browser (Web Speech API).
// Gratis en zonder API-sleutel; werkt in Chrome, Edge en Safari (niet in Firefox).

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

export const voiceSupported = Boolean(Recognition);

export class PushToTalk {
  constructor({ onStart, onInterim, onResult, onError }) {
    this.handlers = { onStart, onInterim, onResult, onError };
    this.listening = false;
    this.rec = null;
  }

  start() {
    if (!Recognition || this.listening) return;
    const rec = new Recognition();
    rec.lang = 'nl-NL';
    rec.continuous = true;
    rec.interimResults = true;

    let finalText = '';
    let interimText = '';

    rec.onresult = (e) => {
      interimText = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += `${r[0].transcript} `;
        else interimText += r[0].transcript;
      }
      this.handlers.onInterim?.((finalText + interimText).trim());
    };

    rec.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      const messages = {
        'not-allowed': 'Geen toegang tot de microfoon. Sta die toe in je browser.',
        'service-not-allowed': 'Spraakherkenning is geblokkeerd in deze browser.',
        'audio-capture': 'Geen microfoon gevonden.',
        network: 'Spraakherkenning heeft internet nodig.',
      };
      this.handlers.onError?.(messages[e.error] || `Spraakfout: ${e.error}`);
    };

    // Na loslaten komt de laatste tekst pas binnen; daarom verwerken we hem in onend.
    rec.onend = () => {
      this.listening = false;
      this.rec = null;
      this.handlers.onResult?.((finalText + interimText).trim());
    };

    try {
      rec.start();
    } catch {
      return;
    }
    this.rec = rec;
    this.listening = true;
    this.handlers.onStart?.();
  }

  stop() {
    if (this.rec) this.rec.stop();
  }
}
