(() => {
  const SELECTORS = {
    feedJobTitle: [
      'h2.job-tile-title a',
      'h3.job-tile-title a',
      '[data-test="job-tile-title-link"]',
      'a.job-title-link',
      '.up-card-section h2 a',
    ],
    detailTitle: [
      'h1.m-0',
      '.job-details-header h1',
      'header h1',
      '[data-test="job-title"]',
    ],
    clientSpent: [
      '[data-test="total-spent"]',
      '.client-spent',
      'li:has(strong)',
    ],
    clientInfo: [
      '.client-activity-container',
      '[data-test="client-activity"]',
      '.cfe-ui-job-about-client',
    ],
    proposalCount: [
      '.proposals-tier',
      '[data-test="proposals-tier"]',
    ],
  };

  function q(selectorList, root = document) {
    for (const sel of selectorList) {
      try {
        const el = root.querySelector(sel);
        if (el) return el;
      } catch { }
    }
    return null;
  }

  function qAll(selectorList, root = document) {
    for (const sel of selectorList) {
      try {
        const els = root.querySelectorAll(sel);
        if (els.length) return [...els];
      } catch { }
    }
    return [];
  }

  function getTextContent(el) {
    return el ? el.textContent.trim() : '';
  }

  function extractJobDataFromDetailPage() {
    const data = { url: window.location.href };

    const titleEl = q(SELECTORS.detailTitle);
    data.title = getTextContent(titleEl);

    const allText = document.body.innerText;

    const budgetMatch = allText.match(/\$[\d,]+(?:\.\d+)?(?:\s*-\s*\$[\d,]+(?:\.\d+)?)?/);
    if (budgetMatch) {
      data.budget = budgetMatch[0];
    }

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

    if (/expert/i.test(allText)) data.experience_level = 'Expert';
    else if (/intermediate/i.test(allText)) data.experience_level = 'Intermediate';
    else if (/entry/i.test(allText)) data.experience_level = 'Entry Level';

    const skillEls = document.querySelectorAll(
      '.up-skill-badge, [data-test="skill"], .air3-badge, .skill-badge, .up-badge'
    );
    data.skills = [...skillEls].map(el => el.textContent.trim()).filter(Boolean);

    data.client_info = extractClientInfo();
    data.proposal_info = extractProposalInfo();

    return data;
  }

  function extractClientInfo() {
    const allText = document.body.innerText;
    const info = {};

    const spentMatch = allText.match(/\$([\d,.]+[KMB]?)\s*total\s*spent/i);
    if (spentMatch) info.totalSpent = '$' + spentMatch[1] + ' total spent';

    const hiresMatch = allText.match(/(\d+)\s*hire/i);
    if (hiresMatch) info.hires = hiresMatch[1] + ' hires';

    const memberMatch = allText.match(/Member\s*since\s*([\w\s,\d]+)/i);
    if (memberMatch) info.memberSince = 'Member since ' + memberMatch[1].trim();

    const countryEl = document.querySelector('[data-test="client-country"], .client-location');
    if (countryEl) info.country = getTextContent(countryEl);

    return Object.keys(info).length ? info : null;
  }

  function extractProposalInfo() {
    const allText = document.body.innerText;
    const info = {};

    const proposalPatterns = [
      /Less than 5/i, /5 to 10/i, /10 to 15/i, /15 to 20/i,
      /20 to 50/i, /50\+/i, /More than 50/i,
    ];
    for (const p of proposalPatterns) {
      const m = allText.match(p);
      if (m) { info.proposals = m[0]; break; }
    }

    const viewedMatch = allText.match(/Last viewed[:\s]*([\w\s]+ago|just now)/i);
    if (viewedMatch) info.last_viewed_by_client = viewedMatch[1].trim();

    const interviewMatch = allText.match(/Interviewing[:\s]*(\d+)/i);
    if (interviewMatch) info.interviewing = interviewMatch[1];

    const invitesMatch = allText.match(/Invites? sent[:\s]*(\d+)/i);
    if (invitesMatch) info.invites_sent = invitesMatch[1];

    const hiresMatch = allText.match(/Hires?[:\s]*(\d+)/i);
    if (hiresMatch) info.hires = hiresMatch[1];

    return Object.keys(info).length ? info : null;
  }

  function createBadge(score, grade, gradeColor) {
    const badge = document.createElement('span');
    badge.className = 'ujs-score-badge';
    badge.style.background = gradeColor + '20';
    badge.style.color = gradeColor;
    badge.innerHTML = `
      <span class="ujs-grade">${grade}</span>
      <span class="ujs-number">${score}/100</span>
    `;
    return badge;
  }

  function createLoadingBadge() {
    const badge = document.createElement('span');
    badge.className = 'ujs-loading';
    badge.innerHTML = '<span class="ujs-loading-dot"></span> Scoring...';
    return badge;
  }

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
        </div>
      `;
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
      </div>
    `;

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

  async function scoreAndInject(titleEl) {
    if (titleEl.dataset.ujsScored) return;
    titleEl.dataset.ujsScored = 'true';

    const loading = createLoadingBadge();
    titleEl.parentElement.appendChild(loading);

    try {
      const jobData = extractJobDataFromDetailPage();
      const response = await chrome.runtime.sendMessage({
        type: 'SCORE_JOB',
        payload: jobData,
      });

      loading.remove();

      if (response && response.total_score !== undefined) {
        const badge = createBadge(response.total_score, response.grade, response.grade_color);
        titleEl.parentElement.appendChild(badge);

        badge.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          showTooltip(badge, response);
        });
      }
    } catch (err) {
      loading.remove();
      console.error('[Upwork Scorer]', err);
    }
  }

  function isDetailPage() {
    return /\/jobs\/~|\/freelance-jobs\/apply\//.test(window.location.pathname);
  }

  function isFeedPage() {
    return /\/nx\/search\/jobs|\/ab\/jobs\/search|\/freelance-jobs/.test(window.location.pathname);
  }

  function scanPage() {
    chrome.storage.local.get('ujs_enabled', (data) => {
      if (data.ujs_enabled === false) return;

      if (isDetailPage()) {
        const titleEl = q(SELECTORS.detailTitle);
        if (titleEl) scoreAndInject(titleEl);
      }
    });
  }

  scanPage();

  const observer = new MutationObserver(() => {
    clearTimeout(observer._debounce);
    observer._debounce = setTimeout(scanPage, 800);
  });

  observer.observe(document.body, { childList: true, subtree: true });

  let lastUrl = location.href;
  setInterval(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      setTimeout(scanPage, 1000);
    }
  }, 500);
})();
