// 工具页面渲染逻辑

let currentCategory = 'common';
let searchKeyword = '';

function getValidCategories() {
    return new Set(['all', ...tools.map(section => section.category)]);
}

function getInitialCategory() {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = (params.get('category') || '').trim();
    return getValidCategories().has(fromQuery) ? fromQuery : 'common';
}

function syncActiveTab() {
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.category === currentCategory);
    });
}

function resolveToolUrl(item) {
    if (item.url) {
        return item.url;
    }
    if (item.entry) {
        return `app/${item.entry}/index.html`;
    }
    return '#';
}

// 渲染工具列表
function renderTools() {
    const container = document.getElementById('toolSections');

    // 收集所有工具
    let allItems = [];
    tools.forEach(section => {
        section.items.forEach(item => {
            allItems.push({ ...item, category: section.category });
        });
    });

    // 按分类筛选
    if (currentCategory !== 'all') {
        allItems = allItems.filter(item => item.category === currentCategory);
    }

    // 搜索筛选
    if (searchKeyword) {
        const keyword = searchKeyword.toLowerCase();
        allItems = allItems.filter(item =>
            item.name.toLowerCase().includes(keyword) ||
            item.desc.toLowerCase().includes(keyword)
        );
    }

    if (allItems.length === 0) {
        container.innerHTML = '<div class="no-result">没有找到匹配的工具</div>';
        return;
    }

    let html = '<div class="tool-list">';
    allItems.forEach(item => {
        html += `<a href="${resolveToolUrl(item)}" target="_blank" class="tool-item">
            <div class="tool-name">${highlightKeyword(item.name)}</div>
            <div class="tool-desc">${highlightKeyword(item.desc)}</div>
        </a>`;
    });
    html += '</div>';

    container.innerHTML = html;
}

// 高亮搜索关键词
function highlightKeyword(text) {
    if (!searchKeyword) return text;
    const regex = new RegExp(`(${searchKeyword})`, 'gi');
    return text.replace(regex, '<mark>$1</mark>');
}

// 标签切换
document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        currentCategory = btn.dataset.category;
        syncActiveTab();
        renderTools();
    });
});

// 搜索功能
const searchInput = document.getElementById('searchInput');
searchInput.addEventListener('input', (e) => {
    searchKeyword = e.target.value.trim();
    renderTools();
});

// 初始化
currentCategory = getInitialCategory();
syncActiveTab();
renderTools();
