# ha-tarif-card

A Lovelace card for Home Assistant that shows the electricity tariff period you are in right now (peak, off-peak, or a boost slot such as an EV charging offer), the price per kWh at this moment and when the next change happens.

The illustrated header shows the period at a glance: a sun for peak hours, a moon and stars for off-peak hours, and a car on charge during the boost slot.

![Tarif Card during off-peak hours](docs/screenshot.png)

## Features

- The current period, from a sensor giving `hp` / `hc`, with a boost slot (a Times of the Day sensor) taking over while it is on
- The price now, from a price sensor, else the period's own price
- The next change, such as *Peak hours in 2 h 07 · 16:36*, computed from the off-peak hours and the boost slot and refreshed every 30 s
- Chips with the peak price, the off-peak price, the boost price and its discount, and the monthly subscription
- Tap any value to open its history
- English and French, following the Home Assistant language
- Light and dark theme, `prefers-reduced-motion` honoured
- A mini card (`custom:tarif-mini-card`) without the chips
- Single file, no dependency

## Installation

### Via the Marketplace

1. Open **Settings → Marketplace → Add from link**
2. Add `https://github.com/VPecquerie/ha-tarif-card`, category **Dashboard**
3. Open **Tarif Card** and click **Install**, then clear your browser cache

The Marketplace registers the dashboard resource for you.

### Manual

Copy `tarif-card.js` to `/config/www/`, then add it under **Settings → Dashboards → Resources** as `/local/tarif-card.js`, type **JavaScript Module**.

## Configuration

```yaml
type: custom:tarif-card
tariff: sensor.tarif_electricite
hc_hours: sensor.plages_hc
price: sensor.prix_electricite_effectif
price_hp: input_number.prix_kwh_hp
price_hc: input_number.prix_kwh_hc
subscription: input_number.abonnement_electricite_annuel
subscription_period: year
boost: binary_sensor.creneau_elec_car
boost_name: Elec'Car+
boost_discount: 60
```

| Option | Required | Description |
|---|---|---|
| `tariff` | yes | Sensor whose state is `hp` or `hc` |
| `hc_hours` | no | Off-peak hours, as a sensor or a string: `01:36-07:06, 14:06-16:36`. A range may run past midnight (`22:00-06:00`). Without it, there is no next-change line |
| `price` | no | Sensor giving the price per kWh right now. Without it, the card shows `price_hp` or `price_hc` for the current period |
| `price_hp` / `price_hc` | no | Peak and off-peak price per kWh: a number or an entity |
| `subscription` | no | Subscription price: a number or an entity |
| `subscription_period` | no | `month` (default) or `year`. A yearly price is shown per month |
| `boost` | no | A [Times of the Day](https://www.home-assistant.io/integrations/tod/) binary sensor for a boost slot (e.g. an EV charging offer). While it is on, the period is the boost; its `after` / `before` attributes give the next change |
| `boost_name` | no | Label of the boost period (defaults to the sensor's name) |
| `boost_discount` | no | Discount of the boost slot, in percent off the peak price: a number or an entity. Adds a chip with the discounted price, also used as the price now during the slot when `price` is not set |
| `name` | no | Card title (`Tariff` / `Tarif`) |
| `language` | no | `en` or `fr` (defaults to the Home Assistant language) |

### Mini card

`custom:tarif-mini-card` takes the same options and shows the header, the price now and the next change, without the chips. It suits a home view, with the full card on an energy view.

### Off-peak hours that change with the season

Keep the ranges in one template sensor and point both your `hp` / `hc` sensor and the card at it:

```jinja
{{ '01:36-07:06, 14:06-16:36' if now().month in [11, 12, 1, 2, 3] else '00:36-05:36, 14:36-17:36' }}
```

## Development

```bash
npm test        # unit tests (node --test)
npm run check   # syntax check
```

## License

[MIT](LICENSE)
