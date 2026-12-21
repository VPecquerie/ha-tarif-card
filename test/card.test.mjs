import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../tarif-card.js", import.meta.url), "utf8");

function load() {
  class FakeShadow {
    constructor() { this.innerHTML = ""; this.listeners = {}; }
    addEventListener(type, fn) { this.listeners[type] = fn; }
  }
  class HTMLElement {
    attachShadow() { this.shadowRoot = new FakeShadow(); return this.shadowRoot; }
    dispatchEvent(ev) { (this.events ||= []).push(ev); return true; }
  }
  const registry = new Map();
  const window = {};
  const context = vm.createContext({
    HTMLElement, window, console: { info() {} }, Intl, Date, Math, Number, String, Object, Array, setInterval, clearInterval,
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init.detail; } },
    customElements: { get: (n) => registry.get(n), define: (n, c) => registry.set(n, c) },
  });
  vm.runInContext(source, context);
  return { logic: window.TarifCardLogic, Card: registry.get("tarif-card"), MiniCard: registry.get("tarif-mini-card"), window };
}

const { logic, Card, MiniCard, window } = load();
const TZ = "Europe/Paris";
const WINTER = "01:36-07:06, 14:06-16:36";
// 2026-12-21 in Paris (UTC+1).
const at = (hhmm) => Date.parse(`2026-12-21T${hhmm}:00+01:00`);

test("parseRanges reads the ranges, skips junk, keeps a range past midnight", () => {
  assert.deepEqual(JSON.parse(JSON.stringify(logic.parseRanges(WINTER))), [{ start: 96, end: 426 }, { start: 846, end: 996 }]);
  assert.deepEqual(JSON.parse(JSON.stringify(logic.parseRanges("22:00-06:00, nonsense, 10:00-10:00"))), [{ start: 1320, end: 360 }]);
  assert.equal(logic.parseRanges("unavailable").length, 0);
});

test("inRanges: start included, end excluded, wraps past midnight", () => {
  const r = logic.parseRanges(WINTER);
  assert.equal(logic.inRanges(r, 96), true);
  assert.equal(logic.inRanges(r, 426), false);
  assert.equal(logic.inRanges(r, 95), false);
  const night = logic.parseRanges("22:00-06:00");
  assert.equal(logic.inRanges(night, 23 * 60), true);
  assert.equal(logic.inRanges(night, 60), true);
  assert.equal(logic.inRanges(night, 12 * 60), false);
});

test("nextChange: off-peak at 14:29 ends at 16:36, peak at 16:40 ends at 01:36 next day", () => {
  const r = logic.parseRanges(WINTER);
  const a = logic.nextChange(at("14:29"), r, null, TZ);
  assert.equal(a.period, "hp");
  assert.equal(a.at, at("16:36"));
  const b = logic.nextChange(at("16:40"), r, null, TZ);
  assert.equal(b.period, "hc");
  assert.equal(b.at, Date.parse("2026-12-22T01:36:00+01:00"));
});

test("nextChange: a boost window inside off-peak hours shows up as its own period", () => {
  const r = logic.parseRanges(WINTER);
  const boost = { after: Date.parse("2026-12-22T02:00:00+01:00"), before: Date.parse("2026-12-22T06:00:00+01:00") };
  const n1 = logic.nextChange(Date.parse("2026-12-22T01:50:00+01:00"), r, boost, TZ);
  assert.deepEqual([n1.period, n1.at], ["boost", boost.after]);
  const n2 = logic.nextChange(Date.parse("2026-12-22T03:00:00+01:00"), r, boost, TZ);
  assert.deepEqual([n2.period, n2.at], ["hc", boost.before]);
});

test("nextChange is null with no ranges and no boost", () => {
  assert.equal(logic.nextChange(at("12:00"), [], null, TZ), null);
});

test("durationText", () => {
  const t = logic.TEXTS.fr;
  assert.equal(logic.durationText(12, t), "dans 12 min");
  assert.equal(logic.durationText(60, t), "dans 1 h");
  assert.equal(logic.durationText(127, t), "dans 2 h 07");
});

function hass(states, language = "fr") {
  const s = {};
  for (const [id, state, attributes] of states) s[id] = { entity_id: id, state, attributes: attributes || {} };
  return { states: s, language, locale: { language }, config: { currency: "EUR", time_zone: TZ } };
}

const BASE = [
  ["sensor.tarif", "hc"],
  ["sensor.plages", WINTER],
  ["sensor.prix", "0.15"],
  ["input_number.hp", "0.26"],
  ["input_number.hc", "0.15"],
  ["input_number.abo", "285.13"],
  ["binary_sensor.ev", "off", { after: "2026-12-22T02:00:00+01:00", before: "2026-12-22T06:00:00+01:00", friendly_name: "Créneau Elec'Car+" }],
];
const CONFIG = {
  tariff: "sensor.tarif", hc_hours: "sensor.plages", price: "sensor.prix", price_hp: "input_number.hp", price_hc: "input_number.hc",
  subscription: "input_number.abo", subscription_period: "year", boost: "binary_sensor.ev", boost_name: "Elec'Car+",
};

test("render: boost_discount adds a boost chip priced off the peak price, chips laid out two by two", () => {
  const html = render(BASE, { ...CONFIG, boost_discount: 60 }).shadowRoot.innerHTML;
  assert.match(html, /Elec&#39;Car\+ · −60 %<\/span><span class="cv">0,104\s€/);
  assert.match(html, /class="chips two-by-two"/);
  assert.doesNotMatch(render(BASE).shadowRoot.innerHTML, /class="chips two-by-two"|−60/);
});

test("render: during the boost slot without a price sensor, the price now is the discounted peak price", () => {
  const states = BASE.map((s) => (s[0] === "binary_sensor.ev" ? ["binary_sensor.ev", "on", {}] : s));
  const { price, ...config } = { ...CONFIG, boost_discount: "input_number.remise" };
  const html = render([...states, ["input_number.remise", "60"]], config).shadowRoot.innerHTML;
  assert.match(html, /<span class="val">0,104\s€/);
});

function render(states, config = CONFIG, language = "fr") {
  const card = new Card();
  card.setConfig(config);
  card.hass = hass(states, language);
  return card;
}

test("render: off-peak period, price now, chips with the monthly subscription", () => {
  const html = render(BASE).shadowRoot.innerHTML;
  assert.match(html, /Heures creuses/);
  assert.match(html, /0,15\s€/);
  assert.match(html, /HP<\/span><span class="cv">0,26\s€/);
  assert.match(html, /23,76\s€\/mois/);
  assert.match(html, /mdi:weather-night/);
  assert.match(html, /class="next"/);
});

test("render: the boost sensor on wins over the tariff, with its configured name", () => {
  const states = BASE.map((s) => (s[0] === "binary_sensor.ev" ? ["binary_sensor.ev", "on", { after: "2026-12-21T02:00:00+01:00", before: "2026-12-21T06:00:00+01:00" }] : s));
  const html = render(states).shadowRoot.innerHTML;
  assert.match(html, /Elec&#39;Car\+<\/button>/);
  assert.match(html, /mdi:car-electric/);
});

test("render: unknown tariff, missing optional entities, English", () => {
  const html = render([["sensor.tarif", "unavailable"]], { tariff: "sensor.tarif" }, "en").shadowRoot.innerHTML;
  assert.match(html, /Tariff unknown/);
  assert.match(html, />—</);
  assert.doesNotMatch(html, /class="chips"/);
  assert.doesNotMatch(html, /class="next"/);
});

test("render: hc_hours as a literal string, price falling back to the period's own price", () => {
  const html = render([["sensor.tarif", "hp"], ["input_number.hp", "0.26"]], { tariff: "sensor.tarif", hc_hours: WINTER, price_hp: "input_number.hp" }).shadowRoot.innerHTML;
  assert.match(html, /Heures pleines/);
  assert.match(html, /<span class="val">0,26\s€/);
  assert.match(html, /class="next"/);
});

test("render: no tariff configured shows how to set it", () => {
  const card = new Card();
  card.setConfig({});
  assert.match(card.shadowRoot.innerHTML, /tariff/);
});

test("a click on a value opens its more-info", () => {
  const card = render(BASE);
  const target = { dataset: { more: "input_number.hp" } };
  card.shadowRoot.listeners.click({ composedPath: () => [target] });
  assert.equal(card.events[0].type, "hass-more-info");
  assert.equal(card.events[0].detail.entityId, "input_number.hp");
});

test("registers both cards in the card picker", () => {
  assert.equal(JSON.stringify(window.customCards.map((c) => c.type)), JSON.stringify(["tarif-card", "tarif-mini-card"]));
});

test("mini card: the period, the price now and the next change, without the chips", () => {
  const card = new MiniCard();
  card.setConfig({ ...CONFIG, boost_discount: 60 });
  card.hass = hass(BASE);
  const html = card.shadowRoot.innerHTML;
  assert.match(html, /Heures creuses/);
  assert.match(html, /<span class="val">0,15\s€/);
  assert.match(html, /class="next"/);
  assert.doesNotMatch(html, /class="chips/);
  assert.equal(card.getCardSize(), 2);
});
