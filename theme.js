// Nile Signal theme bootstrap. Loaded in <head> before the stylesheets so
// the saved (or device) theme is applied before first paint — no flash.
// Choice persists in localStorage and is shared by every page.
(function () {
  var KEY = 'kargo_theme';
  var LEGACY_KEY = 'kargo-nile-theme'; // prototype preview key
  var root = document.documentElement;

  function saved() {
    try {
      var v = localStorage.getItem(KEY) || localStorage.getItem(LEGACY_KEY);
      return v === 'light' || v === 'dark' ? v : null;
    } catch (e) { return null; }
  }
  function device() {
    return window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark' : 'light';
  }
  function apply(theme, persist) {
    root.setAttribute('data-theme', theme);
    root.style.colorScheme = theme;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#0B1220' : '#F3F6F9');
    if (persist) {
      try { localStorage.setItem(KEY, theme); } catch (e) {}
    }
    refreshButtons();
    try {
      document.dispatchEvent(new CustomEvent('kargo-theme-change', { detail: { theme: theme } }));
    } catch (e) {}
  }
  function current() {
    return root.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  }
  function token(name) {
    return getComputedStyle(root).getPropertyValue('--' + name).trim();
  }
  function labels() {
    var ar = (root.lang || 'ar') !== 'en';
    var dark = current() === 'dark';
    return {
      text: dark ? (ar ? 'لايت' : 'Light') : (ar ? 'دارك' : 'Dark'),
      icon: dark ? 'fa-sun' : 'fa-moon',
      aria: ar
        ? (dark ? 'التبديل للوضع الفاتح' : 'التبديل للوضع الداكن')
        : (dark ? 'Switch to light mode' : 'Switch to dark mode')
    };
  }
  function refreshButtons() {
    var l = labels();
    document.querySelectorAll('.theme-toggle').forEach(function (b) {
      b.setAttribute('aria-label', l.aria);
      b.setAttribute('aria-pressed', current() === 'dark' ? 'true' : 'false');
      b.title = l.aria;
      var icon = b.querySelector('i');
      if (icon) icon.className = 'fa-solid ' + l.icon;
      var text = b.querySelector('.theme-toggle-text');
      if (text) text.textContent = l.text;
    });
  }
  function makeButton() {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn theme-toggle';
    b.innerHTML = '<i class="fa-solid fa-moon" aria-hidden="true"></i>' +
      '<span class="theme-toggle-text"></span>';
    b.addEventListener('click', function () {
      apply(current() === 'dark' ? 'light' : 'dark', true);
    });
    return b;
  }
  function mount() {
    // Explicit slots first; dashboards get theirs from the shared shell.
    document.querySelectorAll('[data-theme-toggle]').forEach(function (slot) {
      if (!slot.querySelector('.theme-toggle')) slot.appendChild(makeButton());
    });
    refreshButtons();
  }

  apply(saved() || device(), false);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount);
  } else {
    mount();
  }
  // Follow the device only until the user makes an explicit choice.
  if (window.matchMedia) {
    var mq = matchMedia('(prefers-color-scheme: dark)');
    var onDevice = function () { if (!saved()) apply(device(), false); };
    if (mq.addEventListener) mq.addEventListener('change', onDevice);
    else if (mq.addListener) mq.addListener(onDevice);
  }
  // Keep open tabs/pages in sync.
  window.addEventListener('storage', function (e) {
    if ((e.key === KEY || e.key === LEGACY_KEY) &&
        (e.newValue === 'light' || e.newValue === 'dark')) {
      apply(e.newValue, false);
    }
  });
  // Theme button wording follows the UI language toggle.
  if (window.MutationObserver) {
    new MutationObserver(refreshButtons)
      .observe(root, { attributes: true, attributeFilter: ['lang'] });
  }

  window.KARGO_THEME = {
    get: current,
    set: function (theme) { apply(theme === 'dark' ? 'dark' : 'light', true); },
    toggle: function () { apply(current() === 'dark' ? 'light' : 'dark', true); },
    token: token,
    refresh: refreshButtons,
    mount: mount
  };
})();
