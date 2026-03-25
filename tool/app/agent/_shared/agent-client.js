export function resolveApiBase(port = 8765) {
    const hostname = window.location.hostname || 'localhost';
    return `${window.location.protocol}//${hostname}:${port}`;
}

export function getOrCreateClientId(agentId) {
    const storageKey = `agent_client_id_${agentId}`;
    let current = window.localStorage.getItem(storageKey);
    if (current) {
        return current;
    }

    current = `client-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    window.localStorage.setItem(storageKey, current);
    return current;
}

export function normalizeServiceState(state, clientId, messages = {}) {
    const isOwner = state?.is_owner ?? (state?.owner_client_id === clientId);
    const canSend = state?.can_send ?? (!state?.busy || (isOwner && state?.waiting));
    const placeholder = state?.placeholder ?? (
        !state?.busy
            ? (messages.defaultPlaceholder || '直接输入你的消息')
            : isOwner && state?.waiting
                ? (messages.waitingPlaceholder || 'agent 正在等你继续回复')
                : (messages.busyPlaceholder || '当前有任务正在处理，请稍等')
    );

    return {
        ...(state || {}),
        is_owner: Boolean(isOwner),
        can_send: Boolean(canSend),
        placeholder,
    };
}

export class AgentPlatformClient {
    constructor({ agentId, apiBase = resolveApiBase(), clientId = null } = {}) {
        this.agentId = agentId;
        this.apiBase = apiBase.replace(/\/$/, '');
        this.clientId = clientId || getOrCreateClientId(agentId);
        this.eventSource = null;
    }

    buildUrl(path, query = {}) {
        const url = new URL(`${this.apiBase}/api/agents/${this.agentId}${path}`);
        Object.entries(query).forEach(([key, value]) => {
            if (value !== undefined && value !== null && value !== '') {
                url.searchParams.set(key, value);
            }
        });
        return url.toString();
    }

    async fetchState() {
        const response = await fetch(this.buildUrl('/state', { client_id: this.clientId }));
        if (!response.ok) {
            throw new Error(`状态请求失败：${response.status}`);
        }
        return response.json();
    }

    openStream({ onOpen, onEvent, onOffline } = {}) {
        this.closeStream();

        this.eventSource = new EventSource(this.buildUrl('/stream', { client_id: this.clientId }));
        this.eventSource.onopen = () => {
            if (typeof onOpen === 'function') {
                onOpen();
            }
        };
        this.eventSource.onmessage = (event) => {
            try {
                const payload = JSON.parse(event.data);
                if (typeof onEvent === 'function') {
                    onEvent(payload);
                }
            } catch (error) {
                console.error('解析 SSE 失败', error);
            }
        };
        this.eventSource.onerror = () => {
            if (typeof onOffline === 'function') {
                onOffline();
            }
        };
    }

    closeStream() {
        if (this.eventSource) {
            this.eventSource.close();
            this.eventSource = null;
        }
    }

    async sendChat(text) {
        const response = await fetch(this.buildUrl('/chat'), {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                client_id: this.clientId,
                text,
            }),
        });
        return response.json();
    }

    async postAction(action, { fields = {}, files = {} } = {}) {
        const hasFiles = Object.keys(files).length > 0;

        if (hasFiles) {
            const body = new FormData();
            body.append('client_id', this.clientId);
            Object.entries(fields).forEach(([key, value]) => {
                if (value !== undefined && value !== null) {
                    body.append(key, String(value));
                }
            });
            Object.entries(files).forEach(([key, value]) => {
                if (value) {
                    body.append(key, value);
                }
            });

            const response = await fetch(this.buildUrl(`/actions/${action}`), {
                method: 'POST',
                body,
            });
            return response.json();
        }

        const response = await fetch(this.buildUrl(`/actions/${action}`), {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                client_id: this.clientId,
                ...fields,
            }),
        });
        return response.json();
    }

    async downloadResult() {
        const response = await fetch(this.buildUrl('/download', { client_id: this.clientId }));
        const contentType = response.headers.get('Content-Type') || '';

        if (!response.ok || contentType.includes('application/json')) {
            const payload = await response.json().catch(() => ({}));
            return {
                ok: false,
                error: payload.message || payload.error || '下载失败',
            };
        }

        const blob = await response.blob();
        const disposition = response.headers.get('Content-Disposition') || '';
        const match = disposition.match(/filename="([^"]+)"/i);
        const filename = match ? match[1] : 'result.xlsx';

        return {
            ok: true,
            blob,
            filename,
        };
    }
}

export class ChatFeed {
    constructor({ container, assistantLabel = 'agent', userLabel = '你' } = {}) {
        this.container = container;
        this.assistantLabel = assistantLabel;
        this.userLabel = userLabel;
        this.renderedMessages = new Map();
    }

    renderHistory(history = []) {
        this.container.innerHTML = '';
        this.renderedMessages.clear();
        history.forEach((message) => this.renderMessage(message));
        this.scrollToBottom();
    }

    handleEvent(event) {
        if (event.type === 'message' && event.message) {
            this.renderMessage(event.message);
            this.scrollToBottom();
            return true;
        }

        if (event.type === 'patch') {
            this.appendMessageText(event.message_id, event.text || '');
            this.scrollToBottom();
            return true;
        }

        return false;
    }

    addLocalAssistantMessage(text, kind = 'error') {
        this.renderMessage({
            id: `local-${Date.now()}-${Math.random()}`,
            role: 'assistant',
            kind,
            text,
            created_at: new Date().toLocaleString('zh-CN', { hour12: false }),
        });
        this.scrollToBottom();
    }

    renderMessage(message) {
        if (!message || this.renderedMessages.has(message.id)) {
            return;
        }

        const wrapper = document.createElement('div');
        wrapper.className = `chat-message ${message.role === 'user' ? 'user' : message.kind === 'status' ? 'system' : 'assistant'}`;
        wrapper.dataset.messageId = message.id;

        const bubble = document.createElement('div');
        bubble.className = `bubble ${this.resolveBubbleKind(message)}`.trim();

        const meta = document.createElement('span');
        meta.className = 'meta';
        meta.textContent = this.buildMeta(message);

        const text = document.createElement('div');
        text.className = 'text';
        text.textContent = message.text || '';

        bubble.appendChild(meta);
        bubble.appendChild(text);
        wrapper.appendChild(bubble);
        this.container.appendChild(wrapper);

        this.renderedMessages.set(message.id, text);
    }

    appendMessageText(messageId, delta) {
        const target = this.renderedMessages.get(messageId);
        if (!target) {
            return;
        }
        target.textContent += delta;
    }

    buildMeta(message) {
        const label = message.role === 'user' ? this.userLabel : this.assistantLabel;
        return `${label} · ${message.created_at || ''}`.trim();
    }

    resolveBubbleKind(message) {
        if (message.kind === 'reasoning') {
            return 'reasoning';
        }
        if (message.kind === 'status') {
            return 'status';
        }
        if (message.kind === 'error') {
            return 'error';
        }
        return '';
    }

    scrollToBottom() {
        this.container.scrollTop = this.container.scrollHeight;
    }
}

export function triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 500);
}
