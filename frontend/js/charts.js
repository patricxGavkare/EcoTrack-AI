/**
 * Chart.js Visualizations Controller
 * Fulfills Slide 2 & 6: Interactive Dashboard & Graphs using Chart.js
 * Visual breakdown of emissions over time and future prediction curves.
 */

const CarbonCharts = {
  categoryDonut: null,
  trendChart: null,
  predictionChart: null,
  historyStackedChart: null,
  historyRankChart: null,
  lastHistory: null,
  lastTimeRange: 7,
  lastHistoryMode: 'stacked',
  lastPredictionData: null,

  // Apple System Color Tokens
  colors: {
    transport: '#34c759',    // Apple Green
    electricity: '#ff9f0a',  // Apple Orange
    food: '#0071e3',         // Apple Blue
    water: '#5ac8fa',        // Apple Teal
    waste: '#af52de',        // Apple Purple
    shopping: '#ff2d55',     // Apple Pink
    gas: '#ff3b30',          // Apple Red
    targetLine: '#34c759',
    nationalLine: '#ff9f0a',
    textPrimary: '#1d1d1f',
    textMuted: '#6e6e73',
    gridLines: 'rgba(0, 0, 0, 0.06)'
  },

  getThemeTokens() {
    const isLight = document.documentElement.getAttribute('data-theme') !== 'dark';
    return {
      isLight,
      textPrimary: isLight ? '#1d1d1f' : '#f5f5f7',
      textMuted: isLight ? '#6e6e73' : '#86868b',
      gridLines: isLight ? 'rgba(0, 0, 0, 0.06)' : 'rgba(255, 255, 255, 0.08)',
      donutBorder: isLight ? '#ffffff' : '#161617',
      tooltipBg: isLight ? 'rgba(255, 255, 255, 0.96)' : 'rgba(29, 29, 31, 0.96)',
      tooltipTitle: isLight ? '#1d1d1f' : '#f5f5f7',
      tooltipBody: isLight ? '#424245' : '#a1a1a6',
      tooltipBorder: isLight ? 'rgba(0, 0, 0, 0.1)' : 'rgba(255, 255, 255, 0.14)'
    };
  },

  refreshTheme() {
    if (this.lastHistory) {
      this.renderCategoryDonut(this.lastHistory);
      this.renderTrendChart(this.lastHistory, this.lastTimeRange || 7);
      this.renderHistoryStackedChart(this.lastHistory, this.lastHistoryMode || 'stacked');
      this.renderHistoryRankChart(this.lastHistory);
    }
    if (this.lastPredictionData) {
      this.renderPredictionChart(this.lastPredictionData);
    }
  },

  /**
   * Initialize all Chart.js instances
   */
  init(history, predictionData) {
    this.lastHistory = history;
    this.lastPredictionData = predictionData;
    this.renderCategoryDonut(history);
    this.renderTrendChart(history);
    this.renderPredictionChart(predictionData);
    this.renderHistoryStackedChart(history, this.lastHistoryMode || 'stacked');
    this.renderHistoryRankChart(history);
  },

  /**
   * 1. Donut Chart: 7-Category Breakdown
   */
  renderCategoryDonut(history) {
    this.lastHistory = history;
    const ctx = document.getElementById('categoryDonutCanvas');
    if (!ctx) return;
    const t = this.getThemeTokens();

    // Aggregate category totals from recent history (last 7 days)
    const recent7 = history.slice(-7);
    const totals = {
      transport: 0,
      electricity: 0,
      food: 0,
      water: 0,
      waste: 0,
      shopping: 0,
      gas: 0
    };

    recent7.forEach(day => {
      Object.keys(totals).forEach(cat => {
        totals[cat] += (day[cat] || 0);
      });
    });

    const labels = [
      'Transportation',
      'Electricity',
      'Food & Diet',
      'Water Usage',
      'Waste Mgmt',
      'Shopping',
      'Cooking / Gas'
    ];

    const dataValues = [
      parseFloat(totals.transport.toFixed(1)),
      parseFloat(totals.electricity.toFixed(1)),
      parseFloat(totals.food.toFixed(1)),
      parseFloat(totals.water.toFixed(1)),
      parseFloat(Math.max(0, totals.waste).toFixed(1)),
      parseFloat(totals.shopping.toFixed(1)),
      parseFloat(totals.gas.toFixed(1))
    ];

    const bgColors = [
      this.colors.transport,
      this.colors.electricity,
      this.colors.food,
      this.colors.water,
      this.colors.waste,
      this.colors.shopping,
      this.colors.gas
    ];

    if (this.categoryDonut) {
      this.categoryDonut.destroy();
    }

    this.categoryDonut = new Chart(ctx, {
      type: 'doughnut',
      data: {
        labels: labels,
        datasets: [{
          data: dataValues,
          backgroundColor: bgColors,
          borderColor: t.donutBorder,
          borderWidth: 3,
          hoverOffset: 10
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            position: 'right',
            labels: {
              color: t.textPrimary,
              usePointStyle: true,
              pointStyle: 'circle',
              font: {
                family: "'SF Pro Text', -apple-system, BlinkMacSystemFont, 'Inter', sans-serif",
                size: 12,
                weight: '500'
              },
              boxWidth: 10,
              padding: 14
            }
          },
          tooltip: {
            backgroundColor: t.tooltipBg,
            titleColor: t.tooltipTitle,
            bodyColor: t.tooltipBody,
            borderColor: t.tooltipBorder,
            borderWidth: 1,
            padding: 12,
            cornerRadius: 10,
            callbacks: {
              label: function(context) {
                const total = context.dataset.data.reduce((a, b) => a + b, 0);
                const val = context.parsed;
                const pct = total > 0 ? ((val / total) * 100).toFixed(1) : 0;
                return ` ${context.label}: ${val} kg CO₂e (${pct}%)`;
              }
            }
          }
        },
        cutout: '72%'
      }
    });
  },

  /**
   * 2. Weekly & Monthly Emission Trend (Bar + Baseline Reference lines)
   */
  renderTrendChart(history, timeRange = 7) {
    this.lastHistory = history;
    this.lastTimeRange = timeRange;
    const ctx = document.getElementById('trendChartCanvas');
    if (!ctx) return;
    const t = this.getThemeTokens();

    const slice = history.slice(-timeRange);
    const labels = slice.map(d => {
      const parts = d.date.split('-');
      return `${parts[1]}/${parts[2]}`;
    });

    const values = slice.map(d => d.total);
    const targetValues = slice.map(() => MockData.benchmarks.globalParisTarget);
    const nationalValues = slice.map(() => MockData.benchmarks.nationalAverage);

    // Dynamic bar colors based on intensity
    const barColors = values.map(val => {
      if (val <= MockData.benchmarks.globalParisTarget) return 'rgba(16, 185, 129, 0.85)'; // Emerald
      if (val <= MockData.benchmarks.nationalAverage) return 'rgba(245, 158, 11, 0.85)';   // Amber
      return 'rgba(239, 68, 68, 0.85)';                                                  // Red
    });

    if (this.trendChart) {
      this.trendChart.destroy();
    }

    this.trendChart = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: labels,
        datasets: [
          {
            label: 'Daily Footprint (kg CO₂e)',
            data: values,
            backgroundColor: barColors,
            borderRadius: 8,
            borderSkipped: false,
            barPercentage: 0.62,
            order: 2
          },
          {
            type: 'line',
            label: `Paris 1.5°C Limit (${MockData.benchmarks.globalParisTarget} kg)`,
            data: targetValues,
            borderColor: this.colors.targetLine,
            borderWidth: 2,
            borderDash: [5, 5],
            pointRadius: 0,
            fill: false,
            order: 1
          },
          {
            type: 'line',
            label: `National Average (${MockData.benchmarks.nationalAverage} kg)`,
            data: nationalValues,
            borderColor: this.colors.nationalLine,
            borderWidth: 1.5,
            borderDash: [3, 3],
            pointRadius: 0,
            fill: false,
            order: 1
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          x: {
            grid: { color: t.gridLines, drawBorder: false },
            ticks: { color: t.textMuted, font: { family: "'SF Pro Text', -apple-system, BlinkMacSystemFont, 'Inter', sans-serif", size: 11 } }
          },
          y: {
            grid: { color: t.gridLines, drawBorder: false },
            ticks: {
              color: t.textMuted,
              font: { family: "'SF Pro Text', -apple-system, BlinkMacSystemFont, 'Inter', sans-serif", size: 11 },
              callback: val => `${val} kg`
            },
            suggestedMax: 14
          }
        },
        plugins: {
          legend: {
            position: 'top',
            labels: {
              color: t.textPrimary,
              usePointStyle: true,
              boxWidth: 10,
              font: { family: "'SF Pro Text', -apple-system, BlinkMacSystemFont, 'Inter', sans-serif", size: 11.5, weight: '500' }
            }
          },
          tooltip: {
            backgroundColor: t.tooltipBg,
            titleColor: t.tooltipTitle,
            bodyColor: t.tooltipBody,
            borderColor: t.tooltipBorder,
            borderWidth: 1,
            padding: 12,
            cornerRadius: 10,
            callbacks: {
              label: ctx => ` ${ctx.dataset.label}: ${ctx.parsed.y} kg CO₂e`
            }
          }
        }
      }
    });
  },

  /**
   * 3. ML Future Prediction Chart (Slide 2, 4, 7)
   * Shows Baseline Business-As-Usual vs AI-Optimized trajectory
   */
  renderPredictionChart(predData) {
    this.lastPredictionData = predData;
    const ctx = document.getElementById('predictionChartCanvas');
    if (!ctx) return;
    const t = this.getThemeTokens();

    if (this.predictionChart) {
      this.predictionChart.destroy();
    }

    const canvasCtx = ctx.getContext('2d');
    const ecoGrad = canvasCtx ? canvasCtx.createLinearGradient(0, 0, 0, 260) : 'rgba(16, 185, 129, 0.22)';
    if (canvasCtx && typeof ecoGrad !== 'string') {
      ecoGrad.addColorStop(0, 'rgba(16, 185, 129, 0.34)');
      ecoGrad.addColorStop(1, 'rgba(16, 185, 129, 0.0)');
    }

    this.predictionChart = new Chart(ctx, {
      type: 'line',
      data: {
        labels: (predData && predData.forecastLabels) ? predData.forecastLabels : [],
        datasets: [
          {
            label: 'Projected (Current Habits)',
            data: (predData && predData.baselineForecast) ? predData.baselineForecast : [],
            borderColor: '#f59e0b',
            backgroundColor: 'rgba(245, 158, 11, 0.08)',
            borderWidth: 2,
            borderDash: [6, 4],
            pointBackgroundColor: '#f59e0b',
            pointRadius: 4,
            fill: true,
            tension: 0.35
          },
          {
            label: 'AI-Guided Forecast (With Habits Adopted)',
            data: (predData && predData.optimizedForecast) ? predData.optimizedForecast : [],
            borderColor: '#10b981',
            backgroundColor: ecoGrad,
            borderWidth: 3,
            pointBackgroundColor: '#10b981',
            pointHoverRadius: 6,
            pointRadius: 4,
            fill: true,
            tension: 0.35
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          x: {
            grid: { color: t.gridLines },
            ticks: { color: t.textMuted, font: { family: "'SF Pro Text', -apple-system, BlinkMacSystemFont, 'Inter', sans-serif", size: 11 } }
          },
          y: {
            grid: { color: t.gridLines },
            ticks: {
              color: t.textMuted,
              font: { family: "'SF Pro Text', -apple-system, BlinkMacSystemFont, 'Inter', sans-serif", size: 11 },
              callback: val => `${val} kg`
            },
            suggestedMin: 1.0,
            suggestedMax: 10.0
          }
        },
        plugins: {
          legend: {
            position: 'top',
            labels: {
              color: t.textPrimary,
              usePointStyle: true,
              boxWidth: 10,
              font: { family: "'SF Pro Text', -apple-system, BlinkMacSystemFont, 'Inter', sans-serif", size: 11.5, weight: '500' }
            }
          },
          tooltip: {
            backgroundColor: t.tooltipBg,
            titleColor: t.tooltipTitle,
            bodyColor: t.tooltipBody,
            borderColor: t.tooltipBorder,
            borderWidth: 1,
            padding: 12,
            cornerRadius: 10,
            callbacks: {
              label: ctx => ` ${ctx.dataset.label}: ${ctx.parsed.y} kg CO₂e/day`
            }
          }
        }
      }
    });
  },

  /**
   * Update future prediction chart in real time when user tweaks What-If sliders
   */
  updatePrediction(predData) {
    this.lastPredictionData = predData;
    if (!this.predictionChart) {
      this.renderPredictionChart(predData);
      return;
    }
    this.predictionChart.data.labels = (predData && predData.forecastLabels) ? predData.forecastLabels : [];
    this.predictionChart.data.datasets[0].data = (predData && predData.baselineForecast) ? predData.baselineForecast : [];
    this.predictionChart.data.datasets[1].data = (predData && predData.optimizedForecast) ? predData.optimizedForecast : [];
    this.predictionChart.update();
  },

  /**
   * 4. History Tab: 14-Day Stacked Category Analysis or Cumulative Curve
   */
  renderHistoryStackedChart(history, mode = 'stacked') {
    this.lastHistory = history;
    this.lastHistoryMode = mode;
    const ctx = document.getElementById('historyStackedCanvas');
    if (!ctx) return;
    const t = this.getThemeTokens();

    const slice = (history || []).slice(-14);
    const labels = slice.map(d => {
      const parts = (d.date || '').split('-');
      return parts.length === 3 ? `${parts[1]}/${parts[2]}` : d.date;
    });

    if (this.historyStackedChart) {
      this.historyStackedChart.destroy();
    }

    if (mode === 'cumulative') {
      let running = 0;
      const cumulativeVals = slice.map(d => {
        running += (d.total || 0);
        return parseFloat(running.toFixed(2));
      });
      const targetCumulative = slice.map((_, idx) => parseFloat(((idx + 1) * MockData.benchmarks.globalParisTarget).toFixed(2)));

      this.historyStackedChart = new Chart(ctx, {
        type: 'line',
        data: {
          labels,
          datasets: [
            {
              label: 'Cumulative Emissions (kg CO₂e)',
              data: cumulativeVals,
              borderColor: this.colors.food,
              backgroundColor: 'rgba(0, 113, 227, 0.14)',
              borderWidth: 3,
              pointRadius: 3.5,
              pointBackgroundColor: this.colors.food,
              fill: true,
              tension: 0.3
            },
            {
              label: 'Paris Cumulative Budget',
              data: targetCumulative,
              borderColor: this.colors.targetLine,
              borderWidth: 2,
              borderDash: [5, 5],
              pointRadius: 0,
              fill: false
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          scales: {
            x: { grid: { color: t.gridLines }, ticks: { color: t.textMuted, font: { size: 11 } } },
            y: {
              grid: { color: t.gridLines },
              ticks: { color: t.textMuted, font: { size: 11 }, callback: v => `${v} kg` }
            }
          },
          plugins: {
            legend: { position: 'top', labels: { color: t.textPrimary, usePointStyle: true, boxWidth: 10, font: { size: 12 } } },
            tooltip: {
              backgroundColor: t.tooltipBg,
              titleColor: t.tooltipTitle,
              bodyColor: t.tooltipBody,
              borderColor: t.tooltipBorder,
              borderWidth: 1,
              padding: 12,
              cornerRadius: 10,
              callbacks: { label: c => ` ${c.dataset.label}: ${c.parsed.y} kg CO₂e` }
            }
          }
        }
      });
      return;
    }

    const catDefs = [
      { key: 'transport', label: 'Transport', color: this.colors.transport },
      { key: 'electricity', label: 'Electricity', color: this.colors.electricity },
      { key: 'food', label: 'Food', color: this.colors.food },
      { key: 'gas', label: 'Gas', color: this.colors.gas },
      { key: 'water', label: 'Water', color: this.colors.water },
      { key: 'waste', label: 'Waste', color: this.colors.waste },
      { key: 'shopping', label: 'Shopping', color: this.colors.shopping }
    ];

    const datasets = catDefs.map(c => ({
      label: c.label,
      data: slice.map(d => parseFloat((d[c.key] || 0).toFixed(2))),
      backgroundColor: c.color,
      borderRadius: 4,
      barPercentage: 0.68
    }));

    this.historyStackedChart = new Chart(ctx, {
      type: 'bar',
      data: { labels, datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          x: { stacked: true, grid: { color: t.gridLines }, ticks: { color: t.textMuted, font: { size: 11 } } },
          y: {
            stacked: true,
            grid: { color: t.gridLines },
            ticks: { color: t.textMuted, font: { size: 11 }, callback: v => `${v} kg` }
          }
        },
        plugins: {
          legend: {
            position: 'top',
            labels: { color: t.textPrimary, usePointStyle: true, boxWidth: 9, padding: 10, font: { size: 11.5 } }
          },
          tooltip: {
            backgroundColor: t.tooltipBg,
            titleColor: t.tooltipTitle,
            bodyColor: t.tooltipBody,
            borderColor: t.tooltipBorder,
            borderWidth: 1,
            padding: 12,
            cornerRadius: 10,
            callbacks: { label: c => ` ${c.dataset.label}: ${c.parsed.y} kg CO₂e` }
          }
        }
      }
    });
  },

  /**
   * 5. History Tab: Horizontal Category Impact Ranking
   */
  renderHistoryRankChart(history) {
    this.lastHistory = history;
    const ctx = document.getElementById('historyCategoryRankCanvas');
    if (!ctx) return;
    const t = this.getThemeTokens();

    const slice = (history || []).slice(-14);
    const items = [
      { key: 'transport', label: 'Transportation', color: this.colors.transport, total: 0 },
      { key: 'electricity', label: 'Electricity', color: this.colors.electricity, total: 0 },
      { key: 'food', label: 'Food & Diet', color: this.colors.food, total: 0 },
      { key: 'gas', label: 'Cooking / Gas', color: this.colors.gas, total: 0 },
      { key: 'water', label: 'Water Usage', color: this.colors.water, total: 0 },
      { key: 'waste', label: 'Waste Mgmt', color: this.colors.waste, total: 0 },
      { key: 'shopping', label: 'Shopping', color: this.colors.shopping, total: 0 }
    ];

    slice.forEach(d => {
      items.forEach(it => { it.total += Math.max(0, d[it.key] || 0); });
    });

    items.sort((a, b) => b.total - a.total);
    const grandTotal = items.reduce((s, x) => s + x.total, 0);

    if (this.historyRankChart) {
      this.historyRankChart.destroy();
    }

    this.historyRankChart = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: items.map(i => i.label),
        datasets: [{
          label: '14-Day Total (kg CO₂e)',
          data: items.map(i => parseFloat(i.total.toFixed(1))),
          backgroundColor: items.map(i => i.color),
          borderRadius: 6,
          barThickness: 18
        }]
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          x: {
            grid: { color: t.gridLines },
            ticks: { color: t.textMuted, font: { size: 11 }, callback: v => `${v} kg` }
          },
          y: {
            grid: { display: false },
            ticks: { color: t.textPrimary, font: { size: 12, weight: '500' } }
          }
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: t.tooltipBg,
            titleColor: t.tooltipTitle,
            bodyColor: t.tooltipBody,
            borderColor: t.tooltipBorder,
            borderWidth: 1,
            padding: 12,
            cornerRadius: 10,
            callbacks: {
              label: c => {
                const val = c.parsed.x;
                const pct = grandTotal > 0 ? ((val / grandTotal) * 100).toFixed(1) : '0.0';
                return ` ${val} kg CO₂e (${pct}% of total)`;
              }
            }
          }
        }
      }
    });
  },

  /**
   * Resize all charts cleanly when tab views switch
   */
  resizeAll() {
    setTimeout(() => {
      if (this.categoryDonut) this.categoryDonut.resize();
      if (this.trendChart) this.trendChart.resize();
      if (this.predictionChart) this.predictionChart.resize();
      if (this.historyStackedChart) this.historyStackedChart.resize();
      if (this.historyRankChart) this.historyRankChart.resize();
    }, 50);
  }
};

window.CarbonCharts = CarbonCharts;
