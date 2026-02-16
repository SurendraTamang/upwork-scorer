const API_BASE = 'http://localhost:8000';
const CACHE_TTL = 60 * 60 * 1000;

const scoreCache = new Map();

console.log('[Upwork Scorer SW] Service worker started');

async function getExtensionId() {
  try {
    const data = await chrome.storage.local.get('ujs_extension_id');
    if (data.ujs_extension_id) return data.ujs_extension_id;

    const id = 'ext_' + crypto.randomUUID().replace(/-/g, '').slice(0, 16);
    await chrome.storage.local.set({ ujs_extension_id: id });
    return id;
  } catch (err) {
    console.error('[Upwork Scorer SW] getExtensionId error:', err);
    return 'ext_fallback';
  }
}

function getCacheKey(jobData) {
  return jobData.url || JSON.stringify(jobData).slice(0, 200);
}

async function scoreJob(jobData) {
  const cacheKey = getCacheKey(jobData);
  const cached = scoreCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    console.log('[Upwork Scorer SW] Cache hit:', cacheKey);
    return cached.data;
  }

  const extensionId = await getExtensionId();

  console.log('[Upwork Scorer SW] Fetching score from API...');
  let response;
  try {
    response = await fetch(`${API_BASE}/api/score`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Extension-Id': extensionId,
      },
      body: JSON.stringify(jobData),
    });
  } catch (err) {
    console.error('[Upwork Scorer SW] Fetch failed:', err.message);
    return { error: 'network', message: 'Cannot reach scoring server. Is it running?' };
  }

  if (response.status === 429) {
    return { error: 'rate_limit', message: 'Daily limit reached' };
  }

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    console.error('[Upwork Scorer SW] API error:', response.status, text);
    return { error: 'api_error', message: `API error: ${response.status}` };
  }

  const data = await response.json();
  scoreCache.set(cacheKey, { data, timestamp: Date.now() });

  try {
    const usage = await chrome.storage.local.get('ujs_daily_usage');
    const today = new Date().toISOString().split('T')[0];
    const count = (usage.ujs_daily_usage?.date === today)
      ? usage.ujs_daily_usage.count + 1
      : 1;
    await chrome.storage.local.set({
      ujs_daily_usage: { date: today, count },
    });
  } catch (err) {
    console.error('[Upwork Scorer SW] Usage tracking error:', err);
  }

  return data;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  console.log('[Upwork Scorer SW] Message received:', message.type);

  if (message.type === 'SCORE_JOB') {
    scoreJob(message.payload)
      .then(result => {
        console.log('[Upwork Scorer SW] Score result:', result);
        sendResponse(result);
      })
      .catch(err => {
        console.error('[Upwork Scorer SW] Score error:', err);
        sendResponse({ error: err.message });
      });
    return true;
  }

  if (message.type === 'GET_USAGE') {
    chrome.storage.local.get('ujs_daily_usage', (data) => {
      const today = new Date().toISOString().split('T')[0];
      const usage = data.ujs_daily_usage;
      if (usage && usage.date === today) {
        sendResponse({ used: usage.count, limit: 5 });
      } else {
        sendResponse({ used: 0, limit: 5 });
      }
    });
    return true;
  }

  if (message.type === 'CLEAR_CACHE') {
    scoreCache.clear();
    console.log('[Upwork Scorer SW] Cache cleared');
    sendResponse({ success: true });
    return true;
  }

  return false;
});

chrome.runtime.onInstalled.addListener(() => {
  console.log('[Upwork Scorer SW] Extension installed');
  chrome.storage.local.set({ ujs_enabled: true });
});
