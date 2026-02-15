document.addEventListener('DOMContentLoaded', () => {
  const usageBar = document.getElementById('usage-bar');
  const usageText = document.getElementById('usage-text');
  const enabledToggle = document.getElementById('enabled-toggle');
  const clearCache = document.getElementById('clear-cache');

  chrome.runtime.sendMessage({ type: 'GET_USAGE' }, (response) => {
    if (response) {
      const pct = (response.used / response.limit) * 100;
      usageBar.style.width = Math.min(pct, 100) + '%';
      if (pct >= 80) usageBar.style.background = '#f5a623';
      if (pct >= 100) usageBar.style.background = '#e34234';
      usageText.textContent = `${response.used}/${response.limit} scores used today`;
    }
  });

  chrome.storage.local.get('ujs_enabled', (data) => {
    enabledToggle.checked = data.ujs_enabled !== false;
  });

  enabledToggle.addEventListener('change', () => {
    chrome.storage.local.set({ ujs_enabled: enabledToggle.checked });
  });

  clearCache.addEventListener('click', (e) => {
    e.preventDefault();
    chrome.runtime.sendMessage({ type: 'CLEAR_CACHE' }, () => {
      clearCache.textContent = 'Cleared!';
      setTimeout(() => { clearCache.textContent = 'Clear cache'; }, 1500);
    });
  });
});
