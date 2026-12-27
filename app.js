/*
 * 2027 정부지원금 계산기 (실업급여 · 육아휴직 · 청년미래적금)
 * 땅끝 청년어부 생존 노트 — https://blog.naver.com/vinza99
 *
 * 외부 라이브러리 없음. 파일 하나로 GitHub Pages에 올리면 그대로 동작합니다.
 * 기준 확인일: 2026-12-26 (아래 STANDARDS 상수만 고치면 다음 해 기준으로 갱신됩니다)
 */
(function (global) {
  'use strict';

  /* =====================================================================
   * 1. 기준 상수 (2026-12-26 확인)
   * ===================================================================== */
  var STANDARDS = {
    verifiedAt: '2026-12-26',
    blogUrl: 'https://blog.naver.com/vinza99',

    savings: {
      monthlyMin: 1000,
      monthlyMax: 500000,
      termMonths: 36,
      // 정부기여금에 붙는 이자는 기본금리 5%로 가정 (금융위원회 예시와 같은 방식)
      contributionInterestRate: 0.05,
      types: {
        general: { label: '일반형', short: '일반형 6%', rate: 0.06, monthlyCap: 30000 },
        preferred: { label: '우대형', short: '우대형 15%', rate: 0.15, monthlyCap: 75000 },
        local: { label: '지방 중소기업 우대형', short: '지방 중소기업 25%', rate: 0.25, monthlyCap: 125000 }
      }
    },

    unemployment: {
      // 이직일이 속한 해의 기준을 적용합니다 (신청일 기준 아님).
      years: {
        2027: {
          minWage: 10700,
          lower8h: 68480,      // 10,700 × 8h × 80% (확정)
          upperDraft: 70568,   // 시행령 개정안: 최저임금 × 8h × 1.374 × 60% (입법예고)
          upperCurrent: 68100  // 현행 시행령: 113,500 × 60%
        },
        2026: {
          minWage: 10320,
          lower8h: 66048,      // 10,320 × 8h × 80%
          upper: 68100
        }
      },
      daysUnder50: [120, 150, 180, 210, 240],
      daysOver50: [120, 180, 210, 240, 270],
      tenureLabels: ['1년 미만', '1년~3년 미만', '3년~5년 미만', '5년~10년 미만', '10년 이상'],
      days3: 91 // 이직 전 3개월 달력 일수 가정 (실제 89~92일)
    },

    parental: {
      floor: 700000, // 월 하한 70만 원 (모든 구간)
      bothCaps: [2500000, 2500000, 3000000, 3500000, 4000000, 4500000] // 6+6 부모육아휴직제 1~6개월차 상한
    }
  };

  /* =====================================================================
   * 2. 계산 함수 (순수 함수 · 테스트에서 직접 호출)
   * ===================================================================== */
  function clamp(n, min, max) {
    return Math.min(max, Math.max(min, n));
  }

  function floorWon(n) {
    return Math.floor(n + 1e-9);
  }

  function toNumber(v, fallback) {
    var n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  }

  /** 청년미래적금 3년 만기 예상 수령액 */
  function computeSavings(opts) {
    var o = opts || {};
    var s = STANDARDS.savings;
    var monthly = clamp(Math.round(toNumber(o.monthly, 0)), s.monthlyMin, s.monthlyMax);
    var months = clamp(Math.round(toNumber(o.months, s.termMonths)), 1, s.termMonths);
    var typeKey = s.types[o.type] ? o.type : 'general';
    var type = s.types[typeKey];
    var annualRate = clamp(toNumber(o.rate, 5), 0, 12);
    var r = annualRate / 100;
    var baseRate = s.contributionInterestRate;

    var monthlyContribution = Math.min(floorWon(monthly * type.rate), type.monthlyCap);
    var principal = monthly * months;
    var contributionTotal = monthlyContribution * months;

    // 월 적립 단리 근사: 월납입 × 연금리 × n(n+1)/24 (금융위원회 예시와 같은 식)
    var factor = (months * (months + 1)) / 24;
    var interestPrincipal = floorWon(monthly * r * factor);
    var interestContribution = floorWon(monthlyContribution * baseRate * factor);
    var interestTotal = interestPrincipal + interestContribution;
    var total = principal + contributionTotal + interestTotal;
    var gain = contributionTotal + interestTotal;

    return {
      type: typeKey,
      typeLabel: type.label,
      typeShort: type.short,
      rate: type.rate,
      monthly: monthly,
      months: months,
      annualRate: annualRate,
      monthlyContribution: monthlyContribution,
      principal: principal,
      contributionTotal: contributionTotal,
      interestPrincipal: interestPrincipal,
      interestContribution: interestContribution,
      interestTotal: interestTotal,
      total: total,
      gain: gain,
      returnPct: principal > 0 ? (gain / principal) * 100 : 0
    };
  }

  /** 실업급여(구직급여) 1일 금액 · 소정급여일수 · 총 예상 수령액 */
  function computeUnemployment(opts) {
    var o = opts || {};
    var u = STANDARDS.unemployment;
    var year = Number(o.year) === 2026 ? 2026 : 2027;
    var std = u.years[year];
    var monthlyWage = clamp(Math.round(toNumber(o.monthlyWage, 0)), 0, 1000000000);
    var dailyHours = clamp(Math.round(toNumber(o.dailyHours, 8)), 1, 8);
    var ageGroup = o.ageGroup === 'over50' ? 'over50' : 'under50';
    var tenure = clamp(Math.round(toNumber(o.tenure, 0)), 0, 4);
    var upperMode = o.upperMode === 'current' ? 'current' : 'draft';

    var baseDaily = (monthlyWage * 3) / u.days3;
    var raw = baseDaily * 0.6;
    var rawFloored = floorWon(raw);
    var lower = floorWon(std.minWage * dailyHours * 0.8);
    var upper;
    var upperKind;
    if (year === 2026) {
      upper = std.upper;
      upperKind = 'fixed';
    } else if (upperMode === 'current') {
      upper = std.upperCurrent;
      upperKind = 'current';
    } else {
      upper = std.upperDraft;
      upperKind = 'draft';
    }
    var capInversion = upper < lower;
    var upperEffective = Math.max(upper, lower);

    var daily;
    var applied; // 'lower' | 'upper' | 'wage60'
    if (rawFloored < lower) {
      daily = lower;
      applied = 'lower';
    } else if (rawFloored > upperEffective) {
      daily = upperEffective;
      applied = capInversion ? 'lower' : 'upper';
    } else {
      daily = rawFloored;
      applied = 'wage60';
    }

    var days = (ageGroup === 'over50' ? u.daysOver50 : u.daysUnder50)[tenure];
    var total = daily * days;

    return {
      year: year,
      minWage: std.minWage,
      monthlyWage: monthlyWage,
      dailyHours: dailyHours,
      ageGroup: ageGroup,
      tenure: tenure,
      tenureLabel: u.tenureLabels[tenure],
      upperMode: upperMode,
      upperKind: upperKind,
      baseDaily: baseDaily,
      raw: raw,
      rawFloored: rawFloored,
      lower: lower,
      upper: upper,
      upperEffective: upperEffective,
      capInversion: capInversion,
      daily: daily,
      applied: applied,
      days: days,
      total: total,
      monthly30: daily * 30,
      days3: u.days3
    };
  }

  /** 육아휴직 급여: 개월차별 규칙 */
  function parentalRule(mode, month) {
    var p = STANDARDS.parental;
    if (mode === 'both' && month <= 6) {
      return { rate: 1, cap: p.bothCaps[month - 1], kind: 'both' };
    }
    if (month <= 3) {
      return { rate: 1, cap: mode === 'single' ? 3000000 : 2500000, kind: 'first' };
    }
    if (month <= 6) {
      return { rate: 1, cap: 2000000, kind: 'mid' };
    }
    return { rate: 0.8, cap: 1600000, kind: 'later' };
  }

  /** 육아휴직 급여: 총액·개월별 내역 */
  function computeParental(opts) {
    var o = opts || {};
    var floor = STANDARDS.parental.floor;
    var monthlyWage = clamp(Math.round(toNumber(o.monthlyWage, 0)), 0, 1000000000);
    var months = clamp(Math.round(toNumber(o.months, 12)), 1, 18);
    var mode = (o.mode === 'both' || o.mode === 'single') ? o.mode : 'general';

    var schedule = [];
    for (var m = 1; m <= months; m++) {
      var rule = parentalRule(mode, m);
      var calc = floorWon(monthlyWage * rule.rate);
      var pay;
      var applied;
      if (calc < floor) {
        pay = floor;
        applied = 'floor';
      } else if (calc > rule.cap) {
        pay = rule.cap;
        applied = 'cap';
      } else {
        pay = calc;
        applied = 'wage';
      }
      schedule.push({ month: m, rate: rule.rate, cap: rule.cap, kind: rule.kind, pay: pay, applied: applied });
    }

    var total = schedule.reduce(function (sum, row) { return sum + row.pay; }, 0);

    // 4구간 묶음: 1~3 / 4~6 / 7~12 / 13~18
    var phaseDefs = [
      { key: 'p1', from: 1, to: 3 },
      { key: 'p2', from: 4, to: 6 },
      { key: 'p3', from: 7, to: 12 },
      { key: 'p4', from: 13, to: 18 }
    ];
    var phases = [];
    phaseDefs.forEach(function (d) {
      var rows = schedule.filter(function (row) { return row.month >= d.from && row.month <= d.to; });
      if (!rows.length) return;
      var sum = rows.reduce(function (a, row) { return a + row.pay; }, 0);
      var pays = rows.map(function (row) { return row.pay; });
      var same = pays.every(function (v) { return v === pays[0]; });
      var caps = rows.map(function (row) { return row.cap; });
      var capsSame = caps.every(function (v) { return v === caps[0]; });
      phases.push({
        key: d.key,
        from: rows[0].month,
        to: rows[rows.length - 1].month,
        count: rows.length,
        rows: rows,
        sum: sum,
        samePay: same,
        singlePay: same ? pays[0] : null,
        caps: caps,
        capsSame: capsSame,
        cap: capsSame ? caps[0] : null,
        rate: rows[0].rate,
        monthlyText: same
          ? ('월 ' + pays[0].toLocaleString('ko-KR') + '원 × ' + rows.length + '개월')
          : ('월 ' + pays.map(function (v) { return v.toLocaleString('ko-KR'); }).join(' · ') + '원')
      });
    });

    return {
      mode: mode,
      monthlyWage: monthlyWage,
      months: months,
      schedule: schedule,
      phases: phases,
      total: total,
      average: Math.round(total / months),
      replacePct: monthlyWage > 0 ? (total / (monthlyWage * months)) * 100 : 0
    };
  }

  /* =====================================================================
   * 3. 표시용 도우미
   * ===================================================================== */
  function fmt(n) {
    var v = Math.round(Number(n) || 0);
    return v.toLocaleString('en-US');
  }

  function fmtWon(n) {
    return fmt(n) + '원';
  }

  function approxManwon(n) {
    return '약 ' + fmt(Math.round(n / 10000)) + '만 원';
  }

  function parseDigits(str) {
    var d = String(str == null ? '' : str).replace(/[^0-9]/g, '');
    return d ? parseInt(d, 10) : 0;
  }

  /* =====================================================================
   * 4. 복사·공유용 텍스트
   * ===================================================================== */
  function buildSavingsText(r) {
    return [
      '[2027 청년미래적금 계산 결과]',
      '유형: ' + r.typeLabel + ' (정부기여금 ' + Math.round(r.rate * 100) + '%)',
      '납입: 월 ' + fmtWon(r.monthly) + ' × ' + r.months + '개월',
      '원금: ' + fmtWon(r.principal),
      '정부기여금: ' + fmtWon(r.contributionTotal) + ' (월 ' + fmtWon(r.monthlyContribution) + ')',
      '이자: ' + fmtWon(r.interestTotal) + ' (원금 연 ' + r.annualRate.toFixed(1) + '%, 기여금 연 5% 가정, 비과세)',
      '3년 만기 예상 수령액: ' + fmtWon(r.total),
      '',
      '기준일 2026.12.26 · 참고용 모의 계산',
      '3차 접수일은 2027년 1분기 중 공고 예정 (미확정)',
      '자세한 신청 조건: ' + STANDARDS.blogUrl
    ].join('\n');
  }

  function buildUnemploymentText(r) {
    var appliedText = r.applied === 'lower' ? '하한액 적용' : (r.applied === 'upper' ? '상한액 적용' : '평균임금 60% 적용');
    var rows = [
      '[실업급여(구직급여) 계산 결과 · ' + r.year + '년 이직 기준]',
      '퇴직 전 3개월 월평균 임금: ' + fmtWon(r.monthlyWage),
      '1일 평균임금(기초일액): ' + fmtWon(Math.round(r.baseDaily)) + ' (월평균 × 3 ÷ ' + r.days3 + '일)',
      '1일 구직급여: ' + fmtWon(r.daily) + ' (' + appliedText + ')',
      '하한 ' + fmtWon(r.lower) + ' / 상한 ' + fmtWon(r.upperEffective) + ' (1일 ' + r.dailyHours + '시간 기준)',
      '소정급여일수: ' + r.days + '일 (' + (r.ageGroup === 'over50' ? '만 50세 이상·장애인' : '만 50세 미만') + ' · ' + r.tenureLabel + ')',
      '총 예상 수령액: ' + fmtWon(r.total) + ' (30일 환산 월 ' + fmtWon(r.monthly30) + ')'
    ];
    if (r.year === 2027 && r.upperKind === 'draft') {
      rows.push('※ 2027년 상한액은 시행령 개정 전이라 개정안(70,568원) 기준으로 표시');
    }
    rows.push('');
    rows.push('기준일 2026.12.26 · 참고용 모의 계산');
    rows.push('자세한 조건: ' + STANDARDS.blogUrl);
    return rows.join('\n');
  }

  function buildParentalText(r) {
    var modeLabel = r.mode === 'both' ? '6+6 부모육아휴직제' : (r.mode === 'single' ? '한부모 육아휴직' : '일반 육아휴직');
    var rows = [
      '[육아휴직 급여 계산 결과 · 2027년 기준]',
      '적용 방식: ' + modeLabel,
      '월 통상임금: ' + fmtWon(r.monthlyWage),
      '사용 기간: ' + r.months + '개월'
    ];
    r.phases.forEach(function (p) {
      rows.push(p.from === p.to ? (p.from + '개월차: ' + fmtWon(p.sum)) : (p.from + '~' + p.to + '개월: ' + fmtWon(p.sum) + ' (' + p.monthlyText + ')'));
    });
    rows.push('총 받는 금액: ' + fmtWon(r.total) + ' (월 평균 ' + fmtWon(r.average) + ')');
    rows.push('');
    rows.push('기준일 2026.12.26 · 참고용 모의 계산 · 사후지급금 없이 매달 전액 지급');
    rows.push('자세한 조건: ' + STANDARDS.blogUrl);
    return rows.join('\n');
  }

  /* =====================================================================
   * 5. 브라우저 UI (document가 있을 때만 실행)
   * ===================================================================== */
  if (typeof document === 'undefined') {
    if (typeof module !== 'undefined' && module.exports) {
      module.exports = {
        STANDARDS: STANDARDS,
        computeSavings: computeSavings,
        computeUnemployment: computeUnemployment,
        computeParental: computeParental,
        parentalRule: parentalRule,
        fmt: fmt
      };
    }
    return;
  }

  var Core = {
    STANDARDS: STANDARDS,
    computeSavings: computeSavings,
    computeUnemployment: computeUnemployment,
    computeParental: computeParental,
    parentalRule: parentalRule,
    fmt: fmt,
    approxManwon: approxManwon
  };
  global.BenefitCalc = Core;

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  var toastTimer = null;
  function showToast(msg) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('is-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('is-show'); }, 2200);
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }).catch(function () { return legacyCopy(text); });
    }
    return Promise.resolve(legacyCopy(text));
  }

  function legacyCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, text.length);
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (e) {
      return false;
    }
  }

  function shareOrCopy(text) {
    if (navigator.share) {
      return navigator.share({ title: document.title, text: text }).then(function () {
        return 'shared';
      }).catch(function (err) {
        if (err && err.name === 'AbortError') return 'aborted';
        return copyText(text).then(function (ok) { return ok ? 'copied' : 'failed'; });
      });
    }
    return copyText(text).then(function (ok) { return ok ? 'copied' : 'failed'; });
  }

  function setRangeFill(el) {
    if (!el) return;
    var min = Number(el.min);
    var max = Number(el.max);
    var val = Number(el.value);
    var pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
    el.style.setProperty('--fill', pct.toFixed(2) + '%');
  }

  /* ---------- 탭 ---------- */
  var TABS = ['savings', 'unemployment', 'parental'];
  var activeTab = 'savings';
  var miniStore = {};

  /* ---------- 모바일 하단 결과 미니바 ---------- */
  function shouldShowMiniBar(s) {
    if (!s) return false;
    if (global.innerWidth >= 860) return false;
    var target = document.querySelector(s.target);
    if (!target) return false;
    var rect = target.getBoundingClientRect();
    var inView = rect.top < global.innerHeight - 120 && rect.bottom > 80;
    return !inView;
  }

  function syncMiniBar() {
    var bar = $('#minibar');
    if (!bar) return;
    var s = miniStore[activeTab];
    if (!s) { bar.classList.remove('is-show'); return; }
    $('#minibar-label').textContent = s.label;
    $('#minibar-total').textContent = s.total;
    bar.classList.toggle('is-show', shouldShowMiniBar(s));
  }

  function setMiniState(tab, label, total, target) {
    miniStore[tab] = { label: label, total: total, target: target };
    if (tab === activeTab) syncMiniBar();
  }

  function initMiniBar() {
    var bar = $('#minibar');
    var go = $('#minibar-go');
    if (!bar || !go) return;
    go.addEventListener('click', function () {
      var s = miniStore[activeTab];
      if (!s) return;
      var target = document.querySelector(s.target);
      if (target && target.scrollIntoView) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    var onScroll = function () { syncMiniBar(); };
    global.addEventListener('scroll', onScroll, { passive: true });
    global.addEventListener('resize', onScroll);
  }

  function initTabs() {
    var tabs = $all('[role="tab"]');
    var panels = $all('[role="tabpanel"]');

    function activate(name, updateHash) {
      if (TABS.indexOf(name) < 0) name = 'savings';
      tabs.forEach(function (t) {
        var on = t.getAttribute('data-tab') === name;
        t.classList.toggle('is-active', on);
        t.setAttribute('aria-selected', on ? 'true' : 'false');
        t.setAttribute('tabindex', on ? '0' : '-1');
      });
      panels.forEach(function (p) {
        var on = p.id === 'panel-' + name;
        p.classList.toggle('is-active', on);
        p.hidden = !on;
      });
      if (updateHash && global.history && history.replaceState) {
        history.replaceState(null, '', '#' + name);
      }
      activeTab = name;
      syncMiniBar();
    }

    tabs.forEach(function (t, idx) {
      t.addEventListener('click', function () { activate(t.getAttribute('data-tab'), true); });
      t.addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        e.preventDefault();
        var next = (idx + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
        tabs[next].focus();
        activate(tabs[next].getAttribute('data-tab'), true);
      });
    });

    var initial = (global.location.hash || '').replace('#', '');
    activate(TABS.indexOf(initial) >= 0 ? initial : 'savings', false);

    global.addEventListener('hashchange', function () {
      var h = (global.location.hash || '').replace('#', '');
      if (TABS.indexOf(h) >= 0) activate(h, false);
    });
  }

  /* ---------- 청년미래적금 ---------- */
  function initSavings() {
    var state = { monthly: 500000, months: 36, rate: 5.0, type: 'general' };
    var range = $('#sav-monthly');
    var num = $('#sav-monthly-num');
    var monthsRange = $('#sav-months');
    var monthsOut = $('#sav-months-out');
    var rateRange = $('#sav-rate');
    var rateNum = $('#sav-rate-num');
    var typeButtons = $all('[data-sav-type]');
    var cmpButtons = $all('[data-cmp-type]');
    var chips = $all('[data-sav-monthly]');
    var rateChips = $all('[data-sav-rate]');
    var hint = $('#sav-monthly-hint');

    function render() {
      var r = computeSavings(state);

      // 입력 동기화
      range.value = String(state.monthly);
      setRangeFill(range);
      if (document.activeElement !== num) num.value = fmt(state.monthly);
      monthsRange.value = String(state.months);
      setRangeFill(monthsRange);
      monthsOut.textContent = state.months + '개월' + (state.months === 36 ? ' (만기)' : '');
      rateRange.value = String(state.rate);
      setRangeFill(rateRange);
      if (document.activeElement !== rateNum) rateNum.value = state.rate.toFixed(1);

      chips.forEach(function (c) { c.classList.toggle('is-active', Number(c.getAttribute('data-sav-monthly')) === state.monthly); });
      rateChips.forEach(function (c) { c.classList.toggle('is-active', Number(c.getAttribute('data-sav-rate')) === state.rate); });
      typeButtons.forEach(function (b) {
        var on = b.getAttribute('data-sav-type') === state.type;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-checked', on ? 'true' : 'false');
      });

      // 결과
      $('#sav-type-pill').textContent = r.typeShort;
      $('#sav-total').textContent = fmtWon(r.total);
      $('#sav-total-words').textContent = approxManwon(r.total) + ' · 원금 대비 +' + fmtWon(r.gain);
      $('#sav-principal').textContent = fmtWon(r.principal);
      $('#sav-principal-detail').textContent = '월 ' + fmtWon(r.monthly) + ' × ' + r.months + '개월';
      $('#sav-contrib').textContent = fmtWon(r.contributionTotal);
      $('#sav-contrib-detail').textContent = '월 ' + fmtWon(r.monthlyContribution) + ' × ' + r.months + '개월';
      $('#sav-interest').textContent = fmtWon(r.interestTotal);
      $('#sav-interest-detail').textContent = '원금 연 ' + r.annualRate.toFixed(1) + '% · 기여금 연 ' + (STANDARDS.savings.contributionInterestRate * 100) + '% 가정';
      $('#sav-return').textContent = '+' + r.returnPct.toFixed(1) + '%';

      // 유형별 비교
      Object.keys(STANDARDS.savings.types).forEach(function (key) {
        var alt = computeSavings({ monthly: state.monthly, months: state.months, rate: state.rate, type: key });
        var btn = $('[data-cmp-type="' + key + '"]');
        if (!btn) return;
        btn.classList.toggle('is-active', key === state.type);
        $('.cmp-amount', btn).textContent = fmtWon(alt.total);
        $('.cmp-rate', btn).textContent = Math.round(alt.rate * 100) + '%';
      });

      $('#sav-copy').setAttribute('data-text', buildSavingsText(r));
      setMiniState('savings', '3년 만기 예상 수령액', fmtWon(r.total), '#panel-savings .result-card');
      return r;
    }

    function setMonthly(v, fromInput) {
      var parsed = Math.round(Number(v) || 0);
      var clamped = clamp(parsed, STANDARDS.savings.monthlyMin, STANDARDS.savings.monthlyMax);
      state.monthly = clamped;
      if (!fromInput && num) num.value = fmt(clamped);
      if (parsed > STANDARDS.savings.monthlyMax && hint) {
        hint.textContent = '월 납입 한도는 최대 50만 원이에요. 500,000원으로 맞췄어요.';
        hint.classList.add('is-warn');
      } else if (parsed < STANDARDS.savings.monthlyMin && parsed > 0 && hint) {
        hint.textContent = '최소 1,000원부터 넣을 수 있어요. 1,000원으로 맞췄어요.';
        hint.classList.add('is-warn');
      }
      render();
    }

    range.addEventListener('input', function () {
      if (hint) { hint.textContent = '최소 1,000원 ~ 최대 50만 원 (연 600만 원)'; hint.classList.remove('is-warn'); }
      setMonthly(Number(range.value), false);
    });
    num.addEventListener('input', function () {
      if (num.value === '') return;
      setMonthly(parseDigits(num.value), true);
    });
    num.addEventListener('blur', function () {
      num.value = fmt(state.monthly);
    });
    chips.forEach(function (c) {
      c.addEventListener('click', function () {
        if (hint) { hint.textContent = '최소 1,000원 ~ 최대 50만 원 (연 600만 원)'; hint.classList.remove('is-warn'); }
        setMonthly(Number(c.getAttribute('data-sav-monthly')), false);
      });
    });

    monthsRange.addEventListener('input', function () {
      state.months = clamp(Number(monthsRange.value), 1, STANDARDS.savings.termMonths);
      render();
    });

    rateRange.addEventListener('input', function () {
      state.rate = Math.round(Number(rateRange.value) * 10) / 10;
      render();
    });
    rateNum.addEventListener('input', function () {
      var v = Number(String(rateNum.value).replace(/[^0-9.]/g, ''));
      if (!Number.isFinite(v)) return;
      state.rate = clamp(Math.round(v * 10) / 10, 3, 8);
      render();
    });
    rateNum.addEventListener('blur', function () {
      rateNum.value = state.rate.toFixed(1);
    });
    rateChips.forEach(function (c) {
      c.addEventListener('click', function () {
        state.rate = Number(c.getAttribute('data-sav-rate'));
        render();
      });
    });

    typeButtons.forEach(function (b) {
      b.addEventListener('click', function () {
        state.type = b.getAttribute('data-sav-type');
        render();
      });
    });
    cmpButtons.forEach(function (b) {
      b.addEventListener('click', function () {
        state.type = b.getAttribute('data-cmp-type');
        render();
      });
    });

    $('#sav-copy').addEventListener('click', function () {
      copyText($('#sav-copy').getAttribute('data-text')).then(function (ok) {
        showToast(ok ? '계산 결과를 복사했어요' : '복사에 실패했어요. 길게 눌러 복사해 주세요');
      });
    });
    $('#sav-share').addEventListener('click', function () {
      shareOrCopy($('#sav-copy').getAttribute('data-text')).then(function (res) {
        if (res === 'copied') showToast('공유할 내용을 복사했어요');
        else if (res === 'failed') showToast('공유에 실패했어요');
      });
    });

    render();
  }

  /* ---------- 실업급여 ---------- */
  function initUnemployment() {
    var state = { year: 2027, monthlyWage: 3000000, dailyHours: 8, ageGroup: 'under50', tenure: 1, upperMode: 'draft' };
    var range = $('#unemp-wage');
    var num = $('#unemp-wage-num');
    var yearButtons = $all('[data-unemp-year]');
    var hoursButtons = $all('[data-unemp-hours]');
    var ageButtons = $all('[data-unemp-age]');
    var tenureSelect = $('#unemp-tenure');
    var upperButtons = $all('[data-unemp-upper]');
    var upperField = $('#unemp-upper-field');
    var chips = $all('[data-unemp-wage]');

    function render() {
      var r = computeUnemployment(state);

      range.value = String(state.monthlyWage);
      setRangeFill(range);
      if (document.activeElement !== num) num.value = fmt(state.monthlyWage);

      yearButtons.forEach(function (b) { b.classList.toggle('is-active', Number(b.getAttribute('data-unemp-year')) === state.year); });
      hoursButtons.forEach(function (b) { b.classList.toggle('is-active', Number(b.getAttribute('data-unemp-hours')) === state.dailyHours); });
      ageButtons.forEach(function (b) { b.classList.toggle('is-active', b.getAttribute('data-unemp-age') === state.ageGroup); });
      upperButtons.forEach(function (b) { b.classList.toggle('is-active', b.getAttribute('data-unemp-upper') === state.upperMode); });
      chips.forEach(function (c) { c.classList.toggle('is-active', Number(c.getAttribute('data-unemp-wage')) === state.monthlyWage); });
      tenureSelect.value = String(state.tenure);
      upperField.hidden = state.year !== 2027;

      // 기준 배지
      var stdBadge = $('#unemp-std-badge');
      if (r.year === 2027) {
        stdBadge.textContent = '2027년 이직 기준 · 최저임금 10,700원 · 하한 68,480원(8시간)';
      } else {
        stdBadge.textContent = '2026년 이직 기준 · 최저임금 10,320원 · 하한 66,048원(8시간)';
      }

      // 결과
      $('#unemp-total').textContent = fmtWon(r.total);
      $('#unemp-total-words').textContent = approxManwon(r.total) + ' · 1일 ' + fmtWon(r.daily) + ' × ' + r.days + '일';
      $('#unemp-daily').textContent = fmtWon(r.daily);

      var appliedLabel = r.applied === 'lower' ? '하한액 적용' : (r.applied === 'upper' ? '상한액 적용' : '평균임금 60% 적용');
      var badge = $('#unemp-applied');
      badge.textContent = appliedLabel;
      badge.setAttribute('data-kind', r.applied);

      $('#unemp-base').textContent = fmtWon(Math.round(r.baseDaily));
      $('#unemp-base-detail').textContent = '월평균 ' + fmtWon(r.monthlyWage) + ' × 3 ÷ ' + r.days3 + '일';
      $('#unemp-raw').textContent = fmtWon(r.rawFloored);
      $('#unemp-lower').textContent = fmtWon(r.lower);
      $('#unemp-lower-detail').textContent = '최저임금 ' + fmt(r.minWage) + '원 × ' + r.dailyHours + '시간 × 80%';

      $('#unemp-upper').textContent = fmtWon(r.upper);
      var upperDetail;
      if (r.year === 2026) upperDetail = '2026년 시행령 상한';
      else if (r.upperKind === 'draft') upperDetail = '시행령 개정안(입법예고) 기준';
      else upperDetail = '현행 시행령 · 하한보다 낮아 하한 우선';
      $('#unemp-upper-detail').textContent = upperDetail;

      $('#unemp-days').textContent = r.days + '일';
      $('#unemp-days-detail').textContent = (r.ageGroup === 'over50' ? '만 50세 이상·장애인' : '만 50세 미만') + ' · 고용보험 ' + r.tenureLabel;
      $('#unemp-monthly30').textContent = fmtWon(r.monthly30);

      // 판정 문구
      var verdict = $('#unemp-verdict');
      var v = '';
      if (r.applied === 'lower') {
        v = '평균임금의 60%(' + fmtWon(r.rawFloored) + ')가 1일 하한액보다 낮아 하한액 ' + fmtWon(r.lower) + '으로 계산했어요.';
        if (r.capInversion) v += ' 2027년 현행 시행령 상한(68,100원)이 하한(68,480원)보다 낮아 하한이 우선 적용돼요.';
      } else if (r.applied === 'upper') {
        v = '평균임금의 60%(' + fmtWon(r.rawFloored) + ')가 1일 상한액을 넘어 상한액 ' + fmtWon(r.upperEffective) + '으로 계산했어요.';
      } else {
        v = '평균임금의 60% ' + fmtWon(r.rawFloored) + '이 하한과 상한 사이에 들어 그대로 적용됐어요.';
      }
      if (r.year === 2027 && r.upperKind === 'draft') {
        v += ' 2027년 상한액은 시행령 개정 전이라 개정안(70,568원) 기준으로 표시했어요.';
      }
      verdict.textContent = v;

      $('#unemp-copy').setAttribute('data-text', buildUnemploymentText(r));
      setMiniState('unemployment', '총 예상 수령액', fmtWon(r.total), '#panel-unemployment .result-card');
      return r;
    }

    function setWage(v, fromInput) {
      var parsed = Math.round(Number(v) || 0);
      var clamped = clamp(parsed, 500000, 10000000);
      state.monthlyWage = clamped;
      if (!fromInput && num) num.value = fmt(state.monthlyWage);
      render();
    }

    range.addEventListener('input', function () { setWage(Number(range.value), false); });
    num.addEventListener('input', function () {
      if (num.value === '') return;
      var raw = parseDigits(num.value);
      if (raw < 500000) { state.monthlyWage = raw; render(); return; }
      setWage(raw, true);
    });
    num.addEventListener('blur', function () {
      if (state.monthlyWage < 500000) state.monthlyWage = 500000;
      num.value = fmt(state.monthlyWage);
      render();
    });
    chips.forEach(function (c) {
      c.addEventListener('click', function () { setWage(Number(c.getAttribute('data-unemp-wage')), false); });
    });

    yearButtons.forEach(function (b) {
      b.addEventListener('click', function () { state.year = Number(b.getAttribute('data-unemp-year')); render(); });
    });
    hoursButtons.forEach(function (b) {
      b.addEventListener('click', function () { state.dailyHours = Number(b.getAttribute('data-unemp-hours')); render(); });
    });
    ageButtons.forEach(function (b) {
      b.addEventListener('click', function () { state.ageGroup = b.getAttribute('data-unemp-age'); render(); });
    });
    tenureSelect.addEventListener('change', function () { state.tenure = Number(tenureSelect.value); render(); });
    upperButtons.forEach(function (b) {
      b.addEventListener('click', function () { state.upperMode = b.getAttribute('data-unemp-upper'); render(); });
    });

    $('#unemp-copy').addEventListener('click', function () {
      copyText($('#unemp-copy').getAttribute('data-text')).then(function (ok) {
        showToast(ok ? '계산 결과를 복사했어요' : '복사에 실패했어요. 길게 눌러 복사해 주세요');
      });
    });
    $('#unemp-share').addEventListener('click', function () {
      shareOrCopy($('#unemp-copy').getAttribute('data-text')).then(function (res) {
        if (res === 'copied') showToast('공유할 내용을 복사했어요');
        else if (res === 'failed') showToast('공유에 실패했어요');
      });
    });

    render();
  }

  /* ---------- 육아휴직 ---------- */
  function initParental() {
    var state = { mode: 'general', monthlyWage: 3000000, months: 12 };
    var range = $('#par-wage');
    var num = $('#par-wage-num');
    var monthsRange = $('#par-months');
    var monthsOut = $('#par-months-out');
    var modeButtons = $all('[data-par-mode]');
    var chips = $all('[data-par-wage]');

    function phaseRuleLabel(p, mode) {
      if (p.key === 'p1') {
        if (mode === 'both') return '6+6 부모육아휴직제 · 통상임금 100% · 상한 250·250·300만 원';
        if (mode === 'single') return '한부모 · 통상임금 100% · 상한 300만 원';
        return '통상임금 100% · 상한 250만 원';
      }
      if (p.key === 'p2') {
        if (mode === 'both') return '6+6 부모육아휴직제 · 통상임금 100% · 상한 350·400·450만 원';
        return '통상임금 100% · 상한 200만 원';
      }
      if (p.key === 'p3') return '통상임금 80% · 상한 160만 원';
      return '통상임금 80% · 상한 160만 원 · 최대 1년 6개월';
    }

    function render() {
      var r = computeParental(state);

      range.value = String(state.monthlyWage);
      setRangeFill(range);
      if (document.activeElement !== num) num.value = fmt(state.monthlyWage);
      monthsRange.value = String(state.months);
      setRangeFill(monthsRange);
      monthsOut.textContent = state.months + '개월' + (state.months === 12 ? ' (1년)' : (state.months === 18 ? ' (최대)' : ''));
      modeButtons.forEach(function (b) { b.classList.toggle('is-active', b.getAttribute('data-par-mode') === state.mode); });
      chips.forEach(function (c) { c.classList.toggle('is-active', Number(c.getAttribute('data-par-wage')) === state.monthlyWage); });

      var modeLabel = state.mode === 'both' ? '6+6 부모육아휴직제' : (state.mode === 'single' ? '한부모 육아휴직' : '일반 육아휴직');
      $('#par-mode-pill').textContent = modeLabel;
      $('#par-total').textContent = fmtWon(r.total);
      $('#par-total-words').textContent = approxManwon(r.total) + ' · 월 평균 ' + fmtWon(r.average);
      $('#par-replace').textContent = '휴직 전 월급의 ' + r.replacePct.toFixed(1) + '% 수준이에요 (휴직 ' + r.months + '개월 기준)';

      // 구간별 합계
      var breakdown = $('#par-breakdown');
      breakdown.innerHTML = '';
      r.phases.forEach(function (p) {
        var row = document.createElement('div');
        row.className = 'bd-row';
        var dt = document.createElement('dt');
        dt.innerHTML = '';
        var title = document.createElement('span');
        title.className = 'bd-title';
        title.textContent = p.from === p.to ? (p.from + '개월차') : (p.from + '~' + p.to + '개월');
        var sub = document.createElement('span');
        sub.className = 'muted';
        sub.textContent = phaseRuleLabel(p, state.mode);
        dt.appendChild(title);
        dt.appendChild(sub);
        var dd = document.createElement('dd');
        dd.textContent = fmtWon(p.sum);
        var small = document.createElement('span');
        small.className = 'muted bd-monthly';
        small.textContent = p.monthlyText;
        dd.appendChild(small);
        row.appendChild(dt);
        row.appendChild(dd);
        breakdown.appendChild(row);
      });
      var totalRow = document.createElement('div');
      totalRow.className = 'bd-row total';
      totalRow.innerHTML = '<dt>합계</dt><dd>' + fmtWon(r.total) + '</dd>';
      breakdown.appendChild(totalRow);

      // 월별 표
      var tbody = $('#par-month-list');
      tbody.innerHTML = '';
      r.schedule.forEach(function (m) {
        var tr = document.createElement('tr');
        var appliedText = m.applied === 'floor' ? '하한 70만 원' : (m.applied === 'cap' ? '상한 ' + fmt(m.cap) + '원' : '통상임금 ' + Math.round(m.rate * 100) + '%');
        tr.innerHTML = '<th scope="row">' + m.month + '개월</th><td>' + appliedText + '</td><td>' + fmtWon(m.pay) + '</td>';
        tbody.appendChild(tr);
      });
      $('#par-month-summary').textContent = '월별 지급액 표 보기 (전체 ' + r.months + '개월)';

      $('#par-copy').setAttribute('data-text', buildParentalText(r));
      setMiniState('parental', '총 육아휴직 급여', fmtWon(r.total), '#panel-parental .result-card');
      return r;
    }

    function setWage(v, fromInput) {
      var parsed = Math.round(Number(v) || 0);
      state.monthlyWage = clamp(parsed, 500000, 10000000);
      if (!fromInput && num) num.value = fmt(state.monthlyWage);
      render();
    }

    range.addEventListener('input', function () { setWage(Number(range.value), false); });
    num.addEventListener('input', function () {
      if (num.value === '') return;
      var raw = parseDigits(num.value);
      if (raw < 500000) { state.monthlyWage = raw; render(); return; }
      setWage(raw, true);
    });
    num.addEventListener('blur', function () {
      if (state.monthlyWage < 500000) state.monthlyWage = 500000;
      num.value = fmt(state.monthlyWage);
      render();
    });
    chips.forEach(function (c) {
      c.addEventListener('click', function () { setWage(Number(c.getAttribute('data-par-wage')), false); });
    });
    monthsRange.addEventListener('input', function () {
      state.months = clamp(Number(monthsRange.value), 1, 18);
      render();
    });
    modeButtons.forEach(function (b) {
      b.addEventListener('click', function () { state.mode = b.getAttribute('data-par-mode'); render(); });
    });

    $('#par-copy').addEventListener('click', function () {
      copyText($('#par-copy').getAttribute('data-text')).then(function (ok) {
        showToast(ok ? '계산 결과를 복사했어요' : '복사에 실패했어요. 길게 눌러 복사해 주세요');
      });
    });
    $('#par-share').addEventListener('click', function () {
      shareOrCopy($('#par-copy').getAttribute('data-text')).then(function (res) {
        if (res === 'copied') showToast('공유할 내용을 복사했어요');
        else if (res === 'failed') showToast('공유에 실패했어요');
      });
    });

    render();
  }

  function init() {
    initTabs();
    initSavings();
    initUnemployment();
    initParental();
    initMiniBar();
  }

  /* 쿠팡 파트너스 링크 클릭 추적 — Google 태그(GA4)로 partner_click 이벤트 전송 (이벤트 위임 1블록) */
  function bindPartnerTracking() {
    document.addEventListener('click', function (e) {
      var el = e.target && e.target.closest ? e.target.closest('a[href*="link.coupang.com"]') : null;
      if (!el) return;
      if (typeof gtag === 'function') {
        gtag('event', 'partner_click', {
          link_url: el.href,
          link_text: el.textContent.trim().slice(0, 60),
          page_path: location.pathname
        });
      }
    });
  }

  bindPartnerTracking();

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(typeof window !== 'undefined' ? window : this);
