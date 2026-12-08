/* Clube Digital · Assinatura mensal pelo app
   O cliente escolhe o plano, o dia da semana e o horário fixo; as visitas do mês já ficam agendadas.
   Usa as globais do app: CFG, store, KEY, apiJ (e render/S quando existirem). */
(function(){
'use strict';
const W=window;
const DS=['Domingo','Segunda','Terça','Quarta','Quinta','Sexta','Sábado'];
const DSc=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
const MES=['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
const e=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const R=v=>'R$ '+Number(v||0).toFixed(2).replace('.',',').replace(/\B(?=(\d{3})+(?!\d))/g,'.');
const H=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
const toda=wd=>(wd===0||wd===6?'todo ':'toda ')+DS[wd].toLowerCase();
const pd=k=>{const[y,m,d]=k.split('-').map(Number);return new Date(y,m-1,d)};
const dCurto=k=>{const d=pd(k);return DSc[d.getDay()]+', '+d.getDate()+' '+MES[d.getMonth()]};
const g=n=>{try{return window.CDApp?window.CDApp[n]:undefined}catch(x){return undefined}};   // globais declaradas pelo app (const/let)
const cfg=()=>g('CFG')||{};
const st=()=>g('store');
const K=()=>g('KEY')||'cd_';
const api=(p,b)=>g('apiJ')(p,b);
const sget=(k,d)=>{const s=st();return s?s.get(K()+k,d):d};
const sset=(k,v)=>{const s=st();s&&s.set(K()+k,v)};
const today=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};

let PL=null,F=null,busy=false,tm=0;
function svPl(p){const l=(cfg().servicos||[]).filter(x=>(p.servicos&&p.servicos.length?p.servicos:[p.servico]).includes(x.id));return l.length?{nome:l.map(x=>x.nome).join(' + '),preco:l.reduce((a,x)=>a+(+x.preco||0),0),min:l.reduce((a,x)=>a+(+x.min||0),0)}:null}

/* ---------- estilos (pega as cores de cada tema) ---------- */
const css=`
.cda-card{position:relative;overflow:hidden;padding:18px 16px!important;margin:14px 0;text-align:left}
.cda-card .cda-k{display:inline-flex;align-items:center;gap:6px;font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--acc,var(--gold,#c9a24d))}
.cda-card h3{margin:6px 0 4px;font-family:var(--hd,inherit);font-size:20px;line-height:1.15;color:var(--ink,inherit)}
.cda-card p{margin:0 0 12px;font-size:14px;line-height:1.4;color:var(--mut,#888)}
.cda-card .cda-pr{font-family:var(--hd,inherit);font-size:22px;font-weight:800;color:var(--ink,inherit)}
.cda-card .cda-pr small{font-size:13px;font-weight:600;color:var(--mut,#888)}
.cda-card .cda-row{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.cda-btn{appearance:none;border:0;cursor:pointer;font:inherit;font-weight:800;font-size:15px;padding:13px 18px;border-radius:999px;background:var(--acc,var(--gold,#c9a24d));color:var(--aink,#140c08);box-shadow:0 6px 18px -8px var(--acc,var(--gold,#c9a24d))}
.cda-btn[disabled]{opacity:.45;cursor:default;box-shadow:none}
.cda-btn.cda-sec{background:transparent;color:var(--ink,inherit);border:1.5px solid var(--line,rgba(127,127,127,.35));box-shadow:none}
.cda-card .cda-dts{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 12px}
.cda-card .cda-dts span{font-size:12.5px;font-weight:700;padding:5px 10px;border-radius:999px;background:var(--sf,rgba(127,127,127,.12));color:var(--ink,inherit)}
.cda-ov{position:fixed;inset:0;z-index:9999;background:rgba(5,5,8,.55);display:flex;align-items:flex-end;justify-content:center;animation:cdaF .2s ease}
.cda-box{width:100%;max-width:520px;max-height:92vh;overflow:auto;overscroll-behavior:contain;background:var(--bg,#fff);color:var(--ink,#1d1d1f);border-radius:26px 26px 0 0;padding:18px 18px calc(20px + env(safe-area-inset-bottom));animation:cdaU .32s cubic-bezier(.2,.9,.2,1);font-family:inherit}
@media(min-width:700px){.cda-ov{align-items:center}.cda-box{border-radius:26px}}
@keyframes cdaF{from{opacity:0}}@keyframes cdaU{from{transform:translateY(40px);opacity:0}}
.cda-hd{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:6px}
.cda-hd b{font-family:var(--hd,inherit);font-size:21px}
.cda-x{appearance:none;border:0;background:var(--sf,rgba(127,127,127,.12));color:var(--ink,inherit);width:38px;height:38px;border-radius:50%;font-size:20px;cursor:pointer;flex:none}
.cda-lead{color:var(--mut,#888);font-size:14px;line-height:1.4;margin:0 0 6px}
.cda-l{display:block;font-weight:800;font-size:14px;margin:18px 0 8px}
.cda-l small{font-weight:600;color:var(--mut,#888)}
.cda-pls{display:grid;gap:8px}
.cda-pl{appearance:none;font:inherit;text-align:left;cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:10px;padding:14px;border-radius:16px;background:var(--sf,rgba(127,127,127,.08));color:var(--ink,inherit);border:2px solid transparent}
.cda-pl.on{border-color:var(--acc,var(--gold,#c9a24d))}
.cda-pl b{display:block;font-size:15.5px}.cda-pl small{display:block;color:var(--mut,#888);font-size:12.5px;margin-top:2px}
.cda-pl i{font-style:normal;font-weight:800;white-space:nowrap}
.cda-ch{display:flex;flex-wrap:wrap;gap:7px}
.cda-ch button{appearance:none;font:inherit;cursor:pointer;font-weight:700;font-size:14px;padding:10px 14px;border-radius:999px;background:var(--sf,rgba(127,127,127,.1));color:var(--ink,inherit);border:1.5px solid var(--line,rgba(127,127,127,.25))}
.cda-ch button.on{background:var(--acc,var(--gold,#c9a24d));color:var(--aink,#140c08);border-color:transparent}
.cda-ch.cda-t button{min-width:72px}
.cda-pv{border-radius:18px;background:var(--sf,rgba(127,127,127,.08));padding:12px 14px;margin-top:14px}
.cda-pv>b{display:block;font-size:14px;margin-bottom:6px}
.cda-pv div{display:flex;justify-content:space-between;align-items:center;padding:7px 0;border-top:1px solid var(--line,rgba(127,127,127,.18));font-size:14.5px}
.cda-pv div:first-of-type{border-top:0}
.cda-pv .cda-y{color:#21a366;font-weight:800}.cda-pv .cda-n{color:#e0544b;font-weight:800}
.cda-pv div>span{display:inline;position:static;margin:0;padding:0;background:none;transform:none}
.cda-msg{font-size:13px;color:#e0544b;font-weight:700;margin-top:8px}
.cda-in{display:block;width:100%;box-sizing:border-box;font:inherit;font-size:16px;padding:13px 14px;border-radius:14px;margin-bottom:8px;background:var(--sf,rgba(127,127,127,.08));color:var(--ink,inherit);border:1.5px solid var(--line,rgba(127,127,127,.25));outline:none}
.cda-in:focus{border-color:var(--acc,var(--gold,#c9a24d))}
.cda-ft{position:sticky;bottom:calc(-20px - env(safe-area-inset-bottom));margin:18px -18px calc(-20px - env(safe-area-inset-bottom));padding:12px 18px calc(14px + env(safe-area-inset-bottom));background:var(--bg,#fff);border-top:1px solid var(--line,rgba(127,127,127,.2));display:flex;align-items:center;gap:12px}
.cda-ft .t{flex:1;min-width:0}.cda-ft .t small{display:block;color:var(--mut,#888);font-size:12px}.cda-ft .t b{font-size:18px}
.cda-ok{text-align:center;padding:6px 0 0}
.cda-ok .i{width:64px;height:64px;border-radius:50%;margin:4px auto 10px;display:grid;place-items:center;font-size:30px;background:var(--acc,var(--gold,#c9a24d));color:var(--aink,#140c08)}
.cda-ok h4{font-family:var(--hd,inherit);font-size:22px;margin:0 0 6px}
.cda-pay{margin-top:14px;border-radius:18px;padding:14px;border:1.5px dashed var(--acc,var(--gold,#c9a24d));text-align:left;font-size:14px;line-height:1.45}
.cda-wa{display:flex;align-items:center;justify-content:center;gap:8px;margin-top:10px;width:100%;box-sizing:border-box;text-decoration:none;background:#22c55e!important;color:#fff!important;box-shadow:none}
`;
function addCss(){if(document.getElementById('cda-css'))return;const s=document.createElement('style');s.id='cda-css';s.textContent=css;document.head.appendChild(s)}

/* ---------- dados ---------- */
function minha(){const a=sget('assinatura',null);return a&&a.plano?a:null}
function futuras(){const t=today();return (sget('ags',[])||[]).filter(b=>b.ass&&b.dia>=t).sort((a,b)=>a.dia.localeCompare(b.dia))}
async function carregar(){
  try{const r=await api('/api/assinatura/planos');PL=r.planos||[]}catch(x){PL=[]}
  rerender();
}
function rerender(){try{const S=g('S');const r=g('render');if(typeof r==='function'&&(!S||!S.step))r()}catch(x){}}

/* ---------- cartão na tela inicial ---------- */
function card(){
  if(!PL)return'';
  const a=minha();
  if(a){
    const fx=futuras();
    return `<div class="card cda-card"><span class="cda-k">⭐ Sua assinatura</span>
      <h3>${e(a.nome)}</h3><p>${e(a.servico)} · ${toda(a.wd)} às ${H(a.ini)}</p>
      ${fx.length?`<div class="cda-dts">${fx.slice(0,6).map(b=>`<span>${dCurto(b.dia)}</span>`).join('')}</div>`:''}
      <div class="cda-row"><span class="cda-pr">${R(a.preco)}<small>/mês</small></span>${fx.length<=1&&PL.some(p=>p.id===a.plano)?`<button class="cda-btn" data-cda="renovar">Agendar próximo mês</button>`:''}</div></div>`;
  }
  if(!PL.length)return'';
  const p=PL[0],c=cfg(),sv=svPl(p);
  const avulso=sv?sv.preco*p.visitas:0,eco=avulso>p.preco?avulso-p.preco:0;
  return `<div class="card cda-card"><span class="cda-k">⭐ Assinatura mensal</span>
    <h3>${e(p.nome)}</h3><p>${p.visitas}× ${e(sv?sv.nome:'atendimento')} por mês, sempre no mesmo dia e horário. Você escolhe uma vez e o mês todo já fica agendado.${eco?` <b style="color:var(--ink,inherit)">Economize ${R(eco)}.</b>`:''}</p>
    <div class="cda-row"><span class="cda-pr">${PL.length>1?'<small>a partir de </small>':''}${R(p.preco)}<small>/mês</small></span><button class="cda-btn" data-cda="abrir">Quero assinar</button></div></div>`;
}

/* ---------- formulário ---------- */
function abrir(ren){
  const c=cfg(),a=minha();
  if(ren&&a){const fx=sget('ags',[]).filter(b=>b.ass).map(b=>b.dia).sort();F={plano:a.plano,pro:a.pro||0,wd:a.wd,ini:a.ini,ren:true,depois:fx.length?fx[fx.length-1]:'',pv:null,ok:false}}
  else F={plano:PL[0].id,pro:0,wd:null,ini:null,ren:false,depois:'',pv:null,ok:false};
  F.nome=(g('S')||{}).nome||sget('nome','');F.tel=(g('S')||{}).tel||sget('tel','');
  addCss();
  let ov=document.getElementById('cda-ov');
  if(!ov){ov=document.createElement('div');ov.id='cda-ov';ov.className='cda-ov';document.body.appendChild(ov);ov.addEventListener('click',ev=>{if(ev.target===ov)fechar()})}
  document.documentElement.style.overflow='hidden';
  desenhar();if(F.wd!=null&&F.ini!=null)previa();
}
function fechar(){const ov=document.getElementById('cda-ov');ov&&ov.remove();document.documentElement.style.overflow='';rerender()}
const plano=()=>PL.find(p=>p.id===F.plano)||PL[0];
function horarios(wd){
  const c=cfg(),p=plano(),sv=svPl(p),min=sv?sv.min:30,passo=c.passo||30;
  const per=(c.horario||{})[wd]||[],out=[];
  for(const[a,z]of per)for(let m=a;m+min<=z;m+=passo)out.push(m);
  return out;
}
function diasAbertos(){const c=cfg();return [1,2,3,4,5,6,0].filter(d=>((c.horario||{})[d]||[]).length)}
function desenhar(){
  const ov=document.getElementById('cda-ov');if(!ov)return;
  const c=cfg(),p=plano(),sv=svPl(p),pros=c.pros||[];
  if(F.ok){ov.innerHTML=`<div class="cda-box" role="dialog" aria-modal="true">${sucesso()}</div>`;return}
  const hs=F.wd!=null?horarios(F.wd):[];
  const todos=F.pv&&F.pv.every(x=>x.ok),ruins=F.pv?F.pv.filter(x=>!x.ok):[];
  const pode=todos&&F.nome.trim().length>=2&&F.tel.replace(/\D/g,'').length>=10&&!busy;
  ov.innerHTML=`<div class="cda-box" role="dialog" aria-modal="true" aria-label="Assinatura mensal">
   <div class="cda-hd"><b>${F.ren?'Agendar próximo mês':'Assinatura mensal'}</b><button class="cda-x" data-cda="fechar" aria-label="Fechar">×</button></div>
   <p class="cda-lead">${F.ren?'Confirme o dia e o horário e as próximas visitas já ficam agendadas.':`Escolha o dia da semana e o horário fixos. As ${p.visitas} visitas do mês já ficam agendadas para você.`}</p>
   ${PL.length>1&&!F.ren?`<span class="cda-l">Plano</span><div class="cda-pls">${PL.map(x=>{const s=svPl(x);return `<button class="cda-pl ${x.id===F.plano?'on':''}" data-cda="plano" data-v="${x.id}"><span><b>${e(x.nome)}</b><small>${x.visitas}× ${e(s?s.nome:'')} por mês${x.descricao?' · '+e(x.descricao):''}</small></span><i>${R(x.preco)}/mês</i></button>`}).join('')}</div>`
     :`<div class="cda-pls" style="margin-top:12px"><div class="cda-pl on"><span><b>${e(p.nome)}</b><small>${p.visitas}× ${e(sv?sv.nome:'')} por mês</small></span><i>${R(p.preco)}/mês</i></div></div>`}
   ${pros.length>1?`<span class="cda-l">Profissional</span><div class="cda-ch"><button class="${!F.pro?'on':''}" data-cda="pro" data-v="0">Sem preferência</button>${pros.map(x=>`<button class="${F.pro===x.id?'on':''}" data-cda="pro" data-v="${x.id}">${e(x.nome)}</button>`).join('')}</div>`:''}
   <span class="cda-l">Qual dia da semana?</span>
   <div class="cda-ch">${diasAbertos().map(d=>`<button class="${F.wd===d?'on':''}" data-cda="wd" data-v="${d}">${DS[d]}</button>`).join('')}</div>
   ${F.wd!=null?`<span class="cda-l">Qual horário? <small>· ${toda(F.wd)}</small></span><div class="cda-ch cda-t">${hs.map(m=>`<button class="${F.ini===m?'on':''}" data-cda="ini" data-v="${m}">${H(m)}</button>`).join('')||'<span class="cda-lead">Sem horários neste dia.</span>'}</div>`:''}
   ${F.ini!=null?`<div class="cda-pv"><b>Seus horários${F.ren?' do próximo mês':''}</b>${F.pv?F.pv.map(x=>`<div><span>${dCurto(x.dia)} · ${H(F.ini)}</span>${x.ok?'<span class="cda-y">✓ livre</span>':`<span class="cda-n">${x.motivo==='fechado'?'fechado':x.motivo==='fora do prazo'?'indisponível':'ocupado'}</span>`}</div>`).join(''):'<div><span>Verificando a agenda…</span></div>'}
     ${ruins.length?`<p class="cda-msg">Esse horário não está livre em ${ruins.length===1?'um dos dias':'alguns dias'}. Escolha outro horário ou dia da semana.</p>`:''}</div>`:''}
   ${todos?`<span class="cda-l">Seus dados</span><input class="cda-in" id="cda-n" placeholder="Seu nome" autocomplete="name" value="${e(F.nome)}"><input class="cda-in" id="cda-t" placeholder="WhatsApp com DDD" inputmode="tel" autocomplete="tel" value="${e(F.tel)}">`:''}
   <div class="cda-ft"><div class="t"><small>${p.visitas} visitas · ${e(sv?sv.nome:'')}</small><b>${R(p.preco)}/mês</b></div><button class="cda-btn" data-cda="assinar" ${pode?'':'disabled'}>${busy?'Agendando…':F.ren?'Agendar':'Assinar'}</button></div>
  </div>`;
  const n=document.getElementById('cda-n'),t=document.getElementById('cda-t');
  const upd=()=>{F.nome=n.value;F.tel=t.value;const b=ov.querySelector('[data-cda=assinar]');b.disabled=!(F.nome.trim().length>=2&&F.tel.replace(/\D/g,'').length>=10&&!busy)};
  n&&n.addEventListener('input',upd);t&&t.addEventListener('input',upd);
}
async function previa(){
  const id=++tm;F.pv=null;desenhar();
  try{
    const q=new URLSearchParams({plano:F.plano,wd:F.wd,ini:F.ini,profissional:F.pro||0});if(F.depois)q.set('depois',F.depois);
    const r=await api('/api/assinatura/previa?'+q);if(id!==tm)return;F.pv=r.datas;
  }catch(x){if(id!==tm)return;F.pv=[];toastM(x.message)}
  desenhar();
  const box=document.querySelector('.cda-box .cda-pv');box&&box.scrollIntoView({behavior:'smooth',block:'nearest'});
}
async function assinar(){
  if(busy)return;busy=true;desenhar();
  try{
    const r=await api('/api/assinar',{plano:F.plano,wd:F.wd,ini:F.ini,profissional:F.pro||0,depois:F.depois||'',nome:F.nome.trim(),tel:F.tel,push:g('PUSH')||null});
    sset('nome',F.nome.trim());sset('tel',F.tel);
    const p=plano(),pros=cfg().pros||[];
    const novos=r.agendamentos.map(a=>({id:String(a.id),dia:a.dia,ini:a.ini,min:a.min,svcs:a.svcs,total:0,nome:F.nome.trim(),tel:F.tel,pro:pros.length>1?a.profissional:'',ass:1}));
    sset('ags',[...(sget('ags',[])||[]),...novos]);
    sset('assinatura',{plano:p.id,nome:r.plano,preco:r.preco,wd:r.wd,ini:r.ini,pro:F.pro||0,servico:r.servico});
    try{const O=g('OCC');if(O)novos.forEach(b=>{(O[b.dia]=O[b.dia]||[]).push({ini:b.ini,min:b.min,pro:(pros.find(x=>x.nome===b.pro)||{}).id||0})})}catch(x){}
    F.ok=r;F.novos=novos;
  }catch(x){toastM(x.message);if(x.status===409)previa()}
  busy=false;desenhar();
}
function sucesso(){
  const c=cfg(),r=F.ok,primeiro=(F.nome||'').trim().split(' ')[0];
  const msg=`Olá! Sou ${F.nome.trim()} e ${r.renovacao?'agendei mais um mês da':'assinei a'} assinatura ${r.plano} (${R(r.preco)}/mês) pelo app: ${toda(r.wd)} às ${H(r.ini)}. Como faço o pagamento?`;
  return `<div class="cda-hd"><span></span><button class="cda-x" data-cda="fechar" aria-label="Fechar">×</button></div>
   <div class="cda-ok"><div class="i">✓</div><h4>${r.renovacao?'Próximo mês agendado!':'Assinatura feita!'}</h4><p class="cda-lead">${e(primeiro)}, seus horários de ${e(r.servico)} ${toda(r.wd)} às ${H(r.ini)}:</p></div>
   <div class="cda-pv">${F.novos.map(a=>`<div><span>${dCurto(a.dia)} · ${H(a.ini)}</span><span class="cda-y">✓ agendado</span></div>`).join('')}</div>
   ${r.renovacao?'':`<div class="cda-pay"><b>Pagamento: ${R(r.preco)}/mês</b><br>É feito direto com ${e(String(c.nome||'o estabelecimento').replace(/\.$/,''))}. Combine pelo WhatsApp ou pague no seu primeiro atendimento.</div>`}
   ${c.whatsapp?`<a class="cda-btn cda-wa" href="https://wa.me/${e(String(c.whatsapp).replace(/\D/g,''))}?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener">Falar no WhatsApp</a>`:''}
   <button class="cda-btn cda-sec" style="width:100%;margin-top:8px" data-cda="fechar">Fechar</button>`;
}
function toastM(m){try{const t=g('toast');if(typeof t==='function')return t(m)}catch(x){}alert(m)}

/* ---------- eventos ---------- */
document.addEventListener('click',ev=>{
  const t=ev.target.closest('[data-cda]');if(!t)return;
  ev.preventDefault();ev.stopPropagation();
  const a=t.dataset.cda,v=t.dataset.v!=null?+t.dataset.v:null;
  if(a==='abrir')abrir(false);
  else if(a==='renovar')abrir(true);
  else if(a==='fechar')fechar();
  else if(a==='plano'){F.plano=v;F.ini=null;F.pv=null;desenhar()}
  else if(a==='pro'){F.pro=v;if(F.ini!=null)previa();else desenhar()}
  else if(a==='wd'){F.wd=v;F.ini=null;F.pv=null;desenhar()}
  else if(a==='ini'){F.ini=v;previa()}
  else if(a==='assinar')assinar();
},true);
document.addEventListener('keydown',ev=>{if(ev.key==='Escape'&&document.getElementById('cda-ov'))fechar()});

W.CDAss={card,abrir,carregar};
addCss();
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',carregar);else setTimeout(carregar,0);
})();
