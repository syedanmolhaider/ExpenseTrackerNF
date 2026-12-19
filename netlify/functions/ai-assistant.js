import pg from 'pg';

const { Pool } = pg;
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json'
};

const PRIMARY_KEY = process.env.OPENROUTER_API_KEY;
const FALLBACK_KEY = process.env.OPENROUTER_API_KEY_FALLBACK;
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const MODEL = 'google/gemini-flash-1.5';
const SITE_URL = process.env.SITE_URL || 'https://expensetrackernf.netlify.app';

async function callOpenRouter(apiKey, payload) {
  return fetch(OPENROUTER_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
      'HTTP-Referer': SITE_URL,
      'X-Title': 'Expense Tracker AI'
    },
    body: JSON.stringify(payload)
  });
}

export default async function handler(req, context) {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed. Use POST.' }), {
      status: 405,
      headers: CORS_HEADERS
    });
  }

  try {
    const body = await req.json();
    const { userId, prompt } = body;

    if (!userId || !prompt) {
      return new Response(JSON.stringify({ error: 'userId and prompt are required' }), {
        status: 400,
        headers: CORS_HEADERS
      });
    }

    const trimmedPrompt = prompt.trim();
    if (!trimmedPrompt) {
      return new Response(JSON.stringify({ error: 'Prompt cannot be empty' }), {
        status: 400,
        headers: CORS_HEADERS
      });
    }

    // Single optimized query - aggregated data only (saves tokens & RPD)
    const summary = await pool.query(`
      SELECT category, SUM(amount) as total, COUNT(*) as count
      FROM expenses
      WHERE user_id = $1
        AND date >= NOW() - INTERVAL '90 days'
      GROUP BY category
      ORDER BY total DESC
    `, [userId]);

    const rows = summary.rows;
    const totalSpending = rows.reduce((sum, cat) => sum + Number(cat.total), 0);
    const categoryCount = rows.length;

    const payload = {
      model: MODEL,
      messages: [
        {
          role: 'system',
          content: `You are a concise financial analyst. Answer based ONLY on the provided JSON summary. Keep responses under 3 sentences. Format currency as $X.XX. Never invent data. If data is insufficient, say so.`
        },
        {
          role: 'user',
          content: `User has ${categoryCount} categories, $${totalSpending.toFixed(2)} total (last 90 days).\nCategories: ${JSON.stringify(rows)}\n\nQuestion: ${trimmedPrompt}`
        }
      ],
      max_tokens: 200,
      temperature: 0.3
    };

    // Try primary key first
    let response = await callOpenRouter(PRIMARY_KEY, payload);
    let usedFallback = false;

    // If rate limited (429), try fallback key
    if (response.status === 429 && FALLBACK_KEY && FALLBACK_KEY.trim() !== '' && FALLBACK_KEY !== PRIMARY_KEY) {
      console.warn('Primary OpenRouter key rate limited, trying fallback key...');
      response = await callOpenRouter(FALLBACK_KEY, payload);
      usedFallback = true;
    }

    if (!response.ok) {
      const errText = await response.text();
      console.error('OpenRouter API error:', response.status, errText);
      return new Response(JSON.stringify({
        error: 'AI service temporarily unavailable',
        code: 'OPENROUTER_ERROR',
        details: process.env.NODE_ENV === 'development' ? errText : undefined,
        fallbackUsed: usedFallback
      }), {
        status: 502,
        headers: CORS_HEADERS
      });
    }

    const data = await response.json();
    const answer = data.choices?.[0]?.message?.content?.trim() || 'No response generated.';

    return new Response(JSON.stringify({
      answer,
      meta: {
        categories: categoryCount,
        total: totalSpending,
        model: MODEL,
        fallbackUsed: usedFallback
      }
    }), {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        'Cache-Control': 'no-store'
      }
    });

  } catch (error) {
    console.error('AI Assistant error:', error);
    return new Response(JSON.stringify({
      error: 'Internal server error',
      code: 'SERVER_ERROR',
      details: process.env.NODE_ENV === 'development' ? error.message : undefined
    }), {
      status: 500,
      headers: CORS_HEADERS
    });
  }
}

export const config = {
  path: '/api/ai-assistant'
};