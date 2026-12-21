// ── tarif-card: the electricity tariff period, the price now and the next change ──
(() => {
  var TARIF_CARD_VERSION = '1.2.0';
  var MINUTES_PER_DAY = 1440;
  var LOOKAHEAD_MINUTES = 2 * MINUTES_PER_DAY;
  var REFRESH_MS = 30000;
  var PERIOD_COLORS = { hp: '#ff8a65', hc: '#4fd1a5', boost: '#a78bfa' };
  var PERIOD_ICONS = { hp: 'mdi:weather-sunny', hc: 'mdi:weather-night', boost: 'mdi:car-electric' };

  var TEXTS = {
    en: {
      title: 'Tariff', hp: 'Peak hours', hc: 'Off-peak hours', boost: 'Boost', now: 'now', in: 'in',
      price_hp: 'Peak', price_hc: 'Off-peak', subscription: 'Subscription', per_month: '/month',
      unknown: 'Tariff unknown', missing: 'Set `tariff` to the sensor giving hp / hc.',
    },
    fr: {
      title: 'Tarif', hp: 'Heures pleines', hc: 'Heures creuses', boost: 'Boost', now: 'maintenant', in: 'dans',
      price_hp: 'HP', price_hc: 'HC', subscription: 'Abonnement', per_month: '/mois',
      unknown: 'Tarif inconnu', missing: 'Renseignez `tariff` : le capteur qui donne hp / hc.',
    },
  };

  // "01:36-07:06, 14:06-16:36" as [{ start, end }] in minutes of the day; a range may run past midnight.
  function parseRanges(text) {
    return String(text || '').split(',').map((part) => part.trim().match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/))
      .filter((m) => m)
      .map((m) => ({ start: Number(m[1]) * 60 + Number(m[2]), end: Number(m[3]) * 60 + Number(m[4]) }))
      .filter((r) => r.start !== r.end && r.start < MINUTES_PER_DAY && r.end <= MINUTES_PER_DAY);
  }

  function inRanges(ranges, minute) {
    return ranges.some((r) => (r.start < r.end ? minute >= r.start && minute < r.end : minute >= r.start || minute < r.end));
  }

  var formatters = {};
  function minuteOfDay(ms, timeZone) {
    var key = timeZone || '';
    if (!formatters[key]) {
      formatters[key] = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: timeZone || undefined });
    }
    var parts = {};
    for (var p of formatters[key].formatToParts(new Date(ms))) parts[p.type] = Number(p.value);
    return parts.hour * 60 + parts.minute;
  }

  // The boost window (an Elec'Car+-like slot) from a Times of the Day sensor: the current one while it is on,
  // the next one while it is off. null without both bounds.
  function boostWindow(stateObj) {
    var after = Date.parse(stateObj?.attributes?.after), before = Date.parse(stateObj?.attributes?.before);
    return Number.isFinite(after) && Number.isFinite(before) ? { after, before } : null;
  }

  function periodAt(ms, ranges, boost, timeZone) {
    if (boost && ms >= boost.after && ms < boost.before) return 'boost';
    return inRanges(ranges, minuteOfDay(ms, timeZone)) ? 'hc' : 'hp';
  }

  // The next minute whose period differs from the one at `now`, within two days; null when it never changes.
  function nextChange(now, ranges, boost, timeZone) {
    if (!ranges.length && !boost) return null;
    var current = periodAt(now, ranges, boost, timeZone);
    var firstMinute = Math.floor(now / 60000) * 60000 + 60000;
    for (var i = 0; i < LOOKAHEAD_MINUTES; i++) {
      var at = firstMinute + i * 60000;
      var period = periodAt(at, ranges, boost, timeZone);
      if (period !== current) return { at, period };
    }
    return null;
  }

  function durationText(minutes, t) {
    if (minutes < 60) return `${t.in} ${minutes} min`;
    var h = Math.floor(minutes / 60), m = minutes % 60;
    return `${t.in} ${h} h${m ? ` ${String(m).padStart(2, '0')}` : ''}`;
  }

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  }

  var SCENES = {
    hp: { sky: ['#7fb8f0', '#d8ecff'], ground: '#9ccf8a', ink: '#10233d', house: '#f6efe2', window: '#9cc3e6' },
    hc: { sky: ['#15223f', '#34305a'], ground: '#25334a', ink: '#ffffff', house: '#3b4660', window: '#ffd66b' },
    boost: { sky: ['#1d1840', '#47306b'], ground: '#2a2a48', ink: '#ffffff', house: '#3e3b62', window: '#ffd66b' },
  };

  function sceneSvg(period, uid) {
    var s = SCENES[period];
    var sky = `<defs><linearGradient id="sky${uid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${s.sky[0]}"/><stop offset="1" stop-color="${s.sky[1]}"/></linearGradient>` +
      `<radialGradient id="glow${uid}"><stop offset="0" stop-color="#fff3b0" stop-opacity=".9"/><stop offset="1" stop-color="#fff3b0" stop-opacity="0"/></radialGradient></defs>` +
      `<rect width="400" height="96" fill="url(#sky${uid})"/>`;
    var astre = period === 'hp'
      ? `<circle class="sun-glow" cx="338" cy="34" r="30" fill="url(#glow${uid})"/><circle cx="338" cy="34" r="14" fill="#ffd25a"/>`
      : `<g class="stars" fill="#fff">${[[250, 18], [280, 40], [215, 30], [370, 62], [300, 14], [190, 12]].map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${i % 2 ? 1.1 : 1.5}" style="animation-delay:${i * 0.6}s"/>`).join('')}</g>` +
        `<circle cx="338" cy="32" r="13" fill="#f4e6a6"/><circle cx="345" cy="27" r="12" fill="${s.sky[0]}"/>`;
    var ground = `<path d="M0 78 Q90 64 190 74 T400 70 V96 H0Z" fill="${s.ground}"/>`;
    var house = '<g transform="translate(300 52)">' +
      `<path d="M0 22 L22 4 L44 22 V44 H0Z" fill="${s.house}"/><path d="M-4 24 L22 2 L48 24" fill="none" stroke="${s.ink}" stroke-opacity=".35" stroke-width="3"/>` +
      `<rect x="8" y="26" width="10" height="9" rx="1.5" fill="${s.window}"/><rect x="26" y="26" width="10" height="9" rx="1.5" fill="${s.window}"/></g>`;
    var car = period === 'boost'
      ? '<g transform="translate(232 70)"><path d="M0 12 Q2 4 10 3 L18 -3 Q22 -5 34 -5 Q42 -5 46 3 Q54 4 56 12 Z" fill="#a78bfa"/>' +
        '<circle cx="12" cy="13" r="4.5" fill="#1d1840"/><circle cx="44" cy="13" r="4.5" fill="#1d1840"/>' +
        '<path class="cable" d="M56 8 Q66 2 72 14 T68 26" fill="none" stroke="#c4b5fd" stroke-width="1.6" stroke-dasharray="3 3"/></g>'
      : '';
    return `<svg class="scene" viewBox="0 0 400 96" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">${sky}${astre}${ground}${car}${house}</svg>`;
  }

  class TarifCard extends HTMLElement {
    static getStubConfig() {
      return { tariff: 'sensor.tarif_electricite' };
    }

    setConfig(config) {
      if (!config || typeof config !== 'object') throw new Error('Invalid configuration');
      this._config = { boost_name: null, ...config };
      if (!this.shadowRoot) {
        this.attachShadow({ mode: 'open' });
        this.shadowRoot.addEventListener('click', (ev) => this._onClick(ev));
      }
      this._render();
    }

    set hass(hass) {
      this._hass = hass;
      this._render();
    }

    connectedCallback() {
      this._timer = setInterval(() => this._render(), REFRESH_MS);
    }

    disconnectedCallback() {
      clearInterval(this._timer);
    }

    get _showChips() {
      return true;
    }

    getCardSize() {
      return 3;
    }

    getGridOptions() {
      return { columns: 12, min_columns: 6, rows: 'auto' };
    }

    _t() {
      var lang = String(this._config?.language || this._hass?.locale?.language || this._hass?.language || 'en').slice(0, 2);
      return TEXTS[lang] || TEXTS.en;
    }

    _lang() {
      return this._config?.language || this._hass?.locale?.language || this._hass?.language || 'en';
    }

    _state(id) {
      return id ? this._hass?.states?.[id] : undefined;
    }

    _number(id) {
      if (typeof id === 'number') return id;
      var n = Number(this._state(id)?.state);
      return Number.isFinite(n) ? n : null;
    }

    _ranges() {
      var src = this._config.hc_hours;
      var text = this._state(src) ? this._state(src).state : src;
      return parseRanges(text);
    }

    _period() {
      var boost = this._state(this._config.boost);
      if (boost?.state === 'on') return 'boost';
      var tariff = String(this._state(this._config.tariff)?.state || '').toLowerCase();
      return tariff === 'hc' || tariff === 'hp' ? tariff : null;
    }

    _money(value, digits = 2) {
      var currency = this._hass?.config?.currency || 'EUR';
      return new Intl.NumberFormat(this._lang(), { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: digits }).format(value);
    }

    _time(ms) {
      return new Intl.DateTimeFormat(this._lang(), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: this._hass?.config?.time_zone }).format(new Date(ms));
    }

    _periodName(period, t) {
      return period === 'boost' ? this._config.boost_name || this._state(this._config.boost)?.attributes?.friendly_name || t.boost : t[period];
    }

    _nextLine(t, now) {
      var next = nextChange(now, this._ranges(), boostWindow(this._state(this._config.boost)), this._hass?.config?.time_zone);
      if (!next) return '';
      var minutes = Math.max(1, Math.round((next.at - now) / 60000));
      return `<div class="next"><ha-icon icon="mdi:clock-outline"></ha-icon><span>${esc(this._periodName(next.period, t))} ${esc(durationText(minutes, t))} · ${esc(this._time(next.at))}</span></div>`;
    }

    _chip(label, value, entity) {
      if (value == null) return '';
      return `<button class="chip" data-more="${esc(entity || '')}"><span class="cl">${esc(label)}</span><span class="cv">${esc(value)}</span></button>`;
    }

    _boostPrice() {
      var hp = this._number(this._config.price_hp), discount = this._number(this._config.boost_discount);
      return hp == null || discount == null ? null : hp * (1 - discount / 100);
    }

    _boostChip(t) {
      var price = this._boostPrice();
      if (price == null) return '';
      var discount = new Intl.NumberFormat(this._lang()).format(this._number(this._config.boost_discount));
      var label = `${this._periodName('boost', t)} · −${discount} %`;
      return this._chip(label, this._money(price, 4), typeof this._config.boost === 'string' ? this._config.boost : '');
    }

    _chips(t) {
      var c = this._config;
      var hp = this._number(c.price_hp), hc = this._number(c.price_hc), sub = this._number(c.subscription);
      var monthly = sub == null ? null : c.subscription_period === 'year' ? sub / 12 : sub;
      var chips = [
        this._chip(t.price_hp, hp == null ? null : this._money(hp, 4), typeof c.price_hp === 'string' ? c.price_hp : ''),
        this._chip(t.price_hc, hc == null ? null : this._money(hc, 4), typeof c.price_hc === 'string' ? c.price_hc : ''),
        this._boostChip(t),
        this._chip(t.subscription, monthly == null ? null : `${this._money(monthly)}${t.per_month}`, typeof c.subscription === 'string' ? c.subscription : ''),
      ].filter((chip) => chip);
      if (!chips.length) return '';
      return `<div class="chips${chips.length === 4 ? ' two-by-two' : ''}">${chips.join('')}</div>`;
    }

    _periodPrice(period) {
      if (period === 'boost') return this._boostPrice();
      return period === 'hc' || period === 'hp' ? this._number(this._config[`price_${period}`]) : null;
    }

    _render() {
      if (!this.shadowRoot || !this._config) return;
      var t = this._t();
      if (!this._config.tariff) {
        this.shadowRoot.innerHTML = `${this._styles()}<ha-card><div class="empty">${esc(t.missing)}</div></ha-card>`;
        return;
      }
      if (!this._hass) return;
      var period = this._period();
      var now = Date.now();
      var scene = period || 'hp';
      var color = PERIOD_COLORS[scene];
      var price = this._number(this._config.price) ?? this._periodPrice(period);
      var status = period ? this._periodName(period, t) : t.unknown;
      var uid = (this._uid ||= Math.random().toString(36).slice(2, 8));
      this.shadowRoot.innerHTML = `${this._styles()}<ha-card style="--tc-color:${color};--tc-ink:${SCENES[scene].ink}">` +
        `<div class="banner">${sceneSvg(scene, uid)}<div class="head">` +
        `<div class="badge"><ha-icon icon="${PERIOD_ICONS[scene]}"></ha-icon></div>` +
        `<div class="titles"><div class="name">${esc(this._config.name || t.title)}</div>` +
        `<button class="pill" data-more="${esc(this._config.tariff)}"><i></i>${esc(status)}</button></div></div></div>` +
        `<div class="body"><button class="big" data-more="${esc(typeof this._config.price === 'string' ? this._config.price : '')}">` +
        `<span class="val">${price == null ? '—' : esc(this._money(price, 4))}</span><span class="unit">/kWh · ${esc(t.now)}</span></button>` +
        `${this._nextLine(t, now)}${this._showChips ? this._chips(t) : ''}</div></ha-card>`;
    }

    _onClick(ev) {
      var el = ev.composedPath ? ev.composedPath().find((n) => n?.dataset?.more !== undefined) : null;
      var entityId = el?.dataset?.more;
      if (!entityId) return;
      this.dispatchEvent(new CustomEvent('hass-more-info', { detail: { entityId }, bubbles: true, composed: true }));
    }

    _styles() {
      return '<style>' +
        ':host{display:block}ha-card{overflow:hidden;height:100%;display:flex;flex-direction:column}' +
        'button{all:unset;box-sizing:border-box;cursor:pointer}button:focus-visible{outline:2px solid var(--primary-color,#03a9f4);outline-offset:2px;border-radius:8px}' +
        '.banner{position:relative;height:96px;flex:none}.scene{position:absolute;inset:0;width:100%;height:100%;display:block}' +
        '.head{position:relative;display:flex;align-items:center;gap:10px;padding:14px 14px 0;color:var(--tc-ink)}' +
        '.badge{width:40px;height:40px;border-radius:50%;display:grid;place-items:center;flex:none;background:color-mix(in srgb,var(--tc-color) 30%,transparent);color:var(--tc-color);backdrop-filter:blur(4px)}' +
        '.titles{display:flex;flex-direction:column;align-items:flex-start;gap:4px;min-width:0}.name{font-size:16px;font-weight:500;line-height:1.2}' +
        '.pill{display:inline-flex;align-items:center;gap:5px;padding:2px 9px;border-radius:12px;font-size:11px;font-weight:600;background:color-mix(in srgb,var(--tc-color) 28%,rgba(0,0,0,.25));color:var(--tc-ink)}' +
        '.pill i{width:6px;height:6px;border-radius:50%;background:var(--tc-color)}' +
        '.body{padding:12px 14px 14px;display:flex;flex-direction:column;gap:10px}' +
        '.big{display:flex;align-items:baseline;gap:6px;flex-wrap:wrap}.val{font-size:30px;line-height:1.1;color:var(--primary-text-color)}.unit{font-size:13px;color:var(--secondary-text-color)}' +
        '.next{display:flex;align-items:center;gap:6px;font-size:13px;color:var(--secondary-text-color)}.next ha-icon{--mdc-icon-size:16px;color:var(--tc-color)}' +
        '.chips{display:grid;grid-template-columns:repeat(auto-fit,minmax(90px,1fr));gap:6px}.chips.two-by-two{grid-template-columns:repeat(2,minmax(0,1fr))}' +
        '.chip{display:flex;flex-direction:column;gap:2px;padding:8px 10px;border-radius:10px;background:var(--secondary-background-color,rgba(128,128,128,.12));min-width:0}' +
        '.cl{font-size:11px;color:var(--secondary-text-color)}.cv{font-size:15px;font-weight:500;color:var(--primary-text-color);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
        '.empty{padding:16px;color:var(--secondary-text-color)}' +
        '.stars circle{animation:tc-twinkle 3.6s ease-in-out infinite}.sun-glow{animation:tc-glow 4s ease-in-out infinite;transform-origin:338px 34px}.cable{animation:tc-flow 1s linear infinite}' +
        '@keyframes tc-twinkle{50%{opacity:.3}}@keyframes tc-glow{50%{transform:scale(1.12)}}@keyframes tc-flow{to{stroke-dashoffset:-12}}' +
        '@media (prefers-reduced-motion:reduce){.scene *{animation:none!important}}' +
        '</style>';
    }
  }

  class TarifMiniCard extends TarifCard {
    get _showChips() {
      return false;
    }

    getCardSize() {
      return 2;
    }
  }

  var CARDS = [
    { type: 'tarif-card', element: TarifCard, name: 'Tarif Card', description: 'Electricity tariff period (peak / off-peak / boost), the price now, the next change and the prices' },
    { type: 'tarif-mini-card', element: TarifMiniCard, name: 'Tarif Mini Card', description: 'Compact tariff card: the period, the price now and the next change' },
  ];
  window.customCards = window.customCards || [];
  for (var card of CARDS) {
    if (!customElements.get(card.type)) customElements.define(card.type, card.element);
    if (!window.customCards.some((c) => c.type === card.type)) {
      window.customCards.push({ type: card.type, name: card.name, description: card.description, documentationURL: 'https://github.com/VPecquerie/ha-tarif-card' });
    }
  }
  window.TarifCardLogic = { parseRanges, inRanges, minuteOfDay, boostWindow, periodAt, nextChange, durationText, TEXTS };
  console.info(`%c TARIF-CARD %c v${TARIF_CARD_VERSION} `, 'color:#fff;background:#4fd1a5;font-weight:700', 'color:#4fd1a5;background:#fff');
})();
