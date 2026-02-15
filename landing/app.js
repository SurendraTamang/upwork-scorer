const API_BASE = 'http://localhost:8000';

document.getElementById('waitlist-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = document.getElementById('waitlist-email').value.trim();
  const msg = document.getElementById('waitlist-message');

  if (!email) return;

  msg.textContent = 'Submitting...';
  msg.className = 'waitlist-message';

  try {
    const res = await fetch(`${API_BASE}/api/waitlist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });

    const data = await res.json();
    msg.textContent = data.message;
    msg.className = 'waitlist-message success';
    document.getElementById('waitlist-email').value = '';
  } catch {
    msg.textContent = 'Something went wrong. Try again later.';
    msg.className = 'waitlist-message error';
  }
});
