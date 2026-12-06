import type { Property } from './types';
import { OBJECT_TEMPLATES } from './templates';

// Guest viewer: one self-contained HTML page (360 tour + object pins + question search).
// Used by the guest app (WebView) and by the host editor's "Preview" (iframe).

export const PSV_VERSION = '5.15.1';
export const THREE_VERSION = '0.185.1';

const CDN = 'https://cdn.jsdelivr.net/npm';

// Make JSON safe to put inside a <script> tag.
function jsonForScript(value: unknown): string {
  const bs = String.fromCharCode(92); // backslash
  return JSON.stringify(value)
    .split('<').join(bs + 'u003c')
    .split(String.fromCharCode(0x2028)).join(bs + 'u2028')
    .split(String.fromCharCode(0x2029)).join(bs + 'u2029');
}

export interface ViewerOptions {
  /** Show a ✕ button that posts {type:'close'} to the React Native app. */
  closeButton?: boolean;
}

export function buildViewerHtml(property: Property, options: ViewerOptions = {}): string {
  const icons: Record<string, string> = {};
  for (const [type, t] of Object.entries(OBJECT_TEMPLATES)) icons[type] = t.icon;

  const importMap = {
    imports: {
      three: `${CDN}/three@${THREE_VERSION}/build/three.module.js`,
      '@photo-sphere-viewer/core': `${CDN}/@photo-sphere-viewer/core@${PSV_VERSION}/index.module.js`,
      '@photo-sphere-viewer/markers-plugin': `${CDN}/@photo-sphere-viewer/markers-plugin@${PSV_VERSION}/index.module.js`,
    },
  };

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover">
<title>Tour</title>
<link rel="stylesheet" href="${CDN}/@photo-sphere-viewer/core@${PSV_VERSION}/index.min.css">
<link rel="stylesheet" href="${CDN}/@photo-sphere-viewer/markers-plugin@${PSV_VERSION}/index.min.css">
<style>${VIEWER_CSS}</style>
<script type="importmap">${JSON.stringify(importMap)}</script>
</head>
<body>
<div id="viewer"></div>

<div id="top">
  <div id="title-row"><div id="title"></div>${options.closeButton ? '<button id="close" aria-label="Close">✕</button>' : ''}</div>
  <div id="search-wrap">
    <input id="search" type="search" placeholder="Ask a question… e.g. wifi, remote, trash" autocomplete="off">
    <ul id="results" hidden></ul>
  </div>
</div>

<div id="toast" hidden></div>

<div id="bar">
  <button id="prev" aria-label="Previous place">◀</button>
  <button id="place" aria-label="All places"><span id="place-name"></span><small>Places ▾</small></button>
  <button id="next" aria-label="Next place">▶</button>
  <button id="wayin" hidden>🧭 Way in</button>
</div>

<div id="routebar" hidden>
  <div id="route-info"></div>
  <div class="row">
    <button id="route-prev">◀ Back</button>
    <button id="route-next">Next ▶</button>
    <button id="route-exit">✕</button>
  </div>
</div>

<div id="sheet" hidden>
  <button id="sheet-close" aria-label="Close">✕</button>
  <div id="sheet-body"></div>
</div>

<script id="tc-data" type="application/json">${jsonForScript(property)}</script>
<script id="tc-icons" type="application/json">${jsonForScript(icons)}</script>
<script type="module">${VIEWER_JS}</script>
</body>
</html>`;
}

const VIEWER_CSS = String.raw`
* { box-sizing: border-box; }
[hidden] { display: none !important; }
html, body { margin: 0; height: 100%; overflow: hidden; background: #111; font-family: -apple-system, system-ui, "Segoe UI", Roboto, sans-serif; color: #fff; -webkit-tap-highlight-color: transparent; }
button { font: inherit; color: inherit; cursor: pointer; }
#viewer { position: fixed; inset: 0; }
.empty { padding: 40px; text-align: center; color: #aaa; }

#top { position: fixed; top: 0; left: 0; right: 0; padding: calc(env(safe-area-inset-top) + 10px) 12px 10px; background: linear-gradient(rgba(0,0,0,.7), rgba(0,0,0,0)); z-index: 100; }
#title-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
#title { font-weight: 600; font-size: 15px; text-shadow: 0 1px 3px #000; }
#close { background: rgba(0,0,0,.45); border: 1px solid rgba(255,255,255,.3); border-radius: 50%; width: 32px; height: 32px; flex: 0 0 auto; }
#search-wrap { position: relative; }
#search { width: 100%; padding: 12px 14px; border-radius: 12px; border: none; font-size: 16px; background: rgba(255,255,255,.95); color: #111; outline: none; }
#results { position: absolute; left: 0; right: 0; top: calc(100% + 6px); margin: 0; padding: 4px; list-style: none; background: #fff; color: #111; border-radius: 12px; max-height: 55vh; overflow-y: auto; box-shadow: 0 8px 24px rgba(0,0,0,.4); }
#results li { padding: 10px; border-radius: 8px; display: flex; gap: 10px; align-items: flex-start; cursor: pointer; }
#results li:hover, #results li:active { background: #eef3ff; }
#results li .ic { font-size: 20px; line-height: 1.2; }
#results li small { display: block; color: #667; margin-top: 2px; }
#results li.none { color: #667; cursor: default; }

#toast { position: fixed; left: 12px; right: 12px; top: calc(env(safe-area-inset-top) + 110px); background: rgba(0,0,0,.75); padding: 12px 14px; border-radius: 12px; font-size: 14px; z-index: 90; }

#bar, #routebar { position: fixed; left: 0; right: 0; bottom: 0; padding: 10px 12px calc(env(safe-area-inset-bottom) + 12px); background: linear-gradient(rgba(0,0,0,0), rgba(0,0,0,.75)); z-index: 100; }
#bar { display: flex; gap: 8px; align-items: stretch; }
#bar button, #routebar button { background: rgba(255,255,255,.15); border: 1px solid rgba(255,255,255,.25); border-radius: 12px; padding: 10px 14px; backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); }
#place { flex: 1; display: flex; flex-direction: column; align-items: center; min-width: 0; }
#place span { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
#place small { opacity: .7; font-size: 11px; }
#wayin { white-space: nowrap; }
#route-info { font-size: 14px; margin-bottom: 8px; text-shadow: 0 1px 3px #000; }
#routebar .row { display: flex; gap: 8px; }
#routebar .row button { flex: 1; }
#routebar .row #route-exit { flex: 0 0 auto; }

#sheet { position: fixed; left: 0; right: 0; bottom: 0; max-height: 50vh; overflow-y: auto; background: #fff; color: #111; border-radius: 18px 18px 0 0; padding: 18px 16px calc(env(safe-area-inset-bottom) + 18px); z-index: 200; box-shadow: 0 -8px 30px rgba(0,0,0,.4); }
#sheet-close { position: absolute; right: 10px; top: 10px; background: #eee; border: none; border-radius: 50%; width: 32px; height: 32px; color: #333; }
#sheet h2 { margin: 0 40px 2px 0; font-size: 19px; }
#sheet .sub { color: #667; font-size: 13px; margin-bottom: 12px; }
#sheet details { border: 1px solid #e3e6ee; border-radius: 10px; margin-bottom: 8px; }
#sheet details[open] { border-color: #8aa6ff; background: #f5f8ff; }
#sheet summary { padding: 12px; font-weight: 600; cursor: pointer; list-style: none; }
#sheet summary::-webkit-details-marker { display: none; }
#sheet summary::before { content: "❓ "; }
#sheet .answer { padding: 0 12px 12px; white-space: pre-line; line-height: 1.45; }
#sheet .places button { display: block; width: 100%; text-align: left; padding: 12px; margin-bottom: 6px; border: 1px solid #e3e6ee; border-radius: 10px; background: #fff; color: #111; }
#sheet .places button.cur { border-color: #3b6cff; background: #f0f4ff; }
#sheet .places small { color: #667; }

.tc-link { display: flex; flex-direction: column; align-items: center; cursor: pointer; }
.tc-arrow { width: 54px; height: 54px; border-radius: 50%; background: rgba(255,255,255,.9); color: #1a4dff; font-size: 30px; display: flex; align-items: center; justify-content: center; transform: rotate(-90deg); box-shadow: 0 2px 10px rgba(0,0,0,.5); }
.tc-link-label { margin-top: 6px; background: rgba(0,0,0,.65); padding: 3px 8px; border-radius: 8px; font-size: 13px; white-space: nowrap; }
.tc-pin { width: 44px; height: 44px; border-radius: 50%; background: #fff; border: 3px solid #ff7a1a; display: flex; align-items: center; justify-content: center; font-size: 22px; box-shadow: 0 2px 10px rgba(0,0,0,.5); cursor: pointer; }
.tc-pulse .tc-pin, .tc-pulse .tc-arrow { animation: tc-pulse 1s ease-in-out infinite; }
@keyframes tc-pulse { 0%,100% { box-shadow: 0 0 0 0 rgba(255,122,26,.9); } 50% { box-shadow: 0 0 0 18px rgba(255,122,26,0); } }
`;

// Plain JS (no backticks or dollar-brace inside: it lives in a template string).
const VIEWER_JS = String.raw`
import { Viewer } from '@photo-sphere-viewer/core';
import { MarkersPlugin } from '@photo-sphere-viewer/markers-plugin';

const P = JSON.parse(document.getElementById('tc-data').textContent);
const ICONS = JSON.parse(document.getElementById('tc-icons').textContent);
const $ = function (id) { return document.getElementById(id); };
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ESC[c]; }); };
const norm = function (s) { return String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u0111/g, 'd').replace(/[^a-z0-9\s]/g, ''); };
const sceneById = function (id) { return P.scenes.find(function (s) { return s.id === id; }); };
const icon = function (type) { return ICONS[type] || '📍'; };
const send = function (msg) {
  if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(msg));
  else if (window.parent !== window) window.parent.postMessage(msg, '*');
};

document.title = P.name || 'Tour';
if ($('close')) $('close').onclick = function () { send({ type: 'close' }); };
$('title').textContent = P.name || '';

if (!P.scenes || !P.scenes.length) {
  $('viewer').innerHTML = '<p class="empty">This place has no 360° photos yet.</p>';
  $('bar').hidden = true;
} else {
  start();
}

function start() {
  // hotspot id -> { h, s }
  const HS = {};
  // searchable questions
  const INDEX = [];
  P.scenes.forEach(function (s) {
    s.hotspots.forEach(function (h) {
      HS[h.id] = { h: h, s: s };
      h.faqs.forEach(function (f) {
        INDEX.push({ f: f, h: h, s: s, text: norm(f.question + ' ' + h.name + ' ' + s.name + ' ' + f.answer) });
      });
    });
  });

  let current = P.scenes[0];
  let route = null; // { r, step }
  const pulses = {};

  const viewer = new Viewer({
    container: $('viewer'),
    panorama: current.image,
    defaultYaw: current.startYaw,
    defaultPitch: current.startPitch,
    navbar: false,
    loadingTxt: 'Loading…',
    plugins: [[MarkersPlugin, {}]],
  });
  const markers = viewer.getPlugin(MarkersPlugin);

  viewer.addEventListener('ready', function () {
    markers.setMarkers(markersFor(current));
    updateBar();
    send({ type: 'ready' });
  }, { once: true });

  function markersFor(scene) {
    const list = [];
    scene.links.forEach(function (l) {
      const t = sceneById(l.to);
      if (!t) return;
      list.push({
        id: 'link:' + l.id,
        position: { yaw: l.yaw, pitch: l.pitch },
        html: '<div class="tc-link"><div class="tc-arrow">➜</div><div class="tc-link-label">' + esc(t.name) + '</div></div>',
        anchor: 'center center',
        data: { kind: 'link', to: l.to },
      });
    });
    scene.hotspots.forEach(function (h) {
      list.push({
        id: 'hs:' + h.id,
        position: { yaw: h.yaw, pitch: h.pitch },
        html: '<div class="tc-pin">' + icon(h.type) + '</div>',
        anchor: 'center center',
        tooltip: { content: esc(h.name), position: 'top center' },
        data: { kind: 'hotspot', id: h.id },
      });
    });
    return list;
  }

  function pulse(markerId) {
    clearTimeout(pulses[markerId]);
    try { markers.updateMarker({ id: markerId, className: 'tc-pulse' }); } catch (e) { return; }
    pulses[markerId] = setTimeout(function () {
      try { markers.updateMarker({ id: markerId, className: '' }); } catch (e) { /* scene changed */ }
    }, 5000);
  }

  async function goToScene(id, position) {
    const s = sceneById(id);
    if (!s) return;
    if (s === current) {
      if (position) await viewer.animate({ yaw: position.yaw, pitch: position.pitch, speed: '4rpm' });
      return;
    }
    current = s;
    updateBar();
    markers.clearMarkers();
    try {
      await viewer.setPanorama(s.image, {
        position: position || { yaw: s.startYaw, pitch: s.startPitch },
        transition: { speed: 900, rotation: false },
      });
    } catch (e) { /* replaced by a newer navigation */ }
    if (current === s) markers.setMarkers(markersFor(s));
  }

  markers.addEventListener('select-marker', function (e) {
    const d = e.marker.data || {};
    if (d.kind === 'link') {
      closeSheet();
      if (route) exitRoute();
      goToScene(d.to);
    } else if (d.kind === 'hotspot') {
      openHotspot(d.id, null);
    }
  });

  // ---------- bottom bar ----------
  function sceneIndex() { return P.scenes.indexOf(current); }
  function updateBar() {
    $('place-name').textContent = current.name;
    $('prev').disabled = sceneIndex() <= 0;
    $('next').disabled = sceneIndex() >= P.scenes.length - 1;
    $('prev').style.opacity = $('prev').disabled ? 0.35 : 1;
    $('next').style.opacity = $('next').disabled ? 0.35 : 1;
    if (route) renderRoute();
  }
  $('prev').onclick = function () { const i = sceneIndex(); if (i > 0) goToScene(P.scenes[i - 1].id); };
  $('next').onclick = function () { const i = sceneIndex(); if (i < P.scenes.length - 1) goToScene(P.scenes[i + 1].id); };
  $('place').onclick = openPlaces;

  // ---------- sheet ----------
  function openSheet(html) { $('sheet-body').innerHTML = html; $('sheet').hidden = false; $('results').hidden = true; }
  function closeSheet() { $('sheet').hidden = true; }
  $('sheet-close').onclick = closeSheet;

  function openHotspot(hid, faqId) {
    const e = HS[hid];
    if (!e) return;
    let html = '<h2>' + icon(e.h.type) + ' ' + esc(e.h.name) + '</h2><div class="sub">📍 ' + esc(e.s.name) + '</div>';
    if (!e.h.faqs.length) html += '<p class="sub">No questions yet for this item.</p>';
    e.h.faqs.forEach(function (f) {
      html += '<details' + (f.id === faqId ? ' open' : '') + '><summary>' + esc(f.question) + '</summary><div class="answer">' + esc(f.answer) + '</div></details>';
    });
    openSheet(html);
  }

  function openPlaces() {
    let html = '<h2>Places</h2><div class="sub">Tap to go there</div><div class="places">';
    P.scenes.forEach(function (s) {
      const items = s.hotspots.map(function (h) { return icon(h.type); }).join(' ');
      html += '<button data-scene="' + esc(s.id) + '"' + (s === current ? ' class="cur"' : '') + '>' + esc(s.name) + (items ? '<br><small>' + items + '</small>' : '') + '</button>';
    });
    openSheet(html + '</div>');
    $('sheet-body').querySelectorAll('[data-scene]').forEach(function (b) {
      b.onclick = function () { closeSheet(); if (route) exitRoute(); goToScene(b.getAttribute('data-scene')); };
    });
  }

  async function focusHotspot(hid, faqId) {
    const e = HS[hid];
    if (!e) return;
    if (route) exitRoute();
    // show the answer right away; the photo loads behind it
    openHotspot(hid, faqId);
    await goToScene(e.s.id, { yaw: e.h.yaw, pitch: e.h.pitch - 0.3 }); // object sits above the answer sheet
    pulse('hs:' + hid);
  }

  // ---------- search ----------
  const input = $('search');
  const results = $('results');
  function renderResults() {
    const tokens = norm(input.value).split(/\s+/).filter(Boolean);
    const found = INDEX.filter(function (it) { return tokens.every(function (t) { return it.text.indexOf(t) !== -1; }); }).slice(0, 40);
    if (!found.length) {
      results.innerHTML = '<li class="none">No matching question. Please message your host.</li>';
    } else {
      results.innerHTML = found.map(function (it, i) {
        return '<li data-i="' + i + '"><span class="ic">' + icon(it.h.type) + '</span><div>' + esc(it.f.question) + '<small>' + esc(it.h.name) + ' · ' + esc(it.s.name) + '</small></div></li>';
      }).join('');
      results.querySelectorAll('li[data-i]').forEach(function (li) {
        li.onclick = function () {
          const it = found[Number(li.getAttribute('data-i'))];
          results.hidden = true;
          input.blur();
          focusHotspot(it.h.id, it.f.id);
        };
      });
    }
    results.hidden = false;
  }
  input.addEventListener('focus', function () { closeSheet(); renderResults(); });
  input.addEventListener('input', renderResults);
  input.addEventListener('blur', function () { setTimeout(function () { results.hidden = true; }, 150); });
  results.addEventListener('mousedown', function (e) { e.preventDefault(); });

  // ---------- way in (routes) ----------
  const firstRoute = (P.routes || []).find(function (r) { return r.sceneIds.length > 0; });
  if (firstRoute) {
    $('wayin').hidden = false;
    $('wayin').onclick = function () { startRoute(firstRoute); };
  }
  function startRoute(r) { closeSheet(); route = { r: r, step: 0 }; $('bar').hidden = true; $('routebar').hidden = false; showStep(); }
  function exitRoute() { route = null; $('routebar').hidden = true; $('bar').hidden = false; }
  function renderRoute() {
    const n = route.r.sceneIds.length;
    const s = sceneById(route.r.sceneIds[route.step]);
    const last = route.step === n - 1;
    $('route-info').innerHTML = '🧭 <b>' + esc(route.r.name) + '</b><br>Step ' + (route.step + 1) + '/' + n + ': ' + esc(s ? s.name : '') + (last ? ' — you have arrived!' : '');
    $('route-prev').disabled = route.step === 0;
    $('route-prev').style.opacity = route.step === 0 ? 0.35 : 1;
    $('route-next').textContent = last ? 'Done ✓' : 'Next ▶';
  }
  async function showStep() {
    const ids = route.r.sceneIds;
    const s = sceneById(ids[route.step]);
    if (!s) return;
    // face the arrow that leads to the next step
    const nextId = ids[route.step + 1];
    const link = nextId ? s.links.find(function (l) { return l.to === nextId; }) : null;
    const pos = link ? { yaw: link.yaw, pitch: 0 } : null;
    if (s === current && !pos) await viewer.animate({ yaw: s.startYaw, pitch: s.startPitch, speed: '4rpm' });
    else await goToScene(s.id, pos);
    renderRoute();
    if (link) pulse('link:' + link.id);
  }
  $('route-prev').onclick = function () { if (route && route.step > 0) { route.step--; showStep(); } };
  $('route-next').onclick = function () {
    if (!route) return;
    if (route.step >= route.r.sceneIds.length - 1) { exitRoute(); return; }
    route.step++;
    showStep();
  };
  $('route-exit').onclick = exitRoute;

  // ---------- welcome ----------
  if (P.welcome) {
    $('toast').textContent = P.welcome;
    $('toast').hidden = false;
    setTimeout(function () { $('toast').hidden = true; }, 6000);
    $('toast').onclick = function () { $('toast').hidden = true; };
  }
}
`;
