import {
    AgentPlatformClient,
    ChatFeed,
    normalizeServiceState,
} from './_shared/agent-client.js';

const client = new AgentPlatformClient({ agentId: 'agent' });
const chatFeed = new ChatFeed({
    container: document.getElementById('chatPanel'),
    assistantLabel: 'agent',
});

const chatForm = document.getElementById('chatForm');
const chatInput = document.getElementById('chatInput');
const sendButton = document.getElementById('sendButton');
const statusPill = document.getElementById('statusPill');
const backendTip = document.getElementById('backendTip');
const composerHint = document.getElementById('composerHint');

let serviceState = null;
let isSubmitting = false;

init();

async function init() {
    bindEvents();

    try {
        const state = await client.fetchState();
        chatFeed.renderHistory(state.history || []);
        applyServiceState(state.service || {});
    } catch (error) {
        setOfflineState('请确认后台是否仍在运行');
    }

    client.openStream({
        onOpen: () => {
            if (serviceState?.mode) {
                backendTip.textContent = serviceState.detail || '后台已连接';
                return;
            }
            backendTip.textContent = '后台已连接';
            statusPill.textContent = '已连接';
            statusPill.className = 'status-pill idle';
        },
        onEvent: (event) => {
            if (chatFeed.handleEvent(event)) {
                return;
            }
            if (event.type === 'service_state') {
                applyServiceState(event.service || {});
            }
        },
        onOffline: () => {
            setOfflineState('后台连接已断开，请确认后台是否仍在运行');
        },
    });
}

function bindEvents() {
    chatForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        await sendMessage();
    });

    chatInput.addEventListener('keydown', async (event) => {
        if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            await sendMessage();
        }
    });
}

function applyServiceState(nextState) {
    serviceState = normalizeServiceState(nextState, client.clientId, {
        defaultPlaceholder: '',
        waitingPlaceholder: '',
        busyPlaceholder: '',
    });

    if (!serviceState) {
        return;
    }

    const mode = serviceState.mode || 'idle';
    const isWaiting = Boolean(serviceState.waiting);
    const isBusy = Boolean(serviceState.busy);

    if (mode === 'idle') {
        statusPill.textContent = serviceState.title || '空闲';
        statusPill.className = 'status-pill idle';
    } else if (isWaiting) {
        statusPill.textContent = serviceState.title || '等待回复';
        statusPill.className = 'status-pill waiting';
    } else if (isBusy) {
        statusPill.textContent = serviceState.title || '处理中';
        statusPill.className = 'status-pill running';
    } else {
        statusPill.textContent = serviceState.title || '已连接';
        statusPill.className = 'status-pill idle';
    }

    backendTip.textContent = serviceState.detail || '后台已连接';
    chatInput.removeAttribute('placeholder');
    composerHint.textContent = buildComposerHint(serviceState);

    const shouldDisable = !serviceState.can_send || isSubmitting;
    chatInput.disabled = shouldDisable;
    sendButton.disabled = shouldDisable;
}

function buildComposerHint(state) {
    if (!state.busy) {
        return '直接说人话就行，例如：锁一下某某明天的健康疗养；如果有理由，也可以顺手写上理由';
    }
    if (state.waiting && state.is_owner) {
        return 'agent 正在等你继续回复，直接输入补充信息或处理意见';
    }
    if (state.busy && !state.is_owner) {
        return '当前已有其他任务正在处理，你暂时不能发送新任务';
    }
    return '任务正在处理中，请等待下一步提示';
}

async function sendMessage() {
    const text = chatInput.value.trim();
    if (!text || !serviceState?.can_send || isSubmitting) {
        return;
    }

    isSubmitting = true;
    applyServiceState(serviceState);

    try {
        const result = await client.sendChat(text);
        if (result.accepted) {
            chatInput.value = '';
            return;
        }
        chatFeed.addLocalAssistantMessage(result.reply || '发送失败，请稍后再试。');
    } catch (error) {
        chatFeed.addLocalAssistantMessage(`发送失败：${error}`);
    } finally {
        isSubmitting = false;
        if (serviceState) {
            applyServiceState(serviceState);
        }
    }
}

function setOfflineState(detail) {
    statusPill.textContent = '离线';
    statusPill.className = 'status-pill offline';
    backendTip.textContent = detail;
    chatInput.disabled = true;
    sendButton.disabled = true;
    chatInput.removeAttribute('placeholder');
    composerHint.textContent = '请稍后再试';
}
