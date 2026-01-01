require('dotenv').config();
const express = require('express');
const axios = require('axios');
const fs = require('fs');
const path = require('path');
const cors = require('cors');
const bodyParser = require('body-parser');

const app = express();

// Enable CORS for Chrome Extension
app.use(cors());

// Webhook needs raw body
app.use('/api/webhooks/stripe', bodyParser.raw({ type: 'application/json' }));
// Others use JSON
app.use(express.json());

const PORT = process.env.PORT || 3000;

// Config
const NOTION_CLIENT_ID = process.env.NOTION_CLIENT_ID;
const NOTION_CLIENT_SECRET = process.env.NOTION_CLIENT_SECRET;
const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY;
const STRIPE_WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET;

const stripe = require('stripe')(STRIPE_SECRET_KEY);

// Data Store
const DATA_FILE = path.join(__dirname, 'data', 'payments.json');

// In-Memory Fallback for Vercel (Read-Only FS)
let memoryStore = {};

const getPayments = () => {
    // 1. Try Memory First
    if (Object.keys(memoryStore).length > 0) return memoryStore;

    // 2. Try Disk
    if (!fs.existsSync(DATA_FILE)) return {};
    try {
        const data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
        memoryStore = { ...data }; // Sync memory
        return data;
    } catch { return {}; }
};

const savePayment = (id, status) => {
    // 1. Update Memory
    memoryStore[id] = status;
    
    // 2. Try Persistence (Will fail on Vercel, ignore error)
    try {
        if (!fs.existsSync(path.dirname(DATA_FILE))) {
             // Try to make dir if possible (e.g. local)
             try { fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true }); } catch {}
        }
        fs.writeFileSync(DATA_FILE, JSON.stringify(memoryStore, null, 2));
    } catch (err) {
        console.log("Storage: Read-only filesystem detected, using in-memory only.");
    }
};

app.get('/', (req, res) => {
    res.send('NavGPT Backend is Running.');
});

// --- STRIPE ENDPOINTS ---

// 1. Create Checkout Session
app.post('/api/create-checkout-session', async (req, res) => {
    const { installation_id } = req.body;
    if (!installation_id) return res.status(400).json({ error: 'Missing installation_id' });

    if (!STRIPE_SECRET_KEY) {
        return res.status(500).json({ error: 'Server missing Stripe configuration' });
    }

    const PRICE_ID = process.env.STRIPE_PRICE_ID; 

    if (!PRICE_ID) {
        console.error("Error: STRIPE_PRICE_ID is missing from .env");
        return res.status(500).json({ 
            error: "Configuration Error: STRIPE_PRICE_ID is missing in server/.env file. Please check stripe_setup.md." 
        });
    }

    if (PRICE_ID.startsWith('prod_')) {
        return res.status(500).json({ 
            error: "Configuration Error: You used a Product ID ('prod_...') but Stripe requires a Price ID ('price_...'). Check your Stripe Dashboard > Product > Pricing section." 
        });
    } 

    // Use provided return_url or default
    const returnUrl = req.body.return_url || 'https://chatgpt.com';
    const successUrl = `${returnUrl}?payment=success`;
    const cancelUrl = `${returnUrl}?payment=cancelled`;

    try {
        const session = await stripe.checkout.sessions.create({
            payment_method_types: ['card'],
            line_items: [
                {
                    // For subscriptions, you must use a 'price' ID, not inline price_data.
                    price: PRICE_ID, 
                    quantity: 1,
                },
            ],
            mode: 'subscription', // Changed from 'payment' to 'subscription'
            client_reference_id: installation_id,
            success_url: successUrl, 
            cancel_url: cancelUrl,
        });

        res.json({ url: session.url });
    } catch (e) {
        console.error('Stripe Error:', e);
        res.status(500).json({ error: e.message });
    }
});

// 2. Webhook Handler
app.post('/api/webhooks/stripe', (req, res) => {
    const sig = req.headers['stripe-signature'];
    let event;

    try {
        event = stripe.webhooks.constructEvent(req.body, sig, STRIPE_WEBHOOK_SECRET);
    } catch (err) {
        console.error('Webhook Error:', err.message);
        return res.status(400).send(`Webhook Error: ${err.message}`);
    }

    if (event.type === 'checkout.session.completed') {
        const session = event.data.object;
        const installationId = session.client_reference_id;
        
        if (installationId) {
            console.log(`Payment confirmed for: ${installationId}`);
            savePayment(installationId, { paid: true, date: new Date().toISOString() });
        }
    }

    res.json({ received: true });
});

// 3. Check Status (Polling)
// 3. Check Status (Stateless - Asks Stripe Directly)
app.get('/api/check-status/:id', async (req, res) => {
    const id = req.params.id;
    if (!id) return res.status(400).json({ error: 'Missing ID' });

    try {
        // Fallback: Fetch recent sessions and filter manually
        // "search" has latency (indexing), so we list recent ones (unfiltered) and find ours.
        const sessions = await stripe.checkout.sessions.list({
            limit: 99, 
        });

        // Find match in the list
        const match = sessions.data.find(s => 
            s.client_reference_id === id && s.status === 'complete'
        );
        
        const isPro = !!match;

        // Also check if we have a manually forced payment (for testing)
        // (Note: manual memory is wiped on Vercel restarts)
        const data = getPayments();
        const manual = data[id] && data[id].paid;

        res.json({ 
            pro: isPro || manual,
            debug_id: id,
            debug_found: isPro
        });
    } catch (e) {
        console.error("Stripe API Error:", e.message);
        res.status(500).json({ error: "Failed to verify status with Stripe: " + e.message });
    }
});

// --- NOTION ENDPOINTS ---

// 1. Redirect to Notion Auth
app.get('/auth/notion', (req, res) => {
    // Current Protocol + Host for redirect_uri
    // On Vercel this will be https://project.vercel.app/auth/notion/callback
    // On Local this is http://localhost:3000/auth/notion/callback
    const protocol = req.headers['x-forwarded-proto'] || req.protocol;
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    const redirectUri = `${protocol}://${host}/auth/notion/callback`;
    
    // You might want to pass 'state' for security/extension ID passing
    const state = req.query.state || '';

    const authUrl = `https://api.notion.com/v1/oauth/authorize?client_id=${NOTION_CLIENT_ID}&response_type=code&owner=user&redirect_uri=${encodeURIComponent(redirectUri)}&state=${state}`;
    
    res.redirect(authUrl);
});

// 2. Callback from Notion
app.get('/auth/notion/callback', async (req, res) => {
    const code = req.query.code;
    const state = req.query.state; // We can use this to determine which extension ID to redirect to if dynamic, or hardcode.
    const error = req.query.error;

    if (error) {
        return res.status(400).send(`Error: ${error}`);
    }

    if (!code) {
        return res.status(400).send('No code provided');
    }

    // Determine Redirect URI again for validation
    const protocol = req.headers['x-forwarded-proto'] || req.protocol;
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    const redirectUri = `${protocol}://${host}/auth/notion/callback`;

    try {
        // Exchange code for token
        const response = await axios.post('https://api.notion.com/v1/oauth/token', {
            grant_type: 'authorization_code',
            code: code,
            redirect_uri: redirectUri
        }, {
            headers: {
                'Authorization': `Basic ${Buffer.from(`${NOTION_CLIENT_ID}:${NOTION_CLIENT_SECRET}`).toString('base64')}`,
                'Content-Type': 'application/json'
            }
        });

        const data = response.data;
        // { access_token, bot_id, duplicated_template_id, owner, workspace_icon, workspace_id, workspace_name }

        // Success! Redirect back to Chrome Extension.
        // If state contained the extension ID, use it. Otherwise rely on a known or env ID.
        // Format: https://<extension-id>.chromiumapp.org/<path>
        // We will target a specific path 'notion_cb' to handle it in background/content.
        
        // IMPORTANT: Chrome Extension 'launchWebAuthFlow' expects the redirect to matched the pattern.
        // It's usually https://<app-id>.chromiumapp.org/
        
        // We assume 'state' is the Extension ID or we use a fallback
        const extensionId = state; 
        
        if (!extensionId) {
            return res.status(400).send('Missing Extension ID in state parameter.');
        }

        const chromeRedirect = `https://${extensionId}.chromiumapp.org/notion_cb`;
        
        // Append token info to search params
        const params = new URLSearchParams();
        params.append('access_token', data.access_token);
        params.append('workspace_name', data.workspace_name || 'Notion Workspace');
        if(data.workspace_icon) params.append('workspace_icon', data.workspace_icon);
        
        res.redirect(`${chromeRedirect}?${params.toString()}`);

    } catch (err) {
        console.error(err.response ? err.response.data : err.message);
        res.status(500).send('Authentication Failed');
    }
});

app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
