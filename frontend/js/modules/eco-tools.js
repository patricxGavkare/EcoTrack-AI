/**
 * Eco Tools, Barcode LCA Lookup, Waste Guide & Transparency Module (eco-tools.js)
 * All constants, rates, and factor metadata are hydrated dynamically from /api/tools/config and /api/factors.
 */

import { AppState, DOM, formatLocalDate, formatLocalTime, toLocalISOString } from './state.js';
import { API } from './api.js';
import { Storage } from './storage.js';
import { showToast, refreshSummaryAndCharts } from './dashboard.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getToolsConfig() {
  return AppState.toolsConfig || {};
}

function getFactorsCatalog() {
  return AppState.factors || (window.CarbonCalc ? window.CarbonCalc.factors : {}) || {};
}

let activeBarcodeStream = null;
let barcodeScanTimer = null;

function stopBarcodeCamera() {
  if (barcodeScanTimer) {
    clearInterval(barcodeScanTimer);
    barcodeScanTimer = null;
  }
  if (activeBarcodeStream) {
    activeBarcodeStream.getTracks().forEach(t => t.stop());
    activeBarcodeStream = null;
  }
  const wrap = document.getElementById('barcodeCameraWrap');
  const btnStart = document.getElementById('btnStartBarcodeCam');
  const btnStop = document.getElementById('btnStopBarcodeCam');
  if (wrap) wrap.classList.add('hidden');
  if (btnStart) btnStart.classList.remove('hidden');
  if (btnStop) btnStop.classList.add('hidden');
}

export function loadOfflineToolsFallback() {
  if (AppState.toolsConfig && AppState.toolsConfig.calculators) return AppState.toolsConfig;
  AppState.toolsConfig = {
    metadata: { currency: 'INR', currencySymbol: '₹' },
    gamification: {
      xpPerLevel: 250,
      xpPerVirtualTree: 100,
      virtualGroveDisclaimer: 'Virtual trees track your personal EcoTrack XP milestones (1 tree per 100 pts). They do not represent physical tree planting or verified carbon offsets.',
      levels: [
        { level: 1, minXp: 0, title: 'Seedling Explorer' },
        { level: 2, minXp: 250, title: 'Earth Ally' },
        { level: 3, minXp: 500, title: 'Green Navigator' },
        { level: 4, minXp: 750, title: 'Climate Steward' },
        { level: 5, minXp: 1000, title: 'Forest Guardian' },
        { level: 6, minXp: 1500, title: 'Net-Zero Pioneer' }
      ]
    },
    dailyMissions: [
      { id: 'mission_active_commute', title: 'Move Under Your Own Power', description: 'Walk, cycle, or take metro/bus instead of a private petrol vehicle for one trip today.', category: 'transport', xp: 30, estimatedCo2eSavedKg: 1.6 },
      { id: 'mission_power_down', title: 'Standby & AC Power Down', description: 'Switch off unused appliances and cut 1.5 Ton AC runtime by at least 1 hour today.', category: 'electricity', xp: 20, estimatedCo2eSavedKg: 1.09 },
      { id: 'mission_plant_plate', title: 'Choose a Plant-Rich Plate', description: 'Make at least one main meal today vegetarian or plant-based instead of red/mixed meat.', category: 'food', xp: 25, estimatedCo2eSavedKg: 1.8 },
      { id: 'mission_zero_waste', title: 'Segregate & Skip Single-Use', description: 'Carry a reusable bottle/bag and separate dry recyclables or kitchen compostables today.', category: 'waste', xp: 20, estimatedCo2eSavedKg: 0.65 }
    ],
    calculators: {
      electricity: { gridFactorKgPerKwh: 0.727, defaultDailyKwh: 5.5, defaultTariffInrPerKwh: 7.5, daysPerMonth: 30 },
      solar: { specificYieldKwhPerKwpYear: 1450, panelLifecycleKgPerKwh: 0.041, gridFactorKgPerKwh: 0.727, defaultSystemKw: 3.0, defaultMonthlyUseKwh: 350, defaultTariffInrPerKwh: 8.0, benchmarkCostTier1PerKwInr: 50000, benchmarkCostTier1MaxKw: 2.0, benchmarkCostTier2PerKwInr: 45000, cfaSubsidy: { kw1: 30000, kw2: 60000, kw3PlusCap: 78000 } },
      rainwater: { roofTypes: [{ id: 'concrete', label: 'Reinforced Concrete (RCC) Roof', runoffCoeff: 0.80 }, { id: 'metal_gi', label: 'Metal / GI Sheet Roof', runoffCoeff: 0.85 }, { id: 'tiled', label: 'Clay / Concrete Tiled Roof', runoffCoeff: 0.75 }], firstFlushEfficiency: 0.90, cpheeoUrbanLpcd: 135, defaultRoofAreaSqm: 100, defaultAnnualRainfallMm: 800, defaultHouseholdMembers: 4 },
      water: { showerFlowLitersPerMin: 9.0, tapFlowLitersPerMin: 6.0, laundryLitersPerLoad: 60.0, otherDailyLitersPerPerson: 35.0, pumpingCo2eKgPerLiter: 0.0003, hotShowerEnergyKwhPer10Min: 1.2, gridFactorKgPerKwh: 0.727, defaultShowerMins: 8, defaultHouseholdMembers: 3, defaultTapMins: 6, defaultLaundryLoadsPerWeek: 4 },
      recycling: { materials: [{ id: 'paper_cardboard', label: 'Paper & Cardboard', avoidedKgCo2ePerKg: 1.0 }, { id: 'plastics_pet_hdpe', label: 'Plastics (PET / HDPE)', avoidedKgCo2ePerKg: 2.0 }, { id: 'glass', label: 'Glass Bottles & Jars', avoidedKgCo2ePerKg: 0.35 }, { id: 'aluminum_metal', label: 'Aluminum & Metal Cans', avoidedKgCo2ePerKg: 9.5 }, { id: 'mixed_dry', label: 'Mixed Dry Recyclables', avoidedKgCo2ePerKg: 1.1 }], weeksPerMonth: 4.33, defaultWeeklyKg: 3.0 },
      commuteCost: { defaultOneWayKm: 12, defaultMileageKmPerLiter: 16, defaultFuelPriceInrPerLiter: 104, defaultTransitFareInrPerTrip: 30, defaultWorkDaysPerMonth: 22 },
      travelPlanner: { defaultDistanceKm: 25, defaultPassengers: 1 }
    },
    wasteSortingGuide: [],
    sustainableSwaps: [],
    barcode: { apiBaseUrl: 'https://world.openfoodfacts.org/api/v2/product', sampleBarcodes: [{ code: '3017620422003', label: 'Nutella Hazelnut Spread' }, { code: '8901058851755', label: 'Maggi Noodles (India)' }] }
  };
  return AppState.toolsConfig;
}

export function initEcoTools() {
  const cfg = getToolsConfig();
  if (!cfg || !cfg.calculators) return;

  seedCalculatorDefaults(cfg);
  bindCalculatorEvents(cfg);
  recomputeAllCalculators(cfg);

  renderSampleBarcodes(cfg);
  bindBarcodeEvents(cfg);
  bindWastePhotoPreview();
  renderWasteSortingGuide(cfg);
  renderSustainableSwaps(cfg);
  renderFactorTransparency();
  setupEcoToolsSubNav();
}

function setupEcoToolsSubNav() {
  if (!DOM.ecoToolsSubNav) return;
  const panes = {
    calculators: DOM.ecoToolsCalculatorsPane,
    barcode: DOM.ecoToolsBarcodePane,
    transparency: DOM.ecoToolsTransparencyPane
  };

  DOM.ecoToolsSubNav.querySelectorAll('.eco-subtab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.subtab;
      if (!panes[target]) return;

      if (target !== 'barcode') stopBarcodeCamera();

      DOM.ecoToolsSubNav.querySelectorAll('.eco-subtab-btn').forEach(b => b.classList.toggle('active', b === btn));
      Object.entries(panes).forEach(([key, el]) => {
        if (el) el.classList.toggle('active', key === target);
      });
    });
  });
}

function setInputVal(id, val) {
  const el = document.getElementById(id);
  if (el && val != null) el.value = val;
}

function getNum(id, fallback = 0) {
  const el = document.getElementById(id);
  const v = el ? parseFloat(el.value) : NaN;
  return Number.isFinite(v) && v >= 0 ? v : fallback;
}

function seedCalculatorDefaults(cfg) {
  const calc = cfg.calculators || {};
  const el = calc.electricity || {};
  setInputVal('toolElecKwh', el.defaultDailyKwh ?? 5.5);
  setInputVal('toolElecTariff', el.defaultTariffInrPerKwh ?? 7.5);

  const sol = calc.solar || {};
  setInputVal('toolSolarKw', sol.defaultSystemKw ?? 3.0);
  setInputVal('toolSolarUseKwh', sol.defaultMonthlyUseKwh ?? 350);
  setInputVal('toolSolarTariff', sol.defaultTariffInrPerKwh ?? 8.0);
  setInputVal('toolSolarCostInr', '');

  const com = calc.commuteCost || {};
  setInputVal('toolCommuteKm', com.defaultOneWayKm ?? 12);
  setInputVal('toolCommuteMileage', com.defaultMileageKmPerLiter ?? 16);
  setInputVal('toolCommuteFuelPrice', com.defaultFuelPriceInrPerLiter ?? 104);
  setInputVal('toolCommuteTransitFare', com.defaultTransitFareInrPerTrip ?? 30);
  setInputVal('toolCommuteDays', com.defaultWorkDaysPerMonth ?? 22);

  const rwh = calc.rainwater || {};
  setInputVal('toolRainArea', rwh.defaultRoofAreaSqm ?? 100);
  setInputVal('toolRainMm', rwh.defaultAnnualRainfallMm ?? 800);
  setInputVal('toolRainMembers', rwh.defaultHouseholdMembers ?? 4);
  const roofSelect = document.getElementById('toolRainRoofType');
  if (roofSelect && Array.isArray(rwh.roofTypes)) {
    roofSelect.innerHTML = rwh.roofTypes.map(
      rt => `<option value="${rt.runoffCoeff}">${escapeHtml(rt.label)} (C = ${rt.runoffCoeff})</option>`
    ).join('');
  }

  const wat = calc.water || {};
  setInputVal('toolWaterShowerMins', wat.defaultShowerMins ?? 8);
  setInputVal('toolWaterMembers', wat.defaultHouseholdMembers ?? 3);
  setInputVal('toolWaterTapMins', wat.defaultTapMins ?? 6);
  setInputVal('toolWaterLaundry', wat.defaultLaundryLoadsPerWeek ?? 4);

  const rec = calc.recycling || {};
  setInputVal('toolRecycleKg', rec.defaultWeeklyKg ?? 3.0);
  const matSelect = document.getElementById('toolRecycleMaterial');
  if (matSelect && Array.isArray(rec.materials)) {
    matSelect.innerHTML = rec.materials.map(
      m => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.label)} (~${m.avoidedKgCo2ePerKg} kg/kg)</option>`
    ).join('');
  }

  const trav = calc.travelPlanner || {};
  setInputVal('toolTravelKm', trav.defaultDistanceKm ?? 25);
  setInputVal('toolTravelPeople', trav.defaultPassengers ?? 1);
}

function bindCalculatorEvents(cfg) {
  const inputIds = [
    'toolElecKwh', 'toolElecTariff',
    'toolSolarKw', 'toolSolarUseKwh', 'toolSolarTariff', 'toolSolarCostInr',
    'toolCommuteKm', 'toolCommuteMileage', 'toolCommuteFuelPrice', 'toolCommuteTransitFare', 'toolCommuteDays',
    'toolRainArea', 'toolRainRoofType', 'toolRainMm', 'toolRainMembers',
    'toolWaterShowerMins', 'toolWaterMembers', 'toolWaterTapMins', 'toolWaterLaundry', 'toolWaterHotToggle',
    'toolRecycleMaterial', 'toolRecycleKg',
    'toolTravelKm', 'toolTravelPeople'
  ];
  inputIds.forEach(id => {
    const el = document.getElementById(id);
    if (el && !el.dataset.boundEcoTool) {
      el.dataset.boundEcoTool = '1';
      el.addEventListener('input', () => recomputeAllCalculators(getToolsConfig()));
      el.addEventListener('change', () => recomputeAllCalculators(getToolsConfig()));
    }
  });
}

function recomputeAllCalculators(cfg) {
  const calc = cfg.calculators || {};
  const sym = (cfg.metadata && cfg.metadata.currencySymbol) || '₹';

  // 1. Electricity Bill & Carbon
  const elCfg = calc.electricity || {};
  const dailyKwh = getNum('toolElecKwh', elCfg.defaultDailyKwh || 5.5);
  const tariff = getNum('toolElecTariff', elCfg.defaultTariffInrPerKwh || 7.5);
  const daysMo = Number(elCfg.daysPerMonth) || 30;
  const gridFactor = Number(elCfg.gridFactorKgPerKwh) || 0.727;
  const monthlyKwh = dailyKwh * daysMo;
  const monthlyBill = monthlyKwh * tariff;
  const monthlyElecCo2 = monthlyKwh * gridFactor;
  setText('outElecBill', `${sym}${Math.round(monthlyBill).toLocaleString('en-IN')}`);
  setText('outElecCo2', `${monthlyElecCo2.toFixed(1)} kg CO₂e/mo`);
  setText('outElecKwhMo', `${monthlyKwh.toFixed(0)} kWh/mo · Factor ${gridFactor} (CEA v20.0)`);
  AppState.ecoToolSnapshots['Electricity (30d)'] = `${monthlyKwh.toFixed(0)} kWh, ${sym}${Math.round(monthlyBill)}, ${monthlyElecCo2.toFixed(1)} kg CO2e`;

  // 2. Rooftop Solar Savings & Payback (MNRE PM Surya Ghar)
  const solCfg = calc.solar || {};
  const kw = getNum('toolSolarKw', solCfg.defaultSystemKw || 3);
  const monthlyUse = getNum('toolSolarUseKwh', solCfg.defaultMonthlyUseKwh || 350);
  const solTariff = getNum('toolSolarTariff', solCfg.defaultTariffInrPerKwh || 8);
  const customCostInput = document.getElementById('toolSolarCostInr');
  const customCost = customCostInput && customCostInput.value.trim() !== '' ? parseFloat(customCostInput.value) : NaN;

  const tier1Kw = Math.min(kw, Number(solCfg.benchmarkCostTier1MaxKw) || 2);
  const tier2Kw = Math.max(0, kw - tier1Kw);
  const mnreBenchmarkCost = (tier1Kw * (Number(solCfg.benchmarkCostTier1PerKwInr) || 50000))
    + (tier2Kw * (Number(solCfg.benchmarkCostTier2PerKwInr) || 45000));
  const grossCost = Number.isFinite(customCost) && customCost > 0 ? customCost : mnreBenchmarkCost;

  const cfa = solCfg.cfaSubsidy || {};
  let subsidy = 0;
  if (kw >= 3) subsidy = Number(cfa.kw3PlusCap) || 78000;
  else if (kw >= 2) subsidy = Number(cfa.kw2) || 60000;
  else if (kw >= 1) subsidy = Number(cfa.kw1) || 30000;
  else subsidy = kw * (Number(cfa.kw1) || 30000);
  const netCost = Math.max(0, grossCost - subsidy);

  const annualGenKwh = kw * (Number(solCfg.specificYieldKwhPerKwpYear) || 1450);
  const monthlyGenKwh = annualGenKwh / 12;
  const monthlySavingsInr = Math.min(monthlyGenKwh, Math.max(monthlyGenKwh, monthlyUse)) * solTariff;
  const effectiveMonthlyBillSave = monthlyGenKwh * solTariff;
  const paybackYears = effectiveMonthlyBillSave > 0 ? netCost / (effectiveMonthlyBillSave * 12) : 0;
  const netAvoidedFactor = Math.max(0, (Number(solCfg.gridFactorKgPerKwh) || 0.727) - (Number(solCfg.panelLifecycleKgPerKwh) || 0.041));
  const annualAvoidedCo2 = annualGenKwh * netAvoidedFactor;
  const coveragePct = monthlyUse > 0 ? Math.min(100, Math.round((monthlyGenKwh / monthlyUse) * 100)) : 100;

  setText('outSolarMonthlyGen', `${Math.round(monthlyGenKwh)} kWh/mo (${coveragePct}% of use)`);
  setText('outSolarSavingsInr', `${sym}${Math.round(effectiveMonthlyBillSave).toLocaleString('en-IN')}/mo`);
  setText('outSolarPayback', `${paybackYears.toFixed(1)} yrs`);
  setText('outSolarCo2', `${Math.round(annualAvoidedCo2).toLocaleString('en-IN')} kg CO₂e/yr avoided`);
  setText('outSolarSubsidyNote', `Net cost ${sym}${Math.round(netCost).toLocaleString('en-IN')} after ${sym}${Math.round(subsidy).toLocaleString('en-IN')} MNRE CFA subsidy`);
  AppState.ecoToolSnapshots['Rooftop Solar'] = `${kw} kW, ~${Math.round(monthlyGenKwh)} kWh/mo, ${sym}${Math.round(effectiveMonthlyBillSave)}/mo saved, ${paybackYears.toFixed(1)} yr payback`;

  // 3. Commute Cost & Carbon Comparator
  const comCfg = calc.commuteCost || {};
  const oneWayKm = getNum('toolCommuteKm', comCfg.defaultOneWayKm || 12);
  const mileage = Math.max(1, getNum('toolCommuteMileage', comCfg.defaultMileageKmPerLiter || 16));
  const fuelPrice = getNum('toolCommuteFuelPrice', comCfg.defaultFuelPriceInrPerLiter || 104);
  const transitFare = getNum('toolCommuteTransitFare', comCfg.defaultTransitFareInrPerTrip || 30);
  const workDays = getNum('toolCommuteDays', comCfg.defaultWorkDaysPerMonth || 22);

  const monthlyKm = oneWayKm * 2 * workDays;
  const litersUsed = monthlyKm / mileage;
  const monthlyCarCost = litersUsed * fuelPrice;
  const monthlyTransitCost = transitFare * 2 * workDays;
  const monthlyMoneySaved = monthlyCarCost - monthlyTransitCost;

  const carFactorPerKm = (getFactorsCatalog().transport?.car_petrol?.factor) ?? 0.192;
  const busFactorPerKm = (getFactorsCatalog().transport?.bus_public?.factor) ?? 0.089;
  const carCo2 = monthlyKm * carFactorPerKm;
  const transitCo2 = monthlyKm * busFactorPerKm;
  const co2Saved = Math.max(0, carCo2 - transitCo2);

  setText('outCommuteCarCost', `${sym}${Math.round(monthlyCarCost).toLocaleString('en-IN')}/mo (${carCo2.toFixed(1)} kg CO₂e)`);
  setText('outCommuteTransitCost', `${sym}${Math.round(monthlyTransitCost).toLocaleString('en-IN')}/mo (${transitCo2.toFixed(1)} kg CO₂e)`);
  setText('outCommuteSavings', monthlyMoneySaved >= 0
    ? `Save ${sym}${Math.round(monthlyMoneySaved).toLocaleString('en-IN')}/mo & ${co2Saved.toFixed(1)} kg CO₂e`
    : `Transit costs ${sym}${Math.round(Math.abs(monthlyMoneySaved))}/mo extra, saves ${co2Saved.toFixed(1)} kg CO₂e`);
  AppState.ecoToolSnapshots['Commute Switch'] = `${monthlyKm.toFixed(0)} km/mo -> saves ${co2Saved.toFixed(1)} kg CO2e & ${sym}${Math.round(monthlyMoneySaved)}/mo`;

  // 4. Rainwater Harvesting Planner (CGWB + CPHEEO)
  const rainCfg = calc.rainwater || {};
  const roofArea = getNum('toolRainArea', rainCfg.defaultRoofAreaSqm || 100);
  const runoffCoeff = getNum('toolRainRoofType', 0.80);
  const rainfallMm = getNum('toolRainMm', rainCfg.defaultAnnualRainfallMm || 800);
  const members = Math.max(1, getNum('toolRainMembers', rainCfg.defaultHouseholdMembers || 4));
  const firstFlush = Number(rainCfg.firstFlushEfficiency) || 0.90;
  const lpcd = Number(rainCfg.cpheeoUrbanLpcd) || 135;

  // 1 mm rain over 1 m² = 1 litre
  const annualHarvestLiters = roofArea * rainfallMm * runoffCoeff * firstFlush;
  const dailyHouseholdDemandL = members * lpcd;
  const daysCovered = dailyHouseholdDemandL > 0 ? annualHarvestLiters / dailyHouseholdDemandL : 0;

  setText('outRainAnnualLiters', `${Math.round(annualHarvestLiters).toLocaleString('en-IN')} L/yr`);
  setText('outRainDaysCovered', `${daysCovered.toFixed(1)} days of household demand (${dailyHouseholdDemandL.toFixed(0)} L/day at ${lpcd} LPCD)`);
  AppState.ecoToolSnapshots['Rainwater Harvest'] = `${Math.round(annualHarvestLiters).toLocaleString('en-IN')} L/yr (${daysCovered.toFixed(1)} demand days)`;

  // 5. Daily Water & Heating Estimator
  const watCfg = calc.water || {};
  const showerMins = getNum('toolWaterShowerMins', watCfg.defaultShowerMins || 8);
  const watMembers = Math.max(1, getNum('toolWaterMembers', watCfg.defaultHouseholdMembers || 3));
  const tapMins = getNum('toolWaterTapMins', watCfg.defaultTapMins || 6);
  const laundryLoads = getNum('toolWaterLaundry', watCfg.defaultLaundryLoadsPerWeek || 4);
  const isHotShower = document.getElementById('toolWaterHotToggle')?.checked ?? true;

  const dailyShowerL = showerMins * (Number(watCfg.showerFlowLitersPerMin) || 9) * watMembers;
  const dailyTapL = tapMins * (Number(watCfg.tapFlowLitersPerMin) || 6) * watMembers;
  const dailyLaundryL = (laundryLoads * (Number(watCfg.laundryLitersPerLoad) || 60)) / 7;
  const dailyOtherL = (Number(watCfg.otherDailyLitersPerPerson) || 35) * watMembers;
  const totalDailyL = dailyShowerL + dailyTapL + dailyLaundryL + dailyOtherL;
  const totalMonthlyL = totalDailyL * 30;
  const pumpingCo2Mo = totalMonthlyL * (Number(watCfg.pumpingCo2eKgPerLiter) || 0.0003);
  const heatingKwhMo = isHotShower
    ? ((showerMins / 10) * (Number(watCfg.hotShowerEnergyKwhPer10Min) || 1.2) * watMembers * 30)
    : 0;
  const heatingCo2Mo = heatingKwhMo * (Number(watCfg.gridFactorKgPerKwh) || 0.727);

  setText('outWaterDailyL', `${Math.round(totalDailyL).toLocaleString('en-IN')} L/day`);
  setText('outWaterMonthlyL', `${Math.round(totalMonthlyL).toLocaleString('en-IN')} L/mo`);
  setText('outWaterCo2Mo', `${(pumpingCo2Mo + heatingCo2Mo).toFixed(1)} kg CO₂e/mo (${isHotShower ? 'with electric geyser' : 'cold/solar water'})`);
  AppState.ecoToolSnapshots['Water Estimator'] = `${Math.round(totalDailyL)} L/day, ${(pumpingCo2Mo + heatingCo2Mo).toFixed(1)} kg CO2e/mo`;

  // 6. Recycling Impact Estimator (EPA WARM + DEFRA)
  const recCfg = calc.recycling || {};
  const matId = document.getElementById('toolRecycleMaterial')?.value || 'mixed_dry';
  const matObj = (recCfg.materials || []).find(m => m.id === matId) || { avoidedKgCo2ePerKg: 1.1, label: 'Mixed Dry' };
  const weeklyKg = getNum('toolRecycleKg', recCfg.defaultWeeklyKg || 3);
  const monthlyDiverted = weeklyKg * (Number(recCfg.weeksPerMonth) || 4.33);
  const monthlyAvoided = monthlyDiverted * Number(matObj.avoidedKgCo2ePerKg || 1.1);

  setText('outRecycleDiverted', `${monthlyDiverted.toFixed(1)} kg/mo diverted`);
  setText('outRecycleAvoided', `~${monthlyAvoided.toFixed(1)} kg CO₂e/mo avoided`);
  setText('outRecycleSource', matObj.source || 'EPA WARM avoided emissions');
  AppState.ecoToolSnapshots['Recycling Impact'] = `${monthlyDiverted.toFixed(1)} kg/mo ${matObj.label} -> ~${monthlyAvoided.toFixed(1)} kg CO2e avoided`;

  // 7. Greener Travel Planner (Shared Occupancy)
  const distKm = getNum('toolTravelKm', 25);
  const passengers = Math.max(1, Math.min(6, getNum('toolTravelPeople', 1)));
  renderTravelComparison(distKm, passengers);

  // 8. Meal Impact Explorer
  renderMealExplorer();
}

function renderTravelComparison(distKm, passengers) {
  const container = document.getElementById('outTravelComparisonGrid');
  if (!container) return;
  const tFactors = getFactorsCatalog().transport || {};
  const modes = ['bicycle_walk', 'metro_train', 'bus_public', 'car_electric', 'bike_petrol', 'auto_rickshaw', 'car_diesel', 'car_petrol', 'flight_domestic'];

  const rows = modes
    .filter(k => tFactors[k])
    .map(k => {
      const f = tFactors[k];
      const isSharedVehicle = ['car_petrol', 'car_diesel', 'car_electric', 'auto_rickshaw', 'bike_petrol'].includes(k);
      const totalTrip = distKm * f.factor;
      const perPerson = isSharedVehicle ? totalTrip / passengers : totalTrip;
      return { key: k, label: f.label, perPerson, isSharedVehicle, verified: f.verified };
    })
    .sort((a, b) => a.perPerson - b.perPerson);

  const maxCo2 = Math.max(0.01, ...rows.map(r => r.perPerson));
  container.innerHTML = rows.map(r => {
    const pct = Math.round((r.perPerson / maxCo2) * 100);
    return `
      <div class="compare-bar-row">
        <div class="compare-bar-label">
          <span>${escapeHtml(r.label)}</span>
          ${r.isSharedVehicle && passengers > 1 ? `<span class="compare-shared-tag">÷${passengers}</span>` : ''}
        </div>
        <div class="compare-bar-track">
          <div class="compare-bar-fill ${r.perPerson === 0 ? 'zero' : ''}" style="width: ${Math.max(4, pct)}%"></div>
        </div>
        <div class="compare-bar-val tabular-num">${r.perPerson.toFixed(2)} kg</div>
      </div>
    `;
  }).join('');
}

function renderMealExplorer() {
  const container = document.getElementById('outMealExplorerGrid');
  if (!container) return;
  const fFactors = getFactorsCatalog().food || {};
  const keys = ['diet_vegan', 'diet_vegetarian', 'diet_pescatarian', 'diet_medium_meat', 'diet_heavy_meat'];
  const rows = keys.filter(k => fFactors[k]).map(k => fFactors[k]);
  const maxVal = Math.max(0.01, ...rows.map(r => r.factor));

  container.innerHTML = rows.map(r => {
    const pct = Math.round((r.factor / maxVal) * 100);
    return `
      <div class="compare-bar-row">
        <div class="compare-bar-label"><span>${escapeHtml(r.label.replace(' (Daily)', ''))}</span></div>
        <div class="compare-bar-track">
          <div class="compare-bar-fill" style="width: ${pct}%"></div>
        </div>
        <div class="compare-bar-val tabular-num">${Number(r.factor).toFixed(1)} kg/day</div>
      </div>
    `;
  }).join('');
}

// ===========================================================================
// Barcode Product Lookup (Open Food Facts API v2 + BarcodeDetector Camera)
// ===========================================================================
function renderSampleBarcodes(cfg) {
  const wrap = document.getElementById('barcodeSamplePills');
  if (!wrap) return;
  const samples = (cfg.barcode && Array.isArray(cfg.barcode.sampleBarcodes)) ? cfg.barcode.sampleBarcodes : [];
  wrap.innerHTML = samples.map(s => (
    `<button type="button" class="history-filter-pill barcode-sample-btn" data-code="${escapeHtml(s.code)}">${escapeHtml(s.label)}</button>`
  )).join('');

  wrap.querySelectorAll('.barcode-sample-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const input = document.getElementById('inputBarcodeCode');
      if (input) input.value = btn.dataset.code;
      performBarcodeLookup(btn.dataset.code);
    });
  });
}

function bindBarcodeEvents() {
  const form = document.getElementById('barcodeLookupForm');
  if (form && !form.dataset.boundBarcode) {
    form.dataset.boundBarcode = '1';
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const code = document.getElementById('inputBarcodeCode')?.value?.trim() || '';
      performBarcodeLookup(code);
    });
  }

  const btnStart = document.getElementById('btnStartBarcodeCam');
  const btnStop = document.getElementById('btnStopBarcodeCam');
  if (btnStart && !btnStart.dataset.boundCam) {
    btnStart.dataset.boundCam = '1';
    btnStart.addEventListener('click', startBarcodeCamera);
  }
  if (btnStop && !btnStop.dataset.boundCam) {
    btnStop.dataset.boundCam = '1';
    btnStop.addEventListener('click', stopBarcodeCamera);
  }
}

async function startBarcodeCamera() {
  const statusEl = document.getElementById('barcodeCamStatus');
  if (!('BarcodeDetector' in window)) {
    if (statusEl) statusEl.textContent = 'Live camera barcode scanning requires Chrome/Edge BarcodeDetector support. Enter an EAN/UPC barcode manually below.';
    showToast('Camera BarcodeDetector unsupported in this browser — use manual entry.');
    return;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    if (statusEl) statusEl.textContent = 'Camera access is unavailable in this context.';
    return;
  }

  try {
    activeBarcodeStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    const video = document.getElementById('barcodeVideoPreview');
    const wrap = document.getElementById('barcodeCameraWrap');
    const btnStart = document.getElementById('btnStartBarcodeCam');
    const btnStop = document.getElementById('btnStopBarcodeCam');

    if (video) {
      video.srcObject = activeBarcodeStream;
      await video.play();
    }
    wrap?.classList.remove('hidden');
    btnStart?.classList.add('hidden');
    btnStop?.classList.remove('hidden');
    if (statusEl) statusEl.textContent = 'Point camera at a product barcode (EAN-13 / UPC)...';

    const detector = new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'] });
    barcodeScanTimer = setInterval(async () => {
      if (!video || video.readyState < 2) return;
      try {
        const codes = await detector.detect(video);
        if (codes && codes.length > 0 && codes[0].rawValue) {
          const detected = codes[0].rawValue.trim();
          const input = document.getElementById('inputBarcodeCode');
          if (input) input.value = detected;
          stopBarcodeCamera();
          performBarcodeLookup(detected);
        }
      } catch (_) {
        // Ignore single-frame detection errors
      }
    }, 450);
  } catch (err) {
    if (statusEl) statusEl.textContent = `Camera permission denied or unavailable: ${err.message}`;
  }
}

async function fetchBarcodeDirectFallback(code) {
  const baseUrl = (getToolsConfig().barcode && getToolsConfig().barcode.apiBaseUrl) || 'https://world.openfoodfacts.org/api/v2/product';
  const res = await fetch(`${baseUrl}/${encodeURIComponent(code)}.json`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const payload = await res.json();
  if (!payload || payload.status !== 1 || !payload.product) {
    throw new Error('Product not found in Open Food Facts');
  }
  const p = payload.product;
  const agri = (p.ecoscore_data && p.ecoscore_data.agribalyse) || {};
  return {
    barcode: code,
    productName: p.product_name || p.generic_name || 'Unnamed Product',
    brands: p.brands || 'Unknown brand',
    quantity: p.quantity || '',
    imageUrl: p.image_front_small_url || p.image_url || null,
    ecoscoreGrade: String(p.ecoscore_grade || 'unknown').toLowerCase(),
    ecoscoreScore: p.ecoscore_score ?? null,
    nutriscoreGrade: String(p.nutriscore_grade || 'unknown').toLowerCase(),
    agribalyseCo2Total: agri.co2_total != null ? Number(Number(agri.co2_total).toFixed(3)) : null,
    agribalyseBreakdown: {
      agriculture: agri.co2_agriculture ?? null,
      transformation: agri.co2_transformation ?? null,
      packaging: agri.co2_packaging ?? null,
      transportation: agri.co2_transportation ?? null,
      distribution: agri.co2_distribution ?? null
    },
    packagingTags: (p.packaging_tags || []).map(t => t.replace('en:', '')).slice(0, 6),
    source: 'Open Food Facts API v2 (Direct)',
    sourceUrl: `https://world.openfoodfacts.org/product/${code}`
  };
}

async function performBarcodeLookup(code) {
  const resultBox = document.getElementById('barcodeResultCard');
  if (!resultBox) return;
  if (!/^\d{8,14}$/.test(code)) {
    resultBox.innerHTML = '<div class="barcode-error">Enter a valid 8 to 14 digit EAN/UPC numeric barcode.</div>';
    return;
  }

  resultBox.innerHTML = '<div class="barcode-loading">Querying Open Food Facts LCA database...</div>';

  try {
    let data;
    if (AppState.isOnline) {
      data = await API.lookupBarcode(code);
    } else {
      data = await fetchBarcodeDirectFallback(code);
    }
    renderBarcodeResult(resultBox, data);
  } catch (err) {
    resultBox.innerHTML = `<div class="barcode-error">${escapeHtml(err.message || 'Lookup failed')}</div>`;
  }
}

function renderBarcodeResult(container, data) {
  const grade = (data.ecoscoreGrade || 'unknown').toUpperCase();
  const nutri = (data.nutriscoreGrade || 'unknown').toUpperCase();
  const co2Total = data.agribalyseCo2Total != null
    ? `${Number(data.agribalyseCo2Total).toFixed(2)} kg CO₂e / kg`
    : 'Not reported in Agribalyse';

  const breakdown = data.agribalyseBreakdown || {};
  const stages = Object.entries(breakdown)
    .filter(([, v]) => v != null && Number(v) > 0)
    .map(([k, v]) => `<span class="barcode-stage-chip">${escapeHtml(k)}: ${Number(v).toFixed(2)} kg</span>`)
    .join('');

  const packaging = (data.packagingTags && data.packagingTags.length > 0)
    ? data.packagingTags.map(t => `<span class="barcode-pack-pill">${escapeHtml(t)}</span>`).join('')
    : '<span class="barcode-pack-pill">No packaging tags</span>';

  container.innerHTML = `
    <div class="barcode-product-card">
      <div class="barcode-product-head">
        ${data.imageUrl ? `<img class="barcode-thumb" src="${escapeHtml(data.imageUrl)}" alt="${escapeHtml(data.productName)}" referrerpolicy="no-referrer" onerror="this.style.display='none'">` : ''}
        <div class="barcode-product-meta">
          <div class="barcode-product-brand">${escapeHtml(data.brands)}${data.quantity ? ` · ${escapeHtml(data.quantity)}` : ''}</div>
          <h4 class="barcode-product-title">${escapeHtml(data.productName)}</h4>
          <div class="barcode-badges-row">
            <span class="ecoscore-badge grade-${escapeHtml(data.ecoscoreGrade)}">Eco-Score ${escapeHtml(grade)}${data.ecoscoreScore != null ? ` (${data.ecoscoreScore}/100)` : ''}</span>
            <span class="nutri-badge">Nutri-Score ${escapeHtml(nutri)}</span>
          </div>
        </div>
      </div>
      <div class="barcode-lca-box">
        <div class="barcode-lca-row">
          <span>Agribalyse Lifecycle Footprint</span>
          <strong class="tabular-num">${escapeHtml(co2Total)}</strong>
        </div>
        ${stages ? `<div class="barcode-stages-wrap">${stages}</div>` : ''}
      </div>
      <div class="barcode-pack-row">
        <span class="barcode-pack-lbl">Packaging:</span>
        ${packaging}
      </div>
      <div class="barcode-actions-row">
        <a href="${escapeHtml(data.sourceUrl)}" target="_blank" rel="noopener noreferrer" class="btn-secondary">Open Food Facts ↗</a>
        <button type="button" class="btn-primary" id="btnLogBarcodeItem">Log as Packaged Item (+1.1 kg)</button>
      </div>
    </div>
  `;

  document.getElementById('btnLogBarcodeItem')?.addEventListener('click', async () => {
    const userId = AppState.userProfile.id || 1;
    const now = new Date();
    const payload = {
      userId,
      category: 'shopping',
      subType: 'packaged_goods',
      amount: 1,
      loggedAt: toLocalISOString(now),
      period: 'daily'
    };
    if (AppState.isOnline) {
      try {
        await API.saveActivity(payload);
        await refreshSummaryAndCharts();
        showToast(`Logged "${data.productName}" to SQLite ledger (+10 pts).`);
        return;
      } catch (err) {
        console.warn('Could not log barcode item to backend:', err);
      }
    }
    const factor = getFactorsCatalog().shopping?.packaged_goods?.factor ?? 1.1;
    const acts = AppState.activities || [];
    acts.unshift({
      id: Date.now(),
      category: 'shopping',
      subType: 'packaged_goods',
      activityName: `${data.productName} (Barcode)`,
      amount: 1,
      unit: 'items',
      co2e: factor,
      date: formatLocalDate(now),
      time: formatLocalTime(now),
      loggedAt: payload.loggedAt,
      pendingSync: true
    });
    AppState.activities = acts;
    Storage.set('ecotrack_activities', acts);
    showToast(`Saved "${data.productName}" locally (pending sync).`);
  });
}

// ===========================================================================
// Waste Photo Preview + Waste Sorting Guide + Sustainable Swaps
// ===========================================================================
function bindWastePhotoPreview() {
  const input = document.getElementById('inputWastePhoto');
  const preview = document.getElementById('wastePhotoPreview');
  const placeholder = document.getElementById('wastePhotoPlaceholder');
  if (!input || input.dataset.boundPhoto) return;
  input.dataset.boundPhoto = '1';

  input.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file || !preview) return;
    const url = URL.createObjectURL(file);
    preview.src = url;
    preview.classList.remove('hidden');
    if (placeholder) placeholder.classList.add('hidden');
  });
}

function renderWasteSortingGuide(cfg) {
  const grid = document.getElementById('wasteSortingGuideGrid');
  if (!grid) return;
  const items = Array.isArray(cfg.wasteSortingGuide) ? cfg.wasteSortingGuide : [];
  grid.innerHTML = items.map(w => `
    <div class="guide-card">
      <div class="guide-stream-pill">${escapeHtml(w.stream)}</div>
      <h4 class="guide-card-title">${escapeHtml(w.item)}</h4>
      <p class="guide-card-action">${escapeHtml(w.action)}</p>
      <p class="guide-card-note">${escapeHtml(w.avoidNote)}</p>
    </div>
  `).join('');
}

function renderSustainableSwaps(cfg) {
  const grid = document.getElementById('sustainableSwapsGrid');
  if (!grid) return;
  const swaps = Array.isArray(cfg.sustainableSwaps) ? cfg.sustainableSwaps : [];
  grid.innerHTML = swaps.map(s => `
    <div class="swap-card">
      <div class="swap-from">Instead of: <span>${escapeHtml(s.item)}</span></div>
      <h4 class="swap-to">${escapeHtml(s.swap)}</h4>
      <p class="swap-impact">${escapeHtml(s.impact)}</p>
      <div class="swap-cost-note">${escapeHtml(s.costNote)}</div>
    </div>
  `).join('');
}

export function renderFactorTransparency() {
  const tbody = document.getElementById('factorTransparencyBody');
  if (!tbody) return;
  const cats = getFactorsCatalog();
  const rows = [];

  Object.entries(cats).forEach(([catKey, items]) => {
    Object.values(items || {}).forEach(item => {
      const badge = item.verified
        ? `<span class="trend-badge positive">Verified · ${escapeHtml(item.source || 'Cited')}</span>`
        : `<span class="trend-badge">Project Estimate</span>`;
      rows.push(`
        <tr>
          <td class="nowrap-cell" style="text-transform: capitalize; font-weight: 500;">${escapeHtml(catKey)}</td>
          <td>${escapeHtml(item.label)}</td>
          <td class="tabular-num nowrap-cell">${Number(item.factor).toFixed(4).replace(/\.?0+$/, '')} kg / ${escapeHtml(item.unit)}</td>
          <td class="nowrap-cell">${badge}</td>
          <td style="color: var(--text-muted); font-size: 0.78rem;">${escapeHtml(item.note || '')}</td>
        </tr>
      `);
    });
  });

  tbody.innerHTML = rows.join('');
}

function setText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}
