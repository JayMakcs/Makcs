// Kleine hulp om met de server te praten. Zonder body een GET, met body standaard een POST (JSON).
export async function api(path, body, method = 'POST') {
  const res = await fetch(path, body === undefined
    ? { credentials: 'same-origin' }
    : { method, credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

export async function logout() {
  await api('/api/logout', {}).catch(() => {});
  location.replace('/');
}
