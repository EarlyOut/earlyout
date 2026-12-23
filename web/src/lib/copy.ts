// Copy deck: every site heading, lede and call to action, and every app
// screen title and description. Pages import from here so the owner reviews
// one file. Rule: no em or en dashes in any string below.

/// The parts of the discount, in plain words, in the contract's order.
export const TERM_LABELS = ["Base rate", "Pool usage", "Waiting time", "Fund risk", "Price age"] as const;
/// Earlyout's own sale fee, shown as its own line next to the other terms.
export const FEE_LABEL = "Earlyout fee";

export const COPY = {
  terms: {
    base: { label: TERM_LABELS[0], say: "A small fixed part of the discount. It goes to the cash pool." },
    fee: { label: FEE_LABEL, say: "Our fee: 0.5% of what your claim is worth, paid to Earlyout." },
    util: { label: TERM_LABELS[1], say: "Goes up when the cash pool is busy, and with the size of your sale." },
    time: { label: TERM_LABELS[2], say: "The longer until your fund pays, the bigger this part." },
    credit: { label: TERM_LABELS[3], say: "In case the fund pays late or short. It grows with the wait." },
    stale: { label: TERM_LABELS[4], say: "A little for each day since the fund last updated its price." },
    total: "Total discount",
    value: "Worth at fund price",
    why: "Why this price?",
  },
  verdicts: {
    BUY: "We can buy this now. You get paid the moment you confirm.",
    REFUSE: "We can't take this amount right now. Nothing is sent.",
    HALT: "Paused for safety. Nobody can sell this fund until it clears.",
  },
  strip: {
    text: "Testnet preview. Test USDC only. Fund tokens are stand-ins.",
    link: "Learn more",
  },

  nav: {
    holders: "Holders",
    liquidity: "Liquidity",
    platforms: "Platforms",
    docs: "Docs",
    security: "Security",
    company: "Company",
    openApp: "Open app",
    openMenu: "Open menu",
    closeMenu: "Close menu",
    testnet: "Testnet notice",
    appearance: "Appearance",
  },

  footer: {
    columns: {
      product: "Product",
      audiences: "Audiences",
      company: "Company",
      build: "Build",
    },
    legal: "Not investment advice. Earlyout runs on Arc testnet with test USDC and stand-in fund tokens.",
    affiliation: "Not affiliated with Apollo, Securitize, Circle or Chainlink.",
  },

  home: {
    meta: {
      title: "Your redemption, paid today.",
      description:
        "Waiting for your fund to pay out? Earlyout pays you today, in USDC, at a clear discount to the fund's price.",
    },
    hero: {
      kicker: "Liquidity for scheduled-redemption funds",
      title: "Your redemption,",
      titleItalic: "paid today.",
      lede: "Your fund pays next quarter. Earlyout pays you now, in USDC, at a price you can check.",
      pill: "Settling on Arc in USDC",
      builtOn: "Built on",
      doorsLabel: "I am",
      doors: {
        holder: { label: "I hold a fund", cta: "Get a quote", href: "/sell" },
        lp: { label: "I provide USDC", cta: "Open the vault", href: "/vault" },
        platform: { label: "I run a platform", cta: "Read the API", href: "/platforms" },
      },
      secondary: "How a sale works",
      sheet: {
        holderHeader: "Quote · ACRED · 1 unit",
        receive: "You receive today",
        perUnitCaption: "A live price for one unit of ACRED.",
        lpHeader: "Vault · USDC",
        platformCaption: "Live answer for 0.001 ACRED. Amounts are whole numbers in the smallest unit, marked with n.",
      },
    },
    problem: {
      kicker: "The problem",
      title: "Your money is in the fund. You can't get it out yet.",
      lede:
        "Many funds pay investors back on a schedule, and limit how much can leave each time. If you need cash before then, you wait.",
      points: [
        { title: "Paid once a quarter", body: "Funds like ACRED only pay investors back a few times a year." },
        { title: "Nowhere else to sell", body: "You can't sell these fund tokens on an exchange. Only approved wallets can hold them." },
        { title: "Sometimes it takes longer", body: "When too many people ask at once, the fund pays only part and the rest waits another quarter." },
      ],
      gateCaption: "Each quarter only a small slice of the fund can be paid out. Everyone else waits for the next one.",
    },
    flow: {
      kicker: "How a sale works",
      title: "You sign once. USDC arrives in the same transaction.",
      lede: "You hand Earlyout your place in the fund's payout line. Earlyout pays you now and waits for the fund instead of you.",
      steps: [
        { title: "See the price", body: "The fund's own price, minus a few parts you can read before you sign." },
        { title: "Sign once", body: "USDC arrives in the same transaction. No waiting, no second step." },
        { title: "The vault waits", body: "On payout day the fund pays the vault, and liquidity providers earn the discount." },
      ],
    },
    pricing: {
      kicker: "Pricing",
      title: "One clear discount. No haggling.",
      lede: "The fund's own price, minus a few named parts. The longer the wait, the bigger the discount.",
      exampleTitle: "Selling ACRED 90 days before it pays",
      exampleNote: "You keep about 95% of the fund price. Move the slider: a short wait costs very little.",
      keep: "You keep of the fund price",
      daysLabel: "Days until the fund pays",
      sliderLabel: "Days to payout",
    },
    funds: {
      kicker: "Funds",
      title: "Funds you can sell today.",
      lede:
        "Prices come straight from each fund's official price feed. Earlyout buys from funds that make you wait.",
      buyable: "Buys your redemption",
      alsoPriced: "Also priced",
      alsoPricedNote: "These funds already pay within a day, so you don't need us. Shown for comparison.",
      feedLink: "Chainlink feed",
    },
    controls: {
      kicker: "Controls",
      title: "Every price comes with a clear yes or no.",
      lede: "BUY means you can sell now. REFUSE means not this amount, and tells you why. HALT means selling is paused to keep everyone safe.",
      rows: [
        { verdict: "BUY", body: "You can sell now.", note: "Fresh price, healthy fund, room in the pool." },
        { verdict: "REFUSE", body: "Not this amount, and the reason is written out.", note: "Fund limit reached, pool short of cash, or payout already due." },
        { verdict: "HALT", body: "Selling is paused for everyone.", note: "Price out of date, fund reports a problem, or fund marked down." },
      ],
    },
    oracle: {
      kicker: "Where the price comes from",
      title: "Chainlink sets the price. Arc settles it.",
      lede: "Our ops wallet reads the fund's NAV from Chainlink and the issuer's status, and writes both to Arc in one report. Every sale is a public Arc transaction anyone can check.",
    },
    audiences: {
      kicker: "Who it is for",
      title: "One market, three ways in.",
      holders: { title: "Holders", body: "Sell a pending redemption for USDC today, at a price you can check.", cta: "For holders" },
      liquidity: { title: "Liquidity providers", body: "Deposit USDC. The vault buys claims at a discount and collects when the fund pays.", cta: "For liquidity" },
      platforms: { title: "Platforms", body: "Offer your clients an exit between windows, through our API, on your allowlist.", cta: "For platforms" },
    },
    closing: {
      title: "Stop waiting for the window.",
      lede: "One transaction, with the price explained before you sign.",
      cta: "Get a quote",
    },
  },

  holders: {
    meta: {
      title: "Sell a tokenized fund redemption early",
      description: "Waiting weeks for a tokenized fund to pay you out? See how to sell the pending redemption for USDC today, what it costs and why. Live on Arc testnet.",
    },
    kicker: "For holders",
    title: "Sell the wait, keep the value.",
    lede: "Get cash today for a fund payout you are still waiting on. You see the price, the discount and the answer before you confirm.",
    flow: { title: "Three steps, one confirmation.", lede: "Pick your fund, enter an amount, confirm. The cash arrives straight away." },
    anatomy: {
      title: "What makes up the price.",
      lede: "The fund's price, minus a few small parts. All shown before you confirm.",
    },
    verdicts: {
      title: "Three answers, always with a reason.",
      buy: "You can sell. The USDC reaches your wallet the moment you confirm.",
      refuse: "Not this amount right now, usually because the pool is full for that fund. Try a smaller amount or come back later.",
      halt: "Selling is paused, for example if the fund's price is out of date or the fund reports a problem. It reopens once that clears.",
    },
    after: {
      title: "What happens after you sell.",
      now: { title: "Now", body: "USDC lands in your wallet. Your sale is written to the public book." },
      waiting: { title: "Until payout", body: "Earlyout waits for the fund. You have nothing to do." },
      payout: { title: "On payout day", body: "The fund pays Earlyout, not you. If it pays late or in parts, that is our wait." },
    },
    cta: "Get a quote",
    closing: { title: "See what your payout is worth today.", lede: "Pick your fund and an amount. Nothing is sent until you confirm." },
  },

  liquidity: {
    meta: {
      title: "Earn from early fund redemptions",
      description: "Add USDC to the pool that buys pending fund redemptions at a discount. See how the pool earns, what can go wrong and how to take money out.",
    },
    kicker: "For liquidity providers",
    title: "Earn a return on every early exit.",
    lede: "Put USDC in the pool. It buys fund payouts at a discount and collects when each fund pays.",
    buys: {
      title: "What your USDC buys.",
      lede: "Payouts that fund investors are waiting for, bought at a discount, with a limit per fund.",
      points: [
        "Payouts from ACRED, JAAA and USCC, each worth more at the fund price than the pool paid for it.",
        "Bought only while the pool has spare cash and the fund is under its limit.",
        "Held until the fund pays. If it pays in parts, the pool keeps the rest and waits for the next date.",
      ],
    },
    earns: {
      title: "Where your return comes from.",
      lede: "A payout 90 days away is bought at about 4% off the fund price. If the fund pays in full and on time, that difference is your return.",
      fees: "Earlyout keeps 10% of each claim's gain when the fund pays out or the claim is sold on. Your share price only ever counts the other 90%. The 0.5% sale fee is paid by the seller, not by the pool.",
    },
    risks: {
      title: "What can go wrong, and what happens then.",
      issuer: { title: "A fund reports a problem", body: "Selling that fund stops straight away." },
      parts: { title: "A fund pays only part", body: "The rest waits for the next payout date. New purchases from that fund get cheaper for the pool, its limit is halved, and what the pool holds is marked down for the longer wait." },
      late: { title: "A fund pays late", body: "Three days after a missed payout, anyone can mark the claim down to what the pool paid for it. A month later it can be marked down again, to what we would expect back. If the money arrives, it goes to the pool." },
      impairment: { title: "If a fund can't pay in full", body: "Its payouts are marked down to what is expected back, and everyone in the pool shares the loss at once, fairly." },
      withdrawals: { title: "Taking money out", body: "You can withdraw cash the pool is not using. New deposits pause while a fund the pool holds pays late or in parts. Withdrawals pause only between a fund reporting failure and its claims being marked down." },
      early: { title: "These rules are new", body: "The rates, limits and markdowns are test values. They have not been through a real gate or an audit." },
    },
    live: { title: "The pool right now." },
    cta: "Open the vault",
    closing: { title: "Put your USDC to work.", lede: "Add USDC to the pool, earn from every early exit, take it out when you like." },
  },

  platforms: {
    meta: {
      title: "Early fund redemptions for your platform",
      description: "Give your users an early way out of tokenized funds. Quote and sell pending redemptions for USDC with a simple API and open-source contracts.",
    },
    kicker: "For platforms and distributors",
    title: "Give your clients an exit between windows.",
    lede: "Fund tokens move only between wallets you approve. You keep the eligibility rules. Earlyout brings the liquidity.",
    points: [
      { title: "No change to redemption terms", body: "The fund still redeems on its schedule. Earlyout buys the pending payout, so the gate stays in place." },
      { title: "Your allowlist, enforced on chain", body: "Fund tokens and claim tokens check the allowlist on every transfer." },
      { title: "A book you can audit", body: "Every open claim, its price and its Arc transaction are on chain, readable without our server." },
      { title: "Prices your clients can follow", body: "Each quote names its terms. Same formula for every holder, no negotiation." },
    ],
    api: { title: "The API at a glance.", lede: "Quote, sell and read the book from your own product.", link: "See the API screen" },
    docsLink: "Read the docs",
    contact: { title: "Listing a fund takes one registry call.", lede: "Tell us the fund, its settlement delay and window, and its NAV feed. We agree the cap and credit term with you.", cta: "Request access" },
  },

  docs: {
    meta: {
      title: "Docs: contracts and quote API",
      description: "Contract addresses, the quote API and working code for selling and buying pending fund redemptions with Earlyout on Arc testnet.",
    },
    kicker: "Docs",
    title: "Contracts, APIs and the open claims book.",
    lede: "Everything runs on Arc testnet, chain 5042002. USDC has 6 decimals.",
    contracts: { title: "Contracts", lede: "Deployed from Arc Studio and owned by the ops wallet." },
    api: { title: "HTTP API", lede: "Served by the app. Request and response for each endpoint." },
    oracle: { title: "Oracle reports", lede: "The one report format NavOracle accepts, written by our ops wallet." },
    proofs: { title: "Check it yourself", lede: "Each link opens the contract, transaction, log or project behind a claim on this site." },
    terminal: { title: "Price a sale from the terminal.", lede: "The same quote, straight from the Vault contract." },
    run: { title: "Run it yourself." },
    glossary: { title: "Glossary" },
  },

  security: {
    meta: {
      title: "Security and risks",
      description: "What protects the Earlyout pool, who can change what, and what is not covered. The contracts are on testnet and have not been audited.",
    },
    kicker: "Security",
    title: "Reviewed, tested, and plain about what is left.",
    lede: "The contracts went through Arc Studio's security review and Slither before deployment. This is testnet software and it has not been audited.",
    review: { title: "All six findings fixed: five medium and one high.", note: "180 Foundry tests pass. The full report is in projectDocs/studio in the repository. Payouts in parts, late claims and the new pricing were added later and had our own review, not Arc Studio's." },
    open: {
      title: "Settlement gains go to the LPs who funded them.",
      body: "Each claim the vault holds gains value a little every day, from the day it is bought to its payout date. Money deposited just before a settlement and withdrawn just after gets no share of that gain. What is left at settlement is any move in NAV since the vault bought the claim, and new deposits pause while a fund the vault holds pays in parts or late.",
    },
    trust: { title: "What you are trusting today." },
    report: { title: "Found something? Tell us.", lede: "Open an issue in the repository. Never post private keys or seed phrases.", cta: "Report an issue" },
  },

  company: {
    meta: {
      title: "About Earlyout: who we are and why",
      description: "Earlyout pays holders of tokenized funds today, not on the fund's payout date. Who we are and why we built it.",
    },
    kicker: "Company",
    title: "We sell the wait.",
    lede: "Tokenized funds settle on chain in seconds, yet their investors still wait a quarter to get out. We are building the market that closes that gap.",
    story: {
      title: "Where we started.",
      body: "Earlyout began at ETHGlobal Mumbai in November 2026, where it won Arc's prize for the best onchain finance app. We are now building it into a company.",
    },
    mission: {
      title: "Make scheduled redemptions liquid without bending the fund's rules.",
      body: "Gated funds exist for good reasons. We leave the gate where it is and put a market in front of it: a vault that pays now and does the waiting, at a price anyone can check.",
    },
    team: {
      title: "Team",
      members: [
        { name: "Satyam Sharma", role: "Co-founder" },
        { name: "Shreyas Thakur", role: "Co-founder" },
        { name: "Carol Franco De la Quintana", role: "Co-founder" },
      ],
      linkedin: "Follow Earlyout on LinkedIn",
    },
    open: { title: "Everything is in the open.", github: "GitHub", studio: "Arc Studio project" },
  },

  legal: {
    meta: {
      title: "Testnet notice",
      description: "Earlyout runs on Arc testnet with test USDC and stand-in fund tokens. Nothing here is real money, an offer or investment advice.",
    },
    kicker: "Testnet notice",
    title: "Read this before you click anything.",
    points: [
      { title: "Testnet only", body: "Every contract runs on Arc testnet and holds test USDC with no monetary value. Nothing here is a live financial product." },
      { title: "Not investment advice", body: "Nothing on this site is an offer to buy or sell a security, or advice about any fund." },
      { title: "Stand-ins", body: "The fund tokens, the issuer's redemption desk and the issuer status API are stand-ins. Fund names refer to real funds as examples; their NAV comes from Chainlink's public feeds." },
      { title: "No affiliation", body: "Earlyout is not affiliated with, endorsed by or sponsored by Apollo, Securitize, Circle or Chainlink." },
      { title: "Open source", body: "The code is MIT licensed and provided as is, without warranty of any kind." },
      { title: "Data", body: "Wallet addresses you connect are read from public chains. Sales are public Arc transactions. We do not collect personal data." },
    ],
    realTitle: "What is real, and what stands in.",
    real: [
      { part: "ACRED NAV", status: "Real", note: "Chainlink feed on Ethereum mainnet" },
      { part: "USDC and every Earlyout contract", status: "Real", note: "Arc testnet" },
      { part: "NAV reports on Arc", status: "Real", note: "Written by our ops wallet from the Chainlink feed" },
      { part: "Open claims book", status: "Real", note: "Read live from the Vault on Arc" },
      { part: "Fund tokens", status: "Stand-in", note: "Real ones only move between issuer-approved wallets" },
      { part: "Issuer redemption desk", status: "Stand-in", note: "Same reason" },
      { part: "Issuer status API", status: "Stand-in", note: "In production, the issuer's attestation" },
    ],
  },

  app: {
    groups: { holders: "Holders", liquidity: "Liquidity", market: "Market", platforms: "Platforms" },
    network: { live: "Arc testnet", mock: "Demo data" },
    operator: "Operator",
    welcome: {
      sell: { title: "Connect a wallet to sell.", body: "You can look around first. Prices update live, and nothing is sent until you confirm." },
      vault: { title: "Connect a wallet to add USDC.", body: "See the pool first. Your money only moves when you confirm in your wallet." },
      buy: { title: "Connect a wallet to buy.", body: "Look through the claims first. Nothing is sent until you confirm in your wallet." },
    },
    sell: {
      meta: {
        title: "Sell a pending fund redemption for USDC",
        description: "Pick a tokenized fund, enter an amount and see exactly what you get before you confirm. One transaction, paid in USDC on Arc testnet.",
      },
      title: "Sell a redemption",
      description: "Pick a fund, enter an amount, and see exactly what you get before you confirm.",
      ticket: "Your sale",
      receive: "You receive now",
      minimum: "Minimum received",
      payout: "Payout date",
      capacity: "Capacity left",
      settlementNote: "Settles in the same transaction.",
      daily: "Daily-liquidity funds",
      dailyNote: "These redeem daily, so selling early saves no time. Shown for comparison.",
      overHolding: "That is more than you hold.",
      receipt: { title: "Sold", received: "USDC received", done: "Done" },
    },
    sales: {
      title: "My sales",
      description: "Every redemption you have sold, and when the fund is due to pay.",
      waiting: "Waiting for payout",
      due: "Payout date passed",
      empty: "No sales yet.",
      emptyCta: "Sell a redemption",
      disconnected: "Connect a wallet to see your sales.",
    },
    vault: {
      meta: {
        title: "USDC vault for early fund redemptions",
        description: "Add test USDC to the pool that buys pending fund redemptions. See its size, share price and spare cash, and take your money out from the same page.",
      },
      title: "Vault",
      description: "Add USDC to the pool, earn from every early exit, take it out when you like.",
      worth: "Your shares are worth",
      withdrawable: "Withdrawable now",
      toEarn: "Still to be earned",
      slowFund: (symbol: string) => `Deposits are paused because ${symbol} is paying late or in parts. You can still take money out.`,
    },
    positions: {
      title: "Positions",
      description: "The payouts the pool has bought, what they cost and what they are worth at the fund price.",
      expected: "Expected at settlement",
      deployed: "Capital deployed",
      profit: "Expected profit",
      note: "Expected figures assume each fund pays in full, before the 10% performance fee.",
      empty: "The vault holds no claims right now.",
    },
    book: {
      title: "Open claims",
      description: "Every payout sold to Earlyout that is still waiting to be paid. Public, so anyone can check it.",
      empty: "No open claims.",
      buyLink: "Buy a claim",
      rest: "Unpaid rest",
    },
    buy: {
      meta: {
        title: "Buy fund redemption claims at a discount",
        description: "Buy a waiting fund payout from the pool, below today's fund price, and collect when the fund pays. See the price, payout date and return first.",
      },
      title: "Buy a claim",
      description: "Buy a waiting payout yourself and collect when the fund pays.",
      ticket: "Buy",
      yours: "Your claims",
      redeem: "Redeem",
      empty: "Nothing to buy right now.",
      yoursEmpty: "You hold no claims yet. Buy one above and it shows here until payout day.",
      choose: "1. Choose a claim",
      whole: "You buy the whole claim. The price already takes off the discount for the time left, and from payout day you collect what the fund pays. If it pays only part, you keep a claim on the rest for the next date.",
      price: "You pay now",
      worth: "Worth at today's fund price",
      gain: "Return if paid in full",
      partsFund: "This fund is paying redemptions in parts, so your money comes back over several dates. The yearly figure uses the average wait.",
      pausedFund: "This fund has stopped paying redemptions for now. You could wait a long time, and we can't say how long.",
      pays: "Payout day",
      bought: "Bought. The claim is in your wallet.",
      redeemNote: "Redeem opens on payout day, once the fund has paid.",
      partPaid: (paid: string, units: string) => `The fund paid part: ${paid} is in your wallet. The other ${units} units are now a claim on its next payout date.`,
    },
    status: {
      title: "Oracle and risk",
      description: "Is each fund's price up to date, and is anything paused? All in one place.",
      demo: "Demo controls",
      demoNote: "Testnet only. These send real testnet transactions from the ops wallet.",
    },
    api: {
      meta: {
        title: "API for quoting and selling fund redemptions",
        description: "Add early fund redemptions to your own product. Quote a price, sell a redemption and read every open claim, with working examples.",
      },
      title: "API and keys",
      description: "Quote, sell and read the book from your own product.",
      requestAccess: "Request access",
      keysNote: "Keys are issued by hand while we are on testnet. Ask and we will set you up.",
      endpoints: "Endpoints",
      endpointsNote: "Reads are open on testnet. Selling is a transaction the holder signs in their own wallet, so the API never holds funds.",
      example: "Example: a live quote",
      exampleNote: "The same 0.001 ACRED quote the home page shows, read from the Vault just now. Amounts are whole numbers with an n on the end: USDC has 6 decimals, fund tokens have 18.",
      fields: "What the fields mean",
      fieldNotes: [
        ["verdict", "BUY, REFUSE or HALT. Only a BUY can be sold."],
        ["reason", "Why the answer is REFUSE or HALT, in plain words. Empty on a BUY."],
        ["baseBps", "Base rate, in basis points (100 bps is 1%)."],
        ["utilBps", "Pool usage: rises as more of the pool is in use."],
        ["timeBps", "Waiting time: grows with the days until the fund pays."],
        ["creditBps", "Fund risk: in case the fund pays late or short. Grows with the wait."],
        ["staleBps", "Price age: a little for each day since the fund last updated its price."],
        ["protocolBps", "Earlyout fee: our sale fee, paid by the seller, in basis points."],
        ["saleFee", "The Earlyout fee in USDC, sent to Earlyout in the same transaction."],
        ["payout", "USDC the seller receives now, after the discount."],
        ["settleAt", "When the fund first pays the pool, in Unix seconds."],
        ["expectedWait", "Seconds the money is expected to be out on average. Longer than the time left until settleAt when the fund pays in parts."],
      ] as const,
      accessTitle: "Get a key",
    },
    testTokens: {
      title: "Get test tokens",
      body: "Your wallet is not set up for testnet yet. We will send stand-in fund tokens, add you to the allowlist and cover gas.",
      faucet: "Need test USDC to buy or deposit? Get it from Circle's faucet.",
      cta: "Get test tokens",
    },
  },

  figures: {
    skip: (n: number, unit: "days" | "hours" | "minutes" | "day" | "hour" | "minute") => `You skip ${n} ${unit}`,
    skipAverage: (n: number, unit: "days" | "hours" | "minutes" | "day" | "hour" | "minute") => `You skip an average wait of about ${n} ${unit}`,
    inParts: "This fund is paying redemptions in parts, so getting all the money takes longer. That is why the price is lower.",
    annualised: (pct: string) => `About ${pct} a year`,
    withinWeek: "Pays within a week",
    expectedReturn: "Expected return",
  },

  notFound: {
    title: "This page is not here.",
    lede: "The link may be old. Everything we have is a click away.",
    home: "Go home",
    app: "Open app",
  },
  error: {
    title: "Something went wrong.",
    lede: "Nothing was sent. Try again, and if it keeps happening, tell us.",
    retry: "Try again",
  },
} as const;
