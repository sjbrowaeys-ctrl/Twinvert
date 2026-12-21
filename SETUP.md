# Twinvert

A mirror maze puzzle game: steer two characters through two side-by-side mazes at once. Lefty moves the way you press, Righty does everything mirrored. Get both onto their exits at the same time.

Everything runs in the browser from `index.html`. No build step.

## Run it locally

Open `index.html` in a browser, or serve the folder:

```
npx serve .
```

## Accounts and leaderboards (Firebase)

1. Create a project at https://console.firebase.google.com and add a **Web app**.
2. Paste its config into `firebase-config.js` (`window.FIREBASE_CONFIG = { apiKey: ..., projectId: ..., ... }`).
3. In **Authentication**, enable the **Google** sign-in provider and add your site's domain under *Authorized domains*.
4. In **Firestore Database**, create a database and publish the rules from `firestore.rules`.

Without a config the game still works fully; progress is then stored only in the browser.

## Hosting

Any static host works (Netlify, Vercel, Cloudflare Pages, Firebase Hosting). Point it at this folder with no build command.

## Still to do before a public launch

- The coin packs in the shop are free test buttons. Real payments need a payment provider (for example Stripe or Mollie) and a small server function that adds coins only after a successful payment.
- Coins and purchases are stored by the client, so a determined player could edit them. Move them to a server function when real money is involved.
