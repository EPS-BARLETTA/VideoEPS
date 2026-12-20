/* Module « Carnet de bord » pour les applications où l'on tape le prénom d'un élève · version 1.1
 *
 * À charger dans chaque page, juste après carnet-bridge.js et avant le code de l'application.
 *
 * Application ouverte seule : ce fichier ne fait rien.
 * Application ouverte depuis le carnet :
 *   - les cases « prénom » ouvrent la liste de la classe (absents et dispensés grisés) ou les groupes ;
 *   - un résultat donné à un groupe part dans la fiche de chaque membre présent ;
 *   - le travail en cours est gardé par le carnet, à part des données de l'application autonome.
 *
 *   CarnetKit.slots([{input: '#prenom', classe: '#classe', label: 'Coureur 1'}])
 *   CarnetKit.run()                                  nouveau passage (nouvelle course, nouveau match…)
 *   CarnetKit.result('Coureur 1', 'résumé', {badges, details})
 *
 * Applications qui gardent une liste d'observations ou de matchs dans localStorage :
 *   CarnetKit.onSave(() => CarnetKit.sync('match', [{who, key, summary, badges, details}]))
 *   La liste est complète à chaque appel : ce qui change est corrigé, ce qui disparaît est retiré du bilan.
 */
(function () {
  'use strict';
  var script = document.currentScript, keep = ((script && script.dataset.keep) || '').split(',').filter(Boolean);
  var MARK = 'carnet-kit:', PREFIX = 'carnet·' + location.pathname.split('/')[1] + '·';
  var real = null, info = null, ready = false, pushTimer = null, slots = [], groupFns = [], idle = function () {};
  var Kit = window.CarnetKit = {on: false, slots: idle, run: idle, result: idle, pick: function () { return Promise.resolve(null); }, students: [], groups: function () { return []; }, onGroups: idle, who: function () { return null; }, assign: idle, person: idle, sync: idle, settle: idle, onSave: idle, resolve: function () { return null; }, get: function (k, d) { return d; }, put: idle};
  if (!window.Carnet || !window.Carnet.embedded) return;
  // Affichée dans un autre site que le carnet, l'application reste autonome.
  var above = location.ancestorOrigins;
  if (above && above.length && !/^https:\/\/([a-z0-9-]+\.)*carnetepsconnect[a-z0-9-]*\.vercel\.app$|^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(above[0])) return;
  try { real = window.sessionStorage; real.getItem('x'); } catch (e) { return; }

  var names = function () { var a = []; for (var i = 0; i < real.length; i++) if (real.key(i).indexOf(PREFIX) === 0) a.push(real.key(i)); return a; };
  var read = function (key, fallback) { try { return JSON.parse(real.getItem(PREFIX + key)) || fallback; } catch (e) { return fallback; } };
  var write = function (key, value) { real.setItem(PREFIX + key, JSON.stringify(value)); };

  // ---------- Premier affichage : recevoir la classe, remettre le travail du jour, puis recharger ----------
  if (window.name.indexOf(MARK) !== 0) {
    var cover = document.createElement('div');
    cover.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#edf6f2;color:#163f35;display:grid;place-items:center;font:650 20px system-ui';
    cover.textContent = 'Réception de la classe…';
    document.documentElement.appendChild(cover);
    // En attendant la réponse, l'application n'écrit pas dans ses propres données : tout est rejoué si le carnet ne répond pas.
    var proto = Storage.prototype, held = [], kept = {setItem: proto.setItem, removeItem: proto.removeItem, clear: proto.clear};
    Object.keys(kept).forEach(function (m) { proto[m] = function () { held.push([this, m, arguments]); }; });
    var release = function () { Object.keys(kept).forEach(function (m) { proto[m] = kept[m]; }); };
    var alone = function () { if (!held) return; release(); held.forEach(function (h) { kept[h[1]].apply(h[0], h[2]); }); held = null; cover.remove(); };
    var giveUp = setTimeout(alone, 3000);
    window.Carnet.context().then(function (classe) {
      if (!held) return;
      clearTimeout(giveUp); release(); held = null;
      names().forEach(function (k) { real.removeItem(k); });
      var state = classe.state && classe.state.kit === 1 ? classe.state : null;
      if (state) Object.keys(state.data).forEach(function (k) {
        // Autre séance : seuls les réglages sont repris, jamais les résultats d'un autre jour.
        if (state.date === classe.date || keep.indexOf(k.slice(2)) >= 0 || (keep.length && /^k:(names|app·)/.test(k))) real.setItem(PREFIX + k, state.data[k]);
      });
      write('info', {newDay: !!state && state.date !== classe.date, date: classe.date, className: classe.class.name, students: classe.students, groups: classe.groups || []});
      // Plus aucune écriture avant le rechargement.
      window.name = MARK + Date.now();
      Object.keys(kept).forEach(function (m) { proto[m] = function () {}; });
      location.reload();
    }, alone);
    return;
  }

  // ---------- Application branchée sur le carnet ----------
  info = read('info', null);
  if (!info) { window.name = ''; return; }
  function Memory(tag) { this.tag = tag; }
  Memory.prototype = {
    getItem: function (k) { return real.getItem(PREFIX + this.tag + k); },
    setItem: function (k, v) { real.setItem(PREFIX + this.tag + k, String(v)); later(); },
    removeItem: function (k) { real.removeItem(PREFIX + this.tag + k); later(); },
    keys: function () { var p = PREFIX + this.tag; return names().filter(function (k) { return k.indexOf(p) === 0; }).map(function (k) { return k.slice(p.length); }); },
    key: function (i) { var k = this.keys()[i]; return k === undefined ? null : k; },
    clear: function () { var me = this; this.keys().forEach(function (k) { me.removeItem(k); }); },
    get length() { return this.keys().length; }
  };
  // « l: » stockage durable de l'application, « s: » stockage de l'onglet, « k: » ce module.
  var local = new Memory('l:'), tab = new Memory('s:'), own = new Memory('k:');
  Object.defineProperty(window, 'localStorage', {configurable: true, get: function () { return local; }});
  Object.defineProperty(window, 'sessionStorage', {configurable: true, get: function () { return tab; }});
  var get = function (k, d) { try { return JSON.parse(own.getItem(k)) || d; } catch (e) { return d; } };
  var put = function (k, v) { own.setItem(k, JSON.stringify(v)); };

  function push() {
    clearTimeout(pushTimer); pushTimer = null;
    var data = {};
    names().forEach(function (k) { k = k.slice(PREFIX.length); if (/^[lsk]:/.test(k)) data[k] = real.getItem(PREFIX + k); });
    return window.Carnet.storage.set({kit: 1, date: info.date, data: data}).then(function () { real.removeItem(PREFIX + 'late'); });
  }
  function later() {
    real.setItem(PREFIX + 'late', '1');
    if (saveFns.length && !saveTimer) saveTimer = setTimeout(saved, 250);
    if (ready && !pushTimer) pushTimer = setTimeout(function () { push().catch(function (e) { window.Carnet.toast('Travail en cours non gardé · ' + e.message).catch(idle); }); }, 700);
  }

  // Dans le carnet, une page d'impression ou un QR de l'application s'ouvre par-dessus, avec les mêmes données.
  var openWindow = window.open;
  window.open = function (url) {
    var to; try { to = new URL(url, location.href); } catch (e) { to = null; }
    if (!url || !to || to.origin !== location.origin) return openWindow.apply(window, arguments);
    var dlg = document.createElement('dialog'), bar = document.createElement('div'), view = document.createElement('iframe');
    dlg.className = 'ck-page';
    dlg.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;max-width:none;max-height:none;margin:0;padding:0;border:0;background:#fff;box-sizing:border-box';
    bar.style.cssText = 'height:60px;box-sizing:border-box;display:flex;gap:8px;padding:6px 10px;background:#edf6f2';
    view.style.cssText = 'display:block;width:100%;height:calc(100% - 60px);border:0;background:#fff';
    [['← Retour', function () { dlg.close(); dlg.remove(); }], ['🖨 Imprimer ou PDF', function () { view.contentWindow.focus(); view.contentWindow.print(); }]].forEach(function (b) {
      var x = document.createElement('button'); x.type = 'button'; x.textContent = b[0]; x.onclick = b[1];
      x.style.cssText = 'min-height:48px;margin:0;padding:0 16px;border:1px solid #9cc0b5;border-radius:10px;background:#fff;color:#143f35;font:650 16px system-ui';
      bar.append(x);
    });
    dlg.oncancel = function (e) { e.preventDefault(); dlg.close(); dlg.remove(); };
    view.src = to.href; dlg.append(bar, view); document.body.append(dlg); dlg.showModal();
    return view.contentWindow;
  };

  var saveFns = [], saveTimer = null;
  function saved() { clearTimeout(saveTimer); saveTimer = null; saveFns.forEach(function (fn) { fn(); }); }
  window.addEventListener('pagehide', function () { if (saveTimer) saved(); });

  // ---------- Résultats ----------
  function compose(entries) {
    var list = Object.keys(entries).map(function (k) { return entries[k]; }), last = list[list.length - 1];
    if (!last) return {summary: 'Résultat retiré dans l’application', badges: [], details: []};
    if (list.length === 1) return last;
    return {summary: last.summary, badges: [list.length + ' résultats'].concat(last.badges).slice(0, 6),
      details: last.details.concat(list.slice(0, -1).map(function (e, i) { return {group: 'Avant', label: e.title || 'Résultat ' + (i + 1), value: [e.summary].concat(e.badges).join(' · ')}; })).slice(0, 40)};
  }
  function send() {
    if (!ready) return;
    var journal = get('journal', {});
    Object.keys(get('dirty', {})).forEach(function (id) {
      if (!journal[id]) return;
      var all = compose(journal[id]);
      window.Carnet.result(id, all.summary, {badges: all.badges, details: all.details});
    });
  }
  window.Carnet.onStatus(function (s) { if (!s.error && /^Enregistré/.test(s.text)) put('dirty', {}); });
  function person(id) { return info.students.find(function (p) { return p.id === id; }); }
  function entryOf(target, summary, options) {
    var e = {summary: (target.group ? target.group + ' · ' : '') + summary, badges: (options.badges || []).filter(Boolean).map(String), details: options.details || []};
    if (options.title) e.title = options.title;
    return e;
  }
  // Retrouve un élève ou un groupe à partir du nom affiché dans l'application.
  function resolve(name) {
    var p = info.students.find(function (p) { return p.name === name; });
    return p ? {ids: [p.id], group: ''} : get('names', {})[name] || null;
  }
  function sync(prefix, list) {
    var journal = get('journal', {}), dirty = get('dirty', {}), base = get('base', {}), wanted = {};
    list.forEach(function (e) {
      var target = typeof e.who === 'string' ? resolve(e.who) : Array.isArray(e.who) ? {ids: e.who} : e.who;
      if (target) target.ids.forEach(function (id) {
        var p = person(id);
        if (p && p.active) (wanted[id] = wanted[id] || {})[prefix + '·' + (e.key || '1')] = entryOf(target, e.summary, e);
      });
    });
    // Nouvelle séance : ce qui vient des séances d'avant reste dans l'application, sans être compté une deuxième fois.
    if (info.newDay) {
      Object.keys(wanted).forEach(function (id) { Object.keys(wanted[id]).forEach(function (k) { base[id + k] = JSON.stringify(wanted[id][k]); }); });
      put('base', base); return;
    }
    info.students.forEach(function (p) {
      var mine = journal[p.id] || {}, next = wanted[p.id] || {};
      Object.keys(mine).forEach(function (k) { if (k.indexOf(prefix + '·') === 0 && !next[k]) { delete mine[k]; dirty[p.id] = 1; } });
      Object.keys(next).forEach(function (k) {
        var text = JSON.stringify(next[k]);
        if (JSON.stringify(mine[k]) === text || (!mine[k] && base[p.id + k] === text)) return;
        mine[k] = next[k]; journal[p.id] = mine; dirty[p.id] = 1;
      });
    });
    put('journal', journal); put('dirty', dirty); send();
  }
  // who : nom d'une case, {ids, group} ou liste d'identifiants. options.key : pour corriger un bilan déjà envoyé.
  function result(who, summary, options) {
    options = options || {};
    var target = typeof who === 'string' ? (get('bound', null) || get('who', {}))[who] : Array.isArray(who) ? {ids: who} : who;
    if (!target) return false;
    var journal = get('journal', {}), dirty = get('dirty', {}), key = options.key || get('run', 1) + '·' + (typeof who === 'string' ? who : 'direct');
    target.ids.forEach(function (id) {
      var p = person(id);
      if (!p || !p.active) return;
      var entry = entryOf(target, summary, options);
      journal[id] = journal[id] || {};
      if (JSON.stringify(journal[id][key]) === JSON.stringify(entry)) return;
      journal[id][key] = entry;
      dirty[id] = 1;
    });
    put('journal', journal); put('dirty', dirty); send();
    return true;
  }

  // ---------- Choix d'un élève, de plusieurs, ou d'un groupe ----------
  var css = '.ck{position:fixed;inset:0;width:min(860px,96vw);max-height:92vh;margin:auto;overflow:auto;border:0;border-radius:18px;padding:20px;background:#fff;color:#17302b;font:17px/1.35 system-ui;text-align:left;box-sizing:border-box}.ck::backdrop{background:#0b241ccc}.ck *{box-sizing:border-box;animation:none}.ck h2{margin:0 0 10px;font:700 21px system-ui;color:#163f35;text-align:left}.ck h3{margin:14px 0 8px;font:700 16px system-ui;color:#3f5b52;text-align:left}.ck-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(145px,1fr));gap:8px}.ck button{display:block;width:auto;min-height:54px;margin:0;padding:8px 12px;border:2px solid #cfe0da;border-radius:12px;background:#fff;color:#17302b;font:650 16px system-ui;text-align:left;box-shadow:none;cursor:pointer}.ck .ck-grid button{width:100%}.ck small{display:block;font:500 13px system-ui;color:#4c655d;overflow:hidden;text-overflow:ellipsis}.ck button:disabled{background:#eceeee;color:#6d7876;border-style:dashed;opacity:1}.ck button[aria-pressed=true],.ck button.ck-go{background:#12604d;border-color:#12604d;color:#fff}.ck [aria-pressed=true] small{color:#dff3ec}.ck-group{border-color:#e0b25a!important;background:#fff8e8!important}.ck footer{position:static;display:flex;flex-wrap:wrap;gap:8px;margin-top:16px;padding:0;background:none;border:0}';
  function pick(options) {
    options = options || {};
    return new Promise(function (done) {
      var dlg = document.createElement('dialog'), multi = !!options.multi, chosen = {}, journal = get('journal', {});
      dlg.className = 'ck';
      function el(tag, text, props) { var x = document.createElement(tag); x.textContent = text; Object.assign(x, props || {}); return x; }
      function end(value) {
        dlg.close(); dlg.remove();
        if (value && !(value.ids.length === 1 && !value.group)) { var known = get('names', {}); known[value.label] = {ids: value.ids, group: value.group}; put('names', known); }
        done(value);
      }
      function draw() {
        dlg.replaceChildren(el('style', css), el('h2', options.title || 'Qui ?'));
        var groups = options.groups === false ? [] : Kit.groups();
        if (groups.length) {
          var g = el('div', '', {className: 'ck-grid'});
          groups.forEach(function (t) {
            var here = t.students.map(person).filter(function (p) { return p && p.active; });
            var b = el('button', t.name, {type: 'button', className: 'ck-group', disabled: !here.length});
            b.append(el('small', here.length ? here.map(function (p) { return p.name; }).join(', ') : 'Aucun présent'));
            b.onclick = function () { end({label: t.name, group: t.name, groupId: t.id, ids: here.map(function (p) { return p.id; })}); };
            g.append(b);
          });
          dlg.append(el('h3', 'Un groupe · le résultat va à chaque membre présent'), g);
        }
        var grid = el('div', '', {className: 'ck-grid'});
        info.students.forEach(function (p) {
          var n = Object.keys(journal[p.id] || {}).length, b = el('button', p.name, {type: 'button', disabled: !p.active});
          b.append(el('small', !p.active ? p.status : n ? '✓ ' + n + (n > 1 ? ' passages' : ' passage') : 'À passer'));
          b.setAttribute('aria-pressed', String(!!chosen[p.id]));
          b.onclick = function () {
            if (!multi) return end({label: p.name, group: '', ids: [p.id]});
            if (chosen[p.id]) delete chosen[p.id]; else chosen[p.id] = 1;
            draw();
          };
          grid.append(b);
        });
        dlg.append(el('h3', multi ? 'Touche les élèves' : 'Un élève'), grid);
        var foot = el('footer', ''), ids = Object.keys(chosen);
        if (multi) foot.append(el('button', 'Valider · ' + ids.length, {type: 'button', className: 'ck-go', disabled: !ids.length, onclick: function () {
          var first = ids.map(function (id) { return person(id).name; });
          end({label: first.length > 2 ? first.slice(0, 2).join(', ') + ' +' + (first.length - 2) : first.join(', '), group: ids.length > 1 ? 'En groupe' : '', ids: ids});
        }}));
        else if (options.groups !== false) foot.append(el('button', 'Choisir plusieurs élèves', {type: 'button', onclick: function () { multi = true; draw(); }}));
        if (options.groups !== false) foot.append(el('button', '👥 Créer ou modifier les groupes', {type: 'button', onclick: function () { window.Carnet.editGroups().then(function (list) { setGroups(list); if (dlg.open) draw(); }, idle); }}));
        foot.append(el('button', 'Annuler', {type: 'button', onclick: function () { end(null); }}));
        dlg.append(foot);
      }
      dlg.oncancel = function (e) { e.preventDefault(); end(null); };
      // Les raccourcis clavier et les clics de l'application ne réagissent pas sous la fenêtre.
      ['click', 'pointerdown', 'touchstart', 'keydown', 'input', 'change'].forEach(function (t) { dlg.addEventListener(t, function (e) { e.stopPropagation(); }); });
      draw(); document.body.append(dlg); dlg.showModal();
    });
  }
  function setGroups(list) { info.groups = list || []; write('info', info); groupFns.forEach(function (fn) { fn(info.groups); }); }
  window.Carnet.onGroups(setGroups);

  // ---------- Cases « prénom » ----------
  var simple = function (text) { return text.replace(/[^A-Za-zÀ-ÖØ-öø-ÿ' -]/g, ' ').replace(/\s+/g, ' ').trim(); };
  var tidy = function (text) { return text.replace(/[^0-9A-Za-zÀ-ÖØ-öø-ÿ -]/g, ' ').replace(/\s+/g, ' ').trim(); };
  function fill(selector, value) {
    var box = selector && document.querySelector(selector);
    if (!box || box.value === value) return;
    box.value = value;
    ['input', 'change'].forEach(function (t) { box.dispatchEvent(new Event(t, {bubbles: true})); });
  }
  function prepare() {
    slots.forEach(function (s) {
      var box = document.querySelector(s.input);
      if (!box || box.dataset.carnet) return;
      box.dataset.carnet = '1'; box.readOnly = true; box.placeholder = 'Toucher pour choisir'; box.style.cursor = 'pointer';
      [s.classe, s.nom].forEach(function (x) { var b = x && document.querySelector(x); if (b) b.readOnly = true; });
      fill(s.classe, tidy(info.className));
      // Information inconnue du carnet et inutile au résultat : pas demandée au professeur.
      var sexe = s.sexe && document.querySelector(s.sexe);
      if (sexe) { sexe.add(new Option('Non précisé', 'Non précisé')); fill(s.sexe, 'Non précisé'); sexe.hidden = true; var tag = document.querySelector('label[for="' + sexe.id + '"]') || sexe.previousElementSibling; if (tag && tag.tagName === 'LABEL') tag.hidden = true; }
      var known = get('who', {})[s.label];
      if (known && !box.value) show(s, known); else if (!known && box.value) fill(s.input, '');
      var open = false;
      box.addEventListener('click', function () {
        if (open) return;
        open = true; box.blur();
        pick({title: s.label, groups: s.groups}).then(function (who) {
          open = false;
          if (!who) return;
          var all = get('who', {}); all[s.label] = who; put('who', all);
          show(s, who);
          if (s.change) s.change(who);
        });
      });
    });
  }
  function show(s, who) {
    var words = (simple(who.label) || 'Élève').split(' '), last = s.nom ? (words.length > 1 ? words.pop() : who.group ? 'Groupe' : 'X') : '';
    fill(s.input, words.join(' ')); fill(s.nom, last);
    fill(s.classe, tidy(info.className));
  }

  Object.assign(Kit, {
    on: true, date: info.date, className: info.className, students: info.students, person: person,
    groups: function () { return info.groups || []; }, onGroups: function (fn) { groupFns.push(fn); },
    who: function (label) { return get('who', {})[label] || null; },
    assign: function (label, who) { var all = get('who', {}); if (who) all[label] = who; else delete all[label]; put('who', all); },
    // Les élèves choisis sont fixés au départ : préparer les suivants ne change pas les résultats en cours.
    run: function () { put('run', get('run', 1) + 1); put('bound', get('who', {})); },
    result: result, pick: pick, resolve: resolve, sync: sync, newDay: !!info.newDay,
    settle: function () { if (info.newDay) { info.newDay = false; write('info', info); } },
    name: function (label, target) { var known = get('names', {}); known[label] = target; put('names', known); },
    onSave: function (fn) { saveFns.push(fn); }, get: function (k, d) { return get('app·' + k, d); }, put: function (k, v) { put('app·' + k, v); },
    slots: function (list) { slots = slots.concat(list); prepare(); }
  });
  document.addEventListener('DOMContentLoaded', prepare);
  window.Carnet.onClose(function () { if (saveTimer) saved(); return real.getItem(PREFIX + 'late') ? push() : undefined; });
  window.Carnet.context().then(function (classe) {
    ready = true;
    setGroups(classe.groups);
    send();
    if (real.getItem(PREFIX + 'late')) later();
  }, idle);
})();
