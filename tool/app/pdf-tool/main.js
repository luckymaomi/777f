// PDF工具箱
const { PDFDocument } = PDFLib;

// 初始化
document.addEventListener('DOMContentLoaded', function() {
    pdfjsLib.GlobalWorkerOptions.workerSrc = '../../../libs/pdf.worker.min.js';
    initExtract();
    initMerge();
    initPdf2Img();
    initImg2Pdf();
});

// ==================== 页面提取 ====================
const extractState = { files: [], nextId: 1 };

function initExtract() {
    setupUpload('extractUpload', 'extractInput', addExtractFiles, true);
}

async function addExtractFiles(files) {
    const fileArr = Array.isArray(files) ? files : [files];
    const autoLoad = document.getElementById('autoLoadPreview').checked;
    const newFileIds = [];
    
    // 先添加所有文件到状态中
    for (const file of fileArr) {
        if (file.type !== 'application/pdf') continue;
        try {
            const ab = await file.arrayBuffer();
            const pdfDoc = await pdfjsLib.getDocument({ data: ab.slice(0) }).promise;
            const fileId = extractState.nextId++;
            extractState.files.push({
                id: fileId,
                name: file.name,
                baseName: file.name.replace(/\.pdf$/i, ''),
                arrayBuffer: ab,
                pdfDoc: pdfDoc,
                pageCount: pdfDoc.numPages,
                selected: new Set(),
                lastClicked: null,
                previewLoaded: false
            });
            newFileIds.push(fileId);
        } catch (err) {
            alert(`无法读取 ${file.name}: ${err.message}`);
        }
    }
    
    // 渲染一次列表
    renderExtractList();
    
    // 如果勾选了自动加载，依次加载每个新文件的预览
    if (autoLoad) {
        const presetRange = document.getElementById('presetRange').value.trim();
        
        for (const fileId of newFileIds) {
            // 加载预览
            await startRenderPreview(fileId);
            
            // 如果有预选范围，应用到该文件
            if (presetRange) {
                const rangeInput = document.getElementById(`extractRange_${fileId}`);
                if (rangeInput) {
                    rangeInput.value = presetRange;
                    applyExtractRange(fileId);
                }
            }
        }
    }
}

function renderExtractList() {
    const list = document.getElementById('extractFileList');
    list.innerHTML = extractState.files.map(f => `
        <div class="extract-file-card" data-id="${f.id}">
            <div class="card-header">
                <div class="file-title">${f.name}</div>
                <span class="badge bg-secondary">${f.pageCount}页</span>
                <button class="btn btn-sm btn-outline-danger" onclick="removeExtractFile(${f.id})">×</button>
            </div>
            <div class="controls">
                <input type="text" id="extractRange_${f.id}" class="form-control form-control-sm" style="width:200px" placeholder="页码如: 1,3,5-10">
                <button class="btn btn-sm btn-outline-secondary" onclick="applyExtractRange(${f.id})">应用范围</button>
                <button class="btn btn-sm btn-outline-secondary" onclick="extractSelectAll(${f.id})">全选</button>
                <button class="btn btn-sm btn-outline-secondary" onclick="extractSelectNone(${f.id})">清空</button>
                <span class="text-muted small" id="extractCount_${f.id}"></span>
                <button class="btn btn-sm btn-outline-primary" id="loadPreviewBtn_${f.id}" onclick="startRenderPreview(${f.id})">加载预览</button>
                <input type="text" id="extractFileName_${f.id}" class="form-control form-control-sm ms-auto" style="width:200px" value="${f.baseName}_提取">
                <button class="btn btn-sm btn-primary" onclick="doExtract(${f.id})">提取选中页面</button>
            </div>
            <div id="extractGrid_${f.id}" class="preview-grid"></div>
        </div>
    `).join('');
    
    // 为每个范围输入框添加失焦事件，支持点击其他区域自动应用
    extractState.files.forEach(f => {
        const rangeInput = document.getElementById(`extractRange_${f.id}`);
        if (rangeInput) {
            rangeInput.addEventListener('blur', () => applyExtractRange(f.id));
        }
    });
}

function removeExtractFile(id) {
    extractState.files = extractState.files.filter(f => f.id !== id);
    renderExtractList();
}

function applyExtractRange(fileId) {
    const file = extractState.files.find(f => f.id === fileId);
    if (!file) return;
    const rangeInput = document.getElementById(`extractRange_${fileId}`);
    if (rangeInput) {
        file.selected = new Set(parseRange(rangeInput.value, file.pageCount));
        syncExtractUI(fileId);
    }
}

async function startRenderPreview(fileId) {
    const file = extractState.files.find(f => f.id === fileId);
    if (!file) return;
    
    const btn = document.getElementById(`loadPreviewBtn_${fileId}`);
    const grid = document.getElementById(`extractGrid_${fileId}`);
    const info = document.getElementById('extractInfo');
    
    btn.disabled = true;
    btn.textContent = '加载中...';
    info.className = 'status-bar'; info.classList.remove('hidden');
    grid.innerHTML = '';
    
    try {
        for (let i = 1; i <= file.pageCount; i++) {
            info.textContent = `${file.name} - 渲染 ${i}/${file.pageCount}...`;
            btn.textContent = `加载中 ${i}/${file.pageCount}`;
            
            const page = await file.pdfDoc.getPage(i);
            const viewport = page.getViewport({ scale: 0.3 });
            const canvas = document.createElement('canvas');
            canvas.width = viewport.width;
            canvas.height = viewport.height;
            await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
            
            const div = document.createElement('div');
            div.className = 'preview-page';
            div.dataset.page = i;
            div.dataset.fileId = fileId;
            div.innerHTML = `<div class="page-label">${i}</div>`;
            div.insertBefore(canvas, div.firstChild);
            div.onclick = e => handleExtractClick(fileId, i, e);
            div.ondblclick = () => showHighResPreview(fileId, i);
            grid.appendChild(div);
        }
        
        file.previewLoaded = true;
        btn.textContent = '预览已加载';
        info.textContent = `${file.name} - 预览加载完成`;
        syncExtractUI(fileId);
    } catch (err) {
        info.className = 'status-bar error';
        info.textContent = `${file.name} - 加载失败: ${err.message}`;
        btn.disabled = false;
        btn.textContent = '加载预览';
    }
}

function handleExtractClick(fileId, page, e) {
    const file = extractState.files.find(f => f.id === fileId);
    if (!file) return;
    
    if (e.shiftKey && file.lastClicked) {
        const [a, b] = [file.lastClicked, page].sort((x, y) => x - y);
        for (let i = a; i <= b; i++) file.selected.add(i);
    } else if (e.ctrlKey || e.metaKey) {
        file.selected.has(page) ? file.selected.delete(page) : file.selected.add(page);
    } else {
        file.selected.clear();
        file.selected.add(page);
    }
    file.lastClicked = page;
    syncExtractUI(fileId);
}

function syncExtractUI(fileId) {
    const file = extractState.files.find(f => f.id === fileId);
    if (!file) return;
    
    const grid = document.getElementById(`extractGrid_${fileId}`);
    if (grid) {
        grid.querySelectorAll('.preview-page').forEach(el => {
            el.classList.toggle('selected', file.selected.has(parseInt(el.dataset.page)));
        });
    }
    
    const rangeInput = document.getElementById(`extractRange_${fileId}`);
    if (rangeInput) {
        rangeInput.value = formatRange(file.selected);
    }
    
    const countSpan = document.getElementById(`extractCount_${fileId}`);
    if (countSpan) {
        countSpan.textContent = file.selected.size > 0 ? `已选${file.selected.size}页` : '';
    }
}

function extractSelectAll(fileId) {
    const file = extractState.files.find(f => f.id === fileId);
    if (!file) return;
    for (let i = 1; i <= file.pageCount; i++) file.selected.add(i);
    syncExtractUI(fileId);
}

function extractSelectNone(fileId) {
    const file = extractState.files.find(f => f.id === fileId);
    if (!file) return;
    file.selected.clear();
    syncExtractUI(fileId);
}

async function doExtract(fileId) {
    const file = extractState.files.find(f => f.id === fileId);
    if (!file) return;
    
    const pages = file.selected.size > 0 
        ? Array.from(file.selected).sort((a, b) => a - b) 
        : Array.from({ length: file.pageCount }, (_, i) => i + 1);
    
    if (pages.length === 0) { alert('请选择页面'); return; }
    
    const info = document.getElementById('extractInfo');
    info.className = 'status-bar'; info.classList.remove('hidden');
    info.textContent = `${file.name} - 提取中...`;
    
    try {
        const srcDoc = await PDFDocument.load(file.arrayBuffer);
        const newDoc = await PDFDocument.create();
        const copied = await newDoc.copyPages(srcDoc, pages.map(p => p - 1));
        copied.forEach(p => newDoc.addPage(p));
        
        const bytes = await newDoc.save();
        const customName = document.getElementById(`extractFileName_${fileId}`).value.trim();
        const fileName = customName 
            ? (customName.endsWith('.pdf') ? customName : customName + '.pdf') 
            : `${file.baseName}_提取.pdf`;
        download(new Blob([bytes], { type: 'application/pdf' }), fileName);
        info.textContent = `${file.name} - 已提取${pages.length}页`;
    } catch (err) {
        info.className = 'status-bar error';
        info.textContent = `${file.name} - 提取失败: ${err.message}`;
    }
}

async function showHighResPreview(fileId, pageNum) {
    const file = extractState.files.find(f => f.id === fileId);
    if (!file) return;
    
    try {
        const page = await file.pdfDoc.getPage(pageNum);
        const viewport = page.getViewport({ scale: 2 }); // 高清预览使用2倍缩放
        const canvas = document.getElementById('previewCanvas');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        
        await page.render({ 
            canvasContext: canvas.getContext('2d'), 
            viewport 
        }).promise;
        
        document.getElementById('previewModalTitle').textContent = `${file.name} - 第${pageNum}页`;
        const modal = new bootstrap.Modal(document.getElementById('previewModal'));
        modal.show();
    } catch (err) {
        alert(`加载高清预览失败: ${err.message}`);
    }
}

// ==================== PDF合并 ====================
const mergeState = { files: [], nextId: 1 };

function initMerge() {
    setupUpload('mergeUpload', 'mergeInput', addMergeFiles, true);
}

async function addMergeFiles(files) {
    for (const file of files) {
        if (file.type !== 'application/pdf') continue;
        try {
            const ab = await file.arrayBuffer();
            const doc = await PDFDocument.load(ab);
            mergeState.files.push({
                id: mergeState.nextId++,
                name: file.name,
                size: file.size,
                pageCount: doc.getPageCount(),
                arrayBuffer: ab
            });
        } catch (err) {
            alert(`无法读取 ${file.name}`);
        }
    }
    renderMergeList();
}

function renderMergeList() {
    const list = document.getElementById('mergeList');
    list.innerHTML = mergeState.files.map((f, i) => `
        <div class="file-item" draggable="true" data-id="${f.id}">
            <span class="drag-handle">⋮⋮</span>
            <div class="file-info">
                <div class="file-name">${f.name}</div>
                <div class="file-meta">${f.pageCount}页 · ${formatSize(f.size)}</div>
            </div>
            <button class="btn btn-sm btn-outline-danger" onclick="removeMergeFile(${f.id})">×</button>
        </div>
    `).join('');
    
    document.getElementById('mergeActions').classList.toggle('hidden', mergeState.files.length === 0);
    initDragSort(list, mergeState.files);
}

function removeMergeFile(id) {
    mergeState.files = mergeState.files.filter(f => f.id !== id);
    renderMergeList();
}
function clearMergeList() {
    mergeState.files = [];
    renderMergeList();
    document.getElementById('mergeStatus').classList.add('hidden');
}

async function doMerge() {
    if (mergeState.files.length < 2) { alert('请至少添加2个PDF'); return; }
    
    const status = document.getElementById('mergeStatus');
    status.className = 'status-bar'; status.classList.remove('hidden');
    status.textContent = '合并中...';
    
    try {
        const merged = await PDFDocument.create();
        let totalPages = 0;
        
        for (const f of mergeState.files) {
            const src = await PDFDocument.load(f.arrayBuffer);
            const pages = await merged.copyPages(src, src.getPageIndices());
            pages.forEach(p => merged.addPage(p));
            totalPages += pages.length;
        }
        
        const bytes = await merged.save();
        download(new Blob([bytes], { type: 'application/pdf' }), `merged_${mergeState.files.length}files.pdf`);
        status.textContent = `已合并${mergeState.files.length}个文件，共${totalPages}页`;
    } catch (err) {
        status.className = 'status-bar error';
        status.textContent = '合并失败: ' + err.message;
    }
}

// ==================== PDF转图片 ====================
const pdf2imgState = { files: [], nextId: 1 };

function initPdf2Img() {
    setupUpload('pdf2imgUpload', 'pdf2imgInput', addPdf2ImgFiles, true);
}

async function addPdf2ImgFiles(files) {
    const fileArr = Array.isArray(files) ? files : [files];
    for (const file of fileArr) {
        if (file.type !== 'application/pdf') continue;
        const ab = await file.arrayBuffer();
        pdf2imgState.files.push({
            id: pdf2imgState.nextId++,
            name: file.name,
            baseName: file.name.replace(/\.pdf$/i, ''),
            size: file.size,
            arrayBuffer: ab
        });
    }
    renderPdf2ImgList();
}

function renderPdf2ImgList() {
    const list = document.getElementById('pdf2imgList');
    list.innerHTML = pdf2imgState.files.map(f => `
        <div class="file-item" data-id="${f.id}">
            <div class="file-info">
                <div class="file-name">${f.name}</div>
                <div class="file-meta">${formatSize(f.size)}</div>
            </div>
            <button class="btn btn-sm btn-outline-danger" onclick="removePdf2ImgFile(${f.id})">×</button>
        </div>
    `).join('');
    document.getElementById('pdf2imgOptions').classList.toggle('hidden', pdf2imgState.files.length === 0);
}

function removePdf2ImgFile(id) {
    pdf2imgState.files = pdf2imgState.files.filter(f => f.id !== id);
    renderPdf2ImgList();
}

function clearPdf2ImgList() {
    pdf2imgState.files = [];
    renderPdf2ImgList();
    document.getElementById('pdf2imgInfo').classList.add('hidden');
    document.getElementById('pdf2imgGrid').innerHTML = '';
}

async function doPdf2Img() {
    if (pdf2imgState.files.length === 0) return;
    
    const format = document.getElementById('imgFormat').value;
    const scale = parseFloat(document.getElementById('imgScale').value);
    const info = document.getElementById('pdf2imgInfo');
    const grid = document.getElementById('pdf2imgGrid');
    info.className = 'status-bar'; info.classList.remove('hidden');
    grid.innerHTML = '';
    
    const zip = new JSZip();
    const isSingle = pdf2imgState.files.length === 1;
    
    try {
        for (let fi = 0; fi < pdf2imgState.files.length; fi++) {
            const f = pdf2imgState.files[fi];
            info.textContent = `处理 ${f.name} (${fi + 1}/${pdf2imgState.files.length})...`;
            
            const pdfDoc = await pdfjsLib.getDocument({ data: f.arrayBuffer.slice(0) }).promise;
            const folder = isSingle ? zip : zip.folder(f.baseName);
            
            for (let i = 1; i <= pdfDoc.numPages; i++) {
                info.textContent = `${f.name} - 第${i}/${pdfDoc.numPages}页`;
                
                const page = await pdfDoc.getPage(i);
                const viewport = page.getViewport({ scale });
                const canvas = document.createElement('canvas');
                canvas.width = viewport.width;
                canvas.height = viewport.height;
                await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
                
                const dataUrl = canvas.toDataURL(`image/${format}`, 0.92);
                const ext = format === 'jpeg' ? 'jpg' : 'png';
                const imgName = `${f.baseName}_page${i}.${ext}`;
                folder.file(imgName, dataUrl.split(',')[1], { base64: true });
                
                // 单文件时显示预览
                if (isSingle) {
                    const item = document.createElement('div');
                    item.className = 'result-item';
                    item.innerHTML = `
                        <img src="${dataUrl}">
                        <div class="item-footer">
                            <span>第${i}页</span>
                            <a href="${dataUrl}" download="${imgName}">下载</a>
                        </div>
                    `;
                    grid.appendChild(item);
                }
            }
        }
        
        info.textContent = '打包下载中...';
        const blob = await zip.generateAsync({ type: 'blob' });
        const zipName = isSingle ? `${pdf2imgState.files[0].baseName}_images.zip` : `pdf_images_${pdf2imgState.files.length}files.zip`;
        download(blob, zipName);
        info.textContent = `转换完成，已下载zip`;
    } catch (err) {
        info.className = 'status-bar error';
        info.textContent = '转换失败: ' + err.message;
    }
}

// 删除旧的 downloadImagesZip 函数

// ==================== 图片转PDF ====================
const img2pdfState = { images: [], nextId: 1 };

function initImg2Pdf() {
    setupUpload('img2pdfUpload', 'img2pdfInput', addImg2PdfFiles, true);
}

async function addImg2PdfFiles(files) {
    for (const file of files) {
        if (!file.type.startsWith('image/')) continue;
        const dataUrl = await readFileAsDataUrl(file);
        img2pdfState.images.push({
            id: img2pdfState.nextId++,
            name: file.name,
            size: file.size,
            type: file.type,
            dataUrl
        });
    }
    renderImg2PdfList();
}

function renderImg2PdfList() {
    const list = document.getElementById('img2pdfList');
    list.innerHTML = img2pdfState.images.map(img => `
        <div class="file-item" draggable="true" data-id="${img.id}">
            <span class="drag-handle">⋮⋮</span>
            <img src="${img.dataUrl}" style="width:40px;height:40px;object-fit:cover;border-radius:4px;">
            <div class="file-info">
                <div class="file-name">${img.name}</div>
                <div class="file-meta">${formatSize(img.size)}</div>
            </div>
            <button class="btn btn-sm btn-outline-danger" onclick="removeImg2PdfFile(${img.id})">×</button>
        </div>
    `).join('');
    
    document.getElementById('img2pdfActions').classList.toggle('hidden', img2pdfState.images.length === 0);
    initDragSort(list, img2pdfState.images);
}

function removeImg2PdfFile(id) {
    img2pdfState.images = img2pdfState.images.filter(i => i.id !== id);
    renderImg2PdfList();
}
function clearImg2PdfList() {
    img2pdfState.images = [];
    renderImg2PdfList();
    document.getElementById('img2pdfStatus').classList.add('hidden');
}

async function doImg2Pdf() {
    if (img2pdfState.images.length === 0) { alert('请添加图片'); return; }
    
    const status = document.getElementById('img2pdfStatus');
    status.className = 'status-bar'; status.classList.remove('hidden');
    status.textContent = '生成中...';
    
    try {
        const pdfDoc = await PDFDocument.create();
        
        for (let i = 0; i < img2pdfState.images.length; i++) {
            status.textContent = `处理第${i + 1}/${img2pdfState.images.length}张...`;
            const img = img2pdfState.images[i];
            const bytes = await fetch(img.dataUrl).then(r => r.arrayBuffer());
            
            let embedded;
            if (img.type === 'image/png') {
                embedded = await pdfDoc.embedPng(bytes);
            } else {
                embedded = await pdfDoc.embedJpg(bytes);
            }
            
            const page = pdfDoc.addPage([embedded.width, embedded.height]);
            page.drawImage(embedded, { x: 0, y: 0, width: embedded.width, height: embedded.height });
        }
        
        const pdfBytes = await pdfDoc.save();
        download(new Blob([pdfBytes], { type: 'application/pdf' }), `images_${img2pdfState.images.length}pages.pdf`);
        status.textContent = `已生成${img2pdfState.images.length}页PDF`;
    } catch (err) {
        status.className = 'status-bar error';
        status.textContent = '生成失败: ' + err.message;
    }
}

// ==================== 工具函数 ====================
function setupUpload(areaId, inputId, handler, multiple) {
    const area = document.getElementById(areaId);
    const input = document.getElementById(inputId);
    
    area.onclick = () => input.click();
    area.ondragover = e => { e.preventDefault(); area.classList.add('dragover'); };
    area.ondragleave = () => area.classList.remove('dragover');
    area.ondrop = e => {
        e.preventDefault();
        area.classList.remove('dragover');
        handler(multiple ? Array.from(e.dataTransfer.files) : e.dataTransfer.files[0]);
    };
    input.onchange = e => {
        handler(multiple ? Array.from(e.target.files) : e.target.files[0]);
        input.value = '';
    };
}

function initDragSort(container, dataArray) {
    let dragged = null;
    container.querySelectorAll('[draggable="true"]').forEach(item => {
        item.ondragstart = () => { dragged = item; item.style.opacity = '0.5'; };
        item.ondragend = () => { item.style.opacity = '1'; dragged = null; };
        item.ondragover = e => e.preventDefault();
        item.ondrop = e => {
            e.preventDefault();
            if (dragged && item !== dragged) {
                const fromId = parseInt(dragged.dataset.id);
                const toId = parseInt(item.dataset.id);
                const fromIdx = dataArray.findIndex(x => x.id === fromId);
                const toIdx = dataArray.findIndex(x => x.id === toId);
                if (fromIdx !== -1 && toIdx !== -1) {
                    const [removed] = dataArray.splice(fromIdx, 1);
                    dataArray.splice(toIdx, 0, removed);
                    if (container.id === 'mergeList') renderMergeList();
                    else if (container.id === 'img2pdfList') renderImg2PdfList();
                }
            }
        };
    });
}

function parseRange(str, max) {
    if (!str.trim()) return [];
    const pages = new Set();
    for (const part of str.split(',')) {
        const t = part.trim();
        if (!t) continue;
        if (t.includes('-')) {
            const [a, b] = t.split('-').map(s => parseInt(s.trim()));
            if (!isNaN(a) && !isNaN(b)) {
                for (let i = Math.max(1, a); i <= Math.min(max, b); i++) pages.add(i);
            }
        } else {
            const n = parseInt(t);
            if (!isNaN(n) && n >= 1 && n <= max) pages.add(n);
        }
    }
    return Array.from(pages).sort((a, b) => a - b);
}

function formatRange(set) {
    if (set.size === 0) return '';
    const sorted = Array.from(set).sort((a, b) => a - b);
    const ranges = [];
    let start = sorted[0], end = sorted[0];
    for (let i = 1; i <= sorted.length; i++) {
        if (i < sorted.length && sorted[i] === end + 1) {
            end = sorted[i];
        } else {
            ranges.push(start === end ? String(start) : `${start}-${end}`);
            if (i < sorted.length) start = end = sorted[i];
        }
    }
    return ranges.join(',');
}

function formatSize(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}

function download(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
}
