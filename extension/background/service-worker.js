const API_BASE = 'http://localhost:8000';
const CACHE_TTL = 60 * 60 * 1000; // 1 hour

const scoreCache = new Map();

async function getExtensionId() {
  const data = await chrome.storage.local.get('ujs_extension_id');
  if (data.ujs_extension_id) return data.ujs_extension_id;

  const id = 'ext_' + crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  await chrome.storage.local.set({ ujs_extension_id: id });
  return id;
}

function getCacheKey(jobData) {
  return jobData.url || JSON.stringify(jobData).slice(0, 200);
}

async function scoreJob(jobData) {
  const cacheKey = getCacheKey(jobData);
  const cached = scoreCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return cached.data;
  }

  const extensionId = await getExtensionId();

  const response = await fetch(`${API_BASE}/api/score`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Extension-Id': extensionId,
    },
    body: JSON.stringify(jobData),
  });

  if (response.status === 429) {
    return { error: 'rate_limit', message: 'Daily limit reached' };
  }

  if (!response.ok) {
    throw new Error(`API error: ${response.status}`);
  }

  const data = await response.json();
  scoreCache.set(cacheKey, { data, timestamp: Date.now() });

  const usage = await chrome.storage.local.get('ujs_daily_usage');
  const today = new Date().toISOString().split('T')[0];
  const count = (usage.ujs_daily_usage?.date === today)
    ? usage.ujs_daily_usage.count + 1
    : 1;
  await chrome.storage.local.set({
    ujs_daily_usage: { date: today, count },
  });

  return data;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'SCORE_JOB') {
    scoreJob(message.payload)
      .then(sendResponse)
      .catch(err => sendResponse({ error: err.message }));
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
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.set({ ujs_enabled: true });
});
