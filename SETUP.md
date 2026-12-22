# Twinvert setup

The game is a static page (`index.html`). It is hosted in two places:
- Firebase Hosting: https://twinvert.web.app/ (`firebase deploy --only hosting` after changes)
- GitHub Pages: https://sjbrowaeys-ctrl.github.io/Twinvert/ (updates by itself on every push)

Both domains must be listed under Authentication > Settings > Authorized domains.

Firebase (project `twinvert-95323`) adds Google sign-in, leaderboards, the coin wallet and Stripe payments.

## Files

- `index.html`: the whole game.
- `firebase-config.js`: the Firebase web config (public by design).
- `firestore.rules`: database security rules.
- `functions/`: the server (Cloud Functions, region europe-west1).
  - `index.js`: the wallet (`claimLevels`, `claimChallenge`, `buy`, `useHint`) and Stripe (`createCheckout`, `stripeWebhook`).
  - `verify.js`: replays a player's moves with the real rules before coins are given.
  - `game.js`: levels, prices and rules, generated from `index.html`. After changing levels, prices or rules, run `node tools/build-functions.mjs` and deploy the functions again.
  - `test.js`: `npm test` inside `functions/` checks that all levels and today's challenges verify.

## How coins work

Coins, bought hint tokens, bought worlds and characters are stored in `wallets/{uid}`. Players can read their own wallet, but only the functions can change it:

- Stars give coins only after the server replays the moves of the level.
- The daily puzzle and time race give 20 coins once per day, also after replaying the moves.
- Shop purchases are checked against the server's prices.
- Coin packs are paid with Stripe Checkout. Stripe calls `stripeWebhook`, which checks Stripe's signature and the amount, and adds the coins once per payment (`payments/{sessionId}`).

Without signing in the game still works, but the shop needs an account. Stars earned while signed out are turned into coins after signing in.

## First deploy

1. Firebase console: switch the project to the **Blaze** plan and set a budget alert.
2. Firebase console: Authentication > Sign-in method > enable **Google**. Under Settings > Authorized domains, add `sjbrowaeys-ctrl.github.io`.
3. Firebase console: create the **Firestore** database (production mode, e.g. europe-west1).
4. On your computer: install Node.js LTS, then:
   ```
   npm install -g firebase-tools
   firebase login
   git clone https://github.com/sjbrowaeys-ctrl/Twinvert
   cd Twinvert/functions
   npm install
   cd ..
   firebase functions:secrets:set STRIPE_SECRET_KEY      (paste the Stripe secret key, sk_test_... first)
   firebase functions:secrets:set STRIPE_WEBHOOK_SECRET  (type "later" for now)
   firebase deploy --only functions,firestore:rules
   ```
5. Stripe dashboard > Developers > Webhooks > Add endpoint:
   - URL: `https://europe-west1-twinvert-95323.cloudfunctions.net/stripeWebhook`
   - Events: `checkout.session.completed` and `checkout.session.async_payment_succeeded`
6. Copy the endpoint's signing secret (`whsec_...`), then:
   ```
   firebase functions:secrets:set STRIPE_WEBHOOK_SECRET
   firebase deploy --only functions
   ```
7. Test a purchase with card `4242 4242 4242 4242` (any future date, any CVC).
8. Going live: in Stripe switch to live mode, repeat steps 4 (only the two `secrets:set` lines, with `sk_live_...`), 5 and 6 with the live keys, and deploy again.

Enable Bancontact and other methods under Stripe > Settings > Payment methods. Checkout shows the methods that are switched on there.

## Word list credit

`words.js` and the daily answers in `index.html` come from SCOWL (via the `wordlist-english` npm package):

> Copyright 2000-2016 by Kevin Atkinson. Permission to use, copy, modify, distribute and sell these word lists, the associated scripts, the output created from the scripts, and its documentation for any purpose is hereby granted without fee, provided that the above copyright notice appears in all copies and that both that copyright notice and this permission notice appear in supporting documentation. Kevin Atkinson makes no representations about the suitability of this array for any purpose. It is provided "as is" without express or implied warranty.

## Beta mode

While `const BETA = true;` in index.html, the game is a free test version: the shop, coin packs,
premium characters and TwinPass skips all work without the server and without real money, and
everything is stored in the browser (and the player's own progress document).

At launch, once the Cloud Functions, Stripe and the webhook work: set `const BETA = false;`,
push, and everyone's beta progress, coins and purchases are reset to zero on their next visit.
