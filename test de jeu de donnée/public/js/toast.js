export function toast(message, type = 'info', ms = 3800) {
  const root = document.getElementById('toasts');
  if (!root) return;
  const d = document.createElement('div');
  d.className = `toast ${type}`;
  d.textContent = message;
  root.appendChild(d);
  setTimeout(() => d.classList.add('out'), ms);
  setTimeout(() => d.remove(), ms + 400);
}
