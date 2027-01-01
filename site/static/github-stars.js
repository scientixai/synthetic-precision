/* Live star count for the header link. Until a valid count arrives, and whenever
   GitHub cannot be reached, the link reads "GitHub" with no number. */
(function () {
  var links = document.querySelectorAll('[data-github-link]');
  if (!links.length) return;
  var key = 'synthetic-precision-github-stars';
  var hour = 60 * 60 * 1000;
  var now = Date.now();
  var valid = function (n) { return Number.isSafeInteger(n) && n >= 0; };

  function render(n) {
    if (!valid(n)) return;
    var shown = new Intl.NumberFormat('en-US', {
      notation: n >= 10000 ? 'compact' : 'standard',
      maximumFractionDigits: 1
    }).format(n);
    var words = n === 1 ? ' star' : ' stars';
    links.forEach(function (link) {
      var badge = link.querySelector('[data-github-stars]');
      if (!badge) return;
      badge.textContent = shown + words;
      badge.hidden = false;
      link.setAttribute('aria-label', 'Synthetic Precision on GitHub, ' + n.toLocaleString('en-US') + words);
    });
  }

  function save(stars, ttl) {
    try { localStorage.setItem(key, JSON.stringify({ stars: stars, expires: Date.now() + ttl })); } catch (e) {}
  }

  try {
    var cached = JSON.parse(localStorage.getItem(key) || 'null');
    if (cached && typeof cached.expires === 'number' && cached.expires > now && cached.expires <= now + hour) {
      if (valid(cached.stars)) { render(cached.stars); return; }
      if (cached.stars === null) return;
    }
  } catch (e) {}

  var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  var timer = controller ? setTimeout(function () { controller.abort(); }, 8000) : null;

  function failed() { save(null, 5 * 60 * 1000); }

  try {
    var options = { credentials: 'omit' };
    if (controller) options.signal = controller.signal;
    fetch('https://api.github.com/repos/scientixai/synthetic-precision', options)
      .then(function (response) {
        if (!response.ok) throw new Error('GitHub request failed');
        return response.json();
      })
      .then(function (data) {
        if (!data || !valid(data.stargazers_count)) throw new Error('Invalid star count');
        render(data.stargazers_count);
        save(data.stargazers_count, hour);
      })
      .catch(failed)
      .then(function () { if (timer) clearTimeout(timer); });
  } catch (e) {
    if (timer) clearTimeout(timer);
    failed();
  }
})();
