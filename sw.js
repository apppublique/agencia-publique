// Service worker · Clube Digital
// Recebe notificações e permite instalar o app na tela inicial.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => { /* rede normal: o app sempre mostra horários atualizados */ });

self.addEventListener('push', event => {
  event.waitUntil((async () => {
    let d = { titulo: 'Nova notificação', corpo: '', url: '/', icone: '' };
    try {
      const sub = await self.registration.pushManager.getSubscription();
      const r = await fetch('/api/push/ultimo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: sub && sub.endpoint }) });
      if (r.ok) d = await r.json();
    } catch (e) { }
    return self.registration.showNotification(d.titulo, { body: d.corpo, icon: d.icone || undefined, badge: d.badge || d.icone || undefined, vibrate: [200, 100, 200], data: { url: d.url || '/' }, tag: 'cd-' + Date.now() });
  })());
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) { if (new URL(c.url).pathname.startsWith(url) && 'focus' in c) return c.focus(); }
    return self.clients.openWindow(url);
  })());
});
