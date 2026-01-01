import Config from '../config.js';

class NotionService {
    constructor() {
        this.tokenKey = 'navgpt_notion_token';
        this.workspaceKey = 'navgpt_notion_workspace';
        this.iconKey = 'navgpt_notion_icon';
    }

    // --- Authentication ---

    /**
     * Checks if user is authenticated.
     * @returns {Promise<boolean>}
     */
    async isAuthenticated() {
        const token = await this.getToken();
        return !!token;
    }

    /**
     * Helper to get stored token.
     */
    async getToken() {
        return new Promise((resolve) => {
            chrome.storage.local.get([this.tokenKey], (result) => {
                resolve(result[this.tokenKey] || null);
            });
        });
    }

    /**
     * Helper to get stored workspace details.
     */
    async getWorkspace() {
        return new Promise((resolve) => {
            chrome.storage.local.get([this.workspaceKey, this.iconKey], (result) => {
                resolve({
                    name: result[this.workspaceKey] || 'Notion Workspace',
                    icon: result[this.iconKey] || null
                });
            });
        });
    }

    /**
     * Initiates the OAuth flow using Chrome Identity.
     * Use this when the user clicks "Connect Notion".
     */
    async connect() {
        return new Promise((resolve, reject) => {
            const authUrl = `${Config.AUTH_PROXY_URL}/auth/notion`;

            chrome.identity.launchWebAuthFlow({
                url: authUrl,
                interactive: true
            }, async (redirectUrl) => {
                if (chrome.runtime.lastError || !redirectUrl) {
                    console.error('[NotionService] Auth Error:', chrome.runtime.lastError);
                    reject(chrome.runtime.lastError || 'No redirect URL');
                    return;
                }

                // Parse Params: access_token, workspace_name, etc.
                const url = new URL(redirectUrl);
                const accessToken = url.searchParams.get('access_token');
                const workspaceName = url.searchParams.get('workspace_name');
                const workspaceIcon = url.searchParams.get('workspace_icon');

                if (accessToken) {
                    await this.saveSession(accessToken, workspaceName, workspaceIcon);
                    resolve({ accessToken, workspaceName });
                } else {
                    reject('Token not found in redirect URL');
                }
            });
        });
    }

    async saveSession(token, name, icon) {
        return new Promise((resolve) => {
            const data = {};
            data[this.tokenKey] = token;
            if(name) data[this.workspaceKey] = name;
            if(icon) data[this.iconKey] = icon;
            
            chrome.storage.local.set(data, resolve);
        });
    }
    
    async logout() {
        return new Promise((resolve) => {
             chrome.storage.local.remove([this.tokenKey, this.workspaceKey, this.iconKey], resolve);
        });
    }

    // --- API Interactions ---

    /**
     * Search for pages/databases users can add to.
     * @param {string} query 
     */
    async search(query = '') {
        const token = await this.getToken();
        if (!token) throw new Error('Not authenticated');

        const response = await fetch('https://api.notion.com/v1/search', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Notion-Version': '2022-06-28',
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                query: query,
                sort: {
                    direction: 'descending',
                    timestamp: 'last_edited_time'
                },
                filter: {
                    value: 'page',
                    property: 'object'
                }
            })
        });

        if (!response.ok) {
            throw new Error(`Notion API Error: ${response.status}`);
        }

        const data = await response.json();
        return data.results.map(page => ({
            id: page.id,
            title: this._extractTitle(page),
            icon: page.icon,
            url: page.url
        }));
    }

    _extractTitle(page) {
        if (page.properties && page.properties.title && page.properties.title.title && page.properties.title.title.length > 0) {
            return page.properties.title.title[0].plain_text;
        }
        if (page.properties && page.properties.Name && page.properties.Name.title && page.properties.Name.title.length > 0) {
             return page.properties.Name.title[0].plain_text;
        }
        return 'Untitled Page';
    }

    /**
     * Appends blocks to a parent block (page).
     * @param {string} pageId 
     * @param {Array} blocks 
     */
    async appendBlocks(pageId, blocks) {
        const token = await this.getToken();
        if (!token) throw new Error('Not authenticated');

        const response = await fetch(`https://api.notion.com/v1/blocks/${pageId}/children`, {
            method: 'PATCH',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Notion-Version': '2022-06-28',
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                children: blocks
            })
        });

        if (!response.ok) {
            const err = await response.text();
            throw new Error(`Failed to export: ${err}`);
        }
        
        return await response.json();
    }
}

export default new NotionService();
