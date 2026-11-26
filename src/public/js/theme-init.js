// Apply theme before first paint (CSP-safe external script; stores theme preference only).
(function () {
  var KEY = 'bridge_theme_preference';
  var pref = 'dark';
  try {
    var saved = window.localStorage.getItem(KEY);
    if (saved === 'dark' || saved === 'light' || saved === 'system') pref = saved;
  } catch (_) {
    pref = 'dark';
  }
  var resolved = pref;
  if (pref === 'system') {
    resolved = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  document.documentElement.setAttribute('data-theme', resolved);
  document.documentElement.setAttribute('data-theme-pref', pref);
})();
