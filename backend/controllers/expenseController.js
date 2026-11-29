const mongoose = require("mongoose");
const Expense = require("../models/Expense");
const User = require("../models/User");
const Settlement = require("../models/Settlement");
const { calculateBalances } = require("../utils/balances");
const { sendSettlementNotification } = require("../utils/email");
const { getIO } = require("../socket/socket");

const isMember = (group, id) => group.members.some((m) => m.toString() === id.toString());

// Computes current balances for a group and returns them with member details
const buildBalances = async (group, session) => {
  const expensesQuery = Expense.find({ groupId: group._id });
  const settlementsQuery = Settlement.find({ groupId: group._id });
  if (session) {
    expensesQuery.session(session);
    settlementsQuery.session(session);
  }
  const [expenses, settlements] = await Promise.all([expensesQuery, settlementsQuery]);
  return calculateBalances(group.members, expenses, settlements);
};

// POST /api/groups/:groupId/expenses
// body: { description, amount, paidBy?, splitAmong? }  (defaults: me, everyone)
exports.addExpense = async (req, res) => {
  try {
    const { description, amount } = req.body;
    const paidBy = req.body.paidBy || req.user._id.toString();
    const splitAmong = Object.prototype.hasOwnProperty.call(req.body, "splitAmong")
      ? req.body.splitAmong
      : req.group.members.map((m) => m.toString());

    const amt = Number(amount);
    if (!description || !description.trim()) {
      return res.status(400).json({ message: "Description is required" });
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      return res.status(400).json({ message: "Amount must be a positive number" });
    }
    if (!Array.isArray(splitAmong) || splitAmong.length === 0) {
      return res.status(400).json({ message: "Choose at least one member to split the expense" });
    }
    if (
      typeof paidBy !== "string" ||
      !isMember(req.group, paidBy) ||
      !splitAmong.every((id) => typeof id === "string" && isMember(req.group, id))
    ) {
      return res.status(400).json({ message: "Payer and split users must all be group members" });
    }

    const expense = await Expense.create({
      groupId: req.group._id,
      paidBy,
      description: description.trim(),
      amount: amt,
      splitAmong: [...new Set(splitAmong)],
    });
    const populated = await expense.populate([
      { path: "paidBy", select: "name email" },
      { path: "splitAmong", select: "name email" },
    ]);

    const balances = await buildBalances(req.group);

    // Real-time: everyone connected to this group's room gets the update
    getIO().to(req.group._id.toString()).emit("expense:added", {
      groupId: req.group._id,
      expense: populated,
      balances,
    });

    res.status(201).json({ expense: populated, balances });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// GET /api/groups/:groupId/expenses
exports.getExpenses = async (req, res) => {
  try {
    const expenses = await Expense.find({ groupId: req.group._id })
      .populate("paidBy", "name email")
      .populate("splitAmong", "name email")
      .sort({ createdAt: -1 });
    res.json(expenses);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// PUT /api/groups/:groupId/expenses/:expenseId
exports.updateExpense = async (req, res) => {
  try {
    const expense = await Expense.findOne({
      _id: req.params.expenseId,
      groupId: req.group._id,
    });
    if (!expense) return res.status(404).json({ message: "Expense not found" });

    const allowed =
      expense.paidBy.equals(req.user._id) || req.group.createdBy.equals(req.user._id);
    if (!allowed) {
      return res.status(403).json({ message: "Only the payer or group admin can edit this expense" });
    }

    const { description, paidBy } = req.body;
    const amount = Number(req.body.amount);
    const splitAmong = req.body.splitAmong;
    if (typeof description !== "string" || !description.trim()) {
      return res.status(400).json({ message: "Description is required" });
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ message: "Amount must be a positive number" });
    }
    if (!Array.isArray(splitAmong) || splitAmong.length === 0) {
      return res.status(400).json({ message: "Choose at least one member to split the expense" });
    }
    if (
      typeof paidBy !== "string" ||
      !isMember(req.group, paidBy) ||
      !splitAmong.every((id) => typeof id === "string" && isMember(req.group, id))
    ) {
      return res.status(400).json({ message: "Payer and split users must all be group members" });
    }

    expense.description = description.trim();
    expense.amount = amount;
    expense.paidBy = paidBy;
    expense.splitAmong = [...new Set(splitAmong)];
    await expense.save();
    const populated = await expense.populate([
      { path: "paidBy", select: "name email" },
      { path: "splitAmong", select: "name email" },
    ]);
    const balances = await buildBalances(req.group);

    getIO().to(req.group._id.toString()).emit("expense:updated", {
      groupId: req.group._id,
      expense: populated,
      balances,
    });
    res.json({ expense: populated, balances });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// DELETE /api/groups/:groupId/expenses/:expenseId  (payer or group admin)
exports.deleteExpense = async (req, res) => {
  try {
    const expense = await Expense.findOne({ _id: req.params.expenseId, groupId: req.group._id });
    if (!expense) return res.status(404).json({ message: "Expense not found" });

    const allowed =
      expense.paidBy.equals(req.user._id) || req.group.createdBy.equals(req.user._id);
    if (!allowed) return res.status(403).json({ message: "Only the payer or group admin can delete" });

    await expense.deleteOne();
    const balances = await buildBalances(req.group);

    getIO().to(req.group._id.toString()).emit("expense:deleted", {
      groupId: req.group._id,
      expenseId: expense._id,
      balances,
    });
    res.json({ message: "Expense deleted", balances });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// GET /api/groups/:groupId/balances
exports.getBalances = async (req, res) => {
  try {
    const { netBalances, transfers } = await buildBalances(req.group);
    res.json({ netBalances, transfers });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// POST /api/groups/:groupId/settlements  { paidTo, amount }   (paidBy = me)
exports.addSettlement = async (req, res) => {
  try {
    const { paidTo } = req.body;
    const amt = Number(req.body.amount);
    if (!paidTo || !isMember(req.group, paidTo)) {
      return res.status(400).json({ message: "paidTo must be a group member" });
    }
    if (paidTo === req.user._id.toString()) {
      return res.status(400).json({ message: "You cannot settle with yourself" });
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      return res.status(400).json({ message: "Amount must be a positive number" });
    }
    const payee = await User.findById(paidTo).select("name email");
    if (!payee) return res.status(404).json({ message: "Settlement recipient not found" });
    let settlement;
    let balances;
    let historyCleared = false;
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        const { transfers } = await buildBalances(req.group, session);
        const outstandingTransfer = transfers.find(
          (transfer) => transfer.from === req.user._id.toString() && transfer.to === paidTo
        );
        if (!outstandingTransfer) {
          const error = new Error("There is no outstanding amount to settle with this member");
          error.statusCode = 409;
          throw error;
        }
        if (Math.round(amt * 100) > Math.round(outstandingTransfer.amount * 100)) {
          const error = new Error(
            `Settlement cannot exceed the outstanding amount of ${outstandingTransfer.amount.toFixed(2)}`
          );
          error.statusCode = 400;
          throw error;
        }

        [settlement] = await Settlement.create(
          [{ groupId: req.group._id, paidBy: req.user._id, paidTo, amount: amt }],
          { session }
        );
        balances = await buildBalances(req.group, session);
        historyCleared = balances.transfers.length === 0;
        if (historyCleared) {
          await Expense.deleteMany({ groupId: req.group._id }, { session });
          await Settlement.deleteMany({ groupId: req.group._id }, { session });
          balances = await buildBalances(req.group, session);
        }
      });
    } finally {
      await session.endSession();
    }

    const io = getIO();
    let emailNotification;
    try {
      await sendSettlementNotification({
        to: payee.email,
        payerName: req.user.name,
        groupName: req.group.name,
        amount: amt,
        historyCleared,
      });
      emailNotification = { sent: true };
    } catch (err) {
      console.error("Settlement was recorded, but its email notification failed:", err.message);
      emailNotification = { sent: false, message: err.message };
    }

    io.to(req.group._id.toString()).emit("settlement:added", {
      groupId: req.group._id,
      settlement,
      balances,
      historyCleared,
    });
    res.status(201).json({ settlement, balances, historyCleared, emailNotification });
  } catch (err) {
    res.status(err.statusCode || 500).json({ message: err.message });
  }
};
