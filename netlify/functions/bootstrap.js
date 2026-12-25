const { query } = require("./utils/db");
const { createResponse } = require("./utils/auth");
const { withMiddleware } = require("./utils/middleware");

/**
 * Batched bootstrap endpoint: GET /api/bootstrap?month=YYYY-MM&nextMonth=YYYY-MM
 * Replaces 7-8 separate cold-start serverless calls on dashboard boot with a
 * single authenticated invocation that runs all queries in parallel.
 */
exports.handler = withMiddleware(
  { rateLimitPrefix: "bootstrap", maxRequests: 60 },
  async (event, context, user) => {
    if (event.httpMethod !== "GET") {
      return createResponse(405, { error: "Method not allowed" });
    }

    const userId = user.userId;
    const params = event.queryStringParameters || {};
    const now = new Date();
    const defaultMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const month = /^\d{4}-\d{2}$/.test(params.month || "") ? params.month : defaultMonth;

    const [y, m] = month.split("-").map(Number);
    const from = `${month}-01`;
    const lastDay = new Date(y, m, 0).getDate();
    const to = `${month}-${String(lastDay).padStart(2, "0")}`;

    const nextDate = new Date(y, m, 1);
    const defaultNextMonth = `${nextDate.getFullYear()}-${String(nextDate.getMonth() + 1).padStart(2, "0")}`;
    const nextMonth = /^\d{4}-\d{2}$/.test(params.nextMonth || "")
      ? params.nextMonth
      : defaultNextMonth;

    const [
      expensesRes,
      budgetRes,
      nextBudgetRes,
      incomeRes,
      cardLogsRes,
      tagsRes,
      categoriesRes,
      settingsRes,
    ] = await Promise.all([
      query(
        `SELECT e.id, e.title, e.amount, e.category, e.date, e.notes, e.payment_method, e.created_at,
                COALESCE(
                  json_agg(json_build_object('id', t.id, 'name', t.name, 'color', t.color))
                  FILTER (WHERE t.id IS NOT NULL),
                  '[]'
                ) AS tags
         FROM expenses e
         LEFT JOIN expense_tag_map etm ON e.id = etm.expense_id
         LEFT JOIN expense_tags t ON etm.tag_id = t.id
         WHERE e.user_id = $1 AND e.date >= $2 AND e.date <= $3
         GROUP BY e.id
         ORDER BY e.date DESC, e.id DESC`,
        [userId, from, to]
      ),
      query(
        `SELECT id, title, amount, category, month, is_paid, notes, created_at
         FROM budget_items
         WHERE user_id = $1 AND month = $2
         ORDER BY id DESC`,
        [userId, month]
      ),
      query(
        `SELECT id, title, amount, category, month, is_paid, notes, created_at
         FROM budget_items
         WHERE user_id = $1 AND month = $2
         ORDER BY id DESC`,
        [userId, nextMonth]
      ),
      query(
        `SELECT id, title, amount, source, date, notes, created_at
         FROM income
         WHERE user_id = $1 AND date >= $2 AND date <= $3
         ORDER BY date DESC, id DESC`,
        [userId, from, to]
      ),
      query(
        `SELECT id, card_type, title, amount, date, notes, created_at, updated_at
         FROM card_logs
         WHERE user_id::text = $1::text AND date >= $2 AND date <= $3
         ORDER BY date DESC, id DESC`,
        [userId, from, to]
      ).catch(() => ({ rows: [] })),
      query(
        `SELECT id, name, color, created_at
         FROM expense_tags
         WHERE user_id = $1
         ORDER BY name ASC`,
        [userId]
      ).catch(() => ({ rows: [] })),
      query(
        `SELECT id, name, icon, is_default, created_at, updated_at
         FROM user_categories
         WHERE user_id::text = $1::text
         ORDER BY is_default DESC, name ASC`,
        [userId]
      ).catch(() => ({ rows: [] })),
      query(
        `SELECT currency, monthly_budget, theme, closing_day
         FROM user_settings
         WHERE user_id = $1`,
        [userId]
      ).catch(() => ({ rows: [] })),
    ]);

    return createResponse(200, {
      month,
      nextMonth,
      expenses: expensesRes.rows,
      budget: budgetRes.rows,
      nextBudget: nextBudgetRes.rows,
      income: incomeRes.rows,
      cardLogs: cardLogsRes.rows,
      tags: tagsRes.rows,
      categories: categoriesRes.rows,
      settings: settingsRes.rows[0] || null,
    });
  }
);
