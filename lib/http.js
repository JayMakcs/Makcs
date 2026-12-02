export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

// Alleen JSON-aanvragen accepteren: een formulier op een andere site kan geen JSON sturen.
export function isJsonRequest(request) {
  return (request.headers.get('content-type') || '').startsWith('application/json');
}

// Vercel zet het echte IP-adres van de bezoeker in x-forwarded-for.
export function clientIp(request) {
  return (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'onbekend';
}

// Vangt fouten op zodat de bezoeker nooit technische details te zien krijgt.
export function handler(fn) {
  return async (request) => {
    try {
      return await fn(request);
    } catch (err) {
      console.error(err);
      return json({ error: 'Er ging iets mis op de server. Probeer het later opnieuw.' }, 500);
    }
  };
}
