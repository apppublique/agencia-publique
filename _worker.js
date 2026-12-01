// Roteador da Clube Digital
// seuapp.net / www / agenciapublique  -> site da agência
// <cliente>.seuapp.net                -> página /<cliente> (ex.: abarbearia.seuapp.net -> /abarbearia)
const ROOT = 'seuapp.net';
const AGENCIA = ['www', 'agenciapublique', 'clubedigital'];

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const host = url.hostname.toLowerCase();

    if (host.endsWith('.' + ROOT)) {
      const sub = host.slice(0, -(ROOT.length + 1));
      if (sub && !AGENCIA.includes(sub) && /^[a-z0-9-]+$/.test(sub)) {
        if (url.pathname === '/' || url.pathname === '') {
          const page = new URL('/' + sub, url);
          const res = await env.ASSETS.fetch(new Request(page, request));
          if (res.ok) return res;
        }
      }
    }
    return env.ASSETS.fetch(request);
  }
};
