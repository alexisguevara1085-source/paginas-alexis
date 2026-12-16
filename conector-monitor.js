/* =====================================================================
   CONECTOR DEL MONITOR DOCENTE · Prof. Gilber Alexis Guevara Matabanchoy
   Conecta CUALQUIER app HTML con el Monitor docente (la misma hoja central).

   USO MÁS SIMPLE (una sola línea antes de </body>):
     <script src="conector-monitor.js" data-app="Nombre de mi app"></script>
   · Si la app no pide el nombre, el conector muestra una tarjeta para escribir
     nombre y apellido, grado y código (número de lista).
   · Envía: ingreso, presencia cada 15 s, salidas a otra app y regresos,
     inactividad, salida al cerrar y el botón ✋ Ayuda (con aviso "tu profe va
     en camino" cuando el docente pulsa "Ya voy" en el monitor).

   OPCIONES (atributos del <script>):
     data-app="Mi app"          nombre que verás en el monitor
     data-hoja="https://…/exec" URL del Apps Script (o pégala abajo en HOJA_URL)
     data-pedir-nombre="no"     si tu app ya pide el nombre (usa identificar())
     data-ayuda="no"            oculta el botón ✋ Ayuda
     data-boton="#mi-boton"     usa un botón que ya existe en tu app como botón de ayuda

   API OPCIONAL PARA LA APP (para enviar respuestas y no solo presencia):
     MonitorDocente.identificar({ nombre, grado, codigo })
     MonitorDocente.respuesta({ ok: true, ejercicio: '2/3 + 1/6', respuesta: '5/6', error: '', seccion: 'Suma', actividad: 'Práctica' })
     MonitorDocente.lugar('Sección', 'Actividad')
     MonitorDocente.evento('nombre_evento', { resultado: '…' })
   ===================================================================== */
(function () {
  'use strict';
  // Pega aquí la URL de tu Apps Script (termina en /exec) si no la pones en data-hoja ni en el enlace ?hoja=
  var HOJA_URL = 'https://script.google.com/macros/s/AKfycbxSSp17gUAbCojBiHBI2q94tK4THChA3-klxtGmrKBMLJAFi3WrfTjqbYCHT_T-9JUw/exec';

  var me = document.currentScript || {};
  // También se puede configurar antes de cargar el conector: window.MONITOR_CONFIG = { app: 'Mi app', hoja: 'https://…/exec', pedirNombre: 'no', ayuda: 'si' }
  var CONF = window.MONITOR_CONFIG || {};
  var attr = function (k, d) {
    var c = { 'data-app': CONF.app, 'data-hoja': CONF.hoja, 'data-pedir-nombre': CONF.pedirNombre, 'data-ayuda': CONF.ayuda, 'data-boton': CONF.boton }[k];
    return (c !== undefined && c !== '' ? String(c) : '') || (me.getAttribute && me.getAttribute(k)) || d;
  };
  var Q = new URLSearchParams(location.search);
  var APP = attr('data-app', window.MONITOR_APP || document.title || 'Mi app');
  var slug = APP.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-');
  var ls = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  };
  var url = (Q.get('hoja') || '').trim();
  if (url) ls.set('monitor:hoja', url);
  url = url || attr('data-hoja', '') || HOJA_URL || ls.get('monitor:hoja') || ls.get('factorizacion:hoja') || ls.get('fracciones:hoja') || '';

  var M = {
    app: APP, url: url.trim(), key: 'monitor:pendientes:' + slug, busy: false, fails: 0, started: false,
    nombre: '', grado: '', codigo: '', seccion: 'Inicio', actividad: '',
    away: false, awayAt: 0, vecesFuera: 0, tiempoFuera: 0, tActivo: 0, lastAct: Date.now(), idle: false, blurT: null,
    respondidas: 0, correctas: 0, ayudas: 0,
    dispositivo: /Mobi|Android|iPhone|iPad|Tablet/i.test(navigator.userAgent) ? 'celular o tableta' : 'computador',
    sesion: (function () { try { var s = sessionStorage.getItem('monitor:sesion:' + slug); if (!s) { s = Math.random().toString(36).slice(2, 9); sessionStorage.setItem('monitor:sesion:' + slug, s); } return s; } catch (e) { return Math.random().toString(36).slice(2, 9); } })()
  };

  /* ---------- Cola de envío (sobrevive a recargas y a la falta de internet) ---------- */
  function cola() { try { return JSON.parse(ls.get(M.key) || '[]'); } catch (e) { return []; } }
  function guardar(a) { ls.set(M.key, JSON.stringify(a.slice(-600))); }
  function fila(evento, o) {
    var r = { fecha: new Date().toISOString(), app: M.app, evento: evento, estudiante: M.nombre, grado: M.grado, codigo: M.codigo,
      seccion: M.seccion, leccion: M.actividad, sesion: M.sesion, dispositivo: M.dispositivo };
    for (var k in (o || {})) if (o[k] !== undefined) r[k] = o[k];
    return r;
  }
  function pulsoFila() {
    return fila('pulso', { estado: M.away ? 'fuera' : M.idle ? 'inactivo' : 'activo', respondidas: M.respondidas, correctas: M.correctas,
      tiempoActivo: M.tActivo, vecesFuera: M.vecesFuera, tiempoFuera: M.tiempoFuera + (M.away ? Math.round((Date.now() - M.awayAt) / 1000) : 0) });
  }
  function encolar(r, urgente) { if (!M.url || !M.started) return; var a = cola(); a.push(r); guardar(a); if (urgente) pulso(true); }
  function pulso(ya) { if (!M.url || !M.started) return; var a = cola().filter(function (r) { return r.evento !== 'pulso'; }); a.push(pulsoFila()); guardar(a); if (ya) enviar(); }
  function enviar() {
    if (!M.url || M.busy) return;
    var a = cola(); if (!a.length || navigator.onLine === false) return;
    M.busy = true; var lote = a.slice(0, 40);
    fetch(M.url, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ rows: lote }) })
      .then(function () { guardar(cola().slice(lote.length)); M.fails = 0; })
      .catch(function () { M.fails++; })
      .then(function () { M.busy = false; if (cola().length && navigator.onLine !== false) setTimeout(enviar, M.fails ? Math.min(30000, 2000 * M.fails) : 400); });
  }

  /* ---------- Atención: salir a otra app, volver, inactividad ---------- */
  function salir(motivo) {
    if (!M.started || M.away) return;
    M.away = true; M.awayAt = Date.now(); M.vecesFuera++;
    encolar(fila('salio_app', { resultado: motivo }), true);
  }
  function volver() {
    if (!M.started || !M.away) return;
    var dt = Math.round((Date.now() - M.awayAt) / 1000); M.away = false; M.tiempoFuera += dt; M.lastAct = Date.now();
    encolar(fila('volvio_app', { tiempo: dt, resultado: 'estuvo fuera ' + dt + ' s' }), true);
    if (dt >= 5) aviso('👀 Volviste a la app después de ' + (dt < 60 ? dt + ' s' : Math.round(dt / 60) + ' min') + '. Tu profe ve cuándo sales.', 'amb', 4500);
  }
  document.addEventListener('visibilitychange', function () { if (document.hidden) salir('cambió de pestaña o de app'); else volver(); });
  window.addEventListener('blur', function () { clearTimeout(M.blurT); M.blurT = setTimeout(function () { if (!document.hasFocus()) salir('otra ventana'); }, 4000); });
  window.addEventListener('focus', function () { clearTimeout(M.blurT); volver(); });
  ['pointerdown', 'keydown', 'touchstart', 'scroll'].forEach(function (t) {
    window.addEventListener(t, function () { M.lastAct = Date.now(); if (M.idle) { M.idle = false; pulso(true); } }, { passive: true, capture: true });
  });
  setInterval(function () {
    if (!M.started || M.away) return; M.tActivo += 5;
    if (!M.idle && Date.now() - M.lastAct > 90000) { M.idle = true; pulso(true); }
  }, 5000);
  setInterval(function () { pulso(false); }, 15000);
  setInterval(enviar, 8000);
  window.addEventListener('online', enviar);
  window.addEventListener('pagehide', function () {
    if (!M.url || !M.started) return;
    var a = cola().filter(function (r) { return r.evento !== 'pulso'; }); a.push(fila('salida', { resultado: 'cerró la app' })); a.push(pulsoFila());
    try { if (navigator.sendBeacon(M.url, new Blob([JSON.stringify({ rows: a.slice(-40) })], { type: 'text/plain;charset=utf-8' }))) guardar([]); else guardar(a); } catch (e) { guardar(a); }
  });

  /* ---------- Estilos e interfaz mínima ---------- */
  var css = '.mdk-av{position:fixed;left:50%;top:14px;transform:translateX(-50%);width:max-content;z-index:2147483000;max-width:92vw;padding:12px 18px;border-radius:14px;font:800 15px/1.35 "Nunito","Segoe UI",system-ui,sans-serif;color:#fff;background:#0E7C86;box-shadow:0 10px 30px rgba(0,0,0,.25);animation:mdkIn .35s}' +
    '.mdk-av.amb{background:#B45309}.mdk-av.ok{background:#16A34A}.mdk-av.voy{background:#12304A;font-size:17px}' +
    '@keyframes mdkIn{from{opacity:0;transform:translate(-50%,-14px)}}' +
    '.mdk-help{position:fixed;right:14px;bottom:14px;z-index:2147482000;border:none;border-radius:999px;padding:12px 16px;font:900 15px "Nunito","Segoe UI",system-ui,sans-serif;background:#E11D48;color:#fff;box-shadow:0 8px 22px rgba(225,29,72,.4);cursor:pointer}' +
    '.mdk-help.esp,.mdk-esp{background:#F59E0B!important;color:#fff!important}.mdk-help.voy,.mdk-voy{background:#12304A!important;color:#fff!important}' +
    '.mdk-ov{position:fixed;inset:0;z-index:2147483100;background:rgba(9,25,40,.6);display:grid;place-items:center;padding:16px;font-family:"Nunito","Segoe UI",system-ui,sans-serif}' +
    '.mdk-card{background:#fff;border-radius:20px;padding:22px;width:min(420px,100%);box-shadow:0 20px 50px rgba(0,0,0,.3)}' +
    '.mdk-card h3{margin:0 0 4px;color:#12304A;font-size:22px}.mdk-card p{margin:0 0 12px;color:#5B6B7A;font-weight:700;font-size:14px}' +
    '.mdk-card label{display:block;font-weight:800;color:#5B6B7A;font-size:13px;margin:10px 0 4px}' +
    '.mdk-card input{width:100%;box-sizing:border-box;padding:11px 12px;border:2px solid #D5DEE6;border-radius:12px;font-weight:700;font-size:16px;font-family:inherit}' +
    '.mdk-card .row{display:flex;gap:10px}.mdk-card .row>div{flex:1}' +
    '.mdk-card button{margin-top:16px;width:100%;border:none;border-radius:12px;padding:13px;font-weight:900;font-size:16px;font-family:inherit;background:#0E7C86;color:#fff;cursor:pointer}' +
    '.mdk-bad{border-color:#E11D48!important;animation:mdkSh .4s}@keyframes mdkSh{25%{transform:translateX(-6px)}75%{transform:translateX(6px)}}';
  function ponerCSS() { if (document.getElementById('mdk-css')) return; var s = document.createElement('style'); s.id = 'mdk-css'; s.textContent = css; document.head.appendChild(s); }
  var avT;
  function aviso(txt, cls, ms) {
    ponerCSS(); var d = document.getElementById('mdk-av'); if (!d) { d = document.createElement('div'); d.id = 'mdk-av'; document.body.appendChild(d); }
    d.className = 'mdk-av ' + (cls || ''); d.textContent = txt; d.style.display = '';
    clearTimeout(avT); if (ms) avT = setTimeout(function () { d.style.display = 'none'; }, ms);
  }

  /* ---------- Botón ✋ Ayuda + "tu profe va en camino" ---------- */
  var AV = { t: null, hasta: 0, visto: false, estado: '' }, btn = null, propio = false, txt0 = '✋ Ayuda';
  function botonAyuda() {
    if (attr('data-ayuda', 'si') === 'no' || !M.url || btn) return;
    ponerCSS();
    var sel = attr('data-boton', ''), b = sel && document.querySelector(sel);
    if (b) { btn = b; propio = true; txt0 = b.textContent; b.hidden = false; b.classList.remove('hidden'); }
    else { btn = document.createElement('button'); btn.className = 'mdk-help'; btn.type = 'button'; btn.textContent = txt0; document.body.appendChild(btn); }
    btn.title = 'Avisarle a tu profe que necesitas ayuda';
    btn.addEventListener('click', function () { pedirAyuda(typeof CONF.ejercicio === 'function' ? CONF.ejercicio() : ''); });
  }
  function estadoBoton(e, t) {
    if (!btn) return;
    if (propio) { btn.classList.toggle('mdk-esp', e === 'esp'); btn.classList.toggle('mdk-voy', e === 'voy'); }
    else btn.className = 'mdk-help' + (e ? ' ' + e : '');
    btn.textContent = t || txt0;
  }
  function pedirAyuda(ejercicio) {
    if (!M.started) return;
    M.ayudas++; encolar(fila('ayuda', { ejercicio: ejercicio || '', resultado: 'pidió ayuda' }), true);
    aviso('✋ Le avisamos a tu profe. Sigue intentando mientras llega.', 'amb', 4500);
    estadoBoton('esp', '⏳ Esperando');
    esperarAviso();
  }
  function esperarAviso() {
    clearInterval(AV.t); AV.hasta = Date.now() + 15 * 60000; AV.visto = false; AV.estado = 'espera';
    AV.t = setInterval(consultar, 7000); setTimeout(consultar, 3000);
  }
  function terminarAyuda(txt) {
    clearInterval(AV.t); AV.estado = '';
    estadoBoton('', '');
    var d = document.getElementById('mdk-av'); if (d && /voy/.test(d.className)) d.style.display = 'none';
    if (txt) aviso(txt, 'ok', 3500);
  }
  function consultar() {
    if (Date.now() > AV.hasta) return terminarAyuda('');
    var cb = 'mdk_' + Math.random().toString(36).slice(2), s = document.createElement('script');
    var fin = function () { try { delete window[cb]; } catch (e) { window[cb] = undefined; } if (s.parentNode) s.remove(); };
    window[cb] = function (d) {
      fin(); if (!d || !d.ok) { if (d && d.error) { clearInterval(AV.t); setTimeout(function () { terminarAyuda(''); }, 60000); } return; }
      if (d.estado === 'espera' || d.estado === 'voy') AV.visto = true;
      if (d.estado === 'voy' && AV.estado !== 'voy') {
        aviso('🚶 ¡Tu profe va en camino a tu puesto!', 'voy', 0);
        estadoBoton('voy', '🚶 Ya viene');
        try { navigator.vibrate && navigator.vibrate(200); } catch (e) {}
      }
      if (d.estado === 'ok' && AV.visto) return terminarAyuda('✅ Tu profe marcó tu ayuda como atendida.');
      AV.estado = d.estado || AV.estado;
    };
    s.onerror = fin; setTimeout(fin, 12000);
    s.src = M.url + (M.url.indexOf('?') >= 0 ? '&' : '?') + 'accion=aviso&sesion=' + encodeURIComponent(M.sesion) + '&callback=' + cb + '&_=' + Date.now();
    document.head.appendChild(s);
  }

  /* ---------- Identificación ---------- */
  function iniciar() {
    if (M.started) return; M.started = true; M.lastAct = Date.now();
    encolar(fila('ingreso', { resultado: 'entró a ' + M.app }), true);
    botonAyuda();
  }
  function identificar(o) {
    o = o || {};
    M.nombre = String(o.nombre || o.estudiante || '').trim().replace(/\s+/g, ' ');
    M.grado = String(o.grado || '').trim().replace(/^grado\s*/i, '').toUpperCase();
    M.codigo = String(o.codigo || '').trim();
    ls.set('monitor:yo', JSON.stringify({ n: M.nombre, g: M.grado, c: M.codigo }));
    if (M.nombre) iniciar();
  }
  function tarjeta() {
    ponerCSS(); var yo = {}; try { yo = JSON.parse(ls.get('monitor:yo') || '{}'); } catch (e) {}
    var ov = document.createElement('div'); ov.className = 'mdk-ov';
    ov.innerHTML = '<form class="mdk-card"><h3>👋 ¡Hola!</h3><p>Escribe tus datos para que tu profe sepa que estás en <b></b>.</p>' +
      '<label>Nombre y apellido</label><input name="n" autocomplete="off" placeholder="Ej.: Ana Sofía Bravo">' +
      '<div class="row"><div><label>Grado</label><input name="g" autocomplete="off" placeholder="9A" maxlength="8"></div>' +
      '<div><label>Código (n.º de lista)</label><input name="c" autocomplete="off" inputmode="numeric" placeholder="15" maxlength="12"></div></div>' +
      '<button type="submit">Entrar ✓</button></form>';
    ov.querySelector('b').textContent = M.app;
    var f = ov.querySelector('form'); f.n.value = yo.n || ''; f.g.value = yo.g || Q.get('grado') || ''; f.c.value = yo.c || '';
    f.onsubmit = function (e) {
      e.preventDefault(); var n = f.n.value.trim();
      if (n.length < 3 || !/\s/.test(n)) { f.n.classList.remove('mdk-bad'); void f.n.offsetWidth; f.n.classList.add('mdk-bad'); f.n.focus(); return; }
      identificar({ nombre: n, grado: f.g.value, codigo: f.c.value }); ov.remove();
    };
    document.body.appendChild(ov); setTimeout(function () { f.n.focus(); }, 50);
  }

  /* ---------- API pública ---------- */
  window.MonitorDocente = {
    identificar: identificar,
    lugar: function (seccion, actividad) { M.seccion = seccion || ''; M.actividad = actividad || ''; pulso(false); },
    respuesta: function (o) {
      o = o || {}; var ok = o.ok === true || Number(o.acierto) === 1;
      M.respondidas++; if (ok) M.correctas++;
      if (o.seccion !== undefined) M.seccion = o.seccion; if (o.actividad !== undefined) M.actividad = o.actividad;
      encolar(fila('respuesta', { resultado: ok ? 'Correcto' : 'Incorrecto', acierto: ok ? 1 : 0, ejercicio: o.ejercicio || '', respuesta: o.respuesta || '', error: o.error || '', nivel: o.nivel || '' }), false);
    },
    evento: function (nombre, o) {
      o = o || {};
      if (o.seccion !== undefined) M.seccion = o.seccion; if (o.leccion !== undefined) M.actividad = o.leccion;
      if (nombre === 'respuesta') { M.respondidas++; if (Number(o.acierto) === 1) M.correctas++; }
      encolar(fila(nombre, o), nombre === 'ayuda' || nombre === 'ingreso');
    },
    ayuda: pedirAyuda,
    configurar: function (o) { if (o && o.url) { M.url = String(o.url).trim(); botonAyuda(); } if (o && o.app) M.app = o.app; },
    pendientes: function () { return cola(); },
    enviarYa: function () { pulso(true); },
    get conectado() { return !!M.url; },
    get sesion() { return M.sesion; }
  };

  function arrancar() {
    if (!M.url) return; // sin URL de la hoja, el conector no hace nada
    if (attr('data-pedir-nombre', 'si') !== 'no') setTimeout(function () { if (!M.started) tarjeta(); }, 600);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', arrancar); else arrancar();
})();
