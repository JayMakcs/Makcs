// Startpagina van een module (Iron Tools, Afterdark Interiors). Nog in te richten: alleen een begroeting.
import { setupPage } from './layout.js';

const me = await setupPage();
const hour = new Date().getHours();
const part = hour < 12 ? 'Goedemorgen' : hour < 18 ? 'Goedemiddag' : 'Goedenavond';
document.getElementById('mod-hello').textContent = `${part}, ${String(me.name || '').split(/\s+/)[0]}.`;
