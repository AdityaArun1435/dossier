// Strategy lab: a plain, transparent P&L sensitivity model. Every assumption is visible and editable.

export const BASE = {
  revenue: 500,      // annual revenue, ₹ crore
  usdShare: 30,      // % of revenue billed in foreign currency
  margin: 18,        // EBITDA margin %
  people: 45,        // % of costs that are salaries
  imported: 15,      // % of costs paid in foreign currency
  energy: 8,         // % of costs that move with oil (fuel, power, freight)
  variable: 40,      // % of costs that scale with volume
  debt: 150,         // borrowings, ₹ crore
  floating: 60       // % of borrowings on floating rates
};

export const PRESETS = [
  { id: "fed", name: "Fed hikes 50 bp, rupee to 95", s: { fx: 2.7, oil: 0, bp: 25, demand: -2, wage: 0 } },
  { id: "oil", name: "Brent above $110", s: { fx: 1.5, oil: 22, bp: 0, demand: -3, wage: 0 } },
  { id: "inr", name: "Rupee weakens to 100", s: { fx: 8, oil: 0, bp: 25, demand: 0, wage: 1 } },
  { id: "slow", name: "Demand falls 10%", s: { fx: 0, oil: -10, bp: -25, demand: -10, wage: 0 } },
  { id: "wage", name: "Wage inflation +12%", s: { fx: 0, oil: 0, bp: 0, demand: 0, wage: 12 } }
];

// s: fx = % rupee weakening, oil = % oil change, bp = policy rate change, demand = % volume change, wage = extra wage %.
export function run(b, s) {
  const R = +b.revenue, m = b.margin / 100, C = R * (1 - m);
  const cPeople = C * b.people / 100, cImp = C * b.imported / 100, cEnergy = C * b.energy / 100;
  const cOther = Math.max(C - cPeople - cImp - cEnergy, 0);
  const vol = 1 + s.demand / 100, fx = 1 + s.fx / 100;
  const revNew = R * vol * ((1 - b.usdShare / 100) + (b.usdShare / 100) * fx);
  const varShare = b.variable / 100;
  const scale = x => x * (1 - varShare) + x * varShare * vol;
  const costNew = scale(cPeople) * (1 + s.wage / 100) + scale(cImp) * fx + scale(cEnergy) * (1 + s.oil / 100) + scale(cOther);
  const ebitda = R - C, ebitdaNew = revNew - costNew;
  const interest = b.debt * (b.floating / 100) * (s.bp / 10000);
  const lines = [
    ["Revenue", revNew - R],
    ["Salaries", -(scale(cPeople) * (1 + s.wage / 100) - cPeople)],
    ["Imported costs", -(scale(cImp) * fx - cImp)],
    ["Energy & freight", -(scale(cEnergy) * (1 + s.oil / 100) - cEnergy)],
    ["Other costs", -(scale(cOther) - cOther)],
    ["Interest", -interest]
  ];
  return {
    revenue: R, revNew, ebitda, ebitdaNew, margin: m * 100, marginNew: revNew ? (ebitdaNew / revNew) * 100 : 0,
    interest, profitChange: ebitdaNew - ebitda - interest, lines
  };
}
