/* Connecteur « Carnet de bord » · version 2.2
 *
 * À copier à côté de la page de ton application et à charger avant son code, avec une balise script.
 * Mode d'emploi : LISEZMOI.md (même dossier du carnet).
 *
 *   Carnet.start(function (classe) { ... })      reçoit l'appel quand l'application est ouverte dans le carnet
 *   Carnet.result(idEleve, 'résumé', options)    envoie un résultat dans la fiche de l'élève (automatique)
 *
 * Ouverte seule, l'application continue de marcher : Carnet.embedded vaut false et rien n'est envoyé.
 * Compatible avec la version 1 (context, saveSession, storage, toast, close).
 */
(function () {
  'use strict';
  if (window.Carnet && window.Carnet.version >= 2) return;
  var embedded = window.parent !== window;
  var counter = 0, pending = {}, carnetOrigin = null;
  var results = {}, dirty = {}, timer = null, sending = Promise.resolve(), session = {id: 'seance', title: ''};
  var closing = [], statusHandlers = [], leaving = [], groupHandlers = [], known = {students: [], groups: []};

  function call(method, params, patient) {
    return new Promise(function (resolve, reject) {
      if (!embedded) { reject(new Error('Application ouverte hors du carnet.')); return; }
      // Aucun résultat ne part avant que le carnet se soit fait connaître en répondant à « context ».
      if (!carnetOrigin && method !== 'context') { reject(new Error('Demande d’abord la classe avec Carnet.start ou Carnet.context.')); return; }
      var id = ++counter;
      var wait = patient ? 0 : setTimeout(function () { delete pending[id]; reject(new Error('Le carnet ne répond pas.')); }, 15000);
      pending[id] = {resolve: resolve, reject: reject, wait: wait};
      window.parent.postMessage({carnetApp: 1, id: id, method: method, params: params}, carnetOrigin || '*');
    });
  }

  function status(text, error) {
    statusHandlers.forEach(function (fn) { fn({text: text, error: error || null}); });
  }

  // Envoie ce qui a changé. En cas d'échec, les résultats restent en attente et repartent au prochain envoi.
  function flush() {
    clearTimeout(timer);
    timer = null;
    sending = sending.catch(function () {}).then(function () {
      var ids = Object.keys(dirty);
      if (!ids.length) return;
      var batch = ids.map(function (id) { return results[id]; });
      dirty = {};
      status('Enregistrement…');
      return call('saveSession', {id: session.id, title: session.title, entries: batch}).then(function () {
        status('Enregistré dans le carnet');
      }, function (error) {
        ids.forEach(function (id) { dirty[id] = true; });
        status('Non enregistré', error);
        throw error;
      });
    });
    return sending;
  }

  window.addEventListener('message', function (event) {
    var data = event.data;
    if (event.source !== window.parent || !data || (carnetOrigin && event.origin !== carnetOrigin)) return;
    if (data.carnetReply) {
      var waiting = pending[data.id];
      if (!waiting) return;
      if (!carnetOrigin && event.origin !== 'null') carnetOrigin = event.origin;
      clearTimeout(waiting.wait);
      delete pending[data.id];
      if (data.error) waiting.reject(new Error(data.error)); else waiting.resolve(data.result);
    }
    if (data.carnetEvent === 'groups' && carnetOrigin) {
      known.groups = data.groups || [];
      groupHandlers.forEach(function (fn) { fn(known.groups); });
    }
    // Retour au carnet : les derniers résultats partent avant la fermeture.
    if (data.carnetEvent === 'closing' && carnetOrigin) {
      // Un travail non enregistré (vidéo, course en cours) : le carnet demande confirmation avant de fermer.
      var held = data.force ? [] : leaving.map(function (fn) { return fn(); }).filter(Boolean);
      if (held.length) {
        window.parent.postMessage({carnetApp: 1, event: 'closed', n: data.n, hold: held.join('\n')}, carnetOrigin);
        return;
      }
      Promise.all(closing.map(function (fn) { return Promise.resolve().then(fn); })).then(flush).then(function () {
        window.parent.postMessage({carnetApp: 1, event: 'closed', n: data.n}, carnetOrigin);
      }, function (error) {
        window.parent.postMessage({carnetApp: 1, event: 'closed', n: data.n, error: String(error && error.message || error)}, carnetOrigin);
      });
    }
  });

  window.Carnet = {
    version: 2,
    embedded: embedded,
    context: function () {
      return call('context', {bridge: 2}).then(function (classe) {
        known = {students: classe.students || [], groups: classe.groups || []};
        return classe;
      });
    },
    saveSession: function (data) { return call('saveSession', data); },
    storage: {get: function () { return call('storageGet'); }, set: function (value) { return call('storageSet', value); }},
    toast: function (message) { return call('toast', String(message)); },
    close: function () { return flush().then(function () { return call('close'); }); },

    // Reçoit la classe. Hors du carnet, la fonction n'est pas appelée et la promesse vaut null.
    start: function (fn) {
      if (!embedded) return Promise.resolve(null);
      return window.Carnet.context().then(function (classe) { fn(classe); return classe; });
    },
    // Un bilan par élève : un nouvel appel pour le même élève remplace son bilan de la séance.
    // options : {badges: ['2 V / 1 D'], details: [{group: 'Match 1', label: 'Score', value: '11 – 8'}]}
    result: function (studentId, summary, options) {
      if (!embedded) return;
      options = options || {};
      results[studentId] = {studentId: studentId, summary: String(summary), badges: options.badges || [], details: options.details || []};
      dirty[studentId] = true;
      clearTimeout(timer);
      timer = setTimeout(function () { flush().catch(function () {}); }, 500);
    },
    // Un même bilan pour tout un groupe : chaque membre présent le retrouve dans sa fiche.
    groupResult: function (groupId, summary, options) {
      var group = known.groups.find(function (g) { return g.id === groupId; });
      if (!group) return;
      known.students.forEach(function (p) {
        if (p.active && group.students.indexOf(p.id) >= 0) window.Carnet.result(p.id, group.name + ' · ' + summary, options);
      });
    },
    // Groupes de la classe : [{id, name, students: [ids]}]. onGroups prévient quand le professeur les modifie.
    groups: function () { return known.groups; },
    onGroups: function (fn) { groupHandlers.push(fn); },
    editGroups: function () { return call('editGroups', null, true); },
    saveGroups: function (groups) { return call('saveGroups', groups, true).then(function (list) { known.groups = list; return list; }); },
    // Facultatif : plusieurs bilans distincts dans la même séance, par exemple « echauffement » et « match ».
    session: function (id, title) {
      // Même bilan : seul son titre change, les résultats en attente sont gardés.
      if (String(id) === session.id) { session.title = String(title || ''); return Promise.resolve(); }
      var previous = flush();
      sending = previous.catch(function () {}).then(function () { results = {}; dirty = {}; session = {id: String(id), title: String(title || '')}; });
      return sending;
    },
    flush: flush,
    onClose: function (fn) { closing.push(fn); },
    // fn renvoie une phrase si quelque chose serait perdu en quittant, sinon rien.
    onLeave: function (fn) { leaving.push(fn); },
    onStatus: function (fn) { statusHandlers.push(fn); }
  };
})();
