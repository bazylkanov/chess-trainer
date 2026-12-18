/* Шахматный движок: негамакс с альфа-бета отсечением, форсированными взятиями и лимитом времени.
   Работает и как обычный скрипт на странице, и как Web Worker. */
var ENGINE = (function () {
  var V = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
  var PST = {
    p: [0,0,0,0,0,0,0,0,50,50,50,50,50,50,50,50,10,10,20,30,30,20,10,10,5,5,10,25,25,10,5,5,0,0,0,20,20,0,0,0,5,-5,-10,0,0,-10,-5,5,5,10,10,-20,-20,10,10,5,0,0,0,0,0,0,0,0],
    n: [-50,-40,-30,-30,-30,-30,-40,-50,-40,-20,0,0,0,0,-20,-40,-30,0,10,15,15,10,0,-30,-30,5,15,20,20,15,5,-30,-30,0,15,20,20,15,0,-30,-30,5,10,15,15,10,5,-30,-40,-20,0,5,5,0,-20,-40,-50,-40,-30,-30,-30,-30,-40,-50],
    b: [-20,-10,-10,-10,-10,-10,-10,-20,-10,0,0,0,0,0,0,-10,-10,0,5,10,10,5,0,-10,-10,5,5,10,10,5,5,-10,-10,0,10,10,10,10,0,-10,-10,10,10,10,10,10,10,-10,-10,5,0,0,0,0,5,-10,-20,-10,-10,-10,-10,-10,-10,-20],
    r: [0,0,0,0,0,0,0,0,5,10,10,10,10,10,10,5,-5,0,0,0,0,0,0,-5,-5,0,0,0,0,0,0,-5,-5,0,0,0,0,0,0,-5,-5,0,0,0,0,0,0,-5,-5,0,0,0,0,0,0,-5,0,0,0,5,5,0,0,0],
    q: [-20,-10,-10,-5,-5,-10,-10,-20,-10,0,0,0,0,0,0,-10,-10,0,5,5,5,5,0,-10,-5,0,5,5,5,5,0,-5,0,0,5,5,5,5,0,-5,-10,5,5,5,5,5,0,-10,-10,0,5,0,0,0,0,-10,-20,-10,-10,-5,-5,-10,-10,-20],
    k: [-30,-40,-40,-50,-50,-40,-40,-30,-30,-40,-40,-50,-50,-40,-40,-30,-30,-40,-40,-50,-50,-40,-40,-30,-30,-40,-40,-50,-50,-40,-40,-30,-20,-30,-30,-40,-40,-30,-30,-20,-10,-20,-20,-20,-20,-20,-20,-10,20,20,0,0,0,0,20,20,20,30,10,0,0,10,30,20]
  };
  var MATE = 100000, deadline = 0, nodes = 0;
  function TimeUp() {}

  function evalWhite(g) {
    var b = g.board(), s = 0;
    for (var r = 0; r < 8; r++) for (var f = 0; f < 8; f++) {
      var x = b[r][f]; if (!x) continue;
      var i = x.color === "w" ? r * 8 + f : (7 - r) * 8 + f;
      var v = V[x.type] + PST[x.type][i];
      s += x.color === "w" ? v : -v;
    }
    return s;
  }
  function evalSide(g) { return g.turn() === "w" ? evalWhite(g) : -evalWhite(g); }
  function mvv(m) { return (m.captured ? V[m.captured] * 10 - V[m.piece] : 0) + (m.promotion ? 800 : 0) + (m.san.indexOf("+") > 0 ? 50 : 0); }
  function order(ms, first) {
    ms.sort(function (a, b) { return mvv(b) - mvv(a); });
    if (first) for (var i = 0; i < ms.length; i++) if (ms[i].san === first) { ms.unshift(ms.splice(i, 1)[0]); break; }
    return ms;
  }
  function tick() { if ((++nodes & 255) === 0 && Date.now() > deadline) throw new TimeUp(); }

  function quiesce(g, a, b, qd) {
    tick();
    var stand = evalSide(g);
    if (stand >= b) return b;
    if (stand > a) a = stand;
    if (qd === 0) return a;
    var ms = g.moves({ verbose: true }).filter(function (m) { return m.captured || m.promotion; });
    order(ms);
    for (var i = 0; i < ms.length; i++) {
      g.move(ms[i]); var v = -quiesce(g, -b, -a, qd - 1); g.undo();
      if (v >= b) return b;
      if (v > a) a = v;
    }
    return a;
  }
  function negamax(g, d, a, b, ply) {
    tick();
    var ms = g.moves({ verbose: true });
    if (ms.length === 0) return g.in_check() ? -MATE + ply : 0;
    if (g.in_draw()) return 0;
    if (d === 0) return quiesce(g, a, b, 4);
    order(ms);
    for (var i = 0; i < ms.length; i++) {
      g.move(ms[i]); var v = -negamax(g, d - 1, -b, -a, ply + 1); g.undo();
      if (v >= b) return v;
      if (v > a) a = v;
    }
    return a;
  }
  /* Оценка каждого хода из позиции (с точки зрения ходящего). Полное окно у корня, чтобы цифры были честные. */
  function scoreAll(fen, depth, ms) {
    var g = new Chess(fen), list = [];
    var moves = g.moves({ verbose: true });
    for (var i = 0; i < moves.length; i++) {
      g.move(moves[i]);
      var v = -negamax(g, depth - 1, -MATE - 1, MATE + 1, 1);
      g.undo();
      list.push({ san: moves[i].san, from: moves[i].from, to: moves[i].to, score: v });
    }
    list.sort(function (a, b) { return b.score - a.score; });
    return list;
  }
  var LEVELS = {
    1: { depth: 1, noise: 220, ms: 400 },
    2: { depth: 2, noise: 60, ms: 800 },
    3: { depth: 3, noise: 0, ms: 2500 },
    4: { depth: 4, noise: 0, ms: 4000 }
  };
  function bestMove(fen, level) {
    var L = LEVELS[level] || LEVELS[2], g = new Chess(fen), best = null, bestScore = 0;
    deadline = Date.now() + L.ms; nodes = 0;
    var root = order(g.moves({ verbose: true }));
    if (!root.length) return null;
    for (var d = 1; d <= L.depth; d++) {
      try {
        var a = -MATE - 1, cand = null, cs = -Infinity;
        for (var i = 0; i < root.length; i++) {
          g.move(root[i]);
          var v = -negamax(g, d - 1, -MATE - 1, L.noise ? MATE + 1 : -a, 1);
          g.undo();
          var noisy = L.noise ? v + (Math.random() - 0.5) * 2 * L.noise : v;
          if (noisy > cs) { cs = noisy; cand = root[i]; bestScore = v; }
          if (v > a) a = v;
        }
        best = cand;
        root = order(root, best.san);
      } catch (e) {
        if (!(e instanceof TimeUp)) throw e;
        try { while (g.history().length) g.undo(); } catch (_) {}
        break;
      }
    }
    if (!best) best = root[0];
    return { san: best.san, from: best.from, to: best.to, score: bestScore, nodes: nodes };
  }
  /* Разбор хода человека: лучший ход, оценка сыгранного, потеря в сантипешках. */
  function analyze(fen, played) {
    deadline = Date.now() + 6000; nodes = 0;
    var list = scoreAll(fen, 2);
    var best = list[0], mine = null;
    for (var i = 0; i < list.length; i++) if (list[i].san === played) mine = list[i];
    if (!mine) return null;
    return { best: best.san, bestFrom: best.from, bestScore: best.score, played: played, playedScore: mine.score,
      loss: Math.max(0, best.score - mine.score), top: list.slice(0, 3), rank: list.indexOf(mine) + 1, total: list.length };
  }
  function top(fen, n) {
    deadline = Date.now() + 6000; nodes = 0;
    var list = scoreAll(fen, 2);
    return list.slice(0, n || 3);
  }
  /* Оценка позиции с точки зрения белых (сантипешки; мат — около ±100000). */
  function evaluate(fen) {
    deadline = Date.now() + 2500; nodes = 0;
    var g = new Chess(fen), s;
    try { s = negamax(g, 2, -MATE - 1, MATE + 1, 0); }
    catch (e) { if (!(e instanceof TimeUp)) throw e; s = evalSide(new Chess(fen)); }
    return g.turn() === "w" ? s : -s;
  }
  return { bestMove: bestMove, analyze: analyze, top: top, evaluate: evaluate };
})();

if (typeof window === "undefined" && typeof importScripts === "function") {
  importScripts("chess.js");
  onmessage = function (e) {
    var d = e.data, out;
    try { out = { id: d.id, ok: true, res: ENGINE[d.fn].apply(null, d.args) }; }
    catch (err) { out = { id: d.id, ok: false, err: String(err) }; }
    postMessage(out);
  };
}
