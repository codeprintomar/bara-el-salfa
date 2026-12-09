/* ---- برا السالفة: home-screen widget (AppMint bridge) ----
   Shows what the game itself remembers: games played and the last winners.
   Does nothing in a normal browser. */
(function () {
  var A = window.AppMint;
  if (!A || !A.widget) return;
  var last = '';
  var DAYS = ['الأحد', 'الإتنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

  function dayLabel(ts) {
    var d = new Date(ts);
    return DAYS[d.getDay()] + ' ' + d.getDate() + '/' + (d.getMonth() + 1);
  }
  function winnerOf(g) {
    var best = null;
    (g.players || []).forEach(function (p) { if (!best || (p.points || 0) > (best.points || 0)) best = p; });
    return best;
  }

  function card() {
    var games = (typeof state !== 'undefined' && state.history) ? state.history : [];
    var lines;
    if (!games.length) {
      lines = [{ text: 'العب أول لعبة عشان الإحصائيات تظهر هنا', route: '/' }];
    } else {
      lines = games.slice(-4).reverse().map(function (g) {
        var w = winnerOf(g);
        return {
          text: dayLabel(g.ts) + ' — ' + (w ? (w.av || '') + ' ' + w.name : '') + ' · ' + (g.rounds || 0) + ' جولات',
          marker: '#FF721E', route: '/'
        };
      });
    }
    return {
      title: 'برا السالفة',
      value: games.length ? String(games.length) : '—',
      caption: games.length ? (games.length === 1 ? 'لعبة واحدة اتعملت' : games.length + ' لعبة اتعملت') : 'لسه مفيش لعب',
      lines: lines,
      align: 'end', textSize: 'auto',
      bg: '#12151C', ink: '#F5F7FA', accent: '#FF721E',
      route: '/'
    };
  }

  var timer = null;
  function push(force) {
    clearTimeout(timer);
    timer = setTimeout(function () {
      var c;
      try { c = card(); } catch (e) { return; }
      var sig = JSON.stringify([c.value, c.caption, c.lines.map(function (l) { return l.text; })]);
      if (!force && sig === last) return;
      last = sig;
      A.widget.set(c).then(function (r) {
        if (r && r.ok === false) console.warn('widget: ' + r.error);
      }).catch(function () {});
    }, 500);
  }

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') push(true);
  });
  window.addEventListener('online', function () { push(true); });
  setInterval(function () { if (document.visibilityState === 'visible') push(false); }, 20000);
  setTimeout(function () { push(true); }, 1500);
})();
