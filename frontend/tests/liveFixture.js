export const data = {
  settings: { sources: ["Facebook", "Reddit", "Expat", "Public"], budget: 5 },
  cfg: { daily: 7, enabled: true },
  regions: ["Istanbul", "Esenyurt", "Koza Mahallesi"],
  markets: ["Turkey", "Germany"],
};
export const plan = {
  daily: 7,
  balance: 28,
  monthly: 5000000000,
  budget: 500000000,
  screening: 20,
  advanced: 5,
  queries: [
    {
      key: "query1",
      domains: ["facebook.com"],
      params: {
        q: 'site:facebook.com/groups/ "satılık daire arıyorum" "Esenyurt"',
        hl: "tr",
        gl: "tr",
        tbs: "qdr:w2",
      },
    },
  ],
};
export const initial = {
  live: null,
  runs: [],
  queries: [
    {
      _id: "t",
      language: "tr",
      enabled: true,
      source: "Facebook",
      phrases: ["satılık daire arıyorum"],
    },
  ],
  items: [
    {
      _id: "b".repeat(64),
      source: "Facebook",
      title: "Request for a flat",
      description: "I am looking to buy an apartment in Esenyurt.",
      url: "https://facebook.com/groups/test/posts/123",
      status: "Pending",
      score: 85,
      classification: "DIRECT_BUYER",
      qualified: true,
      canAdvance: true,
      matchCount: 2,
      confirmed: 1,
      cost: 3345000,
      analysis: {
        city: "Istanbul",
        district: "Esenyurt",
        confidence: 92,
        reason: "Explicit purchase request",
        budgetMax: 200000,
        currency: "USD",
      },
      screening: {
        language: "en",
        translationFa: "دنبال خرید آپارتمان هستم",
        translationTr: "Satın almak için daire arıyorum.",
      },
    },
  ],
  stats: [
    {
      dim: "Query",
      name: plan.queries[0].params.q,
      potential: 1,
      verified: 0,
      unique: 1,
      ads: 0,
      duplicates: 0,
      crm: 0,
      hot: 1,
      investors: 0,
      cost: 3345000,
      found: 1,
      searches: 1,
    },
  ],
};
