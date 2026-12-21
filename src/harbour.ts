import type { SaveState } from './types';
import { TANK_MAP } from './data/tanks';
import { advanceStory, debris, goals, growth, harbour, HOUR, legacyAction, metric, palettes, relics, storyReady, tales, targets, tend, tracks } from './data/harbour';
import { renderCompetitions } from './competitions';
import { getTideStageSummary } from './tides';
import './harbour.css';

export function openHarbour(save: SaveState, changed: () => void) {
  if (document.querySelector('dialog.reef-harbour')) return;
  const state = harbour(save);
  const modal = document.createElement('dialog');
  modal.className = 'reef-harbour';
  modal.setAttribute('aria-label','Harbour');
  modal.innerHTML = '<header><h2>Harbour</h2><button type="button">Close</button></header><nav aria-label="Harbour sections"></nav><div class="harbour-body"></div>';
  const body = modal.querySelector<HTMLElement>('.harbour-body')!;
  const nav = modal.querySelector('nav')!;
  const close = modal.querySelector('button')!;
  close.onclick = () => modal.close();
  modal.onclose = () => modal.remove();
  modal.onkeydown = e => e.stopPropagation();
  document.body.appendChild(modal);
  let current = 0;
  function add(parent: HTMLElement, tag: string, text: string) {
    const el = document.createElement(tag);
    el.textContent = text;
    parent.appendChild(el);
    return el;
  }
  function button(parent: HTMLElement, label: string, run: () => void, disabled = false) {
    const b = add(parent,'button',label) as HTMLButtonElement;
    b.disabled = disabled;
    b.onclick = run;
    return b;
  }
  function action(parent: HTMLElement,label: string,run: () => void,disabled = false) {
    button(parent,label,() => { run(); changed(); render(); },disabled);
  }
  function panel(title: string, text: string) {
    const card = add(body,'article','');
    add(card,'h3',title);
    add(card,'p',text);
    return card;
  }
  function render() {
    const scroll = body.scrollTop;
    body.replaceChildren();
    Array.from(nav.children).forEach((el,i) => el.setAttribute('aria-pressed',String(i === current)));
    const now = Date.now();
    if (current === 0) {
      const active = save.activeTankId;
      const garden = state.gardens[active];
      const stage = garden ? growth(garden,now) : 0;
      const dirt = garden ? debris(garden,now) : 0;
      const card = panel(TANK_MAP[active].name, garden ?
        (stage === 1 ? 'Flowering' : stage >= 0.5 ? 'Leafy' : 'Sprouting') + ' · ' + Math.floor(stage*100) + '% grown · ' + dirt + ' debris' :
        'Plant a free cutting in this wing. It flowers in four hours, even while you are away.');
      if (garden) {
        const meter = add(card,'progress','') as HTMLProgressElement;
        meter.value = stage;
        meter.setAttribute('aria-label','Plant growth');
        add(card,'p',dirt ? 'Sweep now to restore clarity.' : 'Next sweep in ' + Math.max(1,Math.ceil((garden.tended + HOUR/2 - now)/60000)) + ' min.');
      }
      action(card,!garden ? 'Plant cutting' : 'Sweep garden',() => tend(save),!!garden && !dirt);
      const care = panel('Clarity · ' + Math.round(save.waterQuality) + '%',
        'Water clouds over time. Sweep every 30 minutes for +5 clarity, or +10 with a fed cleaner or active Cleaner Shrimp. Keep one fish at 50 hunger or higher and clarity at 80% to gain 15 minutes of growth per sweep, up to one hour.');
      for (const id of save.unlockedTanks) {
        const g = state.gardens[id];
        add(care,'p',TANK_MAP[id].name + ' · ' + (g ? Math.floor(growth(g,now)*100) + '% grown' : 'Empty bed'));
      }
      const colours = panel('Blossom colours','Complete a journal story to unlock its colour across your gardens.');
      palettes.forEach((name,i) => {
        if (!i || state.stories[i-1] === 3) action(colours,name,() => { state.palette = i; },state.palette === i);
      });
    } else if (current === 1) {
      const tide = panel('Pier log', getTideStageSummary(now));
      action(tide,state.observed ? 'Observation saved' : 'Log the tide',() => { state.observed = true; },state.observed);
      tales.forEach((story,i) => {
        const step = state.stories[i];
        const c = panel(story.name,story.title + ' · ' + step + '/3 · ' + palettes[i+1] + ' blossoms');
        for (const [,text] of story.steps.slice(0,step)) add(c,'blockquote',text);
        if (step < 3) {
          add(c,'p',story.steps[step][0]);
          action(c,step === 2 ? 'Finish story' : 'Read next page',() => advanceStory(save,i),!storyReady(save,i));
        }
      });
    } else if (current === 2) {
      renderCompetitions(body,save,changed);
    } else {
      panel('Celestial legacy',save.anglerSkill < 525 ? 'Reach 525 skill to earn a crest.' :
        state.displayed < 0 ? 'Choose a challenge to earn your first crest. It appears on the sand. Switch tracks without losing progress.' :
        'Displayed crest · ' + tracks[state.displayed] + ' · ' + relics[state.displayed] + ' ×' + state.legacy[state.displayed].wins);
      tracks.forEach((name,i) => {
        const item = state.legacy[i];
        const done = item.start === null ? 0 : Math.min(targets[i],Math.max(0,metric(save,i)-item.start));
        const c = panel(name + ' · ' + item.wins + ' crests', goals[i] + ' · ' + done + '/' + targets[i] + ' · Earn ' + relics[i]);
        if (save.anglerSkill < 525) return;
        if (state.active !== i) action(c,item.start === null ? 'Begin challenge' : 'Resume',() => legacyAction(save,i,'start'));
        else {
          action(c,'Claim crest',() => legacyAction(save,i,'claim'),done < targets[i]);
          const cancel = button(c,'Abandon',() => {
            cancel.textContent = 'Clear this challenge only?';
            cancel.onclick = () => { legacyAction(save,i,'cancel'); changed(); render(); };
          });
        }
        if (item.wins) action(c,'Display crest',() => {state.displayed = i;},state.displayed === i);
      });
    }
    body.scrollTop = scroll;
    const journal = nav.children[1];
    journal.textContent = tales.some((_,i) => storyReady(save,i)) ? 'Journal +' : 'Journal';
  }
  ['Garden','Journal','Games','Legacy'].forEach((name,i) => button(nav,name,() => {
    if (i === current) return;
    current = i; render(); body.scrollTop = 0;
  }));
  render();
  modal.showModal();
  const timer = window.setInterval(() => {
    if (!modal.isConnected) window.clearInterval(timer);
    else if (current === 0 && !body.contains(document.activeElement)) render();
  },15000);
  modal.addEventListener('close',() => window.clearInterval(timer),{ once:true });
}
