/**
 * Google Docs Service
 * Handles interaction with Google Docs API via Background Script
 */
class GoogleDocsService {
    constructor() {
        this.token = null;
    }

    async authenticate() {
        return new Promise((resolve, reject) => {
            chrome.runtime.sendMessage({ action: 'google_auth' }, (response) => {
                if (response && response.success) {
                    this.token = response.token;
                    resolve(response);
                } else {
                    reject(response?.error || 'Auth failed');
                }
            });
        });
    }

    async search(query = '') {
        return new Promise((resolve, reject) => {
            chrome.runtime.sendMessage({ 
                action: 'google_search', 
                token: this.token, 
                query 
            }, (response) => {
                if (response && response.success) {
                    resolve(response.data);
                } else {
                    reject(response?.error || 'Search failed');
                }
            });
        });
    }

    /**
     * Creates a new Google Doc from HTML content
     * @param {string} name 
     * @param {string} htmlContent 
     * @param {string} parentId (optional folder ID)
     */
    async createDocument(name, htmlContent, parentId = null) {
        return new Promise((resolve, reject) => {
            chrome.runtime.sendMessage({
                action: 'google_create',
                token: this.token,
                name,
                htmlContent,
                parentId
            }, (response) => {
                if(response && response.success) {
                    resolve(response.data);
                } else {
                    reject(response?.error || 'Create failed');
                }
            });
        });
    }

    /**
     * Appends text to an existing document
     * @param {string} docId 
     * @param {string} text 
     */
    async appendContent(docId, text) {
        return new Promise((resolve, reject) => {
            chrome.runtime.sendMessage({
                action: 'google_append',
                token: this.token,
                docId,
                text
            }, (response) => {
                if(response && response.success) {
                    resolve(response.data);
                } else {
                    reject(response?.error || 'Append failed');
                }
            });
        });
    }
}

export default new GoogleDocsService();
