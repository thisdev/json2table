const PER_PAGE = 50;

// Helper function: Escapes text before it is written into the table markup
function escapeHtml(text) {
    return String(text).replace(/[&<>"']/g, char => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    }[char]));
}

// Helper function: True for objects that are not arrays and not null
function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Helper function: Formats a leaf value for table display (strings keep their quotes
// so the type stays visible and editable)
function formatLeaf(value) {
    if (value === null) return 'null';
    if (typeof value === 'string') return `"${value}"`;
    return String(value);
}

// Helper function: Names the JSON type of a leaf so the stylesheet can colour it
function leafType(value) {
    if (value === null) return 'null';
    return typeof value;
}

// Helper function: Attributes for a cell or list entry that holds a plain value.
// Containers get nothing, they are edited through the cells nested inside them.
function leafAttrs(value) {
    if (Array.isArray(value) || isPlainObject(value)) return '';
    return ` data-type="${leafType(value)}" contenteditable="true"`;
}

// Helper function: Converts an edited cell text back to its original type
function parseLeaf(text) {
    const value = text.trim();
    if (value === 'null') return null;
    if (value === 'true') return true;
    if (value === 'false') return false;
    if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
        return value.slice(1, -1);
    }
    const number = Number(value);
    if (value !== '' && Number.isFinite(number)) return number;
    return value;
}

// Generates the markup for any value: nested table, list or editable leaf
function renderValue(value) {
    if (Array.isArray(value)) return renderArray(value);
    if (isPlainObject(value)) return `<div class="nested">${renderObject(value)}</div>`;
    return escapeHtml(formatLeaf(value));
}

// Arrays become lists; lists of plain values stay editable as a whole so
// entries can be added or removed, arrays of objects nest a table per entry
function renderArray(array) {
    const allScalar = array.every(item => !Array.isArray(item) && !isPlainObject(item));
    const items = array.map(item => {
        // A list of plain values stays editable as a whole, so its entries only
        // carry the type and not their own contenteditable
        const attrs = allScalar ? ` data-type="${leafType(item)}"` : leafAttrs(item);
        return `<li${attrs}>${renderValue(item)}</li>`;
    }).join('');
    return `<ul class="array-list"${allScalar ? ' contenteditable="true"' : ''}>${items}</ul>`;
}

// Objects become a two row table; the key is kept on the cell so parsing back
// never has to guess from header text
function renderObject(data) {
    const keys = Object.keys(data);
    const head = keys.map(key => `<th>${escapeHtml(key)}</th>`).join('');
    const body = keys.map(key => {
        const value = data[key];
        return `<td data-key="${escapeHtml(key)}"${leafAttrs(value)}>${renderValue(value)}</td>`;
    }).join('');
    return `<table><thead><tr>${head}</tr></thead><tbody><tr>${body}</tr></tbody></table>`;
}

// A top level entry: objects get their key table, arrays and plain values get
// a single "value" column so they survive the round trip as well
function renderItem(item) {
    if (isPlainObject(item)) return renderObject(item);
    return `<table><thead><tr><th>value</th></tr></thead>`
        + `<tbody><tr><td class="value-cell"${leafAttrs(item)}>${renderValue(item)}</td></tr></tbody></table>`;
}

// Reads a single cell or list entry back into a JSON value
function parseValueCell(cell) {
    const nestedTable = cell.querySelector(':scope > .nested > table');
    if (nestedTable) return parseObjectTable(nestedTable);

    const list = cell.querySelector(':scope > ul.array-list');
    if (list) return parseArrayList(list);

    return parseLeaf(cell.textContent);
}

// Reads an object table; only its own body row is used, nested tables are
// handled by the recursion and never leak into this level
function parseObjectTable(table) {
    const obj = {};
    const row = table.tBodies[0] && table.tBodies[0].rows[0];
    if (!row) return obj;

    Array.from(row.cells).forEach(cell => {
        obj[cell.dataset.key] = parseValueCell(cell);
    });
    return obj;
}

// Reads a list back into an array
function parseArrayList(list) {
    return Array.from(list.children)
        .filter(node => node.tagName === 'LI')
        .map(item => parseValueCell(item));
}

// Reads a top level entry
function parseItem(table) {
    const valueCell = table.querySelector(':scope > tbody > tr > td.value-cell');
    if (valueCell) return parseValueCell(valueCell);
    return parseObjectTable(table);
}

// Writes the edits of the currently rendered page back into the full data set,
// so nothing is lost when paging or filtering
function commitVisibleEdits() {
    if (!Array.isArray(window.currentData)) return;

    document.querySelectorAll('#tableContainer .table-wrapper').forEach(wrapper => {
        const index = Number(wrapper.dataset.index);
        const table = wrapper.querySelector(':scope > table');
        if (table && Number.isInteger(index)) {
            window.currentData[index] = parseItem(table);
        }
    });
}

// Pagination and table rendering
function renderTable(data, page = 1, perPage = PER_PAGE) {
    const tableContainer = document.getElementById('tableContainer');
    const pagination = document.getElementById('pagination');
    const totalPages = Math.max(1, Math.ceil(data.length / perPage));
    const currentPage = Math.min(Math.max(1, page), totalPages);
    const start = (currentPage - 1) * perPage;
    const paginatedData = data.slice(start, start + perPage);

    window.currentPage = currentPage;
    // A single entry needs no number, several do
    const numbered = data.length > 1;
    tableContainer.innerHTML = paginatedData.map((item, idx) => {
        const index = start + idx;
        const label = numbered ? ` data-label="#${index + 1}"` : '';
        return `<div class="table-wrapper" data-index="${index}"${label}>${renderItem(item)}</div>`;
    }).join('');

    // Pagination controls
    pagination.innerHTML = '';
    if (data.length > perPage) {
        const goToPage = target => {
            commitVisibleEdits();
            renderTable(window.currentData, target, perPage);
        };

        const prev = document.createElement('button');
        prev.textContent = 'Prev';
        prev.disabled = currentPage === 1;
        prev.addEventListener('click', () => goToPage(currentPage - 1));

        const label = document.createElement('span');
        label.textContent = ` Page ${currentPage} of ${totalPages} `;

        const next = document.createElement('button');
        next.textContent = 'Next';
        next.disabled = currentPage === totalPages;
        next.addEventListener('click', () => goToPage(currentPage + 1));

        pagination.append(prev, label, next);
    }

    filterTable();
}

// Toggle save/export buttons visibility
function toggleButtons(show) {
    const buttons = ['saveFormattedBtn', 'saveMinifiedBtn', 'exportCsvBtn'];
    buttons.forEach(id => document.getElementById(id).style.display = show ? 'inline-block' : 'none');
}

// Convert JSON to table
function convertToTable() {
    const jsonInput = document.getElementById('jsonInput');
    const errorDiv = document.getElementById('error');

    try {
        const data = JSON.parse(jsonInput.value);
        window.currentData = Array.isArray(data) ? data : [data];
        window.originalStructure = data;
        renderTable(window.currentData);
        errorDiv.textContent = '';
        toggleButtons(true);
    } catch (error) {
        errorDiv.textContent = `Invalid JSON: ${error.message}`;
        document.getElementById('tableContainer').innerHTML = '';
        document.getElementById('pagination').innerHTML = '';
        window.currentData = null;
        toggleButtons(false);
    }
}

// Save changes back to JSON
function saveChanges(formatted) {
    const errorDiv = document.getElementById('error');
    if (!window.currentData) {
        errorDiv.textContent = 'No table or original JSON available';
        return;
    }

    commitVisibleEdits();
    const result = Array.isArray(window.originalStructure) ? window.currentData : window.currentData[0];
    document.getElementById('jsonInput').value = JSON.stringify(result, null, formatted ? 2 : 0);
    errorDiv.textContent = '';
}

// Asks the backend whether this email has completed the payment
function checkPaymentStatus(email) {
    return fetch(`check_payment.php?email=${encodeURIComponent(email)}`)
        .then(response => response.json());
}

// Builds the CSV text from the current data set
function buildCsv(rows) {
    // Flatten nested objects, keep arrays as JSON so no information is lost
    const flatten = (obj, prefix = '') => {
        const result = {};
        for (const [key, value] of Object.entries(obj)) {
            const newKey = prefix ? `${prefix}.${key}` : key;
            if (isPlainObject(value)) {
                Object.assign(result, flatten(value, newKey));
            } else {
                result[newKey] = value;
            }
        }
        return result;
    };

    const cell = value => {
        if (value === null || value === undefined) return '';
        if (typeof value === 'object') return JSON.stringify(value);
        return String(value);
    };

    const flatData = rows.map(item => isPlainObject(item) ? flatten(item) : { value: item });
    const columns = [...new Set(flatData.flatMap(Object.keys))];
    const csv = [columns.map(col => `"${col.replace(/"/g, '""')}"`).join(',')];
    flatData.forEach(obj => {
        csv.push(columns.map(col => `"${cell(obj[col]).replace(/"/g, '""')}"`).join(','));
    });
    return csv.join('\n');
}

// Export to CSV with payment check
function exportToCSV() {
    const errorDiv = document.getElementById('error');
    const premiumSection = document.getElementById('premiumSection');
    const kofiLink = document.getElementById('kofiLink');
    const email = document.getElementById('userEmail').value.trim();

    if (!window.currentData) {
        errorDiv.textContent = 'No data to export!';
        return;
    }

    premiumSection.style.display = 'block';

    if (!email) {
        errorDiv.textContent = 'Please enter your email to proceed!';
        kofiLink.style.display = 'none';
        return;
    }

    // Set Ko-fi link with email and return URL
    const returnUrl = window.location.origin + '/success.php?email=' + encodeURIComponent(email);
    kofiLink.href = `https://ko-fi.com/s/453f86f84a?email=${encodeURIComponent(email)}`
        + `&return_url=${encodeURIComponent(returnUrl)}`;
    kofiLink.style.display = 'inline';

    checkPaymentStatus(email)
        .then(data => {
            if (data.paid) {
                commitVisibleEdits();
                const blob = new Blob([buildCsv(window.currentData)], { type: 'text/csv' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = 'table.csv';
                a.click();
                URL.revokeObjectURL(url);
                errorDiv.textContent = '';
                premiumSection.style.display = 'none';
            } else if (data.status === 'pending') {
                errorDiv.innerHTML = 'Payment pending. Please complete your purchase on Ko-fi and return here. <br>Issues? Email <a href="mailto:support@bitlager.de">support@bitlager.de</a>.';
            } else {
                errorDiv.textContent = 'Email not registered. Please complete payment via Ko-fi!';
            }
        })
        .catch(error => errorDiv.textContent = 'Error: ' + error.message);
}

// Filter table: highlights matching values and hides entries without a match
function filterTable() {
    const filter = document.getElementById('filterInput').value.toLowerCase().trim();

    document.querySelectorAll('#tableContainer .table-wrapper').forEach(wrapper => {
        const cells = wrapper.querySelectorAll('td, li');

        if (filter === '') {
            wrapper.style.display = '';
            cells.forEach(cell => cell.classList.remove('filtered', 'highlight'));
            return;
        }

        let hasMatch = false;
        cells.forEach(cell => {
            // Only leaf cells carry a value of their own
            const isLeaf = !cell.querySelector('table, ul.array-list');
            const matches = isLeaf && cell.textContent.toLowerCase().includes(filter);
            cell.classList.toggle('highlight', matches);
            cell.classList.toggle('filtered', isLeaf && !matches);
            if (matches) hasMatch = true;
        });
        wrapper.style.display = hasMatch ? '' : 'none';
    });
}

// Toggle Theme
function toggleTheme() {
    const html = document.documentElement;
    if (html.classList.contains('light-mode')) {
        html.classList.remove('light-mode');
        html.classList.add('dark-mode');
        document.getElementById('toggleThemeBtn').textContent = '☀️';
        localStorage.setItem('theme', 'dark');
    } else {
        html.classList.remove('dark-mode');
        html.classList.add('light-mode');
        document.getElementById('toggleThemeBtn').textContent = '🌙';
        localStorage.setItem('theme', 'light');
    }
}

// Drag-and-Drop handling
function setupDragAndDrop() {
    const dropZone = document.getElementById('dropZone');
    const jsonInput = document.getElementById('jsonInput');
    const errorDiv = document.getElementById('error');

    dropZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropZone.classList.add('dragover');
    });

    dropZone.addEventListener('dragleave', () => {
        dropZone.classList.remove('dragover');
    });

    dropZone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropZone.classList.remove('dragover');
        const file = e.dataTransfer.files[0];
        // Some systems report an empty or generic type for .json files
        const isJson = file && (file.type === 'application/json' || /\.json$/i.test(file.name));
        if (isJson) {
            const reader = new FileReader();
            reader.onload = (event) => {
                jsonInput.value = event.target.result;
                convertToTable();
            };
            reader.onerror = () => {
                errorDiv.textContent = 'Error reading file';
            };
            reader.readAsText(file);
        } else {
            errorDiv.textContent = 'Please drop a valid JSON file';
        }
    });
}

// Event Listeners
document.addEventListener('DOMContentLoaded', () => {
    const jsonInput = document.getElementById('jsonInput');
    jsonInput.value = '';
    jsonInput.placeholder = `Place your JSON here or drag & drop a .json file...

Offline JSON2Table editor tool:
- handles JSON arrays, nested objects
- converts JSON to editable table
- edit table and save as formatted or minified JSON`;

    toggleButtons(false);
    setupDragAndDrop();

    // Theme initialization
    const savedTheme = localStorage.getItem('theme');
    if (savedTheme === 'dark') {
        document.documentElement.classList.remove('light-mode');
        document.documentElement.classList.add('dark-mode');
        document.getElementById('toggleThemeBtn').textContent = '☀️';
    }

    jsonInput.addEventListener('input', () => {
        if (!jsonInput.value) {
            document.getElementById('tableContainer').innerHTML = '';
            document.getElementById('pagination').innerHTML = '';
            toggleButtons(false);
            document.getElementById('error').textContent = '';
            window.currentData = null;
        }
    });

    // Keep the type colour in sync while a value is being edited
    document.getElementById('tableContainer').addEventListener('input', (event) => {
        const target = event.target;
        if (!target || !target.closest) return;

        const list = target.closest('ul.array-list');
        if (list) {
            list.querySelectorAll(':scope > li').forEach(item => {
                if (!item.querySelector('table, ul.array-list')) {
                    item.dataset.type = leafType(parseLeaf(item.textContent));
                }
            });
            return;
        }

        const leaf = target.closest('[data-type]');
        if (leaf) leaf.dataset.type = leafType(parseLeaf(leaf.textContent));
    });

    document.getElementById('convertBtn').addEventListener('click', convertToTable);
    document.getElementById('saveFormattedBtn').addEventListener('click', () => saveChanges(true));
    document.getElementById('saveMinifiedBtn').addEventListener('click', () => saveChanges(false));
    document.getElementById('exportCsvBtn').addEventListener('click', exportToCSV);
    document.getElementById('toggleThemeBtn').addEventListener('click', toggleTheme);
    document.getElementById('filterInput').addEventListener('input', filterTable);

    // Show the Ko-fi link only once an email is entered
    const userEmail = document.getElementById('userEmail');
    userEmail.addEventListener('input', () => {
        document.getElementById('kofiLink').style.display = userEmail.value.trim() ? 'inline' : 'none';
        document.getElementById('error').textContent = '';
    });

    // Coming back from the payment provider: prefill the email and report the status
    const emailParam = new URLSearchParams(window.location.search).get('email');
    if (emailParam) {
        userEmail.value = emailParam;
        document.getElementById('premiumSection').style.display = 'block';
        document.getElementById('kofiLink').style.display = 'inline';
        checkPaymentStatus(emailParam)
            .then(data => {
                document.getElementById('error').textContent = data.paid
                    ? 'Payment confirmed. Convert your JSON and click "Export as CSV".'
                    : 'Payment not confirmed yet. Unlocking takes up to 12 hours.';
            })
            .catch(() => {});
    }

    document.getElementById('sampleJsonBtn').addEventListener('click', () => {
        const sampleJson = [
            {
                "id": 1,
                "product": {
                    "name": "UltraBook Pro X1",
                    "brand": "TechTrend",
                    "category": "Electronics",
                    "specifications": {
                        "cpu": "Intel i7-12700H",
                        "ram": "16GB",
                        "storage": {
                            "type": "SSD",
                            "capacity": 512,
                            "unit": "GB"
                        },
                        "display": {
                            "size": 15.6,
                            "resolution": "2560x1440",
                            "type": "OLED"
                        }
                    }
                },
                "price": {
                    "amount": 1499.99,
                    "currency": "USD",
                    "discount": {
                        "active": true,
                        "percentage": 15,
                        "expires": "2025-12-31"
                    }
                },
                "stock": {
                    "available": true,
                    "quantity": 25,
                    "locations": [
                        {
                            "warehouse": "WH-01",
                            "city": "New York",
                            "stock": 10
                        },
                        {
                            "warehouse": "WH-02",
                            "city": "Los Angeles",
                            "stock": 15
                        }
                    ]
                },
                "reviews": [
                    {
                        "user": "john_doe",
                        "rating": 4.5,
                        "comment": "Great performance, but battery life could be better.",
                        "date": "2025-01-15"
                    },
                    {
                        "user": "jane_smith",
                        "rating": 5,
                        "comment": "Love the display quality!",
                        "date": "2025-02-01"
                    }
                ],
                "tags": ["laptop", "high-performance", "portable"],
                "active": true
            },
            {
                "id": 2,
                "product": {
                    "name": "SmartHome Hub",
                    "brand": "HomeSync",
                    "category": "Smart Devices",
                    "specifications": {
                        "connectivity": ["WiFi", "Bluetooth", "Zigbee"],
                        "power": "5V USB-C",
                        "compatibility": {
                            "platforms": ["Alexa", "Google Home"],
                            "devices": 50
                        }
                    }
                },
                "price": {
                    "amount": 129.50,
                    "currency": "EUR",
                    "discount": {
                        "active": false,
                        "percentage": 0,
                        "expires": null
                    }
                },
                "stock": {
                    "available": false,
                    "quantity": 0,
                    "locations": []
                },
                "reviews": [],
                "tags": ["smart-home", "iot", "automation"],
                "active": false
            }
        ];
        document.getElementById('jsonInput').value = JSON.stringify(sampleJson, null, 2);
    });
});
