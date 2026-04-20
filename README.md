# Probability Terminal

Probability Terminal is a static stock-analysis dashboard built with plain HTML, CSS, and JavaScript so it can be deployed directly to GitHub Pages.

It replaces the broken pasted React snippet with a working site that includes:

- Live daily market data from Alpha Vantage
- A TradingView-inspired terminal UI
- Candlestick chart rendering with MA20 and MA50 overlays
- Support and resistance detection
- Breakout and breakdown detection
- A bullish probability score instead of simple BUY or SELL labels
- A 1-year backtest with equity curve, win rate, drawdown, and trade log
- Local browser storage for your last symbol and API key

## Files

- `index.html` - dashboard structure
- `styles.css` - trading terminal layout and visual design
- `app.js` - API fetching, analytics engine, candlestick rendering, and backtesting

## Run locally

Open `index.html` in a browser, or use a simple static server if you prefer.

## GitHub Pages deploy

1. Create a new GitHub repository.
2. Upload `index.html`, `styles.css`, `app.js`, and `.gitignore`.
3. Commit and push to `main`.
4. In GitHub, open `Settings -> Pages`.
5. Set the source to deploy from the `main` branch root.

## API setup

This site uses the Alpha Vantage daily time series API.

- Get a free API key from [Alpha Vantage](https://www.alphavantage.co/support/#api-key).
- Paste the key into the API key field in the app.
- The default `demo` key only works reliably for `MSFT`.

Because this is a fully static site, the API key is entered in the browser and stored in local storage on that device.

## Notes

- If the API rate limit is hit or a symbol fails, the app falls back to generated sample data so the UI still works.
- The backtest is a simple rules-based simulation, not financial advice.
- The chart is custom SVG-based, which keeps the site dependency-free and GitHub Pages friendly.
