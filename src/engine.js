// ChainFIFO v1.1 — Pure Client-Side Crypto Tax & Lot-Matching Engine (ES Module)
// Supports FIFO, LIFO, HIFO, German § 23 EStG (1-year holding period & 1,000 EUR exemption limit),
// Exchange CSV Auto-Importers (Binance, Coinbase, Kraken, Bitpanda, Revolut, Generic),
// and Year-End Tax-Loss Harvesting analysis.

const MS_PER_DAY = 86_400_000;
export const DE_EXEMPTION_LIMIT_EUR = 1000;
export const DE_HOLDING_DAYS = 365;

const FIAT_QUOTES = ["EUR", "USD", "USDT", "USDC", "GBP", "CHF", "BUSD", "FDUSD", "DAI"];
const KRAKEN_ASSET_MAP = {
  XXBT: "BTC",
  XBT: "BTC",
  XETH: "ETH",
  XLTC: "LTC",
  XXRP: "XRP",
  XXLM: "XLM",
  XDG: "DOGE",
  XXDG: "DOGE",
  ZUSD: "USD",
  ZEUR: "EUR",
  ZGBP: "GBP",
  ZCHF: "CHF",
};

/**
 * Parse a numeric string supporting both US (1,234.56) and DE (1.234,56) formats,
 * as well as leading/trailing currency symbols or tickers (e.g. "0.05BTC", "€85,000.00").
 */
export function parseNumber(raw) {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : 0;
  if (!raw) return 0;
  let s = String(raw).trim();
  if (!s) return 0;
  // Extract first numeric token (handles "0.05BTC", "€1,234.50", "-12,34 EUR")
  const m = s.match(/-?\d[\d.,]*/);
  if (!m) return 0;
  s = m[0];
  // Detect German format: 1.234,56 or 12,34
  if (s.includes(",") && (!s.includes(".") || s.lastIndexOf(",") > s.lastIndexOf("."))) {
    s = s.replace(/\./g, "").replace(",", ".");
  } else {
    s = s.replace(/,/g, "");
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Parse a date string robustly (ISO, DD.MM.YYYY, YYYY-MM-DD HH:mm:ss, Revolut "Dec 15, 2026, 10:15:00 AM").
 */
export function parseDateFlexible(raw) {
  if (!raw) return null;
  const s = String(raw).trim();
  if (!s) return null;
  // German DD.MM.YYYY (optional time)
  const deMatch = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:[ T](\d{1,2}:\d{2}(?::\d{2})?))?/);
  if (deMatch) {
    const [, d, m, y, time] = deMatch;
    const iso = `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}T${time || "12:00:00"}Z`;
    const dt = new Date(iso);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }
  // Standard Date parsing (covers ISO, UTC strings, US dates, Revolut "Dec 15, 2026, ...")
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(s) ? s.replace(" ", "T") + "Z" : s;
  const dt = new Date(normalized);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function splitCsvRow(row, delimiter) {
  const out = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < row.length; i++) {
    const ch = row[i];
    if (ch === '"') {
      if (inQuotes && row[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function normalizeHeader(h) {
  return String(h || "").toLowerCase().replace(/^\ufeff/, "").replace(/[^a-z0-9]/g, "");
}

function stripBaseAssetFromPair(pairRaw) {
  const pair = String(pairRaw || "").toUpperCase().replace(/[^A-Z0-9/\-_]/g, "");
  if (pair.includes("/") || pair.includes("-") || pair.includes("_")) {
    const base = pair.split(/[\/\-_]/)[0];
    return KRAKEN_ASSET_MAP[base] || base;
  }
  // Kraken 4-char prefixes like XXBTZEUR, XETHZUSD, XXBTZUSD
  for (const [k, v] of Object.entries(KRAKEN_ASSET_MAP)) {
    if (pair.startsWith(k) && pair.length > k.length) {
      return v;
    }
  }
  for (const q of FIAT_QUOTES) {
    if (pair.endsWith(q) && pair.length > q.length) {
      const base = pair.slice(0, pair.length - q.length);
      return KRAKEN_ASSET_MAP[base] || base;
    }
  }
  return KRAKEN_ASSET_MAP[pair] || pair;
}

/**
 * Detect which exchange CSV format a file matches, and locate the header row index
 * (important for Coinbase & Bitpanda exports which prepend 3–7 metadata lines).
 */
export function detectExchangeFormat(csvText) {
  const rawLines = String(csvText || "")
    .replace(/^\ufeff/, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n");

  const maxScan = Math.min(rawLines.length, 15);

  for (let i = 0; i < maxScan; i++) {
    const line = rawLines[i].trim();
    if (!line) continue;
    const delimiter = (line.split(";").length > line.split(",").length) ? ";" : ",";
    const cols = splitCsvRow(line, delimiter).map(normalizeHeader);
    const has = (k) => cols.includes(k);

    // 1. Coinbase: Timestamp, Transaction Type, Asset, Quantity Transacted, Spot Price at Transaction
    if (has("timestamp") && has("transactiontype") && has("asset") && has("quantitytransacted")) {
      return { format: "coinbase", label: "Coinbase", headerIndex: i, delimiter };
    }
    // 2. Bitpanda: Transaction ID, Timestamp, Transaction Type, Amount Fiat, Amount Asset, Asset
    if (has("transactionid") && has("timestamp") && has("amountfiat") && has("amountasset") && has("asset")) {
      return { format: "bitpanda", label: "Bitpanda", headerIndex: i, delimiter };
    }
    // 3. Kraken Trades: txid, ordertxid, pair, time, type, price, cost, fee, vol
    if (has("txid") && has("pair") && has("time") && has("type") && has("cost") && has("vol")) {
      return { format: "kraken", label: "Kraken", headerIndex: i, delimiter };
    }
    // 4. Binance Spot Trade History: Date(UTC), Pair/Market, Side/Type, Price, Executed/Amount, Total, Fee
    if ((has("dateutc") || has("date")) && (has("pair") || has("market")) && (has("side") || has("type")) && (has("executed") || has("amount")) && has("price")) {
      return { format: "binance", label: "Binance", headerIndex: i, delimiter };
    }
    // 5. Revolut Crypto Statement: Symbol, Type, Quantity, Price, Value, Fees, Date
    if (has("symbol") && has("type") && has("quantity") && has("price") && has("value") && has("date")) {
      return { format: "revolut", label: "Revolut", headerIndex: i, delimiter };
    }
  }

  // Fallback: first non-empty line as generic CSV
  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i].trim();
    if (!line) continue;
    const delimiter = (line.split(";").length > line.split(",").length) ? ";" : ",";
    return { format: "generic", label: "Generic CSV", headerIndex: i, delimiter };
  }

  return { format: "generic", label: "Generic CSV", headerIndex: 0, delimiter: "," };
}

function classifyTradeType(rawType) {
  const s = String(rawType || "").toLowerCase().trim();
  if (/sell|verkauf|trade_out|spend|dispose|convert_out/.test(s)) return "sell";
  if (/buy|kauf|advance trade buy|receive|reward|staking|airdrop|earn|learn/.test(s)) return "buy";
  return null;
}

/**
 * Parse CSV text into normalized trades AND return metadata about the detected exchange format.
 */
export function parseCsvTradesWithMeta(csvText) {
  const rawLines = String(csvText || "")
    .replace(/^\ufeff/, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n");

  const meta = detectExchangeFormat(csvText);
  const lines = rawLines.slice(meta.headerIndex).map(l => l.trim()).filter(Boolean);
  if (lines.length < 2) {
    return { ...meta, trades: [], skippedRows: 0 };
  }

  const headers = splitCsvRow(lines[0], meta.delimiter).map(normalizeHeader);
  const idxOf = (aliases) => headers.findIndex(h => aliases.some(a => h === a || h.includes(a)));
  const exactIdx = (aliases) => headers.findIndex(h => aliases.includes(h));

  const trades = [];
  let skippedRows = 0;

  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvRow(lines[i], meta.delimiter);
    if (cols.length < 4) {
      skippedRows++;
      continue;
    }

    let dateObj = null;
    let type = null;
    let asset = "";
    let amount = 0;
    let price = 0;
    let fee = 0;

    if (meta.format === "binance") {
      const iDate = exactIdx(["dateutc", "date"]);
      const iPair = exactIdx(["pair", "market"]);
      const iSide = exactIdx(["side", "type"]);
      const iPrice = exactIdx(["price"]);
      const iExec = exactIdx(["executed", "amount"]);
      const iTotal = exactIdx(["total", "amount"]);
      const iFee = exactIdx(["fee"]);

      dateObj = parseDateFlexible(cols[iDate]);
      type = classifyTradeType(cols[iSide]);
      asset = stripBaseAssetFromPair(cols[iPair]);
      amount = Math.abs(parseNumber(cols[iExec]));
      price = Math.abs(parseNumber(cols[iPrice]));
      if (price === 0 && iTotal >= 0 && iTotal !== iExec && amount > 0) {
        price = Math.abs(parseNumber(cols[iTotal])) / amount;
      }
      fee = iFee >= 0 ? Math.abs(parseNumber(cols[iFee])) : 0;
    } else if (meta.format === "coinbase") {
      const iDate = exactIdx(["timestamp"]);
      const iType = exactIdx(["transactiontype"]);
      const iAsset = exactIdx(["asset"]);
      const iQty = exactIdx(["quantitytransacted"]);
      const iPrice = idxOf(["spotpriceattransaction", "spotprice"]);
      const iSubtotal = exactIdx(["subtotal"]);
      const iFee = exactIdx(["feesandorspread", "fees", "fee"]);

      dateObj = parseDateFlexible(cols[iDate]);
      type = classifyTradeType(cols[iType]);
      asset = String(cols[iAsset] || "").toUpperCase().replace(/[^A-Z0-9-]/g, "");
      amount = Math.abs(parseNumber(cols[iQty]));
      price = iPrice >= 0 ? Math.abs(parseNumber(cols[iPrice])) : 0;
      if (price === 0 && iSubtotal >= 0 && amount > 0) {
        price = Math.abs(parseNumber(cols[iSubtotal])) / amount;
      }
      fee = iFee >= 0 ? Math.abs(parseNumber(cols[iFee])) : 0;
    } else if (meta.format === "kraken") {
      const iDate = exactIdx(["time"]);
      const iPair = exactIdx(["pair"]);
      const iType = exactIdx(["type"]);
      const iPrice = exactIdx(["price"]);
      const iCost = exactIdx(["cost"]);
      const iVol = exactIdx(["vol"]);
      const iFee = exactIdx(["fee"]);

      dateObj = parseDateFlexible(cols[iDate]);
      type = classifyTradeType(cols[iType]);
      asset = stripBaseAssetFromPair(cols[iPair]);
      amount = Math.abs(parseNumber(cols[iVol]));
      price = Math.abs(parseNumber(cols[iPrice]));
      if (price === 0 && iCost >= 0 && amount > 0) {
        price = Math.abs(parseNumber(cols[iCost])) / amount;
      }
      fee = iFee >= 0 ? Math.abs(parseNumber(cols[iFee])) : 0;
    } else if (meta.format === "bitpanda") {
      const iDate = exactIdx(["timestamp"]);
      const iType = exactIdx(["transactiontype"]);
      const iAssetClass = exactIdx(["assetclass"]);
      const iAsset = exactIdx(["asset"]);
      const iAmtAsset = exactIdx(["amountasset"]);
      const iAmtFiat = exactIdx(["amountfiat"]);
      const iPrice = exactIdx(["assetmarketprice"]);
      const iFee = exactIdx(["fee"]);

      // Skip pure fiat deposits/withdrawals in Bitpanda CSV
      if (iAssetClass >= 0 && cols[iAssetClass] && !/crypto/i.test(cols[iAssetClass])) {
        skippedRows++;
        continue;
      }
      dateObj = parseDateFlexible(cols[iDate]);
      type = classifyTradeType(cols[iType]);
      asset = String(cols[iAsset] || "").toUpperCase().replace(/[^A-Z0-9-]/g, "");
      amount = Math.abs(parseNumber(cols[iAmtAsset]));
      price = iPrice >= 0 ? Math.abs(parseNumber(cols[iPrice])) : 0;
      if (price === 0 && iAmtFiat >= 0 && amount > 0) {
        price = Math.abs(parseNumber(cols[iAmtFiat])) / amount;
      }
      fee = iFee >= 0 ? Math.abs(parseNumber(cols[iFee])) : 0;
    } else if (meta.format === "revolut") {
      const iDate = exactIdx(["date"]);
      const iType = exactIdx(["type"]);
      const iAsset = exactIdx(["symbol"]);
      const iQty = exactIdx(["quantity"]);
      const iPrice = exactIdx(["price"]);
      const iVal = exactIdx(["value"]);
      const iFee = idxOf(["fees", "fee"]);

      dateObj = parseDateFlexible(cols[iDate]);
      type = classifyTradeType(cols[iType]);
      asset = String(cols[iAsset] || "").toUpperCase().replace(/[^A-Z0-9-]/g, "");
      amount = Math.abs(parseNumber(cols[iQty]));
      price = Math.abs(parseNumber(cols[iPrice]));
      if (price === 0 && iVal >= 0 && amount > 0) {
        price = Math.abs(parseNumber(cols[iVal])) / amount;
      }
      fee = iFee >= 0 ? Math.abs(parseNumber(cols[iFee])) : 0;
    } else {
      // Generic CSV (flexible DE/EN headers)
      const idxDate = idxOf(["date", "datum", "timestamp", "time", "zeit"]);
      const idxType = idxOf(["type", "typ", "side", "action", "transactiontype"]);
      const idxAsset = idxOf(["asset", "coin", "symbol", "currency", "waehrung", "ticker"]);
      const idxAmount = idxOf(["amount", "quantity", "qty", "menge", "size", "units"]);
      const idxPrice = idxOf(["price", "preis", "unitprice", "spotprice", "rate", "kurs"]);
      const idxTotal = idxOf(["total", "value", "wert", "gesamt"]);
      const idxFee = idxOf(["fee", "gebuehr", "gebhr", "commission"]);

      dateObj = parseDateFlexible(idxDate >= 0 ? cols[idxDate] : cols[0]);
      type = classifyTradeType(idxType >= 0 ? cols[idxType] : cols[1]);
      asset = String(idxAsset >= 0 ? cols[idxAsset] : cols[2]).toUpperCase().replace(/[^A-Z0-9-]/g, "");
      amount = Math.abs(parseNumber(idxAmount >= 0 ? cols[idxAmount] : cols[3]));
      price = idxPrice >= 0 ? Math.abs(parseNumber(cols[idxPrice])) : 0;
      if (price === 0 && idxTotal >= 0 && amount > 0) {
        price = Math.abs(parseNumber(cols[idxTotal])) / amount;
      }
      fee = idxFee >= 0 ? Math.abs(parseNumber(cols[idxFee])) : 0;
    }

    if (!dateObj || !type || !asset || amount <= 0) {
      skippedRows++;
      continue;
    }

    trades.push({
      id: `t-${i}`,
      date: dateObj.toISOString().slice(0, 10),
      timestamp: dateObj.getTime(),
      type,
      asset,
      amount,
      price,
      fee,
    });
  }

  return { ...meta, trades, skippedRows };
}

/**
 * Backward-compatible helper returning only the normalized trade array.
 */
export function parseCsvTrades(csvText) {
  return parseCsvTradesWithMeta(csvText).trades;
}

/**
 * Calculate realized gains/losses, holding periods, DE § 23 EStG classification,
 * and remaining open lots using FIFO, LIFO, or HIFO.
 */
export function calculateTaxes(rawTrades, options = {}) {
  const method = (options.method || "FIFO").toUpperCase(); // FIFO | LIFO | HIFO
  const taxYear = options.taxYear ? Number(options.taxYear) : null;
  const country = (options.country || "DE").toUpperCase(); // DE | GLOBAL

  const trades = [...rawTrades]
    .map((t, idx) => {
      const ts = t.timestamp ?? new Date(t.date).getTime();
      return {
        id: t.id || `row-${idx + 1}`,
        date: typeof t.date === "string" ? t.date.slice(0, 10) : new Date(ts).toISOString().slice(0, 10),
        timestamp: ts,
        type: String(t.type).toLowerCase(),
        asset: String(t.asset).toUpperCase().trim(),
        amount: Math.abs(Number(t.amount) || 0),
        price: Math.abs(Number(t.price) || 0),
        fee: Math.abs(Number(t.fee) || 0),
      };
    })
    .filter(t => t.asset && t.amount > 0 && Number.isFinite(t.timestamp))
    .sort((a, b) => a.timestamp - b.timestamp || (a.type === "buy" ? -1 : 1));

  // Map<asset, Array<Lot>>
  const lotsByAsset = new Map();
  const disposals = [];
  const warnings = [];

  for (const trade of trades) {
    if (!lotsByAsset.has(trade.asset)) lotsByAsset.set(trade.asset, []);
    const lots = lotsByAsset.get(trade.asset);

    if (trade.type === "buy") {
      const unitCost = trade.price + (trade.fee / trade.amount);
      lots.push({
        id: trade.id,
        asset: trade.asset,
        buyDate: trade.date,
        buyTimestamp: trade.timestamp,
        remaining: trade.amount,
        unitCost,
        originalAmount: trade.amount,
      });
    } else if (trade.type === "sell") {
      let toSell = trade.amount;
      const sellUnitProceeds = Math.max(0, trade.price - (trade.fee / trade.amount));

      while (toSell > 1e-10) {
        const available = lots.filter(l => l.remaining > 1e-10);
        if (available.length === 0) {
          warnings.push(`Unmatched sell of ${toSell.toFixed(6)} ${trade.asset} on ${trade.date} (assumed 0 cost basis).`);
          const proceeds = toSell * sellUnitProceeds;
          const disposalYear = Number(trade.date.slice(0, 4));
          disposals.push({
            asset: trade.asset,
            buyDate: "UNKNOWN",
            sellDate: trade.date,
            taxYear: disposalYear,
            amount: toSell,
            costBasis: 0,
            proceeds,
            gain: proceeds,
            holdingDays: 0,
            longTerm: false,
            taxFreeDE: false,
          });
          toSell = 0;
          break;
        }

        let lot;
        if (method === "LIFO") {
          lot = available[available.length - 1];
        } else if (method === "HIFO") {
          lot = available.reduce((best, cur) => (cur.unitCost > best.unitCost ? cur : best), available[0]);
        } else {
          lot = available[0];
        }

        const matched = Math.min(toSell, lot.remaining);
        lot.remaining -= matched;
        toSell -= matched;

        const holdingDays = Math.max(0, Math.floor((trade.timestamp - lot.buyTimestamp) / MS_PER_DAY));
        const longTerm = holdingDays > DE_HOLDING_DAYS;
        const costBasis = matched * lot.unitCost;
        const proceeds = matched * sellUnitProceeds;
        const gain = proceeds - costBasis;
        const disposalYear = Number(trade.date.slice(0, 4));

        disposals.push({
          asset: trade.asset,
          buyDate: lot.buyDate,
          sellDate: trade.date,
          taxYear: disposalYear,
          amount: matched,
          costBasis,
          proceeds,
          gain,
          holdingDays,
          longTerm,
          taxFreeDE: country === "DE" && longTerm,
        });
      }
    }
  }

  const filteredDisposals = taxYear
    ? disposals.filter(d => d.taxYear === taxYear)
    : disposals;

  let totalProceeds = 0;
  let totalCostBasis = 0;
  let totalRealizedGain = 0;
  let taxableShortTermGain = 0;
  let taxFreeLongTermGain = 0;

  for (const d of filteredDisposals) {
    totalProceeds += d.proceeds;
    totalCostBasis += d.costBasis;
    totalRealizedGain += d.gain;
    if (d.taxFreeDE) {
      taxFreeLongTermGain += d.gain;
    } else {
      taxableShortTermGain += d.gain;
    }
  }

  const withinDeExemption = country === "DE" && taxableShortTermGain > 0 && taxableShortTermGain < DE_EXEMPTION_LIMIT_EUR;

  const openLots = [];
  for (const [, lots] of lotsByAsset.entries()) {
    for (const lot of lots) {
      if (lot.remaining > 1e-10) {
        openLots.push({
          asset: lot.asset,
          buyDate: lot.buyDate,
          buyTimestamp: lot.buyTimestamp,
          remaining: lot.remaining,
          unitCost: lot.unitCost,
          costBasis: lot.remaining * lot.unitCost,
        });
      }
    }
  }

  const totalFees = trades.reduce((acc, t) => acc + t.fee, 0);

  return {
    method,
    country,
    taxYear,
    disposals: filteredDisposals,
    allDisposalsCount: disposals.length,
    openLots,
    warnings,
    summary: {
      totalTrades: trades.length,
      totalProceeds,
      totalCostBasis,
      totalRealizedGain,
      taxableShortTermGain,
      taxFreeLongTermGain,
      totalFees,
      deExemptionLimit: DE_EXEMPTION_LIMIT_EUR,
      withinDeExemption,
      effectiveTaxableDE: country === "DE"
        ? (taxableShortTermGain >= DE_EXEMPTION_LIMIT_EUR ? taxableShortTermGain : 0)
        : Math.max(0, totalRealizedGain),
      openCostBasis: openLots.reduce((acc, l) => acc + l.costBasis, 0),
    }
  };
}

/**
 * Tax-Loss Harvesting & 1-Year Holding Threshold Advisor for open lots.
 */
export function analyzeHarvesting(openLots, currentPrices = {}, referenceDateStr = new Date().toISOString().slice(0, 10)) {
  const refTs = new Date(referenceDateStr).getTime();
  return openLots.map(lot => {
    const holdingDays = Math.max(0, Math.floor((refTs - lot.buyTimestamp) / MS_PER_DAY));
    const daysToTaxFree = Math.max(0, DE_HOLDING_DAYS + 1 - holdingDays);
    const marketPrice = Number(currentPrices[lot.asset] ?? lot.unitCost);
    const marketValue = lot.remaining * marketPrice;
    const unrealizedGain = marketValue - lot.costBasis;
    let signal = "HOLD";
    if (holdingDays > DE_HOLDING_DAYS) {
      signal = "TAX_FREE_DE";
    } else if (unrealizedGain < -50 && holdingDays <= DE_HOLDING_DAYS) {
      signal = "HARVEST_LOSS";
    } else if (daysToTaxFree <= 45 && unrealizedGain > 0) {
      signal = "WAIT_FOR_1Y";
    }
    return {
      ...lot,
      holdingDays,
      daysToTaxFree,
      marketPrice,
      marketValue,
      unrealizedGain,
      signal,
    };
  });
}

/**
 * Export disposals to a clean CSV string for Finanzamt / CPA / Excel.
 */
export function exportDisposalsCsv(disposals) {
  const header = [
    "Asset",
    "BuyDate",
    "SellDate",
    "TaxYear",
    "Amount",
    "CostBasis_EUR",
    "Proceeds_EUR",
    "GainLoss_EUR",
    "HoldingDays",
    "TaxFree_DE_Sec23"
  ].join(",");

  const rows = disposals.map(d => [
    d.asset,
    d.buyDate,
    d.sellDate,
    d.taxYear,
    d.amount.toFixed(8),
    d.costBasis.toFixed(2),
    d.proceeds.toFixed(2),
    d.gain.toFixed(2),
    d.holdingDays,
    d.taxFreeDE ? "YES" : "NO"
  ].join(","));

  return [header, ...rows].join("\n");
}
