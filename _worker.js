// Clube Digital · roteador + API (Cloudflare Pages advanced mode)
// seuapp.net / www / agenciapublique / clubedigital -> site do Clube Digital
// <cliente>.seuapp.net -> app de agendamento do cliente ; /admin -> painel do dono
const ROOT = 'seuapp.net';
const AGENCIA = ['www', 'agenciapublique', 'clubedigital'];
const SESS_DAYS = 30;

/* ------------------------------------------------------------------ */
/* Banco: cria tabelas e dados iniciais na primeira execução           */
/* ------------------------------------------------------------------ */
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS negocios(id INTEGER PRIMARY KEY, slug TEXT UNIQUE NOT NULL, nome TEXT NOT NULL, slogan TEXT DEFAULT '', tipo TEXT DEFAULT '', cidade TEXT DEFAULT '', endereco TEXT DEFAULT '', whatsapp TEXT DEFAULT '', instagram TEXT DEFAULT '', avaliar_google TEXT DEFAULT '', capa TEXT DEFAULT '', logo TEXT DEFAULT '', plano TEXT DEFAULT 'start', passo INTEGER DEFAULT 30, dias_antecedencia INTEGER DEFAULT 60, horario TEXT DEFAULT '{}', modelos TEXT DEFAULT '', criado_em TEXT DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS profissionais(id INTEGER PRIMARY KEY, negocio_id INTEGER NOT NULL, nome TEXT NOT NULL, cargo TEXT DEFAULT '', bio TEXT DEFAULT '', foto TEXT DEFAULT '', ativo INTEGER DEFAULT 1, ordem INTEGER DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS servicos(id INTEGER PRIMARY KEY, negocio_id INTEGER NOT NULL, nome TEXT NOT NULL, minutos INTEGER NOT NULL, preco_centavos INTEGER NOT NULL, icone TEXT DEFAULT 'tes', tag TEXT DEFAULT '', ordem INTEGER DEFAULT 0, ativo INTEGER DEFAULT 1)`,
  `CREATE TABLE IF NOT EXISTS clientes(id INTEGER PRIMARY KEY, negocio_id INTEGER NOT NULL, nome TEXT NOT NULL, telefone TEXT NOT NULL, obs TEXT DEFAULT '', criado_em TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(negocio_id, telefone))`,
  `CREATE TABLE IF NOT EXISTS agendamentos(id INTEGER PRIMARY KEY, negocio_id INTEGER NOT NULL, cliente_id INTEGER NOT NULL, profissional_id INTEGER, dia TEXT NOT NULL, inicio INTEGER NOT NULL, minutos INTEGER NOT NULL, servicos TEXT NOT NULL, total_centavos INTEGER NOT NULL, obs TEXT DEFAULT '', status TEXT DEFAULT 'confirmado', origem TEXT DEFAULT 'app', lembrete INTEGER DEFAULT 0, criado_em TEXT DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE INDEX IF NOT EXISTS ag_dia ON agendamentos(negocio_id, dia)`,
  `CREATE TABLE IF NOT EXISTS bloqueios(id INTEGER PRIMARY KEY, negocio_id INTEGER NOT NULL, dia TEXT NOT NULL, inicio INTEGER NOT NULL, fim INTEGER NOT NULL, motivo TEXT DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS usuarios(id INTEGER PRIMARY KEY, negocio_id INTEGER NOT NULL, nome TEXT NOT NULL, email TEXT UNIQUE NOT NULL, senha_salt TEXT NOT NULL, senha_hash TEXT NOT NULL, papel TEXT DEFAULT 'dono')`,
  `CREATE TABLE IF NOT EXISTS sessoes(token_hash TEXT PRIMARY KEY, usuario_id INTEGER NOT NULL, expira INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS push_subs(id INTEGER PRIMARY KEY, negocio_id INTEGER NOT NULL, tipo TEXT NOT NULL, endpoint TEXT UNIQUE NOT NULL, p256dh TEXT, auth TEXT, telefone TEXT DEFAULT '', usuario_id INTEGER, titulo TEXT DEFAULT '', corpo TEXT DEFAULT '', url TEXT DEFAULT '/', criado_em TEXT DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS config(k TEXT PRIMARY KEY, v TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS arquivos(id INTEGER PRIMARY KEY, negocio_id INTEGER NOT NULL, mime TEXT NOT NULL, dados BLOB NOT NULL, criado_em TEXT DEFAULT CURRENT_TIMESTAMP)`
];
const HORARIO_PADRAO = { 0: [], 1: [[540, 1020]], 2: [[540, 1020]], 3: [[540, 1020]], 4: [[540, 1020]], 5: [[540, 1020]], 6: [[480, 840]] };

async function init(env) {
  if (globalThis.__cdInit) return;
  await env.DB.batch(SCHEMA.map(s => env.DB.prepare(s)));
  const n = await env.DB.prepare('SELECT COUNT(*) c FROM negocios').first();
  if (!n.c) {
    const r = await env.DB.prepare(`INSERT INTO negocios(slug,nome,slogan,tipo,cidade,endereco,whatsapp,instagram,avaliar_google,capa,plano,horario) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind('abarbearia', 'A Barbearia', 'Corte · Barba · Estilo', 'Barbearia', 'Goiatuba · GO', 'Rua Tietê, 50 - Goiatuba - GO', '5564984283032', 'https://instagram.com/', 'https://www.google.com/maps/search/?api=1&query=A+Barbearia+Goiatuba', '/ab-capa.webp', 'start', JSON.stringify(HORARIO_PADRAO)).run();
    const id = r.meta.last_row_id;
    const sv = [['Cabelo', 35, 3500, 'tes', ''], ['Barba', 20, 1500, 'nav', ''], ['Cabelo + Barba', 60, 5000, 'combo', 'Mais pedido'], ['Corte padrão Colégio Militar', 30, 2000, 'tes', ''], ['Pezinho', 15, 1500, 'nav', '']];
    await env.DB.batch([
      env.DB.prepare('INSERT INTO profissionais(negocio_id,nome,foto) VALUES(?,?,?)').bind(id, 'Victor Alves', '/ab-capa.webp'),
      ...sv.map((s, i) => env.DB.prepare('INSERT INTO servicos(negocio_id,nome,minutos,preco_centavos,icone,tag,ordem) VALUES(?,?,?,?,?,?,?)').bind(id, s[0], s[1], s[2], s[3], s[4], i)),
      env.DB.prepare('INSERT INTO usuarios(negocio_id,nome,email,senha_salt,senha_hash) VALUES(?,?,?,?,?)').bind(id, 'Victor Alves', 'abarbearia@seuapp.net', 'c01773f81ff5735fb4a28666ae5c2b01', '57e72bcaf6964a493ecb26d0a0d25082967e11dc623346578221fb7a73421b48')
    ]);
  }
  globalThis.__cdInit = true;
}

/* ------------------------------------------------------------------ */
/* Utilidades                                                          */
/* ------------------------------------------------------------------ */
const json = (d, s = 200, h = {}) => new Response(JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...h } });
const erro = (m, s = 400) => json({ erro: m }, s);
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const unhex = h => new Uint8Array(h.match(/../g).map(x => parseInt(x, 16)));
const soDig = s => String(s || '').replace(/\D/g, '');
const str = (v, max = 500) => String(v ?? '').trim().slice(0, max);
async function pbkdf2(senha, saltHex) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(senha), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unhex(saltHex), iterations: 100000 }, k, 256));
}
async function sha256(s) { return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))); }
function igual(a, b) { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }
function agoraBR() { const d = new Date(Date.now() - 3 * 3600e3); return { dia: d.toISOString().slice(0, 10), min: d.getUTCHours() * 60 + d.getUTCMinutes() }; }
const diaValido = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
function diaSemana(dia) { const [y, m, d] = dia.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); }
function addDias(dia, n) { const [y, m, d] = dia.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1, d + n)); return t.toISOString().slice(0, 10); }
function getCookie(req, nome) { const c = req.headers.get('cookie') || ''; const m = c.match(new RegExp('(?:^|; )' + nome + '=([^;]+)')); return m ? m[1] : null; }

function slugDe(url, req) {
  const host = url.hostname.toLowerCase();
  if (host.endsWith('.' + ROOT)) { const s = host.slice(0, -(ROOT.length + 1)); if (s && !AGENCIA.includes(s)) return s; }
  const q = url.searchParams.get('n') || req.headers.get('x-negocio');
  return q && /^[a-z0-9-]+$/.test(q) ? q : null;
}
async function negocioPorSlug(env, slug) { return slug ? env.DB.prepare('SELECT * FROM negocios WHERE slug=?').bind(slug).first() : null; }
function negocioPublico(n) {
  const { id, slug, nome, slogan, tipo, cidade, endereco, whatsapp, instagram, avaliar_google, capa, logo, plano, passo, dias_antecedencia } = n;
  return { id, slug, nome, slogan, tipo, cidade, endereco, whatsapp, instagram, avaliarGoogle: avaliar_google, capa, logo, plano, passo, diasAntecedencia: dias_antecedencia, horario: JSON.parse(n.horario || '{}') };
}
const svOut = s => ({ id: s.id, nome: s.nome, min: s.minutos, preco: s.preco_centavos / 100, ic: s.icone, tag: s.tag, ativo: !!s.ativo, ordem: s.ordem });

async function ocupados(env, negId, dia, ignorar = 0) {
  const ag = await env.DB.prepare(`SELECT id, inicio, minutos FROM agendamentos WHERE negocio_id=? AND dia=? AND status!='cancelado' AND id!=?`).bind(negId, dia, ignorar).all();
  const bl = await env.DB.prepare('SELECT inicio, fim FROM bloqueios WHERE negocio_id=? AND dia=?').bind(negId, dia).all();
  return [...ag.results.map(a => ({ ini: a.inicio, min: a.minutos })), ...bl.results.map(b => ({ ini: b.inicio, min: b.fim - b.inicio }))];
}
function cabeNoHorario(n, dia, ini, min) {
  const per = (JSON.parse(n.horario || '{}')[diaSemana(dia)]) || [];
  return per.some(([a, z]) => ini >= a && ini + min <= z);
}
const conflita = (lista, ini, min) => lista.some(o => ini < o.ini + o.min && o.ini < ini + min);


/* ------------------------------------------------------------------ */
/* Notificações (Web Push com VAPID, sem conteúdo criptografado:       */
/* o service worker busca o texto em /api/push/ultimo)                 */
/* ------------------------------------------------------------------ */
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64uStr = s => b64u(new TextEncoder().encode(s));
let _vapid = null;
// Chaves VAPID geradas pelo próprio sistema e guardadas no banco (nunca no código)
async function vapid(env) {
  if (_vapid) return _vapid;
  let row = await env.DB.prepare(`SELECT v FROM config WHERE k='vapid'`).first();
  if (!row) {
    const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
    const pub = b64u(await crypto.subtle.exportKey('raw', kp.publicKey));
    await env.DB.prepare(`INSERT OR IGNORE INTO config(k,v) VALUES('vapid',?)`).bind(JSON.stringify({ jwk, pub })).run();
    row = await env.DB.prepare(`SELECT v FROM config WHERE k='vapid'`).first();
  }
  const { jwk, pub } = JSON.parse(row.v);
  const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d, ext: true }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  _vapid = { key, pub };
  return _vapid;
}
async function enviarPush(env, sub, titulo, corpo, url) {
  try {
    await env.DB.prepare('UPDATE push_subs SET titulo=?, corpo=?, url=? WHERE id=?').bind(titulo, corpo, url || '/', sub.id).run();
    const { key, pub } = await vapid(env);
    const aud = new URL(sub.endpoint).origin;
    const head = b64uStr(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
    const body = b64uStr(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'mailto:app.publique@gmail.com' }));
    const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(head + '.' + body));
    const jwt = head + '.' + body + '.' + b64u(sig);
    const r = await fetch(sub.endpoint, { method: 'POST', headers: { Authorization: `vapid t=${jwt}, k=${pub}`, TTL: '86400', Urgency: 'high', 'Content-Length': '0' } });
    if (r.status === 404 || r.status === 410) await env.DB.prepare('DELETE FROM push_subs WHERE id=?').bind(sub.id).run();
  } catch (e) { }
}
async function avisarDonos(env, negId, titulo, corpo) {
  const subs = (await env.DB.prepare(`SELECT * FROM push_subs WHERE negocio_id=? AND tipo='dono'`).bind(negId).all()).results;
  await Promise.all(subs.map(s => enviarPush(env, s, titulo, corpo, '/admin')));
}
async function avisarCliente(env, negId, tel, titulo, corpo) {
  if (!tel) return;
  const subs = (await env.DB.prepare(`SELECT * FROM push_subs WHERE negocio_id=? AND tipo='cliente' AND telefone=?`).bind(negId, tel).all()).results;
  await Promise.all(subs.map(s => enviarPush(env, s, titulo, corpo, '/')));
}
async function salvarSub(env, negId, tipo, sub, extra = {}) {
  if (!sub || typeof sub.endpoint !== 'string' || !/^https:\/\//.test(sub.endpoint) || sub.endpoint.length > 1000) return false;
  await env.DB.prepare(`INSERT INTO push_subs(negocio_id,tipo,endpoint,p256dh,auth,telefone,usuario_id) VALUES(?,?,?,?,?,?,?)
    ON CONFLICT(endpoint) DO UPDATE SET negocio_id=excluded.negocio_id, tipo=excluded.tipo, telefone=CASE WHEN excluded.telefone!='' THEN excluded.telefone ELSE push_subs.telefone END, usuario_id=COALESCE(excluded.usuario_id, push_subs.usuario_id)`)
    .bind(negId, tipo, sub.endpoint, str(sub.keys?.p256dh, 200), str(sub.keys?.auth, 100), extra.tel || '', extra.uid || null).run();
  return true;
}
const DSEM = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const hmS = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const diaCurto = dia => { const [y, m, d] = dia.split('-'); return DSEM[diaSemana(dia)] + ' ' + d + '/' + m; };

/* ------------------------------------------------------------------ */
/* Sessão do dono                                                      */
/* ------------------------------------------------------------------ */
async function sessao(env, req) {
  const tok = getCookie(req, 'cd_sess'); if (!tok) return null;
  const h = await sha256(tok);
  const r = await env.DB.prepare(`SELECT u.id uid, u.nome, u.email, u.papel, u.negocio_id, s.expira FROM sessoes s JOIN usuarios u ON u.id=s.usuario_id WHERE s.token_hash=?`).bind(h).first();
  if (!r || r.expira < Date.now()) return null;
  return r;
}
function cookieSess(tok, maxAge) { return `cd_sess=${tok}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`; }

/* ------------------------------------------------------------------ */
/* API                                                                 */
/* ------------------------------------------------------------------ */
async function api(req, env, url, ctx) {
  await init(env);
  const p = url.pathname, m = req.method;
  const slug = slugDe(url, req);

  // arquivos (fotos enviadas pelo painel)
  let f = p.match(/^\/f\/(\d+)$/);
  if (f && m === 'GET') {
    const a = await env.DB.prepare('SELECT mime, dados FROM arquivos WHERE id=?').bind(+f[1]).first();
    if (!a) return new Response('não encontrado', { status: 404 });
    return new Response(new Uint8Array(a.dados), { headers: { 'content-type': a.mime, 'cache-control': 'public, max-age=31536000, immutable' } });
  }

  const neg = await negocioPorSlug(env, slug);
  if (!neg) return erro('Negócio não encontrado', 404);

  /* ---------- público ---------- */
  if (p === '/manifest.webmanifest' || p === '/admin.webmanifest') {
    const adm = p.startsWith('/admin');
    const icons = [192, 512].map(z => ({ src: `/${neg.slug}-${z}.png`, sizes: `${z}x${z}`, type: 'image/png', purpose: 'any maskable' }));
    return new Response(JSON.stringify({ name: adm ? 'Painel ' + neg.nome : neg.nome, short_name: adm ? 'Painel' : neg.nome.slice(0, 12), start_url: adm ? '/admin' : '/', scope: adm ? '/admin' : '/', id: adm ? '/admin' : '/', display: 'standalone', background_color: '#0b0706', theme_color: '#0b0706', lang: 'pt-BR', icons }), { headers: { 'content-type': 'application/manifest+json', 'cache-control': 'public, max-age=300' } });
  }
  if (p === '/api/push/chave' && m === 'GET') return json({ chave: (await vapid(env)).pub });
  if (p === '/api/push/inscrever' && m === 'POST') {
    const b = await req.json().catch(() => ({}));
    const ok = await salvarSub(env, neg.id, 'cliente', b.sub, { tel: soDig(b.tel).slice(0, 13) });
    if (ok && b.boasVindas) ctx.waitUntil((async () => { const s = await env.DB.prepare('SELECT * FROM push_subs WHERE endpoint=?').bind(b.sub.endpoint).first(); if (s) await enviarPush(env, s, neg.nome, 'Notificações ativadas! Você vai receber a confirmação e os avisos do seu horário. 💈', '/'); })());
    return ok ? json({ ok: true }) : erro('Inscrição inválida');
  }
  if (p === '/api/push/ultimo' && m === 'POST') {
    const b = await req.json().catch(() => ({}));
    const s = b.endpoint ? await env.DB.prepare('SELECT titulo, corpo, url FROM push_subs WHERE endpoint=?').bind(String(b.endpoint)).first() : null;
    return json(s && s.titulo ? { titulo: s.titulo, corpo: s.corpo, url: s.url, icone: `/${neg.slug}-192.png` } : { titulo: neg.nome, corpo: 'Você tem uma nova notificação.', url: '/', icone: `/${neg.slug}-192.png` });
  }
  if (p === '/api/negocio' && m === 'GET') {
    const pro = await env.DB.prepare('SELECT nome, cargo, bio, foto FROM profissionais WHERE negocio_id=? AND ativo=1 ORDER BY ordem, id LIMIT 1').bind(neg.id).first();
    const sv = await env.DB.prepare('SELECT * FROM servicos WHERE negocio_id=? AND ativo=1 ORDER BY ordem, id').bind(neg.id).all();
    return json({ negocio: negocioPublico(neg), pro: pro || null, servicos: sv.results.map(svOut) });
  }
  if (p === '/api/ocupados' && m === 'GET') {
    const de = url.searchParams.get('de'), dias = Math.min(+url.searchParams.get('dias') || 1, 62);
    if (!diaValido(de)) return erro('Data inválida');
    const ate = addDias(de, dias - 1);
    const ag = await env.DB.prepare(`SELECT dia, inicio ini, minutos min FROM agendamentos WHERE negocio_id=? AND dia BETWEEN ? AND ? AND status!='cancelado'`).bind(neg.id, de, ate).all();
    const bl = await env.DB.prepare('SELECT dia, inicio ini, (fim-inicio) min FROM bloqueios WHERE negocio_id=? AND dia BETWEEN ? AND ?').bind(neg.id, de, ate).all();
    return json({ ocupados: [...ag.results, ...bl.results] });
  }
  if (p === '/api/agendar' && m === 'POST') {
    let b; try { b = await req.json(); } catch { return erro('Dados inválidos'); }
    const dia = b.dia, ini = +b.ini, nome = str(b.nome, 80), tel = soDig(b.tel).slice(0, 13), obs = str(b.obs, 300);
    if (!diaValido(dia) || !Number.isInteger(ini)) return erro('Data ou horário inválido');
    if (nome.length < 2 || tel.length < 10) return erro('Informe nome e WhatsApp com DDD');
    const ids = (Array.isArray(b.servicos) ? b.servicos : []).map(Number).filter(Boolean).slice(0, 10);
    if (!ids.length) return erro('Escolha pelo menos um serviço');
    const sv = (await env.DB.prepare(`SELECT * FROM servicos WHERE negocio_id=? AND ativo=1 AND id IN (${ids.map(() => '?').join(',')})`).bind(neg.id, ...ids).all()).results;
    if (sv.length !== ids.length) return erro('Serviço indisponível');
    const min = sv.reduce((a, s) => a + s.minutos, 0), total = sv.reduce((a, s) => a + s.preco_centavos, 0);
    const now = agoraBR(), lim = addDias(now.dia, neg.dias_antecedencia || 60);
    if (dia < now.dia || dia > lim || (dia === now.dia && ini < now.min + 30)) return erro('Esse horário não está mais disponível');
    if (!cabeNoHorario(neg, dia, ini, min)) return erro('Fora do horário de atendimento');
    if (conflita(await ocupados(env, neg.id, dia), ini, min)) return erro('Ops! Alguém acabou de pegar esse horário. Escolha outro.', 409);
    await env.DB.prepare('INSERT INTO clientes(negocio_id,nome,telefone) VALUES(?,?,?) ON CONFLICT(negocio_id,telefone) DO UPDATE SET nome=excluded.nome').bind(neg.id, nome, tel).run();
    const cli = await env.DB.prepare('SELECT id FROM clientes WHERE negocio_id=? AND telefone=?').bind(neg.id, tel).first();
    const pro = await env.DB.prepare('SELECT id FROM profissionais WHERE negocio_id=? AND ativo=1 ORDER BY ordem, id LIMIT 1').bind(neg.id).first();
    const nomes = sv.map(s => s.nome).join(' + ');
    const r = await env.DB.prepare('INSERT INTO agendamentos(negocio_id,cliente_id,profissional_id,dia,inicio,minutos,servicos,total_centavos,obs) VALUES(?,?,?,?,?,?,?,?,?)').bind(neg.id, cli.id, pro ? pro.id : null, dia, ini, min, nomes, total, obs).run();
    if (b.push) await salvarSub(env, neg.id, 'cliente', b.push, { tel });
    ctx.waitUntil(Promise.all([
      avisarDonos(env, neg.id, '📅 Novo agendamento', `${nome} · ${diaCurto(dia)} às ${hmS(ini)} · ${nomes}`),
      avisarCliente(env, neg.id, tel, '✅ Horário confirmado', `${neg.nome}: ${diaCurto(dia)} às ${hmS(ini)} · ${nomes}`)
    ]));
    return json({ id: r.meta.last_row_id, dia, ini, min, svcs: nomes, total: total / 100 });
  }
  if (p === '/api/cancelar' && m === 'POST') {
    let b; try { b = await req.json(); } catch { return erro('Dados inválidos'); }
    const ag = await env.DB.prepare('SELECT a.id FROM agendamentos a JOIN clientes c ON c.id=a.cliente_id WHERE a.id=? AND a.negocio_id=? AND c.telefone=?').bind(+b.id, neg.id, soDig(b.tel)).first();
    if (!ag) return erro('Agendamento não encontrado', 404);
    await env.DB.prepare(`UPDATE agendamentos SET status='cancelado' WHERE id=?`).bind(ag.id).run();
    const info = await env.DB.prepare('SELECT a.dia, a.inicio, c.nome FROM agendamentos a JOIN clientes c ON c.id=a.cliente_id WHERE a.id=?').bind(ag.id).first();
    if (info) ctx.waitUntil(avisarDonos(env, neg.id, '❌ Agendamento cancelado', `${info.nome} cancelou ${diaCurto(info.dia)} às ${hmS(info.inicio)}`));
    return json({ ok: true });
  }

  /* ---------- painel do dono ---------- */
  if (!p.startsWith('/api/admin/')) return erro('Rota não encontrada', 404);
  if (m !== 'GET' && req.headers.get('x-cd') !== '1') return erro('Requisição inválida', 403);

  if (p === '/api/admin/login' && m === 'POST') {
    let b; try { b = await req.json(); } catch { return erro('Dados inválidos'); }
    const u = await env.DB.prepare('SELECT * FROM usuarios WHERE email=? AND negocio_id=?').bind(str(b.email, 120).toLowerCase(), neg.id).first();
    const ok = u && igual(await pbkdf2(String(b.senha || ''), u.senha_salt), u.senha_hash);
    if (!ok) return erro('E-mail ou senha incorretos', 401);
    const tok = hex(crypto.getRandomValues(new Uint8Array(32)));
    await env.DB.batch([
      env.DB.prepare('DELETE FROM sessoes WHERE expira<?').bind(Date.now()),
      env.DB.prepare('INSERT INTO sessoes(token_hash,usuario_id,expira) VALUES(?,?,?)').bind(await sha256(tok), u.id, Date.now() + SESS_DAYS * 864e5)
    ]);
    return json({ ok: true }, 200, { 'set-cookie': cookieSess(tok, SESS_DAYS * 86400) });
  }
  const s = await sessao(env, req);
  if (!s || s.negocio_id !== neg.id) return erro('Faça login', 401);

  if (p === '/api/admin/logout' && m === 'POST') {
    await env.DB.prepare('DELETE FROM sessoes WHERE token_hash=?').bind(await sha256(getCookie(req, 'cd_sess'))).run();
    return json({ ok: true }, 200, { 'set-cookie': cookieSess('x', 0) });
  }
  if (p === '/api/admin/me' && m === 'GET') {
    const pros = await env.DB.prepare('SELECT * FROM profissionais WHERE negocio_id=? ORDER BY ordem, id').bind(neg.id).all();
    return json({ usuario: { nome: s.nome, email: s.email, papel: s.papel }, negocio: { ...negocioPublico(neg), modelos: neg.modelos }, profissionais: pros.results });
  }
  if (p === '/api/admin/push' && m === 'POST') {
    const b = await req.json().catch(() => ({}));
    const ok = await salvarSub(env, neg.id, 'dono', b.sub, { uid: s.uid });
    if (ok) ctx.waitUntil((async () => { const x = await env.DB.prepare('SELECT * FROM push_subs WHERE endpoint=?').bind(b.sub.endpoint).first(); if (x) await enviarPush(env, x, 'Notificações ativadas 🔔', 'Você vai receber um aviso a cada novo agendamento.', '/admin'); })());
    return ok ? json({ ok: true }) : erro('Inscrição inválida');
  }
  if (p === '/api/admin/negocio' && m === 'PUT') {
    const b = await req.json();
    const campos = { nome: 80, slogan: 80, tipo: 40, cidade: 60, endereco: 160, whatsapp: 15, instagram: 200, avaliar_google: 400, capa: 200, logo: 200, modelos: 4000 };
    const sets = [], vals = [];
    for (const [k, mx] of Object.entries(campos)) if (k in b) { sets.push(k + '=?'); vals.push(k === 'whatsapp' ? soDig(b[k]) : str(b[k], mx)); }
    if ('horario' in b) { const h = {}; for (let d = 0; d < 7; d++) h[d] = (b.horario[d] || []).filter(x => Array.isArray(x) && x[0] >= 0 && x[1] <= 1440 && x[0] < x[1]).map(x => [x[0] | 0, x[1] | 0]).slice(0, 4); sets.push('horario=?'); vals.push(JSON.stringify(h)); }
    if ('passo' in b && [10, 15, 20, 30, 45, 60].includes(+b.passo)) { sets.push('passo=?'); vals.push(+b.passo); }
    if ('diasAntecedencia' in b) { sets.push('dias_antecedencia=?'); vals.push(Math.max(1, Math.min(180, +b.diasAntecedencia || 60))); }
    if (!sets.length) return erro('Nada para salvar');
    if ('nome' in b && str(b.nome).length < 2) return erro('Nome muito curto');
    await env.DB.prepare(`UPDATE negocios SET ${sets.join(',')} WHERE id=?`).bind(...vals, neg.id).run();
    return json({ ok: true });
  }
  let pr = p.match(/^\/api\/admin\/profissionais(?:\/(\d+))?$/);
  if (pr) {
    if (m === 'PUT' && pr[1]) {
      const b = await req.json();
      await env.DB.prepare('UPDATE profissionais SET nome=?, cargo=?, bio=?, foto=? WHERE id=? AND negocio_id=?').bind(str(b.nome, 80) || 'Profissional', str(b.cargo, 80), str(b.bio, 600), str(b.foto, 200), +pr[1], neg.id).run();
      return json({ ok: true });
    }
  }
  let sv = p.match(/^\/api\/admin\/servicos(?:\/(\d+))?$/);
  if (sv) {
    if (m === 'GET') { const r = await env.DB.prepare('SELECT * FROM servicos WHERE negocio_id=? ORDER BY ativo DESC, ordem, id').bind(neg.id).all(); return json({ servicos: r.results.map(svOut) }); }
    const b = m === 'DELETE' ? {} : await req.json();
    const dados = [str(b.nome, 80), Math.max(5, Math.min(600, +b.min || 30)), Math.max(0, Math.round((+b.preco || 0) * 100)), ['tes', 'nav', 'combo', 'pinc'].includes(b.ic) ? b.ic : 'tes', str(b.tag, 30), +b.ordem || 0, b.ativo === false ? 0 : 1];
    if (m !== 'DELETE' && dados[0].length < 2) return erro('Nome do serviço muito curto');
    if (m === 'POST') { const r = await env.DB.prepare('INSERT INTO servicos(nome,minutos,preco_centavos,icone,tag,ordem,ativo,negocio_id) VALUES(?,?,?,?,?,?,?,?)').bind(...dados, neg.id).run(); return json({ id: r.meta.last_row_id }); }
    if (m === 'PUT' && sv[1]) { await env.DB.prepare('UPDATE servicos SET nome=?,minutos=?,preco_centavos=?,icone=?,tag=?,ordem=?,ativo=? WHERE id=? AND negocio_id=?').bind(...dados, +sv[1], neg.id).run(); return json({ ok: true }); }
    if (m === 'DELETE' && sv[1]) { await env.DB.prepare('UPDATE servicos SET ativo=0 WHERE id=? AND negocio_id=?').bind(+sv[1], neg.id).run(); return json({ ok: true }); }
  }
  let ag = p.match(/^\/api\/admin\/agenda(?:\/(\d+))?$/);
  if (ag) {
    if (m === 'GET') {
      const de = url.searchParams.get('de'), ate = url.searchParams.get('ate') || de;
      if (!diaValido(de) || !diaValido(ate)) return erro('Período inválido');
      const r = await env.DB.prepare(`SELECT a.*, c.nome cliente, c.telefone FROM agendamentos a JOIN clientes c ON c.id=a.cliente_id WHERE a.negocio_id=? AND a.dia BETWEEN ? AND ? ORDER BY a.dia, a.inicio`).bind(neg.id, de, ate).all();
      const bl = await env.DB.prepare('SELECT * FROM bloqueios WHERE negocio_id=? AND dia BETWEEN ? AND ? ORDER BY dia, inicio').bind(neg.id, de, ate).all();
      return json({ agendamentos: r.results.map(a => ({ ...a, total: a.total_centavos / 100 })), bloqueios: bl.results });
    }
    if (m === 'POST') {
      const b = await req.json();
      const dia = b.dia, ini = +b.ini, nome = str(b.nome, 80), tel = soDig(b.tel).slice(0, 13);
      if (!diaValido(dia) || !Number.isInteger(ini)) return erro('Data ou horário inválido');
      if (nome.length < 2) return erro('Informe o nome do cliente');
      const ids = (b.servicos || []).map(Number).filter(Boolean);
      const lista = ids.length ? (await env.DB.prepare(`SELECT * FROM servicos WHERE negocio_id=? AND id IN (${ids.map(() => '?').join(',')})`).bind(neg.id, ...ids).all()).results : [];
      if (!lista.length) return erro('Escolha pelo menos um serviço');
      const min = lista.reduce((a, x) => a + x.minutos, 0), total = lista.reduce((a, x) => a + x.preco_centavos, 0);
      if (conflita(await ocupados(env, neg.id, dia), ini, min) && !b.forcar) return erro('Já existe um agendamento nesse horário', 409);
      const telOk = tel.length >= 10 ? tel : 'sem-' + Date.now();
      await env.DB.prepare('INSERT INTO clientes(negocio_id,nome,telefone) VALUES(?,?,?) ON CONFLICT(negocio_id,telefone) DO UPDATE SET nome=excluded.nome').bind(neg.id, nome, telOk).run();
      const cli = await env.DB.prepare('SELECT id FROM clientes WHERE negocio_id=? AND telefone=?').bind(neg.id, telOk).first();
      const r = await env.DB.prepare(`INSERT INTO agendamentos(negocio_id,cliente_id,dia,inicio,minutos,servicos,total_centavos,obs,origem) VALUES(?,?,?,?,?,?,?,?,'painel')`).bind(neg.id, cli.id, dia, ini, min, lista.map(x => x.nome).join(' + '), total, str(b.obs, 300)).run();
      return json({ id: r.meta.last_row_id });
    }
    if (m === 'PATCH' && ag[1]) {
      const b = await req.json(), sets = [], vals = [];
      if (b.status && ['confirmado', 'atendido', 'faltou', 'cancelado'].includes(b.status)) { sets.push('status=?'); vals.push(b.status); }
      if ('lembrete' in b) { sets.push('lembrete=?'); vals.push(b.lembrete ? 1 : 0); }
      if (!sets.length) return erro('Nada para alterar');
      await env.DB.prepare(`UPDATE agendamentos SET ${sets.join(',')} WHERE id=? AND negocio_id=?`).bind(...vals, +ag[1], neg.id).run();
      if (b.status === 'cancelado') {
        const info = await env.DB.prepare('SELECT a.dia, a.inicio, c.telefone FROM agendamentos a JOIN clientes c ON c.id=a.cliente_id WHERE a.id=?').bind(+ag[1]).first();
        if (info) ctx.waitUntil(avisarCliente(env, neg.id, info.telefone, 'Horário cancelado', `${neg.nome} cancelou seu horário de ${diaCurto(info.dia)} às ${hmS(info.inicio)}. Toque para remarcar.`));
      }
      return json({ ok: true });
    }
  }
  let bq = p.match(/^\/api\/admin\/bloqueios(?:\/(\d+))?$/);
  if (bq) {
    if (m === 'POST') { const b = await req.json(); if (!diaValido(b.dia) || !(+b.ini < +b.fim)) return erro('Período inválido'); const r = await env.DB.prepare('INSERT INTO bloqueios(negocio_id,dia,inicio,fim,motivo) VALUES(?,?,?,?,?)').bind(neg.id, b.dia, +b.ini, +b.fim, str(b.motivo, 80)).run(); return json({ id: r.meta.last_row_id }); }
    if (m === 'DELETE' && bq[1]) { await env.DB.prepare('DELETE FROM bloqueios WHERE id=? AND negocio_id=?').bind(+bq[1], neg.id).run(); return json({ ok: true }); }
  }
  if (p === '/api/admin/clientes' && m === 'GET') {
    const r = await env.DB.prepare(`SELECT c.id, c.nome, c.telefone, c.criado_em, COUNT(a.id) visitas, MAX(a.dia) ultima, COALESCE(SUM(CASE WHEN a.status!='cancelado' THEN a.total_centavos END),0)/100.0 gasto
      FROM clientes c LEFT JOIN agendamentos a ON a.cliente_id=c.id WHERE c.negocio_id=? GROUP BY c.id ORDER BY ultima DESC NULLS LAST, c.nome`).bind(neg.id).all();
    return json({ clientes: r.results });
  }
  if (p === '/api/admin/arquivo' && m === 'POST') {
    const b = await req.json(); const mt = String(b.dataUrl || '').match(/^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+/=]+)$/);
    if (!mt) return erro('Imagem inválida');
    const bin = Uint8Array.from(atob(mt[2]), c => c.charCodeAt(0));
    if (bin.length > 900000) return erro('Imagem muito grande');
    const r = await env.DB.prepare('INSERT INTO arquivos(negocio_id,mime,dados) VALUES(?,?,?)').bind(neg.id, mt[1], bin).run();
    return json({ url: '/f/' + r.meta.last_row_id });
  }
  if (p === '/api/admin/senha' && m === 'PUT') {
    const b = await req.json(); const u = await env.DB.prepare('SELECT * FROM usuarios WHERE id=?').bind(s.uid).first();
    if (!igual(await pbkdf2(String(b.atual || ''), u.senha_salt), u.senha_hash)) return erro('Senha atual incorreta', 401);
    if (String(b.nova || '').length < 8) return erro('A nova senha precisa ter pelo menos 8 caracteres');
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    await env.DB.prepare('UPDATE usuarios SET senha_salt=?, senha_hash=? WHERE id=?').bind(salt, await pbkdf2(b.nova, salt), u.id).run();
    return json({ ok: true });
  }
  return erro('Rota não encontrada', 404);
}

/* ------------------------------------------------------------------ */
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/') || /^\/f\/\d+$/.test(url.pathname) || url.pathname === '/manifest.webmanifest' || url.pathname === '/admin.webmanifest') {
      if (!env.DB) return erro('Banco não configurado', 500);
      try { return await api(request, env, url, ctx); }
      catch (e) { return erro('Erro interno. Tente de novo.', 500); }
    }
    const host = url.hostname.toLowerCase();
    if (host.endsWith('.' + ROOT)) {
      const sub = host.slice(0, -(ROOT.length + 1));
      if (sub && !AGENCIA.includes(sub) && /^[a-z0-9-]+$/.test(sub)) {
        if (url.pathname === '/admin' || url.pathname === '/admin/') {
          return env.ASSETS.fetch(new Request(new URL('/admin', url), request));
        }
        if (url.pathname === '/' || url.pathname === '') {
          const res = await env.ASSETS.fetch(new Request(new URL('/' + sub, url), request));
          if (res.ok) return res;
        }
      }
    }
    return env.ASSETS.fetch(request);
  }
};
