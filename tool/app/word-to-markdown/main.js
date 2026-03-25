// Word 转 Markdown (外部图片版本)

let currentMarkdown = '';
let currentHtml = '';
let currentFileName = '';
let imageFiles = []; // 存储图片 { name: 'image1.png', blob: Blob }

document.addEventListener('DOMContentLoaded', function() {
    setupUpload();
    document.getElementById('downloadBtn').addEventListener('click', downloadZip);
    document.getElementById('copyBtn').addEventListener('click', copyMd);
});

function setupUpload() {
    const area = document.getElementById('uploadArea');
    const input = document.getElementById('fileInput');
    area.onclick = () => input.click();
    area.ondragover = e => { e.preventDefault(); area.classList.add('dragover'); };
    area.ondragleave = () => area.classList.remove('dragover');
    area.ondrop = e => { e.preventDefault(); area.classList.remove('dragover'); if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]); };
    input.onchange = e => { if (e.target.files[0]) handleFile(e.target.files[0]); input.value = ''; };
}

function showStatus(msg, type) {
    const el = document.getElementById('statusBar');
    el.textContent = msg;
    el.className = 'status-bar ' + type;
    el.classList.remove('hidden');
}

async function handleFile(file) {
    currentFileName = file.name.replace(/\.[^/.]+$/, '');
    imageFiles = [];
    showStatus('转换中...', 'info');
    
    try {
        const arrayBuffer = await file.arrayBuffer();
        await convert(arrayBuffer);
    } catch (err) {
        showStatus('转换失败: ' + err.message, 'error');
    }
}

async function convert(arrayBuffer) {
    let imageCounter = 0;
    
    // 配置 mammoth 提取图片
    const options = {
        convertImage: mammoth.images.imgElement(async function(image) {
            const imageBuffer = await image.read('base64');
            const extension = image.contentType.split('/')[1] || 'png';
            const imageName = `image${++imageCounter}.${extension}`;
            
            // 将 base64 转为 Blob
            const byteCharacters = atob(imageBuffer);
            const byteNumbers = new Array(byteCharacters.length);
            for (let i = 0; i < byteCharacters.length; i++) {
                byteNumbers[i] = byteCharacters.charCodeAt(i);
            }
            const byteArray = new Uint8Array(byteNumbers);
            const blob = new Blob([byteArray], { type: image.contentType });
            
            // 创建临时 URL 用于预览
            const blobUrl = URL.createObjectURL(blob);
            
            // 保存图片信息
            imageFiles.push({ name: imageName, blob: blob, blobUrl: blobUrl });
            
            // 返回相对路径引用（用于 Markdown）
            return { src: `./assets/${imageName}` };
        })
    };

    // mammoth 转 HTML
    const result = await mammoth.convertToHtml({ arrayBuffer: arrayBuffer }, options);
    currentHtml = result.value;

    // HTML 转 Markdown
    currentMarkdown = htmlToMarkdown(currentHtml);

    // 为预览替换图片路径为 Blob URL
    let previewHtml = currentHtml;
    imageFiles.forEach(img => {
        previewHtml = previewHtml.replace(
            new RegExp(`\\./assets/${img.name}`, 'g'),
            img.blobUrl
        );
    });

    // 显示结果
    document.getElementById('markdownOutput').textContent = currentMarkdown;
    document.getElementById('htmlPreview').innerHTML = previewHtml;
    document.getElementById('resultSection').classList.remove('hidden');

    const imgCount = imageFiles.length;
    const warnings = result.messages.filter(m => m.type === 'warning');
    if (imgCount > 0) {
        showStatus(`转换完成，提取了 ${imgCount} 张图片`, 'success');
    } else if (warnings.length > 0) {
        showStatus('转换完成 (' + warnings.length + ' 个警告)', 'success');
    } else {
        showStatus('转换完成', 'success');
    }
}

// ==================== HTML 转 Markdown ====================

function htmlToMarkdown(html) {
    const doc = new DOMParser().parseFromString('<div>' + html + '</div>', 'text/html');
    const root = doc.body.firstChild;
    return convertNode(root).trim() + '\n';
}

function convertNode(node) {
    if (node.nodeType === Node.TEXT_NODE) {
        return node.textContent;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return '';

    const tag = node.tagName.toLowerCase();
    const children = Array.from(node.childNodes).map(convertNode).join('');

    switch (tag) {
        case 'h1': return '\n# ' + children.trim() + '\n\n';
        case 'h2': return '\n## ' + children.trim() + '\n\n';
        case 'h3': return '\n### ' + children.trim() + '\n\n';
        case 'h4': return '\n#### ' + children.trim() + '\n\n';
        case 'h5': return '\n##### ' + children.trim() + '\n\n';
        case 'h6': return '\n###### ' + children.trim() + '\n\n';
        case 'p': return children.trim() + '\n\n';
        case 'br': return '\n';
        case 'strong':
        case 'b': return '**' + children + '**';
        case 'em':
        case 'i': return '*' + children + '*';
        case 'u': return children;
        case 'a': {
            const href = node.getAttribute('href') || '';
            return '[' + children + '](' + href + ')';
        }
        case 'img': {
            const src = node.getAttribute('src') || '';
            const alt = node.getAttribute('alt') || '图片';
            return '![' + alt + '](' + src + ')';
        }
        case 'ul': return '\n' + convertList(node, false) + '\n';
        case 'ol': return '\n' + convertList(node, true) + '\n';
        case 'li': return children.trim();
        case 'table': return '\n' + convertTable(node) + '\n';
        case 'blockquote': {
            const lines = children.trim().split('\n');
            return '\n' + lines.map(l => '> ' + l).join('\n') + '\n\n';
        }
        case 'code': return '`' + children + '`';
        case 'pre': return '\n```\n' + children.trim() + '\n```\n\n';
        case 'hr': return '\n---\n\n';
        case 'sup': return '^' + children;
        case 'sub': return '~' + children;
        default: return children;
    }
}

function convertList(node, ordered) {
    const items = Array.from(node.children).filter(c => c.tagName.toLowerCase() === 'li');
    return items.map((li, i) => {
        const prefix = ordered ? (i + 1) + '. ' : '- ';
        const content = convertNode(li);
        return prefix + content;
    }).join('\n') + '\n';
}

function convertTable(tableNode) {
    const rows = [];
    tableNode.querySelectorAll('tr').forEach(tr => {
        const cells = [];
        tr.querySelectorAll('th, td').forEach(cell => {
            cells.push(convertNode(cell).trim().replace(/\|/g, '\\|').replace(/\n/g, ' '));
        });
        rows.push(cells);
    });

    if (rows.length === 0) return '';

    const colCount = Math.max(...rows.map(r => r.length));
    rows.forEach(r => { while (r.length < colCount) r.push(''); });

    let md = '| ' + rows[0].join(' | ') + ' |\n';
    md += '| ' + rows[0].map(() => '---').join(' | ') + ' |\n';
    for (let i = 1; i < rows.length; i++) {
        md += '| ' + rows[i].join(' | ') + ' |\n';
    }
    return md;
}

// ==================== 下载 ZIP ====================

async function downloadZip() {
    if (!currentMarkdown) return;
    
    const zip = new JSZip();
    
    // 添加 Markdown 文件
    zip.file(currentFileName + '.md', currentMarkdown);
    
    // 添加图片文件夹
    if (imageFiles.length > 0) {
        const assetsFolder = zip.folder('assets');
        imageFiles.forEach(img => {
            assetsFolder.file(img.name, img.blob);
        });
    }
    
    // 生成并下载 ZIP
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = currentFileName + '.zip';
    a.click();
    URL.revokeObjectURL(url);
}

// ==================== 复制 Markdown ====================

function copyMd() {
    if (!currentMarkdown) return;
    navigator.clipboard.writeText(currentMarkdown).then(() => {
        const btn = document.getElementById('copyBtn');
        btn.textContent = '已复制';
        setTimeout(() => { btn.textContent = '复制 Markdown'; }, 1500);
    }).catch(() => {
        const textarea = document.createElement('textarea');
        textarea.value = currentMarkdown;
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
    });
}
