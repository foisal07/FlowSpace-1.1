# How to Get Notion Credentials

To use the secure OAuth flow we built, you need to create a **Public Integration** in Notion.

1.  **Go to My Integrations**:
    Navigate to [https://www.notion.so/my-integrations](https://www.notion.so/my-integrations) and log in.

2.  **Create New Integration**:
    Click the **"+ New integration"** button.

3.  **Basic Information**:
    - **Name**: "NavGPT" (or whatever you like).
    - **Logo**: Optional.
    - **Associated Workspace**: Select your main workspace.

4.  **Capabilities**:
    - Ensure **Read content**, **Update content**, and **Insert content** are checked.
    - User Capabilities: **Read user information** (usually required for OAuth).

5.  **Configuration (Crucial Step)**:
    - **Type**: Select **Public**.
       > *Note: By default it might is "Internal". You must switch to "Public" to get OAuth credentials (Client ID/Secret).*
    - **Redirect URIs**:
       - For Local Testing: `http://localhost:3000/auth/notion/callback`
       - For Production (Vercel): `https://<your-project>.vercel.app/auth/notion/callback`
    - **Website URL**: (Optional, you can put your GitHub repo or `http://localhost:3000`).
    - **Privacy Policy URL**: (Optional for dev).

6.  **Copy Credentials**:
    Once created, go to the **Secrets** tab (or "Basic Information" depending on Notion's UI updates).
    - **OAuth Client ID**: Copy this.
    - **OAuth Client Secret**: Copy this.

7.  **Extension ID**:
    - Go to `chrome://extensions`.
    - Find "NavGPT".
    - Copy the ID (e.g., `abcdefghijklmnop...`).

### Update server/.env
Paste these values into your `server/.env` file:
```env
NOTION_CLIENT_ID=your_client_id_here
NOTION_CLIENT_SECRET=your_client_secret_here
EXTENSION_ID=your_chrome_extension_id_here
```
