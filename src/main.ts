import { TideglassGame } from './game';
import './ui/styles.css';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
const uiRoot = document.getElementById('ui-layer');
const wipeEl = document.getElementById('bubble-wipe');

if (canvas && uiRoot) {
  new TideglassGame(canvas, uiRoot, wipeEl);
}

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
