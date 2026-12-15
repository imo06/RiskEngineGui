/*
 * VARIABLES — the only file you need to edit to add economic inputs.
 *
 * To add a variable: copy one of the blocks below, paste it at the end of the
 * `variables` list (keep the comma between blocks), change the fields and
 * reload the page. No other file needs to change.
 *
 * Kinds
 * -----
 * "series"    one value per time step                  (GDP, CPI, HPI)
 * "curve"     one value per tenor per time step        (yield curve)
 *             tenors are interpolated
 * "set"       one value per label per time step        (GDP by region)
 *             labels are discrete: never interpolated
 * "curveset"  a curve for each label                   (hazard rate by rating)
 *             tenors are interpolated, labels are not
 *
 * Fields
 * ------
 * id          Short unique key: lowercase letters, digits, underscore.            (required)
 *             Used in the JSON output and in saved scenarios. Do not rename it
 *             once people have saved scenarios.
 * label       Name shown in the dropdown.                                          (required)
 * kind        One of the four kinds above.                                         (required)
 * unit        Text shown under the dropdown, e.g. "Index, 2020 = 100".             (required)
 * labels      set and curveset only. e.g. ["Ontario", "Quebec"].                   (required for those)
 * tenors      curve and curveset only. e.g. ["3M", "1Y", "10Y"]. M = months, Y = years.
 * history     Optional starting values for the history steps. Shape by kind:
 *               series:    [v1, v2, v3, v4]
 *               curve:     [[t1, t2, ...], ...]            4 rows, one number per tenor
 *               set:       [[l1, l2, ...], ...]            4 rows, one number per label
 *               curveset:  [[[t1, t2, ...], ...per label], ...per step]
 *             Leave it out and the cells start empty (the page flags them until filled).
 * decimals    Optional. Decimal places shown for resulting levels.
 *             Default: series 1, curve 2, set 1, curveset 3.
 * absUnit     Optional. How an "Absolute" shock is applied.
 *               "units":  level + x
 *               "bps":    level + x / 100   (for rates quoted in %)
 *             Default: curve and curveset "bps", series and set "units".
 * modes       Optional. Input modes to offer: any of "values", "rel", "abs". Default: all.
 * defaultMode Optional. Mode selected on load. Default: first allowed mode.
 * group       Optional. Variables with the same group are grouped in the dropdown.
 *
 * Page-level settings
 * -------------------
 * historySteps / futureSteps   Number of time steps. Keep in sync with the engine schemas.
 *                              Changing them makes old browser-saved scenarios incompatible
 *                              (the page tells the user and ignores them).
 * storageKey                   Name used for saving in the browser. Change it if you host two
 *                              different versions of this page on the same web address.
 */
window.RISK_INPUT_CONFIG = {
  title: "Scenario inputs",
  historySteps: 4,
  futureSteps: 12,
  storageKey: "default",

  variables: [
    {
      id: "gdp",
      label: "GDP",
      group: "Macro",
      kind: "series",
      unit: "Index, 2020 = 100 · quarterly",
      history: [100, 101.2, 102.1, 103.0]
    },
    {
      id: "cpi",
      label: "CPI",
      group: "Macro",
      kind: "series",
      unit: "Index, 2015 = 100 · quarterly",
      history: [128.4, 129.1, 129.9, 130.5],
      defaultMode: "rel"
    },
    {
      id: "hpi",
      label: "HPI",
      group: "Macro",
      kind: "series",
      unit: "Index, 2010 = 100 · quarterly",
      history: [182.0, 184.5, 187.3, 189.9]
    },
    {
      id: "gdp_region",
      label: "GDP by region",
      group: "Macro",
      kind: "set",
      unit: "Index, 2020 = 100 · quarterly",
      labels: ["Ontario", "Quebec", "BC", "Alberta"],
      history: [
        [98.5, 97.0, 100.9, 103.5],
        [99.0, 97.5, 101.4, 104.0],
        [99.5, 98.0, 101.9, 104.6],
        [100.0, 98.5, 102.4, 105.1]
      ]
    },
    {
      id: "goc",
      label: "GoC curve",
      group: "Rates",
      kind: "curve",
      unit: "Zero rates, % · quarterly",
      tenors: ["3M", "6M", "1Y", "2Y", "5Y", "10Y", "30Y"],
      history: [
        [2.45, 2.55, 2.75, 3.05, 3.30, 3.55, 3.75],
        [2.50, 2.60, 2.80, 3.10, 3.35, 3.60, 3.80],
        [2.55, 2.65, 2.85, 3.15, 3.40, 3.65, 3.85],
        [2.60, 2.70, 2.90, 3.20, 3.45, 3.70, 3.90]
      ]
    },
    {
      id: "hazard",
      label: "Hazard rate by rating",
      group: "Credit",
      kind: "curveset",
      unit: "Hazard rate, % · quarterly",
      labels: ["AAA", "AA", "A", "BBB"],
      tenors: ["1Y", "3Y", "5Y", "10Y"],
      // history[step][label][tenor]
      history: [
        [[0.020, 0.030, 0.035, 0.040], [0.050, 0.070, 0.080, 0.090], [0.100, 0.140, 0.160, 0.180], [0.250, 0.320, 0.350, 0.380]],
        [[0.020, 0.030, 0.035, 0.040], [0.050, 0.070, 0.080, 0.090], [0.100, 0.140, 0.160, 0.180], [0.250, 0.320, 0.350, 0.380]],
        [[0.020, 0.030, 0.035, 0.040], [0.050, 0.070, 0.080, 0.090], [0.100, 0.140, 0.160, 0.180], [0.250, 0.320, 0.350, 0.380]],
        [[0.020, 0.030, 0.035, 0.040], [0.050, 0.070, 0.080, 0.090], [0.100, 0.140, 0.160, 0.180], [0.250, 0.320, 0.350, 0.380]]
      ]
    }
  ]
};
