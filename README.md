# Meta Ads Dashboard — The House Painters

A clean, dark-themed static dashboard for monitoring Meta (Facebook) Ads performance, powered by [Windsor.ai](https://windsor.ai) and hosted on GitHub Pages.

## Features

- **Summary cards** — Total Spend, Total Leads, Average CPL, Best Performing Campaign
- **Line chart** — Daily Spend & Leads over the selected date range
- **Bar charts** — CPL by campaign (with $80 alert threshold) and Spend by campaign
- **Campaign table** — Full breakdown with Spend, Leads, CPL, Impressions, Clicks, CTR, ROAS
- **CPL alert banner** — Highlights campaigns where CPL exceeds the threshold
- **Date range selector** — Yesterday / Last 7 Days / Last 30 Days
- **CSV export** — Download campaign data as CSV
- **Auto-refresh** — Reloads data every 24 hours
- **Mobile responsive** — Works on all screen sizes

## Setup

### 1. Clone the repo

```bash
git clone https://github.com/thehousepainters/01_Meta_Ads_Dashboard.git
cd 01_Meta_Ads_Dashboard
```

### 2. Add your Windsor.ai API key

```bash
cp config.example.js config.js
```

Edit `config.js` and fill in your values:

```js
const CONFIG = {
  WINDSOR_API_KEY: 'your_api_key_here',
  CONNECTOR: 'facebook',         // Windsor.ai connector ID
  CPL_ALERT_THRESHOLD: 80,       // Alert threshold in your currency
  CURRENCY_SYMBOL: '$',
  REFRESH_INTERVAL: 86400000     // 24 hours in ms
};
```

> ⚠️ `config.js` is listed in `.gitignore` and will never be committed.

### 3. Open the dashboard

Open `index.html` directly in your browser, or serve it with any static server:

```bash
npx serve .
# or
python -m http.server 8080
```

## GitHub Pages Deployment

The dashboard is live at:
**https://thehousepainters.github.io/01_Meta_Ads_Dashboard**

When deployed to GitHub Pages (without `config.js`), the dashboard will prompt you to enter your Windsor.ai API key on first load. The key is saved in your browser's `localStorage` and never transmitted anywhere except directly to Windsor.ai.

## Windsor.ai Setup

1. Log in to [Windsor.ai](https://windsor.ai)
2. Connect your Meta Ads account under **Data Sources**
3. Copy your API key from **Settings → API**
4. Set `CONNECTOR: 'facebook'` in `config.js` (Windsor.ai's connector ID for Meta/Facebook Ads)

### Available Fields

The dashboard requests these fields from Windsor.ai:

| Field | Description |
|-------|-------------|
| `campaign` | Campaign name |
| `date` | Date |
| `spend` | Ad spend |
| `impressions` | Impressions |
| `clicks` | Link clicks |
| `ctr` | Click-through rate |
| `leads` | Lead conversions |
| `purchase_roas` | Return on ad spend |

> CPL (cost per lead) is calculated as `spend ÷ leads`.

## Configuration

| Option | Default | Description |
|--------|---------|-------------|
| `WINDSOR_API_KEY` | — | Your Windsor.ai API key (required) |
| `CONNECTOR` | `facebook` | Windsor.ai connector ID |
| `CPL_ALERT_THRESHOLD` | `80` | CPL value that triggers the red alert |
| `CURRENCY_SYMBOL` | `$` | Currency symbol for display |
| `REFRESH_INTERVAL` | `86400000` | Auto-refresh interval in ms (24h) |

## Tech Stack

- **HTML / CSS / JavaScript** — No frameworks, fully static
- **[Chart.js 4](https://www.chartjs.org/)** — Charts via CDN
- **Windsor.ai REST API** — Data source
- **GitHub Pages** — Hosting

## File Structure

```
01_Meta_Ads_Dashboard/
├── index.html          # Main dashboard
├── styles.css          # Dark navy theme
├── app.js              # Data fetching & chart logic
├── config.js           # API key (gitignored)
├── config.example.js   # Config template
├── .gitignore
└── README.md
```
