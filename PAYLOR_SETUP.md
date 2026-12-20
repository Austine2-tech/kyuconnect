# Paylor M-Pesa (Till) setup for KYU CONNECT

The app already sends the M-Pesa STK prompt for Umalaya contact exchange (KES 100), Marketplace fees and paid
events. It only needs your Paylor account details added as **environment variables** (never in code).

## 1. In Paylor (app.paylorke.com)
1. Register and complete KYC; wait for the merchant account to be activated.
2. **Payment Channels -> Create channel**: type `TILL`, give it a name, enter your Till number (digits only).
   Copy the channel's **alias** (`PAYL-XXXXXX`) or ID. If this is your only/default active channel you can skip it.
3. **Developers -> API Keys -> create a key.** Copy the secret key (`sk_live_...`) and that key's
   **Webhook ID (Secret)**.
4. Keep your Paylor service-credit balance funded (STK prompts are charged to it).

## 2. In Vercel -> Settings -> Environment Variables (Production, then Redeploy)
| Name | Value |
|---|---|
| `PAYLOR_API_KEY` | the `sk_live_...` secret key |
| `PAYLOR_WEBHOOK_SECRET` | the key's "Webhook ID (Secret)" |
| `PAYLOR_CALLBACK_URL` | `https://kyuconnect.vercel.app/api/payments/paylor-callback` |
| `PAYLOR_CHANNEL_ID` | *(optional)* your Till channel alias, e.g. `PAYL-ABC123` |

These are server-only: do **not** add a `VITE_` prefix and do not mark them for the browser.
Also required (already set): `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `CLIENT_ORIGIN`.

## 3. Test
1. Open `https://kyuconnect.vercel.app/api/health` - `paylorConfigured` should be `true`.
2. Umalaya -> Contact exchange -> request an introduction -> enter your M-Pesa number -> approve the prompt.
3. The request moves from `pending_payment` to admin review after Paylor confirms.
