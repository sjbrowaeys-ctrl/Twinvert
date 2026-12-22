// Twinvert server: the coin wallet and Stripe payments.
// Coins, bought hint tokens, worlds and characters live in wallets/{uid}. Only these functions
// write there (see firestore.rules), so players can't give themselves coins.
"use strict";
const { onCall, onRequest, HttpsError } = require("firebase-functions/v2/https");
const { setGlobalOptions } = require("firebase-functions/v2");
const { defineSecret } = require("firebase-functions/params");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const Stripe = require("stripe");
const V = require("./verify");
const { G } = V;

initializeApp();
const db = getFirestore();
setGlobalOptions({ region: "europe-west1", maxInstances: 5 });

// where players come back after paying: the page they paid from, if it is one of ours
const SITES = ["https://sjbrowaeys-ctrl.github.io/Twinvert/", "https://twinvert.web.app/", "https://twinvert.firebaseapp.com/"];
const siteFor = req => {
  const origin = req.rawRequest?.headers?.origin || "";
  return SITES.find(u => u.startsWith(origin + "/")) || SITES[0];
};
const STRIPE_SECRET_KEY = defineSecret("STRIPE_SECRET_KEY");
const STRIPE_WEBHOOK_SECRET = defineSecret("STRIPE_WEBHOOK_SECRET");
const CHALLENGE_COINS = { daily: G.DAILY_COINS, race: G.RACE_COINS, word: G.WORD_COINS };
const START_FIGS = ["blob", "rond"];

const fresh = () => ({ coins: 0, extra: 0, worlds: [], figs: START_FIGS.slice(), cols: [], best: {}, claims: {}, season: null, passDone: [] });
// this month's TwinPass progress; it starts again at 0 every month
function seasonOf(w) {
  const id = G.seasonId(Date.now());
  if (!w.season || w.season.id !== id) w.season = { id, step: 0, stats: { stars: 0 } };
  w.season.stats = Object.assign({ stars: 0 }, w.season.stats || {});
  return w.season;
}
const signedIn = req => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  return req.auth.uid;
};
// read, change and save a wallet in one transaction
function withWallet(uid, fn) {
  const ref = db.doc(`wallets/${uid}`);
  return db.runTransaction(async t => {
    const sn = await t.get(ref);
    const w = Object.assign(fresh(), sn.exists ? sn.data() : {});
    const out = fn(w);
    w.t = Date.now();
    t.set(ref, w);
    return Object.assign({ coins: w.coins, extra: w.extra }, out);
  });
}
const cents = pack => Math.round(Number(pack.eur) * 100);

// Stars earned in normal levels: the client sends its moves, the server replays them.
exports.claimLevels = onCall(async req => {
  const uid = signedIn(req);
  const items = Array.isArray(req.data?.items) ? req.data.items.slice(0, 80) : [];
  const checked = items.map(it => {
    const f = V.levelByKey(it && it.k);
    return f && V.solves(f.lv, it.p) ? { k: it.k, n: it.p.length, ...f } : null;
  }).filter(Boolean);
  return withWallet(uid, w => {
    let gain = 0;
    for (const c of checked) {
      if (c.world.price && !w.worlds.includes(c.world.id)) continue;
      if (c.world.vip && !w.vip) continue; // the bonus world is for supporters only
      if (c.world.pass && !w.worlds.includes(c.world.id)) continue; // TwinPass worlds once you got them
      const prev = w.best[c.k], more = Math.max(0, V.stars(c.lv, c.n) - V.stars(c.lv, prev));
      gain += more * G.COINS_PER_STAR;
      seasonOf(w).stats.stars += more;
      if (prev == null || c.n < prev) w.best[c.k] = c.n;
    }
    // a bonus the first time every level of a world is solved
    for (const world of new Set(checked.map(c => c.world))) {
      const key = `world-${world.id}`;
      if (!w.claims[key] && world.levels.every((_, i) => w.best[`${world.id}-${i}`] != null)) { w.claims[key] = 1; gain += G.WORLD_BONUS; }
    }
    w.coins += gain;
    return { gain };
  });
});

// Coins for the word of the day, the daily puzzle and the first time race of the day.
exports.claimChallenge = onCall({ timeoutSeconds: 120, memory: "512MiB" }, async req => {
  const uid = signedIn(req);
  const { type, date } = req.data || {};
  if (!Object.prototype.hasOwnProperty.call(CHALLENGE_COINS, type)) throw new HttpsError("invalid-argument", "Unknown challenge.");
  if (!V.dateIsCurrent(date)) throw new HttpsError("failed-precondition", "That challenge is not from today.");
  const snap = await db.doc(`wallets/${uid}`).get();
  if (snap.exists && snap.data().claims?.[type] === date) return { gain: 0, coins: snap.data().coins };
  const ok = type === "daily" ? V.solvesDaily(date, req.data.path) : type === "race" ? V.solvesRace(date, req.data.paths) : V.solvesWord(date, req.data.guesses);
  if (!ok) throw new HttpsError("invalid-argument", "Those moves don't solve today's challenge.");
  return withWallet(uid, w => {
    if (w.claims[type] === date) return { gain: 0 };
    w.claims[type] = date;
    const st = seasonOf(w).stats;
    st.stars += G.PASS_PTS[type];
    if (type === "daily" && req.data.path.length <= V.dailyLevel(date).min) st.stars += G.PASS_PTS.dailyPerfect;
    w.coins += CHALLENGE_COINS[type];
    return { gain: CHALLENGE_COINS[type] };
  });
});

// The Pass: collect the next step once its task is done. The server checks the task itself.
// Skipping costs coins and gives the step's character, colour or world, but not its coins.
exports.claimPass = onCall(async req => {
  const uid = signedIn(req);
  const se = G.seasonFor(Date.now());
  if (!se) throw new HttpsError("failed-precondition", "There is no TwinPass this month.");
  const skip = req.data?.skip === true;
  return withWallet(uid, w => {
    const ss = seasonOf(w), i = ss.step, t = G.PASS[i];
    if (!t) return { step: i, give: {}, done: true };
    if (skip) {
      if (w.coins < G.SKIP_PRICE) throw new HttpsError("failed-precondition", `You need ${G.SKIP_PRICE - w.coins} more coins.`);
      w.coins -= G.SKIP_PRICE;
    } else if (ss.stats.stars < G.passNeed(i)) throw new HttpsError("failed-precondition", "You need more TwinPass stars for this step.");
    ss.step = i + 1;
    const g = G.passGive(se, t);
    if (skip) delete g.coins;
    if (g.coins) w.coins += g.coins;
    if (g.fig && !w.figs.includes(g.fig)) w.figs.push(g.fig);
    if (g.col && !w.cols.includes(g.col)) w.cols.push(g.col);
    if (g.world) { if (!w.worlds.includes(g.world)) w.worlds.push(g.world); w.passDone = [...new Set([...(w.passDone || []), se.id])]; }
    return { step: ss.step, give: g };
  });
});

// Spend coins on hint tokens, worlds or characters.
exports.buy = onCall(async req => {
  const uid = signedIn(req);
  const { kind, id } = req.data || {};
  const item = kind === "hint" ? G.SHOP.find(x => x.id === id)
    : kind === "world" ? G.WORLDS.find(x => x.id === id && x.price)
    : kind === "fig" ? G.FIGS.find(x => x.id === id && x.price)
    : kind === "col" && G.COLORS.includes(id) && !G.FREE_COLORS.includes(id) ? { price: G.COLOR_PRICE } : null;
  if (!item) throw new HttpsError("not-found", "That item doesn't exist.");
  return withWallet(uid, w => {
    if (kind === "world" && w.worlds.includes(id)) return { bought: false, owned: true };
    if (kind === "fig" && w.figs.includes(id)) return { bought: false, owned: true };
    if (kind === "col" && w.cols.includes(id)) return { bought: false, owned: true };
    if (w.coins < item.price) throw new HttpsError("failed-precondition", `You need ${item.price - w.coins} more coins.`);
    w.coins -= item.price;
    if (kind === "hint") w.extra += item.give;
    if (kind === "world") w.worlds.push(id);
    if (kind === "fig") w.figs.push(id);
    if (kind === "col") w.cols.push(id);
    return { bought: true };
  });
});

// A bought hint token was used (the 2 free daily hints stay in the browser).
exports.useHint = onCall(async req => {
  const uid = signedIn(req);
  return withWallet(uid, w => {
    if (w.extra <= 0) throw new HttpsError("failed-precondition", "No bought hint tokens left.");
    w.extra -= 1;
    return {};
  });
});

// Start a Stripe payment for a coin pack. The page sends the player to the returned url.
exports.createCheckout = onCall({ secrets: [STRIPE_SECRET_KEY] }, async req => {
  const uid = signedIn(req);
  const fig = req.data?.fig ? G.FIGS.find(x => x.id === req.data.fig && x.eur) : null;
  const pack = fig ? null : G.PACKS.find(x => x.id === req.data?.pack);
  if (!pack && !fig) throw new HttpsError("not-found", "Unknown coin pack or character.");
  const item = pack || fig;
  const stripe = new Stripe(STRIPE_SECRET_KEY.value()), site = siteFor(req);
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    line_items: [{
      quantity: 1,
      price_data: { currency: "eur", unit_amount: cents(item), product_data: { name: fig ? `Twinvert: ${fig.name} character` : pack.all ? "Twinvert: Everything bundle (all worlds and characters)" : `Twinvert: ${pack.name} (${pack.coins} coins)` } },
    }],
    client_reference_id: uid,
    metadata: fig ? { uid, fig: fig.id } : { uid, pack: pack.id },
    success_url: `${site}?paid=ok`,
    cancel_url: `${site}?paid=cancel`,
  });
  return { url: session.url };
});

// Stripe calls this after a payment. Coins are added once per payment, only when Stripe signed the message.
exports.stripeWebhook = onRequest({ secrets: [STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET] }, async (req, res) => {
  const stripe = new Stripe(STRIPE_SECRET_KEY.value());
  let event;
  try {
    event = stripe.webhooks.constructEvent(req.rawBody, req.headers["stripe-signature"], STRIPE_WEBHOOK_SECRET.value());
  } catch (e) {
    res.status(400).send("Bad signature");
    return;
  }
  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    const s = event.data.object;
    const fig = s.metadata?.fig ? G.FIGS.find(x => x.id === s.metadata.fig && x.eur) : null;
    const pack = fig ? null : G.PACKS.find(x => x.id === s.metadata?.pack);
    const item = pack || fig;
    const uid = s.metadata?.uid;
    if (s.payment_status === "paid" && item && uid && s.currency === "eur" && s.amount_total === cents(item)) {
      const payRef = db.doc(`payments/${s.id}`), walRef = db.doc(`wallets/${uid}`);
      await db.runTransaction(async t => {
        const [p, wsn] = await Promise.all([t.get(payRef), t.get(walRef)]);
        if (p.exists) return; // already credited
        const w = Object.assign(fresh(), wsn.exists ? wsn.data() : {});
        if (fig && !w.figs.includes(fig.id)) w.figs.push(fig.id);
        if (pack && pack.all) {
          // the Everything bundle: every paid world and character
          w.worlds = [...new Set([...w.worlds, ...G.WORLDS.filter(x => x.price && !x.pass).map(x => x.id)])];
          w.figs = [...new Set([...w.figs, ...G.FIGS.filter(x => x.price).map(x => x.id)])];
          w.cols = [...new Set([...w.cols, ...G.COLORS.filter(c => !G.FREE_COLORS.includes(c))])];
        }
        w.coins += pack ? pack.coins : 0;
        if (pack) w.vip = true; // a coin pack or the bundle makes the player a Supporter, for good
        w.t = Date.now();
        t.set(payRef, { uid, pack: pack ? pack.id : null, fig: fig ? fig.id : null, coins: pack ? pack.coins : 0, amount: s.amount_total, at: FieldValue.serverTimestamp() });
        t.set(walRef, w);
      });
    }
  }
  res.json({ received: true });
});
