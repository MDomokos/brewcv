// Runs before the first paint, as a plain script in the head (not deferred, not a module): puts html[data-drink] and
// html[data-theme] on the page so it never flashes the wrong drink. The same two settings are read and written by
// src/ui/drink.js once the app is up; checks/drink-check.mjs keeps the two in step.
//   rb-drink  tea (the default) | coffee
//   rb-theme  system (the default) | light | dark; data-theme is always the resolved light or dark
// It also puts html[data-boot]: which screen the first-paint skeleton in index.html draws, intro | app | library | career. shell.js writes rb-boot
// (intro, or where a load with no address lands: app, library, or closed), and the address wins as boot() lets it.
(function () {
  var root = document.documentElement, drink = 'tea', pref = 'system';
  try {
    var d = localStorage.getItem('rb-drink'); if (d === 'tea' || d === 'coffee') drink = d;
    var t = localStorage.getItem('rb-theme'); if (t === 'light' || t === 'dark' || t === 'system') pref = t;
  } catch (e) { /* blocked storage: tea, following the system */ }
  var dark = pref === 'dark' || (pref === 'system' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  root.setAttribute('data-drink', drink);
  root.setAttribute('data-theme', dark ? 'dark' : 'light');
  var boot = 'intro', h = location.hash;
  try { var b = localStorage.getItem('rb-boot'); if (b === 'app' || b === 'library' || b === 'closed') boot = b; } catch (e) { /* the start screen */ }
  if (boot !== 'intro'){
    if (h === '#record') boot = 'career';
    else if (h === '#resumes' || h === '#compare' || boot === 'closed') boot = 'library';
    else if (h === '#resume') boot = 'app';
  }
  root.setAttribute('data-boot', boot);
})();
