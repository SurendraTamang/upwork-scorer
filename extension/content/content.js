(() => {
  const LOG_PREFIX = '[Upwork Scorer]';
  const log = (...args) => console.log(LOG_PREFIX, ...args);
  const warn = (...args) => console.warn(LOG_PREFIX, ...args);

  log('Content script loaded on', window.location.href);

  // --- Utility ---
  function q(selectorList, root = document) {
    for (const sel of selectorList) {
      try {
        const el = root.querySelector(sel);
        if (el) return el;
      } catch {}
    }
    return null;
  }

  function getText(el) {
    return el ? el.textContent.trim() : '';
  }

  // --- Data Extraction (works on both detail + feed) ---
  function extractJobData(scope = document) {
    const allText = scope.innerText || scope.textContent || '';
    const data = { url: window.location.href };

    // Title - broad selectors
    const titleEl = scope.querySelector('h1') ||
      scope.querySelector('h2 a') ||
      scope.querySelector('h3 a') ||
      scope.querySelector('[data-test="job-title"]') ||
      scope.querySelector('[data-test="job-tile-title-link"]');
    data.title = getText(titleEl);
    log('Title:', data.title);

    // Budget
    const budgetMatch = allText.match(/\$[\d,]+(?:\.\d+)?(?:\s*-\s*\$[\d,]+(?:\.\d+)?)?/);
    if (budgetMatch) data.budget = budgetMatch[0];

    if (/fixed.price/i.test(allText)) {
      data.budget_type = 'fixed';
    } else if (/hourly/i.test(allText)) {
      data.budget_type = 'hourly';
      const hourlyMatch = allText.match(/\$(\d+(?:\.\d+)?)\s*-\s*\$(\d+(?:\.\d+)?)/);
      if (hourlyMatch) {
        data.hourly_rate_min = parseFloat(hourlyMatch[1]);
        data.hourly_rate_max = parseFloat(hourlyMatch[2]);
      }
    }

    // Experience level
    if (/expert/i.test(allText)) data.experience_level = 'Expert';
    else if (/intermediate/i.test(allText)) data.experience_level = 'Intermediate';
    else if (/entry.level/i.test(allText)) data.experience_level = 'Entry Level';

    // Skills - try multiple selector patterns
    const skillEls = scope.querySelectorAll(
      '.up-skill-badge, [data-test="skill"], .air3-badge, .skill-badge, .up-badge, ' +
      '.at-badge, [class*="skill"], [class*="badge"]:not(.ujs-score-badge):not(.ujs-loading)'
    );
    const skills = [...skillEls]
      .map(el => el.textContent.trim())
      .filter(s => s && s.length < 50 && !/^\d+$/.test(s));
    // Dedupe
    data.skills = [...new Set(skills)];
    log('Skills found:', data.skills.length);

    // Client info - regex from page text
    data.client_info = extractClientInfo(allText, scope);
    data.proposal_info = extractProposalInfo(allText);

    log('Extracted data:', JSON.stringify(data, null, 2));
    return data;
  }

  function extractClientInfo(allText, scope) {
    const info = {};

    const spentMatch = allText.match(/\$([\d,.]+[KMB]?)\s*total\s*spent/i);
    if (spentMatch) info.totalSpent = '$' + spentMatch[1] + ' total spent';

    const hiresMatch = allText.match(/(\d+)\s*hires?(?:,\s*\d+\s*active)?/i);
    if (hiresMatch) info.hires = hiresMatch[0];

    const memberMatch = allText.match(/Member\s*since\s*([\w\s,\d]+?)(?:\n|$)/im);
    if (memberMatch) info.memberSince = 'Member since ' + memberMatch[1].trim();

    // Country
    const countryEl = scope.querySelector(
      '[data-test="client-country"], .client-location, [data-test="location"]'
    );
    if (countryEl) info.country = getText(countryEl);

    return Object.keys(info).length ? info : null;
  }

  function extractProposalInfo(allText) {
    const info = {};

    const proposalPatterns = [
      /Less than 5/i, /5 to 10/i, /10 to 15/i, /15 to 20/i,
      /20 to 50/i, /50\+/i, /More than 50/i,
    ];
    for (const p of proposalPatterns) {
      const m = allText.match(p);
      if (m) { info.proposals = m[0]; break; }
    }
    // Also try "X proposals" pattern
    if (!info.proposals) {
      const numMatch = allText.match(/(\d+)\s*proposals?/i);
      if (numMatch) info.proposals = numMatch[1];
    }

    const viewedMatch = allText.match(/(?:Last viewed|Client viewed)[:\s]*([\w\s]+?ago|just now)/i);
    if (viewedMatch) info.last_viewed_by_client = viewedMatch[1].trim();

    const interviewMatch = allText.match(/Interviewing[:\s]*(\d+)/i);
    if (interviewMatch) info.interviewing = interviewMatch[1];

    const invitesMatch = allText.match(/Invites?\s*sent[:\s]*(\d+)/i);
    if (invitesMatch) info.invites_sent = invitesMatch[1];

    const hiresMatch = allText.match(/Hires?[:\s]*(\d+)/i);
    if (hiresMatch) info.hires = hiresMatch[1];

    return Object.keys(info).length ? info : null;
  }

  // --- Badge creation ---
  function createBadge(score, grade, gradeColor) {
    const badge = document.createElement('span');
    badge.className = 'ujs-score-badge';
    badge.style.background = gradeColor + '20';
    badge.style.color = gradeColor;
    badge.innerHTML = `<span class="ujs-grade">${grade}</span><span class="ujs-number">${score}/100</span>`;
    return badge;
  }

  function createLoadingBadge() {
    const badge = document.createElement('span');
    badge.className = 'ujs-loading';
    badge.innerHTML = '<span class="ujs-loading-dot"></span> Scoring...';
    return badge;
  }

  // --- Tooltip ---
  function showTooltip(badge, scoreData) {
    const existing = document.querySelector('.ujs-tooltip');
    if (existing) existing.remove();

    const tip = document.createElement('div');
    tip.className = 'ujs-tooltip';
    const gradeColor = scoreData.grade_color;

    let subsHtml = '';
    for (const s of scoreData.sub_scores) {
      const barColor = s.score >= 65 ? '#14a800' : s.score >= 40 ? '#f5a623' : '#e34234';
      subsHtml += `
        <div class="ujs-subscore">
          <span class="ujs-subscore-name">${s.name}</span>
          <div class="ujs-subscore-bar">
            <div class="ujs-subscore-fill" style="width:${s.score}%;background:${barColor}"></div>
          </div>
          <span class="ujs-subscore-val" style="color:${barColor}">${Math.round(s.score)}</span>
        </div>`;
    }

    tip.innerHTML = `
      <button class="ujs-tooltip-close">&times;</button>
      <div class="ujs-tooltip-header">
        <span class="ujs-total" style="color:${gradeColor}">${scoreData.total_score}</span>
        <span class="ujs-grade-label" style="background:${gradeColor}20;color:${gradeColor}">
          Grade ${scoreData.grade} - ${scoreData.summary}
        </span>
      </div>
      ${subsHtml}
      <div class="ujs-tooltip-summary">
        ${scoreData.sub_scores.map(s => `<div><strong>${s.name}:</strong> ${s.details}</div>`).join('')}
      </div>`;

    document.body.appendChild(tip);
    const rect = badge.getBoundingClientRect();
    let top = rect.bottom + 8;
    let left = rect.left;
    if (left + 320 > window.innerWidth) left = window.innerWidth - 330;
    if (left < 10) left = 10;
    if (top + 300 > window.innerHeight) top = rect.top - 310;
    tip.style.top = top + 'px';
    tip.style.left = left + 'px';

    tip.querySelector('.ujs-tooltip-close').onclick = () => tip.remove();
    const closeOnClick = (e) => {
      if (!tip.contains(e.target) && e.target !== badge) {
        tip.remove();
        document.removeEventListener('click', closeOnClick);
      }
    };
    setTimeout(() => document.addEventListener('click', closeOnClick), 100);
  }

  // --- Score and inject ---
  async function scoreElement(anchorEl, scope = document) {
    if (anchorEl.dataset.ujsScored) return;
    anchorEl.dataset.ujsScored = 'true';

    const loading = createLoadingBadge();
    anchorEl.after(loading);

    try {
      const jobData = extractJobData(scope);
      log('Sending score request...');
      const response = await chrome.runtime.sendMessage({
        type: 'SCORE_JOB',
        payload: jobData,
      });

      loading.remove();
      log('Score response:', response);

      if (response && response.error) {
        warn('API error:', response.error, response.message);
        return;
      }

      if (response && response.total_score !== undefined) {
        const badge = createBadge(response.total_score, response.grade, response.grade_color);
        anchorEl.after(badge);
        badge.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          showTooltip(badge, response);
        });
        log(`Injected badge: ${response.total_score} (${response.grade})`);
      }
    } catch (err) {
      loading.remove();
      warn('Score failed:', err);
    }
  }

  // --- Page type detection ---
  function isDetailPage() {
    const path = window.location.pathname;
    return /\/jobs\/~/.test(path) ||
      /\/freelance-jobs\/apply\//.test(path) ||
      /\/nx\/jobs\/~/.test(path) ||
      /\/job-details\//.test(path);
  }

  function isFeedPage() {
    const path = window.location.pathname;
    return /\/search\/jobs/.test(path) ||
      /\/freelance-jobs/.test(path) ||
      /\/best-matches/.test(path) ||
      /\/most-recent/.test(path);
  }

  // --- Scan logic ---
  function scanDetailPage() {
    // Find the main h1 title on detail page
    const titleEl = document.querySelector('h1');
    if (titleEl && !titleEl.dataset.ujsScored) {
      log('Detail page detected, scoring...');
      scoreElement(titleEl, document);
    }
  }

  function scanFeedPage() {
    // Find job cards in the feed - try multiple container patterns
    const cardSelectors = [
      'article[data-test="JobTile"]',
      'article[data-test="job-tile"]',
      '[data-test="job-tile-list"] article',
      'section.up-card-section',
      '.job-tile',
      'article.job-tile',
      // Broader fallbacks
      'article',
    ];

    let cards = [];
    for (const sel of cardSelectors) {
      cards = [...document.querySelectorAll(sel)];
      if (cards.length > 0) {
        log(`Found ${cards.length} job cards with selector: ${sel}`);
        break;
      }
    }

    if (cards.length === 0) {
      // Last resort: find all links that look like job links
      const jobLinks = document.querySelectorAll('a[href*="/jobs/~"], a[href*="/freelance-jobs/"]');
      log(`No cards found, but found ${jobLinks.length} job links`);

      jobLinks.forEach(link => {
        if (link.dataset.ujsScored) return;
        // For links, create a minimal badge next to the link
        link.dataset.ujsScored = 'pending';
        const loading = createLoadingBadge();
        link.after(loading);

        // Extract minimal data from the link context
        const container = link.closest('article') || link.closest('section') || link.parentElement;
        const jobData = {
          url: link.href,
          title: getText(link),
        };

        // Try to get more context from surrounding text
        if (container) {
          const text = container.innerText || '';
          const budgetMatch = text.match(/\$[\d,]+(?:\.\d+)?/);
          if (budgetMatch) jobData.budget = budgetMatch[0];
          if (/fixed/i.test(text)) jobData.budget_type = 'fixed';
          else if (/hourly/i.test(text)) jobData.budget_type = 'hourly';
        }

        chrome.runtime.sendMessage({ type: 'SCORE_JOB', payload: jobData })
          .then(response => {
            loading.remove();
            if (response && response.total_score !== undefined) {
              const badge = createBadge(response.total_score, response.grade, response.grade_color);
              link.after(badge);
              badge.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                showTooltip(badge, response);
              });
            }
          })
          .catch(err => {
            loading.remove();
            warn('Feed score failed:', err);
          });
      });
      return;
    }

    // Score each card
    cards.forEach(card => {
      if (card.dataset.ujsScored) return;
      const titleLink = card.querySelector('a[href*="/jobs/~"], a[href*="/freelance-jobs/"]') ||
        card.querySelector('h2 a, h3 a, h4 a') ||
        card.querySelector('a');
      if (!titleLink) return;
      if (titleLink.dataset.ujsScored) return;

      card.dataset.ujsScored = 'true';
      scoreElement(titleLink, card);
    });
  }

  function scanPage() {
    chrome.storage.local.get('ujs_enabled', (data) => {
      if (data.ujs_enabled === false) {
        log('Extension disabled');
        return;
      }

      log('Scanning page...', window.location.pathname);

      if (isDetailPage()) {
        scanDetailPage();
      } else if (isFeedPage()) {
        scanFeedPage();
      } else {
        // Try both — Upwork might load detail in a panel on any page
        log('Unknown page type, trying detail + feed scan');
        scanDetailPage();
        scanFeedPage();
      }
    });
  }

  // Initial scan after a delay (Upwork SPA needs time to render)
  setTimeout(scanPage, 2000);

  // MutationObserver for SPA navigation
  const observer = new MutationObserver(() => {
    clearTimeout(observer._debounce);
    observer._debounce = setTimeout(scanPage, 1500);
  });
  observer.observe(document.body, { childList: true, subtree: true });

  // URL change detection (SPA)
  let lastUrl = location.href;
  setInterval(() => {
    if (location.href !== lastUrl) {
      log('URL changed:', lastUrl, '->', location.href);
      lastUrl = location.href;
      setTimeout(scanPage, 2000);
    }
  }, 500);
})();
