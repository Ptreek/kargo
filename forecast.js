// Kargo forecasting engine — classical models + a real in-browser MLP.
//
// No external libraries. Works in the browser as `window.KargoForecast`
// and in Node via `module.exports` (used by tests/forecast.test.js).
//
// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------
// forecastSeries(values, opts?) -> {
//   model:       'moving-average' | 'holt' | 'linear' | 'seasonal' | 'mlp'
//                | 'mean-fallback',
//   modelLabel:  { ar, en },              // honest, human-readable model name
//   daily:       number[horizon],         // forecast per future day (>= 0)
//   dates:       string[horizon],         // ISO dates for `daily`
//   total:       number,                  // sum(daily)
//   lower/upper: number[horizon],         // ~80% interval per day, from
//                                         // backtest MAE, widening with step
//   mae, mape:   number | null,           // backtest error of the chosen
//                                         // model (mape is a PERCENT, e.g.
//                                         // 12.5 means 12.5%); null on fallback
//   samples:     number,                  // points used from `values`
//   confidence:  'low' | 'medium' | 'high',
//   fallback:    boolean,                 // true when < 10 points: plain mean,
//                                         // no accuracy claim is made
//   scores:      [{ model, modelLabel:{ar,en}, mae, mape }],  // backtest
//                                         // comparison of every model that
//                                         // had enough training data
//   backtestDays: number                  // holdout size used for scores
// }
//   opts: { horizon = 7, dates, model }
//     values: daily consumption, oldest -> newest. Non-finite / negative
//             entries are treated as 0 so alignment with `dates` is kept.
//     dates:  optional ISO 'YYYY-MM-DD' strings (or Date objects) aligned
//             with `values`. If omitted, the series is assumed to end today.
//     model:  optional, force one model id instead of backtest selection
//             (scores are still computed and returned).
//
// analyzeSeries(values, opts?) -> forecastSeries(...) plus {
//   anomalies: [{ index, date, value, expected, kind: 'spike' | 'drop' }],
//   stockoutRisk:     number 0..1 | null, // P(demand during lead time >
//                                         // onHand), normal approx. from
//                                         // forecast + backtest MAE;
//                                         // null when onHand not supplied
//   daysCoverForecast: number | null,     // days until forecast demand
//                                         // exhausts onHand (fractional);
//                                         // null when onHand not supplied
//                                         // or forecast demand is ~0
//   avgDailyForecast: number,
//   suggestedQty(coverDays = 7, leadDays, safetyPct = 20) -> number,
//                     // forecast demand over cover+lead days, inflated by
//                     // safetyPct, minus onHand, floored at 0. A function,
//                     // so it does not survive JSON.stringify — use
//                     // `reorder` for a plain-object snapshot.
//   reorder: { qty, coverDays, leadDays, safetyPct, onHand,
//              avgDailyForecast } | null  // defaults: cover 7d, safety 20%
// }
//   opts: { horizon = max(14, 2*leadDays), dates, onHand, leadDays = 2,
//           coverDays = 7, safetyPct = 20, model }
//
// detectAnomalies(values, dates?) -> anomalies array (same shape as above).
// MODELS -> [{ id, label: {ar,en} }] for every selectable model.
// version -> string.
//
// ---------------------------------------------------------------------------
// How model selection works (honest backtest, no cherry-picking)
// ---------------------------------------------------------------------------
// The last holdout days — max(7, 20% of the series), capped at 14 and at
// 40% of the series — are held out. Every model that has enough training
// points is fit on the rest and scored on the holdout (MAE primary, MAPE
// tie-break; MAPE denominators are floored at 1% of the series mean so
// zero-consumption days cannot explode it). The winner is refit on the
// full series and used for the forecast. With < 10 points no model is
// trusted: a flat mean is returned with fallback:true, confidence:'low'.
//
// The MLP is a real 8-12-1 neural network trained here, in the page:
// inputs are lags 1/2/3/7/14, the trailing 7-day mean, and sin/cos of the
// target weekday; tanh hidden layer, linear output, inputs/target
// standardized, full-batch Adam (lr 0.01, L2 1e-4), fixed seeds, and an
// average of 3 independently-seeded nets for stability. Multi-step
// forecasts are recursive (each prediction feeds the next step's lags).
// A 90-day series trains in well under a second.
(function (root) {
  'use strict';

  var DAY_MS = 86400000;
  var MIN_POINTS = 10; // below this: mean fallback, no accuracy claim

  // ------------------------------------------------------------- utilities
  function clamp(x, lo, hi) { return x < lo ? lo : x > hi ? hi : x; }
  // Numeric option guard: NaN/Infinity/non-numeric fall back to a sane
  // default instead of poisoning loops (demandOver(Infinity) never ends)
  // or leaking NaN into risk/qty outputs.
  function numOpt(v, dflt, lo, hi) {
    var x = Number(v);
    if (!isFinite(x)) x = dflt;
    return clamp(x, lo, hi);
  }
  function mean(a) {
    if (!a.length) return 0;
    var s = 0; for (var i = 0; i < a.length; i++) s += a[i];
    return s / a.length;
  }
  function median(a) {
    if (!a.length) return 0;
    var s = a.slice().sort(function (x, y) { return x - y; });
    var m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }
  function std(a, mu) {
    if (a.length < 2) return 0;
    var s = 0; for (var i = 0; i < a.length; i++) s += (a[i] - mu) * (a[i] - mu);
    return Math.sqrt(s / (a.length - 1));
  }
  function round(x, dp) {
    var f = Math.pow(10, dp == null ? 3 : dp);
    return Math.round(x * f) / f;
  }
  // Deterministic PRNG (mulberry32) so MLP training is reproducible.
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  // Normal CDF via erf approximation (Abramowitz-Stegun 7.1.26).
  function normCdf(z) {
    var t = 1 / (1 + 0.2316419 * Math.abs(z));
    var d = 0.3989422804014327 * Math.exp(-z * z / 2);
    var p = d * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 +
      t * (-1.821255978 + t * 1.330274429))));
    return z > 0 ? 1 - p : p;
  }

  // ----------------------------------------------------------------- dates
  function isoOf(ms) { return new Date(ms).toISOString().slice(0, 10); }
  function parseDateMs(d) {
    if (d instanceof Date) return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
    var p = String(d).slice(0, 10).split('-');
    if (p.length === 3) return Date.UTC(+p[0], +p[1] - 1, +p[2]);
    var t = Date.parse(d);
    return isNaN(t) ? NaN : t;
  }
  function weekdayOfMs(ms) { return new Date(ms).getUTCDay(); } // 0=Sun..6=Sat
  // Aligned date-ms array for the series. If caller dates do not line up
  // 1:1, only the last one is trusted (series end) and the rest are
  // counted backwards daily; with no dates the series ends today (UTC).
  function seriesDatesMs(n, dates) {
    var endMs;
    if (dates && dates.length === n && n > 0) {
      var exact = dates.map(parseDateMs);
      if (exact.every(function (m) { return isFinite(m); })) return exact;
    }
    if (dates && dates.length) {
      endMs = parseDateMs(dates[dates.length - 1]);
      if (!isFinite(endMs)) endMs = Date.now();
    } else {
      endMs = Date.now();
    }
    endMs = Math.floor(endMs / DAY_MS) * DAY_MS;
    var out = [];
    for (var i = n - 1; i >= 0; i--) out.push(endMs - i * DAY_MS); // ascending, aligned with values
    return out;
  }
  function futureDatesMs(lastMs, horizon) {
    var out = [];
    for (var i = 1; i <= horizon; i++) out.push(lastMs + i * DAY_MS);
    return out;
  }

  function cleanValues(values) {
    if (!Array.isArray(values)) return [];
    return values.map(function (v) {
      var x = Number(v);
      return isFinite(x) && x > 0 ? x : 0;
    });
  }
  // A point only counts as a real sample when it is a finite, non-negative
  // number (0 consumption is real). NaN/Infinity/negative/garbage entries
  // are zero-filled for date alignment but must not inflate `samples` or
  // the confidence claim.
  function validCount(values) {
    if (!Array.isArray(values)) return 0;
    var c = 0;
    values.forEach(function (v) {
      if (v === null || v === undefined || v === '') return;
      var x = Number(v);
      if (isFinite(x) && x >= 0) c++;
    });
    return c;
  }
  // Generous sanity cap so no model (esp. recursive MLP / Holt trend) can
  // run away to absurd quantities on noisy cafe data.
  function forecastCap(values) {
    var mx = values.length ? Math.max.apply(null, values) : 0;
    return Math.max(mean(values) * 5, mx * 3, 1);
  }
  function sanitize(preds, cap) {
    return preds.map(function (p) {
      return isFinite(p) ? clamp(p, 0, cap) : 0;
    });
  }

  // ---------------------------------------------------------------- models
  // Each fit(values, datesMs) returns predict(horizon, futureMs) -> number[].
  function fitMovingAverage(values) {
    var w = values.slice(-Math.min(7, values.length));
    var level = mean(w);
    return function (horizon) {
      var out = []; for (var i = 0; i < horizon; i++) out.push(level);
      return out;
    };
  }

  function fitHolt(values) {
    var n = values.length;
    var k = Math.min(6, n - 1);
    var initTrend = k > 0 ? (values[k] - values[0]) / k : 0;
    var phi = 0.92; // damped trend: cafe demand does not grow forever
    var best = null;
    [0.2, 0.4, 0.6, 0.8].forEach(function (alpha) {
      [0.05, 0.1, 0.2, 0.3].forEach(function (beta) {
        var level = values[0], trend = initTrend, sse = 0;
        for (var t = 1; t < n; t++) {
          var pred = level + phi * trend;
          sse += (values[t] - pred) * (values[t] - pred);
          var prevLevel = level;
          level = alpha * values[t] + (1 - alpha) * (level + phi * trend);
          trend = beta * (level - prevLevel) + (1 - beta) * phi * trend;
        }
        if (!best || sse < best.sse) best = { sse: sse, level: level, trend: trend };
      });
    });
    var level = best.level, trend = best.trend;
    // Cap trend at +-20% of level per day; beyond that it is noise, not signal.
    trend = clamp(trend, -0.2 * Math.max(level, 1), 0.2 * Math.max(level, 1));
    return function (horizon) {
      var out = [], dampSum = 0, p = 1;
      for (var i = 0; i < horizon; i++) {
        p *= phi; dampSum += p;
        out.push(level + trend * dampSum);
      }
      return out;
    };
  }

  function ols(values) {
    var n = values.length, sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (var i = 0; i < n; i++) { sx += i; sy += values[i]; sxx += i * i; sxy += i * values[i]; }
    var denom = n * sxx - sx * sx;
    var slope = denom === 0 ? 0 : (n * sxy - sx * sy) / denom;
    var intercept = (sy - slope * sx) / n;
    var cap = 0.2 * Math.max(mean(values), 1);
    slope = clamp(slope, -cap, cap);
    return { intercept: intercept, slope: slope, n: n };
  }
  function fitLinear(values) {
    var fit = ols(values);
    return function (horizon) {
      var out = [];
      for (var i = 0; i < horizon; i++) out.push(fit.intercept + fit.slope * (fit.n + i));
      return out;
    };
  }

  // Weekday factors (shrunk toward 1 so one odd Friday cannot dominate),
  // linear trend on the deseasonalized series, then re-seasonalize.
  function fitSeasonal(values, datesMs) {
    var overall = mean(values) || 1;
    var sums = [0, 0, 0, 0, 0, 0, 0], counts = [0, 0, 0, 0, 0, 0, 0];
    values.forEach(function (v, i) {
      var wd = weekdayOfMs(datesMs[i]);
      sums[wd] += v; counts[wd]++;
    });
    var shrink = 2; // pseudo-observations at the overall mean
    var factors = sums.map(function (s, wd) {
      var f = ((s + shrink * overall) / (counts[wd] + shrink)) / overall;
      return clamp(f, 0.3, 3);
    });
    var deseas = values.map(function (v, i) { return v / factors[weekdayOfMs(datesMs[i])]; });
    var fit = ols(deseas);
    return function (horizon, futureMs) {
      var out = [];
      for (var i = 0; i < horizon; i++) {
        var base = fit.intercept + fit.slope * (fit.n + i);
        out.push(base * factors[weekdayOfMs(futureMs[i])]);
      }
      return out;
    };
  }

  // ------------------------------------------------------------- MLP model
  var MLP_INPUTS = 8, MLP_HIDDEN = 12, MLP_LAGS = [1, 2, 3, 7, 14];
  function mlpFeatures(history, targetMs, mu, sigma) {
    var n = history.length;
    var feats = MLP_LAGS.map(function (lag) { return (history[n - lag] - mu) / sigma; });
    feats.push((mean(history.slice(-7)) - mu) / sigma);
    var angle = 2 * Math.PI * weekdayOfMs(targetMs) / 7;
    feats.push(Math.sin(angle), Math.cos(angle));
    return feats;
  }
  // One 8-12-1 net, tanh hidden, linear output, full-batch Adam.
  function trainOneNet(X, Y, seed, epochs) {
    var rand = mulberry32(seed);
    var H = MLP_HIDDEN, I = MLP_INPUTS;
    function xavier(fanIn, fanOut) {
      var lim = Math.sqrt(6 / (fanIn + fanOut));
      return (rand() * 2 - 1) * lim;
    }
    var W1 = [], b1 = [], W2 = [], b2 = 0, i, j;
    for (j = 0; j < H; j++) {
      W1.push([]); b1.push(0);
      for (i = 0; i < I; i++) W1[j].push(xavier(I, H));
      W2.push(xavier(H, 1));
    }
    // Adam moments, same shapes as parameters.
    function zerosLike(W) { return W.map(function (r) { return r.map(function () { return 0; }); }); }
    var mW1 = zerosLike(W1), vW1 = zerosLike(W1);
    var mb1 = b1.map(function () { return 0; }), vb1 = b1.map(function () { return 0; });
    var mW2 = W2.map(function () { return 0; }), vW2 = W2.map(function () { return 0; });
    var mb2 = 0, vb2 = 0;
    var lr = 0.01, b1c = 0.9, b2c = 0.999, eps = 1e-8, l2 = 1e-4;
    var N = X.length;
    for (var epoch = 1; epoch <= epochs; epoch++) {
      var gW1 = zerosLike(W1), gb1 = b1.map(function () { return 0; });
      var gW2 = W2.map(function () { return 0; }), gb2 = 0;
      for (var s = 0; s < N; s++) {
        var x = X[s], hidden = [], out = b2;
        for (j = 0; j < H; j++) {
          var z = b1[j];
          for (i = 0; i < I; i++) z += W1[j][i] * x[i];
          hidden.push(Math.tanh(z));
          out += W2[j] * hidden[j];
        }
        var dOut = 2 * (out - Y[s]) / N; // d(MSE)/d(out)
        gb2 += dOut;
        for (j = 0; j < H; j++) {
          gW2[j] += dOut * hidden[j] + l2 * W2[j] / N;
          var dz = dOut * W2[j] * (1 - hidden[j] * hidden[j]);
          gb1[j] += dz;
          for (i = 0; i < I; i++) gW1[j][i] += dz * x[i] + l2 * W1[j][i] / N;
        }
      }
      var bc1 = 1 - Math.pow(b1c, epoch), bc2 = 1 - Math.pow(b2c, epoch);
      function adam(param, grad, m, v) {
        m = b1c * m + (1 - b1c) * grad;
        v = b2c * v + (1 - b2c) * grad * grad;
        return [param - lr * (m / bc1) / (Math.sqrt(v / bc2) + eps), m, v];
      }
      for (j = 0; j < H; j++) {
        var r = adam(b1[j], gb1[j], mb1[j], vb1[j]); b1[j] = r[0]; mb1[j] = r[1]; vb1[j] = r[2];
        r = adam(W2[j], gW2[j], mW2[j], vW2[j]); W2[j] = r[0]; mW2[j] = r[1]; vW2[j] = r[2];
        for (i = 0; i < I; i++) {
          r = adam(W1[j][i], gW1[j][i], mW1[j][i], vW1[j][i]);
          W1[j][i] = r[0]; mW1[j][i] = r[1]; vW1[j][i] = r[2];
        }
      }
      var rb = adam(b2, gb2, mb2, vb2); b2 = rb[0]; mb2 = rb[1]; vb2 = rb[2];
    }
    return function predictOne(x) {
      var out = b2;
      for (var j = 0; j < H; j++) {
        var z = b1[j];
        for (var i = 0; i < I; i++) z += W1[j][i] * x[i];
        out += W2[j] * Math.tanh(z);
      }
      return out;
    };
  }
  function fitMlp(values, datesMs) {
    var mu = mean(values);
    var sigma = std(values, mu) || Math.max(mu, 1);
    var X = [], Y = [];
    for (var t = 14; t < values.length; t++) {
      X.push(mlpFeatures(values.slice(0, t), datesMs[t], mu, sigma));
      Y.push((values[t] - mu) / sigma);
    }
    // Enough full-batch Adam steps to converge, bounded for speed:
    // ~76 samples (90 days) -> 180 epochs x 3 nets, well under a second.
    var epochs = X.length > 50 ? 180 : 240;
    var nets = [42, 1337, 2024].map(function (seed) {
      return trainOneNet(X, Y, seed, epochs);
    });
    var cap = forecastCap(values);
    return function (horizon, futureMs) {
      var history = values.slice(), out = [];
      for (var i = 0; i < horizon; i++) {
        var x = mlpFeatures(history, futureMs[i], mu, sigma);
        var z = mean(nets.map(function (net) { return net(x); }));
        var pred = clamp(z * sigma + mu, 0, cap);
        if (!isFinite(pred)) pred = mu;
        out.push(pred);
        history.push(pred); // recursive: prediction becomes tomorrow's lag
      }
      return out;
    };
  }

  var MODELS = [
    { id: 'moving-average', minTrain: 3, fit: fitMovingAverage,
      label: { ar: 'متوسط متحرك (7 أيام)', en: 'Moving average (7d)' } },
    { id: 'holt', minTrain: 4, fit: fitHolt,
      label: { ar: 'تنعيم أسي Holt (اتجاه)', en: 'Holt exponential smoothing' } },
    { id: 'linear', minTrain: 4, fit: fitLinear,
      label: { ar: 'انحدار خطي', en: 'Linear regression' } },
    { id: 'seasonal', minTrain: 14, fit: fitSeasonal,
      label: { ar: 'موسمية يوم الأسبوع + اتجاه', en: 'Weekday seasonality + trend' } },
    { id: 'mlp', minTrain: 21, fit: fitMlp,
      label: { ar: 'شبكة عصبية MLP', en: 'Neural network (MLP)' } }
  ];
  var FALLBACK_LABEL = { ar: 'متوسط بسيط (بيانات قليلة)', en: 'Simple mean (little data)' };
  function modelById(id) {
    for (var i = 0; i < MODELS.length; i++) if (MODELS[i].id === id) return MODELS[i];
    return null;
  }


  // ------------------------------------------------ Egypt occasions/time
  // Calendar features are computed, never invented: fixed Egypt holidays,
  // Ramadan/Eids/Mawlid via the Islamic calendar (may differ by a day from
  // the official moon sighting), Egypt weekend (Fri/Sat), month start/end
  // (payday pattern) and month-of-year seasonality. A feature only moves
  // the forecast when the cafe's own sales/consumption history contains at
  // least 3 such days; its factor is learned from that history, shrunk
  // toward 1, so no occasion effect is claimed without evidence.
  var FIXED_HOLIDAYS = { '01-07':1,'01-25':1,'04-25':1,'05-01':1,'06-30':1,'07-23':1,'10-06':1 };
  var islamicFmt = null;
  try { islamicFmt = new Intl.DateTimeFormat('en-u-ca-islamic', { day:'numeric', month:'numeric', timeZone:'UTC' }); } catch (e) { islamicFmt = null; }
  function islamicDayMonth(ms) {
    if (!islamicFmt) return null;
    try {
      var parts = islamicFmt.formatToParts(new Date(ms)), d = null, m = null;
      parts.forEach(function (x) { if (x.type === 'day') d = +x.value; if (x.type === 'month') m = +x.value; });
      return (d && m) ? { day:d, month:m } : null;
    } catch (e) { return null; }
  }
  function occasionInfo(ms) {
    var dt = new Date(ms), wd = dt.getUTCDay();
    var mmdd = String(dt.getUTCMonth()+1).padStart(2,'0') + '-' + String(dt.getUTCDate()).padStart(2,'0');
    var isl = islamicDayMonth(ms);
    var info = {
      weekend: wd === 5 || wd === 6,
      holiday: !!FIXED_HOLIDAYS[mmdd],
      ramadan: !!(isl && isl.month === 9),
      eidFitr: !!(isl && isl.month === 10 && isl.day <= 3),
      eidAdha: !!(isl && isl.month === 12 && isl.day >= 10 && isl.day <= 13),
      mawlid: !!(isl && isl.month === 3 && isl.day === 12),
      islamicNewYear: !!(isl && isl.month === 1 && isl.day === 1),
      monthStart: dt.getUTCDate() <= 3,
      monthEnd: dt.getUTCDate() >= 28,
      month: dt.getUTCMonth()
    };
    info.eid = info.eidFitr || info.eidAdha;
    info.holiday = info.holiday || info.mawlid || info.islamicNewYear;
    var next = occasionInfoRaw(ms + DAY_MS);
    info.preHoliday = !info.eid && !info.holiday && (next.eid || next.holiday);
    info.labels = [];
    if (info.ramadan) info.labels.push({ ar:'رمضان', en:'Ramadan' });
    if (info.eidFitr) info.labels.push({ ar:'عيد الفطر', en:'Eid al-Fitr' });
    if (info.eidAdha) info.labels.push({ ar:'عيد الأضحى', en:'Eid al-Adha' });
    if (info.holiday && !info.eid) info.labels.push({ ar:'إجازة رسمية', en:'Public holiday' });
    if (info.preHoliday) info.labels.push({ ar:'قبل إجازة/عيد', en:'Before a holiday/Eid' });
    if (info.weekend) info.labels.push({ ar:'ويك إند', en:'Weekend' });
    return info;
  }
  function occasionInfoRaw(ms) { // next-day probe without recursion
    var dt = new Date(ms);
    var mmdd = String(dt.getUTCMonth()+1).padStart(2,'0') + '-' + String(dt.getUTCDate()).padStart(2,'0');
    var isl = islamicDayMonth(ms);
    return {
      eid: !!(isl && ((isl.month === 10 && isl.day <= 3) || (isl.month === 12 && isl.day >= 10 && isl.day <= 13))),
      holiday: !!FIXED_HOLIDAYS[mmdd] || !!(isl && ((isl.month === 3 && isl.day === 12) || (isl.month === 1 && isl.day === 1)))
    };
  }
  var OCCASION_KEYS = ['ramadan','eid','holiday','preHoliday','monthStart','monthEnd'];
  // Learn one shrunk factor per occasion type from history. Weekend is
  // excluded here (weekday pattern is already in the base forecast) and
  // month seasonality needs 10+ days in that month.
  function learnOccasionFactors(values, datesMs) {
    // Learn on trend-detrended ratios so a growing cafe does not make
    // every recent occasion/month look like a sales booster.
    var fit = ols(values);
    var ratios = values.map(function (v, i) {
      var expected = Math.max(fit.intercept + fit.slope * i, 0.01);
      return v / expected;
    });
    var overall = mean(ratios) || 1, factors = {}, counts = {};
    OCCASION_KEYS.forEach(function (key) {
      var sum = 0, c = 0;
      ratios.forEach(function (v, i) { if (occasionInfo(datesMs[i])[key]) { sum += v; c++; } });
      counts[key] = c;
      if (c >= 3 && values.length - c >= 7) {
        var shrink = 5;
        factors[key] = clamp(((sum + shrink * overall) / (c + shrink)) / overall, 0.5, 2);
      } else factors[key] = 1;
    });
    // Month-of-year seasonality is only identifiable with most of a year
    // of history; below that it would just re-label the trend.
    var monthFactors = [];
    for (var m = 0; m < 12; m++) {
      var msum = 0, mc = 0;
      ratios.forEach(function (v, i) { if (new Date(datesMs[i]).getUTCMonth() === m) { msum += v; mc++; } });
      monthFactors[m] = (values.length >= 300 && mc >= 10)
        ? clamp(((msum + 10 * overall) / (mc + 10)) / overall, 0.6, 1.7) : 1;
    }
    return { factors: factors, counts: counts, monthFactors: monthFactors };
  }
  function occasionFactorFor(ms, learned) {
    var info = occasionInfo(ms), f = learned.monthFactors[info.month] || 1;
    OCCASION_KEYS.forEach(function (key) { if (info[key]) f *= learned.factors[key]; });
    return { factor: clamp(f, 0.5, 2.2), info: info };
  }
  function applyOccasions(preds, futureMs, trainValues, trainDatesMs) {
    var learned = learnOccasionFactors(trainValues, trainDatesMs);
    var occasions = [];
    var adjusted = preds.map(function (p, i) {
      var r = occasionFactorFor(futureMs[i], learned);
      if (r.info.labels.length) occasions.push({
        date: isoOf(futureMs[i]), labels: r.info.labels,
        factor: round(r.factor, 3), learned: Math.abs(r.factor - 1) > 0.01
      });
      return p * r.factor;
    });
    return { preds: adjusted, occasions: occasions, learned: learned };
  }

  // --------------------------------------------------------------- backtest
  function scorePredictions(actual, preds, seriesMean) {
    var mae = 0, mape = 0;
    // Zero-day protection: denominator floored at 10% of the series mean
    // AND each day's term capped at 200%, so a run of zero-consumption
    // days after a busy period cannot explode MAPE to thousands of
    // percent. MAE stays the primary, uncapped selection metric.
    var floor = Math.max(0.1 * seriesMean, 1e-9);
    for (var i = 0; i < actual.length; i++) {
      var err = Math.abs(actual[i] - preds[i]);
      mae += err;
      mape += Math.min(err / Math.max(Math.abs(actual[i]), floor), 2);
    }
    return {
      mae: mae / actual.length,
      mape: 100 * mape / actual.length // percent
    };
  }
  function backtest(values, datesMs) {
    var n = values.length;
    var holdout = clamp(Math.max(7, Math.round(0.2 * n)), 1,
      Math.min(14, Math.floor(0.4 * n)));
    var train = values.slice(0, n - holdout);
    var trainDates = datesMs.slice(0, n - holdout);
    var actual = values.slice(n - holdout);
    var futureMs = datesMs.slice(n - holdout);
    var cap = forecastCap(train);
    var seriesMean = mean(values);
    var scores = [];
    MODELS.forEach(function (m) {
      if (train.length < m.minTrain) return;
      var preds = sanitize(applyOccasions(m.fit(train, trainDates)(holdout, futureMs), futureMs, train, trainDates).preds, cap);
      var s = scorePredictions(actual, preds, seriesMean);
      scores.push({ model: m.id, modelLabel: m.label, mae: round(s.mae), mape: round(s.mape, 2) });
    });
    scores.sort(function (a, b) { return a.mae - b.mae || a.mape - b.mape; });
    return { scores: scores, holdout: holdout };
  }

  // ------------------------------------------------------------ forecasting
  function forecastSeries(values, opts) {
    opts = opts || {};
    var horizon = Math.round(numOpt(opts.horizon, 7, 1, 90));
    var vals = cleanValues(values);
    var n = vals.length;
    var valid = validCount(values);
    var datesMs = seriesDatesMs(n, opts.dates);
    var lastMs = n ? datesMs[n - 1] : Math.floor(Date.now() / DAY_MS) * DAY_MS;
    var futureMs = futureDatesMs(lastMs, horizon);
    var futureIso = futureMs.map(isoOf);

    if (n < MIN_POINTS || valid < MIN_POINTS) {
      var mu = mean(vals), sd = std(vals, mu);
      var dailyFb = [], lowerFb = [], upperFb = [];
      for (var i = 0; i < horizon; i++) {
        dailyFb.push(round(mu));
        lowerFb.push(round(Math.max(0, mu - sd)));
        upperFb.push(round(mu + sd));
      }
      return {
        model: 'mean-fallback', modelLabel: FALLBACK_LABEL,
        daily: dailyFb, dates: futureIso, total: round(mu * horizon),
        lower: lowerFb, upper: upperFb,
        mae: null, mape: null, samples: valid, invalidSamples: n - valid,
        confidence: 'low', fallback: true, scores: [], backtestDays: 0,
        occasions: applyOccasions(dailyFb, futureMs, vals, datesMs).occasions
      };
    }

    var bt = backtest(vals, datesMs);
    var forced = opts.model ? modelById(opts.model) : null;
    var chosenId = forced && n >= forced.minTrain ? forced.id
      : (bt.scores.length ? bt.scores[0].model : 'moving-average');
    var chosen = modelById(chosenId);
    var chosenScore = null;
    bt.scores.forEach(function (s) { if (s.model === chosenId) chosenScore = s; });

    var occ = applyOccasions(chosen.fit(vals, datesMs)(horizon, futureMs), futureMs, vals, datesMs);
    var daily = sanitize(occ.preds, forecastCap(vals));
    // ~80% interval: sigma ~= 1.25 * MAE, widening with sqrt(step).
    var sigma = chosenScore ? 1.25 * chosenScore.mae : 0.3 * mean(vals);
    var lower = [], upper = [];
    daily.forEach(function (d, i) {
      var half = 1.28 * sigma * Math.sqrt(i + 1);
      lower.push(round(Math.max(0, d - half)));
      upper.push(round(d + half));
    });
    daily = daily.map(function (d) { return round(d); });

    var mape = chosenScore ? chosenScore.mape : null;
    var confidence = 'low';
    if (mape != null && valid >= 35 && mape <= 20) confidence = 'high';
    else if (mape != null && valid >= 21 && mape <= 35) confidence = 'medium';

    return {
      model: chosenId, modelLabel: chosen.label,
      daily: daily, dates: futureIso,
      total: round(daily.reduce(function (a, b) { return a + b; }, 0)),
      lower: lower, upper: upper,
      mae: chosenScore ? chosenScore.mae : null,
      mape: mape, samples: valid, invalidSamples: n - valid,
      confidence: confidence, fallback: false,
      scores: bt.scores, backtestDays: bt.holdout, occasions: occ.occasions
    };
  }

  // --------------------------------------------------------- anomaly scan
  // Expected value for a day = median of the OTHER same-weekday days, so
  // weekend peaks are normal and one spike cannot poison its own baseline.
  // Residuals are judged with a robust median/MAD z-score, plus a relative
  // size floor so tiny absolute wiggles on quiet materials never flag.
  function detectAnomalies(values, dates) {
    var vals = cleanValues(values);
    var n = vals.length;
    if (n < MIN_POINTS) return [];
    var datesMs = seriesDatesMs(n, dates);
    var byWeekday = [[], [], [], [], [], [], []];
    vals.forEach(function (v, i) { byWeekday[weekdayOfMs(datesMs[i])].push(i); });
    var overallMedian = median(vals);
    var expected = vals.map(function (v, i) {
      var peers = byWeekday[weekdayOfMs(datesMs[i])]
        .filter(function (j) { return j !== i; })
        .map(function (j) { return vals[j]; });
      return peers.length >= 2 ? median(peers) : overallMedian;
    });
    var residuals = vals.map(function (v, i) { return v - expected[i]; });
    var medRes = median(residuals);
    var mad = median(residuals.map(function (r) { return Math.abs(r - medRes); }));
    var sigma = Math.max(1.4826 * mad, 0.05 * Math.max(mean(vals), 1e-9), 1e-9);
    var out = [];
    vals.forEach(function (v, i) {
      var z = (residuals[i] - medRes) / sigma;
      var relFloor = 0.25 * Math.max(expected[i], mean(vals));
      if (Math.abs(z) > 3.5 && Math.abs(residuals[i]) > relFloor) {
        out.push({
          index: i, date: isoOf(datesMs[i]), value: round(v),
          expected: round(expected[i]),
          kind: residuals[i] > 0 ? 'spike' : 'drop'
        });
      }
    });
    return out;
  }

  // --------------------------------------------------------------- analysis
  function analyzeSeries(values, opts) {
    opts = opts || {};
    var leadDays = Math.round(numOpt(opts.leadDays, 2, 0, 60));
    var horizon = Math.round(numOpt(opts.horizon, Math.max(14, 2 * leadDays), 1, 90));
    var fc = forecastSeries(values, {
      horizon: horizon, dates: opts.dates, model: opts.model
    });
    var vals = cleanValues(values);
    var avgDailyForecast = fc.daily.length ? fc.total / fc.daily.length : 0;
    var onHand = opts.onHand == null || !isFinite(Number(opts.onHand))
      ? null : Math.max(0, Number(opts.onHand));

    function demandOver(days) {
      days = Math.round(numOpt(days, 0, 0, 365));
      var sum = 0;
      for (var i = 0; i < days; i++) {
        sum += i < fc.daily.length ? fc.daily[i] : avgDailyForecast;
      }
      return sum;
    }
    function suggestedQty(coverDays, lead, safetyPct) {
      var cover = numOpt(coverDays, 7, 0, 90);
      var ld = numOpt(lead, leadDays, 0, 60);
      var safety = numOpt(safetyPct, 20, 0, 200);
      var need = demandOver(Math.round(cover + ld)) * (1 + safety / 100);
      return round(Math.max(0, need - (onHand || 0)), 2);
    }

    var stockoutRisk = null, daysCoverForecast = null, reorder = null;
    if (onHand != null) {
      var muLead = demandOver(leadDays);
      var sigmaLead = (fc.mae != null ? 1.25 * fc.mae : 0.3 * avgDailyForecast) *
        Math.sqrt(Math.max(leadDays, 1));
      // No forecast demand at all -> no stockout risk (previously the
      // zero-variance normal approx. returned a meaningless 50%).
      // Zero variance with real demand is deterministic: risk is 0 or 1.
      if (muLead <= 0 && avgDailyForecast <= 0) stockoutRisk = 0;
      else if (leadDays === 0) stockoutRisk = onHand <= 0 && avgDailyForecast > 0 ? 1 : 0;
      else if (sigmaLead <= 0) stockoutRisk = onHand < muLead ? 1 : 0;
      else stockoutRisk = round(clamp(1 - normCdf((onHand - muLead) / sigmaLead), 0, 1), 3);

      if (avgDailyForecast > 0) {
        var cum = 0, cover = null;
        for (var i = 0; i < fc.daily.length; i++) {
          if (cum + fc.daily[i] >= onHand) {
            cover = i + (fc.daily[i] > 0 ? (onHand - cum) / fc.daily[i] : 0);
            break;
          }
          cum += fc.daily[i];
        }
        if (cover == null) cover = fc.daily.length + (onHand - cum) / avgDailyForecast;
        daysCoverForecast = round(Math.min(cover, 365), 1);
      }
      var coverDays = numOpt(opts.coverDays, 7, 0, 90);
      var safetyPct = numOpt(opts.safetyPct, 20, 0, 200);
      reorder = {
        qty: suggestedQty(coverDays, leadDays, safetyPct),
        coverDays: coverDays, leadDays: leadDays, safetyPct: safetyPct,
        onHand: onHand, avgDailyForecast: round(avgDailyForecast)
      };
    }

    fc.anomalies = detectAnomalies(vals, opts.dates);
    fc.stockoutRisk = stockoutRisk;
    fc.daysCoverForecast = daysCoverForecast;
    fc.avgDailyForecast = round(avgDailyForecast);
    fc.suggestedQty = suggestedQty;
    fc.reorder = reorder;
    return fc;
  }

  var api = {
    forecastSeries: forecastSeries,
    analyzeSeries: analyzeSeries,
    detectAnomalies: detectAnomalies,
    occasionInfo: occasionInfo,
    MODELS: MODELS.map(function (m) { return { id: m.id, label: m.label }; }),
    version: '1.1.0'
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.KargoForecast = api;
})(typeof window !== 'undefined' ? window
  : typeof globalThis !== 'undefined' ? globalThis : null);
