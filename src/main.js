// =============================================
// KING'S TRACKER — Dashboard Controller
// Budget + Daily Tracker + Income + Charts + Import/Export + Reset + Settings
// =============================================





// ------ Theme Toggle ------
const getChartTheme = () => document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
const getChartColor = () => document.documentElement.getAttribute("data-theme") === "light" ? "#1a1d2e" : "#e2e8f0";

function initTheme() {
  const saved = localStorage.getItem("kt-theme") || "dark";
  document.documentElement.setAttribute("data-theme", saved);
  updateThemeIcon(saved);
}

function toggleTheme() {
  const current = document.documentElement.getAttribute("data-theme") || "dark";
  const next = current === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  localStorage.setItem("kt-theme", next);
  updateThemeIcon(next);
  // Update ApexCharts theme if charts are rendered
  if (typeof renderCharts === "function" && document.getElementById("panel-trends").classList.contains("active")) {
    renderCharts();
  }
}

function updateThemeIcon(theme) {
  const btn = document.getElementById("themeToggleBtn");
  if (btn) btn.textContent = theme === "dark" ? "🌙" : "☀️";
}

// ------ Mask Values Toggle ------
function initMask() {
  const isMasked = localStorage.getItem("kt-mask") === "true";
  if (isMasked) {
    document.body.classList.add("mask-values");
  }
  updateMaskIcon(isMasked);
}

function toggleMask() {
  const isMasked = document.body.classList.toggle("mask-values");
  localStorage.setItem("kt-mask", isMasked);
  updateMaskIcon(isMasked);
}

function updateMaskIcon(isMasked) {
  const btn = document.getElementById("maskToggleBtn");
  if (btn) btn.textContent = isMasked ? "🙈" : "👁️";
}

// ------ Init ------
document.addEventListener("DOMContentLoaded", async () => {
  try {
    initTheme();
    initMask();
    await checkAuth();
    if (typeof applyUserPermissions === "function") applyUserPermissions();
    await loadSettings();
    renderMonthLabel();
    renderNextMonthLabel();
    initListeners();
    setDefaultDate();
    await Promise.all([loadAll(), loadTags(), loadCategories()]);
    initInHandEditor();
    updateTagFilter();
  } catch (err) {
    console.error("Dashboard initialization error:", err);
    showError("Failed to initialize dashboard. Please refresh the page.");
  }
});

function showError(message) {
  const errorDiv = document.createElement("div");
  errorDiv.style.cssText = `
    position: fixed;
    top: 20px;
    left: 50%;
    transform: translateX(-50%);
    background: #e74c3c;
    color: white;
    padding: 15px 25px;
    border-radius: 8px;
    z-index: 10000;
    font-weight: 500;
    box-shadow: 0 4px 20px rgba(231, 76, 60, 0.4);
  `;
  errorDiv.textContent = message;
  document.body.appendChild(errorDiv);

  setTimeout(() => {
    errorDiv.remove();
  }, 5000);
}

// ------ Month Helpers ------
// Parse a date string (YYYY-MM-DD) as a local date to avoid timezone issues
// new Date("2026-03-14") interprets as UTC midnight, which can shift to previous day
// in negative timezone offsets. This function parses it as local time.
function parseLocalDate(dateStr) {
  if (!dateStr) return new Date();
  const parts = dateStr.split("T")[0].split("-");
  return new Date(
    parseInt(parts[0]),
    parseInt(parts[1]) - 1,
    parseInt(parts[2]),
  );
}

// Returns the financial month key (YYYY-MM) for a given date
function getFinancialMonthKey(d) {
  const dStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

  // Try candidate month keys around the date's calendar month
  const targetYear = d.getFullYear();
  const targetMonth = d.getMonth() + 1;

  // Candidate offsets: -1, 0, +1 month keys
  const candidates = [-1, 0, 1].map((offset) => {
    let m = targetMonth + offset;
    let y = targetYear;
    if (m <= 0) {
      m += 12;
      y -= 1;
    } else if (m > 12) {
      m -= 12;
      y += 1;
    }
    return `${y}-${String(m).padStart(2, "0")}`;
  });

  // Check which candidate's range contains the date d
  for (const candidateKey of candidates) {
    const range = getDateRangeForMonth(candidateKey, 0);
    if (dStr >= range.from && dStr <= range.to) {
      return candidateKey;
    }
  }

  // Fallback if there is a gap and it doesn't fall in any candidate range
  let y = d.getFullYear();
  let m = d.getMonth() + 1;
  const startDay = userSettings.month_start_day;
  const endDay =
    userSettings.month_end_day > 0
      ? userSettings.month_end_day
      : startDay > 1
        ? startDay - 1
        : 0;
  const startInPrevMonth = startDay > endDay;

  if (startInPrevMonth && startDay > 1) {
    if (d.getDate() >= startDay) {
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
    }
  }
  return `${y}-${String(m).padStart(2, "0")}`;
}

// Returns the financial month key for the CURRENTLY VIEWED cycle
function getMonthKey(d = currentMonth) {
  return getFinancialMonthKey(d);
}

// Returns actual date range { from, to } for a given target month key
// Accounts for custom financial month start/end days
function getDateRangeForMonth(targetMonthKey, extraMonthsBefore = 0) {
  const startDay = userSettings.month_start_day;
  const endDay =
    userSettings.month_end_day > 0
      ? userSettings.month_end_day
      : startDay > 1
        ? startDay - 1
        : 0;

  const [year, month] = targetMonthKey.split("-").map(Number);

  let fromDate, toDate;

  if (startDay === 1 && endDay === 0) {
    // Standard calendar month
    const fromYear = month - extraMonthsBefore <= 0 ? year - 1 : year;
    const fromMonth = ((month - 1 - extraMonthsBefore + 12) % 12) + 1;
    fromDate = `${fromYear}-${String(fromMonth).padStart(2, "0")}-01`;
    // End is last day of target month
    const lastDay = new Date(year, month, 0).getDate();
    toDate = `${year}-${String(month).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
  } else {
    // Custom financial cycle
    const startInPrevMonth = startDay > endDay;

    let startYear, startMonth;
    if (startInPrevMonth) {
      startYear = month - 1 <= 0 ? year - 1 : year;
      startMonth = month - 1 <= 0 ? 12 : month - 1;
    } else {
      startYear = year;
      startMonth = month;
    }

    // Adjust start month based on extraMonthsBefore
    let extraStartMonth = startMonth - extraMonthsBefore;
    let extraStartYear = startYear;
    while (extraStartMonth <= 0) {
      extraStartMonth += 12;
      extraStartYear -= 1;
    }

    fromDate = `${extraStartYear}-${String(extraStartMonth).padStart(2, "0")}-${String(startDay).padStart(2, "0")}`;
    toDate = `${year}-${String(month).padStart(2, "0")}-${String(endDay).padStart(2, "0")}`;
  }

  return { from: fromDate, to: toDate };
}

function renderMonthLabel() {
  const startDay = userSettings.month_start_day;
  const endDay = userSettings.month_end_day;

  if (startDay === 1 && endDay === 0) {
    document.getElementById("currentMonthLabel").textContent =
      currentMonth.toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
      });
  } else {
    const actualEndDay = endDay > 0 ? endDay : startDay > 1 ? startDay - 1 : 0;
    const startDate = new Date(
      currentMonth.getFullYear(),
      currentMonth.getMonth() - 1,
      startDay,
    );
    const endDate =
      actualEndDay > 0
        ? new Date(
            currentMonth.getFullYear(),
            currentMonth.getMonth(),
            actualEndDay,
          )
        : new Date(
            currentMonth.getFullYear(),
            currentMonth.getMonth(),
            startDay - 1,
          );
    const fmt = (date) =>
      date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    document.getElementById("currentMonthLabel").textContent =
      `${fmt(startDate)} - ${fmt(endDate)}, ${endDate.getFullYear()}`;
  }
}

async function changeMonth(offset) {
  currentMonth = new Date(
    currentMonth.getFullYear(),
    currentMonth.getMonth() + offset,
    1,
  );
  renderMonthLabel();
  renderNextMonthLabel();
  
  // Seamless auto-setup to fix missing DB tables (e.g., user_categories)
  try {
    await fetch("/api/setup-db", { method: "POST" });
  } catch (e) {}
  
  loadAll();
}

// Returns the month key for the NEXT month relative to currently viewed month
function getNextMonthKey() {
  const next = new Date(
    currentMonth.getFullYear(),
    currentMonth.getMonth() + 1,
    1,
  );
  return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}`;
}

function renderNextMonthLabel() {
  const next = new Date(
    currentMonth.getFullYear(),
    currentMonth.getMonth() + 1,
    1,
  );
  const label = next.toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });
  const el = document.getElementById("nextMonthLabel");
  if (el) el.textContent = `Planning for ${label}`;
}

// ------ Listeners ------
function initListeners() {
  document
    .getElementById("prevMonth")
    .addEventListener("click", () => changeMonth(-1));
  document
    .getElementById("nextMonth")
    .addEventListener("click", () => changeMonth(1));

  document.querySelectorAll(".tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      const target = tab.dataset.tab;
      switchTab(target);
      if (target === "budget") {
        displayBudget();
        updateBudgetSummary();
      } else if (target === "tracker") {
        displayExpenses();
        if (typeof populateBudgetTags === "function") populateBudgetTags();
        if (typeof updateTagFilter === "function") updateTagFilter();
      } else if (target === "creditcard") {
        setDefaultDate();
        displayCreditCard();
      } else if (target === "income") {
        displayIncome();
        updateIncomeSummary();
      } else if (target === "nextbudget") {
        loadNextBudget(getNextMonthKey());
      } else if (target === "trends") {
        renderCharts();
      }
      updateBalanceBar();
    });
  });

  const refreshBtn = document.getElementById("refreshBtn");
  if (refreshBtn) refreshBtn.addEventListener("click", () => refreshDashboard(true));

  const ccCardFilterEl = document.getElementById("ccCardFilter");
  if (ccCardFilterEl) {
    ccCardFilterEl.addEventListener("change", displayCreditCard);
  }

  const themeToggleBtn = document.getElementById("themeToggleBtn");
  if (themeToggleBtn) themeToggleBtn.addEventListener("click", toggleTheme);

  const maskToggleBtn = document.getElementById("maskToggleBtn");
  if (maskToggleBtn) maskToggleBtn.addEventListener("click", toggleMask);

  document.getElementById("logoutBtn").addEventListener("click", handleLogout);
  document
    .getElementById("addBudgetForm")
    .addEventListener("submit", handleAddBudget);
  const cloneBtn = document.getElementById("cloneBudgetBtn");
  if (cloneBtn) cloneBtn.addEventListener("click", handleCloneBudget);
  document
    .getElementById("addExpenseForm")
    .addEventListener("submit", handleAddExpense);
  const expenseTagEl = document.getElementById("expenseTag");
  if (expenseTagEl) {
    expenseTagEl.addEventListener("change", (e) => {
      const selectedOpt = e.target.options[e.target.selectedIndex];
      if (!selectedOpt || !selectedOpt.value) return;

      const titleInput = document.getElementById("expenseTitle");
      const amountInput = document.getElementById("expenseAmount");
      const categorySelect = document.getElementById("expenseCategory");
      const dateInput = document.getElementById("expenseDate");

      // 1. Fill Title with budget item name
      if (titleInput && selectedOpt.dataset.title) {
        titleInput.value = selectedOpt.dataset.title;
      }

      // 2. Fill Category
      if (categorySelect && selectedOpt.dataset.category) {
        categorySelect.value = selectedOpt.dataset.category;
      }

      // 3. Fill Amount with remaining budget allocated to that item
      if (amountInput && selectedOpt.dataset.remaining !== undefined) {
        const remaining = parseFloat(selectedOpt.dataset.remaining);
        const fillAmount = !isNaN(remaining) && remaining > 0 ? Number(remaining.toFixed(2)) : 0;
        amountInput.value = fillAmount;
      }

      // 4. In Date already today's date is entered (ensure today's date if empty)
      if (dateInput && !dateInput.value) {
        dateInput.value = new Date().toISOString().split("T")[0];
      }
    });
  }
  const editExpenseTagEl = document.getElementById("editExpenseTag");
  if (editExpenseTagEl) {
    editExpenseTagEl.addEventListener("change", (e) => {
      const selectedOpt = e.target.options[e.target.selectedIndex];
      if (selectedOpt && selectedOpt.dataset.category) {
        document.getElementById("editExpenseCategory").value = selectedOpt.dataset.category;
      }
    });
  }
  document
    .getElementById("editExpenseForm")
    .addEventListener("submit", handleEditExpense);
  const editBudgetForm = document.getElementById("editBudgetForm");
  if (editBudgetForm)
    editBudgetForm.addEventListener("submit", handleEditBudget);
  document
    .getElementById("addIncomeForm")
    .addEventListener("submit", handleAddIncome);

  // Next Month Budget listeners
  const addNextBudgetForm = document.getElementById("addNextBudgetForm");
  if (addNextBudgetForm)
    addNextBudgetForm.addEventListener("submit", handleAddNextBudget);
  const copyBtn = document.getElementById("copyCurrentBudgetBtn");
  if (copyBtn) copyBtn.addEventListener("click", handleCopyCurrentBudget);
  const editNextBudgetForm = document.getElementById("editNextBudgetForm");
  if (editNextBudgetForm)
    editNextBudgetForm.addEventListener("submit", handleEditNextBudget);

  document.getElementById("filterCategory").addEventListener("change", (e) => {
    currentFilter = e.target.value;
    displayExpenses();
  });

  // Tag/budget filter
  const filterTagEl = document.getElementById("filterTag");
  if (filterTagEl) {
    filterTagEl.addEventListener("change", (e) => {
      currentTagFilter = e.target.value;
      displayExpenses();
    });
  }

  // Search
  document.getElementById("searchExpense").addEventListener("input", (e) => {
    searchQuery = e.target.value.trim().toLowerCase();
    displayExpenses();
  });

  // Settings modal
  document
    .getElementById("settingsBtn")
    .addEventListener("click", openSettingsModal);
  document
    .getElementById("cancelSettings")
    .addEventListener("click", () =>
      document.getElementById("settingsModal").classList.remove("show"),
    );
  document
    .getElementById("saveSettingsBtn")
    .addEventListener("click", handleSaveSettings);

  // Export modal
  document
    .getElementById("exportBtn")
    .addEventListener("click", () =>
      document.getElementById("exportModal").classList.add("show"),
    );
  document
    .getElementById("cancelExport")
    .addEventListener("click", () =>
      document.getElementById("exportModal").classList.remove("show"),
    );
  document.getElementById("exportModal").addEventListener("click", (e) => {
    if (e.target === e.currentTarget) e.target.classList.remove("show");
  });

  document.getElementById("exportCSV").addEventListener("click", () => {
    exportExpensesCSV();
    closeExportModal();
  });
  document.getElementById("exportJSON").addEventListener("click", () => {
    exportExpensesJSON();
    closeExportModal();
  });
  document.getElementById("exportBudgetCSV").addEventListener("click", () => {
    exportBudgetCSV();
    closeExportModal();
  });
  document.getElementById("exportIncomeCSV").addEventListener("click", () => {
    exportIncomeCSV();
    closeExportModal();
  });
  document.getElementById("exportFullReport").addEventListener("click", () => {
    exportFullReport();
    closeExportModal();
  });
  document.getElementById("exportTemplate").addEventListener("click", () => {
    exportTemplate();
    closeExportModal();
  });

  // Import
  document
    .getElementById("importFile")
    .addEventListener("change", handleImport);

  // Edit modal close — close all modals
  document.querySelectorAll(".close-modal").forEach((btn) =>
    btn.addEventListener("click", () => {
      closeEditModal();
      closeEditBudgetModal();
      closeEditNextBudgetModal();
    }),
  );

  // Overlay clicks
  document.getElementById("settingsModal").addEventListener("click", (e) => {
    if (e.target === e.currentTarget)
      document.getElementById("settingsModal").classList.remove("show");
  });
  document.getElementById("editModal").addEventListener("click", (e) => {
    if (e.target === e.currentTarget) closeEditModal();
  });
  const editBudgetModal = document.getElementById("editBudgetModal");
  if (editBudgetModal)
    editBudgetModal.addEventListener("click", (e) => {
      if (e.target === e.currentTarget) closeEditBudgetModal();
    });
  const editNextBudgetModal = document.getElementById("editNextBudgetModal");
  if (editNextBudgetModal)
    editNextBudgetModal.addEventListener("click", (e) => {
      if (e.target === e.currentTarget) closeEditNextBudgetModal();
    });

  // Reset All
  document
    .getElementById("resetAllBtn")
    .addEventListener("click", handleResetAll);

  // Delegated click handler for edit/delete buttons
  document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    
    const action = btn.dataset.action;
    const idString = btn.dataset.id;
    // Map ID to its best type
    const id = (idString && !isNaN(idString)) ? parseInt(idString) : idString;
    
    switch (action) {
      case "editExpense":
        openEditModal(id);
        break;
      case "deleteExpense":
        handleDelete(id);
        break;
      case "editBudget":
        openEditBudgetModal(id);
        break;
      case "deleteBudget":
        deleteBudget(id);
        break;
      case "editNextBudget":
        openEditNextBudgetModal(id);
        break;
      case "deleteNextBudget":
        deleteNextBudget(id);
        break;
      case "editIncome":
        openEditIncomeModal(id);
        break;
      case "deleteIncome":
        deleteIncome(id);
        break;
    }
  });

  // Edit Income form listener
  const editIncomeForm = document.getElementById("editIncomeForm");
  if (editIncomeForm)
    editIncomeForm.addEventListener("submit", handleEditIncome);

  // Edit Income modal close
  const closeEditIncomeBtn = document.getElementById("closeEditIncomeModal");
  if (closeEditIncomeBtn)
    closeEditIncomeBtn.addEventListener("click", closeEditIncomeModal);

  const editIncomeModal = document.getElementById("editIncomeModal");
  if (editIncomeModal)
    editIncomeModal.addEventListener("click", (e) => {
      if (e.target === e.currentTarget) closeEditIncomeModal();
    });

  // Add Category button & Enter key
  const addCategoryBtn = document.getElementById("addCategoryBtn");
  if (addCategoryBtn)
    addCategoryBtn.addEventListener("click", handleAddCategory);

  const newCategoryNameInput = document.getElementById("newCategoryName");
  if (newCategoryNameInput) {
    newCategoryNameInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        handleAddCategory();
      }
    });
  }

  // Category filter tabs
  const catFilterAll = document.getElementById("catFilterAll");
  const catFilterCustom = document.getElementById("catFilterCustom");
  const catFilterDefault = document.getElementById("catFilterDefault");
  if (catFilterAll) catFilterAll.addEventListener("click", () => setCategoryFilter("all"));
  if (catFilterCustom) catFilterCustom.addEventListener("click", () => setCategoryFilter("custom"));
  if (catFilterDefault) catFilterDefault.addEventListener("click", () => setCategoryFilter("default"));

  // Category search box
  const catSearchInput = document.getElementById("catSearchInput");
  if (catSearchInput) {
    catSearchInput.addEventListener("input", (e) => {
      categorySearchTerm = e.target.value.trim().toLowerCase();
      displayCategories();
    });
  }

  // Edit Category Modal events
  const editCategoryForm = document.getElementById("editCategoryForm");
  if (editCategoryForm) editCategoryForm.addEventListener("submit", handleSaveEditCategory);

  const cancelEditCategoryBtn = document.getElementById("cancelEditCategoryBtn");
  if (cancelEditCategoryBtn) cancelEditCategoryBtn.addEventListener("click", closeEditCategoryModal);

  const editCategoryModal = document.getElementById("editCategoryModal");
  if (editCategoryModal) {
    editCategoryModal.addEventListener("click", (e) => {
      if (e.target === e.currentTarget) closeEditCategoryModal();
    });
  }

  // Card Log Form & Modal events
  const addCardLogForm = document.getElementById("addCardLogForm");
  if (addCardLogForm) addCardLogForm.addEventListener("submit", handleAddCardLog);

  const editCardLogForm = document.getElementById("editCardLogForm");
  if (editCardLogForm) editCardLogForm.addEventListener("submit", handleSaveEditCardLog);

  const cancelEditCardLogBtn = document.getElementById("cancelEditCardLogBtn");
  if (cancelEditCardLogBtn) cancelEditCardLogBtn.addEventListener("click", closeEditCardLogModal);

  const editCardLogModal = document.getElementById("editCardLogModal");
  if (editCardLogModal) {
    editCardLogModal.addEventListener("click", (e) => {
      if (e.target === e.currentTarget) closeEditCardLogModal();
    });
  }

  // Keyboard: Escape
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeEditModal();
      closeExportModal();
      closeEditBudgetModal();
      closeEditNextBudgetModal();
      closeEditIncomeModal();
      closeEditCategoryModal();
      closeEditCardLogModal();
      document.getElementById("settingsModal").classList.remove("show");
    }
  });
}

function closeExportModal() {
  document.getElementById("exportModal").classList.remove("show");
}

function openSettingsModal() {
  document.getElementById("settingStartDay").value =
    userSettings.month_start_day;
  document.getElementById("settingEndDay").value = userSettings.month_end_day;
  document.getElementById("settingCurrency").value = userSettings.currency;
  document.getElementById("settingsModal").classList.add("show");
  // Always load fresh categories & usage metrics when opening settings
  loadCategories();
}

async function handleSaveSettings() {
  const day = parseInt(document.getElementById("settingStartDay").value);
  const endDay = parseInt(document.getElementById("settingEndDay").value) || 0;
  const cur = document.getElementById("settingCurrency").value.trim() || "Rs";

  if (day < 1 || day > 28) {
    toast("Start day must be 1-28", "error");
    return;
  }
  if (endDay < 0 || endDay > 28) {
    toast("End day must be 0-28", "error");
    return;
  }
  if (endDay > 0 && endDay === day) {
    toast("End day cannot be the same as start day", "error");
    return;
  }

  try {
    const res = await fetch("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        month_start_day: day,
        month_end_day: endDay,
        currency: cur,
      }),
    });
    if (res.ok) {
      userSettings.month_start_day = day;
      userSettings.month_end_day = endDay;
      userSettings.currency = cur;
      document.getElementById("settingsModal").classList.remove("show");
      toast("Settings saved", "success");
      renderMonthLabel();
      await loadAll();
    } else {
      toast("Failed to save", "error");
    }
  } catch {
    toast("Network error", "error");
  }
}

// ------ Tab Switching ------
function switchTab(tabName) {
  if (tabName === "whatsapp" && typeof isWhatsAppAllowed === "function" && !isWhatsAppAllowed()) {
    tabName = "budget";
  }
  document
    .querySelectorAll(".tab")
    .forEach((t) => t.classList.remove("active"));
  document
    .querySelectorAll(".tab-panel")
    .forEach((p) => p.classList.remove("active"));
  const tabEl = document.querySelector(`.tab[data-tab="${tabName}"]`);
  if (tabEl) tabEl.classList.add("active");
  const panelEl = document.getElementById(`panel-${tabName}`);
  if (panelEl) panelEl.classList.add("active");
  if (tabName === "whatsapp" && typeof loadWhatsAppStatus === "function" && typeof isWhatsAppAllowed === "function" && isWhatsAppAllowed()) {
    loadWhatsAppStatus(true);
  }
}

// ------ Load All Data ------
async function loadAll() {
  const month = getMonthKey();
  showLoading("expensesList");
  showLoading("budgetList");
  showLoading("incomeList");
  await Promise.all([
    loadExpenses(month),
    loadBudget(month),
    loadIncome(month),
    loadNextBudget(getNextMonthKey()),
    loadCardLogs(month),
  ]);
  // Re-render budget AFTER expenses are loaded (fixes race condition where
  // loadBudget finishes before loadExpenses, causing spent to show as 0)
  displayBudget();
  updateBudgetSummary();
  if (typeof populateBudgetTags === "function") populateBudgetTags();
  displayNextBudget();
  updateNextBudgetSummary();
  displayCreditCard();
  updateBalanceBar();
  updateTagFilter();
  if (document.getElementById("panel-trends").classList.contains("active"))
    renderCharts();
}

// Synchronize all views, summaries, and balance metrics across all tabs
function syncAllViews() {
  displayBudget();
  updateBudgetSummary();
  displayExpenses();
  displayCreditCard();
  displayIncome();
  updateIncomeSummary();
  displayNextBudget();
  updateNextBudgetSummary();
  updateBalanceBar();
  if (typeof populateBudgetTags === "function") populateBudgetTags();
  if (typeof updateTagFilter === "function") updateTagFilter();
  if (typeof renderChartsIfActive === "function") renderChartsIfActive();
}

// Full refresh triggered by the refresh button or manual request
async function refreshDashboard(showToastNotification = false) {
  const btn = document.getElementById("refreshBtn");
  if (btn) btn.classList.add("spinning");
  try {
    await loadAll();
    if (showToastNotification) {
      toast("Dashboard refreshed", "success");
    }
  } catch (err) {
    console.error("Dashboard refresh error:", err);
    if (showToastNotification) {
      toast("Failed to refresh dashboard", "error");
    }
  } finally {
    if (btn) {
      setTimeout(() => btn.classList.remove("spinning"), 400);
    }
  }
}


// =============================================
// EXPENSES
// =============================================
async function loadExpenses(month) {
  try {
    // H2 FIX: Use server-side date range filtering
    // Fetch current month + previous month for comparison charts
    const { from, to } = getDateRangeForMonth(month, 1); // 1 extra month for vs-last-month
    console.log(
      `Loading expenses for month: ${month}, from: ${from}, to: ${to}`,
    );
    const res = await fetch(`/api/expenses?from=${from}&to=${to}`, {
      credentials: "include",
    });
    console.log(`Expenses API response status: ${res.status}`);
    if (!res.ok) {
      const errorData = await res.json().catch(() => ({}));
      console.error("Expenses API error:", errorData);

      // Check if it's a database table missing error
      if (
        errorData.error &&
        errorData.error.includes("relation") &&
        errorData.error.includes("does not exist")
      ) {
        document.getElementById("expensesList").innerHTML = `
          <div style="padding: 20px; text-align: center;">
            <p style="color: var(--orange); font-size: 16px; margin-bottom: 15px;">
              ⚠️ Database tables not found
            </p>
            <p style="color: var(--text-secondary); margin-bottom: 15px;">
              The database needs to be set up first.
            </p>
            <a href="/setup.html" style="color: var(--accent); text-decoration: underline;">
              → Go to Database Setup
            </a>
          </div>
        `;
        return;
      }

      throw new Error(errorData.error || `HTTP ${res.status}`);
    }
    const data = await res.json();
    console.log(`Received ${data.expenses?.length || 0} expenses from API`);
    allExpenses = data.expenses || [];
    const currentRange = getDateRangeForMonth(month, 0);
    expenses = allExpenses.filter((exp) => {
      const dStr = exp.date.split("T")[0];
      return dStr >= currentRange.from && dStr <= currentRange.to;
    });
    console.log(`Filtered to ${expenses.length} expenses for current month`);
    displayExpenses();
  } catch (err) {
    console.error("Failed to load expenses:", err);
    document.getElementById("expensesList").innerHTML =
      '<p class="empty-msg" style="color:var(--red)">Failed to load expenses. Check console for details.</p>';
  }
}

function displayExpenses() {
  const list = document.getElementById("expensesList");
  let filtered = currentFilter
    ? expenses.filter((e) => e.category === currentFilter)
    : expenses;

  // Apply tag filter (uses budget_tag field)
  if (currentTagFilter) {
    filtered = filtered.filter(
      (e) => e.budget_tag && e.budget_tag.toLowerCase() === currentTagFilter.toLowerCase(),
    );
  }

  // Apply search query
  if (searchQuery) {
    filtered = filtered.filter(
      (e) =>
        (e.title && e.title.toLowerCase().includes(searchQuery)) ||
        (e.notes && e.notes.toLowerCase().includes(searchQuery)) ||
        (e.category && e.category.toLowerCase().includes(searchQuery)) ||
        (e.amount && String(e.amount).includes(searchQuery)) ||
        (e.tags &&
          e.tags.some((t) => t.name.toLowerCase().includes(searchQuery))),
    );
  }
  updateDailySummary(filtered);
  if (filtered.length === 0) {
    list.innerHTML = '<p class="empty-msg">No expenses logged this month.</p>';
    return;
  }
  filtered.sort((a, b) => new Date(b.date) - new Date(a.date));
  list.innerHTML = filtered
    .map(
      (exp) => `
    <div class="expense-item">
      <div class="expense-row">
        <div class="expense-left">
          <div class="expense-title-text">${esc(exp.title)}</div>
          <div class="expense-meta">
            <span class="expense-cat">${getCatIcon(exp.category)} ${esc(exp.category)}</span>
            <span>${fmtDate(exp.date)}</span>
            ${getExpenseCardType(exp) === 'platinum' ? `<span style="background: rgba(59, 130, 246, 0.15); color: #3b82f6; border: 1px solid rgba(59, 130, 246, 0.3); padding: 2px 7px; border-radius: 6px; font-weight: 600; font-size: 0.72rem;">🥈 Platinum</span>` : getExpenseCardType(exp) === 'flexi' ? `<span style="background: rgba(168, 85, 247, 0.15); color: #a855f7; border: 1px solid rgba(168, 85, 247, 0.3); padding: 2px 7px; border-radius: 6px; font-weight: 600; font-size: 0.72rem;">💳 Flexi</span>` : ''}
          </div>
          ${exp.notes ? `<div class="expense-notes-text">${esc(exp.notes)}</div>` : ""}
          ${exp.budget_tag ? `<div class="expense-tags"><span class="tag-badge" style="background: var(--accent-alpha); color: var(--accent); border: 1px solid var(--accent)40;">📌 ${esc(exp.budget_tag)}</span></div>` : getExpenseTagsHTML(exp.tags)}
        </div>
        <div class="expense-amount-val">${fmtCurr(exp.amount)}</div>
      </div>
      <div class="expense-actions">
        <button class="btn-sm" data-action="editExpense" data-id="${exp.id}" aria-label="Edit expense ${esc(exp.title)}">Edit</button>
        <button class="btn-sm delete" data-action="deleteExpense" data-id="${exp.id}" aria-label="Delete expense ${esc(exp.title)}">Delete</button>
      </div>
    </div>`,
    )
    .join("");
}

function updateDailySummary(filteredData = expenses) {
  const total = filteredData.reduce((s, e) => s + parseFloat(e.amount), 0);
  const today = new Date().toISOString().split("T")[0];
  const todayTotal = filteredData
    .filter((e) => (e.date || "").split("T")[0] === today)
    .reduce((s, e) => s + parseFloat(e.amount), 0);
  document.getElementById("dailyTotalSpent").textContent = `${fmtCurr(total)}`;
  document.getElementById("dailyTodaySpent").textContent =
    `${fmtCurr(todayTotal)}`;
  document.getElementById("dailyTotalEntries").textContent =
    filteredData.length;
}

async function handleAddExpense(e) {
  e.preventDefault();
  const form = e.target;
  const title = form.title ? form.title.value.trim() : "";
  const amount = form.amount ? form.amount.value : "";
  const category = form.category ? form.category.value : "";
  const date = form.date ? form.date.value : "";

  console.log("handleAddExpense called:", { title, amount, category, date });

  if (!title || !amount || !category || !date) {
    console.warn("Expense form validation failed:", { title, amount, category, date });
    toast("Please fill all required fields", "error");
    return;
  }

  // Get selected budget tag from dropdown
  const tagSelect = document.getElementById("expenseTag");
  const budgetTag = tagSelect ? tagSelect.value : "";
  const paymentMethodEl = document.getElementById("expensePaymentMethod");
  const payment_method = paymentMethodEl ? paymentMethodEl.value : "cash";
  const data = { title, amount, category, date, notes: "", budget_tag: budgetTag || null, payment_method };

  try {
    const res = await fetch("/api/expenses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(data),
    });
    if (res.ok) {

      form.reset();
      setDefaultDate();
      toast("Expense logged", "success");
      await loadExpenses(getMonthKey());
      syncAllViews();
    } else {
      const r = await res.json().catch(() => ({}));
      console.error("Add expense API error:", r);
      toast(r.error || "Failed to add expense", "error");
    }
  } catch (err) {
    console.error("Add expense network error:", err);
    toast("Network error: " + (err.message || "unknown"), "error");
  }
}

function openEditModal(id) {
  const exp = expenses.find((e) => e.id == id);
  if (!exp) return;
  document.getElementById("editExpenseId").value = exp.id;
  document.getElementById("editExpenseTitle").value = exp.title;
  document.getElementById("editExpenseAmount").value = exp.amount;
  document.getElementById("editExpenseCategory").value = exp.category;
  document.getElementById("editExpenseDate").value = exp.date.split("T")[0];

  // Load existing budget_tag for this expense to prepopulate dropdown
  const editExpenseTagDropdown = document.getElementById("editExpenseTag");
  if (editExpenseTagDropdown) {
    editExpenseTagDropdown.value = exp.budget_tag || "";
  }

  // Prepopulate payment method dropdown
  const editExpensePaymentMethodDropdown = document.getElementById("editExpensePaymentMethod");
  if (editExpensePaymentMethodDropdown) {
    let pm = exp.payment_method || "cash";
    if (pm === "credit_card") pm = "platinum_card";
    editExpensePaymentMethodDropdown.value = pm;
  }

  document.getElementById("editModal").classList.add("show");
}

function closeEditModal() {
  document.getElementById("editModal").classList.remove("show");
  editSelectedExpenseTags = [];
  const editSelectedTagsEl = document.getElementById("editSelectedTags");
  if (editSelectedTagsEl) editSelectedTagsEl.innerHTML = "";
}

async function handleEditExpense(e) {
  e.preventDefault();
  const id = document.getElementById("editExpenseId").value;
  const form = e.target;
  const tagSelect = document.getElementById("editExpenseTag");
  const budgetTag = tagSelect ? tagSelect.value : "";
  const editPaymentMethodEl = document.getElementById("editExpensePaymentMethod");
  const payment_method = editPaymentMethodEl ? editPaymentMethodEl.value : "cash";
  const data = {
    title: form.title.value.trim(),
    amount: form.amount.value,
    category: form.category.value,
    date: form.date.value,
    notes: "",
    budget_tag: budgetTag || null,
    payment_method,
  };
  try {
    const res = await fetch(`/api/expenses/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(data),
    });
    if (res.ok) {
      closeEditModal();
      toast("Expense updated", "success");
      await loadExpenses(getMonthKey());
      syncAllViews();
    } else {
      const errData = await res.json().catch(() => ({}));
      toast(errData.error || "Failed to update", "error");
    }
  } catch (err) {
    console.error("Edit expense error:", err);
    toast("Network error", "error");
  }
}

async function handleDelete(id) {
  if (!confirm("Delete this expense?")) return;
  try {
    const res = await fetch(`/api/expenses/${id}`, {
      method: "DELETE",
      credentials: "include",
    });
    if (res.ok) {
      toast("Deleted", "success");
      await loadExpenses(getMonthKey());
      syncAllViews();
    }
  } catch {
    toast("Failed", "error");
  }
}

// =============================================
// BUDGET
// NOTE: budget items and total limits are set per cycle (month key) on backend
// =============================================
async function loadBudget(month) {
  try {
    const res = await fetch(`/api/budget?month=${month}`, {
      credentials: "include",
    });
    if (!res.ok) throw new Error();
    const data = await res.json();
    budgetItems = data.items || [];
    populateBudgetTags();
    displayBudget();
    updateBudgetSummary();
  } catch {
    document.getElementById("budgetList").innerHTML =
      '<p class="empty-msg" style="color:var(--red)">Failed to load budget.</p>';
  }
}

function displayBudget() {
  const list = document.getElementById("budgetList");
  if (budgetItems.length === 0) {
    list.innerHTML =
      '<p class="empty-msg">No budget limits defined for this cycle.</p>';
    return;
  }

  // Preserve which category groups were expanded before re-rendering
  const toggleAllBudgetBtn = document.getElementById("toggleAllBudgetBtn");
  const previouslyExpanded = new Set();
  const existingGroups = list.querySelectorAll(".budget-category-group");
  existingGroups.forEach((group) => {
    const sub = group.querySelector(".budget-sub-items");
    const catGroup = group.dataset.categoryGroup;
    if (sub && sub.style.display !== "none" && catGroup) {
      previouslyExpanded.add(catGroup);
    }
  });

  // Group items by category
  const grouped = {};
  budgetItems.forEach((item) => {
    const cat = item.category || "Other";
    if (!grouped[cat]) grouped[cat] = [];
    grouped[cat].push(item);
  });

  // Group items by category and compute category totals
  const categoryGroups = Object.entries(grouped).map(([cat, items]) => {
    const categoryLimit = items.reduce((s, i) => s + parseFloat(i.amount), 0);
    const catExpenses = expenses.filter((e) => e.category === cat);
    const categorySpent = catExpenses.reduce(
      (s, e) => s + parseFloat(e.amount),
      0,
    );
    const categoryRemaining = categoryLimit - categorySpent;
    return {
      cat,
      items,
      categoryLimit,
      catExpenses,
      categorySpent,
      categoryRemaining,
    };
  });

  // Sort categories: based on amount left (descending).
  // Any budget category that is fully used (remaining <= 0) moves downward.
  categoryGroups.sort((a, b) => {
    if (b.categoryRemaining !== a.categoryRemaining) {
      return b.categoryRemaining - a.categoryRemaining;
    }
    return a.cat.localeCompare(b.cat, undefined, { sensitivity: "base" });
  });

  let html = "";
  categoryGroups.forEach(
    ({
      cat,
      items,
      categoryLimit,
      catExpenses,
      categorySpent,
      categoryRemaining,
    }) => {
      const isOver = categoryRemaining < 0;
      const pct =
        categoryLimit > 0
          ? Math.min((categorySpent / categoryLimit) * 100, 100)
          : 0;
      const pctUsed =
        categoryLimit > 0
          ? ((categorySpent / categoryLimit) * 100).toFixed(0)
          : 0;

      const shouldOpen = previouslyExpanded.has(cat);
      html += `<div class="budget-category-group" data-category-group="${esc(cat)}">`;
      // Category header with totals
      html += `
        <div class="budget-cat-header ${isOver ? "over-budget" : ""}">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
            <div style="font-weight: 700; font-size: 1.05rem;">${getCatIcon(cat)} ${esc(cat)} <span class="budget-cat-count">${items.length} item${items.length > 1 ? "s" : ""}</span></div>
            <div style="display: flex; align-items: center; gap: 8px;">
              <span class="budget-pct-badge ${isOver ? "over" : pct > 80 ? "warn" : "ok"}">${isOver ? pctUsed + "% ⚠" : pctUsed + "% used"}</span>
            </div>
          </div>
          <div style="display: flex; justify-content: space-between; font-size: 0.85rem; margin-bottom: 6px; color:var(--text-secondary);">
            <span>Limit: <strong style="color:var(--text-primary)">${fmtCurr(categoryLimit)}</strong></span>
            <span>Spent: <span style="color:var(--orange); font-weight:600">${fmtCurr(categorySpent)}</span></span>
            <span>${isOver ? "Over:" : "Left:"} <strong class="${isOver ? "text-red" : "text-green"}">${fmtCurr(Math.abs(categoryRemaining))}</strong></span>
          </div>
          <div class="progress-bar" style="height: 8px; background: var(--border); border-radius: 4px; overflow: hidden;">
            <div class="progress-bar-fill" style="height: 100%; width:${pct}%; background:${isOver ? "var(--red)" : pct > 80 ? "var(--orange)" : "var(--accent)"}; transition: width 0.3s ease;"></div>
          </div>
        </div>`;

      // Allocate expenses to items to prevent double-counting
      html += `<div class="budget-sub-items" style="display: ${shouldOpen ? "block" : "none"};">`;
      let itemSpends = items.map(() => 0);
      let unallocatedSpent = 0;

      catExpenses.forEach((e) => {
        const eBudgetTag = (e.budget_tag || "").toLowerCase().trim();
        let matchedIdx = -1;

        // Match via budget_tag field (saved directly on the expense record)
        if (eBudgetTag) {
          for (let i = 0; i < items.length; i++) {
            const bTitle = items[i].title.toLowerCase().trim();
            if (eBudgetTag === bTitle) {
              matchedIdx = i;
              break;
            }
          }
        }

        if (matchedIdx !== -1) {
          itemSpends[matchedIdx] += parseFloat(e.amount);
        } else {
          unallocatedSpent += parseFloat(e.amount);
        }
      });

      // Prepare items with their allocated spends and remaining budget
      const itemsWithSpend = items.map((item, idx) => ({
        item,
        limit: parseFloat(item.amount),
        itemSpent: itemSpends[idx],
        subRemaining: parseFloat(item.amount) - itemSpends[idx],
      }));

      // Sort items within category: based on amount left (descending), then alphabetically.
      // Fully used / over-budget items move downward.
      itemsWithSpend.sort((a, b) => {
        if (b.subRemaining !== a.subRemaining) {
          return b.subRemaining - a.subRemaining;
        }
        return (a.item.title || "").localeCompare(b.item.title || "", undefined, {
          sensitivity: "base",
        });
      });

      // Individual sub-items
      itemsWithSpend.forEach(({ item, limit, itemSpent, subRemaining }) => {
        const shareOfCategory = categoryLimit > 0 ? limit / categoryLimit : 0;
        const subIsOver = subRemaining < 0;
        const subPct = limit > 0 ? Math.min((itemSpent / limit) * 100, 100) : 0;
        const subPctUsed = limit > 0 ? ((itemSpent / limit) * 100).toFixed(0) : 0;
        const sharePct = (shareOfCategory * 100).toFixed(0);

        html += `
        <div class="budget-sub-item">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
            <div style="display: flex; align-items: center; gap: 8px;">
              <span class="budget-sub-dot ${subIsOver ? "over" : subPct > 80 ? "warn" : ""}"></span>
              <span style="font-weight: 600; font-size: 0.9rem;">${esc(item.title)}</span>
              ${String(item.is_repeating) === 'false' 
                ? '<span class="badge" style="background:var(--orange);color:#fff;font-size:0.65rem;padding:2px 4px;border-radius:4px;">1️⃣</span>' 
                : '<span class="badge" style="background:var(--blue);color:#fff;font-size:0.65rem;padding:2px 4px;border-radius:4px;">🔁</span>'}
              <span class="budget-sub-pct">${sharePct}% of ${esc(cat)}</span>
            </div>
            <div style="display: flex; align-items: center; gap: 6px;">
              <span class="budget-pct-badge sm ${subIsOver ? "over" : subPct > 80 ? "warn" : "ok"}">${subPctUsed}%</span>
              <div class="budget-actions">
                <button class="btn-sm" data-action="editBudget" data-id="${item.id}" aria-label="Edit budget item ${esc(item.title)}">Edit</button>
                <button class="btn-sm delete" data-action="deleteBudget" data-id="${item.id}" aria-label="Delete budget item ${esc(item.title)}">✕</button>
              </div>
            </div>
          </div>
          <div style="display: flex; justify-content: space-between; font-size: 0.8rem; color:var(--text-muted); margin-bottom: 4px;">
            <span>Limit: ${fmtCurr(limit)}</span>
            <span>Spent: <span style="color:var(--orange)">${fmtCurr(itemSpent)}</span></span>
            <span>${subIsOver ? "Over:" : "Left:"} <span class="${subIsOver ? "text-red" : "text-green"}">${fmtCurr(Math.abs(subRemaining))}</span></span>
          </div>
          <div class="progress-bar" style="height: 4px; background: var(--border); border-radius: 2px; overflow: hidden;">
            <div class="progress-bar-fill" style="height: 100%; width:${subPct}%; background:${subIsOver ? "var(--red)" : subPct > 80 ? "var(--orange)" : "var(--green)"}; transition: width 0.3s ease;"></div>
          </div>
        </div>`;
      });

      if (unallocatedSpent > 0) {
        html += `
        <div class="budget-sub-item">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
            <div style="display: flex; align-items: center; gap: 8px;">
              <span class="budget-sub-dot over"></span>
              <span style="font-weight: 600; font-size: 0.9rem;">Uncategorized / Other</span>
            </div>
            <div style="display: flex; align-items: center; gap: 6px;">
               <span class="budget-pct-badge sm over">Unplanned</span>
            </div>
          </div>
          <div style="display: flex; justify-content: space-between; font-size: 0.8rem; color:var(--text-muted); margin-bottom: 4px;">
            <span>Limit: ${fmtCurr(0)}</span>
            <span>Spent: <span style="color:var(--orange)">${fmtCurr(unallocatedSpent)}</span></span>
            <span>Over: <span class="text-red">${fmtCurr(unallocatedSpent)}</span></span>
          </div>
          <div class="progress-bar" style="height: 4px; background: var(--border); border-radius: 2px; overflow: hidden;">
            <div class="progress-bar-fill" style="height: 100%; width:100%; background:var(--red); transition: width 0.3s ease;"></div>
          </div>
        </div>`;
      }
      html += `</div>`; // Close sub-items
      html += `</div>`;
    }
  );

  // ===== UNPLANNED SPENDING SECTION =====
  // Find expenses in categories that have NO budget items at all
  const budgetedCategories = new Set(
    budgetItems.map((i) => i.category || "Other"),
  );
  const unplannedExpenses = expenses.filter(
    (e) => !budgetedCategories.has(e.category),
  );

  if (unplannedExpenses.length > 0) {
    // Group unplanned expenses by category
    const unplannedGrouped = {};
    unplannedExpenses.forEach((e) => {
      const cat = e.category || "Other";
      if (!unplannedGrouped[cat]) unplannedGrouped[cat] = [];
      unplannedGrouped[cat].push(e);
    });

    const totalUnplanned = unplannedExpenses.reduce(
      (s, e) => s + parseFloat(e.amount),
      0,
    );

    const shouldOpenUnplanned = previouslyExpanded.has("__unplanned__");
    html += `
    <div class="budget-category-group unplanned-section" data-category-group="__unplanned__">
      <div class="budget-cat-header over-budget" style="border-left: 3px solid var(--red); padding-left: 12px;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
          <div style="font-weight: 700; font-size: 1.1rem; color: var(--red);">⚠️ Unplanned Spending <span class="budget-cat-count">${unplannedExpenses.length} expense${unplannedExpenses.length > 1 ? "s" : ""} in ${Object.keys(unplannedGrouped).length} categor${Object.keys(unplannedGrouped).length > 1 ? "ies" : "y"}</span></div>
          <span class="budget-pct-badge over">No Budget Set</span>
        </div>
        <div style="display: flex; justify-content: space-between; font-size: 0.85rem; margin-bottom: 6px; color:var(--text-secondary);">
          <span>Limit: <strong style="color:var(--text-muted)">Not Set</strong></span>
          <span>Total Spent: <span style="color:var(--red); font-weight:700">${fmtCurr(totalUnplanned)}</span></span>
        </div>
        <div style="font-size: 0.8rem; color:var(--text-muted); margin-bottom: 6px;">
          These expenses don't have matching budget limits. Add budget items for these categories to track them properly.
        </div>
        <div class="progress-bar" style="height: 8px; background: var(--border); border-radius: 4px; overflow: hidden;">
          <div class="progress-bar-fill" style="height: 100%; width:100%; background:var(--red); transition: width 0.3s ease;"></div>
        </div>
      </div>`;

    // Show each unplanned category with its expenses
    html += `<div class="budget-sub-items" style="display: ${shouldOpenUnplanned ? "block" : "none"};">`;
    Object.entries(unplannedGrouped).forEach(([cat, catExps]) => {
      const catTotal = catExps.reduce((s, e) => s + parseFloat(e.amount), 0);
      catExps.sort((a, b) => new Date(b.date) - new Date(a.date));

      html += `
      <div class="budget-sub-item" style="border-left: 2px solid var(--red); margin-left: 4px; padding-left: 10px;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
          <div style="display: flex; align-items: center; gap: 8px;">
            <span class="budget-sub-dot over"></span>
            <span style="font-weight: 700; font-size: 0.95rem;">${getCatIcon(cat)} ${esc(cat)}</span>
            <span class="budget-sub-pct">${catExps.length} expense${catExps.length > 1 ? "s" : ""}</span>
          </div>
          <div style="display: flex; align-items: center; gap: 6px;">
            <span style="font-weight: 700; color: var(--red);">${fmtCurr(catTotal)}</span>
            <span class="budget-pct-badge sm over">Unplanned</span>
          </div>
        </div>`;

      // List each individual expense in this unplanned category
      catExps.forEach((exp) => {
        html += `
        <div style="display: flex; justify-content: space-between; align-items: center; padding: 4px 0 4px 24px; font-size: 0.82rem; color: var(--text-secondary); border-bottom: 1px solid var(--border);">
          <div style="display: flex; align-items: center; gap: 6px;">
            <span style="color: var(--red); font-size: 0.7rem;">●</span>
            <span style="font-weight: 500;">${esc(exp.title)}</span>
            <span style="color: var(--text-muted); font-size: 0.75rem;">${fmtDate(exp.date)}</span>
          </div>
          <span style="font-weight: 600; color: var(--orange);">${fmtCurr(exp.amount)}</span>
        </div>`;
      });

      html += `</div>`;
    });

    html += `</div>`; // Close sub-items
    html += `</div>`;
  }

  list.innerHTML = html;

  if (toggleAllBudgetBtn) {
    const subItems = list.querySelectorAll(".budget-sub-items");
    if (subItems.length > 0) {
      const anyOpen = Array.from(subItems).some((el) => el.style.display !== "none");
      toggleAllBudgetBtn.textContent = anyOpen ? "Collapse All ▲" : "Expand All ▼";
    }
  }
}

function updateBudgetSummary() {
  const totalLimit = budgetItems.reduce((s, i) => s + parseFloat(i.amount), 0);

  let remaining = 0;
  const groupedBudget = {};
  budgetItems.forEach((item) => {
    const cat = item.category || "Other";
    if (!groupedBudget[cat]) groupedBudget[cat] = 0;
    groupedBudget[cat] += parseFloat(item.amount);
  });
  
  Object.entries(groupedBudget).forEach(([cat, limit]) => {
    const catTotalSpent = expenses
      .filter((e) => (e.category || "Other") === cat)
      .reduce((s, e) => s + parseFloat(e.amount), 0);
    if (limit > catTotalSpent) {
      remaining += (limit - catTotalSpent);
    }
  });

  const incomeTotal = incomeEntries.reduce((s, e) => s + parseFloat(e.amount), 0);
  const totalSpent = expenses.reduce((s, e) => s + parseFloat(e.amount), 0);
  const available = incomeTotal - totalSpent;
  const extraAvailable = available - remaining;

  // Calculate One-Time vs Repeating expenses
  const repeatingExpenses = expenses.filter(e => {
    const b = budgetItems.find(b => b.title === e.budget_tag);
    // If budget isn't found, default to repeating for now, or consider it repeating if is_repeating !== false
    return !b || String(b.is_repeating) !== 'false';
  }).reduce((s, e) => s + parseFloat(e.amount), 0);

  const oneTimeExpenses = expenses.filter(e => {
    const b = budgetItems.find(b => b.title === e.budget_tag);
    return b && String(b.is_repeating) === 'false';
  }).reduce((s, e) => s + parseFloat(e.amount), 0);

  if (document.getElementById("budgetTotalPlanned")) {
    document.getElementById("budgetTotalPlanned").textContent = `${fmtCurr(totalLimit)}`;
  }
  if (document.getElementById("budgetTotalRemaining")) {
    document.getElementById("budgetTotalRemaining").textContent = `${fmtCurr(remaining)}`;
    document.getElementById("budgetTotalRemaining").className =
      remaining < 0 ? "summary-num text-red" : "summary-num text-orange";
  }
  if (document.getElementById("budgetTotalSpent")) {
    document.getElementById("budgetTotalSpent").textContent = `${fmtCurr(available)}`;
    document.getElementById("budgetTotalSpent").className =
      available < 0 ? "summary-num text-red" : "summary-num text-accent";
  }
  if (document.getElementById("budgetUnplannedSpent")) {
    document.getElementById("budgetUnplannedSpent").textContent = `${fmtCurr(extraAvailable)}`;
    document.getElementById("budgetUnplannedSpent").className =
      extraAvailable < 0 ? "summary-num text-red" : "summary-num text-green";
  }
  if (document.getElementById("budgetRepeatingExpenses")) {
    document.getElementById("budgetRepeatingExpenses").textContent = `${fmtCurr(repeatingExpenses)}`;
  }
  if (document.getElementById("budgetOneTimeExpenses")) {
    document.getElementById("budgetOneTimeExpenses").textContent = `${fmtCurr(oneTimeExpenses)}`;
  }
}

async function handleAddBudget(e) {
  e.preventDefault();
  const title = document.getElementById("budgetTitle").value.trim();
  const category = document.getElementById("budgetCategory").value;
  const amount = document.getElementById("budgetAmount").value;
  const radioNode = document.querySelector('input[name="budgetIsRepeating"]:checked');
  const is_repeating = radioNode ? radioNode.value === "true" : true;
  if (!title || !category || !amount) return;
  // No duplicate restriction — multiple items per category allowed (e.g. Milk + Lunch under Food)
  try {
    const res = await fetch("/api/budget", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        title,
        category,
        amount: parseFloat(amount),
        month: getMonthKey(),
        is_repeating,
      }),
    });
    if (res.ok) {
      e.target.reset();
      toast("Budget limit added", "success");
      await loadBudget(getMonthKey());
      syncAllViews();
    } else {
      const d = await res.json();
      toast(d.error || "Failed", "error");
    }
  } catch {
    toast("Network error", "error");
  }
}

async function handleCloneBudget() {
  const lastMonth = new Date(
    currentMonth.getFullYear(),
    currentMonth.getMonth() - 1,
    1,
  );
  const lastMonthKey = getMonthKey(lastMonth);
  try {
    const res = await fetch(`/api/budget?month=${lastMonthKey}`, {
      credentials: "include",
    });
    if (!res.ok) throw new Error();
    const data = await res.json();
    const oldItems = data.items || [];
    if (oldItems.length === 0) {
      toast("No budget items in previous cycle.", "error");
      return;
    }

    let cloned = 0;
    for (const item of oldItems) {
      const cat = item.category || "Other";
      // Check by title+category to allow multiple items per category
      if (
        !budgetItems.some(
          (i) => i.title === item.title && (i.category || "Other") === cat,
        )
      ) {
        await fetch("/api/budget", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            title: item.title,
            category: cat,
            amount: parseFloat(item.amount),
            month: getMonthKey(),
          }),
        });
        cloned++;
      }
    }
    if (cloned > 0) {
      toast(`${cloned} budget items cloned`, "success");
      await loadBudget(getMonthKey());
      syncAllViews();
    } else {
      toast("No new budget items to clone (already exist)", "error");
    }
  } catch {
    toast("Failed to clone budget", "error");
  }
}

function openEditBudgetModal(id) {
  const item = budgetItems.find((e) => e.id == id);
  if (!item) return;
  document.getElementById("editBudgetId").value = item.id;
  document.getElementById("editBudgetTitle").value = item.title;
  document.getElementById("editBudgetCategory").value =
    item.category || "Other";
  
  const repeatVal = String(item.is_repeating) === "false" ? "false" : "true";
  const editRepeatTrue = document.getElementById("editRepeatTrue");
  const editRepeatFalse = document.getElementById("editRepeatFalse");
  if (editRepeatTrue && editRepeatFalse) {
    if (repeatVal === "true") editRepeatTrue.checked = true;
    else editRepeatFalse.checked = true;
  }
  
  document.getElementById("editBudgetAmount").value = item.amount;
  document.getElementById("editBudgetModal").classList.add("show");
}

function closeEditBudgetModal() {
  const modal = document.getElementById("editBudgetModal");
  if (modal) modal.classList.remove("show");
}

async function handleEditBudget(e) {
  e.preventDefault();
  const id = document.getElementById("editBudgetId").value;
  const form = e.target;
  const radioNode = document.querySelector('input[name="editBudgetIsRepeating"]:checked');
  const data = {
    title: form.title.value.trim(),
    category: form.category.value,
    amount: form.amount.value,
    is_repeating: radioNode ? radioNode.value === "true" : true,
  };
  try {
    const res = await fetch(`/api/budget/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(data),
    });
    if (res.ok) {
      closeEditBudgetModal();
      toast("Budget limit updated", "success");
      await loadBudget(getMonthKey());
      syncAllViews();
    } else toast("Failed to update", "error");
  } catch {
    toast("Network error", "error");
  }
}

async function deleteBudget(id) {
  if (!confirm("Delete this budget limit?")) return;
  try {
    const res = await fetch(`/api/budget/${id}`, {
      method: "DELETE",
      credentials: "include",
    });
    if (res.ok) {
      toast("Deleted", "success");
      await loadBudget(getMonthKey());
      syncAllViews();
    }
  } catch {
    toast("Failed", "error");
  }
}

// =============================================
// NEXT MONTH BUDGET PLAN
// =============================================
async function loadNextBudget(month) {
  try {
    const res = await fetch(`/api/budget?month=${month}`, {
      credentials: "include",
    });
    if (!res.ok) throw new Error();
    const data = await res.json();
    nextBudgetItems = data.items || [];
    displayNextBudget();
    updateNextBudgetSummary();
  } catch {
    const el = document.getElementById("nextBudgetList");
    if (el)
      el.innerHTML =
        '<p class="empty-msg" style="color:var(--red)">Failed to load next month budget.</p>';
  }
}

function displayNextBudget() {
  const list = document.getElementById("nextBudgetList");
  if (!list) return;
  if (nextBudgetItems.length === 0) {
    list.innerHTML =
      '<p class="empty-msg">No budget items planned for next month yet. Add items above or copy from current month!</p>';
    return;
  }

  // Preserve which category groups were expanded before re-rendering
  const toggleAllNextBtn = document.getElementById("toggleAllNextBudgetBtn");
  const previouslyNextExpanded = new Set();
  const existingNextGroups = list.querySelectorAll(".budget-category-group");
  existingNextGroups.forEach((group) => {
    const sub = group.querySelector(".budget-sub-items");
    const catGroup = group.dataset.categoryGroup;
    if (sub && sub.style.display !== "none" && catGroup) {
      previouslyNextExpanded.add(catGroup);
    }
  });

  // Group by category
  const grouped = {};
  nextBudgetItems.forEach((item) => {
    const cat = item.category || "Other";
    if (!grouped[cat]) grouped[cat] = [];
    grouped[cat].push(item);
  });

  let html = "";
  Object.entries(grouped).forEach(([cat, items]) => {
    const categoryLimit = items.reduce((s, i) => s + parseFloat(i.amount), 0);
    // Compare with current month's total for this category
    const currentCatLimit = budgetItems
      .filter((b) => (b.category || "Other") === cat)
      .reduce((s, i) => s + parseFloat(i.amount), 0);
    const diff = categoryLimit - currentCatLimit;
    const diffLabel =
      currentCatLimit > 0
        ? diff > 0
          ? `▲ ${fmtCurr(diff)} more`
          : diff < 0
            ? `▼ ${fmtCurr(Math.abs(diff))} less`
            : "= Same"
        : "New Category";
    const diffClass =
      currentCatLimit > 0
        ? diff > 0
          ? "text-orange"
          : diff < 0
            ? "text-green"
            : "text-blue"
        : "text-accent";

    const shouldOpenNext = previouslyNextExpanded.has(cat);
    html += `<div class="budget-category-group next-budget-item" data-category-group="${esc(cat)}">`;
    // Category header
    html += `
      <div class="budget-cat-header">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
          <div style="font-weight: 700; font-size: 1.05rem;">${getCatIcon(cat)} ${esc(cat)}</div>
          <span class="${diffClass}" style="font-weight:600; font-size: 0.85rem;">${diffLabel}</span>
        </div>
        <div style="display: flex; justify-content: space-between; font-size: 0.88rem; margin-bottom: 6px; color:var(--text-secondary);">
          <span>Next Month Limit: <strong style="color:var(--text-primary)">${fmtCurr(categoryLimit)}</strong></span>
          <span>Current Month: <span style="color:var(--text-muted); font-weight:500">${currentCatLimit > 0 ? fmtCurr(currentCatLimit) : "—"}</span></span>
        </div>
        <div class="progress-bar" style="height: 6px; background: var(--border); border-radius: 3px; overflow: hidden;">
          <div class="progress-bar-fill" style="height: 100%; width:100%; background:var(--accent)"></div>
        </div>
      </div>`;

    // Sub-items
    html += `<div class="budget-sub-items" style="display: ${shouldOpenNext ? "block" : "none"};">`;
    items.forEach((item) => {
      const limit = parseFloat(item.amount);
      const itemPct =
        categoryLimit > 0 ? ((limit / categoryLimit) * 100).toFixed(0) : 0;
      html += `
      <div class="budget-sub-item">
        <div style="display: flex; justify-content: space-between; align-items: center;">
          <div style="display: flex; align-items: center; gap: 8px;">
            <span class="budget-sub-dot"></span>
            <span style="font-weight: 600; font-size: 0.9rem;">${esc(item.title)}</span>
            <span class="budget-sub-pct">${itemPct}%</span>
          </div>
          <div style="display: flex; align-items: center; gap: 8px;">
            <span style="font-weight: 700; font-size: 0.9rem;">${fmtCurr(limit)}</span>
            <div class="budget-actions">
              <button class="btn-sm" data-action="editNextBudget" data-id="${item.id}" aria-label="Edit next budget item ${esc(item.title)}">Edit</button>
              <button class="btn-sm delete" data-action="deleteNextBudget" data-id="${item.id}" aria-label="Delete next budget item ${esc(item.title)}">✕</button>
            </div>
          </div>
        </div>
      </div>`;
    });
    html += `</div>`; // Close sub-items
    html += `</div>`;
  });

  list.innerHTML = html;

  if (toggleAllNextBtn) {
    const subItems = list.querySelectorAll(".budget-sub-items");
    if (subItems.length > 0) {
      const anyOpen = Array.from(subItems).some((el) => el.style.display !== "none");
      toggleAllNextBtn.textContent = anyOpen ? "Collapse All ▲" : "Expand All ▼";
    }
  }
}

function updateNextBudgetSummary() {
  const totalLimit = nextBudgetItems.reduce(
    (s, i) => s + parseFloat(i.amount),
    0,
  );
  const categoriesCount = new Set(
    nextBudgetItems.map((i) => i.category || "Other"),
  ).size;
  const currentTotal = budgetItems.reduce(
    (s, i) => s + parseFloat(i.amount),
    0,
  );

  const el1 = document.getElementById("nextBudgetTotalPlanned");
  const el2 = document.getElementById("nextBudgetCategoriesCount");
  const el3 = document.getElementById("nextBudgetVsCurrent");

  if (el1) el1.textContent = fmtCurr(totalLimit);
  if (el2) el2.textContent = categoriesCount;
  if (el3) {
    if (currentTotal === 0 && totalLimit === 0) {
      el3.textContent = "—";
      el3.className = "summary-num";
    } else if (currentTotal === 0) {
      el3.textContent = "New Plan";
      el3.className = "summary-num text-accent";
    } else {
      const diff = totalLimit - currentTotal;
      const pct = ((diff / currentTotal) * 100).toFixed(0);
      if (Math.abs(diff) < 1) {
        el3.textContent = "~Same";
        el3.className = "summary-num text-blue";
      } else if (diff > 0) {
        el3.textContent = `▲ ${pct}% more`;
        el3.className = "summary-num text-orange";
      } else {
        el3.textContent = `▼ ${Math.abs(pct)}% less`;
        el3.className = "summary-num text-green";
      }
    }
  }
}

async function handleAddNextBudget(e) {
  e.preventDefault();
  const title = document.getElementById("nextBudgetTitle").value.trim();
  const category = document.getElementById("nextBudgetCategory").value;
  const amount = document.getElementById("nextBudgetAmount").value;
  if (!title || !category || !amount) return;
  // No duplicate restriction — multiple items per category allowed
  try {
    const res = await fetch("/api/budget", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        title,
        category,
        amount: parseFloat(amount),
        month: getNextMonthKey(),
      }),
    });
    if (res.ok) {
      e.target.reset();
      toast("Next month budget item added", "success");
      await loadNextBudget(getNextMonthKey());
      syncAllViews();
    } else {
      const d = await res.json();
      toast(d.error || "Failed", "error");
    }
  } catch {
    toast("Network error", "error");
  }
}

async function handleCopyCurrentBudget() {
  if (budgetItems.length === 0) {
    toast("No budget items in current month to copy!", "error");
    return;
  }
  const confirmCopy = confirm(
    `This will copy ${budgetItems.length} budget item(s) from current month to next month.\nExisting next month items with the same category will be skipped.\n\nContinue?`,
  );
  if (!confirmCopy) return;

  let copied = 0;
  let skipped = 0;
  for (const item of budgetItems) {
    const cat = item.category || "Other";
    if (
      nextBudgetItems.some(
        (i) => i.title === item.title && (i.category || "Other") === cat,
      )
    ) {
      skipped++;
      continue;
    }
    try {
      await fetch("/api/budget", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          title: item.title,
          category: cat,
          amount: parseFloat(item.amount),
          month: getNextMonthKey(),
        }),
      });
      copied++;
    } catch {
      /* skip failed */
    }
  }

  if (copied > 0) {
    toast(
      `${copied} budget item(s) copied to next month${skipped > 0 ? `, ${skipped} skipped (already exist)` : ""}`,
      "success",
    );
    await loadNextBudget(getNextMonthKey());
    syncAllViews();
  } else if (skipped > 0) {
    toast(
      `All items already exist in next month's budget (${skipped} skipped)`,
      "error",
    );
  } else {
    toast("Failed to copy budget items", "error");
  }
}

function openEditNextBudgetModal(id) {
  const item = nextBudgetItems.find((e) => e.id == id);
  if (!item) return;
  document.getElementById("editNextBudgetId").value = item.id;
  document.getElementById("editNextBudgetTitle").value = item.title;
  document.getElementById("editNextBudgetCategory").value =
    item.category || "Other";
  document.getElementById("editNextBudgetAmount").value = item.amount;
  document.getElementById("editNextBudgetModal").classList.add("show");
}

function closeEditNextBudgetModal() {
  const modal = document.getElementById("editNextBudgetModal");
  if (modal) modal.classList.remove("show");
}

async function handleEditNextBudget(e) {
  e.preventDefault();
  const id = document.getElementById("editNextBudgetId").value;
  const form = e.target;
  const data = {
    title: form.title.value.trim(),
    category: form.category.value,
    amount: form.amount.value,
  };
  try {
    const res = await fetch(`/api/budget/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(data),
    });
    if (res.ok) {
      closeEditNextBudgetModal();
      toast("Next month budget updated", "success");
      await loadNextBudget(getNextMonthKey());
      syncAllViews();
    } else toast("Failed to update", "error");
  } catch {
    toast("Network error", "error");
  }
}

async function deleteNextBudget(id) {
  if (!confirm("Delete this next month budget limit?")) return;
  try {
    const res = await fetch(`/api/budget/${id}`, {
      method: "DELETE",
      credentials: "include",
    });
    if (res.ok) {
      toast("Deleted", "success");
      await loadNextBudget(getNextMonthKey());
      syncAllViews();
    }
  } catch {
    toast("Failed", "error");
  }
}

// =============================================
// INCOME
// =============================================
async function loadIncome(month) {
  try {
    // H2 FIX: Use server-side date range filtering
    const { from, to } = getDateRangeForMonth(month, 0);
    const res = await fetch(`/api/income?from=${from}&to=${to}`, {
      credentials: "include",
    });
    if (!res.ok) throw new Error();
    const data = await res.json();
    const allIncome = data.entries || [];
    const currentRange = getDateRangeForMonth(month, 0);
    incomeEntries = allIncome.filter((exp) => {
      const dStr = exp.date.split("T")[0];
      return dStr >= currentRange.from && dStr <= currentRange.to;
    });
    displayIncome();
    updateIncomeSummary();
  } catch {
    incomeEntries = [];
    const el = document.getElementById("incomeList");
    if (el)
      el.innerHTML =
        '<p class="empty-msg" style="color:var(--red)">Failed to load income.</p>';
  }
}

function getSourceIcon(source) {
  const icons = {
    Salary: "💼",
    Freelance: "💻",
    Business: "🏢",
    Investment: "📈",
    Gift: "🎁",
    Refund: "↩️",
    Other: "📦",
  };
  return icons[source] || "📦";
}

function displayIncome() {
  const list = document.getElementById("incomeList");
  if (!list) return;
  if (incomeEntries.length === 0) {
    list.innerHTML = '<p class="empty-msg">No income recorded this month.</p>';
    return;
  }

  list.innerHTML = incomeEntries
    .map(
      (entry) => `
    <div class="income-item">
      <div class="income-row">
        <div class="income-left">
          <div class="income-title-text">${esc(entry.title)}</div>
          <div class="income-meta">
            <span class="income-source">${getSourceIcon(entry.source)} ${esc(entry.source)}</span>
            <span>${fmtDate(entry.date)}</span>
          </div>
          ${entry.notes ? `<div class="expense-notes-text">${esc(entry.notes)}</div>` : ""}
        </div>
        <div class="income-amount-val">+ ${fmtCurr(entry.amount)}</div>
      </div>
      <div class="income-actions">
        <button class="btn-sm" data-action="editIncome" data-id="${entry.id}" aria-label="Edit income ${esc(entry.title)}">Edit</button>
        <button class="btn-sm delete" data-action="deleteIncome" data-id="${entry.id}" aria-label="Delete income ${esc(entry.title)}">Delete</button>
      </div>
    </div>`,
    )
    .join("");
}

function updateIncomeSummary() {
  const total = incomeEntries.reduce((s, e) => s + parseFloat(e.amount), 0);
  const el1 = document.getElementById("incomeTotalMonth");
  const el2 = document.getElementById("incomeTotalEntries");
  if (el1) el1.textContent = `${fmtCurr(total)}`;
  if (el2) el2.textContent = incomeEntries.length;
}

async function handleAddIncome(e) {
  e.preventDefault();
  const form = e.target;
  const data = {
    title: form.title.value.trim(),
    amount: form.amount.value,
    source: form.source.value,
    date: form.date.value,
    notes: form.notes.value.trim(),
  };
  if (!data.title || !data.amount || !data.date) return;
  try {
    const res = await fetch("/api/income", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(data),
    });
    if (res.ok) {
      form.reset();
      setDefaultDate("incomeDate");
      toast("Income added", "success");
      await loadIncome(getMonthKey());
      syncAllViews();
    } else {
      const r = await res.json();
      toast(r.error || "Failed", "error");
    }
  } catch {
    toast("Network error", "error");
  }
}

async function deleteIncome(id) {
  if (!confirm("Delete this income entry?")) return;
  try {
    const res = await fetch(`/api/income/${id}`, {
      method: "DELETE",
      credentials: "include",
    });
    if (res.ok) {
      toast("Deleted", "success");
      await loadIncome(getMonthKey());
      syncAllViews();
    }
  } catch {
    toast("Failed", "error");
  }
}

function openEditIncomeModal(id) {
  const entry = incomeEntries.find((e) => e.id == id);
  if (!entry) return;
  document.getElementById("editIncomeId").value = entry.id;
  document.getElementById("editIncomeTitle").value = entry.title;
  document.getElementById("editIncomeAmount").value = entry.amount;
  document.getElementById("editIncomeSource").value = entry.source || "Other";
  document.getElementById("editIncomeDate").value = entry.date
    ? entry.date.split("T")[0]
    : "";
  document.getElementById("editIncomeNotes").value = entry.notes || "";
  document.getElementById("editIncomeModal").classList.add("show");
}

function closeEditIncomeModal() {
  const modal = document.getElementById("editIncomeModal");
  if (modal) modal.classList.remove("show");
}

async function handleEditIncome(e) {
  e.preventDefault();
  const id = document.getElementById("editIncomeId").value;
  const form = e.target;
  const data = {
    title: form.title.value.trim(),
    amount: form.amount.value,
    source: form.source.value,
    date: form.date.value,
    notes: form.notes.value.trim(),
  };
  try {
    const res = await fetch(`/api/income/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(data),
    });
    if (res.ok) {
      closeEditIncomeModal();
      toast("Income updated", "success");
      await loadIncome(getMonthKey());
      syncAllViews();
    } else toast("Failed to update", "error");
  } catch {
    toast("Network error", "error");
  }
}

// Helper: Check if income entry represents cash withdrawn/advanced from Flexi Card
function isFlexiCardIncome(entry) {
  if (!entry) return false;
  const src = (entry.source || "").toLowerCase();
  const title = (entry.title || "").toLowerCase();
  return src.includes("flexi") || title.includes("flexi");
}

// Helper: Determine card type for expense (platinum, flexi, or null)
function getExpenseCardType(exp) {
  if (!exp) return null;
  const pm = (exp.payment_method || "").toLowerCase();
  if (pm === "platinum_card" || pm === "platinum") return "platinum";
  if (pm === "flexi_card" || pm === "flexi") return "flexi";
  if (pm === "credit_card") return "platinum"; // default legacy credit_card to platinum
  return null;
}

// =============================================
// BALANCE
// =============================================
function updateBalanceBar() {
  const incomeTotal = incomeEntries.reduce(
    (s, e) => s + parseFloat(e.amount),
    0,
  );
  const budgetTotal = budgetItems.reduce((s, i) => s + parseFloat(i.amount), 0);
  const totalSpent = expenses.reduce((s, e) => s + parseFloat(e.amount), 0);
  
  // Expenses split by payment method
  const cashExpenses = expenses.filter((e) => !getExpenseCardType(e));
  const platinumExpenses = expenses.filter((e) => getExpenseCardType(e) === "platinum");
  const flexiExpenses = expenses.filter((e) => getExpenseCardType(e) === "flexi");

  // Flexi Card Cash Advances recorded in Income tab
  const flexiIncomeAdvances = incomeEntries.filter(isFlexiCardIncome);

  // Card-specific past/external logs (bank app adjustments that do not disturb other calculations)
  const platinumExtraTotal = (cardLogs || [])
    .filter((l) => l.card_type === "platinum" || l.card_type === "platinum_card")
    .reduce((s, l) => s + parseFloat(l.amount || 0), 0);
  const flexiExtraTotal = (cardLogs || [])
    .filter((l) => l.card_type === "flexi" || l.card_type === "flexi_card")
    .reduce((s, l) => s + parseFloat(l.amount || 0), 0);

  const platinumSpent = platinumExpenses.reduce((s, e) => s + parseFloat(e.amount), 0) + platinumExtraTotal;
  const flexiSpent = flexiExpenses.reduce((s, e) => s + parseFloat(e.amount), 0) +
                     flexiIncomeAdvances.reduce((s, i) => s + parseFloat(i.amount), 0) + flexiExtraTotal;
  const totalCCDue = platinumSpent + flexiSpent;
  const cashSpent = cashExpenses.reduce((s, e) => s + parseFloat(e.amount), 0);

  // Calculate remaining budget limits per category (Required Amount)
  let budgetRequired = 0;
  const groupedBudget = {};
  budgetItems.forEach((item) => {
    const cat = item.category || "Other";
    if (!groupedBudget[cat]) groupedBudget[cat] = 0;
    groupedBudget[cat] += parseFloat(item.amount);
  });
  
  Object.entries(groupedBudget).forEach(([cat, limit]) => {
    const catTotalSpent = expenses
      .filter((e) => (e.category || "Other") === cat)
      .reduce((s, e) => s + parseFloat(e.amount), 0);
    if (limit > catTotalSpent) {
      budgetRequired += (limit - catTotalSpent);
    }
  });

  const remaining = incomeTotal - cashSpent; // Available cash (excluding unpaid CC)
  const extraAvailable = remaining - budgetRequired; // Unreserved cash

  if (document.getElementById("balanceIncome")) {
    document.getElementById("balanceIncome").textContent = `${fmtCurr(incomeTotal)}`;
  }
  if (document.getElementById("balanceBudgetTotal")) {
    document.getElementById("balanceBudgetTotal").textContent = `${fmtCurr(budgetTotal)}`;
  }
  if (document.getElementById("balanceBudgetRequired")) {
    document.getElementById("balanceBudgetRequired").textContent = `${fmtCurr(budgetRequired)}`;
    document.getElementById("balanceBudgetRequired").className =
      budgetRequired < 0 ? "balance-value text-red" : "balance-value text-orange";
  }
  if (document.getElementById("balanceRemaining")) {
    document.getElementById("balanceRemaining").textContent = `${fmtCurr(remaining)}`;
    document.getElementById("balanceRemaining").className =
      remaining < 0 ? "balance-value text-red" : "balance-value text-accent";
  }
  if (document.getElementById("balanceExtraAvailable")) {
    document.getElementById("balanceExtraAvailable").textContent = `${fmtCurr(extraAvailable)}`;
    document.getElementById("balanceExtraAvailable").className =
      extraAvailable < 0 ? "balance-value text-red" : "balance-value text-green";
  }
  if (document.getElementById("balanceCCDue")) {
    document.getElementById("balanceCCDue").textContent = `${fmtCurr(totalCCDue)}`;
  }

  // In-Hand Amount & Difference
  loadInHandAmount();
  const inHandEl = document.getElementById("balanceInHand");
  const diffEl = document.getElementById("balanceDiff");
  
  // Calculate current in-hand based on CASH expenses logged since saving
  const currentInHand = inHandAmount > 0 ? (inHandAmount - (cashSpent - inHandBaseSpent)) : 0;
  
  if (inHandEl) {
    inHandEl.textContent = inHandAmount > 0 ? fmtCurr(currentInHand) : "Not set";
    inHandEl.className = inHandAmount > 0 ? "balance-value text-accent" : "balance-value text-muted";
  }
  if (diffEl) {
    if (inHandAmount > 0) {
      // Expected = Income - CashSpent, Difference = CurrentInHand - Expected
      const expected = incomeTotal - cashSpent;
      const diff = currentInHand - expected;
      diffEl.textContent = `${fmtCurr(diff)}`;
      if (Math.abs(diff) < 1) {
        diffEl.className = "balance-value text-green";
        diffEl.textContent = "✓ Matched";
      } else if (diff > 0) {
        diffEl.className = "balance-value text-green";
        diffEl.textContent = `+${fmtCurr(diff)}`;
      } else {
        diffEl.className = "balance-value text-red";
      }
    } else {
      diffEl.textContent = "—";
      diffEl.className = "balance-value text-muted";
    }
  }

  // Update repeating and one-time spent in balance bar
  const repeatingExpenses = expenses.filter(e => {
    const b = budgetItems.find(b => b.title === e.budget_tag);
    return !b || String(b.is_repeating) !== 'false';
  }).reduce((s, e) => s + parseFloat(e.amount), 0);

  const oneTimeExpenses = expenses.filter(e => {
    const b = budgetItems.find(b => b.title === e.budget_tag);
    return b && String(b.is_repeating) === 'false';
  }).reduce((s, e) => s + parseFloat(e.amount), 0);

  if (document.getElementById("budgetRepeatingExpenses")) {
    document.getElementById("budgetRepeatingExpenses").textContent = `${fmtCurr(repeatingExpenses)}`;
  }
  if (document.getElementById("budgetOneTimeExpenses")) {
    document.getElementById("budgetOneTimeExpenses").textContent = `${fmtCurr(oneTimeExpenses)}`;
  }
}

// =============================================
// CARD LOGS (Past / External Entries / Bank App Adjustments)
// =============================================
async function loadCardLogs(month) {
  try {
    const res = await fetch(`/api/card-logs?month=${month}`, {
      credentials: "include",
    });
    if (res.ok) {
      const data = await res.json();
      cardLogs = data.logs || [];
      try {
        localStorage.setItem(`card_logs_${month}`, JSON.stringify(cardLogs));
      } catch (e) {}
    } else {
      throw new Error("HTTP " + res.status);
    }
  } catch (err) {
    console.warn("loadCardLogs API note, falling back to cache:", err);
    try {
      const cached = localStorage.getItem(`card_logs_${month}`);
      cardLogs = cached ? JSON.parse(cached) : [];
    } catch (e) {
      cardLogs = [];
    }
  }
}

async function handleAddCardLog(e) {
  if (e && e.preventDefault) e.preventDefault();
  const cardType = document.getElementById("ccLogCardType").value;
  const title = document.getElementById("ccLogTitle").value.trim();
  const amount = parseFloat(document.getElementById("ccLogAmount").value);
  const date = document.getElementById("ccLogDate").value;
  const notes = (document.getElementById("ccLogNotes").value || "").trim();
  const btn = document.getElementById("saveCardLogBtn");

  if (!title) {
    toast("Title is required", "error");
    return;
  }
  if (isNaN(amount) || amount <= 0) {
    toast("Please enter a valid amount", "error");
    return;
  }
  if (!date) {
    toast("Date is required", "error");
    return;
  }

  if (btn) {
    btn.disabled = true;
    btn.textContent = "Adding...";
  }

  try {
    const res = await fetch("/api/card-logs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ card_type: cardType, title, amount, date, notes }),
    });

    const data = await res.json();
    if (res.ok) {
      toast(`Added "${title}" to ${cardType === "flexi" ? "Flexi" : "Platinum"} Card!`, "success");
      document.getElementById("addCardLogForm").reset();
      const dateEl = document.getElementById("ccLogDate");
      if (dateEl) dateEl.value = getTodayString();
      await loadCardLogs(getMonthKey());
      displayCreditCard();
      updateBalanceBar();
    } else {
      toast(data.error || "Failed to add card log", "error");
    }
  } catch (err) {
    console.error("Error adding card log:", err);
    toast(err.message || "Network error. Please try again.", "error");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = "+ Add to Card Bill";
    }
  }
}

function openEditCardLogModal(id) {
  const log = (cardLogs || []).find((l) => String(l.id) === String(id));
  if (!log) return;

  const modal = document.getElementById("editCardLogModal");
  if (!modal) return;

  document.getElementById("editCardLogId").value = log.id;
  document.getElementById("editCcLogCardType").value = log.card_type === "flexi" ? "flexi" : "platinum";
  document.getElementById("editCcLogTitle").value = log.title || "";
  document.getElementById("editCcLogAmount").value = log.amount || "";
  document.getElementById("editCcLogDate").value = log.date ? log.date.split("T")[0] : getTodayString();
  document.getElementById("editCcLogNotes").value = log.notes || "";

  modal.classList.add("show");
}

function closeEditCardLogModal() {
  const modal = document.getElementById("editCardLogModal");
  if (modal) modal.classList.remove("show");
}

async function handleSaveEditCardLog(e) {
  if (e && e.preventDefault) e.preventDefault();
  const id = document.getElementById("editCardLogId").value;
  const cardType = document.getElementById("editCcLogCardType").value;
  const title = document.getElementById("editCcLogTitle").value.trim();
  const amount = parseFloat(document.getElementById("editCcLogAmount").value);
  const date = document.getElementById("editCcLogDate").value;
  const notes = (document.getElementById("editCcLogNotes").value || "").trim();
  const btn = document.getElementById("saveEditCardLogBtn");

  if (!title) {
    toast("Title is required", "error");
    return;
  }
  if (isNaN(amount) || amount <= 0) {
    toast("Please enter a valid amount", "error");
    return;
  }
  if (!date) {
    toast("Date is required", "error");
    return;
  }

  if (btn) {
    btn.disabled = true;
    btn.textContent = "Updating...";
  }

  try {
    const res = await fetch(`/api/card-logs/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ card_type: cardType, title, amount, date, notes }),
    });

    const data = await res.json();
    if (res.ok) {
      toast("Card log updated successfully", "success");
      closeEditCardLogModal();
      await loadCardLogs(getMonthKey());
      displayCreditCard();
      updateBalanceBar();
    } else {
      toast(data.error || "Failed to update card log", "error");
    }
  } catch (err) {
    console.error("Error updating card log:", err);
    toast(err.message || "Network error. Please try again.", "error");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = "Update Log";
    }
  }
}

async function deleteCardLog(id, title) {
  if (!confirm(`Delete card log "${title}"?`)) return;

  try {
    const res = await fetch(`/api/card-logs/${id}`, {
      method: "DELETE",
      credentials: "include",
    });

    const data = await res.json();
    if (res.ok) {
      toast(`Card log "${title}" deleted`, "success");
      await loadCardLogs(getMonthKey());
      displayCreditCard();
      updateBalanceBar();
    } else {
      toast(data.error || "Failed to delete card log", "error");
    }
  } catch (err) {
    console.error("Error deleting card log:", err);
    toast(err.message || "Network error. Please try again.", "error");
  }
}

window.openEditCardLogModal = openEditCardLogModal;
window.closeEditCardLogModal = closeEditCardLogModal;
window.deleteCardLog = deleteCardLog;

// =============================================
// CREDIT CARDS VIEW (Platinum + Flexi)
// =============================================
function displayCreditCard() {
  const list = document.getElementById("creditCardList");
  if (!list) return;

  const platinumExpenses = expenses.filter(
    (e) => getExpenseCardType(e) === "platinum",
  );
  const flexiExpenses = expenses.filter(
    (e) => getExpenseCardType(e) === "flexi",
  );
  const flexiIncomeAdvances = incomeEntries.filter(isFlexiCardIncome);

  const platinumExtraLogs = (cardLogs || []).filter(
    (l) => l.card_type === "platinum" || l.card_type === "platinum_card",
  );
  const flexiExtraLogs = (cardLogs || []).filter(
    (l) => l.card_type === "flexi" || l.card_type === "flexi_card",
  );

  const platinumTrackerSpent = platinumExpenses.reduce(
    (s, e) => s + parseFloat(e.amount),
    0,
  );
  const platinumExtraTotal = platinumExtraLogs.reduce(
    (s, l) => s + parseFloat(l.amount || 0),
    0,
  );
  const platinumSpent = platinumTrackerSpent + platinumExtraTotal;

  const flexiTrackerSpends = flexiExpenses.reduce(
    (s, e) => s + parseFloat(e.amount),
    0,
  );
  const flexiAdvanceTotal = flexiIncomeAdvances.reduce(
    (s, i) => s + parseFloat(i.amount),
    0,
  );
  const flexiExtraTotal = flexiExtraLogs.reduce(
    (s, l) => s + parseFloat(l.amount || 0),
    0,
  );
  const flexiSpent = flexiTrackerSpends + flexiAdvanceTotal + flexiExtraTotal;

  const totalCardsDue = platinumSpent + flexiSpent;
  const totalCount =
    platinumExpenses.length +
    flexiExpenses.length +
    flexiIncomeAdvances.length +
    platinumExtraLogs.length +
    flexiExtraLogs.length;

  // Update top summary cards
  const totalBillEl = document.getElementById("ccTotalBill");
  if (totalBillEl) totalBillEl.textContent = fmtCurr(totalCardsDue);

  const platinumBillEl = document.getElementById("ccPlatinumBill");
  if (platinumBillEl) platinumBillEl.textContent = fmtCurr(platinumSpent);

  const flexiBillEl = document.getElementById("ccFlexiBill");
  if (flexiBillEl) flexiBillEl.textContent = fmtCurr(flexiSpent);

  const countEl = document.getElementById("ccTotalCount");
  if (countEl) countEl.textContent = totalCount;

  // Read filter dropdown: 'all', 'platinum', or 'flexi'
  const filterSelect = document.getElementById("ccCardFilter");
  const selectedFilter = filterSelect ? filterSelect.value : "all";

  // Dynamic explanation / info text
  const infoEl = document.getElementById("ccActiveCardInfo");
  const badgeEl = document.getElementById("ccBillBadge");
  const titleEl = document.getElementById("ccListTitle");

  if (selectedFilter === "platinum") {
    if (infoEl)
      infoEl.textContent = `Platinum Card: Tracker (${fmtCurr(platinumTrackerSpent)}) + Past/Bank Logs (${fmtCurr(platinumExtraTotal)}) = Total ${fmtCurr(platinumSpent)}`;
    if (badgeEl) badgeEl.textContent = `Platinum Due: ${fmtCurr(platinumSpent)}`;
    if (titleEl) titleEl.textContent = "🥈 Platinum Card Logs";
  } else if (selectedFilter === "flexi") {
    if (infoEl)
      infoEl.textContent = `Flexi Card: Spends (${fmtCurr(flexiTrackerSpends)}) + Cash Advances (${fmtCurr(flexiAdvanceTotal)}) + Past/Bank Logs (${fmtCurr(flexiExtraTotal)}) = Total ${fmtCurr(flexiSpent)}`;
    if (badgeEl) badgeEl.textContent = `Flexi Due: ${fmtCurr(flexiSpent)}`;
    if (titleEl) titleEl.textContent = "💳 Flexi Card Logs";
  } else {
    if (infoEl)
      infoEl.textContent = `All Cards Due: Platinum (${fmtCurr(platinumSpent)}) + Flexi (${fmtCurr(flexiSpent)}) = Total ${fmtCurr(totalCardsDue)}`;
    if (badgeEl) badgeEl.textContent = `Total Due: ${fmtCurr(totalCardsDue)}`;
    if (titleEl) titleEl.textContent = "Credit Card Logs";
  }

  // Build unified item list according to selected filter
  let itemsToDisplay = [];

  if (selectedFilter === "all" || selectedFilter === "platinum") {
    platinumExpenses.forEach((e) => {
      itemsToDisplay.push({
        id: e.id,
        type: "expense",
        title: e.title,
        amount: parseFloat(e.amount),
        category: e.category,
        date: e.date,
        notes: e.notes,
        budget_tag: e.budget_tag,
        tags: e.tags,
        badgeLabel: "🥈 Platinum Card",
        badgeStyle:
          "background: rgba(59, 130, 246, 0.15); color: #3b82f6; border: 1px solid rgba(59, 130, 246, 0.3);",
      });
    });

    platinumExtraLogs.forEach((l) => {
      itemsToDisplay.push({
        id: l.id,
        type: "cardLog",
        card_type: "platinum",
        title: l.title,
        amount: parseFloat(l.amount),
        category: "Bank / External Log",
        date: l.date,
        notes: l.notes,
        budget_tag: null,
        tags: [],
        badgeLabel: "🥈 Platinum · 📌 Past / Bank App Entry",
        badgeStyle:
          "background: rgba(14, 165, 233, 0.15); color: #0ea5e9; border: 1px solid rgba(14, 165, 233, 0.35); font-weight: 700;",
      });
    });
  }

  if (selectedFilter === "all" || selectedFilter === "flexi") {
    flexiExpenses.forEach((e) => {
      itemsToDisplay.push({
        id: e.id,
        type: "expense",
        title: e.title,
        amount: parseFloat(e.amount),
        category: e.category,
        date: e.date,
        notes: e.notes,
        budget_tag: e.budget_tag,
        tags: e.tags,
        badgeLabel: "💳 Flexi Card",
        badgeStyle:
          "background: rgba(168, 85, 247, 0.15); color: #a855f7; border: 1px solid rgba(168, 85, 247, 0.3);",
      });
    });

    flexiIncomeAdvances.forEach((i) => {
      itemsToDisplay.push({
        id: i.id,
        type: "income",
        title: i.title,
        amount: parseFloat(i.amount),
        category: i.source || "Loan",
        date: i.date,
        notes: i.notes,
        budget_tag: null,
        tags: [],
        badgeLabel: "💳 Flexi · 💰 Cash Advance (Added to In-Hand)",
        badgeStyle:
          "background: rgba(16, 185, 129, 0.15); color: #10b981; border: 1px solid rgba(16, 185, 129, 0.3);",
      });
    });

    flexiExtraLogs.forEach((l) => {
      itemsToDisplay.push({
        id: l.id,
        type: "cardLog",
        card_type: "flexi",
        title: l.title,
        amount: parseFloat(l.amount),
        category: "Bank / External Log",
        date: l.date,
        notes: l.notes,
        budget_tag: null,
        tags: [],
        badgeLabel: "💳 Flexi · 📌 Past / Bank App Entry",
        badgeStyle:
          "background: rgba(245, 158, 11, 0.15); color: #f59e0b; border: 1px solid rgba(245, 158, 11, 0.35); font-weight: 700;",
      });
    });
  }

  if (itemsToDisplay.length === 0) {
    list.innerHTML =
      '<p class="empty-msg">No card records found for this selection.</p>';
    return;
  }

  // Sort latest first
  itemsToDisplay.sort((a, b) => new Date(b.date) - new Date(a.date));

  list.innerHTML = itemsToDisplay
    .map(
      (item) => `
    <div class="expense-item">
      <div class="expense-row">
        <div class="expense-left">
          <div class="expense-title-text">${esc(item.title)}</div>
          <div class="expense-meta">
            <span class="expense-cat">${item.type === "income" ? "🏦" : item.type === "cardLog" ? "📌" : getCatIcon(item.category)} ${esc(item.category)}</span>
            <span>${fmtDate(item.date)}</span>
            <span style="${item.badgeStyle} padding: 2px 8px; border-radius: 6px; font-size: 0.72rem;">${item.badgeLabel}</span>
          </div>
          ${item.notes ? `<div class="expense-notes-text">${esc(item.notes)}</div>` : ""}
          ${item.budget_tag ? `<div class="expense-tags"><span class="tag-badge" style="background: var(--accent-alpha); color: var(--accent); border: 1px solid var(--accent)40;">📌 ${esc(item.budget_tag)}</span></div>` : getExpenseTagsHTML(item.tags)}
        </div>
        <div class="expense-amount-val text-orange">${fmtCurr(item.amount)}</div>
      </div>
      <div class="expense-actions">
        ${
          item.type === "cardLog"
            ? `
          <button class="btn-sm" onclick="openEditCardLogModal('${item.id}')" aria-label="Edit ${esc(item.title)}">Edit</button>
          <button class="btn-sm delete" onclick="deleteCardLog('${item.id}', '${esc(item.title)}')" aria-label="Delete ${esc(item.title)}">Delete</button>
        `
            : item.type === "income"
              ? `
          <button class="btn-sm" data-action="editIncome" data-id="${item.id}" aria-label="Edit ${esc(item.title)}">Edit</button>
          <button class="btn-sm delete" data-action="deleteIncome" data-id="${item.id}" aria-label="Delete ${esc(item.title)}">Delete</button>
        `
              : `
          <button class="btn-sm" data-action="editExpense" data-id="${item.id}" aria-label="Edit ${esc(item.title)}">Edit</button>
          <button class="btn-sm delete" data-action="deleteExpense" data-id="${item.id}" aria-label="Delete ${esc(item.title)}">Delete</button>
        `
        }
      </div>
    </div>`,
    )
    .join("");
}

// =============================================
// IN-HAND AMOUNT — stored per month in localStorage
// =============================================
function getInHandKey() {
  return `inhand_${getMonthKey()}`;
}

function loadInHandAmount() {
  const saved = localStorage.getItem(getInHandKey());
  if (saved) {
    try {
      const parsed = JSON.parse(saved);
      inHandAmount = parseFloat(parsed.amount) || 0;
      inHandBaseSpent = parseFloat(parsed.baseSpent) || 0;
    } catch (e) {
      inHandAmount = parseFloat(saved) || 0;
      inHandBaseSpent = 0;
    }
  } else {
    inHandAmount = 0;
    inHandBaseSpent = 0;
  }
}

function saveInHandAmount(amount) {
  inHandAmount = amount;
  inHandBaseSpent = expenses
    .filter((e) => !getExpenseCardType(e))
    .reduce((s, e) => s + parseFloat(e.amount), 0);
  localStorage.setItem(getInHandKey(), JSON.stringify({ amount: inHandAmount, baseSpent: inHandBaseSpent }));
}

function initInHandEditor() {
  const editBtn = document.getElementById("editInHandBtn");
  const editor = document.getElementById("inHandEditor");
  const input = document.getElementById("inHandInput");
  const saveBtn = document.getElementById("saveInHandBtn");
  const cancelBtn = document.getElementById("cancelInHandBtn");

  if (!editBtn || !editor) return;

  editBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    loadInHandAmount();
    input.value = inHandAmount > 0 ? inHandAmount : "";
    editor.style.display = editor.style.display === "none" ? "block" : "none";
    if (editor.style.display === "block") input.focus();
  });

  saveBtn.addEventListener("click", () => {
    const val = parseFloat(input.value) || 0;
    saveInHandAmount(val);
    editor.style.display = "none";
    syncAllViews();
    toast("In-hand amount saved", "success");
  });

  cancelBtn.addEventListener("click", () => {
    editor.style.display = "none";
  });

  // Close editor when clicking outside
  document.addEventListener("click", (e) => {
    if (!editor.contains(e.target) && e.target !== editBtn) {
      editor.style.display = "none";
    }
  });
}

// =============================================
// RESET ALL
// =============================================
async function handleResetAll() {
  const confirm1 = confirm(
    "⚠️ This will DELETE ALL your data across ALL months:\n\n• All expenses\n• All budget items\n• All income records\n• All balance settings\n\nThis action CANNOT be undone. Continue?",
  );
  if (!confirm1) return;
  const confirm2 = confirm(
    "Are you ABSOLUTELY sure? Type 'yes' in the next prompt to confirm.",
  );
  if (!confirm2) return;
  const typed = prompt("Type 'RESET' to confirm deletion of all data:");
  if (typed !== "RESET") {
    toast("Reset cancelled", "error");
    return;
  }

  try {
    const res = await fetch("/api/reset", {
      method: "DELETE",
      credentials: "include",
    });
    if (res.ok) {
      toast("All data has been reset", "success");
      expenses = [];
      allExpenses = [];
      budgetItems = [];
      nextBudgetItems = [];
      incomeEntries = [];
      displayExpenses();
      displayBudget();
      displayIncome();
      displayNextBudget();
      updateDailySummary();
      updateBudgetSummary();
      updateIncomeSummary();
      updateNextBudgetSummary();
      updateBalanceBar();
    } else toast("Failed to reset", "error");
  } catch {
    toast("Network error", "error");
  }
}

// =============================================
// LOGOUT
// =============================================
async function handleLogout() {
  try {
    await fetch("/api/logout", { method: "POST", credentials: "include" });
  } catch {}
  window.location.href = "/index.html";
}

// =============================================
// IMPORT
// =============================================
async function handleImport(e) {
  const file = e.target.files[0];
  if (!file) return;
  const text = await file.text();
  let rows = [];

  if (file.name.endsWith(".json")) {
    try {
      const data = JSON.parse(text);
      rows = Array.isArray(data) ? data : data.expenses || [];
    } catch {
      toast("Invalid JSON", "error");
      e.target.value = "";
      return;
    }
  } else {
    const lines = text
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l);
    if (lines.length < 2) {
      toast("CSV is empty", "error");
      e.target.value = "";
      return;
    }
    const headers = parseCSVRow(lines[0].toLowerCase());
    const dateIdx = headers.findIndex((h) => h.includes("date"));
    const titleIdx = headers.findIndex(
      (h) =>
        h.includes("title") || h.includes("name") || h.includes("description"),
    );
    const catIdx = headers.findIndex((h) => h.includes("categ"));
    const amountIdx = headers.findIndex(
      (h) => h.includes("amount") || h.includes("price") || h.includes("cost"),
    );
    const notesIdx = headers.findIndex((h) => h.includes("note"));
    if (titleIdx === -1 || amountIdx === -1) {
      toast("CSV must have Title and Amount columns", "error");
      e.target.value = "";
      return;
    }
    for (let i = 1; i < lines.length; i++) {
      const cols = parseCSVRow(lines[i]);
      if (cols.length <= amountIdx) continue;
      rows.push({
        title: cols[titleIdx] || "Imported",
        amount: parseFloat(cols[amountIdx]) || 0,
        category: cols[catIdx] || "Other",
        date: cols[dateIdx] || new Date().toISOString().split("T")[0],
        notes: notesIdx >= 0 ? cols[notesIdx] || "" : "",
      });
    }
  }

  if (rows.length === 0) {
    toast("No rows found", "error");
    e.target.value = "";
    return;
  }
  const validCats = [
    "Food",
    "Transport",
    "Entertainment",
    "Shopping",
    "Bills",
    "Healthcare",
    "Education",
    "Loan",
    "Rent",
    "Parents",
    "Investment",
    "Unexpected",
    "Maintenance",
    "Household",
    "Personal Care",
    "Savings",
    "Dining Out",
    "Other",
  ];
  let imported = 0,
    failed = 0;
  for (const row of rows) {
    const cat =
      validCats.find(
        (c) => c.toLowerCase() === (row.category || "").toLowerCase(),
      ) || "Other";
    const amount = parseFloat(row.amount);
    if (!row.title || isNaN(amount) || amount <= 0) {
      failed++;
      continue;
    }
    try {
      const res = await fetch("/api/expenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          title: row.title,
          amount,
          category: cat,
          date: row.date || new Date().toISOString().split("T")[0],
          notes: row.notes || "",
        }),
      });
      if (res.ok) imported++;
      else failed++;
    } catch {
      failed++;
    }
  }
  e.target.value = "";
  toast(
    `Imported ${imported} expenses${failed ? `, ${failed} failed` : ""}`,
    imported > 0 ? "success" : "error",
  );
  await loadExpenses(getMonthKey());
  syncAllViews();
}

function parseCSVRow(line) {
  const result = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (ch === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else current += ch;
  }
  result.push(current.trim());
  return result;
}

// =============================================
// EXPORT
// =============================================
function exportExpensesCSV() {
  if (expenses.length === 0) {
    toast("No expenses", "error");
    return;
  }
  const csv = [
    "Date,Title,Category,Amount,Notes",
    ...expenses
      .map(
        (e) =>
          `"${e.date}","${e.title}","${e.category}","${e.amount}","${e.notes || ""}"`,
      )
      .sort(),
  ].join("\n");
  downloadFile(csv, `expenses-${getMonthKey()}.csv`, "text/csv");
  toast("Expenses CSV exported", "success");
}

function exportExpensesJSON() {
  if (expenses.length === 0) {
    toast("No expenses", "error");
    return;
  }
  const json = JSON.stringify(
    {
      month: getMonthKey(),
      expenses: expenses.map((e) => ({
        date: e.date,
        title: e.title,
        category: e.category,
        amount: parseFloat(e.amount),
        notes: e.notes || "",
      })),
    },
    null,
    2,
  );
  downloadFile(json, `expenses-${getMonthKey()}.json`, "application/json");
  toast("Expenses JSON exported", "success");
}

function exportBudgetCSV() {
  if (budgetItems.length === 0) {
    toast("No budget items", "error");
    return;
  }
  const csv = [
    "Budget Name,Category Limit,Planned Amount,Amount Spent,Variance",
    ...budgetItems.map((i) => {
      const cat = i.category || "Other";
      const spent = expenses
        .filter((e) => e.category === cat)
        .reduce((s, e) => s + parseFloat(e.amount), 0);
      return `"${i.title}","${cat}","${i.amount}","${spent}","${parseFloat(i.amount) - spent}"`;
    }),
  ].join("\n");
  downloadFile(csv, `budget-${getMonthKey()}.csv`, "text/csv");
  toast("Budget CSV exported", "success");
}

function exportIncomeCSV() {
  if (incomeEntries.length === 0) {
    toast("No income entries", "error");
    return;
  }
  const csv = [
    "Date,Title,Source,Amount,Notes",
    ...incomeEntries.map(
      (e) =>
        `"${e.date}","${e.title}","${e.source}","${e.amount}","${e.notes || ""}"`,
    ),
  ].join("\n");
  downloadFile(csv, `income-${getMonthKey()}.csv`, "text/csv");
  toast("Income CSV exported", "success");
}

function exportTemplate() {
  const c = userSettings.currency || "Rs";
  const template = `Date,Title,Category,Amount,Notes
2026-03-01,Groceries,Food,1500,Weekly groceries from store
2026-03-02,Uber ride,Transport,350,Office commute
2026-03-03,Netflix,Entertainment,1500,Monthly subscription
2026-03-05,New shoes,Shopping,4500,Running shoes from Nike
2026-03-10,Electricity bill,Bills,3200,March electricity
2026-03-12,Doctor visit,Healthcare,2000,General checkup
2026-03-15,Online course,Education,5000,Udemy course
2026-03-20,Gift for friend,Other,1000,Birthday gift`;

  downloadFile(template, "import-template.csv", "text/csv");
  toast("Template downloaded — fill it in and import!", "success");
}

function exportFullReport() {
  const incomeTotal = incomeEntries.reduce(
    (s, e) => s + parseFloat(e.amount),
    0,
  );
  const budgetTotal = budgetItems.reduce((s, i) => s + parseFloat(i.amount), 0);
  const budgetedCats = new Set(budgetItems.map((i) => i.category || "Other"));
  const budgetSpent = expenses
    .filter((e) => budgetedCats.has(e.category))
    .reduce((sum, e) => sum + parseFloat(e.amount), 0);
  const dailySpent = expenses.reduce((s, e) => s + parseFloat(e.amount), 0);
  const remaining = incomeTotal - dailySpent;

  const catTotals = {};
  expenses.forEach((e) => {
    catTotals[e.category] = (catTotals[e.category] || 0) + parseFloat(e.amount);
  });

  let r = `KING'S TRACKER — MONTHLY REPORT\n`;
  r += `Month: ${document.getElementById("currentMonthLabel").textContent}\n`;
  r += `Generated: ${new Date().toLocaleString()}\n${"=".repeat(50)}\n\n`;
  r += `BALANCE OVERVIEW\n${"-".repeat(30)}\n`;
  r += `Income:             ${fmtCurr(incomeTotal)}\n`;
  r += `Budget Planned:     ${fmtCurr(budgetTotal)}\n`;
  r += `Budgeted Spent:     ${fmtCurr(budgetSpent)}\n`;
  r += `Total Daily Spent:  ${fmtCurr(dailySpent)}\n`;
  r += `Remaining:          ${fmtCurr(remaining)}\n\n`;
  r += `INCOME RECORDS (${incomeEntries.length} entries)\n${"-".repeat(30)}\n`;
  incomeEntries.forEach((e) => {
    r += `${e.date} | ${e.title} | ${e.source} | + ${fmtCurr(e.amount)}${e.notes ? " | " + e.notes : ""}\n`;
  });
  r += "\n";
  r += `BUDGET PLAN (${budgetItems.length} items)\n${"-".repeat(30)}\n`;
  budgetItems.forEach((i) => {
    const cat = i.category || "Other";
    const spent = expenses
      .filter((e) => e.category === cat)
      .reduce((s, e) => s + parseFloat(e.amount), 0);
    r += `${i.title} (${cat}) Limit: ${fmtCurr(i.amount)} | Spent: ${fmtCurr(spent)} | Variance: ${fmtCurr(parseFloat(i.amount) - spent)}\n`;
  });
  r += "\n";
  r += `CATEGORY BREAKDOWN\n${"-".repeat(30)}\n`;
  Object.entries(catTotals)
    .sort((a, b) => b[1] - a[1])
    .forEach(([cat, amt]) => {
      r += `${cat}: ${fmtCurr(amt)} (${dailySpent > 0 ? ((amt / dailySpent) * 100).toFixed(1) : 0}%)\n`;
    });
  r += "\n";
  r += `ALL EXPENSES (${expenses.length} entries)\n${"-".repeat(30)}\n`;
  expenses
    .sort((a, b) => new Date(b.date) - new Date(a.date))
    .forEach((e) => {
      r += `${e.date} | ${e.title} | ${e.category} | ${fmtCurr(e.amount)}${e.notes ? " | " + e.notes : ""}\n`;
    });
  downloadFile(r, `full-report-${getMonthKey()}.txt`, "text/plain");
  toast("Full report exported", "success");
}

function downloadFile(content, filename, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// =============================================
// CHARTS / TRENDS
// =============================================
const CHART_COLORS = [
  "#6c5ce7",
  "#0984e3",
  "#00b894",
  "#f39c12",
  "#e74c3c",
  "#a29bfe",
  "#fd79a8",
  "#636e72",
];
let apexInstances = {};

// L8 FIX: Re-render charts automatically when Trends tab is active
function renderChartsIfActive() {
  const trendsPanel = document.getElementById("panel-trends");
  if (trendsPanel && trendsPanel.classList.contains("active")) {
    renderCharts();
  }
}

function renderCharts() {
  const charts = [
    renderKPIs,
    renderDailySpendingRoom,
    renderDailyRoomGauge,
    renderSpendingPace,
    renderCategoryDailyAllowance,
    renderIncomeVsExpenseChart,
    renderSavingsGauge,
    renderSpendingVelocity,
    renderWeeklyHeatmap,
    renderCategoryChart,
    renderDailyChart,
    renderBudgetProgress,
    renderTopExpenses,
    renderMonthComparison,
  ];
  charts.forEach((fn) => {
    try {
      fn();
    } catch (err) {
      console.error(`Chart error in ${fn.name}:`, err);
    }
  });
}

// =============================================
// KPIs
// =============================================
function renderKPIs() {
  const totalSpent = expenses.reduce((s, e) => s + parseFloat(e.amount), 0);
  const incomeTotal = incomeEntries.reduce(
    (s, e) => s + parseFloat(e.amount),
    0,
  );
  const budgetTotal = budgetItems.reduce((s, i) => s + parseFloat(i.amount), 0);

  // Days calculation
  const { daysElapsed, totalDays, daysLeft } = getCycleDates();

  // 1. Average Daily Spend
  const avgDaily = totalSpent / daysElapsed;
  const el1 = document.getElementById("kpiAvgDailyVal");
  const sub1 = document.getElementById("kpiAvgDailySub");
  if (el1) el1.textContent = fmtCurr(avgDaily);
  if (sub1) {
    if (incomeTotal > 0) {
      const budgetedDaily = incomeTotal / totalDays;
      const diff = (((avgDaily - budgetedDaily) / budgetedDaily) * 100).toFixed(
        0,
      );
      if (avgDaily <= budgetedDaily) {
        sub1.textContent = `✅ ${Math.abs(diff)}% under target`;
        sub1.className = "kpi-sub positive";
      } else {
        sub1.textContent = `⚠️ ${diff}% over target`;
        sub1.className = "kpi-sub negative";
      }
    } else {
      sub1.textContent = `Over ${daysElapsed} days`;
      sub1.className = "kpi-sub";
    }
  }

  // 2. Days Left
  const el2 = document.getElementById("kpiDaysLeftVal");
  const sub2 = document.getElementById("kpiDaysLeftSub");
  if (el2) el2.textContent = daysLeft;
  if (sub2) {
    const pctDone = ((daysElapsed / totalDays) * 100).toFixed(0);
    sub2.textContent = `${pctDone}% of cycle complete`;
    sub2.className = "kpi-sub info";
  }

  // 3. Projected Month Spend
  const projectedSpend = avgDaily * totalDays;
  const el3 = document.getElementById("kpiProjectedVal");
  const sub3 = document.getElementById("kpiProjectedSub");
  if (el3) el3.textContent = fmtCurr(projectedSpend);
  if (sub3) {
    if (budgetTotal > 0) {
      const projPct = ((projectedSpend / budgetTotal) * 100).toFixed(0);
      const overUnder =
        projectedSpend > budgetTotal ? "over budget" : "within budget";
      sub3.textContent = `${projPct}% of budget — ${overUnder}`;
      sub3.className =
        projectedSpend > budgetTotal ? "kpi-sub negative" : "kpi-sub positive";
    } else if (incomeTotal > 0) {
      const projPct = ((projectedSpend / incomeTotal) * 100).toFixed(0);
      sub3.textContent = `${projPct}% of income`;
      sub3.className =
        projectedSpend > incomeTotal ? "kpi-sub negative" : "kpi-sub positive";
    } else {
      sub3.textContent = `Based on ${daysElapsed} day avg`;
      sub3.className = "kpi-sub";
    }
  }

  // 4. Savings Rate
  const savingsRate =
    incomeTotal > 0 ? ((incomeTotal - totalSpent) / incomeTotal) * 100 : 0;
  const el4 = document.getElementById("kpiSavingsRateVal");
  const sub4 = document.getElementById("kpiSavingsRateSub");
  if (el4) el4.textContent = `${savingsRate.toFixed(1)}%`;
  if (sub4) {
    if (incomeTotal === 0) {
      sub4.textContent = "No income recorded";
      sub4.className = "kpi-sub";
    } else if (savingsRate >= 30) {
      sub4.textContent = "🌟 Excellent savings!";
      sub4.className = "kpi-sub positive";
    } else if (savingsRate >= 15) {
      sub4.textContent = "👍 Good savings rate";
      sub4.className = "kpi-sub positive";
    } else if (savingsRate >= 0) {
      sub4.textContent = "⚠️ Low savings — review budget";
      sub4.className = "kpi-sub warning";
    } else {
      sub4.textContent = `❌ Deficit: ${fmtCurr(Math.abs(incomeTotal - totalSpent))}`;
      sub4.className = "kpi-sub negative";
    }
  }

  // 5. Largest Category
  const catTotals = {};
  expenses.forEach((e) => {
    catTotals[e.category] = (catTotals[e.category] || 0) + parseFloat(e.amount);
  });
  const topCat = Object.entries(catTotals).sort((a, b) => b[1] - a[1])[0];
  const el5 = document.getElementById("kpiTopCategoryVal");
  const sub5 = document.getElementById("kpiTopCategorySub");
  if (el5)
    el5.textContent = topCat ? `${getCatIcon(topCat[0])} ${topCat[0]}` : "—";
  if (sub5) {
    if (topCat) {
      const pct =
        totalSpent > 0 ? ((topCat[1] / totalSpent) * 100).toFixed(0) : 0;
      sub5.textContent = `${fmtCurr(topCat[1])} (${pct}% of total)`;
      sub5.className = pct > 40 ? "kpi-sub warning" : "kpi-sub info";
    } else {
      sub5.textContent = "No expenses yet";
      sub5.className = "kpi-sub";
    }
  }

  // 6. Budget Utilization
  const budgetUtilPct = budgetTotal > 0 ? (totalSpent / budgetTotal) * 100 : 0;
  const el6 = document.getElementById("kpiBudgetUtilVal");
  const sub6 = document.getElementById("kpiBudgetUtilSub");
  if (el6) el6.textContent = `${budgetUtilPct.toFixed(0)}%`;
  if (sub6) {
    if (budgetTotal === 0) {
      sub6.textContent = "No budget set";
      sub6.className = "kpi-sub";
    } else if (budgetUtilPct > 100) {
      sub6.textContent = `🚨 Over budget by ${fmtCurr(totalSpent - budgetTotal)}`;
      sub6.className = "kpi-sub negative";
    } else if (budgetUtilPct > 80) {
      sub6.textContent = `⚠️ ${fmtCurr(budgetTotal - totalSpent)} remaining`;
      sub6.className = "kpi-sub warning";
    } else {
      sub6.textContent = `✅ ${fmtCurr(budgetTotal - totalSpent)} remaining`;
      sub6.className = "kpi-sub positive";
    }
  }
}

// =============================================
// DAILY SPENDING ROOM (KPI summary cards)
// =============================================
function getCycleDates() {
  const monthKey = getMonthKey();
  const range = getDateRangeForMonth(monthKey, 0);

  const cycleStartDate = parseLocalDate(range.from);
  const cycleEndDate = parseLocalDate(range.to);

  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const daysElapsed = Math.max(
    1,
    Math.ceil(
      (Math.min(today, cycleEndDate) - cycleStartDate) / (1000 * 60 * 60 * 24),
    ) + 1,
  );
  const totalDays = Math.max(
    1,
    Math.ceil((cycleEndDate - cycleStartDate) / (1000 * 60 * 60 * 24)) + 1,
  );
  const daysLeft = Math.max(0, totalDays - daysElapsed);
  return { cycleStartDate, cycleEndDate, daysElapsed, totalDays, daysLeft };
}

function renderDailySpendingRoom() {
  const incomeTotal = incomeEntries.reduce(
    (s, e) => s + parseFloat(e.amount),
    0,
  );
  const totalSpent = expenses.reduce((s, e) => s + parseFloat(e.amount), 0);
  const availableBalance = incomeTotal - totalSpent;
  const { daysLeft, totalDays, daysElapsed } = getCycleDates();

  const budgetPerDay = daysLeft > 0 ? availableBalance / daysLeft : 0;
  const today = new Date().toISOString().split("T")[0];
  const todaySpent = expenses
    .filter((e) => (e.date || "").split("T")[0] === today)
    .reduce((s, e) => s + parseFloat(e.amount), 0);

  // Available Balance
  const elBal = document.getElementById("drAvailableBalance");
  const subBal = document.getElementById("drAvailableSub");
  if (elBal) {
    elBal.textContent = fmtCurr(availableBalance);
    elBal.className = `daily-room-kpi-value ${availableBalance < 0 ? "text-red" : "text-green"}`;
  }
  if (subBal) {
    if (availableBalance < 0) {
      subBal.textContent = `⚠ Deficit of ${fmtCurr(Math.abs(availableBalance))}`;
      subBal.className = "daily-room-kpi-sub negative";
    } else {
      const savPct =
        incomeTotal > 0
          ? ((availableBalance / incomeTotal) * 100).toFixed(0)
          : 0;
      subBal.textContent = `${savPct}% of income remaining`;
      subBal.className = "daily-room-kpi-sub positive";
    }
  }

  // Days Remaining
  const elDays = document.getElementById("drDaysRemaining");
  const subDays = document.getElementById("drDaysRemainingSub");
  if (elDays) elDays.textContent = daysLeft;
  if (subDays) {
    const pctDone = ((daysElapsed / totalDays) * 100).toFixed(0);
    subDays.textContent = `${pctDone}% of ${totalDays}-day cycle done`;
    subDays.className = "daily-room-kpi-sub info";
  }

  // Budget Per Day
  const elBpd = document.getElementById("drBudgetPerDay");
  const subBpd = document.getElementById("drBudgetPerDaySub");
  if (elBpd) {
    elBpd.textContent =
      budgetPerDay > 0
        ? fmtCurr(budgetPerDay)
        : daysLeft === 0
          ? "Cycle ended"
          : fmtCurr(0);
    elBpd.className = `daily-room-kpi-value ${budgetPerDay <= 0 ? "text-red" : budgetPerDay < (incomeTotal / totalDays) * 0.5 ? "text-orange" : "text-accent"}`;
  }
  if (subBpd) {
    if (daysLeft > 0 && incomeTotal > 0) {
      const idealDaily = incomeTotal / totalDays;
      const diff = (((budgetPerDay - idealDaily) / idealDaily) * 100).toFixed(
        0,
      );
      subBpd.textContent =
        budgetPerDay >= idealDaily
          ? `✅ ${Math.abs(diff)}% above target pace`
          : `⚠ ${Math.abs(diff)}% below target pace`;
      subBpd.className =
        budgetPerDay >= idealDaily
          ? "daily-room-kpi-sub positive"
          : "daily-room-kpi-sub negative";
    } else {
      subBpd.textContent = `${fmtCurr(availableBalance)} ÷ ${daysLeft} days`;
      subBpd.className = "daily-room-kpi-sub";
    }
  }

  // Today's Spent
  const elToday = document.getElementById("drTodaySpent");
  const subToday = document.getElementById("drTodaySub");
  if (elToday) {
    elToday.textContent = fmtCurr(todaySpent);
    elToday.className = `daily-room-kpi-value ${budgetPerDay > 0 && todaySpent > budgetPerDay ? "text-red" : todaySpent > budgetPerDay * 0.8 ? "text-orange" : "text-green"}`;
  }
  if (subToday) {
    if (budgetPerDay > 0) {
      const todayRoom = budgetPerDay - todaySpent;
      subToday.textContent =
        todayRoom >= 0
          ? `${fmtCurr(todayRoom)} room left today`
          : `Over by ${fmtCurr(Math.abs(todayRoom))}`;
      subToday.className =
        todayRoom >= 0
          ? "daily-room-kpi-sub positive"
          : "daily-room-kpi-sub negative";
    } else {
      subToday.textContent = "No daily budget";
      subToday.className = "daily-room-kpi-sub";
    }
  }

  // Update subtitle
  const subtitle = document.getElementById("dailyRoomSubtitle");
  if (subtitle && daysLeft > 0 && budgetPerDay > 0) {
    subtitle.textContent = `You can spend up to ${fmtCurr(budgetPerDay)} per day for the next ${daysLeft} days`;
  } else if (subtitle && daysLeft === 0) {
    subtitle.textContent = "This cycle has ended";
  }
}

// =============================================
// DAILY ROOM GAUGE (Today's spending vs daily allowance)
// =============================================
function renderDailyRoomGauge() {
  const el = document.getElementById("dailyRoomGaugeChart");
  if (!el) return;

  const incomeTotal = incomeEntries.reduce(
    (s, e) => s + parseFloat(e.amount),
    0,
  );
  const totalSpent = expenses.reduce((s, e) => s + parseFloat(e.amount), 0);
  const availableBalance = incomeTotal - totalSpent;
  const { daysLeft } = getCycleDates();
  const budgetPerDay = daysLeft > 0 ? availableBalance / daysLeft : 0;
  const today = new Date().toISOString().split("T")[0];
  const todaySpent = expenses
    .filter((e) => (e.date || "").split("T")[0] === today)
    .reduce((s, e) => s + parseFloat(e.amount), 0);

  if (budgetPerDay <= 0 && todaySpent === 0) {
    if (apexInstances.dailyRoomGauge) {
      apexInstances.dailyRoomGauge.destroy();
      delete apexInstances.dailyRoomGauge;
    }
    el.innerHTML =
      '<p class="chart-empty">📊 No daily budget data available.<br><small>Add income and budget items to see your daily spending room.</small></p>';
    return;
  }

  const usedPct =
    budgetPerDay > 0
      ? Math.min((todaySpent / budgetPerDay) * 100, 150)
      : todaySpent > 0
        ? 100
        : 0;
  const gaugeColor =
    usedPct <= 60 ? "#00b894" : usedPct <= 85 ? "#f39c12" : "#e74c3c";
  const roomLeft = Math.max(0, budgetPerDay - todaySpent);

  if (apexInstances.dailyRoomGauge) {
    apexInstances.dailyRoomGauge.destroy();
  }
  el.innerHTML = "";

  const options = {
    series: [Math.min(usedPct, 100)],
    chart: { type: "radialBar", height: 280, background: "transparent" },
    plotOptions: {
      radialBar: {
        startAngle: -135,
        endAngle: 135,
        hollow: { size: "60%", background: "transparent" },
        track: { background: getChartTheme() === 'dark' ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)', strokeWidth: '100%' },
        dataLabels: {
          name: {
            fontSize: "13px",
            color: "#a0aec0",
            offsetY: 30,
            formatter: function () {
              return roomLeft > 0
                ? `${fmtCurr(roomLeft)} left`
                : "Over budget!";
            },
          },
          value: {
            fontSize: "2rem",
            fontWeight: "800",
            color: "#e2e8f0",
            offsetY: -12,
            formatter: function (val) {
              return val.toFixed(0) + "% used";
            },
          },
        },
      },
    },
    fill: {
      type: "gradient",
      gradient: {
        shade: "dark",
        type: "horizontal",
        shadeIntensity: 0.5,
        gradientToColors: [gaugeColor],
        stops: [0, 100],
      },
    },
    colors: [gaugeColor],
    stroke: { lineCap: "round" },
    labels: ["Daily Budget"],
  };

  apexInstances.dailyRoomGauge = new ApexCharts(el, options);
  apexInstances.dailyRoomGauge.render();
}

// =============================================
// SPENDING PACE (Budget consumed % vs Time elapsed %)
// =============================================
function renderSpendingPace() {
  const el = document.getElementById("spendingPaceChart");
  if (!el) return;

  const incomeTotal = incomeEntries.reduce(
    (s, e) => s + parseFloat(e.amount),
    0,
  );
  const totalSpent = expenses.reduce((s, e) => s + parseFloat(e.amount), 0);
  const budgetTotal = budgetItems.reduce((s, i) => s + parseFloat(i.amount), 0);
  const target =
    budgetTotal > 0 ? budgetTotal : incomeTotal > 0 ? incomeTotal : 0;
  const { daysElapsed, totalDays } = getCycleDates();

  const timeElapsedPct = ((daysElapsed / totalDays) * 100).toFixed(1);
  const budgetConsumedPct =
    target > 0 ? ((totalSpent / target) * 100).toFixed(1) : 0;

  if (target === 0) {
    if (apexInstances.spendPace) {
      apexInstances.spendPace.destroy();
      delete apexInstances.spendPace;
    }
    el.innerHTML =
      '<p class="chart-empty">📊 Set a budget or add income to see spending pace.<br><small>Go to Budget Plan or Income tab to get started.</small></p>';
    return;
  }

  if (apexInstances.spendPace) {
    apexInstances.spendPace.destroy();
  }
  el.innerHTML = "";

  const spendColor =
    parseFloat(budgetConsumedPct) > parseFloat(timeElapsedPct)
      ? "#e74c3c"
      : "#00b894";

  const options = {
    series: [
      { name: "Time Elapsed", data: [parseFloat(timeElapsedPct)] },
      {
        name: "Budget Used",
        data: [Math.min(parseFloat(budgetConsumedPct), 100)],
      },
    ],
    theme: { mode: getChartTheme() },
    chart: {
      type: "bar",
      height: 220,
      toolbar: { show: false },
      background: "transparent",
      foreColor: getChartColor(),
    },
    plotOptions: {
      bar: {
        horizontal: true,
        columnWidth: "60%",
        borderRadius: 6,
        barHeight: "50%",
        dataLabels: { position: "center" },
      },
    },
    colors: ["#636e72", spendColor],
    dataLabels: {
      enabled: true,
      style: { fontSize: "14px", fontWeight: "700", colors: [getChartColor()] },
      formatter: function (val) {
        return val.toFixed(1) + "%";
      },
    },
    stroke: { show: true, width: 2, colors: ["transparent"] },
    xaxis: {
      categories: ["Progress"],
      max: 100,
      labels: {
        formatter: function (val) {
          return val + "%";
        },
      },
    },
    yaxis: { labels: { show: false } },
    tooltip: {
      theme: "dark",
      shared: false,
      y: {
        formatter: function (val) {
          return val.toFixed(1) + "%";
        },
      },
    },
    legend: { position: "bottom" },
    grid: { borderColor: getChartTheme() === 'dark' ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)' },
  };

  apexInstances.spendPace = new ApexCharts(el, options);
  apexInstances.spendPace.render();

  // Update subtitle
  const subtitle = document.getElementById("spendingPaceSubtitle");
  if (subtitle) {
    const diff = parseFloat(budgetConsumedPct) - parseFloat(timeElapsedPct);
    if (diff > 5) {
      subtitle.textContent = `⚠ Spending ${Math.abs(diff).toFixed(0)}% ahead of pace — slow down!`;
      subtitle.style.color = "#e74c3c";
    } else if (diff < -5) {
      subtitle.textContent = `✅ Spending ${Math.abs(diff).toFixed(0)}% behind pace — great job!`;
      subtitle.style.color = "#00b894";
    } else {
      subtitle.textContent = `On track — budget usage matches cycle progress`;
      subtitle.style.color = "#a29bfe";
    }
  }
}

// =============================================
// PER-CATEGORY DAILY ALLOWANCE
// =============================================
function renderCategoryDailyAllowance() {
  const el = document.getElementById("categoryDailyAllowanceChart");
  if (!el) return;

  if (budgetItems.length === 0) {
    if (apexInstances.catDaily) {
      apexInstances.catDaily.destroy();
      delete apexInstances.catDaily;
    }
    el.innerHTML =
      '<p class="chart-empty">📋 No budget items set.<br><small>Add budget limits in the Budget Plan tab to see per-category daily allowances.</small></p>';
    return;
  }

  const { daysLeft } = getCycleDates();

  // Group budget by category
  const catBudgets = {};
  budgetItems.forEach((item) => {
    const cat = item.category || "Other";
    catBudgets[cat] = (catBudgets[cat] || 0) + parseFloat(item.amount);
  });

  // Calculate spent per category
  const catSpent = {};
  expenses.forEach((e) => {
    if (catBudgets[e.category] !== undefined) {
      catSpent[e.category] = (catSpent[e.category] || 0) + parseFloat(e.amount);
    }
  });

  // Build data
  const categories = [];
  const dailyAllowance = [];
  const dailyUsed = [];
  const icons = [];

  Object.entries(catBudgets)
    .sort((a, b) => b[1] - a[1])
    .forEach(([cat, budget]) => {
      const spent = catSpent[cat] || 0;
      const remaining = budget - spent;
      const perDay = daysLeft > 0 ? remaining / daysLeft : 0;
      const today = new Date().toISOString().split("T")[0];
      const todayCatSpent = expenses
        .filter(
          (e) => e.category === cat && (e.date || "").split("T")[0] === today,
        )
        .reduce((s, e) => s + parseFloat(e.amount), 0);

      categories.push(`${getCatIcon(cat)} ${cat}`);
      dailyAllowance.push(Math.max(0, perDay));
      dailyUsed.push(todayCatSpent);
    });

  if (categories.length === 0) {
    el.innerHTML =
      '<p class="chart-empty">📋 No budget categories to display.</p>';
    return;
  }

  if (apexInstances.catDaily) {
    apexInstances.catDaily.destroy();
  }
  el.innerHTML = "";

  const options = {
    series: [
      { name: "Daily Allowance", data: dailyAllowance },
      { name: "Today's Spent", data: dailyUsed },
    ],
    theme: { mode: getChartTheme() },
    chart: {
      type: "bar",
      height: Math.max(220, categories.length * 55),
      toolbar: { show: false },
      background: "transparent",
      foreColor: getChartColor(),
    },
    plotOptions: {
      bar: {
        horizontal: true,
        borderRadius: 5,
        barHeight: "65%",
        dataLabels: { position: "top" },
      },
    },
    colors: ["#6c5ce7", "#f39c12"],
    dataLabels: {
      enabled: true,
      offsetX: 25,
      style: { fontSize: "11px", fontWeight: "600", colors: [getChartColor()] },
      formatter: function (val) {
        return val > 0 ? fmtCurr(val) : "";
      },
    },
    stroke: { show: true, width: 2, colors: ["transparent"] },
    xaxis: {
      categories: categories,
      labels: {
        formatter: function (val) {
          return fmtCurr(val);
        },
      },
    },
    yaxis: {
      labels: { style: { fontWeight: "bold", fontSize: "12px" } },
    },
    tooltip: {
      theme: "dark",
      shared: true,
      intersect: false,
      y: {
        formatter: function (val) {
          return fmtCurr(val);
        },
      },
    },
    legend: { position: "bottom" },
    grid: { borderColor: getChartTheme() === 'dark' ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)' },
  };

  apexInstances.catDaily = new ApexCharts(el, options);
  apexInstances.catDaily.render();
}

// =============================================
// INCOME VS EXPENSES CHART
// =============================================
function renderIncomeVsExpenseChart() {
  const el = document.getElementById("incomeVsExpenseChart");
  if (!el) return;
  const incomeTotal = incomeEntries.reduce(
    (s, e) => s + parseFloat(e.amount),
    0,
  );
  const totalSpent = expenses.reduce((s, e) => s + parseFloat(e.amount), 0);
  const savings = incomeTotal - totalSpent;

  if (incomeTotal === 0 && totalSpent === 0) {
    if (apexInstances.incVsExp) {
      apexInstances.incVsExp.destroy();
      delete apexInstances.incVsExp;
    }
    el.innerHTML =
      '<p class="chart-empty">💹 No income or expense data yet.<br><small>Add income and log expenses to see the flow chart.</small></p>';
    return;
  }

  if (apexInstances.incVsExp) {
    apexInstances.incVsExp.destroy();
  }
  el.innerHTML = "";

  const options = {
    series: [
      { name: "Income", data: [incomeTotal] },
      { name: "Expenses", data: [totalSpent] },
      { name: savings >= 0 ? "Savings" : "Deficit", data: [Math.abs(savings)] },
    ],
    theme: { mode: getChartTheme() },
    chart: {
      type: "bar",
      height: 200,
      toolbar: { show: false },
      background: "transparent",
      foreColor: getChartColor(),
    },
    plotOptions: {
      bar: {
        horizontal: false,
        columnWidth: "55%",
        borderRadius: 6,
        dataLabels: { position: "top" },
      },
    },
    colors: ["#00b894", "#e74c3c", savings >= 0 ? "#0984e3" : "#f39c12"],
    dataLabels: {
      enabled: true,
      offsetY: -20,
      style: { fontSize: "13px", colors: [getChartColor()], fontWeight: "700" },
      formatter: function (val) {
        return fmtCurr(val);
      },
    },
    stroke: { show: true, width: 2, colors: ["transparent"] },
    xaxis: { categories: ["This Month"], labels: { show: false } },
    yaxis: {
      labels: {
        formatter: function (val) {
          return fmtCurr(val);
        },
      },
    },
    tooltip: {
      theme: "dark",
      y: {
        formatter: function (val) {
          return fmtCurr(val);
        },
      },
    },
    legend: { position: "bottom" },
    grid: { borderColor: getChartTheme() === 'dark' ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)' },
  };

  apexInstances.incVsExp = new ApexCharts(el, options);
  apexInstances.incVsExp.render();
}

// =============================================
// SAVINGS RATE GAUGE
// =============================================
function renderSavingsGauge() {
  const el = document.getElementById("savingsGaugeChart");
  if (!el) return;
  const incomeTotal = incomeEntries.reduce(
    (s, e) => s + parseFloat(e.amount),
    0,
  );
  const totalSpent = expenses.reduce((s, e) => s + parseFloat(e.amount), 0);
  const savingsRate =
    incomeTotal > 0
      ? Math.max(0, ((incomeTotal - totalSpent) / incomeTotal) * 100)
      : 0;

  if (incomeTotal === 0) {
    if (apexInstances.savGauge) {
      apexInstances.savGauge.destroy();
      delete apexInstances.savGauge;
    }
    el.innerHTML =
      '<p class="chart-empty">🎯 No income data for savings gauge.<br><small>Add income entries to track your savings rate.</small></p>';
    return;
  }

  if (apexInstances.savGauge) {
    apexInstances.savGauge.destroy();
  }
  el.innerHTML = "";

  const gaugeColor =
    savingsRate >= 30 ? "#00b894" : savingsRate >= 15 ? "#f39c12" : "#e74c3c";

  const options = {
    series: [Math.min(savingsRate, 100)],
    chart: { type: "radialBar", height: 280, background: "transparent" },
    plotOptions: {
      radialBar: {
        startAngle: -135,
        endAngle: 135,
        hollow: { size: "65%", background: "transparent" },
        track: { background: getChartTheme() === 'dark' ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)', strokeWidth: '100%' },
        dataLabels: {
          name: { fontSize: "14px", color: "#a0aec0", offsetY: 24 },
          value: {
            fontSize: "2.2rem",
            fontWeight: "800",
            color: "#e2e8f0",
            offsetY: -16,
            formatter: function (val) {
              return val.toFixed(1) + "%";
            },
          },
        },
      },
    },
    fill: {
      type: "gradient",
      gradient: {
        shade: "dark",
        type: "horizontal",
        shadeIntensity: 0.5,
        gradientToColors: [gaugeColor],
        stops: [0, 100],
      },
    },
    colors: [gaugeColor],
    stroke: { lineCap: "round" },
    labels: ["Savings Rate"],
  };

  apexInstances.savGauge = new ApexCharts(el, options);
  apexInstances.savGauge.render();
}

// =============================================
// SPENDING VELOCITY (Cumulative Spending Over Time)
// =============================================
function renderSpendingVelocity() {
  const el = document.getElementById("spendingVelocityChart");
  if (!el) return;

  if (expenses.length === 0) {
    if (apexInstances.velocity) {
      apexInstances.velocity.destroy();
      delete apexInstances.velocity;
    }
    el.innerHTML =
      '<p class="chart-empty">⚡ No expense data yet.<br><small>Log expenses in the Daily Tracker to see spending velocity.</small></p>';
    return;
  }

  const { cycleStartDate: startDate, cycleEndDate, totalDays } = getCycleDates();
  const today = new Date();
  today.setHours(23, 59, 59, 999);
  const endDate = cycleEndDate > today ? today : cycleEndDate;
  const incomeTotal = incomeEntries.reduce(
    (s, e) => s + parseFloat(e.amount),
    0,
  );
  const budgetTotal = budgetItems.reduce((s, i) => s + parseFloat(i.amount), 0);
  const targetTotal =
    budgetTotal > 0 ? budgetTotal : incomeTotal > 0 ? incomeTotal : 0;

  const categories = [];
  const cumulativeData = [];
  const idealData = [];
  let cumulative = 0;
  let curr = new Date(startDate);

  while (curr <= endDate) {
    const dateStr = curr.toISOString().split("T")[0];
    const dayLabel = `${curr.getDate()} ${curr.toLocaleString("en-US", { month: "short" })}`;
    categories.push(dayLabel);

    const daySpend = expenses
      .filter((e) => (e.date || "").split("T")[0] === dateStr)
      .reduce((s, e) => s + parseFloat(e.amount), 0);
    cumulative += daySpend;
    cumulativeData.push(cumulative);

    const dayIndex = Math.ceil((curr - startDate) / (1000 * 60 * 60 * 24)) + 1;
    idealData.push(
      targetTotal > 0 ? Math.round((targetTotal / totalDays) * dayIndex) : 0,
    );

    curr.setDate(curr.getDate() + 1);
  }

  if (apexInstances.velocity) {
    apexInstances.velocity.destroy();
  }
  el.innerHTML = "";

  const series = [{ name: "Actual Cumulative", data: cumulativeData }];
  if (targetTotal > 0) series.push({ name: "Ideal Pace", data: idealData });

  const options = {
    series: series,
    theme: { mode: getChartTheme() },
    chart: {
      type: "area",
      height: 280,
      toolbar: { show: false },
      background: "transparent",
      foreColor: getChartColor(),
    },
    colors: ["#6c5ce7", "#636e72"],
    fill: {
      type: ["gradient", "solid"],
      gradient: {
        shadeIntensity: 1,
        opacityFrom: 0.5,
        opacityTo: 0.05,
        stops: [0, 90, 100],
      },
      opacity: [0.8, 0],
    },
    stroke: { curve: "smooth", width: [3, 2], dashArray: [0, 5] },
    dataLabels: { enabled: false },
    xaxis: {
      categories: categories,
      tickAmount: Math.min(categories.length, 8),
    },
    yaxis: {
      labels: {
        formatter: function (val) {
          return fmtCurr(val);
        },
      },
    },
    tooltip: {
      theme: "dark",
      shared: true,
      intersect: false,
      y: {
        formatter: function (val) {
          return fmtCurr(val);
        },
      },
    },
    legend: { position: "bottom" },
    grid: { borderColor: getChartTheme() === 'dark' ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)' },
  };

  apexInstances.velocity = new ApexCharts(el, options);
  apexInstances.velocity.render();
}

// =============================================
// WEEKLY HEATMAP
// =============================================
function renderWeeklyHeatmap() {
  const el = document.getElementById("weeklyHeatmap");
  if (!el) return;

  if (expenses.length === 0) {
    if (apexInstances.heatmap) {
      apexInstances.heatmap.destroy();
      delete apexInstances.heatmap;
    }
    el.innerHTML =
      '<p class="chart-empty">🗓️ No expense data for heatmap.<br><small>Log expenses to see your weekly spending patterns.</small></p>';
    return;
  }

  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const { cycleStartDate: startDate, cycleEndDate } = getCycleDates();
  const today = new Date();
  today.setHours(23, 59, 59, 999);
  const endDate = cycleEndDate > today ? today : cycleEndDate;

  // Build week data
  const weeks = {};
  let curr = new Date(startDate);
  let weekNum = 1;

  while (curr <= endDate) {
    if (curr.getDay() === 0 && curr > startDate) weekNum++;
    const wk = `Week ${weekNum}`;
    if (!weeks[wk]) weeks[wk] = {};
    const dayName = dayNames[curr.getDay()];
    const dateStr = curr.toISOString().split("T")[0];
    const daySpend = expenses
      .filter((e) => (e.date || "").split("T")[0] === dateStr)
      .reduce((s, e) => s + parseFloat(e.amount), 0);
    weeks[wk][dayName] = (weeks[wk][dayName] || 0) + daySpend;
    curr.setDate(curr.getDate() + 1);
  }

  // Build series for heatmap
  const series = dayNames
    .map((day) => ({
      name: day,
      data: Object.keys(weeks).map((wk) => ({ x: wk, y: weeks[wk][day] || 0 })),
    }))
    .reverse();

  if (apexInstances.heatmap) {
    apexInstances.heatmap.destroy();
  }
  el.innerHTML = "";

  // Compute dynamic ranges based on actual spending data
  const allDaySpends = [];
  Object.values(weeks).forEach((wk) => {
    Object.values(wk).forEach((val) => {
      if (val > 0) allDaySpends.push(val);
    });
  });
  const maxSpend = allDaySpends.length > 0 ? Math.max(...allDaySpends) : 5000;
  const q1 = Math.round(maxSpend * 0.2) || 100;
  const q2 = Math.round(maxSpend * 0.5) || 500;
  const q3 = Math.round(maxSpend * 0.8) || 2000;

  const options = {
    series: series,
    theme: { mode: getChartTheme() },
    chart: {
      type: "heatmap",
      height: 260,
      toolbar: { show: false },
      background: "transparent",
      foreColor: getChartColor(),
    },
    dataLabels: { enabled: false },
    colors: ["#6c5ce7"],
    plotOptions: {
      heatmap: {
        radius: 4,
        enableShades: false,
        colorScale: {
          ranges: [
            {
              from: -1,
              to: 0,
              color: "#1e2130",
              name: "No Spend",
              foreColor: "#5a5f72",
            },
            { from: 1, to: q1, color: "#a29bfe", name: "Low" },
            { from: q1 + 1, to: q2, color: "#6c5ce7", name: "Medium" },
            { from: q2 + 1, to: q3, color: "#0984e3", name: "High" },
            { from: q3 + 1, to: 9999999, color: "#e74c3c", name: "Very High" },
          ],
        },
      },
    },
    tooltip: {
      theme: "dark",
      y: {
        formatter: function (val) {
          return fmtCurr(val);
        },
      },
    },
    xaxis: { type: "category" },
    stroke: { width: 2, colors: ["#0f1117"] },
  };

  apexInstances.heatmap = new ApexCharts(el, options);
  apexInstances.heatmap.render();
}

// =============================================
// EXISTING CHARTS (Category, Daily, Budget Progress, Top, Comparison)
// =============================================

function renderCategoryChart() {
  const el = document.getElementById("categoryChart");
  if (expenses.length === 0) {
    if (apexInstances.cat) {
      apexInstances.cat.destroy();
      delete apexInstances.cat;
    }
    el.innerHTML =
      '<p class="chart-empty">📊 No expense data yet.<br><small>Log expenses to see spending by category.</small></p>';
    return;
  }
  const catTotals = {};
  expenses.forEach((e) => {
    catTotals[e.category] = (catTotals[e.category] || 0) + parseFloat(e.amount);
  });
  const sorted = Object.entries(catTotals).sort((a, b) => b[1] - a[1]);

  const labels = sorted.map((i) => i[0]);
  const data = sorted.map((i) => i[1]);

  if (apexInstances.cat) {
    apexInstances.cat.destroy();
  }
  el.innerHTML = "";

    const options = {
    series: data,
    theme: { mode: getChartTheme() },
    chart: {
      type: "donut",
      height: 320,
      background: "transparent",
      foreColor: getChartColor(),
    },
    labels: labels.map((c) => getCatIcon(c) + " " + c),
    colors: CHART_COLORS,
    plotOptions: { 
      pie: { 
        donut: {
          size: '65%',
          labels: {
            show: true,
            name: { show: true, fontSize: '14px', color: getChartColor() },
            value: { show: true, fontSize: '20px', fontWeight: 600, formatter: (val) => fmtCurr(val) },
            total: { show: true, showAlways: true, label: 'Total', fontSize: '16px', color: getChartColor(), formatter: (w) => fmtCurr(w.globals.seriesTotals.reduce((a, b) => a + b, 0)) }
          }
        },
        expandOnClick: true 
      } 
    },
    dataLabels: {
      enabled: false,
    },
    legend: { position: "bottom", fontSize: '13px', markers: { radius: 12 } },
    stroke: { show: true, width: 2, colors: [getChartTheme() === 'dark' ? '#1C1C1E' : '#FFFFFF'] },
    tooltip: {
      theme: "dark",
      y: {
        formatter: function (val) {
          return fmtCurr(val);
        },
      },
    },
  };
  apexInstances.cat = new ApexCharts(el, options);
  apexInstances.cat.render();
}

function renderDailyChart() {
  const el = document.getElementById("dailyChart");
  if (expenses.length === 0) {
    if (apexInstances.daily) {
      apexInstances.daily.destroy();
      delete apexInstances.daily;
    }
    el.innerHTML =
      '<p class="chart-empty">📅 No expense data yet.<br><small>Log expenses to see daily spending trends.</small></p>';
    return;
  }

  const { cycleStartDate: startDate, cycleEndDate } = getCycleDates();
  const today = new Date();
  today.setHours(23, 59, 59, 999);
  const endDate = cycleEndDate > today ? today : cycleEndDate;

  const dayTotals = {};
  let curr = new Date(startDate);
  while (curr <= endDate) {
    dayTotals[
      `${curr.getDate()} ${curr.toLocaleString("en-US", { month: "short" })}`
    ] = 0;
    curr.setDate(curr.getDate() + 1);
  }

  expenses.forEach((e) => {
    const d = new Date(e.date);
    const k = `${d.getDate()} ${d.toLocaleString("en-US", { month: "short" })}`;
    if (dayTotals[k] !== undefined) dayTotals[k] += parseFloat(e.amount);
  });

  const categories = Object.keys(dayTotals);
  const data = Object.values(dayTotals);

  if (apexInstances.daily) {
    apexInstances.daily.destroy();
  }
  el.innerHTML = "";

  const options = {
    series: [{ name: "Spent", data: data }],
    theme: { mode: getChartTheme() },
    chart: {
      type: "area",
      height: 300,
      toolbar: { show: false },
      background: "transparent",
      foreColor: getChartColor(),
    },
    colors: ["#0984e3"],
    fill: {
      type: "gradient",
      gradient: {
        shadeIntensity: 1,
        opacityFrom: 0.7,
        opacityTo: 0.1,
        stops: [0, 90, 100],
      },
    },
    dataLabels: { enabled: false },
    stroke: { curve: "smooth", width: 3 },
    xaxis: {
      categories: categories,
      tickAmount: Math.min(categories.length, 10),
    },
    yaxis: {
      labels: {
        formatter: function (val) {
          return fmtCurr(val);
        },
      },
    },
    tooltip: {
      theme: "dark",
      y: {
        formatter: function (val) {
          return fmtCurr(val);
        },
      },
    },
  };

  apexInstances.daily = new ApexCharts(el, options);
  apexInstances.daily.render();
}

function renderBudgetProgress() {
  const el = document.getElementById("budgetProgress");
  if (budgetItems.length === 0) {
    if (apexInstances.budget) {
      apexInstances.budget.destroy();
      delete apexInstances.budget;
    }
    el.innerHTML =
      '<p class="chart-empty">✅ No budget items set.<br><small>Add budget limits to track spending progress.</small></p>';
    return;
  }

  let categories = [];
  let planned = [];
  let spentData = [];
  let overallLimit = 0;
  let overallSpent = expenses.reduce((s, e) => s + parseFloat(e.amount), 0);

  // Group items by category to resolve DB duplicates
  const groupedBudgets = {};
  budgetItems.forEach((item) => {
    const cat = item.category || "Other";
    groupedBudgets[cat] = (groupedBudgets[cat] || 0) + parseFloat(item.amount);
  });

  let sortableBudgets = [];
  Object.entries(groupedBudgets).forEach(([cat, limit]) => {
    const spent = expenses
      .filter((e) => e.category === cat)
      .reduce((s, e) => s + parseFloat(e.amount), 0);
    overallLimit += limit;
    sortableBudgets.push({ cat, limit, spent });
  });

  // Sort high to low by limit
  sortableBudgets.sort((a, b) => b.limit - a.limit);

  sortableBudgets.forEach((b) => {
    categories.push(`${getCatIcon(b.cat)} ${b.cat}`);
    planned.push(b.limit);
    spentData.push(b.spent);
  });

  categories.unshift("Overall Budget");
  planned.unshift(overallLimit);
  spentData.unshift(overallSpent);

  if (apexInstances.budget) {
    apexInstances.budget.destroy();
  }
  el.innerHTML = "";

  const options = {
    series: [
      { name: "Planned Limit", data: planned },
      { name: "Actual Spent", data: spentData },
    ],
    theme: { mode: getChartTheme() },
    chart: {
      type: "bar",
      height: Math.max(250, categories.length * 60),
      toolbar: { show: false },
      background: "transparent",
      foreColor: getChartColor(),
    },
    plotOptions: {
      bar: {
        horizontal: true,
        dataLabels: { position: "top" },
        borderRadius: 4,
        barHeight: "70%",
      },
    },
    colors: ["#00b894", "#e74c3c"],
    dataLabels: {
      enabled: true,
      offsetX: 25,
      style: { fontSize: "12px", colors: [getChartColor()] },
      formatter: function (val) {
        return val > 0 ? fmtCurr(val) : "";
      },
    },
    stroke: { show: true, width: 2, colors: ["transparent"] },
    xaxis: {
      categories: categories,
      labels: {
        formatter: function (val) {
          return fmtCurr(val);
        },
      },
    },
    yaxis: { labels: { style: { fontWeight: "bold" } } },
    tooltip: {
      theme: "dark",
      shared: true,
      intersect: false,
      y: {
        formatter: function (val) {
          return fmtCurr(val);
        },
      },
    },
  };

  apexInstances.budget = new ApexCharts(el, options);
  apexInstances.budget.render();
}

function renderTopExpenses() {
  const el = document.getElementById("topExpenses");
  if (expenses.length === 0) {
    el.innerHTML =
      '<p class="chart-empty">🔥 No expenses yet.<br><small>Log expenses to see your top spending items.</small></p>';
    return;
  }
  el.innerHTML = [...expenses]
    .sort((a, b) => parseFloat(b.amount) - parseFloat(a.amount))
    .slice(0, 5)
    .map(
      (e, i) => `
    <div class="top-item"><div class="top-rank">#${i + 1}</div><div class="top-info"><div class="top-title">${esc(e.title)}</div><div class="top-cat">${getCatIcon(e.category)} ${esc(e.category)} · ${fmtDate(e.date)}</div></div><div class="top-amount">${fmtCurr(e.amount)}</div></div>`,
    )
    .join("");
}

function renderMonthComparison() {
  const el = document.getElementById("monthComparison");
  // M6 FIX: Use getFinancialMonthKey for correct previous financial month
  const lastMonth = new Date(
    currentMonth.getFullYear(),
    currentMonth.getMonth() - 1,
    1,
  );
  const thisMonthKey = getMonthKey(currentMonth);
  const lastMonthKey = getFinancialMonthKey(lastMonth);
  const startDay = userSettings.month_start_day;

  let lastLabel, thisLabel;
  if (startDay === 1) {
    lastLabel = lastMonth.toLocaleDateString("en-US", { month: "short" });
    thisLabel = currentMonth.toLocaleDateString("en-US", { month: "short" });
  } else {
    lastLabel = "Last cycle";
    thisLabel = "This cycle";
  }

  const lastRange = getDateRangeForMonth(lastMonthKey, 0);
  const lastExpenses = allExpenses.filter((e) => {
    const dStr = e.date.split("T")[0];
    return dStr >= lastRange.from && dStr <= lastRange.to;
  });
  const thisTotal = expenses.reduce((s, e) => s + parseFloat(e.amount), 0);
  const lastTotal = lastExpenses.reduce((s, e) => s + parseFloat(e.amount), 0);
  const thisCats = {},
    lastCats = {};
  expenses.forEach((e) => {
    thisCats[e.category] = (thisCats[e.category] || 0) + parseFloat(e.amount);
  });
  lastExpenses.forEach((e) => {
    lastCats[e.category] = (lastCats[e.category] || 0) + parseFloat(e.amount);
  });
  const allCats = [
    ...new Set([...Object.keys(thisCats), ...Object.keys(lastCats)]),
  ];
  function tag(c, p) {
    if (p === 0 && c === 0) return '<span class="compare-change same">—</span>';
    if (p === 0) return '<span class="compare-change up">New</span>';
    const d = ((c - p) / p) * 100;
    if (Math.abs(d) < 1) return '<span class="compare-change same">~0%</span>';
    return d > 0
      ? `<span class="compare-change up">▲ ${d.toFixed(0)}%</span>`
      : `<span class="compare-change down">▼ ${Math.abs(d).toFixed(0)}%</span>`;
  }
  let html = `<div class="compare-row" style="font-weight:700;border-bottom:2px solid var(--border)"><div class="compare-label">Category</div><div class="compare-values"><span class="compare-old">${lastLabel}</span><span class="compare-new">${thisLabel}</span><span style="min-width:60px;text-align:center">Change</span></div></div>`;
  html += `<div class="compare-row" style="background:var(--bg-hover);margin:0 -20px;padding:12px 20px;border-radius:var(--radius-sm)"><div class="compare-label" style="font-weight:700">Total</div><div class="compare-values"><span class="compare-old">${fmtCurr(lastTotal)}</span><span class="compare-new">${fmtCurr(thisTotal)}</span>${tag(thisTotal, lastTotal)}</div></div>`;
  allCats.forEach((cat) => {
    const c = thisCats[cat] || 0,
      p = lastCats[cat] || 0;
    html += `<div class="compare-row"><div class="compare-label">${getCatIcon(cat)} ${cat}</div><div class="compare-values"><span class="compare-old">${fmtCurr(p)}</span><span class="compare-new">${fmtCurr(c)}</span>${tag(c, p)}</div></div>`;
  });
  if (allCats.length === 0 && thisTotal === 0 && lastTotal === 0)
    html =
      '<p class="chart-empty">📉 No data to compare.<br><small>Spend in at least two months to see comparison.</small></p>';
  el.innerHTML = html;
}

// =============================================
// TAGS MANAGEMENT
// =============================================

// Load all tags
async function loadTags() {
  try {
    const res = await fetch("/api/tags", { credentials: "include" });
    if (!res.ok) throw new Error();
    const data = await res.json();
    tags = data.tags || [];
    displayTags();
    updateTagFilter();
  } catch {
    console.error("Failed to load tags");
  }
}

// Display tags in Tags tab
function displayTags() {
  const list = document.getElementById("tagsList");
  if (!list) return;

  if (tags.length === 0) {
    list.innerHTML =
      '<p class="empty-msg">No tags created yet. Create your first tag above!</p>';
    return;
  }

  list.innerHTML = tags
    .map(
      (tag) => `
    <div class="tag-card" style="border-left-color: ${esc(tag.color)}">
      <div class="tag-card-info">
        <div class="tag-card-color" style="background: ${esc(tag.color)}"></div>
        <div>
          <div class="tag-card-name">${esc(tag.name)}</div>
          <div class="tag-card-count">${tag.usage_count || 0} expenses</div>
        </div>
      </div>
      <div class="tag-card-actions">
        <button onclick="openEditTagModal(${tag.id})" title="Edit">✏️</button>
        <button class="delete" onclick="deleteTag(${tag.id})" title="Delete">🗑️</button>
      </div>
    </div>
  `,
    )
    .join("");
}

// Update tag filter dropdown — populate from budget items (not tags table)
function updateTagFilter() {
  const filterTag = document.getElementById("filterTag");
  if (!filterTag) return;

  const currentValue = filterTag.value;
  // Get unique budget item titles
  const budgetTitles = [...new Set(budgetItems.map(item => item.title))];
  filterTag.innerHTML =
    '<option value="">All Budget Tags</option>' +
    budgetTitles
      .map(
        (title) => `<option value="${esc(title)}">${esc(title)}</option>`,
      )
      .join("");
  filterTag.value = currentValue;
}

// Create new tag
async function handleAddTag(e) {
  e.preventDefault();
  const name = document.getElementById("tagName").value.trim();
  const color = document.getElementById("tagColor").value;

  if (!name) return toast("Tag name is required", "error");

  try {
    const res = await fetch("/api/tags", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ name, color }),
    });

    const data = await res.json();
    if (res.ok) {
      toast("Tag created", "success");
      document.getElementById("addTagForm").reset();
      document.getElementById("tagColor").value = "#6c5ce7";
      await loadTags();
    } else {
      toast(data.error || "Failed to create tag", "error");
    }
  } catch {
    toast("Network error", "error");
  }
}

// Delete tag
async function deleteTag(id) {
  if (!confirm("Delete this tag? It will be removed from all expenses."))
    return;

  try {
    const res = await fetch(`/api/tags/${id}`, {
      method: "DELETE",
      credentials: "include",
    });

    if (res.ok) {
      toast("Tag deleted", "success");
      await loadTags();
      await loadExpenses(getMonthKey());
      syncAllViews();
    } else {
      toast("Failed to delete tag", "error");
    }
  } catch {
    toast("Network error", "error");
  }
}

// Open edit tag modal
function openEditTagModal(id) {
  const tag = tags.find((t) => t.id == id);
  if (!tag) return;

  const newName = prompt("Edit tag name:", tag.name);
  if (newName === null) return;

  const newColor = prompt("Edit tag color (hex):", tag.color);
  if (newColor === null) return;

  updateTag(id, newName.trim(), newColor.trim());
}

// Update tag
async function updateTag(id, name, color) {
  try {
    const res = await fetch(`/api/tags/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ name, color }),
    });

    if (res.ok) {
      toast("Tag updated", "success");
      await loadTags();
    } else {
      const data = await res.json();
      toast(data.error || "Failed to update tag", "error");
    }
  } catch {
    toast("Network error", "error");
  }
}

// =============================================
// CATEGORIES MANAGEMENT
// =============================================

let allCategories = [];

// Default categories fallback (same as backend)
const DEFAULT_CATEGORIES = [
  {
    id: "default_0",
    name: "Food",
    icon: "🍔",
    is_default: true,
    usage_count: 0,
  },
  {
    id: "default_1",
    name: "Transport",
    icon: "🚗",
    is_default: true,
    usage_count: 0,
  },
  {
    id: "default_2",
    name: "Entertainment",
    icon: "🎬",
    is_default: true,
    usage_count: 0,
  },
  {
    id: "default_3",
    name: "Shopping",
    icon: "🛍️",
    is_default: true,
    usage_count: 0,
  },
  {
    id: "default_4",
    name: "Bills",
    icon: "📄",
    is_default: true,
    usage_count: 0,
  },
  {
    id: "default_5",
    name: "Healthcare",
    icon: "⚕️",
    is_default: true,
    usage_count: 0,
  },
  {
    id: "default_6",
    name: "Education",
    icon: "📚",
    is_default: true,
    usage_count: 0,
  },
  {
    id: "default_7",
    name: "Loan",
    icon: "🏦",
    is_default: true,
    usage_count: 0,
  },
  {
    id: "default_8",
    name: "Rent",
    icon: "🏠",
    is_default: true,
    usage_count: 0,
  },
  {
    id: "default_9",
    name: "Parents",
    icon: "👨‍👩‍👧",
    is_default: true,
    usage_count: 0,
  },
  {
    id: "default_10",
    name: "Investment",
    icon: "📈",
    is_default: true,
    usage_count: 0,
  },
  {
    id: "default_11",
    name: "Unexpected",
    icon: "⚠️",
    is_default: true,
    usage_count: 0,
  },
  {
    id: "default_12",
    name: "Maintenance",
    icon: "🛠️",
    is_default: true,
    usage_count: 0,
  },
  {
    id: "default_13",
    name: "Household",
    icon: "🪑",
    is_default: true,
    usage_count: 0,
  },
  {
    id: "default_14",
    name: "Personal Care",
    icon: "🧴",
    is_default: true,
    usage_count: 0,
  },
  {
    id: "default_15",
    name: "Savings",
    icon: "💰",
    is_default: true,
    usage_count: 0,
  },
  {
    id: "default_16",
    name: "Dining Out",
    icon: "🍽️",
    is_default: true,
    usage_count: 0,
  },
  {
    id: "default_17",
    name: "Other",
    icon: "📦",
    is_default: true,
    usage_count: 0,
  },
];

let categoryFilterMode = "all";
let categorySearchTerm = "";

function setCategoryFilter(mode) {
  categoryFilterMode = mode;
  const pills = [
    { id: "catFilterAll", mode: "all" },
    { id: "catFilterCustom", mode: "custom" },
    { id: "catFilterDefault", mode: "default" },
  ];
  pills.forEach((p) => {
    const el = document.getElementById(p.id);
    if (el) {
      if (p.mode === mode) el.classList.add("active");
      else el.classList.remove("active");
    }
  });
  displayCategories();
}

// Load all categories
async function loadCategories() {
  try {
    const res = await fetch("/api/categories", { credentials: "include" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    allCategories = data.categories || [];
  } catch (err) {
    console.error("Failed to load categories, using defaults:", err);
    allCategories = [...DEFAULT_CATEGORIES];
  }

  // Update counts in badges & filter pills
  const totalCount = allCategories.length;
  const customCount = allCategories.filter((c) => !c.is_default).length;
  const defaultCount = allCategories.filter((c) => c.is_default).length;

  const countBadge = document.getElementById("categoryCountBadge");
  if (countBadge) countBadge.textContent = `${totalCount} Categories`;

  const countAll = document.getElementById("countAllCats");
  if (countAll) countAll.textContent = totalCount;

  const countCustom = document.getElementById("countCustomCats");
  if (countCustom) countCustom.textContent = customCount;

  const countDefault = document.getElementById("countDefaultCats");
  if (countDefault) countDefault.textContent = defaultCount;

  displayCategories();
  updateCategoryDropdowns();
}

// Display categories in settings modal
function displayCategories() {
  const list = document.getElementById("categoriesList");
  if (!list) return;

  if (!allCategories || allCategories.length === 0) {
    list.innerHTML = '<p class="empty-msg" style="padding:16px;text-align:center;">No categories available.</p>';
    return;
  }

  // Filter by search query
  let filtered = allCategories;
  if (categorySearchTerm) {
    filtered = filtered.filter((cat) =>
      (cat.name || "").toLowerCase().includes(categorySearchTerm),
    );
  }

  const customCats = filtered.filter((c) => !c.is_default);
  const defaultCats = filtered.filter((c) => c.is_default);

  let html = "";

  // Render Custom Categories (at top for easy access)
  if (categoryFilterMode === "all" || categoryFilterMode === "custom") {
    if (customCats.length > 0) {
      html += `<div class="category-section-title">⭐ Custom Categories (${customCats.length})</div>`;
      html += customCats
        .map(
          (cat) => `
        <div class="category-item is-custom">
          <div class="category-item-info">
            <div class="category-item-icon-box">${esc(cat.icon || "📦")}</div>
            <div>
              <div style="display:flex;align-items:center;gap:6px;">
                <span class="category-item-name">${esc(cat.name)}</span>
                <span class="category-badge-custom">Custom</span>
              </div>
              <span class="category-item-count">${cat.usage_count || 0} expense/budget uses</span>
            </div>
          </div>
          <div class="category-item-actions">
            <button type="button" class="edit-btn" onclick="openEditCategoryModal('${cat.id}', '${esc(cat.name)}', '${esc(cat.icon || "📦")}')" title="Edit Category">✏️ Edit</button>
            <button type="button" class="delete-btn" onclick="deleteCategory('${cat.id}', '${esc(cat.name)}')" title="Delete Category">🗑️ Delete</button>
          </div>
        </div>
      `,
        )
        .join("");
    } else if (categoryFilterMode === "custom" || (!categorySearchTerm && allCategories.filter((c) => !c.is_default).length === 0)) {
      html += `
        <div class="empty-custom-cats">
          <span style="font-size:1rem;font-weight:600;">✨ No Custom Categories</span>
          <span>You have not created any custom categories yet. Add one above!</span>
        </div>
      `;
    }
  }

  // Render Default Categories (protected, non-editable)
  if (categoryFilterMode === "all" || categoryFilterMode === "default") {
    if (defaultCats.length > 0) {
      html += `<div class="category-section-title">🔒 System Default Categories (${defaultCats.length})</div>`;
      html += defaultCats
        .map(
          (cat) => `
        <div class="category-item is-default">
          <div class="category-item-info">
            <div class="category-item-icon-box">${esc(cat.icon || "📦")}</div>
            <div>
              <div style="display:flex;align-items:center;gap:6px;">
                <span class="category-item-name">${esc(cat.name)}</span>
                <span class="category-badge-default">🔒 Default</span>
              </div>
              <span class="category-item-count">${cat.usage_count || 0} expense uses</span>
            </div>
          </div>
          <div class="category-item-actions">
            <span style="font-size:0.75rem;color:var(--text-muted);padding-right:4px;">Protected</span>
          </div>
        </div>
      `,
        )
        .join("");
    }
  }

  if (!html) {
    html = `<p class="empty-msg" style="padding:20px;text-align:center;color:var(--text-muted);">No categories matching "${esc(categorySearchTerm)}".</p>`;
  }

  list.innerHTML = html;
}

// Update category dropdowns in all forms and filters
function updateCategoryDropdowns() {
  const dropdowns = [
    "expenseCategory",
    "budgetCategory",
    "nextBudgetCategory",
    "editExpenseCategory",
    "editBudgetCategory",
    "editNextBudgetCategory",
    "filterCategory",
  ];

  dropdowns.forEach((id) => {
    const select = document.getElementById(id);
    if (!select) return;

    const currentValue = select.value;
    const isFilter = id === "filterCategory";

    select.innerHTML = isFilter
      ? '<option value="">All Categories</option>'
      : '<option value="">Select Category</option>';

    // Group custom categories at top for quick access, then default categories
    const customCats = allCategories.filter((c) => !c.is_default);
    const defaultCats = allCategories.filter((c) => c.is_default);

    if (customCats.length > 0) {
      const optGroupCustom = document.createElement("optgroup");
      optGroupCustom.label = "⭐ Custom Categories";
      customCats.forEach((cat) => {
        const option = document.createElement("option");
        option.value = cat.name;
        option.textContent = `${cat.icon || "📦"} ${cat.name}`;
        optGroupCustom.appendChild(option);
      });
      select.appendChild(optGroupCustom);
    }

    const optGroupDefault = document.createElement("optgroup");
    optGroupDefault.label = "📁 Default Categories";
    defaultCats.forEach((cat) => {
      const option = document.createElement("option");
      option.value = cat.name;
      option.textContent = `${cat.icon || "📦"} ${cat.name}`;
      optGroupDefault.appendChild(option);
    });
    select.appendChild(optGroupDefault);

    if (currentValue) {
      select.value = currentValue;
    }
  });
}

// Add new custom category
async function handleAddCategory() {
  const nameInput = document.getElementById("newCategoryName");
  const iconSelect = document.getElementById("newCategoryIcon");
  const hintEl = document.getElementById("categoryAddHint");
  const btn = document.getElementById("addCategoryBtn");

  if (!nameInput) return;
  const name = nameInput.value.trim();
  const icon = iconSelect ? iconSelect.value : "📦";

  if (hintEl) {
    hintEl.style.display = "none";
    hintEl.textContent = "";
  }

  if (!name) {
    if (hintEl) {
      hintEl.textContent = "Please enter a category name.";
      hintEl.style.display = "block";
    }
    toast("Category name is required", "error");
    nameInput.focus();
    return;
  }

  // Conflict check with default categories (case-insensitive)
  const isDefaultConflict = DEFAULT_CATEGORIES.some(
    (c) => c.name.toLowerCase() === name.toLowerCase(),
  );
  if (isDefaultConflict) {
    if (hintEl) {
      hintEl.textContent = `"${name}" is already a system default category.`;
      hintEl.style.display = "block";
    }
    toast("Default categories cannot be recreated", "error");
    return;
  }

  // Conflict check with existing custom categories
  const isCustomConflict = allCategories.some(
    (c) => !c.is_default && c.name.toLowerCase() === name.toLowerCase(),
  );
  if (isCustomConflict) {
    if (hintEl) {
      hintEl.textContent = `A custom category named "${name}" already exists.`;
      hintEl.style.display = "block";
    }
    toast("Category already exists", "error");
    return;
  }

  // Button loading state
  if (btn) {
    btn.disabled = true;
    btn.textContent = "Adding...";
  }

  try {
    const res = await fetch("/api/categories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ name, icon }),
    });

    const data = await res.json();
    if (res.ok) {
      toast(`Category "${name}" created successfully!`, "success");
      nameInput.value = "";
      if (iconSelect) iconSelect.value = "📦";
      if (hintEl) hintEl.style.display = "none";

      await loadCategories();
      // Switch filter to 'custom' so the newly created category is front and center
      setCategoryFilter("custom");
    } else {
      const errText = data.error || "Failed to create category";
      if (hintEl) {
        hintEl.textContent = errText;
        hintEl.style.display = "block";
      }
      toast(errText, "error");
    }
  } catch (err) {
    console.error("Error creating category:", err);
    toast("Network error. Please try again.", "error");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = "+ Add";
    }
  }
}

// Open edit custom category modal
function openEditCategoryModal(id, currentName, currentIcon) {
  const modal = document.getElementById("editCategoryModal");
  if (!modal) return;

  const idInput = document.getElementById("editCategoryId");
  const nameInput = document.getElementById("editCategoryName");
  const iconSelect = document.getElementById("editCategoryIcon");

  if (idInput) idInput.value = id;
  if (nameInput) nameInput.value = currentName;
  if (iconSelect) iconSelect.value = currentIcon || "📦";

  modal.classList.add("show");
  if (nameInput) setTimeout(() => nameInput.focus(), 100);
}

function closeEditCategoryModal() {
  const modal = document.getElementById("editCategoryModal");
  if (modal) modal.classList.remove("show");
}

// Save edited custom category
async function handleSaveEditCategory(e) {
  if (e && e.preventDefault) e.preventDefault();

  const id = document.getElementById("editCategoryId").value;
  const name = document.getElementById("editCategoryName").value.trim();
  const icon = document.getElementById("editCategoryIcon").value;
  const saveBtn = document.getElementById("saveCategoryBtn");

  if (!name) {
    toast("Category name is required", "error");
    return;
  }

  // Conflict check with default categories
  const isDefaultConflict = DEFAULT_CATEGORIES.some(
    (c) => c.name.toLowerCase() === name.toLowerCase(),
  );
  if (isDefaultConflict) {
    toast("Cannot rename to same name as a default category", "error");
    return;
  }

  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.textContent = "Saving...";
  }

  try {
    const res = await fetch(`/api/categories/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ name, icon }),
    });

    const data = await res.json();
    if (res.ok) {
      toast("Category updated successfully", "success");
      closeEditCategoryModal();
      await loadCategories();
      await loadExpenses(getMonthKey());
      await loadBudget(getMonthKey());
      syncAllViews();
    } else {
      toast(data.error || "Failed to update category", "error");
    }
  } catch (err) {
    console.error("Error updating category:", err);
    toast("Network error. Please try again.", "error");
  } finally {
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.textContent = "Save Changes";
    }
  }
}

// Delete custom category
async function deleteCategory(id, name) {
  if (!confirm(`Delete custom category "${name}"?\n\nNote: Default categories cannot be deleted.`)) {
    return;
  }

  try {
    const res = await fetch(`/api/categories/${id}`, {
      method: "DELETE",
      credentials: "include",
    });

    const data = await res.json();
    if (res.ok) {
      toast(`Category "${name}" deleted`, "success");
      await loadCategories();
      syncAllViews();
    } else {
      toast(data.error || "Failed to delete category", "error");
    }
  } catch (err) {
    console.error("Error deleting category:", err);
    toast("Network error. Please try again.", "error");
  }
}

// Expose on window for inline onclick handlers
window.openEditCategoryModal = openEditCategoryModal;
window.closeEditCategoryModal = closeEditCategoryModal;
window.deleteCategory = deleteCategory;


// ------ Calculator Logic for Amount Fields ------
document.addEventListener("DOMContentLoaded", () => {
  const amountInputIds = ['inHandInput', 'budgetAmount', 'nextBudgetAmount', 'expenseAmount', 'incomeAmount', 'editExpenseAmount', 'editBudgetAmount', 'editNextBudgetAmount', 'editIncomeAmount', 'ccLogAmount', 'editCcLogAmount'];
  amountInputIds.forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      el.addEventListener('blur', (e) => {
        let val = e.target.value.trim();
        if (!val) return;
        
        // Remove characters that are not digits or math operators
        val = val.replace(/[^0-9\.\+\-\*\/\(\)]/g, '');
        
        try {
          if (val) {
            // Safe recursive-descent arithmetic evaluator (+, -, *, /, parentheses)
            let pos = 0;
            const parseExpr = () => {
              let left = parseTerm();
              while (pos < val.length && (val[pos] === '+' || val[pos] === '-')) {
                const op = val[pos++];
                const right = parseTerm();
                left = op === '+' ? left + right : left - right;
              }
              return left;
            };
            const parseTerm = () => {
              let left = parseFactor();
              while (pos < val.length && (val[pos] === '*' || val[pos] === '/')) {
                const op = val[pos++];
                const right = parseFactor();
                left = op === '*' ? left * right : left / right;
              }
              return left;
            };
            const parseFactor = () => {
              if (val[pos] === '+' || val[pos] === '-') {
                const op = val[pos++];
                const num = parseFactor();
                return op === '-' ? -num : num;
              }
              if (val[pos] === '(') {
                pos++;
                const inner = parseExpr();
                if (val[pos] !== ')') throw new Error("Unmatched parenthesis");
                pos++;
                return inner;
              }
              const start = pos;
              while (pos < val.length && /[0-9.]/.test(val[pos])) pos++;
              if (start === pos) throw new Error("Unexpected token");
              return parseFloat(val.slice(start, pos));
            };
            const result = parseExpr();
            if (pos === val.length && isFinite(result)) {
              e.target.value = Number(result.toFixed(2));
            }
          }
        } catch (err) {
          console.warn("Invalid math expression", val);
        }
      });
    }
  });
});


document.addEventListener("DOMContentLoaded", () => {
  const toggleAllBudgetBtn = document.getElementById('toggleAllBudgetBtn');
  if (toggleAllBudgetBtn) {
    toggleAllBudgetBtn.addEventListener('click', () => {
      const budgetList = document.getElementById('budgetList');
      if (!budgetList) return;
      const items = budgetList.querySelectorAll('.budget-sub-items');
      if (items.length === 0) return;
      
      const anyVisible = Array.from(items).some(el => el.style.display !== 'none');
      const shouldCollapse = anyVisible;
      
      items.forEach(el => el.style.display = shouldCollapse ? 'none' : 'block');
      toggleAllBudgetBtn.textContent = shouldCollapse ? 'Expand All ▼' : 'Collapse All ▲';
    });
  }

  const toggleAllNextBudgetBtn = document.getElementById('toggleAllNextBudgetBtn');
  if (toggleAllNextBudgetBtn) {
    toggleAllNextBudgetBtn.addEventListener('click', () => {
      const nextBudgetList = document.getElementById('nextBudgetList');
      if (!nextBudgetList) return;
      const items = nextBudgetList.querySelectorAll('.budget-sub-items');
      if (items.length === 0) return;
      
      const anyVisible = Array.from(items).some(el => el.style.display !== 'none');
      const shouldCollapse = anyVisible;
      
      items.forEach(el => el.style.display = shouldCollapse ? 'none' : 'block');
      toggleAllNextBudgetBtn.textContent = shouldCollapse ? 'Expand All ▼' : 'Collapse All ▲';
    });
  }

  // Delegated click handler to toggle individual category groups when their header is clicked
  document.addEventListener('click', (e) => {
    const header = e.target.closest('.budget-cat-header');
    if (!header) return;
    if (e.target.closest('button, a, input, select, textarea')) return;

    const group = header.closest('.budget-category-group');
    if (!group) return;
    const sub = group.querySelector('.budget-sub-items');
    if (!sub) return;

    const isHidden = sub.style.display === 'none';
    sub.style.display = isHidden ? 'block' : 'none';

    // Synchronize the corresponding Toggle All button
    const container = group.closest('#budgetList') || group.closest('#nextBudgetList');
    if (container) {
      const btn = container.id === 'budgetList'
        ? document.getElementById('toggleAllBudgetBtn')
        : document.getElementById('toggleAllNextBudgetBtn');
      if (btn) {
        const allItems = container.querySelectorAll('.budget-sub-items');
        const anyOpen = Array.from(allItems).some(el => el.style.display !== 'none');
        btn.textContent = anyOpen ? 'Collapse All ▲' : 'Expand All ▼';
      }
    }
  });

  // Initialize WhatsApp Tab Listeners
  if (typeof initWhatsAppListeners === 'function' && typeof isWhatsAppAllowed === 'function' && isWhatsAppAllowed()) {
    initWhatsAppListeners();
  }
});

// =============================================
// WHATSAPP LINKING & ACTIVITY LOGS CONTROLLER
// =============================================
const WA_CLOUD_ENDPOINT = "/api/whatsapp";

function isWhatsAppAllowed() {
  if (!currentUser || !currentUser.email) return false;
  const authEmail = (typeof WA_AUTHORIZED_EMAIL !== "undefined" ? WA_AUTHORIZED_EMAIL : "zsfoodvlogs@gmail.com").toLowerCase();
  return currentUser.email.trim().toLowerCase() === authEmail;
}

function applyUserPermissions() {
  const allowed = isWhatsAppAllowed();
  const waTab = document.getElementById("tab-whatsapp");
  const waPanel = document.getElementById("panel-whatsapp");

  if (!allowed) {
    if (waTab) waTab.style.display = "none";
    if (waPanel) {
      waPanel.style.display = "none";
      if (waPanel.classList.contains("active")) {
        switchTab("budget");
      }
    }
  } else {
    if (waTab) waTab.style.display = "";
    if (waPanel) waPanel.style.display = "";
    if (typeof initWhatsAppListeners === "function") {
      initWhatsAppListeners();
    }
  }
}

function getWhatsAppBridgeUrl() {
  const custom = localStorage.getItem("wa_render_bridge");
  if (custom && custom.trim()) return custom.trim().replace(/\/$/, "");
  return "https://expensetracker-whatsapp-bot.onrender.com";
}

async function fetchWhatsAppState() {
  if (!isWhatsAppAllowed()) {
    return { status: "DISCONNECTED", connected: false, allowed: false };
  }

  // 1. Direct Live Bridge query (Render Cloud Bot) — gives instantaneous real-time status & QR code
  const bridgeUrl = getWhatsAppBridgeUrl();
  if (bridgeUrl) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2000);
      const res = await fetch(`${bridgeUrl}/api/whatsapp/status`, {
        signal: controller.signal,
        headers: {
          "X-User-Email": (currentUser && currentUser.email) ? currentUser.email : "zsfoodvlogs@gmail.com",
        },
      });
      clearTimeout(timeoutId);
      if (res.ok) {
        const bridgeData = await res.json();
        if (bridgeData && bridgeData.status) {
          return bridgeData;
        }
      }
    } catch (err) {}
  }

  // 2. Netlify DB Fallback if Render is momentarily unreachable
  try {
    const res = await fetch(WA_CLOUD_ENDPOINT, { credentials: "include" });
    if (res.ok) {
      const cloudState = await res.json();
      if (cloudState) return cloudState;
    }
  } catch (e) {}

  return { status: "DISCONNECTED", connected: false };
}

let isWhatsAppConnected = false;
let isFetchingWhatsApp = false;
let lastRenderedLogsJson = "";

async function loadWhatsAppStatus() {
  if (!isWhatsAppAllowed()) return;
  if (isFetchingWhatsApp) return;
  isFetchingWhatsApp = true;
  try {
    const data = await fetchWhatsAppState();
    updateWhatsAppUI(data);
  } finally {
    isFetchingWhatsApp = false;
  }
}

function updateWhatsAppUI(data) {
  const statusNum = document.getElementById("waStatusNum");
  const statusDot = document.getElementById("waStatusDot");
  const statusLabel = document.getElementById("waStatusLabel");
  const statusBadge = document.getElementById("waStatusBadge");
  const linkedNumber = document.getElementById("waLinkedNumber");
  const loggedCount = document.getElementById("waLoggedCount");
  const lastActiveTime = document.getElementById("waLastActiveTime");

  const qrLoading = document.getElementById("waQrLoading");
  const qrBox = document.getElementById("waQrBox");
  const qrImage = document.getElementById("waQrImage");
  const connectedBox = document.getElementById("waConnectedBox");
  const connectedAccountInfo = document.getElementById("waConnectedAccountInfo");
  const offlineBox = document.getElementById("waOfflineBox");

  if (!statusLabel) return;

  const isConn = Boolean(data.status === "CONNECTED" || data.connected);
  isWhatsAppConnected = isConn;

  const curr = (typeof userSettings !== 'undefined' && userSettings.currency) ? userSettings.currency : "Rs";

  // Stats
  if (data.stats && loggedCount) {
    loggedCount.textContent = `${data.stats.totalExpensesLogged || 0} (${curr} ${(data.stats.totalAmountLogged || 0).toLocaleString()})`;
  }
  if (data.lastActive && lastActiveTime) {
    const d = new Date(data.lastActive);
    lastActiveTime.textContent = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  // Handle statuses synchronously across both panels
  if (isConn) {
    if (statusDot) statusDot.className = "wa-status-dot dot-green";
    statusLabel.textContent = "Linked & Active";
    statusLabel.style.color = "var(--green)";
    if (statusBadge) {
      statusBadge.className = "badge badge-green";
      statusBadge.textContent = "🟢 CONNECTED";
    }

    const phoneStr = data.userNumber ? `+${data.userNumber}` : "WhatsApp";
    if (linkedNumber) linkedNumber.textContent = phoneStr;
    if (connectedAccountInfo) connectedAccountInfo.textContent = `Connected as ${data.userName || "User"} (${phoneStr})`;

    if (qrLoading) qrLoading.style.display = "none";
    if (qrBox) qrBox.style.display = "none";
    if (offlineBox) offlineBox.style.display = "none";
    if (connectedBox) connectedBox.style.display = "block";
  } else if (data.status === "SYNCING" || data.status === "AUTHENTICATED" || data.status === "AUTHENTICATING") {
    if (statusDot) statusDot.className = "wa-status-dot dot-orange";
    const percentStr = (data.syncPercent !== undefined && data.syncPercent !== null) ? ` (${data.syncPercent}%)` : "";
    statusLabel.textContent = `Syncing Chats${percentStr}...`;
    statusLabel.style.color = "var(--orange)";
    if (statusBadge) {
      statusBadge.className = "badge badge-orange";
      statusBadge.textContent = "🔄 SYNCING";
    }
    if (linkedNumber) linkedNumber.textContent = "Pairing in progress...";

    if (qrBox) qrBox.style.display = "none";
    if (connectedBox) connectedBox.style.display = "none";
    if (offlineBox) offlineBox.style.display = "none";
    if (qrLoading) {
      qrLoading.style.display = "block";
      const icon = qrLoading.querySelector("div");
      if (icon) icon.textContent = "🔄";
      const p = qrLoading.querySelector("p");
      if (p) p.textContent = `Scan detected! Syncing WhatsApp messages${percentStr}...`;
      const sm = qrLoading.querySelector("small");
      if (sm) sm.textContent = "Please wait a moment while your chats are safely linked...";
    }
  } else if (data.status === "QR_READY" && data.qrDataUrl) {
    if (statusDot) statusDot.className = "wa-status-dot dot-orange";
    statusLabel.textContent = "Scan QR Code";
    statusLabel.style.color = "var(--orange)";
    if (statusBadge) {
      statusBadge.className = "badge badge-orange";
      statusBadge.textContent = "🟡 SCAN QR";
    }
    if (linkedNumber) linkedNumber.textContent = "Waiting for Scan";

    if (qrImage) qrImage.src = data.qrDataUrl;
    if (qrLoading) qrLoading.style.display = "none";
    if (connectedBox) connectedBox.style.display = "none";
    if (offlineBox) offlineBox.style.display = "none";
    if (qrBox) qrBox.style.display = "block";
  } else if (data.status === "OFFLINE" || data.status === "DISCONNECTED") {
    if (statusDot) statusDot.className = "wa-status-dot dot-red";
    statusLabel.textContent = data.status === "DISCONNECTED" ? "Disconnected" : "Bot Offline";
    statusLabel.style.color = "var(--red)";
    if (statusBadge) {
      statusBadge.className = "badge badge-red";
      statusBadge.textContent = "🔴 OFFLINE";
    }
    if (linkedNumber) linkedNumber.textContent = "Not Connected";

    if (qrLoading) qrLoading.style.display = "none";
    if (qrBox) qrBox.style.display = "none";
    if (connectedBox) connectedBox.style.display = "none";
    if (offlineBox) offlineBox.style.display = "block";
  } else {
    // Starting / Loading
    if (statusDot) statusDot.className = "wa-status-dot dot-orange";
    statusLabel.textContent = "Starting Bot...";
    statusLabel.style.color = "var(--orange)";
    if (statusBadge) {
      statusBadge.className = "badge badge-orange";
      statusBadge.textContent = "⏳ STARTING";
    }

    if (qrBox) qrBox.style.display = "none";
    if (connectedBox) connectedBox.style.display = "none";
    if (offlineBox) offlineBox.style.display = "none";
    if (qrLoading) {
      qrLoading.style.display = "block";
      const icon = qrLoading.querySelector("div");
      if (icon) icon.textContent = "⏳";
      const p = qrLoading.querySelector("p");
      if (p) p.textContent = "Connecting to WhatsApp Bot...";
      const sm = qrLoading.querySelector("small");
      if (sm) sm.textContent = "Initializing cloud instance & generating QR...";
    }
  }

  // Update logs table
  if (Array.isArray(data.logs)) {
    renderWhatsAppLogs(data.logs);
  }
}

function renderWhatsAppLogs(logs) {
  const tbody = document.getElementById("waLogsTableBody");
  if (!tbody) return;

  const validLogs = (logs || []).filter((log) => {
    const text = log.text || "";
    const reply = log.reply || "";
    return !(/[\u0600-\u06FF]/.test(text) || /[\u0600-\u06FF]/.test(reply));
  });

  const logsJson = JSON.stringify(validLogs);
  if (logsJson === lastRenderedLogsJson) {
    return;
  }
  lastRenderedLogsJson = logsJson;

  if (validLogs.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6" style="text-align: center; padding: 30px; color: var(--text-muted);">
          Waiting for WhatsApp activity... Send a message like "Lunch 300" to see live logs here!
        </td>
      </tr>
    `;
    return;
  }

  const curr = (typeof userSettings !== 'undefined' && userSettings.currency) ? userSettings.currency : "Rs";

  tbody.innerHTML = validLogs.map((log) => {
    const isSuccess = log.status === "SUCCESS" || log.status === "CONNECTED";
    const statusColor = isSuccess ? "var(--green)" : log.status === "ERROR" ? "var(--red)" : "var(--orange)";
    const typeBadge = log.type === "EXPENSE"
      ? `<span style="background:var(--green-dim);color:var(--green);padding:2px 6px;border-radius:4px;font-size:0.75rem;">💰 Expense</span>`
      : log.type === "COMMAND"
      ? `<span style="background:var(--accent-dim);color:var(--accent-light);padding:2px 6px;border-radius:4px;font-size:0.75rem;">⚡ Command</span>`
      : `<span style="background:rgba(255,255,255,0.06);color:var(--text-muted);padding:2px 6px;border-radius:4px;font-size:0.75rem;">⚙️ ${log.type || "System"}</span>`;

    let parsedHtml = "-";
    if (log.parsed) {
      const p = log.parsed;
      const cardText = p.paymentMethod && p.paymentMethod !== "cash" ? ` [${p.paymentMethod}]` : "";
      parsedHtml = `<strong>${esc(p.title)}</strong>: ${curr} ${p.amount} <small style="color:var(--text-muted);">(${esc(p.category)}${cardText})</small>`;
    }

    return `
      <tr style="border-bottom: 1px solid rgba(255,255,255,0.04);">
        <td style="padding: 10px 14px; font-family: monospace; color: var(--text-muted);">${log.timestamp || "-"}</td>
        <td style="padding: 10px 14px;">${typeBadge}</td>
        <td style="padding: 10px 14px; font-weight: 500;">${esc(log.text || "")}</td>
        <td style="padding: 10px 14px;">${parsedHtml}</td>
        <td style="padding: 10px 14px;"><span style="color:${statusColor};font-weight:600;font-size:0.8rem;">● ${log.status}</span></td>
        <td style="padding: 10px 14px; color: var(--text-secondary); font-size: 0.8rem;">${esc(log.reply || log.error || "-")}</td>
      </tr>
    `;
  }).join("");
}

async function simulateWhatsAppExpense() {
  if (!isWhatsAppAllowed()) return;
  const input = document.getElementById("waSimulateInput");
  const resultBox = document.getElementById("waSimulateResult");
  const text = input ? input.value.trim() : "";

  if (!text) {
    toast("Please enter a message like 'Lunch 300'", "error");
    return;
  }

  const curr = (typeof userSettings !== 'undefined' && userSettings.currency) ? userSettings.currency : "Rs";

  resultBox.style.display = "block";
  resultBox.style.background = "rgba(255,255,255,0.05)";
  resultBox.style.color = "var(--text-secondary)";
  resultBox.textContent = "Processing simulation...";

  try {
    let res;
    // Try bridge simulation first (Render Cloud URL or localhost)
    try {
      res = await fetch(`${getWhatsAppBridgeUrl()}/api/whatsapp/simulate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, execute: true }),
      });
    } catch (e) {
      // Bridge failed or offline
    }

    if (res && res.ok) {
      const data = await res.json();
      resultBox.style.background = "var(--green-dim)";
      resultBox.style.color = "var(--green)";
      resultBox.innerHTML = `✅ <strong>Simulated & Logged:</strong> ${esc(data.parsed.title)} — ${curr} ${data.parsed.amount} (${data.parsed.category}, ${data.parsed.paymentMethod})`;
      input.value = "";
      toast("Expense logged via WhatsApp simulation!", "success");
      loadWhatsAppStatus();
      loadAll();
      return;
    }

    // Fallback: parse locally in browser and save directly
    const amountMatch = text.match(/(?:rs\.?|pkr\.?|\$)?\s*([0-9]+(?:,[0-9]{3})*(?:\.[0-9]{1,2})?)/i);
    if (!amountMatch) {
      resultBox.style.background = "var(--red-dim)";
      resultBox.style.color = "var(--red)";
      resultBox.textContent = "⚠️ Could not detect amount in message.";
      return;
    }

    const amount = parseFloat(amountMatch[1].replace(/,/g, ""));
    let title = text.replace(amountMatch[0], "").trim() || "Expense";
    let paymentMethod = "cash";
    if (/\b(plat|platinum|card)\b/i.test(text)) paymentMethod = "platinum";
    else if (/\b(flex|flexi)\b/i.test(text)) paymentMethod = "flexi";

    let category = "Other";
    if (/\b(food|lunch|dinner|breakfast|burger|pizza|biryani|chai)\b/i.test(text)) category = "Food";
    else if (/\b(petrol|fuel|bike|car|ride)\b/i.test(text)) category = "Transport";
    else if (/\b(grocery|milk|household)\b/i.test(text)) category = "Household";

    await addExpense({
      title,
      amount,
      category,
      date: getTodayString(),
      payment_method: paymentMethod,
      notes: "Simulated WhatsApp Expense",
    });

    resultBox.style.background = "var(--green-dim)";
    resultBox.style.color = "var(--green)";
    resultBox.innerHTML = `✅ <strong>Simulated & Logged:</strong> ${esc(title)} — ${curr} ${amount} (${category}, ${paymentMethod})`;
    input.value = "";
    toast("Expense logged via simulation!", "success");
    loadAll();
  } catch (err) {
    resultBox.style.background = "var(--red-dim)";
    resultBox.style.color = "var(--red)";
    resultBox.textContent = `Error: ${err.message}`;
  }
}

async function disconnectWhatsApp() {
  if (!isWhatsAppAllowed()) return;
  if (!confirm("Are you sure you want to unlink your WhatsApp device?")) return;
  isWhatsAppConnected = false;
  lastRenderedLogsJson = "";
  toast("Unlinking WhatsApp device...", "info");

  const headers = {
    "Content-Type": "application/json",
    "X-User-Email": (currentUser && currentUser.email) ? currentUser.email : "zsfoodvlogs@gmail.com",
  };

  const bridgeUrl = getWhatsAppBridgeUrl();
  try {
    await fetch(`${bridgeUrl}/api/whatsapp/disconnect`, {
      method: "POST",
      headers,
    });
  } catch (e) {
    console.warn("Direct bridge disconnect failed, syncing to cloud:", e.message);
  }

  try {
    await fetch(WA_CLOUD_ENDPOINT, {
      method: "POST",
      headers,
      body: JSON.stringify({ action: "disconnect" }),
    });
  } catch (err2) {}

  toast("WhatsApp unlinked! Generating new QR code...", "success");
  setTimeout(() => loadWhatsAppStatus(true), 1500);
}

async function clearWhatsAppLogs() {
  if (!isWhatsAppAllowed()) return;
  const headers = {
    "Content-Type": "application/json",
    "X-User-Email": (currentUser && currentUser.email) ? currentUser.email : "zsfoodvlogs@gmail.com",
  };
  try {
    await fetch(`${getWhatsAppBridgeUrl()}/api/whatsapp/clear-logs`, { method: "POST", headers });
    toast("Logs cleared", "success");
    loadWhatsAppStatus();
  } catch (e) {
    try {
      await fetch(WA_CLOUD_ENDPOINT, {
        method: "POST",
        headers,
        body: JSON.stringify({ action: "clear-logs" }),
      });
      toast("Logs cleared", "success");
      loadWhatsAppStatus();
    } catch (err2) {
      const tbody = document.getElementById("waLogsTableBody");
      if (tbody) tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:20px;color:var(--text-muted);">Logs cleared</td></tr>`;
    }
  }
}

let waListenersBound = false;
function initWhatsAppListeners() {
  if (!isWhatsAppAllowed()) return;
  if (waListenersBound) return;
  waListenersBound = true;

  const refreshBtn = document.getElementById("waRefreshBtn");
  if (refreshBtn) refreshBtn.addEventListener("click", () => loadWhatsAppStatus(true));

  const refreshLogsBtn = document.getElementById("waRefreshLogsBtn");
  if (refreshLogsBtn) refreshLogsBtn.addEventListener("click", () => loadWhatsAppStatus(true));

  const clearLogsBtn = document.getElementById("waClearLogsBtn");
  if (clearLogsBtn) clearLogsBtn.addEventListener("click", clearWhatsAppLogs);

  const disconnectBtn = document.getElementById("waDisconnectBtn");
  if (disconnectBtn) disconnectBtn.addEventListener("click", disconnectWhatsApp);

  const simulateBtn = document.getElementById("waSimulateBtn");
  if (simulateBtn) simulateBtn.addEventListener("click", simulateWhatsAppExpense);

  const simulateInput = document.getElementById("waSimulateInput");
  if (simulateInput) {
    simulateInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") simulateWhatsAppExpense();
    });
  }

  // Cloud Bridge URL configuration (Render / custom host)
  const bridgeInput = document.getElementById("waBridgeUrlInput");
  const saveBridgeBtn = document.getElementById("waSaveBridgeUrlBtn");
  const bridgeTag = document.getElementById("waBridgeTypeTag");

  const savedBridge = localStorage.getItem("wa_render_bridge");
  if (bridgeInput && savedBridge) {
    bridgeInput.value = savedBridge;
    if (bridgeTag) {
      bridgeTag.textContent = "Direct Cloud Bridge";
      bridgeTag.style.background = "var(--green-dim)";
      bridgeTag.style.color = "var(--green)";
    }
  }

  if (saveBridgeBtn) {
    saveBridgeBtn.addEventListener("click", () => {
      const val = (bridgeInput?.value || "").trim().replace(/\/$/, "");
      if (val) {
        localStorage.setItem("wa_render_bridge", val);
        toast("Cloud Bot URL saved!", "success");
        if (bridgeTag) {
          bridgeTag.textContent = "Direct Cloud Bridge";
          bridgeTag.style.background = "var(--green-dim)";
          bridgeTag.style.color = "var(--green)";
        }
      } else {
        localStorage.removeItem("wa_render_bridge");
        toast("Switched to Netlify Cloud Sync mode", "info");
        if (bridgeTag) {
          bridgeTag.textContent = "Netlify Sync Mode";
          bridgeTag.style.background = "var(--accent-dim)";
          bridgeTag.style.color = "var(--accent)";
        }
      }
      loadWhatsAppStatus();
    });
  }

  // Auto-polling when WhatsApp tab is active
  setInterval(() => {
    if (!isWhatsAppAllowed()) return;
    const panel = document.getElementById("panel-whatsapp");
    const autoRefreshToggle = document.getElementById("waAutoRefreshToggle");
    if (panel && panel.classList.contains("active") && (!autoRefreshToggle || autoRefreshToggle.checked)) {
      loadWhatsAppStatus();
    }
  }, 3000);
}

