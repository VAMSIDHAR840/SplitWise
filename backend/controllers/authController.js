const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const PasswordResetToken = require("../models/PasswordResetToken");
const emailService = require("../utils/email");

const signToken = (id) => jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: "7d" });
const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000;
const PASSWORD_RESET_RESPONSE = {
  message: "If an account exists for that email, password reset instructions will be sent.",
};
const hashResetToken = (token) => crypto.createHash("sha256").update(token).digest("hex");

const publicUser = (u) => ({ id: u._id, name: u.name, email: u.email, phone: u.phone });

exports.register = async (req, res) => {
  try {
    const { name, email, phone, password } = req.body;
    if (!name || typeof email !== "string" || !email.trim() || !password) {
      return res.status(400).json({ message: "Name, email and password are required" });
    }
    const normalizedEmail = email.trim().toLowerCase();
    if (password.length < 6) {
      return res.status(400).json({ message: "Password must be at least 6 characters" });
    }
    const exists = await User.findOne({ email: normalizedEmail });
    if (exists) return res.status(409).json({ message: "Email already registered" });

    const hashed = await bcrypt.hash(password, 10);
    const user = await User.create({ name, email: normalizedEmail, phone, password: hashed });
    res.status(201).json({ token: signToken(user._id), user: publicUser(user) });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

exports.login = async (req, res) => {
  try {
    const { email, password } = req.body;
    const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    const user = await User.findOne({ email: normalizedEmail });
    if (!user || !(await bcrypt.compare(password || "", user.password))) {
      return res.status(401).json({ message: "Invalid email or password" });
    }
    res.json({ token: signToken(user._id), user: publicUser(user) });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

exports.requestPasswordReset = async (req, res) => {
  try {
    const email = typeof req.body?.email === "string"
      ? req.body.email.trim().toLowerCase()
      : "";
    if (!email || !emailService.isValidEmail(email)) {
      return res.status(202).json(PASSWORD_RESET_RESPONSE);
    }

    const user = await User.findOne({ email });
    if (!user) return res.status(202).json(PASSWORD_RESET_RESPONSE);

    const token = crypto.randomBytes(32).toString("hex");
    const tokenHash = hashResetToken(token);
    const expiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MS);
    await PasswordResetToken.findOneAndUpdate(
      { userId: user._id },
      { $set: { tokenHash, expiresAt } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    try {
      await emailService.sendPasswordResetEmail({ to: user.email, token });
    } catch (err) {
      await PasswordResetToken.deleteOne({ userId: user._id, tokenHash });
      console.error("Password reset email failed:", err.message);
    }

    return res.status(202).json(PASSWORD_RESET_RESPONSE);
  } catch (err) {
    console.error("Password reset request failed:", err.message);
    return res.status(202).json(PASSWORD_RESET_RESPONSE);
  }
};

exports.resetPassword = async (req, res) => {
  const { token, password } = req.body || {};
  if (typeof password !== "string" || password.length < 6) {
    return res.status(400).json({ message: "Password must be at least 6 characters" });
  }
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/i.test(token)) {
    return res.status(400).json({ message: "Reset link is invalid or expired. Request a new one." });
  }

  try {
    const resetToken = await PasswordResetToken.findOneAndDelete({
      tokenHash: hashResetToken(token),
      expiresAt: { $gt: new Date() },
    });
    if (!resetToken) {
      return res.status(400).json({ message: "Reset link is invalid or expired. Request a new one." });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const user = await User.findByIdAndUpdate(resetToken.userId, {
      $set: { password: hashedPassword },
    });
    if (!user) return res.status(400).json({ message: "Reset link is invalid or expired. Request a new one." });

    return res.json({ message: "Password reset successfully. You can now sign in." });
  } catch (err) {
    console.error("Password reset failed:", err.message);
    return res.status(500).json({ message: "Could not reset password. Please try again." });
  }
};

exports.me = async (req, res) => {
  res.json({ user: publicUser(req.user) });
};
