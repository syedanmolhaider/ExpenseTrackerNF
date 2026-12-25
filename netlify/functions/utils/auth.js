const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const cookie = require("cookie");

const JWT_SECRET = process.env.JWT_SECRET;
// Netlify sets CONTEXT (production, deploy-preview, branch-deploy) — fail closed in any deployed environment
const isProduction =
  process.env.CONTEXT === "production" ||
  process.env.CONTEXT === "deploy-preview" ||
  process.env.CONTEXT === "branch-deploy" ||
  process.env.NODE_ENV === "production";
if (!JWT_SECRET && isProduction) {
  throw new Error("CRITICAL FATAL: JWT_SECRET environment variable is missing in deployed environment!");
}
if (!JWT_SECRET) {
  console.warn("⚠️ JWT_SECRET not set — using ephemeral dev secret. Do NOT use in production!");
}
const SECRET = JWT_SECRET || crypto.randomBytes(32).toString("hex");
const COOKIE_NAME = "auth_token";

function verifySecretHeader(event, headerName, expectedSecret) {
  if (!expectedSecret || typeof expectedSecret !== "string") {
    return false;
  }
  const headers = event.headers || {};
  const lowerTarget = headerName.toLowerCase();
  const provided = Object.entries(headers).find(([k]) => k.toLowerCase() === lowerTarget)?.[1];
  if (!provided || typeof provided !== "string") {
    return false;
  }
  const a = Buffer.from(provided);
  const b = Buffer.from(expectedSecret);
  if (a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

function generateToken(userId) {
  return jwt.sign({ userId }, SECRET, { expiresIn: "7d" });
}

function verifyToken(token) {
  try {
    return jwt.verify(token, SECRET);
  } catch (error) {
    return null;
  }
}

function setAuthCookie(token) {
  return cookie.serialize(COOKIE_NAME, token, {
    httpOnly: true,
    secure: isProduction,
    sameSite: "strict",
    maxAge: 7 * 24 * 60 * 60, // 7 days
    path: "/",
  });
}

function clearAuthCookie() {
  return cookie.serialize(COOKIE_NAME, "", {
    httpOnly: true,
    secure: isProduction,
    sameSite: "strict",
    maxAge: 0,
    path: "/",
  });
}

function getUserFromRequest(event) {
  try {
    const cookies = cookie.parse(event.headers.cookie || "");
    const token = cookies[COOKIE_NAME];

    if (!token) {
      return null;
    }

    const decoded = verifyToken(token);
    return decoded;
  } catch (error) {
    return null;
  }
}

// Email format validation
function isValidEmail(email) {
  const re = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return re.test(email);
}

function createResponse(statusCode, body, setCookie = null) {
  const origin = process.env.URL || process.env.DEPLOY_PRIME_URL || "";
  const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  };

  if (origin) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Credentials"] = "true";
  }

  if (setCookie) {
    headers["Set-Cookie"] = setCookie;
  }

  return {
    statusCode,
    headers,
    body: JSON.stringify(body),
  };
}

module.exports = {
  generateToken,
  verifyToken,
  verifySecretHeader,
  setAuthCookie,
  clearAuthCookie,
  getUserFromRequest,
  createResponse,
  isValidEmail,
};
