const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");
const { test } = require("node:test");
const User = require("../models/User");
const PasswordResetToken = require("../models/PasswordResetToken");
const emailService = require("../utils/email");
const authController = require("../controllers/authController");

const createResponse = () => ({
  statusCode: 200,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

test("password reset requests return the same response for unknown addresses", async () => {
  const originalFindOne = User.findOne;
  const originalSend = emailService.sendPasswordResetEmail;
  let emailSent = false;
  User.findOne = async () => null;
  emailService.sendPasswordResetEmail = async () => {
    emailSent = true;
  };

  try {
    const res = createResponse();
    await authController.requestPasswordReset({ body: { email: "unknown@example.com" } }, res);

    assert.equal(res.statusCode, 202);
    assert.match(res.body.message, /if an account exists/i);
    assert.equal(emailSent, false);
  } finally {
    User.findOne = originalFindOne;
    emailService.sendPasswordResetEmail = originalSend;
  }
});

test("password reset requests store only a hash and email an expiring token", async () => {
  const originals = {
    findOne: User.findOne,
    findOneAndUpdate: PasswordResetToken.findOneAndUpdate,
    send: emailService.sendPasswordResetEmail,
  };
  let savedToken;
  let resetEmail;
  User.findOne = async () => ({ _id: "user-1", email: "member@example.com" });
  PasswordResetToken.findOneAndUpdate = async (filter, update, options) => {
    savedToken = { filter, update, options };
  };
  emailService.sendPasswordResetEmail = async (message) => {
    resetEmail = message;
  };

  try {
    const res = createResponse();
    await authController.requestPasswordReset({ body: { email: " MEMBER@example.com " } }, res);

    assert.equal(res.statusCode, 202);
    assert.equal(savedToken.filter.userId, "user-1");
    assert.equal(savedToken.options.upsert, true);
    assert.match(savedToken.update.$set.tokenHash, /^[a-f0-9]{64}$/);
    assert.notEqual(savedToken.update.$set.tokenHash, resetEmail.token);
    assert.ok(savedToken.update.$set.expiresAt.getTime() > Date.now());
    assert.equal(res.body.message, "If an account exists for that email, password reset instructions will be sent.");
    assert.equal(resetEmail.to, "member@example.com");
    assert.match(resetEmail.token, /^[a-f0-9]{64}$/);
  } finally {
    User.findOne = originals.findOne;
    PasswordResetToken.findOneAndUpdate = originals.findOneAndUpdate;
    emailService.sendPasswordResetEmail = originals.send;
  }
});

test("password reset email links to the frontend reset page", async () => {
  const savedEnv = {
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    RESEND_FROM: process.env.RESEND_FROM,
    FRONTEND_URL: process.env.FRONTEND_URL,
  };
  const originalFetch = global.fetch;
  let payload;
  process.env.RESEND_API_KEY = "re_test_key";
  process.env.RESEND_FROM = "Splitwise <notifications@example.com>";
  process.env.FRONTEND_URL = "https://splitwise.example/";
  global.fetch = async (_url, options) => {
    payload = JSON.parse(options.body);
    return new Response(JSON.stringify({ id: "email_test_id" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  try {
    const token = "d".repeat(64);
    await emailService.sendPasswordResetEmail({ to: "member@example.com", token });

    assert.equal(payload.to, "member@example.com");
    assert.match(payload.text, new RegExp(`https://splitwise\\.example/reset-password/${token}`));
    assert.match(payload.html, new RegExp(`/reset-password/${token}`));
    assert.match(payload.text, /expires in 1 hour/i);
  } finally {
    process.env.RESEND_API_KEY = savedEnv.RESEND_API_KEY;
    process.env.RESEND_FROM = savedEnv.RESEND_FROM;
    process.env.FRONTEND_URL = savedEnv.FRONTEND_URL;
    global.fetch = originalFetch;
  }
});

test("password reset consumes its token and stores a bcrypt hash", async () => {
  const originals = {
    findOneAndDelete: PasswordResetToken.findOneAndDelete,
    findByIdAndUpdate: User.findByIdAndUpdate,
  };
  const token = "a".repeat(64);
  let tokenQuery;
  let userUpdate;
  PasswordResetToken.findOneAndDelete = async (query) => {
    tokenQuery = query;
    return { userId: "user-1" };
  };
  User.findByIdAndUpdate = async (_userId, update) => {
    userUpdate = update;
    return { _id: "user-1" };
  };

  try {
    const res = createResponse();
    await authController.resetPassword(
      { body: { token, password: "new-password" } },
      res
    );

    assert.equal(res.statusCode, 200);
    assert.equal(tokenQuery.expiresAt.$gt instanceof Date, true);
    assert.notEqual(tokenQuery.tokenHash, token);
    assert.equal(
      await bcrypt.compare("new-password", userUpdate.$set.password),
      true
    );
  } finally {
    PasswordResetToken.findOneAndDelete = originals.findOneAndDelete;
    User.findByIdAndUpdate = originals.findByIdAndUpdate;
  }
});

test("password reset rejects expired or invalid tokens and short passwords", async () => {
  const originalFindOneAndDelete = PasswordResetToken.findOneAndDelete;
  let lookupCount = 0;
  PasswordResetToken.findOneAndDelete = async () => {
    lookupCount += 1;
    return null;
  };

  try {
    const invalidTokenResponse = createResponse();
    await authController.resetPassword(
      { body: { token: "invalid", password: "new-password" } },
      invalidTokenResponse
    );
    assert.equal(invalidTokenResponse.statusCode, 400);

    const expiredTokenResponse = createResponse();
    await authController.resetPassword(
      { body: { token: "b".repeat(64), password: "new-password" } },
      expiredTokenResponse
    );
    assert.equal(expiredTokenResponse.statusCode, 400);
    assert.equal(lookupCount, 1);

    const shortPasswordResponse = createResponse();
    await authController.resetPassword(
      { body: { token: "c".repeat(64), password: "short" } },
      shortPasswordResponse
    );
    assert.equal(shortPasswordResponse.statusCode, 400);
    assert.equal(lookupCount, 1);
  } finally {
    PasswordResetToken.findOneAndDelete = originalFindOneAndDelete;
  }
});
