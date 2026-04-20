const STORAGE_KEY = "probability-terminal-settings";
const DEFAULT_EQUITY = 10000;
const chartRoot = document.querySelector("#candlestick-chart");
const equityRoot = document.querySelector("#equity-chart");
const form = document.querySelector("#controls-form");
const symbolInput = document.querySelector("#symbol-input");
const apiKeyInput = document.querySelector("#api-key-input");
const windowInput = document.querySelector("#window-input");
const messageBanner = document.querySelector("#message-banner");
const connectionLabel = document.querySelector("#connection-label");
const patternList = document.querySelector("#pattern-list");
const factorGrid = document.querySelector("#factor-grid");
const tradeLogBody = document.querySelector("#trade-log-body");
const presetButtons = Array.from(document.querySelectorAll(".preset-button"));

const ui = {
  probabilityScore: document.querySelector("#probability-score"),
  signalBias: document.querySelector("#signal-bias"),
  signalExplainer: document.querySelector("#signal-explainer"),
  lastClose: document.querySelector("#last-close"),
  dailyChange: document.querySelector("#daily-change"),
  rsiValue: document.querySelector("#rsi-value"),
  trendValue: document.querySelector("#trend-value"),
  chartTitle: document.querySelector("#chart-title"),
  strategyReturn: document.querySelector("#strategy-return"),
  buyholdReturn: document.querySelector("#buyhold-return"),
  winRate: document.querySelector("#win-rate"),
  maxDrawdown: document.querySelector("#max-drawdown"),
  endingEquity: document.querySelector("#ending-equity"),
  gaugeFill: document.querySelector("#gauge-fill"),
};

const state = {
  settings: loadSettings(),
  candles: [],
  analytics: null,
  symbol: "MSFT",
  loading: false,
};

hydrateForm();
bindEvents();
loadSymbol(state.settings.symbol || "MSFT");

function bindEvents() {
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    loadSymbol(symbolInput.value.trim().toUpperCase() || "MSFT");
  });

  presetButtons.forEach((button) => {
    button.addEventListener("click", () => {
      symbolInput.value = button.dataset.symbol;
      loadSymbol(button.dataset.symbol);
    });
  });
}

function hydrateForm() {
  symbolInput.value = state.settings.symbol || "MSFT";
  apiKeyInput.value = state.settings.apiKey || "demo";
  windowInput.value = state.settings.window || "252";
}

function loadSettings() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {
      symbol: "MSFT",
      apiKey: "demo",
      window: "252",
    };
  } catch (error) {
    console.warn("Unable to load saved settings.", error);
    return {
      symbol: "MSFT",
      apiKey: "demo",
      window: "252",
    };
  }
}

function saveSettings() {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      symbol: symbolInput.value.trim().toUpperCase(),
      apiKey: apiKeyInput.value.trim() || "demo",
      window: windowInput.value,
    })
  );
}

async function loadSymbol(symbol) {
  setLoading(true, `Fetching ${symbol} daily candles...`);
  saveSettings();

  try {
    const candles = await fetchDailySeries({
      symbol,
      apiKey: apiKeyInput.value.trim() || "demo",
      days: Number(windowInput.value),
    });

    if (candles.length < 60) {
      throw new Error("Not enough market history returned for analysis.");
    }

    state.symbol = symbol;
    state.candles = candles;
    state.analytics = buildAnalytics(candles);
    renderDashboard();
    connectionLabel.textContent = `Live data loaded for ${symbol}`;
    setMessage(`Loaded ${candles.length} daily candles for ${symbol}.`);
  } catch (error) {
    console.error(error);
    connectionLabel.textContent = "Fallback sample in use";
    setMessage(`${error.message} Showing generated sample data instead.`, true);

    const candles = buildMockSeries(symbol, Number(windowInput.value));
    state.symbol = symbol;
    state.candles = candles;
    state.analytics = buildAnalytics(candles);
    renderDashboard();
  } finally {
    setLoading(false);
  }
}

async function fetchDailySeries({ symbol, apiKey, days }) {
  const url = new URL("https://www.alphavantage.co/query");
  url.searchParams.set("function", "TIME_SERIES_DAILY_ADJUSTED");
  url.searchParams.set("symbol", symbol);
  url.searchParams.set("outputsize", "full");
  url.searchParams.set("apikey", apiKey);

  const response = await fetch(url.toString());

  if (!response.ok) {
    throw new Error(`Market API request failed with status ${response.status}.`);
  }

  const payload = await response.json();
  const series = payload["Time Series (Daily)"];

  if (!series) {
    const message = payload.Note || payload.Information || payload["Error Message"];
    throw new Error(message || "Market API did not return daily series data.");
  }

  return Object.entries(series)
    .map(([date, values]) => ({
      date,
      open: Number(values["1. open"]),
      high: Number(values["2. high"]),
      low: Number(values["3. low"]),
      close: Number(values["4. close"]),
      volume: Number(values["6. volume"]),
    }))
    .filter((candle) => Number.isFinite(candle.close))
    .sort((left, right) => new Date(left.date) - new Date(right.date))
    .slice(-days);
}

function buildAnalytics(candles) {
  const closes = candles.map((candle) => candle.close);
  const volumes = candles.map((candle) => candle.volume);
  const ma20Series = movingAverageSeries(closes, 20);
  const ma50Series = movingAverageSeries(closes, 50);
  const currentClose = closes.at(-1);
  const previousClose = closes.at(-2) || currentClose;
  const dailyChange = ((currentClose - previousClose) / previousClose) * 100;
  const trendPercent = ((currentClose - closes[0]) / closes[0]) * 100;
  const rsiValue = calculateRSI(closes, 14);
  const momentum = percentageMove(closes.at(-6) || closes[0], currentClose);
  const support = detectSupport(candles.slice(-80));
  const resistance = detectResistance(candles.slice(-80));
  const breakout = detectBreakout(currentClose, support, resistance);
  const volumeRatio = currentVolumeRatio(volumes);
  const factorScores = scoreFactors({
    close: currentClose,
    ma20: ma20Series.at(-1),
    ma50: ma50Series.at(-1),
    rsiValue,
    trendPercent,
    momentum,
    breakout,
    volumeRatio,
    support,
    resistance,
  });
  const probability = clamp(
    Math.round(
      50 +
        factorScores.reduce((total, factor) => total + factor.score * factor.weight, 0) *
          7.5
    ),
    1,
    99
  );
  const bias = describeProbability(probability, breakout);
  const backtest = runBacktest(candles);

  return {
    currentClose,
    dailyChange,
    trendPercent,
    rsiValue,
    ma20Series,
    ma50Series,
    support,
    resistance,
    breakout,
    factorScores,
    probability,
    bias,
    backtest,
  };
}

function movingAverageSeries(values, period) {
  return values.map((_, index) => {
    if (index + 1 < period) {
      return null;
    }

    const slice = values.slice(index + 1 - period, index + 1);
    return slice.reduce((sum, value) => sum + value, 0) / period;
  });
}

function calculateRSI(prices, period = 14) {
  if (prices.length < period + 1) {
    return null;
  }

  let gain = 0;
  let loss = 0;

  for (let index = 1; index <= period; index += 1) {
    const diff = prices[index] - prices[index - 1];
    if (diff >= 0) {
      gain += diff;
    } else {
      loss += Math.abs(diff);
    }
  }

  let averageGain = gain / period;
  let averageLoss = loss / period;

  for (let index = period + 1; index < prices.length; index += 1) {
    const diff = prices[index] - prices[index - 1];
    const currentGain = diff > 0 ? diff : 0;
    const currentLoss = diff < 0 ? Math.abs(diff) : 0;

    averageGain = (averageGain * (period - 1) + currentGain) / period;
    averageLoss = (averageLoss * (period - 1) + currentLoss) / period;
  }

  const relativeStrength = averageGain / (averageLoss || 1);
  return 100 - 100 / (1 + relativeStrength);
}

function detectSupport(candles) {
  const lows = candles.map((candle) => candle.low);
  const lowest = Math.min(...lows);
  const cluster = lows.filter((value) => value <= lowest * 1.02);
  return average(cluster);
}

function detectResistance(candles) {
  const highs = candles.map((candle) => candle.high);
  const highest = Math.max(...highs);
  const cluster = highs.filter((value) => value >= highest * 0.98);
  return average(cluster);
}

function detectBreakout(close, support, resistance) {
  if (close > resistance * 1.005) {
    return "Bullish breakout";
  }

  if (close < support * 0.995) {
    return "Bearish breakdown";
  }

  if (close > resistance * 0.985) {
    return "Testing resistance";
  }

  if (close < support * 1.015) {
    return "Testing support";
  }

  return "Range-bound";
}

function currentVolumeRatio(volumes) {
  const latest = volumes.at(-1);
  const recent = average(volumes.slice(-20));
  return latest / (recent || 1);
}

function scoreFactors({ close, ma20, ma50, rsiValue, trendPercent, momentum, breakout, volumeRatio, support, resistance }) {
  const distanceToResistance = percentageMove(close, resistance);
  const distanceFromSupport = percentageMove(support, close);

  return [
    {
      label: "Trend alignment",
      note: ma20 > ma50 ? "Fast average leading slow average" : "Long trend still weak",
      score: ma20 > ma50 ? 1.2 : -1.1,
      weight: 1.6,
    },
    {
      label: "RSI posture",
      note:
        rsiValue < 35
          ? "Oversold zone may support a rebound"
          : rsiValue > 70
            ? "Overbought zone is capping upside"
            : "Momentum sits in a balanced range",
      score: rsiValue < 35 ? 0.9 : rsiValue > 70 ? -1 : 0.25,
      weight: 1.2,
    },
    {
      label: "12-day momentum",
      note: momentum >= 0 ? "Recent close is pressing upward" : "Recent close is fading lower",
      score: momentum >= 0 ? clamp(momentum / 6, 0.2, 1.1) : clamp(momentum / 6, -1.1, -0.2),
      weight: 1.1,
    },
    {
      label: "Breakout state",
      note: breakout,
      score:
        breakout === "Bullish breakout"
          ? 1.3
          : breakout === "Bearish breakdown"
            ? -1.3
            : breakout === "Testing resistance"
              ? 0.45
              : breakout === "Testing support"
                ? -0.2
                : 0,
      weight: 1.4,
    },
    {
      label: "Volume confirmation",
      note:
        volumeRatio > 1.2
          ? "Volume is expanding behind the move"
          : "Volume is quiet, so conviction is lower",
      score: volumeRatio > 1.2 ? 0.75 : -0.15,
      weight: 0.8,
    },
    {
      label: "Market structure",
      note:
        distanceFromSupport < 3
          ? "Price is sitting close to support"
          : distanceToResistance < 3
            ? "Price is pressing into resistance"
            : "Price is between major levels",
      score: distanceFromSupport < 3 ? 0.65 : distanceToResistance < 3 ? -0.55 : 0.15,
      weight: 1,
    },
    {
      label: "1-year trend",
      note: trendPercent >= 0 ? "The broader trend remains positive" : "The broader trend remains negative",
      score: trendPercent >= 0 ? clamp(trendPercent / 18, 0.2, 1.1) : clamp(trendPercent / 18, -1.1, -0.2),
      weight: 1.3,
    },
  ];
}

function describeProbability(probability, breakout) {
  if (probability >= 75) {
    return {
      title: "Bullish momentum stack",
      detail: `${breakout}. The weighted model sees a strong continuation setup.`,
    };
  }

  if (probability >= 60) {
    return {
      title: "Constructive bullish setup",
      detail: `${breakout}. Conditions lean positive, but confirmation still matters.`,
    };
  }

  if (probability <= 25) {
    return {
      title: "High-risk downside setup",
      detail: `${breakout}. Multiple factors point toward weakness.`,
    };
  }

  if (probability <= 40) {
    return {
      title: "Defensive posture",
      detail: `${breakout}. Risk is tilted lower until strength improves.`,
    };
  }

  return {
    title: "Neutral setup",
    detail: `${breakout}. The model is waiting for a clearer directional edge.`,
  };
}

function runBacktest(candles) {
  const closes = candles.map((candle) => candle.close);
  let cash = DEFAULT_EQUITY;
  let shares = 0;
  let entryPrice = null;
  let entryDate = null;
  let peakEquity = DEFAULT_EQUITY;
  let maxDrawdown = 0;
  const trades = [];
  const equityCurve = [];

  for (let index = 60; index < candles.length; index += 1) {
    const slice = candles.slice(0, index + 1);
    const analytics = buildBacktestProbability(slice);
    const price = closes[index];
    const probability = analytics.probability;

    if (probability >= 60 && shares === 0) {
      shares = cash / price;
      cash = 0;
      entryPrice = price;
      entryDate = candles[index].date;
    } else if (probability < 45 && shares > 0) {
      const proceeds = shares * price;
      const tradeReturn = ((price - entryPrice) / entryPrice) * 100;
      trades.push({
        entryDate,
        exitDate: candles[index].date,
        entryPrice,
        exitPrice: price,
        returnPct: tradeReturn,
      });
      cash = proceeds;
      shares = 0;
      entryPrice = null;
      entryDate = null;
    }

    const totalEquity = cash + shares * price;
    peakEquity = Math.max(peakEquity, totalEquity);
    maxDrawdown = Math.min(maxDrawdown, ((totalEquity - peakEquity) / peakEquity) * 100);
    equityCurve.push({
      date: candles[index].date,
      equity: totalEquity,
    });
  }

  const lastClose = closes.at(-1);

  if (shares > 0) {
    const finalEquity = shares * lastClose;
    trades.push({
      entryDate,
      exitDate: candles.at(-1).date,
      entryPrice,
      exitPrice: lastClose,
      returnPct: ((lastClose - entryPrice) / entryPrice) * 100,
    });
    cash = finalEquity;
  }

  const wins = trades.filter((trade) => trade.returnPct > 0).length;
  const buyHoldReturn = ((lastClose - closes[0]) / closes[0]) * 100;
  const strategyReturn = ((cash - DEFAULT_EQUITY) / DEFAULT_EQUITY) * 100;

  return {
    trades,
    equityCurve,
    strategyReturn,
    buyHoldReturn,
    winRate: trades.length ? (wins / trades.length) * 100 : 0,
    maxDrawdown,
    endingEquity: cash,
  };
}

function buildBacktestProbability(candles) {
  const closes = candles.map((candle) => candle.close);
  const volumes = candles.map((candle) => candle.volume);
  const ma20 = movingAverageSeries(closes, 20).at(-1);
  const ma50 = movingAverageSeries(closes, 50).at(-1);
  const currentClose = closes.at(-1);
  const support = detectSupport(candles.slice(-80));
  const resistance = detectResistance(candles.slice(-80));
  const factors = scoreFactors({
    close: currentClose,
    ma20,
    ma50,
    rsiValue: calculateRSI(closes),
    trendPercent: percentageMove(closes[0], currentClose),
    momentum: percentageMove(closes.at(-12) || closes[0], currentClose),
    breakout: detectBreakout(currentClose, support, resistance),
    volumeRatio: currentVolumeRatio(volumes),
    support,
    resistance,
  });

  const probability = clamp(
    Math.round(50 + factors.reduce((sum, factor) => sum + factor.score * factor.weight, 0) * 7.5),
    1,
    99
  );

  return { probability };
}

function renderDashboard() {
  const { analytics, candles, symbol } = state;
  ui.probabilityScore.textContent = `${analytics.probability}%`;
  ui.signalBias.textContent = analytics.bias.title;
  ui.signalExplainer.textContent = analytics.bias.detail;
  ui.lastClose.textContent = formatCurrency(analytics.currentClose);
  ui.dailyChange.textContent = formatPercent(analytics.dailyChange);
  ui.dailyChange.className = analytics.dailyChange >= 0 ? "positive" : "negative";
  ui.rsiValue.textContent = analytics.rsiValue ? analytics.rsiValue.toFixed(1) : "--";
  ui.trendValue.textContent = formatPercent(analytics.trendPercent);
  ui.chartTitle.textContent = `${symbol} daily candlesticks`;
  ui.strategyReturn.textContent = formatPercent(analytics.backtest.strategyReturn);
  ui.buyholdReturn.textContent = formatPercent(analytics.backtest.buyHoldReturn);
  ui.winRate.textContent = `${analytics.backtest.winRate.toFixed(0)}%`;
  ui.maxDrawdown.textContent = formatPercent(analytics.backtest.maxDrawdown);
  ui.endingEquity.textContent = `Ending equity ${formatCurrency(analytics.backtest.endingEquity)}`;

  renderGauge(analytics.probability);
  renderPatterns(analytics);
  renderFactors(analytics.factorScores);
  renderChart(candles, analytics);
  renderEquityChart(analytics.backtest.equityCurve);
  renderTradeLog(analytics.backtest.trades);
}

function renderGauge(probability) {
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const progress = (probability / 100) * circumference;
  ui.gaugeFill.style.strokeDasharray = `${progress} ${circumference - progress}`;
}

function renderPatterns(analytics) {
  const patterns = [
    {
      title: analytics.breakout,
      body: `Support near ${formatCurrency(analytics.support)} and resistance near ${formatCurrency(analytics.resistance)}.`,
    },
    {
      title: analytics.trendPercent >= 0 ? "Primary trend up" : "Primary trend down",
      body: `The one-year move is ${formatPercent(analytics.trendPercent)} with MA20 ${
        analytics.ma20Series.at(-1) > analytics.ma50Series.at(-1) ? "above" : "below"
      } MA50.`,
    },
    {
      title:
        analytics.rsiValue < 35
          ? "RSI rebound zone"
          : analytics.rsiValue > 70
            ? "RSI stretched"
            : "RSI balanced",
      body: `RSI sits at ${analytics.rsiValue.toFixed(1)}, which helps shape the current probability score.`,
    },
  ];

  patternList.innerHTML = patterns
    .map(
      (pattern) => `
        <article class="pattern-card">
          <h3>${pattern.title}</h3>
          <p>${pattern.body}</p>
        </article>
      `
    )
    .join("");
}

function renderFactors(factors) {
  factorGrid.innerHTML = factors
    .map((factor) => {
      const strength = clamp(Math.round((Math.abs(factor.score) / 1.3) * 100), 8, 100);
      const directionClass = factor.score >= 0 ? "is-positive" : "is-negative";

      return `
        <article class="factor-card">
          <div class="factor-head">
            <h3>${factor.label}</h3>
            <strong class="${directionClass}">${factor.score >= 0 ? "+" : ""}${factor.score.toFixed(2)}</strong>
          </div>
          <p>${factor.note}</p>
          <div class="factor-bar">
            <span class="${directionClass}" style="width:${strength}%"></span>
          </div>
        </article>
      `;
    })
    .join("");
}

function renderTradeLog(trades) {
  if (!trades.length) {
    tradeLogBody.innerHTML = `
      <tr>
        <td colspan="5">No completed trades were triggered in the selected window.</td>
      </tr>
    `;
    return;
  }

  tradeLogBody.innerHTML = trades
    .slice(-8)
    .reverse()
    .map(
      (trade) => `
        <tr>
          <td>${formatDate(trade.entryDate)}</td>
          <td>${formatDate(trade.exitDate)}</td>
          <td>${formatCurrency(trade.entryPrice)}</td>
          <td>${formatCurrency(trade.exitPrice)}</td>
          <td class="${trade.returnPct >= 0 ? "positive" : "negative"}">${formatPercent(trade.returnPct)}</td>
        </tr>
      `
    )
    .join("");
}

function renderChart(candles, analytics) {
  const width = 960;
  const height = 460;
  const padding = { top: 26, right: 24, bottom: 30, left: 46 };
  const innerWidth = width - padding.left - padding.right;
  const innerHeight = height - padding.top - padding.bottom;
  const visibleCandles = candles.slice(-90);
  const ma20 = analytics.ma20Series.slice(-90);
  const ma50 = analytics.ma50Series.slice(-90);
  const highs = visibleCandles.map((candle) => candle.high);
  const lows = visibleCandles.map((candle) => candle.low);
  const maxPrice = Math.max(...highs, analytics.resistance);
  const minPrice = Math.min(...lows, analytics.support);
  const y = (price) =>
    padding.top + ((maxPrice - price) / (maxPrice - minPrice || 1)) * innerHeight;
  const step = innerWidth / visibleCandles.length;
  const candleWidth = Math.max(4, step * 0.6);
  const gridLines = 5;

  let grid = "";
  for (let index = 0; index <= gridLines; index += 1) {
    const value = minPrice + ((maxPrice - minPrice) / gridLines) * index;
    const py = y(value);
    grid += `<line x1="${padding.left}" y1="${py}" x2="${width - padding.right}" y2="${py}" class="chart-grid-line" />`;
    grid += `<text x="12" y="${py + 4}" class="chart-axis-label">${formatCompactPrice(value)}</text>`;
  }

  const candlesMarkup = visibleCandles
    .map((candle, index) => {
      const x = padding.left + index * step + step / 2;
      const openY = y(candle.open);
      const closeY = y(candle.close);
      const highY = y(candle.high);
      const lowY = y(candle.low);
      const top = Math.min(openY, closeY);
      const bodyHeight = Math.max(2, Math.abs(closeY - openY));
      const className = candle.close >= candle.open ? "candle-up" : "candle-down";

      return `
        <g>
          <line x1="${x}" y1="${highY}" x2="${x}" y2="${lowY}" class="candle-wick ${className}" />
          <rect
            x="${x - candleWidth / 2}"
            y="${top}"
            width="${candleWidth}"
            height="${bodyHeight}"
            rx="1.5"
            class="candle-body ${className}"
          />
        </g>
      `;
    })
    .join("");

  const ma20Path = buildLinePath(ma20, y, step, padding.left);
  const ma50Path = buildLinePath(ma50, y, step, padding.left);
  const supportY = y(analytics.support);
  const resistanceY = y(analytics.resistance);

  chartRoot.innerHTML = `
    <rect x="0" y="0" width="${width}" height="${height}" class="chart-bg"></rect>
    ${grid}
    <line x1="${padding.left}" y1="${supportY}" x2="${width - padding.right}" y2="${supportY}" class="chart-support" />
    <line x1="${padding.left}" y1="${resistanceY}" x2="${width - padding.right}" y2="${resistanceY}" class="chart-resistance" />
    ${candlesMarkup}
    <path d="${ma20Path}" class="chart-ma20" />
    <path d="${ma50Path}" class="chart-ma50" />
    <text x="${width - 96}" y="${supportY - 8}" class="chart-axis-label">Support</text>
    <text x="${width - 110}" y="${resistanceY - 8}" class="chart-axis-label">Resistance</text>
  `;
}

function buildLinePath(values, yScale, step, startX) {
  let started = false;

  return values
    .map((value, index) => {
      if (value === null) {
        return null;
      }

      const command = started ? "L" : "M";
      started = true;
      return `${command} ${startX + index * step + step / 2} ${yScale(value)}`;
    })
    .filter(Boolean)
    .join(" ");
}

function renderEquityChart(equityCurve) {
  if (!equityCurve.length) {
    equityRoot.innerHTML = "";
    return;
  }

  const width = 960;
  const height = 240;
  const padding = { top: 10, right: 18, bottom: 24, left: 40 };
  const innerWidth = width - padding.left - padding.right;
  const innerHeight = height - padding.top - padding.bottom;
  const maxEquity = Math.max(...equityCurve.map((point) => point.equity));
  const minEquity = Math.min(...equityCurve.map((point) => point.equity));
  const x = (index) => padding.left + (index / (equityCurve.length - 1 || 1)) * innerWidth;
  const y = (equity) =>
    padding.top + ((maxEquity - equity) / (maxEquity - minEquity || 1)) * innerHeight;
  const path = equityCurve
    .map((point, index) => `${index === 0 ? "M" : "L"} ${x(index)} ${y(point.equity)}`)
    .join(" ");

  equityRoot.innerHTML = `
    <rect x="0" y="0" width="${width}" height="${height}" class="chart-bg"></rect>
    <path d="${path}" class="equity-path"></path>
    <text x="12" y="24" class="chart-axis-label">${formatCurrency(maxEquity)}</text>
    <text x="12" y="${height - 12}" class="chart-axis-label">${formatCurrency(minEquity)}</text>
  `;
}

function buildMockSeries(symbol, days) {
  const candles = [];
  let price = 100 + symbol.charCodeAt(0);
  let date = new Date();
  date.setDate(date.getDate() - days * 1.6);

  while (candles.length < days) {
    date.setDate(date.getDate() + 1);
    const weekday = date.getDay();

    if (weekday === 0 || weekday === 6) {
      continue;
    }

    const drift = Math.sin(candles.length / 17) * 1.4 + 0.25;
    const noise = (Math.random() - 0.5) * 3.2;
    const open = price;
    const close = Math.max(15, open + drift + noise);
    const high = Math.max(open, close) + Math.random() * 2.4;
    const low = Math.min(open, close) - Math.random() * 2.1;
    const volume = Math.round(800000 + Math.random() * 2200000);

    candles.push({
      date: date.toISOString().slice(0, 10),
      open,
      high,
      low,
      close,
      volume,
    });

    price = close;
  }

  return candles;
}

function average(values) {
  return values.reduce((sum, value) => sum + value, 0) / (values.length || 1);
}

function percentageMove(start, end) {
  return ((end - start) / start) * 100;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function formatCurrency(value) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  }).format(value);
}

function formatCompactPrice(value) {
  return new Intl.NumberFormat("en-US", {
    maximumFractionDigits: 0,
  }).format(value);
}

function formatPercent(value) {
  return `${value >= 0 ? "+" : ""}${value.toFixed(2)}%`;
}

function formatDate(value) {
  return new Date(`${value}T00:00:00`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function setLoading(isLoading, message = "") {
  state.loading = isLoading;
  document.body.classList.toggle("is-loading", isLoading);
  if (message) {
    messageBanner.textContent = message;
    messageBanner.classList.remove("is-error");
  }
}

function setMessage(message, isError = false) {
  messageBanner.textContent = message;
  messageBanner.classList.toggle("is-error", isError);
}
