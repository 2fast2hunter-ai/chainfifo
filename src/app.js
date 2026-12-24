import { parseCsvTradesWithMeta, calculateTaxes, analyzeHarvesting, exportDisposalsCsv } from "./engine.js";

const DEMO_TRADES = [
  { date: "2024-11-10", type: "buy", asset: "BTC", amount: 0.25, price: 68000, fee: 18 },
  { date: "2025-03-14", type: "buy", asset: "ETH", amount: 3.0, price: 2400, fee: 12 },
  { date: "2026-01-18", type: "buy", asset: "ETH", amount: 2.0, price: 2900, fee: 10 },
  { date: "2026-04-20", type: "buy", asset: "SOL", amount: 25, price: 185, fee: 8 },
  { date: "2026-06-05", type: "sell", asset: "BTC", amount: 0.15, price: 96000, fee: 22 },
  { date: "2026-08-12", type: "sell", asset: "ETH", amount: 1.5, price: 3300, fee: 14 },
  { date: "2026-10-02", type: "buy", asset: "BTC", amount: 0.10, price: 99000, fee: 15 },
];

const DEFAULT_PRICES = { BTC: 92000, ETH: 3250, SOL: 142 };

const I18N = {
  de: {
    tagline: "100 % Offline Krypto-FIFO & § 23 EStG Rechner",
    navGuideEstg: "§ 23 EStG Guide",
    navGuideExchanges: "Börsen-CSV Guide",
    privacyPill: "🔒 100 % Lokal im Browser",
    heroTitle: "Krypto-Steuern, FIFO & Haltefrist in 10 Sekunden berechnen — ohne Account, ohne Cloud.",
    heroSub: "Importiere deine Börsen-CSV (Binance, Coinbase, Kraken, Bitpanda, Revolut oder eigene Tabelle), prüfe die deutsche 1-Jahres-Haltefrist (§ 23 EStG) inkl. 1.000-€-Freigrenze und finde Tax-Loss-Harvesting-Potenzial vor dem 31.12.",
    loadDemo: "Demo-Portfolio 2026 laden",
    importCsv: "CSV importieren",
    exportCsv: "Steuer-CSV exportieren",
    printReport: "Drucken / PDF",
    methodLabel: "Bewertungsmethode",
    countryLabel: "Steuerregeln",
    yearLabel: "Steuerjahr",
    clearAll: "Zurücksetzen",
    kpiRealized: "Realisierter Gewinn/Verlust",
    kpiTaxFree: "Steuerfrei (> 1 Jahr DE)",
    kpiShortTerm: "Steuerpflichtig (≤ 1 Jahr)",
    kpiOpenBasis: "Offene Anschaffungskosten",
    addTradeTitle: "Trade manuell hinzufügen",
    addBtn: "Hinzufügen",
    disposalsTitle: "Realisierte Verkäufe (Steuerreport)",
    harvestTitle: "Jahresend-Check & Tax-Loss-Harvesting (Offene Lots)",
    harvestHint: "Aktuelle Kurse anpassen, um Verlustrealisierung & 1-Jahres-Fristen zu prüfen.",
    supportTitle: "Hat dir ChainFIFO teure Steuer-Abos gespart?",
    supportDesc: "ChainFIFO ist 100 % kostenlos, ohne Tracking und ohne Werbung. Wenn dir das Tool geholfen hat, unterstütze die Weiterentwicklung direkt per USDC oder Bitcoin:",
    copyAddr: "Adresse kopieren",
    copied: "Kopiert ✓",
    disclaimer: "Hinweis: ChainFIFO ist ein kostenloses Rechenwerkzeug und ersetzt keine individuelle Steuerberatung (§ 23 EStG ohne Gewähr). Alle Berechnungen erfolgen lokal im Browser.",
    sigTaxFree: "Steuerfrei (>1 J.)",
    sigHarvest: "Verlust-Harvesting prüfen",
    sigWait: "Kurz vor 1-Jahres-Frist!",
    sigHold: "Halten",
    emptyDisposals: "Noch keine Verkäufe für dieses Filterjahr vorhanden. Lade das Demo-Portfolio oder importiere eine CSV.",
    emptyHarvest: "Keine offenen Lots vorhanden.",
  },
  en: {
    tagline: "100% Offline Crypto FIFO & Tax-Loss Calculator",
    privacyPill: "🔒 100% Local in Browser",
    heroTitle: "Calculate Crypto FIFO, Holding Periods & Tax-Loss Harvesting in 10 Seconds — Offline.",
    heroSub: "Import your exchange CSV (Binance, Coinbase, Kraken, Bitpanda, Revolut or custom CSV), apply FIFO/LIFO/HIFO & German § 23 EStG 1-year rules, and export your clean tax report with zero cloud uploads.",
    loadDemo: "Load 2026 Demo Portfolio",
    importCsv: "Import CSV",
    exportCsv: "Export Tax CSV",
    printReport: "Print / PDF",
    methodLabel: "Accounting Method",
    countryLabel: "Tax Rules",
    yearLabel: "Tax Year",
    clearAll: "Reset",
    kpiRealized: "Realized Gain / Loss",
    kpiTaxFree: "Tax-Free (> 1y DE)",
    kpiShortTerm: "Taxable Short-Term",
    kpiOpenBasis: "Open Cost Basis",
    addTradeTitle: "Add Trade Manually",
    addBtn: "Add",
    disposalsTitle: "Realized Disposals (Tax Report)",
    harvestTitle: "Year-End Tax-Loss Harvesting & Holding Check (Open Lots)",
    harvestHint: "Adjust current prices to inspect unrealized losses and 1-year holding milestones.",
    supportTitle: "Did ChainFIFO save you from expensive tax subscriptions?",
    supportDesc: "ChainFIFO is 100% free, zero-tracking, and ad-free. If it saved you time or money, support development directly with USDC or Bitcoin:",
    copyAddr: "Copy address",
    copied: "Copied ✓",
    disclaimer: "Disclaimer: ChainFIFO is a free calculation utility and does not constitute tax advice. All computations stay 100% local in your browser.",
    sigTaxFree: "Tax-free (>1y DE)",
    sigHarvest: "Consider Tax-Loss Harvest",
    sigWait: "Near 1-year mark!",
    sigHold: "Hold",
    emptyDisposals: "No disposals for the selected year yet. Load the demo portfolio or import a CSV.",
    emptyHarvest: "No open lots.",
  }
};

let lang = "de";
let trades = [...DEMO_TRADES];
let prices = { ...DEFAULT_PRICES };

const $ = (id) => document.getElementById(id);

function fmtEur(n) {
  return new Intl.NumberFormat(lang === "de" ? "de-DE" : "en-US", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 2,
  }).format(n || 0);
}

function applyI18n() {
  const dict = I18N[lang];
  document.documentElement.lang = lang;
  for (const el of document.querySelectorAll("[data-i18n]")) {
    const key = el.getAttribute("data-i18n");
    if (dict[key]) el.textContent = dict[key];
  }
}

function render() {
  const method = $("methodSelect").value;
  const country = $("countrySelect").value;
  const taxYear = $("yearSelect").value ? Number($("yearSelect").value) : null;
  const result = calculateTaxes(trades, { method, country, taxYear });
  const dict = I18N[lang];

  $("kpiRealized").textContent = fmtEur(result.summary.totalRealizedGain);
  $("kpiTaxFree").textContent = fmtEur(result.summary.taxFreeLongTermGain);
  $("kpiShortTerm").textContent = fmtEur(result.summary.taxableShortTermGain);
  $("kpiOpenBasis").textContent = fmtEur(result.summary.openCostBasis);

  if (country === "DE") {
    $("kpiExemptionNote").textContent = result.summary.withinDeExemption
      ? (lang === "de" ? "Unter 1.000 € Freigrenze → 0 € steuerpflichtig" : "Below €1,000 limit → €0 taxable")
      : (lang === "de" ? `Effektiv steuerpflichtig: ${fmtEur(result.summary.effectiveTaxableDE)}` : `Effective taxable: ${fmtEur(result.summary.effectiveTaxableDE)}`);
  } else {
    $("kpiExemptionNote").textContent = "";
  }
  $("kpiFeesNote").textContent = (lang === "de" ? "Gebühren gesamt: " : "Total fees: ") + fmtEur(result.summary.totalFees);

  const warnBox = $("warningsBox");
  if (result.warnings.length) {
    warnBox.classList.remove("hidden");
    warnBox.innerHTML = result.warnings.map(w => `<div>⚠️ ${w}</div>`).join("");
  } else {
    warnBox.classList.add("hidden");
    warnBox.innerHTML = "";
  }

  $("disposalsCount").textContent = String(result.disposals.length);
  const dBody = $("disposalsBody");
  if (!result.disposals.length) {
    dBody.innerHTML = `<tr><td colspan="9" class="hint">${dict.emptyDisposals}</td></tr>`;
  } else {
    dBody.innerHTML = result.disposals.map(d => `
      <tr>
        <td><strong>${d.asset}</strong></td>
        <td>${d.buyDate}</td>
        <td>${d.sellDate}</td>
        <td>${d.amount.toFixed(6)}</td>
        <td>${fmtEur(d.costBasis)}</td>
        <td>${fmtEur(d.proceeds)}</td>
        <td class="${d.gain >= 0 ? "num-pos" : "num-neg"}">${fmtEur(d.gain)}</td>
        <td>${d.holdingDays} d</td>
        <td><span class="pill ${d.taxFreeDE ? "pill-good" : "pill-warn"}">${d.taxFreeDE ? dict.sigTaxFree : (lang === "de" ? "Steuerpflichtig" : "Taxable")}</span></td>
      </tr>
    `).join("");
  }

  // Price inputs for open assets
  const uniqueAssets = [...new Set(result.openLots.map(l => l.asset))];
  const pWrap = $("priceInputs");
  pWrap.innerHTML = uniqueAssets.map(asset => {
    const val = prices[asset] ?? result.openLots.find(l => l.asset === asset)?.unitCost ?? 0;
    return `<label class="price-chip"><span>${asset} (€):</span><input type="number" step="any" data-price-asset="${asset}" value="${Number(val).toFixed(2)}" /></label>`;
  }).join("");

  for (const inp of pWrap.querySelectorAll("input[data-price-asset]")) {
    inp.addEventListener("change", (e) => {
      const a = e.target.getAttribute("data-price-asset");
      prices[a] = Number(e.target.value) || 0;
      render();
    });
  }

  const harvest = analyzeHarvesting(result.openLots, prices, new Date().toISOString().slice(0, 10));
  const hBody = $("harvestBody");
  if (!harvest.length) {
    hBody.innerHTML = `<tr><td colspan="7" class="hint">${dict.emptyHarvest}</td></tr>`;
  } else {
    const signalBadge = (s) => {
      if (s === "TAX_FREE_DE") return `<span class="pill pill-good">${dict.sigTaxFree}</span>`;
      if (s === "HARVEST_LOSS") return `<span class="pill pill-bad">${dict.sigHarvest}</span>`;
      if (s === "WAIT_FOR_1Y") return `<span class="pill pill-warn">${dict.sigWait}</span>`;
      return `<span class="pill pill-neutral">${dict.sigHold}</span>`;
    };
    hBody.innerHTML = harvest.map(h => `
      <tr>
        <td><strong>${h.asset}</strong></td>
        <td>${h.buyDate}</td>
        <td>${h.remaining.toFixed(6)}</td>
        <td>${fmtEur(h.unitCost)}</td>
        <td class="${h.unrealizedGain >= 0 ? "num-pos" : "num-neg"}">${fmtEur(h.unrealizedGain)}</td>
        <td>${h.daysToTaxFree === 0 ? "0 ✓" : h.daysToTaxFree + " d"}</td>
        <td>${signalBadge(h.signal)}</td>
      </tr>
    `).join("");
  }

  // Wire CSV export with latest disposals
  $("exportCsvBtn").onclick = () => {
    const csv = exportDisposalsCsv(result.disposals);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `chainfifo-report-${taxYear || "all"}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };
}

// Event listeners
$("langToggle").addEventListener("click", () => {
  lang = lang === "de" ? "en" : "de";
  applyI18n();
  render();
});

$("methodSelect").addEventListener("change", render);
$("countrySelect").addEventListener("change", render);
$("yearSelect").addEventListener("change", render);

$("loadDemoBtn").addEventListener("click", () => {
  trades = [...DEMO_TRADES];
  prices = { ...DEFAULT_PRICES };
  render();
});

$("clearAllBtn").addEventListener("click", () => {
  trades = [];
  render();
});

$("printBtn").addEventListener("click", () => window.print());

$("csvInput").addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const text = await file.text();
  const res = parseCsvTradesWithMeta(text);
  const statusEl = $("importStatus");
  if (res.trades.length > 0) {
    trades = res.trades;
    if (statusEl) {
      statusEl.hidden = false;
      statusEl.className = "import-status ok";
      statusEl.textContent = lang === "de"
        ? `✅ Format erkannt: ${res.label} · ${res.trades.length} Trades importiert${res.skippedRows ? ` (${res.skippedRows} Zeilen übersprungen)` : ""}`
        : `✅ Detected format: ${res.label} · ${res.trades.length} trades imported${res.skippedRows ? ` (${res.skippedRows} rows skipped)` : ""}`;
    }
    render();
  } else if (statusEl) {
    statusEl.hidden = false;
    statusEl.className = "import-status err";
    statusEl.textContent = lang === "de"
      ? `⚠️ Keine gültigen Trades gefunden (erkanntes Format: ${res.label}). Prüfe den Börsen-CSV-Guide.`
      : `⚠️ No valid trades found (detected: ${res.label}). Check the Exchange CSV Guide.`;
  }
  e.target.value = "";
});

$("tradeForm").addEventListener("submit", (e) => {
  e.preventDefault();
  trades.push({
    date: $("fDate").value,
    type: $("fType").value,
    asset: $("fAsset").value.trim().toUpperCase(),
    amount: Number($("fAmount").value),
    price: Number($("fPrice").value),
    fee: Number($("fFee").value) || 0,
  });
  $("fAsset").value = "";
  $("fAmount").value = "";
  $("fPrice").value = "";
  $("fFee").value = "0";
  render();
});

for (const btn of document.querySelectorAll(".copy-btn")) {
  btn.addEventListener("click", async () => {
    const val = btn.getAttribute("data-copy");
    try {
      await navigator.clipboard.writeText(val);
      const old = btn.textContent;
      btn.textContent = I18N[lang].copied;
      setTimeout(() => { btn.textContent = I18N[lang].copyAddr; }, 1600);
    } catch {
      prompt("Copy address:", val);
    }
  });
}

applyI18n();
render();
