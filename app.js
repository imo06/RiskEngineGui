/*
 * Scenario input app. You should not need to edit this file:
 * add variables in variables.js instead.
 *
 * Structure
 *   1. Helpers
 *   2. Config validation       checks variables.js and shows readable errors
 *   3. State                   one entry per variable, keyed by id
 *   4. calc()                  turns what the user typed into resulting levels
 *   5. Saving in the browser   draft autosave and named scenarios
 *   6. Engine JSON             export, and import of an exported file
 *   7. Rendering and chart
 *   8. Excel support           paste, copy, load a CSV
 *   9. Events and start-up
 *
 * Data model: every variable is labels x tenors x time.
 *   series   1 label,  1 column
 *   curve    1 label,  tenor columns
 *   set      n labels, 1 column each      (labels are discrete)
 *   curveset n labels, tenor columns      (tenors interpolated, labels not)
 * calc() is the single source of truth for "what does this input mean".
 * The table, chart, status and export all read from it. Keep it that way.
 */
(function () {
  'use strict';

  /* ---------- 1. Helpers ---------- */
  var CFG = window.RISK_INPUT_CONFIG;
  function $(id) { return document.getElementById(id); }
  function num(s) { var t = String(s).trim(); if (t === '' || isNaN(Number(t))) return null; return Number(t); }
  function tenorYears(l) {
    var m = /^(\d+(?:\.\d+)?)([MY])$/.exec(l);
    return m ? (m[2] === 'M' ? Number(m[1]) / 12 : Number(m[1])) : null;
  }
  function rep(v, n) { var a = []; for (var i = 0; i < n; i++) a.push(v); return a; }
  function deep(o) { return JSON.parse(JSON.stringify(o)); }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); }
  function toStr(x) { return (x === undefined || x === null) ? '' : String(x); }
  function roundStr(x, d) { return String(Math.round(x * Math.pow(10, d)) / Math.pow(10, d)); }
  function cssVar(n, fb) { var v = getComputedStyle(document.body).getPropertyValue(n).trim(); return v || fb; }
  function msg(id, text, kind) { var m = $(id); m.textContent = text; m.className = 'msg' + (kind ? ' ' + kind : ''); }

  var KINDS = ['series', 'curve', 'set', 'curveset'];
  var KIND_SUFFIX = { series: '', curve: ' (curve)', set: ' (set)', curveset: ' (curve set)' };
  function hasLabels(kind) { return kind === 'set' || kind === 'curveset'; }
  function hasTenors(kind) { return kind === 'curve' || kind === 'curveset'; }

  /* Check the shape of a rows x ... array for a kind. Returns '' when fine. */
  function checkDims(arr, rows, kind, nl, nt) {
    if (!Array.isArray(arr) || arr.length !== rows) return 'must have exactly ' + rows + ' rows';
    for (var i = 0; i < rows; i++) {
      var r = arr[i];
      if (kind === 'series') { if (Array.isArray(r)) return 'row ' + (i + 1) + ' must be a single number'; }
      else if (kind === 'curve') { if (!Array.isArray(r) || r.length !== nt) return 'row ' + (i + 1) + ' must have ' + nt + ' numbers (one per tenor)'; }
      else if (kind === 'set') { if (!Array.isArray(r) || r.length !== nl) return 'row ' + (i + 1) + ' must have ' + nl + ' numbers (one per label)'; }
      else {
        if (!Array.isArray(r) || r.length !== nl) return 'row ' + (i + 1) + ' must have ' + nl + ' entries (one per label)';
        for (var k = 0; k < nl; k++) if (!Array.isArray(r[k]) || r[k].length !== nt) return 'row ' + (i + 1) + ', label ' + (k + 1) + ' must have ' + nt + ' numbers (one per tenor)';
      }
    }
    return '';
  }
  function pick(arr, i, li, ci, kind) {
    var r = arr[i];
    if (kind === 'series') return r;
    if (kind === 'curve') return r[ci];
    if (kind === 'set') return r[li];
    return r[li][ci];
  }
  function checkLabels(list, what) {
    if (!Array.isArray(list) || list.length < 1 || list.length > 12) return what + ' needs a list of 1 to 12 labels.';
    var low = [];
    for (var i = 0; i < list.length; i++) {
      var s = typeof list[i] === 'string' ? list[i].trim() : '';
      if (!s) return what + ': labels must be non-empty text.';
      if (low.indexOf(s.toLowerCase()) >= 0) return what + ': label "' + s + '" appears twice.';
      low.push(s.toLowerCase());
    }
    return '';
  }
  function checkTenors(list, what) {
    if (!Array.isArray(list) || list.length < 2 || list.length > 12) return what + ' needs a tenors list of 2 to 12 entries.';
    var seen = [];
    for (var i = 0; i < list.length; i++) {
      var t = String(list[i]).toUpperCase();
      if (tenorYears(t) === null) return what + ': tenor "' + list[i] + '" is not valid. Use forms like 6M or 10Y.';
      if (seen.indexOf(t) >= 0) return what + ': tenor "' + t + '" appears twice.';
      seen.push(t);
    }
    return '';
  }

  /* ---------- 2. Config validation ---------- */
  function validate(cfg) {
    var errs = [];
    if (!cfg) return ['variables.js did not load, or window.RISK_INPUT_CONFIG is missing.'];
    if (!(cfg.historySteps >= 1)) errs.push('historySteps must be a whole number of at least 1.');
    if (!(cfg.futureSteps >= 1)) errs.push('futureSteps must be a whole number of at least 1.');
    if (!Array.isArray(cfg.variables) || !cfg.variables.length) { errs.push('variables must be a non-empty list.'); return errs; }
    var seen = {};
    cfg.variables.forEach(function (v, n) {
      var where = 'Variable #' + (n + 1) + (v && v.id ? ' ("' + v.id + '")' : '');
      if (!v || typeof v !== 'object') { errs.push(where + ' is not an object.'); return; }
      if (!v.id || !/^[a-z0-9_]+$/.test(v.id)) errs.push(where + ': id is required (lowercase letters, digits, underscore).');
      else if (seen[v.id]) errs.push(where + ': id is used twice.');
      seen[v.id] = true;
      if (!v.label) errs.push(where + ': label is required.');
      if (KINDS.indexOf(v.kind) < 0) { errs.push(where + ': kind must be one of ' + KINDS.join(', ') + '.'); return; }
      if (!v.unit) errs.push(where + ': unit is required.');
      var e, shapeBad = false;
      if (hasLabels(v.kind) && (e = checkLabels(v.labels, where + ': labels'))) { errs.push(e); shapeBad = true; }
      if (hasTenors(v.kind) && (e = checkTenors(v.tenors, where + ': tenors'))) { errs.push(e); shapeBad = true; }
      if (v.history !== undefined && !shapeBad) {
        var nl = hasLabels(v.kind) && Array.isArray(v.labels) ? v.labels.length : 1;
        var nt = hasTenors(v.kind) && Array.isArray(v.tenors) ? v.tenors.length : 1;
        if ((e = checkDims(v.history, cfg.historySteps, v.kind, nl, nt))) errs.push(where + ': history ' + e + '.');
      }
      if (v.modes !== undefined) {
        if (!Array.isArray(v.modes) || !v.modes.length || v.modes.some(function (m) { return ['values', 'rel', 'abs'].indexOf(m) < 0; }))
          errs.push(where + ': modes must be a list using only "values", "rel", "abs".');
      }
      if (v.absUnit !== undefined && v.absUnit !== 'units' && v.absUnit !== 'bps') errs.push(where + ': absUnit must be "units" or "bps".');
    });
    return errs;
  }

  var errors = validate(CFG);
  if (errors.length) {
    var box = $('config-errors');
    box.hidden = false;
    box.innerHTML = '<strong>variables.js needs fixing</strong><ul>' +
      errors.map(function (e) { return '<li>' + esc(e) + '</li>'; }).join('') + '</ul>';
    $('app').hidden = true;
    return;
  }

  /* ---------- 3. State ---------- */
  var H = CFG.historySteps, F = CFG.futureSteps, T0 = H - 1, N = H + F;
  var PALETTE = ['#7F77DD', '#1D9E75', '#D85A30', '#378ADD', '#BA7517', '#D4537E', '#639922', '#888780', '#5DCAA5', '#ED93B1', '#AFA9EC', '#F0997B'];
  var ALL_MODES = ['values', 'rel', 'abs'];
  var labels = [];
  (function () {
    var i, j;
    for (i = 0; i < H; i++) labels.push(i === T0 ? 't0' : 't' + (i - T0));
    for (j = 1; j <= F; j++) labels.push('t+' + j);
  })();

  var order = [], S = {}, cur, view = 'step', chart = null;

  function newColumn(hist) {
    var last = hist[H - 1];
    return { hist: hist, f: { values: rep(last, F), rel: rep('0', F), abs: rep('0', F) } };
  }

  function initVar(spec) {
    var kind = spec.kind, curve = hasTenors(kind);
    var st = {
      spec: spec, kind: kind,
      modes: spec.modes || ALL_MODES,
      absScale: (spec.absUnit || (curve ? 'bps' : 'units')) === 'bps' ? 0.01 : 1,
      dec: spec.decimals !== undefined ? spec.decimals : (kind === 'series' ? 1 : kind === 'curve' ? 2 : kind === 'set' ? 1 : 3),
      labels: hasLabels(kind) ? spec.labels.map(function (l) { return String(l).trim(); }) : ['_'],
      cols: curve ? spec.tenors.map(function (t) { return String(t).toUpperCase(); }) : ['_'],
      D: {}
    };
    st.sel = st.labels[0];
    st.mode = (spec.defaultMode && st.modes.indexOf(spec.defaultMode) >= 0) ? spec.defaultMode : st.modes[0];
    st.labels.forEach(function (l, li) {
      st.D[l] = {};
      st.cols.forEach(function (c, ci) {
        var hist = [];
        for (var i = 0; i < H; i++) hist.push(spec.history ? toStr(pick(spec.history, i, li, ci, kind)) : '');
        st.D[l][c] = newColumn(hist);
      });
    });
    return st;
  }
  function initAll() { order = []; CFG.variables.forEach(function (spec) { order.push(spec.id); S[spec.id] = initVar(spec); }); }
  initAll();
  cur = order[0];

  /* Columns of the grid currently on screen. */
  function gcols(st) {
    if (st.kind === 'series') return [{ l: '_', c: '_', head: null }];
    if (st.kind === 'curve') return st.cols.map(function (c) { return { l: '_', c: c, head: c }; });
    if (st.kind === 'set') return st.labels.map(function (l) { return { l: l, c: '_', head: l }; });
    return st.cols.map(function (c) { return { l: st.sel, c: c, head: c }; });
  }
  function getCell(g, r, ci) { var st = S[cur], x = gcols(st)[ci], d = st.D[x.l][x.c]; return g === 'h' ? d.hist[r] : d.f[st.mode][r]; }
  function setCell(g, r, ci, val) { var st = S[cur], x = gcols(st)[ci], d = st.D[x.l][x.c]; if (g === 'h') d.hist[r] = val; else d.f[st.mode][r] = val; }

  /* Linear interpolation in tenor years, flat beyond the ends. Used to give a
     newly added tenor sensible starting numbers. */
  function interp(xs, ys, x) {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[xs.length - 1]) return ys[ys.length - 1];
    for (var k = 1; k < xs.length; k++) {
      if (x <= xs[k]) { var w = (x - xs[k - 1]) / (xs[k] - xs[k - 1]); return ys[k - 1] + w * (ys[k] - ys[k - 1]); }
    }
  }
  function addTenor(st, l, t) {
    var cols = st.cols.slice().sort(function (a, b) { return tenorYears(a) - tenorYears(b); });
    var xs = cols.map(tenorYears), x = tenorYears(t), hist = [], i;
    function column(getter) {
      var ys = cols.map(getter);
      if (ys.some(function (y) { return y === null; })) return null;
      return interp(xs, ys, x);
    }
    for (i = 0; i < H; i++) (function (k) { var v = column(function (c) { return num(st.D[l][c].hist[k]); }); hist.push(v === null ? '' : roundStr(v, 4)); })(i);
    var d = newColumn(hist);
    for (i = 0; i < F; i++) (function (k) { var v = column(function (c) { return num(st.D[l][c].f.values[k]); }); if (v !== null) d.f.values[k] = roundStr(v, 4); })(i);
    st.D[l][t] = d;
  }

  /* ---------- 4. calc: typed inputs -> resulting levels ---------- */
  function calc(id) {
    var st = S[id], ok = true, L = {}, badH = {}, badF = {}, badL = {}, i, j;
    st.labels.forEach(function (l) {
      st.cols.forEach(function (c) {
        var d = st.D[l][c], prev = null, arr = [], key = l + '|' + c;
        for (i = 0; i < H; i++) {
          var h = num(d.hist[i]);
          if (h === null) { ok = false; badH[i + '|' + key] = 1; badL[l] = 1; }
          arr.push(h); prev = h;
        }
        for (j = 0; j < F; j++) {
          var x = num(d.f[st.mode][j]), y = null;
          if (x === null) { ok = false; badF[j + '|' + key] = 1; badL[l] = 1; }
          else if (prev !== null) y = st.mode === 'values' ? x : (st.mode === 'rel' ? prev * (1 + x / 100) : prev + x * st.absScale);
          arr.push(y); prev = y;
        }
        L[key] = arr;
      });
    });
    return { ok: ok, L: L, badH: badH, badF: badF, badL: badL };
  }

  function modeKey(st) {
    if (st.mode === 'values') return 'values';
    if (st.mode === 'rel') return 'relative_shock';
    return st.absScale === 0.01 ? 'absolute_shock_bps' : 'absolute_shock';
  }
  var MODE_FROM_KEY = { values: 'values', relative_shock: 'rel', absolute_shock: 'abs', absolute_shock_bps: 'abs' };
  function modeName(st, m) {
    return m === 'values' ? 'Values' : (m === 'rel' ? 'Relative %' : (st.absScale === 0.01 ? 'Basis points' : 'Absolute'));
  }
  function hint(st) {
    var w = hasTenors(st.kind) ? 'rate' : 'level', per = st.kind === 'series' ? '.' : ', per column.';
    if (st.mode === 'values') return hasTenors(st.kind) ? 'Enter the rate for each column and step.' : 'Enter the level for each step' + (st.kind === 'set' ? ' and label.' : '.');
    if (st.mode === 'rel') return 'Each step is the previous ' + w + ' times (1 + x/100)' + per;
    return 'Each step is the previous ' + w + ' plus x' + (st.absScale === 0.01 ? ' basis points' : '') + per;
  }

  /* ---------- 5. Saving in the browser ---------- */
  var PFX = 'riskInputs.v1.' + (CFG.storageKey || 'default') + '.';
  var storageOK = (function () {
    try { localStorage.setItem(PFX + 'probe', '1'); localStorage.removeItem(PFX + 'probe'); return true; } catch (e) { return false; }
  })();
  function lsGet(k) { try { var r = localStorage.getItem(PFX + k); return r === null ? null : JSON.parse(r); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(PFX + k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function lsDel(k) { try { localStorage.removeItem(PFX + k); } catch (e) { /* ignore */ } }

  function snapshot() {
    var o = { version: 1, steps: { history: H, future: F }, variables: {} };
    order.forEach(function (id) {
      var s = S[id];
      o.variables[id] = { kind: s.kind, mode: s.mode, labels: s.labels, cols: s.cols, sel: s.sel, D: s.D };
    });
    return deep(o);
  }

  /* Validate one saved variable against the current config. Returns '' if usable. */
  function savedVarProblem(id, sv) {
    var st = S[id];
    if (!sv || sv.kind !== st.kind) return 'its kind changed';
    if (!Array.isArray(sv.labels) || !Array.isArray(sv.cols) || !sv.D) return 'its data is incomplete';
    if (hasLabels(st.kind) ? checkLabels(sv.labels, '') : sv.labels.join() !== '_') return 'its labels are invalid';
    if (hasTenors(st.kind) ? checkTenors(sv.cols, '') : sv.cols.join() !== '_') return 'its tenors are invalid';
    for (var a = 0; a < sv.labels.length; a++) {
      var dl = sv.D[sv.labels[a]];
      if (!dl) return 'its data is incomplete';
      for (var b = 0; b < sv.cols.length; b++) {
        var d = dl[sv.cols[b]];
        if (!d || !Array.isArray(d.hist) || d.hist.length !== H || !d.f) return 'its data does not match the current number of steps';
        for (var m = 0; m < ALL_MODES.length; m++) if (!Array.isArray(d.f[ALL_MODES[m]]) || d.f[ALL_MODES[m]].length !== F) return 'its data does not match the current number of steps';
      }
    }
    return '';
  }

  /* Apply a saved snapshot. Restores what still fits and reports the rest. */
  function restore(snap) {
    if (!snap || snap.version !== 1 || !snap.variables) return { error: 'This save was made by a different version of the page.', notes: [] };
    if (!snap.steps || snap.steps.history !== H || snap.steps.future !== F)
      return { error: 'This save used ' + (snap.steps ? snap.steps.history + ' history and ' + snap.steps.future + ' projection steps' : 'a different layout') + '; the page now uses ' + H + ' and ' + F + '.', notes: [] };
    var notes = [], applied = 0;
    var staged = {};
    order.forEach(function (id) {
      if (!snap.variables[id]) return;
      var p = savedVarProblem(id, snap.variables[id]);
      if (p) { notes.push(S[id].spec.label + ' was skipped: ' + p + '.'); return; }
      staged[id] = snap.variables[id];
    });
    var gone = Object.keys(snap.variables).filter(function (id) { return !S[id]; });
    if (gone.length) notes.push('Ignored saved variables no longer in variables.js: ' + gone.join(', ') + '.');
    Object.keys(staged).forEach(function (id) {
      var st = S[id], sv = staged[id];
      st.labels = sv.labels; st.cols = sv.cols; st.D = sv.D;
      st.sel = sv.labels.indexOf(sv.sel) >= 0 ? sv.sel : sv.labels[0];
      st.mode = st.modes.indexOf(sv.mode) >= 0 ? sv.mode : st.modes[0];
      applied++;
    });
    return { applied: applied, notes: notes };
  }

  var saveTimer = null;
  function flushDraft() { if (storageOK) lsSet('draft', { savedAt: Date.now(), state: snapshot() }); }
  function scheduleDraft() { if (!storageOK) return; clearTimeout(saveTimer); saveTimer = setTimeout(flushDraft, 300); }
  function getScenarios() { return lsGet('scenarios') || {}; }
  function fmtDate(t) { try { return new Date(t).toLocaleString(); } catch (e) { return ''; } }

  function renderScenarioList() {
    var sel = $('sc-list'), all = getScenarios(), names = Object.keys(all).sort();
    sel.innerHTML = '';
    if (!names.length) { var o = document.createElement('option'); o.value = ''; o.textContent = 'No saved scenarios'; sel.appendChild(o); }
    names.forEach(function (n) {
      var o = document.createElement('option'); o.value = n; o.textContent = n + '  ·  ' + fmtDate(all[n].savedAt); sel.appendChild(o);
    });
    $('sc-load').disabled = $('sc-del').disabled = !names.length || !storageOK;
  }

  /* ---------- 6. Engine JSON: export and import ---------- */
  var lastOutput = { text: '', ok: false };

  function buildOutput() {
    var out = { meta: { historySteps: H, futureSteps: F }, variables: {} }, allOk = true;
    order.forEach(function (id) {
      var st = S[id], i, j, o;
      if (!calc(id).ok) allOk = false;
      function cell(t, idx, l, c) { var d = st.D[l][c]; return num(t === 'h' ? d.hist[idx] : d.f[st.mode][idx]); }
      var mode = modeKey(st);
      if (st.kind === 'series') {
        o = { history: [], future: { mode: mode, data: [] } };
        for (i = 0; i < H; i++) o.history.push(cell('h', i, '_', '_'));
        for (j = 0; j < F; j++) o.future.data.push(cell('f', j, '_', '_'));
      } else if (st.kind === 'curve') {
        o = { tenors: st.cols, history: [], future: { mode: mode, data: [] } };
        for (i = 0; i < H; i++) o.history.push(st.cols.map(function (c) { return cell('h', i, '_', c); }));
        for (j = 0; j < F; j++) o.future.data.push(st.cols.map(function (c) { return cell('f', j, '_', c); }));
      } else if (st.kind === 'set') {
        o = { labels: st.labels, history: [], future: { mode: mode, data: [] } };
        for (i = 0; i < H; i++) o.history.push(st.labels.map(function (l) { return cell('h', i, l, '_'); }));
        for (j = 0; j < F; j++) o.future.data.push(st.labels.map(function (l) { return cell('f', j, l, '_'); }));
      } else {
        o = { labels: st.labels, tenors: st.cols, history: [], future: { mode: mode, data: [] } };
        for (i = 0; i < H; i++) o.history.push(st.labels.map(function (l) { return st.cols.map(function (c) { return cell('h', i, l, c); }); }));
        for (j = 0; j < F; j++) o.future.data.push(st.labels.map(function (l) { return st.cols.map(function (c) { return cell('f', j, l, c); }); }));
      }
      out.variables[id] = o;
    });
    return { text: JSON.stringify(out, null, 2), ok: allOk };
  }

  /* Turn one variable from an exported file into state. Pushes problems onto errs. */
  function stageVariable(id, o, errs) {
    var st = S[id], kind = st.kind, e, where = st.spec.label + ': ';
    if (!o || typeof o !== 'object') { errs.push(where + 'entry is not an object.'); return null; }
    var lab = ['_'], cols = ['_'];
    if (hasLabels(kind)) { if ((e = checkLabels(o.labels, where + 'labels'))) { errs.push(e); return null; } lab = o.labels.map(function (l) { return l.trim(); }); }
    if (hasTenors(kind)) { if ((e = checkTenors(o.tenors, where + 'tenors'))) { errs.push(e); return null; } cols = o.tenors.map(function (t) { return String(t).toUpperCase(); }); }
    var fm = o.future && MODE_FROM_KEY[o.future.mode];
    if (!fm) { errs.push(where + 'unknown mode "' + (o.future && o.future.mode) + '".'); return null; }
    if (st.modes.indexOf(fm) < 0) { errs.push(where + 'mode "' + o.future.mode + '" is not allowed for this variable.'); return null; }
    if (fm === 'abs' && (o.future.mode === 'absolute_shock_bps') !== (st.absScale === 0.01)) { errs.push(where + 'absolute shock unit does not match (expected ' + (st.absScale === 0.01 ? 'absolute_shock_bps' : 'absolute_shock') + ').'); return null; }
    if ((e = checkDims(o.history, H, kind, lab.length, cols.length))) { errs.push(where + 'history ' + e + '.'); return null; }
    if ((e = checkDims(o.future.data, F, kind, lab.length, cols.length))) { errs.push(where + 'future data ' + e + '.'); return null; }
    var D = {};
    lab.forEach(function (l, li) {
      D[l] = {};
      cols.forEach(function (c, ci) {
        var hist = [], fut = [], i, j;
        for (i = 0; i < H; i++) hist.push(toStr(pick(o.history, i, li, ci, kind)));
        for (j = 0; j < F; j++) fut.push(toStr(pick(o.future.data, j, li, ci, kind)));
        var col = newColumn(hist); col.f[fm] = fut; D[l][c] = col;
      });
    });
    return { labels: lab, cols: cols, mode: fm, D: D };
  }

  function importEngine(obj) {
    var errs = [], warn = [], staged = {};
    if (!obj || typeof obj !== 'object' || !obj.variables || typeof obj.variables !== 'object') return { errs: ['This is not a scenario inputs file (no "variables" section).'], warn: [] };
    if (obj.meta && (obj.meta.historySteps !== H || obj.meta.futureSteps !== F))
      return { errs: ['The file has ' + obj.meta.historySteps + ' history and ' + obj.meta.futureSteps + ' projection steps; this page uses ' + H + ' and ' + F + '.'], warn: [] };
    Object.keys(obj.variables).forEach(function (id) {
      if (!S[id]) { warn.push(id); return; }
      var s = stageVariable(id, obj.variables[id], errs);
      if (s) staged[id] = s;
    });
    if (!errs.length && !Object.keys(staged).length) errs.push('The file contains none of the variables defined on this page.');
    if (errs.length) return { errs: errs, warn: warn };
    Object.keys(staged).forEach(function (id) {
      var st = S[id], s = staged[id];
      st.labels = s.labels; st.cols = s.cols; st.D = s.D; st.mode = s.mode; st.sel = s.labels[0];
    });
    return { errs: [], warn: warn, n: Object.keys(staged).length };
  }

  /* ---------- 7. Rendering and chart ---------- */
  function seriesIds() { return order.filter(function (id) { return S[id].kind === 'series'; }); }

  function gridHTML(st, grp, rows) {
    var gc = gcols(st), ser = st.kind === 'series', w = ser ? 96 : 66;
    var hd = (st.mode === 'values' || grp === 'h') ? 'Value' : (st.mode === 'rel' ? 'Shock %' : (st.absScale === 0.01 ? 'Shock bp' : 'Shock'));
    var h = '<table class="cg"><thead><tr><th class="f"></th>';
    gc.forEach(function (x) { h += '<th>' + (ser ? hd : esc(x.head)) + '</th>'; });
    h += '</tr></thead><tbody>';
    for (var i = 0; i < rows; i++) {
      var lab = grp === 'h' ? labels[i] : labels[H + i];
      h += '<tr><td class="f">' + lab + '</td>';
      gc.forEach(function (x, ci) {
        h += '<td><input style="width:' + w + 'px" inputmode="decimal" autocomplete="off" data-g="' + grp + '" data-i="' + i + '" data-ci="' + ci +
          '" data-key="' + esc(x.l + '|' + x.c) + '" value="' + esc(getCell(grp, i, ci)) + '" aria-label="' + esc((ser ? st.spec.label : x.head) + ' ' + lab) + '">' +
          (grp === 'f' ? '<span class="lv" id="lv' + i + '-' + ci + '"></span>' : '') + '</td>';
      });
      h += '</tr>';
    }
    return h + '</tbody></table>';
  }

  function fillLabelSelect() {
    var st = S[cur], sel = $('label-select'), r = calc(cur);
    sel.innerHTML = '';
    st.labels.forEach(function (l) {
      var o = document.createElement('option'); o.value = l; o.textContent = l + (r.badL[l] ? '  ⚠' : ''); sel.appendChild(o);
    });
    sel.value = st.sel;
  }

  function buildVariable() {
    var st = S[cur], k = st.kind;
    $('unit').textContent = st.spec.unit;
    $('label-section').hidden = !hasLabels(k);
    $('tenor-section').hidden = !hasTenors(k);
    $('label-select-wrap').hidden = k !== 'curveset';
    $('view-toggle').hidden = k === 'series';
    $('compare-row').hidden = k !== 'series' || seriesIds().length < 2;
    $('log-row').hidden = k !== 'curveset';
    if (hasLabels(k)) { $('label-input').value = st.labels.join(', '); $('label-error').textContent = ''; }
    if (hasTenors(k)) { $('tenor-input').value = st.cols.join(', '); $('tenor-error').textContent = ''; }
    var vb = $('view-toggle').querySelectorAll('button');
    vb[0].textContent = k === 'set' ? 'Labels at step' : (k === 'curveset' ? 'Curves at step' : 'Curve at step');
    vb[1].textContent = k === 'set' ? 'Labels over time' : 'Tenors over time';
    vb[0].classList.toggle('on', view === 'step'); vb[1].classList.toggle('on', view === 'time');
    if (k === 'curveset') fillLabelSelect();
    $('hist-grid').innerHTML = gridHTML(st, 'h', H);
    $('fut-grid').innerHTML = gridHTML(st, 'f', F);
    var seg = $('mode-toggle'); seg.innerHTML = '';
    st.modes.forEach(function (m) {
      var b = document.createElement('button');
      b.type = 'button'; b.dataset.m = m; b.textContent = modeName(st, m);
      b.className = m === st.mode ? 'on' : '';
      seg.appendChild(b);
    });
    seg.hidden = st.modes.length < 2;
    $('hint').textContent = hint(st);
    $('load-note').textContent = (k === 'curveset' ? 'Loads the label being edited: ' : '') + N + ' rows (' + H + ' history, then ' + F + ' projection), ' +
      (k === 'series' ? 'one value column' : 'one column per ' + (k === 'set' ? 'label' : 'tenor')) + '. Header row and label column optional. CSV or tab-separated text. For Excel, use Save As CSV.';
    $('slider').max = N - 1;
    if (+$('slider').value > N - 1) $('slider').value = N - 1;
    msg('hist-msg', ''); msg('fut-msg', '');
    refresh();
  }

  function refresh() {
    var st = S[cur], r = calc(cur), gc = gcols(st), j;
    document.querySelectorAll('#hist-grid input').forEach(function (e) { e.classList.toggle('bad', !!r.badH[e.dataset.i + '|' + e.dataset.key]); });
    document.querySelectorAll('#fut-grid input').forEach(function (e) { e.classList.toggle('bad', !!r.badF[e.dataset.i + '|' + e.dataset.key]); });
    for (j = 0; j < F; j++) gc.forEach(function (x, ci) {
      var y = r.L[x.l + '|' + x.c][H + j], e = $('lv' + j + '-' + ci);
      if (e) e.textContent = (st.mode === 'values' || y === null) ? '' : y.toFixed(st.dec);
    });
    if (st.kind === 'curveset') fillLabelSelect();
    var badge = $('status');
    badge.textContent = r.ok ? 'Valid' : 'Fix highlighted cells';
    badge.className = 'badge ' + (r.ok ? 'ok' : 'err');
    renderChips();
    drawChart(r);
    renderOutput();
    scheduleDraft();
  }

  function renderChips() {
    var h = '';
    order.forEach(function (id) {
      var ok = calc(id).ok;
      h += '<button type="button" class="chip' + (id === cur ? ' cur' : '') + '" data-id="' + id + '">' +
        '<span class="dot ' + (ok ? 'ok' : 'err') + '" aria-hidden="true"></span>' +
        esc(S[id].spec.label) + ' · ' + modeKey(S[id]).split('_')[0] +
        '<span class="sr"> ' + (ok ? 'valid' : 'has errors') + '</span></button>';
    });
    $('chips').innerHTML = h;
  }

  function renderOutput() {
    lastOutput = buildOutput();
    $('json').textContent = lastOutput.text;
    $('btn-copy').disabled = !lastOutput.ok;
    $('btn-download').disabled = !lastOutput.ok;
    $('export-note').textContent = lastOutput.ok ? '' : 'Export is available once every variable is valid.';
  }

  function drawChart(r) {
    var st = S[cur], k = st.kind, tc = cssVar('--text-2', '#888'), gcol = cssVar('--line', 'rgba(128,128,128,.25)');
    var s = +$('slider').value, stepV = view === 'step', type = 'line', ds, lab, legend, cap, logY = false;
    var dash = { borderDash: function (x) { return x.p0DataIndex >= T0 ? [5, 4] : undefined; } };
    function L(l, c) { return r.L[l + '|' + c]; }
    function line(label, data, col, extra) {
      var o = { label: label, data: data, borderColor: col, backgroundColor: col, borderWidth: 2, pointRadius: 2, tension: 0 };
      for (var p in extra) o[p] = extra[p];
      return o;
    }
    function hue(n, total) { return 'hsl(' + Math.round(n * 300 / Math.max(total - 1, 1)) + ',55%,50%)'; }
    $('slider-row').hidden = !(k !== 'series' && stepV);
    $('slider-label').textContent = labels[s];
    if (k === 'series') {
      var cmp = $('compare').checked && !$('compare-row').hidden;
      lab = labels; legend = cmp;
      cap = 'Solid = history · dashed = projection' + (cmp ? ' · rebased to t0 = 100' : '');
      ds = (cmp ? seriesIds() : [cur]).map(function (id) {
        var lv = calc(id).L['_|_'].slice();
        if (cmp) { var b = lv[T0]; lv = lv.map(function (x) { return (x === null || b === null || b === 0) ? null : x / b * 100; }); }
        return line(S[id].spec.label, lv, PALETTE[order.indexOf(id) % PALETTE.length], { pointRadius: 2.5, segment: dash });
      });
    } else if (k === 'curve') {
      if (stepV) {
        lab = st.cols;
        ds = [line(labels[s], st.cols.map(function (c) { return L('_', c)[s]; }), '#7F77DD', { borderWidth: 2.5, pointRadius: 3, tension: 0.25 })];
        if (s !== T0) ds.unshift(line('t0', st.cols.map(function (c) { return L('_', c)[T0]; }), '#878787', { borderWidth: 1.5, borderDash: [5, 4], pointRadius: 0, tension: 0.25 }));
        legend = s !== T0; cap = s === T0 ? 'Showing t0' : 'Purple: ' + labels[s] + ' · dashed grey: t0';
      } else {
        lab = labels; legend = true; cap = 'Solid = history · dashed = projection';
        ds = st.cols.map(function (c, n) { return line(c, L('_', c), hue(n, st.cols.length), { pointRadius: 1.5, segment: dash }); });
      }
    } else if (k === 'set') {
      if (stepV) {
        type = 'bar'; lab = st.labels;
        ds = [{ label: labels[s], data: st.labels.map(function (l) { return L(l, '_')[s]; }), backgroundColor: '#7F77DD', borderWidth: 0 }];
        if (s !== T0) ds.unshift({ label: 't0', data: st.labels.map(function (l) { return L(l, '_')[T0]; }), backgroundColor: '#878787', borderWidth: 0 });
        legend = s !== T0; cap = (s === T0 ? 'Showing t0' : 'Purple: ' + labels[s] + ' · grey: t0') + ' · labels are separate categories, not connected';
      } else {
        lab = labels; legend = true; cap = 'Solid = history · dashed = projection';
        ds = st.labels.map(function (l, n) { return line(l, L(l, '_'), PALETTE[n % PALETTE.length], { segment: dash }); });
      }
    } else {
      logY = $('logy').checked;
      if (stepV) {
        lab = st.cols; legend = true;
        cap = 'All labels at ' + labels[s] + ' · interpolated across tenors only' + (logY ? ' · log scale' : '');
        ds = st.labels.map(function (l, n) { return line(l, st.cols.map(function (c) { return L(l, c)[s]; }), PALETTE[n % PALETTE.length], { tension: 0.25 }); });
      } else {
        lab = labels; legend = true;
        cap = 'Label ' + st.sel + ' · solid = history · dashed = projection' + (logY ? ' · log scale' : '');
        ds = st.cols.map(function (c, n) { return line(c, L(st.sel, c), hue(n, st.cols.length), { pointRadius: 1.5, segment: dash }); });
      }
    }
    $('caption').textContent = cap;
    if (chart) chart.destroy();
    chart = new Chart($('chart'), {
      type: type, data: { labels: lab, datasets: ds },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: legend, labels: { boxWidth: 10, font: { size: 11 }, color: tc } },
          tooltip: { callbacks: { label: function (c) { return c.dataset.label + ': ' + (c.parsed.y === null ? '—' : c.parsed.y.toFixed(st.dec)); } } }
        },
        scales: {
          x: { ticks: { font: { size: 11 }, color: tc, maxTicksLimit: 8 }, grid: { color: gcol } },
          y: { type: logY ? 'logarithmic' : 'linear', ticks: { font: { size: 11 }, color: tc, maxTicksLimit: 5, callback: function (x) { return +x.toPrecision(3); } }, grid: { color: gcol } }
        }
      }
    });
  }

  /* ---------- 8. Excel support ---------- */
  function parseText(text) {
    var rows = text.replace(/\r/g, '').split('\n');
    while (rows.length && rows[rows.length - 1] === '') rows.pop();
    return rows.map(function (r) {
      return r.split(r.indexOf('\t') >= 0 ? '\t' : ',').map(function (c) { return c.trim().replace(/^"|"$/g, ''); });
    });
  }
  function stripLabels(cells) {
    var notes = [];
    if (cells.length > 1 && cells[0].every(function (c) { return num(c) === null; })) { cells.shift(); notes.push('header row'); }
    if (cells.length && cells[0].length > 1 && cells.every(function (r) { return num(r[0]) === null; })) { cells = cells.map(function (r) { return r.slice(1); }); notes.push('label column'); }
    return { cells: cells, notes: notes };
  }
  function pasteBlock(g, r0, c0, text) {
    var p = stripLabels(parseText(text)), cells = p.cells;
    if (!cells.length) return;
    var rows = g === 'h' ? H : F, n = gcols(S[cur]).length, clipR = 0, clipC = 0, hit = {};
    cells.forEach(function (row, i) {
      if (r0 + i >= rows) { clipR++; return; }
      row.forEach(function (val, j) {
        if (c0 + j >= n) { if (i === 0) clipC++; return; }
        setCell(g, r0 + i, c0 + j, val); hit[(r0 + i) + '-' + (c0 + j)] = 1;
      });
    });
    document.querySelectorAll('#' + (g === 'h' ? 'hist-grid' : 'fut-grid') + ' input').forEach(function (i) {
      i.value = getCell(g, +i.dataset.i, +i.dataset.ci);
      if (hit[i.dataset.i + '-' + i.dataset.ci]) { i.classList.add('flash'); setTimeout(function () { i.classList.remove('flash'); }, 60); }
    });
    refresh();
    var id = g === 'h' ? 'hist-msg' : 'fut-msg', lab = g === 'h' ? labels[r0] : labels[H + r0];
    var t = 'Pasted ' + (cells.length - clipR) + ' × ' + Math.min(cells[0].length, n - c0) + ' from ' + lab + (p.notes.length ? ' · skipped ' + p.notes.join(' and ') : '');
    if (clipR || clipC) {
      t += ' · ' + (clipR ? clipR + ' row' + (clipR > 1 ? 's' : '') : '') + (clipR && clipC ? ' and ' : '') + (clipC ? clipC + ' column' + (clipC > 1 ? 's' : '') : '') + ' did not fit';
      msg(id, t, 'warn');
    } else msg(id, t);
  }
  function copyText(text, id, okText) {
    function ok() { msg(id, okText); }
    function fb() {
      var ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); ok(); } catch (x) { msg(id, 'Copy failed. Select the text and copy it manually.', 'warn'); }
      document.body.removeChild(ta);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(ok, fb); else fb();
  }
  function copyGrid(g) {
    var n = gcols(S[cur]).length, rows = g === 'h' ? H : F, out = [];
    for (var r = 0; r < rows; r++) { var line = []; for (var c = 0; c < n; c++) line.push(getCell(g, r, c)); out.push(line.join('\t')); }
    copyText(out.join('\n'), g === 'h' ? 'hist-msg' : 'fut-msg', 'Copied ' + rows + ' × ' + n + '. Paste into Excel.');
  }
  function loadGridFile(file) {
    var rd = new FileReader();
    rd.onload = function () {
      var p = stripLabels(parseText(String(rd.result))), c = p.cells, gc = gcols(S[cur]), n = gc.length;
      if (c.length !== N) { msg('load-msg', 'Expected ' + N + ' rows (' + H + ' history + ' + F + ' projection), found ' + c.length + '. Nothing was loaded.', 'err'); return; }
      if (c.some(function (r) { return r.length !== n; })) {
        msg('load-msg', 'Expected ' + n + ' column' + (n > 1 ? 's' : '') + (n > 1 ? ' (' + gc.map(function (x) { return x.head; }).join(', ') + ')' : '') + '. Nothing was loaded.', 'err'); return;
      }
      c.forEach(function (row, i) { row.forEach(function (val, j) { if (i < H) setCell('h', i, j, val); else setCell('f', i - H, j, val); }); });
      buildVariable();
      msg('load-msg', 'Loaded ' + file.name + ' · ' + N + ' rows × ' + n + (p.notes.length ? ' · skipped ' + p.notes.join(' and ') : ''));
    };
    rd.readAsText(file);
  }

  /* ---------- 9. Events and start-up ---------- */
  function onGridInput(e) {
    var t = e.target;
    if (!t.dataset || t.dataset.g === undefined) return;
    setCell(t.dataset.g, +t.dataset.i, +t.dataset.ci, t.value);
    refresh();
  }
  function onGridPaste(e) {
    var t = e.target;
    if (!t.dataset || t.dataset.g === undefined) return;
    var text = (e.clipboardData || window.clipboardData).getData('text');
    if (!/[\t\n]/.test(text.replace(/\n$/, ''))) return; /* single value: normal paste */
    e.preventDefault();
    pasteBlock(t.dataset.g, +t.dataset.i, +t.dataset.ci, text);
  }
  ['hist-grid', 'fut-grid'].forEach(function (id) { $(id).addEventListener('input', onGridInput); $(id).addEventListener('paste', onGridPaste); });
  $('hist-copy').addEventListener('click', function () { copyGrid('h'); });
  $('fut-copy').addEventListener('click', function () { copyGrid('f'); });
  $('load-btn').addEventListener('click', function () { $('load-file').click(); });
  $('load-file').addEventListener('change', function () { var f = $('load-file').files[0]; if (f) loadGridFile(f); $('load-file').value = ''; });

  $('mode-toggle').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; S[cur].mode = b.dataset.m; buildVariable(); });
  $('view-toggle').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    view = b.dataset.v;
    $('view-toggle').querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === b); });
    refresh();
  });
  $('slider').addEventListener('input', refresh);
  $('compare').addEventListener('change', refresh);
  $('logy').addEventListener('change', refresh);
  $('label-select').addEventListener('change', function () { S[cur].sel = $('label-select').value; buildVariable(); });
  $('chips').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; cur = b.dataset.id; $('variable').value = cur; buildVariable(); });
  $('variable').addEventListener('change', function () { cur = $('variable').value; buildVariable(); });

  $('tenor-apply').addEventListener('click', function () {
    var st = S[cur], err = $('tenor-error');
    var raw = $('tenor-input').value.split(/[,\s]+/).filter(Boolean).map(function (s) { return s.toUpperCase(); });
    var problem = checkTenors(raw, 'Tenors');
    if (problem) { err.textContent = problem.replace(/^Tenors: /, ''); return; }
    var u = raw.slice().sort(function (a, b) { return tenorYears(a) - tenorYears(b); });
    st.labels.forEach(function (l) { u.forEach(function (t) { if (!st.D[l][t]) addTenor(st, l, t); }); });
    st.cols = u; buildVariable();
  });
  $('label-apply').addEventListener('click', function () {
    var st = S[cur], err = $('label-error');
    var raw = $('label-input').value.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    var problem = checkLabels(raw, 'Labels');
    if (problem) { err.textContent = problem; return; }
    var last = st.labels[st.labels.length - 1];
    raw.forEach(function (l) { if (!st.D[l]) st.D[l] = deep(st.D[last]); }); /* new label starts as a copy of the last one */
    st.labels = raw;
    if (st.labels.indexOf(st.sel) < 0) st.sel = st.labels[0];
    buildVariable();
  });

  /* export */
  $('btn-download').addEventListener('click', function () {
    var blob = new Blob([lastOutput.text], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'scenario_inputs.json';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  });
  $('btn-copy').addEventListener('click', function () { copyText(lastOutput.text, 'export-note', 'Copied to clipboard.'); });

  /* scenarios */
  function afterStateChange() {
    if (order.indexOf(cur) < 0) cur = order[0];
    $('variable').value = cur; buildVariable();
  }
  $('sc-save').addEventListener('click', function () {
    var name = $('sc-name').value.trim();
    if (!storageOK) { msg('sc-msg', 'Browser storage is unavailable here, so nothing can be saved. Use Download JSON instead.', 'err'); return; }
    if (!name) { msg('sc-msg', 'Enter a name first.', 'err'); return; }
    var all = getScenarios();
    if (all[name] && !window.confirm('Replace the saved scenario "' + name + '"?')) return;
    all[name] = { savedAt: Date.now(), state: snapshot() };
    if (!lsSet('scenarios', all)) { msg('sc-msg', 'Could not save (browser storage is full or blocked).', 'err'); return; }
    renderScenarioList(); $('sc-list').value = name; msg('sc-msg', 'Saved "' + name + '".');
  });
  $('sc-load').addEventListener('click', function () {
    var name = $('sc-list').value, all = getScenarios();
    if (!name || !all[name]) return;
    var res = restore(all[name].state);
    if (res.error) { msg('sc-msg', res.error + ' Nothing was loaded.', 'err'); return; }
    afterStateChange();
    msg('sc-msg', 'Loaded "' + name + '".' + (res.notes.length ? ' ' + res.notes.join(' ') : ''), res.notes.length ? 'warn' : '');
  });
  $('sc-del').addEventListener('click', function () {
    var name = $('sc-list').value, all = getScenarios();
    if (!name || !all[name]) return;
    if (!window.confirm('Delete the saved scenario "' + name + '"?')) return;
    delete all[name]; lsSet('scenarios', all); renderScenarioList(); msg('sc-msg', 'Deleted "' + name + '".');
  });
  $('sc-import').addEventListener('click', function () { $('sc-file').click(); });
  $('sc-file').addEventListener('change', function () {
    var f = $('sc-file').files[0]; $('sc-file').value = '';
    if (!f) return;
    var rd = new FileReader();
    rd.onload = function () {
      var obj;
      try { obj = JSON.parse(String(rd.result)); } catch (x) { msg('sc-msg', 'That file is not valid JSON. Nothing was loaded.', 'err'); return; }
      var res = importEngine(obj);
      if (res.errs.length) { msg('sc-msg', 'Nothing was loaded. ' + res.errs.slice(0, 3).join(' ') + (res.errs.length > 3 ? ' (+' + (res.errs.length - 3) + ' more)' : ''), 'err'); return; }
      afterStateChange();
      msg('sc-msg', 'Imported ' + res.n + ' variable' + (res.n > 1 ? 's' : '') + ' from ' + f.name + '.' + (res.warn.length ? ' Ignored unknown: ' + res.warn.join(', ') + '.' : ''), res.warn.length ? 'warn' : '');
    };
    rd.readAsText(f);
  });
  function resetAll() { initAll(); cur = order[0]; $('variable').value = cur; buildVariable(); }
  $('sc-reset').addEventListener('click', function () {
    if (!window.confirm('Reset every variable to its defaults? Your unsaved changes will be lost.')) return;
    resetAll(); msg('sc-msg', 'Reset to defaults.');
  });
  $('restore-fresh').addEventListener('click', function () {
    resetAll(); lsDel('draft'); $('restore').hidden = true;
  });
  window.addEventListener('pagehide', flushDraft);

  /* start */
  document.title = CFG.title || 'Scenario inputs';
  $('page-title').textContent = CFG.title || 'Scenario inputs';
  (function fillDropdown() {
    var sel = $('variable'), groups = {}, gOrder = [];
    order.forEach(function (id) {
      var g = S[id].spec.group || '';
      if (!groups[g]) { groups[g] = []; gOrder.push(g); }
      groups[g].push(id);
    });
    gOrder.forEach(function (g) {
      var parent = sel;
      if (g) { parent = document.createElement('optgroup'); parent.label = g; sel.appendChild(parent); }
      groups[g].forEach(function (id) {
        var o = document.createElement('option'); o.value = id;
        o.textContent = S[id].spec.label + KIND_SUFFIX[S[id].kind];
        parent.appendChild(o);
      });
    });
    sel.value = cur;
  })();

  if (!storageOK) $('storage-note').textContent = 'Browser storage is unavailable (private window or blocked), so drafts and saved scenarios are switched off. Download JSON still works.';
  else $('storage-note').textContent = 'Saved in this browser only. Use Download JSON for a copy you can share or keep; Import JSON loads it back.';
  renderScenarioList();

  var draft = storageOK ? lsGet('draft') : null;
  if (draft && draft.state) {
    var defaultsJson = JSON.stringify(snapshot());
    var res = restore(draft.state);
    /* only announce a restore when it actually differs from the defaults */
    if (!res.error && res.applied && JSON.stringify(snapshot()) !== defaultsJson) {
      $('restore').hidden = false;
      $('restore-text').textContent = 'Restored your unsaved draft from ' + fmtDate(draft.savedAt) + '.' + (res.notes.length ? ' ' + res.notes.join(' ') : '');
    }
  }
  buildVariable();
})();
