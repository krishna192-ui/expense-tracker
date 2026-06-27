// ─── Base data (used only when localStorage is empty) ────────────────────────
const baseDataEngine = {
    balance: 5986.89,
    savings: 856.97,
    income: 2986.00,
    // spending is now always derived from transactions — never stored manually
    budgets: [
        { id: "b1", name: "Shopping Budget", current: 567, max: 800 },
        { id: "b2", name: "Food Budget",     current: 767, max: 1200 },
        { id: "b3", name: "Travel Budget",   current: 120, max: 500 }
    ],
    transactions: [
        { id: "t1", title: "StarBucks",    amount: -421,  category: "food" },
        { id: "t2", title: "Amazon",       amount: -235,  category: "others" },
        { id: "t3", title: "Work Paycheck",amount:  2986, category: "income" },
        { id: "t4", title: "Petrol Fuel",  amount: -421,  category: "transport" }
    ]
};

let storageState = JSON.parse(localStorage.getItem('finance_engine_cache')) || baseDataEngine;

// ─── ALWAYS recompute spending from the actual transaction list ───────────────
// This is the single source of truth. No more manual +/- on spending.
function recomputeSpending() {
    const s = { bills: 0, food: 0, transport: 0, rent: 0, others: 0 };
    storageState.transactions.forEach(tx => {
        if (tx.amount < 0 && s[tx.category] !== undefined) {
            s[tx.category] += Math.abs(tx.amount);
        }
    });
    storageState.spending = s;
}

let editModeBudgets = false;
let editModeTx      = false;
const selectedBudgets = new Set();
const selectedTx      = new Set();

function commitCache() {
    localStorage.setItem('finance_engine_cache', JSON.stringify(storageState));
}

function parseCurrency(val) {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(val);
}

// ─── SVG graph — fully dynamic ────────────────────────────────────────────────
// ViewBox is 358 wide × 110 tall.
// X positions for the 5 category dots (evenly spread):
//   bills=35, food=105, transport=175, rent=245, others=315
// Y: top=8 (max), bottom=98 (zero). Map each value proportionally.
const GRAPH_CATS   = ['bills', 'food', 'transport', 'rent', 'others'];
const GRAPH_X      = [35, 105, 175, 245, 315];
const GRAPH_COLORS = ['#0055b8', '#00b01e', '#a4b800', '#cc2a00', '#6b7785'];
const Y_TOP    = 8;    // y when value is at maximum
const Y_BOTTOM = 98;   // y when value is zero

function updateGraph() {
    const spending = storageState.spending;

    // Find max across all 5 categories (minimum 1 to avoid /0)
    const maxVal = Math.max(1, ...GRAPH_CATS.map(c => spending[c] || 0));

    // Compute Y for each category
    const ys = GRAPH_CATS.map(c => {
        const v = spending[c] || 0;
        // Y goes from Y_BOTTOM (0) up to Y_TOP (maxVal)
        return Y_BOTTOM - ((v / maxVal) * (Y_BOTTOM - Y_TOP));
    });

    // Build smooth cubic bezier path through the 5 points
    // Uses simple one-third tension control points
    function makePath(xs, ysArr) {
        let d = `M ${xs[0]},${ysArr[0]}`;
        for (let i = 0; i < xs.length - 1; i++) {
            const cpx = (xs[i] + xs[i + 1]) / 2;
            d += ` C ${cpx},${ysArr[i]} ${cpx},${ysArr[i + 1]} ${xs[i + 1]},${ysArr[i + 1]}`;
        }
        return d;
    }

    const linePath = makePath(GRAPH_X, ys);

    // Fill path: close down to bottom-left and bottom-right
    const fillPath = linePath
        + ` L ${GRAPH_X[GRAPH_X.length - 1]},110 L ${GRAPH_X[0]},110 Z`;

    // Get or create SVG elements
    const svg = document.querySelector('.spending-svg');

    // Update or create gradient fill path
    let fillEl = svg.querySelector('#dynamic-fill');
    if (!fillEl) {
        fillEl = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        fillEl.setAttribute('id', 'dynamic-fill');
        fillEl.setAttribute('fill', 'url(#graph-glow)');
        svg.appendChild(fillEl);
    }
    fillEl.setAttribute('d', fillPath);

    // Update or create line path
    let lineEl = svg.querySelector('#dynamic-line');
    if (!lineEl) {
        lineEl = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        lineEl.setAttribute('id', 'dynamic-line');
        lineEl.setAttribute('fill', 'none');
        lineEl.setAttribute('stroke', '#007ce6');
        lineEl.setAttribute('stroke-width', '3');
        lineEl.setAttribute('stroke-linecap', 'round');
        svg.appendChild(lineEl);
    }
    lineEl.setAttribute('d', linePath);

    // Update or create dots
    GRAPH_X.forEach((x, i) => {
        let dot = svg.querySelector(`#dynamic-dot-${i}`);
        if (!dot) {
            dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
            dot.setAttribute('id', `dynamic-dot-${i}`);
            dot.setAttribute('r', '4.5');
            dot.setAttribute('stroke', '#ebf6fa');
            dot.setAttribute('stroke-width', '2.5');
            svg.appendChild(dot);
        }
        dot.setAttribute('cx', x);
        dot.setAttribute('cy', ys[i]);
        dot.setAttribute('fill', GRAPH_COLORS[i]);
    });
}

// ─── Update numbers + tags + graph ───────────────────────────────────────────
function updateNumbers() {
    document.getElementById('total-balance').textContent  = parseCurrency(storageState.balance);
    document.getElementById('month-savings').textContent  = parseCurrency(storageState.savings);
    document.getElementById('month-income').textContent   = parseCurrency(storageState.income);

    // Category spending tags
    const s = storageState.spending;
    document.getElementById('tag-bills').textContent     = parseCurrency(s.bills     || 0).replace('.00', '');
    document.getElementById('tag-food').textContent      = parseCurrency(s.food      || 0).replace('.00', '');
    document.getElementById('tag-transport').textContent = parseCurrency(s.transport || 0).replace('.00', '');
    document.getElementById('tag-rent').textContent      = parseCurrency(s.rent      || 0).replace('.00', '');
    document.getElementById('tag-others').textContent    = parseCurrency(s.others    || 0).replace('.00', '');

    updateGraph();
}

// ─── Budget list ──────────────────────────────────────────────────────────────
function renderBudgets(cleanFilter) {
    const box = document.getElementById('budget-container');
    box.innerHTML = '';

    const visible = storageState.budgets.filter(b =>
        b.name.toLowerCase().includes(cleanFilter)
    );

    if (visible.length === 0) {
        const msg = document.createElement('div');
        msg.className = 'no-results';
        msg.textContent = storageState.budgets.length === 0
            ? 'No budgets yet — tap Add Budget to create one'
            : 'No budgets match your search';
        box.appendChild(msg);
        return;
    }

    visible.forEach(b => {
        const pct = Math.min((b.current / b.max) * 100, 100);

        const wrapper  = document.createElement('div');
        wrapper.className = 'item-selection-wrapper' + (editModeBudgets ? ' show-checkbox' : '');

        const cb = document.createElement('input');
        cb.type      = 'checkbox';
        cb.className = 'item-delete-checkbox';
        cb.dataset.id = b.id;
        cb.checked   = selectedBudgets.has(b.id);
        cb.addEventListener('change', () => {
            cb.checked ? selectedBudgets.add(b.id) : selectedBudgets.delete(b.id);
            refreshBudgetBtn();
        });

        const track = document.createElement('div');
        track.className = 'budget-progress-track';

        const fill = document.createElement('div');
        fill.className  = 'progress-fill';
        fill.style.width = pct + '%';
        fill.textContent = b.name;

        const ratio = document.createElement('span');
        ratio.className  = 'progress-ratio';
        ratio.textContent = '$' + b.current + '/$' + b.max;

        track.appendChild(fill);
        track.appendChild(ratio);
        wrapper.appendChild(cb);
        wrapper.appendChild(track);
        box.appendChild(wrapper);
    });
}

// ─── Transaction list ─────────────────────────────────────────────────────────
function renderTransactions(cleanFilter) {
    const box = document.getElementById('transaction-container');
    box.innerHTML = '';

    const visible = storageState.transactions.filter(t =>
        t.title.toLowerCase().includes(cleanFilter) ||
        t.category.toLowerCase().includes(cleanFilter)
    );

    if (visible.length === 0) {
        const msg = document.createElement('div');
        msg.className = 'no-results';
        msg.textContent = storageState.transactions.length === 0
            ? 'No recent transactions — tap Add Tx to record one'
            : 'No transactions match your search';
        box.appendChild(msg);
        return;
    }

    visible.forEach(tx => {
        const isLoss = tx.amount < 0;
        const absVal = Math.abs(tx.amount);

        const wrapper = document.createElement('div');
        wrapper.className = 'item-selection-wrapper' + (editModeTx ? ' show-checkbox' : '');

        const cb = document.createElement('input');
        cb.type      = 'checkbox';
        cb.className = 'item-delete-checkbox';
        cb.dataset.id = tx.id;
        cb.checked   = selectedTx.has(tx.id);
        cb.addEventListener('change', () => {
            cb.checked ? selectedTx.add(tx.id) : selectedTx.delete(tx.id);
            refreshTxBtn();
        });

        const pill = document.createElement('div');
        pill.className = 'transaction-pill';

        const titleSpan = document.createElement('span');
        titleSpan.className  = 'tx-title';
        titleSpan.textContent = tx.title;

        const amtSpan = document.createElement('span');
        amtSpan.className  = 'tx-amount ' + (isLoss ? 'amount-red' : 'amount-green');
        amtSpan.textContent = (isLoss ? '-' : '+') + parseCurrency(absVal).replace('.00', '');

        pill.appendChild(titleSpan);
        pill.appendChild(amtSpan);
        wrapper.appendChild(cb);
        wrapper.appendChild(pill);
        box.appendChild(wrapper);
    });
}

// ─── Full dashboard refresh ───────────────────────────────────────────────────
function constructDashboard(searchFilterString) {
    const cleanFilter = (searchFilterString || '').toLowerCase().trim();
    recomputeSpending();   // always recalculate from transactions first
    updateNumbers();
    renderBudgets(cleanFilter);
    renderTransactions(cleanFilter);
}

// ─── Button label helpers ─────────────────────────────────────────────────────
function refreshBudgetBtn() {
    const btn = document.getElementById('edit-budget-btn');
    if (!editModeBudgets) { btn.textContent = 'Edit'; btn.className = 'edit-toggle-btn'; return; }
    const n = selectedBudgets.size;
    btn.textContent = n > 0 ? `Delete (${n})` : 'Done';
    btn.className   = n > 0 ? 'edit-toggle-btn mode-danger' : 'edit-toggle-btn mode-active';
}

function refreshTxBtn() {
    const btn = document.getElementById('edit-tx-btn');
    if (!editModeTx) { btn.textContent = 'Edit'; btn.className = 'edit-toggle-btn'; return; }
    const n = selectedTx.size;
    btn.textContent = n > 0 ? `Delete (${n})` : 'Done';
    btn.className   = n > 0 ? 'edit-toggle-btn mode-danger' : 'edit-toggle-btn mode-active';
}

// ─── Budget edit / delete ─────────────────────────────────────────────────────
document.getElementById('edit-budget-btn').addEventListener('click', () => {
    const searchVal = document.getElementById('search-input').value;

    if (!editModeBudgets) {
        editModeBudgets = true;
        selectedBudgets.clear();
        refreshBudgetBtn();
        renderBudgets(searchVal.toLowerCase().trim());
        return;
    }

    if (selectedBudgets.size > 0) {
        storageState.budgets = storageState.budgets.filter(b => !selectedBudgets.has(b.id));
        selectedBudgets.clear();
        commitCache();
    }

    editModeBudgets = false;
    refreshBudgetBtn();
    constructDashboard(searchVal);
});

// ─── Transaction edit / delete ────────────────────────────────────────────────
document.getElementById('edit-tx-btn').addEventListener('click', () => {
    const searchVal = document.getElementById('search-input').value;

    if (!editModeTx) {
        editModeTx = true;
        selectedTx.clear();
        refreshTxBtn();
        renderTransactions(searchVal.toLowerCase().trim());
        return;
    }

    if (selectedTx.size > 0) {
        // Reverse balance/income impact of deleted transactions
        storageState.transactions.forEach(tx => {
            if (!selectedTx.has(tx.id)) return;
            if (tx.amount < 0) {
                storageState.balance += Math.abs(tx.amount);
            } else {
                storageState.balance -= tx.amount;
                storageState.income   = Math.max(0, storageState.income - tx.amount);
            }
        });

        storageState.transactions = storageState.transactions.filter(t => !selectedTx.has(t.id));
        selectedTx.clear();
        // spending is recomputed automatically in constructDashboard
        commitCache();
    }

    editModeTx = false;
    refreshTxBtn();
    constructDashboard(searchVal);
});

// ─── Finance edit modal ───────────────────────────────────────────────────────
const financeModal = document.getElementById('finance-modal');

document.getElementById('edit-finance-btn').addEventListener('click', () => {
    document.getElementById('modal-finance-balance').value = storageState.balance;
    document.getElementById('modal-finance-savings').value = storageState.savings;
    document.getElementById('modal-finance-income').value  = storageState.income;
    financeModal.classList.add('open');
});

document.getElementById('close-finance-modal').addEventListener('click', () =>
    financeModal.classList.remove('open')
);

document.getElementById('save-finance-modal').addEventListener('click', () => {
    const bal = parseFloat(document.getElementById('modal-finance-balance').value);
    const sav = parseFloat(document.getElementById('modal-finance-savings').value);
    const inc = parseFloat(document.getElementById('modal-finance-income').value);
    if (isNaN(bal) || isNaN(sav) || isNaN(inc)) { alert('Please enter valid numbers.'); return; }
    storageState.balance = bal;
    storageState.savings = sav;
    storageState.income  = inc;
    commitCache();
    constructDashboard(document.getElementById('search-input').value);
    financeModal.classList.remove('open');
});

// ─── Search ───────────────────────────────────────────────────────────────────
const searchToggleBtn = document.getElementById('search-toggle-btn');
const searchContainer = document.getElementById('search-container');
const mainHeaderTitle = document.getElementById('header-main-title');
const searchInput     = document.getElementById('search-input');
const searchIconEl    = searchToggleBtn.querySelector('.search-icon');
const closeIconEl     = searchToggleBtn.querySelector('.close-icon');

searchToggleBtn.addEventListener('click', () => {
    const opening = searchContainer.classList.toggle('active');
    mainHeaderTitle.classList.toggle('hide-title', opening);
    if (opening) {
        searchIconEl.classList.add('hidden');
        closeIconEl.classList.remove('hidden');
        searchInput.focus();
    } else {
        searchIconEl.classList.remove('hidden');
        closeIconEl.classList.add('hidden');
        searchInput.value = '';
        constructDashboard('');
    }
});

searchInput.addEventListener('input', e => constructDashboard(e.target.value));

// ─── Add transaction modal ────────────────────────────────────────────────────
let chosenType     = 'expense';
let chosenCategory = 'bills';
const txModal = document.getElementById('tx-modal');

document.querySelectorAll('.cat-pill').forEach(pill => {
    pill.addEventListener('click', () => {
        document.querySelectorAll('.cat-pill').forEach(p => p.classList.remove('active'));
        pill.classList.add('active');
        chosenCategory = pill.dataset.cat;
    });
});

const typeExpenseBtn  = document.getElementById('type-expense-btn');
const typeIncomeBtn   = document.getElementById('type-income-btn');
const catGroupWrapper = document.getElementById('modal-category-group');

typeExpenseBtn.addEventListener('click', () => {
    typeIncomeBtn.classList.remove('active'); typeExpenseBtn.classList.add('active');
    chosenType = 'expense'; catGroupWrapper.classList.remove('hidden');
});
typeIncomeBtn.addEventListener('click', () => {
    typeExpenseBtn.classList.remove('active'); typeIncomeBtn.classList.add('active');
    chosenType = 'income'; catGroupWrapper.classList.add('hidden');
});

document.getElementById('add-transaction-btn').addEventListener('click', () => {
    document.getElementById('modal-tx-title').value  = '';
    document.getElementById('modal-tx-amount').value = '';
    typeExpenseBtn.click();
    document.querySelector('.cat-pill[data-cat="bills"]').click();
    txModal.classList.add('open');
});
document.getElementById('close-tx-modal').addEventListener('click', () => txModal.classList.remove('open'));

document.getElementById('save-tx-modal').addEventListener('click', () => {
    const title = document.getElementById('modal-tx-title').value.trim();
    const amt   = parseFloat(document.getElementById('modal-tx-amount').value);
    if (!title || isNaN(amt) || amt <= 0) { alert('Please fill in a title and a positive amount.'); return; }

    let category = 'others';
    let finalAmt = amt;

    if (chosenType === 'expense') {
        finalAmt = -Math.abs(amt);
        category = chosenCategory;
        storageState.balance -= amt;
        // Update matching budget progress if one exists
        const bgt = storageState.budgets.find(b =>
            b.name.toLowerCase().includes(category.toLowerCase())
        );
        if (bgt) bgt.current = Math.min(bgt.max, bgt.current + amt);
    } else {
        storageState.income  += amt;
        storageState.balance += amt;
        category = 'income';
    }

    storageState.transactions.unshift({ id: 't_' + Date.now(), title, amount: finalAmt, category });
    // spending auto-recalculated in constructDashboard
    commitCache();
    constructDashboard(searchInput.value);
    txModal.classList.remove('open');
});

// ─── Add budget modal ─────────────────────────────────────────────────────────
const budgetModal = document.getElementById('budget-modal');

document.getElementById('add-budget-btn').addEventListener('click', () => {
    document.getElementById('modal-budget-name').value  = '';
    document.getElementById('modal-budget-limit').value = '';
    budgetModal.classList.add('open');
});
document.getElementById('close-budget-modal').addEventListener('click', () => budgetModal.classList.remove('open'));

document.getElementById('save-budget-modal').addEventListener('click', () => {
    const name  = document.getElementById('modal-budget-name').value.trim();
    const limit = parseFloat(document.getElementById('modal-budget-limit').value);
    if (!name || isNaN(limit) || limit <= 0) { alert('Please enter a name and a positive limit.'); return; }
    storageState.budgets.push({ id: 'b_' + Date.now(), name, current: 0, max: limit });
    commitCache();
    constructDashboard(searchInput.value);
    budgetModal.classList.remove('open');
});

// ─── Boot ─────────────────────────────────────────────────────────────────────
constructDashboard('');
