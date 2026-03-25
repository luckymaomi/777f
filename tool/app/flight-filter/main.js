let workbook = null;
let flightNumbers = new Set();
let processedWorkbook = null;
let originalFileName = '';
let matchedRowsData = [];

document.addEventListener('DOMContentLoaded', function() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    
    document.getElementById('dateInput').value = `${year}-${month}-${day}`;
    
    document.getElementById('fileInput').addEventListener('change', handleFileUpload);
    document.getElementById('addBtn').addEventListener('click', addFlights);
    document.getElementById('clearBtn').addEventListener('click', clearFlights);
    document.getElementById('processBtn').addEventListener('click', processData);
    document.getElementById('downloadLink').addEventListener('click', function(e) {
        e.preventDefault();
        downloadFile();
    });
    
    document.getElementById('flightInput').addEventListener('keypress', function(e) {
        if (e.key === 'Enter') {
            addFlights();
        }
    });
});

function handleFileUpload(e) {
    const file = e.target.files[0];
    if (!file) return;
    
    originalFileName = file.name.replace(/\.(xlsx|xls)$/i, '');
    
    const reader = new FileReader();
    reader.onload = function(e) {
        try {
            const data = new Uint8Array(e.target.result);
            workbook = XLSX.read(data, { type: 'array', cellDates: true });
            
            const sheetName = workbook.SheetNames[0];
            const worksheet = workbook.Sheets[sheetName];
            const range = XLSX.utils.decode_range(worksheet['!ref'] || 'A1');
            const dataRows = range.e.r;
            
            showStatus('fileStatus', `已加载: ${file.name}，共 ${dataRows} 行数据`, 'success');
        } catch (error) {
            showStatus('fileStatus', '文件加载失败: ' + error.message, 'error');
        }
    };
    reader.readAsArrayBuffer(file);
}

function addFlights() {
    const input = document.getElementById('flightInput');
    const value = input.value.trim();
    
    if (!value) {
        showStatus('processStatus', '请输入航班号', 'error');
        return;
    }
    
    const flights = value.split(/[,，]/).map(f => f.trim()).filter(f => f);
    let added = 0;
    
    flights.forEach(flight => {
        if (/^\d{4}$/.test(flight)) {
            flightNumbers.add(flight);
            added++;
        } else {
            showStatus('processStatus', '航班号格式错误: ' + flight + '（应为4位数字）', 'error');
        }
    });
    
    input.value = '';
    updateFlightTags();
    
    if (added > 0) {
        showStatus('processStatus', `当前共 ${flightNumbers.size} 个航班号`, 'success');
    }
}

function updateFlightTags() {
    const container = document.getElementById('flightTags');
    container.innerHTML = '';
    
    if (flightNumbers.size === 0) {
        container.innerHTML = '<div style="color: #6c757d; padding: 8px;">暂无航班号</div>';
        return;
    }
    
    flightNumbers.forEach(flight => {
        const tag = document.createElement('div');
        tag.className = 'flight-tag';
        tag.innerHTML = `
            <span>${flight}</span>
            <span class="remove" onclick="removeFlight('${flight}')">×</span>
        `;
        container.appendChild(tag);
    });
}

function removeFlight(flight) {
    flightNumbers.delete(flight);
    updateFlightTags();
    showStatus('processStatus', '已移除航班号: ' + flight, 'info');
}

function clearFlights() {
    flightNumbers.clear();
    updateFlightTags();
    document.getElementById('flightInput').value = '';
    showStatus('processStatus', '已清空所有航班号', 'info');
}

function showStatus(id, msg, type) {
    const el = document.getElementById(id);
    el.textContent = msg;
    el.className = 'status status-' + type;
}

function processData() {
    if (!workbook) {
        showStatus('processStatus', '请先上传Excel文件', 'error');
        return;
    }
    
    if (flightNumbers.size === 0) {
        showStatus('processStatus', '请至少添加一个航班号', 'error');
        return;
    }
    
    const cutoffDateStr = document.getElementById('dateInput').value;
    if (!cutoffDateStr) {
        showStatus('processStatus', '请选择统计截止日期', 'error');
        return;
    }
    
    showStatus('processStatus', '正在处理数据...', 'info');
    
    try {
        const cutoffDate = new Date(cutoffDateStr);
        cutoffDate.setHours(23, 59, 59, 999);
        
        const sheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[sheetName];
        const range = XLSX.utils.decode_range(worksheet['!ref'] || 'A1');
        
        const matchedRows = new Set();
        const lastFlightRows = new Map();
        const pilotLastRows = new Map();
        const pilotFlightRecords = new Map();
        const pilotFlightMap = new Map();
        const pilotAllRecords = new Map();
        
        for (let R = 1; R <= range.e.r; R++) {
            const pilotNameCell = worksheet[XLSX.utils.encode_cell({r: R, c: 1})];
            const dateCell = worksheet[XLSX.utils.encode_cell({r: R, c: 2})];
            const taskCell = worksheet[XLSX.utils.encode_cell({r: R, c: 3})];
            
            if (!pilotNameCell || !dateCell || !taskCell) continue;
            
            const pilotName = String(pilotNameCell.v || '').trim();
            const task = String(taskCell.v || '');
            
            let rowDate;
            if (dateCell.t === 'd') {
                rowDate = dateCell.v;
            } else {
                try {
                    rowDate = new Date(dateCell.v);
                } catch (e) {
                    continue;
                }
            }
            
            if (rowDate > cutoffDate) continue;
            
            const matchedFlights = [];
            flightNumbers.forEach(flight => {
                if (task.includes(flight)) {
                    matchedFlights.push(flight);
                }
            });
            
            if (matchedFlights.length > 0) {
                matchedRows.add(R);
                
                if (!pilotAllRecords.has(pilotName)) {
                    pilotAllRecords.set(pilotName, []);
                }
                pilotAllRecords.get(pilotName).push({
                    row: R,
                    date: rowDate
                });
                
                matchedFlights.forEach(flight => {
                    const key = `${pilotName}|${flight}`;
                    
                    if (!pilotFlightRecords.has(key)) {
                        pilotFlightRecords.set(key, []);
                    }
                    
                    pilotFlightRecords.get(key).push({
                        row: R,
                        date: rowDate
                    });
                    
                    if (!pilotFlightMap.has(pilotName)) {
                        pilotFlightMap.set(pilotName, new Set());
                    }
                    pilotFlightMap.get(pilotName).add(flight);
                });
            }
        }
        
        pilotFlightRecords.forEach((records, key) => {
            records.sort((a, b) => b.date - a.date);
            lastFlightRows.set(key, records[0].row);
        });
        
        pilotAllRecords.forEach((records, pilotName) => {
            records.sort((a, b) => b.date - a.date);
            pilotLastRows.set(pilotName, records[0].row);
        });
        
        const noRecordInfo = [];
        pilotFlightMap.forEach((flights, pilotName) => {
            const missingFlights = [];
            flightNumbers.forEach(flight => {
                if (!flights.has(flight)) {
                    missingFlights.push(flight);
                }
            });
            
            if (missingFlights.length > 0) {
                noRecordInfo.push([pilotName, missingFlights.join('、')]);
            }
        });
        
        createResultWorkbook(worksheet, range, matchedRows, lastFlightRows, pilotLastRows, noRecordInfo, sheetName);
        
        displayResults(worksheet, matchedRows, lastFlightRows, pilotLastRows);
        
        showStatus('processStatus', '数据处理完成', 'success');
        document.getElementById('resultSection').style.display = 'block';
        
    } catch (error) {
        showStatus('processStatus', '处理失败: ' + error.message, 'error');
        console.error(error);
    }
}

function createResultWorkbook(sourceSheet, range, matchedRows, lastFlightRows, pilotLastRows, noRecordInfo, originalSheetName) {
    processedWorkbook = XLSX.utils.book_new();
    
    const newSheet = {};
    
    for (let R = 0; R <= range.e.r; R++) {
        for (let C = 0; C <= range.e.c; C++) {
            const addr = XLSX.utils.encode_cell({r: R, c: C});
            const sourceCell = sourceSheet[addr];
            
            if (!sourceCell) continue;
            
            let cellStyle = sourceCell.s || {};
            
            if (R > 0) {
                let isPilotLast = false;
                pilotLastRows.forEach(lastRow => {
                    if (lastRow === R) {
                        isPilotLast = true;
                    }
                });
                
                let isLastFlight = false;
                lastFlightRows.forEach(lastRow => {
                    if (lastRow === R) {
                        isLastFlight = true;
                    }
                });
                
                if (isPilotLast) {
                    cellStyle = {
                        fill: { patternType: "solid", fgColor: { rgb: "CCE5FF" } },
                        alignment: { horizontal: "left", vertical: "center" },
                        border: {
                            top: {style: "thin", color: {rgb: "000000"}},
                            bottom: {style: "thin", color: {rgb: "000000"}},
                            left: {style: "thin", color: {rgb: "000000"}},
                            right: {style: "thin", color: {rgb: "000000"}}
                        }
                    };
                } else if (isLastFlight) {
                    cellStyle = {
                        fill: { patternType: "solid", fgColor: { rgb: "FFCCCC" } },
                        alignment: { horizontal: "left", vertical: "center" },
                        border: {
                            top: {style: "thin", color: {rgb: "000000"}},
                            bottom: {style: "thin", color: {rgb: "000000"}},
                            left: {style: "thin", color: {rgb: "000000"}},
                            right: {style: "thin", color: {rgb: "000000"}}
                        }
                    };
                } else if (matchedRows.has(R)) {
                    cellStyle = {
                        fill: { patternType: "solid", fgColor: { rgb: "FFFFCC" } },
                        alignment: { horizontal: "left", vertical: "center" },
                        border: {
                            top: {style: "thin", color: {rgb: "000000"}},
                            bottom: {style: "thin", color: {rgb: "000000"}},
                            left: {style: "thin", color: {rgb: "000000"}},
                            right: {style: "thin", color: {rgb: "000000"}}
                        }
                    };
                }
            }
            
            newSheet[addr] = {
                v: sourceCell.v,
                t: sourceCell.t || 's',
                s: cellStyle
            };
        }
    }
    
    newSheet['!ref'] = sourceSheet['!ref'];
    if (sourceSheet['!cols']) newSheet['!cols'] = sourceSheet['!cols'];
    if (sourceSheet['!rows']) newSheet['!rows'] = sourceSheet['!rows'];
    
    XLSX.utils.book_append_sheet(processedWorkbook, newSheet, originalSheetName);
    
    if (noRecordInfo.length > 0) {
        const noRecordData = [
            ['中文名', '无记录航班号'],
            ...noRecordInfo
        ];
        const wsNoRecord = XLSX.utils.aoa_to_sheet(noRecordData);
        wsNoRecord['!cols'] = [{ wch: 15 }, { wch: 30 }];
        XLSX.utils.book_append_sheet(processedWorkbook, wsNoRecord, '无记录说明');
    }
}

function displayResults(worksheet, matchedRows, lastFlightRows, pilotLastRows) {
    const tbody = document.getElementById('resultTableBody');
    tbody.innerHTML = '';
    
    matchedRowsData = [];
    
    matchedRows.forEach(rowNum => {
        const employeeIdCell = worksheet[XLSX.utils.encode_cell({r: rowNum, c: 0})];
        const pilotNameCell = worksheet[XLSX.utils.encode_cell({r: rowNum, c: 1})];
        const dateCell = worksheet[XLSX.utils.encode_cell({r: rowNum, c: 2})];
        const taskCell = worksheet[XLSX.utils.encode_cell({r: rowNum, c: 3})];
        
        let colorClass = 'row-yellow';
        let isPilotLast = false;
        pilotLastRows.forEach(lastRow => {
            if (lastRow === rowNum) {
                isPilotLast = true;
            }
        });
        
        let isLastFlight = false;
        lastFlightRows.forEach(lastRow => {
            if (lastRow === rowNum) {
                isLastFlight = true;
            }
        });
        
        if (isPilotLast) {
            colorClass = 'row-blue';
        } else if (isLastFlight) {
            colorClass = 'row-red';
        }
        
        matchedRowsData.push({
            rowNum: rowNum + 1,
            employeeId: employeeIdCell ? employeeIdCell.v : '',
            pilotName: pilotNameCell ? pilotNameCell.v : '',
            date: dateCell ? dateCell.v : '',
            task: taskCell ? taskCell.v : '',
            colorClass: colorClass
        });
    });
    
    matchedRowsData.sort((a, b) => a.rowNum - b.rowNum);
    
    matchedRowsData.forEach(data => {
        const tr = document.createElement('tr');
        tr.className = data.colorClass;
        tr.innerHTML = `
            <td>${data.rowNum}</td>
            <td>${data.employeeId}</td>
            <td>${data.pilotName}</td>
            <td>${data.date}</td>
            <td>${data.task}</td>
        `;
        tbody.appendChild(tr);
    });
}

function downloadFile() {
    if (!processedWorkbook) {
        showStatus('processStatus', '没有可下载的文件', 'error');
        return;
    }
    
    const now = new Date();
    const dateStr = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    const fileName = `${originalFileName}_标色结果_${dateStr}.xlsx`;
    
    XLSX.writeFile(processedWorkbook, fileName);
    showStatus('processStatus', '文件已下载: ' + fileName, 'success');
}
