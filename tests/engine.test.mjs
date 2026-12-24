import test from "node:test";
import assert from "node:assert/strict";
import {
  parseNumber,
  parseCsvTrades,
  parseCsvTradesWithMeta,
  detectExchangeFormat,
  calculateTaxes,
  analyzeHarvesting,
  exportDisposalsCsv,
} from "../src/engine.js";

test("parseNumber handles US, German, and currency/ticker formats", () => {
  assert.equal(parseNumber("1,234.56"), 1234.56);
  assert.equal(parseNumber("1.234,56 €"), 1234.56);
  assert.equal(parseNumber("0,025"), 0.025);
  assert.equal(parseNumber("$88,500.00"), 88500);
  assert.equal(parseNumber("0.05BTC"), 0.05);
});

test("parseCsvTrades parses semicolon German CSV", () => {
  const csv = [
    "Datum;Typ;Asset;Menge;Preis;Gebuehr",
    "2024-01-10;Kauf;BTC;0,5;40.000,00;10,00",
    "2026-02-15;Verkauf;BTC;0,5;90.000,00;15,00",
  ].join("\n");
  const trades = parseCsvTrades(csv);
  assert.equal(trades.length, 2);
  assert.equal(trades[0].type, "buy");
  assert.equal(trades[0].amount, 0.5);
  assert.equal(trades[0].price, 40000);
  assert.equal(trades[1].type, "sell");
});

test("Binance Spot Trade History auto-importer", () => {
  const csv = [
    "Date(UTC),Pair,Side,Price,Executed,Amount,Fee",
    "2025-01-10 08:30:00,BTCEUR,BUY,80000.00,0.1BTC,8000.00EUR,8.00EUR",
    "2026-06-15 14:00:00,BTCEUR,SELL,95000.00,0.1BTC,9500.00EUR,9.50EUR",
  ].join("\n");
  const res = parseCsvTradesWithMeta(csv);
  assert.equal(res.format, "binance");
  assert.equal(res.trades.length, 2);
  assert.equal(res.trades[0].asset, "BTC");
  assert.equal(res.trades[0].amount, 0.1);
  assert.equal(res.trades[0].price, 80000);
  assert.equal(res.trades[1].type, "sell");
});

test("Coinbase CSV auto-importer skips metadata preamble lines", () => {
  const csv = [
    "You can use this transaction report to inform your likely tax obligations.",
    "Transactions",
    "User,Fabian,12345",
    "Timestamp,Transaction Type,Asset,Quantity Transacted,Spot Price Currency,Spot Price at Transaction,Subtotal,Total (inclusive of fees and/or spread),Fees and/or Spread,Notes",
    "2025-02-01T10:00:00Z,Buy,ETH,2.0,EUR,2500.00,5000.00,5025.00,25.00,Bought 2 ETH",
    "2026-05-01T12:00:00Z,Sell,ETH,1.0,EUR,3200.00,3200.00,3180.00,20.00,Sold 1 ETH",
  ].join("\n");
  const res = parseCsvTradesWithMeta(csv);
  assert.equal(res.format, "coinbase");
  assert.equal(res.trades.length, 2);
  assert.equal(res.trades[0].asset, "ETH");
  assert.equal(res.trades[0].fee, 25);
  assert.equal(res.trades[1].type, "sell");
  assert.equal(res.trades[1].price, 3200);
});

test("Kraken Trades CSV auto-importer normalizes XXBTZEUR & XETHZEUR pairs", () => {
  const csv = [
    '"txid","ordertxid","pair","time","type","ordertype","price","cost","fee","vol","margin","misc","ledgers"',
    '"T1","O1","XXBTZEUR","2024-11-01 09:00:00","buy","market","65000.0","6500.0","16.25","0.10000000","0.0","","L1"',
    '"T2","O2","XETHZEUR","2026-03-01 11:00:00","buy","limit","2800.0","2800.0","4.48","1.00000000","0.0","","L2"',
    '"T3","O3","XXBTZEUR","2026-07-01 15:00:00","sell","market","90000.0","9000.0","22.50","0.10000000","0.0","","L3"',
  ].join("\n");
  const res = parseCsvTradesWithMeta(csv);
  assert.equal(res.format, "kraken");
  assert.equal(res.trades.length, 3);
  assert.equal(res.trades[0].asset, "BTC");
  assert.equal(res.trades[1].asset, "ETH");
  assert.equal(res.trades[2].asset, "BTC");
  assert.equal(res.trades[2].type, "sell");
});

test("Bitpanda CSV auto-importer skips preamble and non-crypto fiat rows", () => {
  const csv = [
    "Bitpanda GmbH",
    "Account Statement 2026",
    "Transaction ID,Timestamp,Transaction Type,In/Out,Amount Fiat,Fiat,Amount Asset,Asset,Asset market price,Asset market price currency,Asset class,Product ID,Fee,Fee asset,Spread,Spread Currency,Tax Fiat",
    "BP1,2025-01-05T10:00:00+01:00,deposit,incoming,1000.00,EUR,1000.00,EUR,1.00,EUR,Fiat,1,0,EUR,0,EUR,0",
    "BP2,2025-01-06T10:00:00+01:00,buy,incoming,1000.00,EUR,10.0,SOL,100.00,EUR,Cryptocurrency,2,10.00,EUR,0,EUR,0",
    "BP3,2026-04-06T10:00:00+01:00,sell,outgoing,1800.00,EUR,10.0,SOL,180.00,EUR,Cryptocurrency,2,15.00,EUR,0,EUR,0",
  ].join("\n");
  const res = parseCsvTradesWithMeta(csv);
  assert.equal(res.format, "bitpanda");
  assert.equal(res.trades.length, 2);
  assert.equal(res.skippedRows, 1);
  assert.equal(res.trades[0].asset, "SOL");
  assert.equal(res.trades[1].type, "sell");
});

test("Revolut Crypto Statement CSV auto-importer handles English dates and currency symbols", () => {
  const csv = [
    "Symbol,Type,Quantity,Price,Value,Fees,Date",
    'BTC,Buy,0.05,"€80,000.00","€4,000.00","€19.99","Jan 10, 2025, 09:00:00 AM"',
    'BTC,Sell,0.05,"€92,000.00","€4,600.00","€22.99","Dec 15, 2026, 02:30:00 PM"',
  ].join("\n");
  const res = parseCsvTradesWithMeta(csv);
  assert.equal(res.format, "revolut");
  assert.equal(res.trades.length, 2);
  assert.equal(res.trades[0].date, "2025-01-10");
  assert.equal(res.trades[0].price, 80000);
  assert.equal(res.trades[1].date, "2026-12-15");
  assert.equal(res.trades[1].type, "sell");
});

test("German § 23 EStG: >365 days is tax-free, <=365 days is taxable", () => {
  const trades = [
    { date: "2024-11-01", type: "buy", asset: "BTC", amount: 1, price: 60000, fee: 0 },
    { date: "2026-01-10", type: "sell", asset: "BTC", amount: 1, price: 90000, fee: 0 }, // >365d -> tax-free
    { date: "2026-02-01", type: "buy", asset: "ETH", amount: 2, price: 2000, fee: 0 },
    { date: "2026-08-01", type: "sell", asset: "ETH", amount: 2, price: 3000, fee: 0 }, // 181d -> 2000 EUR taxable
  ];
  const res = calculateTaxes(trades, { method: "FIFO", country: "DE", taxYear: 2026 });
  assert.equal(res.summary.taxFreeLongTermGain, 30000);
  assert.equal(res.summary.taxableShortTermGain, 2000);
  assert.equal(res.summary.withinDeExemption, false);
  assert.equal(res.summary.effectiveTaxableDE, 2000);
});

test("FIFO vs LIFO vs HIFO produce distinct gains on multi-lot portfolio", () => {
  const trades = [
    { date: "2026-01-01", type: "buy", asset: "ETH", amount: 1, price: 2000, fee: 0 },
    { date: "2026-02-01", type: "buy", asset: "ETH", amount: 1, price: 3500, fee: 0 },
    { date: "2026-03-01", type: "buy", asset: "ETH", amount: 1, price: 2800, fee: 0 },
    { date: "2026-06-01", type: "sell", asset: "ETH", amount: 2, price: 3000, fee: 0 },
  ];
  const fifo = calculateTaxes(trades, { method: "FIFO", country: "DE" });
  const lifo = calculateTaxes(trades, { method: "LIFO", country: "DE" });
  const hifo = calculateTaxes(trades, { method: "HIFO", country: "DE" });

  assert.equal(fifo.summary.totalRealizedGain, 500);
  assert.equal(lifo.summary.totalRealizedGain, -300);
  assert.equal(hifo.summary.totalRealizedGain, -300);
});

test("DE 1,000 EUR Freigrenze applies strictly below 1,000 EUR", () => {
  const trades = [
    { date: "2026-02-01", type: "buy", asset: "SOL", amount: 10, price: 100, fee: 0 },
    { date: "2026-08-01", type: "sell", asset: "SOL", amount: 10, price: 199, fee: 0 },
  ];
  const res = calculateTaxes(trades, { method: "FIFO", country: "DE", taxYear: 2026 });
  assert.equal(res.summary.withinDeExemption, true);
  assert.equal(res.summary.effectiveTaxableDE, 0);
});

test("analyzeHarvesting flags HARVEST_LOSS, WAIT_FOR_1Y, and TAX_FREE_DE", () => {
  const openLots = [
    { asset: "BTC", buyDate: "2025-01-01", buyTimestamp: new Date("2025-01-01").getTime(), remaining: 0.5, unitCost: 50000, costBasis: 25000 },
    { asset: "ETH", buyDate: "2026-01-15", buyTimestamp: new Date("2026-01-15").getTime(), remaining: 2, unitCost: 2500, costBasis: 5000 },
    { asset: "SOL", buyDate: "2026-07-01", buyTimestamp: new Date("2026-07-01").getTime(), remaining: 10, unitCost: 200, costBasis: 2000 },
  ];
  const advice = analyzeHarvesting(openLots, { BTC: 90000, ETH: 3200, SOL: 140 }, "2026-12-23");
  assert.equal(advice[0].signal, "TAX_FREE_DE");
  assert.equal(advice[1].signal, "WAIT_FOR_1Y");
  assert.equal(advice[2].signal, "HARVEST_LOSS");
});

test("exportDisposalsCsv produces valid CSV", () => {
  const csv = exportDisposalsCsv([{
    asset: "BTC", buyDate: "2025-01-01", sellDate: "2026-06-01", taxYear: 2026,
    amount: 1, costBasis: 40000, proceeds: 90000, gain: 50000, holdingDays: 516, taxFreeDE: true
  }]);
  assert.ok(csv.includes("Asset,BuyDate,SellDate"));
  assert.ok(csv.includes("BTC,2025-01-01,2026-06-01,2026,1.00000000,40000.00,90000.00,50000.00,516,YES"));
});
