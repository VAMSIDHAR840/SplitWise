const assert = require("node:assert/strict");
const { test } = require("node:test");
const Expense = require("../models/Expense");
const User = require("../models/User");
const Settlement = require("../models/Settlement");
const emailService = require("../utils/email");
const socket = require("../socket/socket");
socket.getIO = () => ({ to: () => ({ emit() {} }) });
const expenseController = require("../controllers/expenseController");
const { notifyExpenseParticipants } = expenseController;

const user = (id, email = `${id}@example.com`) => ({
  _id: id,
  name: id.toUpperCase(),
  email,
});

const runNotification = async ({ users, expense, actorId, action, previousParticipantIds = [], send }) => {
  const originalFind = User.find;
  const originalSend = emailService.sendExpenseNotification;
  let query;
  const sent = [];

  User.find = (filter) => {
    query = filter;
    return {
      select() {
        return this;
      },
      async lean() {
        const ids = new Set(filter._id.$in.map(String));
        return users.filter((item) => ids.has(String(item._id)));
      },
    };
  };
  emailService.sendExpenseNotification = async (message) => {
    sent.push(message);
    if (send) return send(message);
  };

  try {
    const result = await notifyExpenseParticipants({
      group: { name: "Test group" },
      expense,
      actorId,
      action,
      previousParticipantIds,
    });
    return { result, query, sent };
  } finally {
    User.find = originalFind;
    emailService.sendExpenseNotification = originalSend;
  }
};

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

const mockUsersQuery = (users) => (filter) => ({
  select() {
    return this;
  },
  async lean() {
    const ids = new Set(filter._id.$in.map(String));
    return users.filter((item) => ids.has(String(item._id)));
  },
});

test("add expense endpoint sends emails only to its included participants", async () => {
  const originals = {
    create: Expense.create,
    find: Expense.find,
    settlementFind: Settlement.find,
    userFind: User.find,
    send: emailService.sendExpenseNotification,
  };
  const sent = [];
  const order = [];
  const people = [user("creator"), user("participant"), user("unrelated")];
  Expense.create = async () => {
    order.push("saved");
    return {
      async populate() {
        return {
          description: "Lunch",
          amount: 40,
          createdAt: new Date("2026-01-01T10:00:00Z"),
          paidBy: { name: "Creator" },
          splitAmong: [
            { _id: "creator", name: "Creator" },
            { _id: "participant", name: "Participant" },
          ],
        };
      },
    };
  };
  Expense.find = async () => [];
  Settlement.find = async () => [];
  User.find = mockUsersQuery(people);
  emailService.sendExpenseNotification = async (email) => {
    order.push("email");
    sent.push(email);
  };

  const req = {
    body: {
      description: "Lunch",
      amount: 40,
      paidBy: "creator",
      splitAmong: ["creator", "participant"],
    },
    user: { _id: "creator" },
    group: {
      _id: "group",
      name: "Trip",
      members: ["creator", "participant", "unrelated"],
    },
  };
  const res = createResponse();

  try {
    await expenseController.addExpense(req, res);
  } finally {
    Expense.create = originals.create;
    Expense.find = originals.find;
    Settlement.find = originals.settlementFind;
    User.find = originals.userFind;
    emailService.sendExpenseNotification = originals.send;
  }

  assert.equal(res.statusCode, 201);
  assert.ok(order.indexOf("saved") < order.indexOf("email"));
  assert.deepEqual(sent.map((email) => email.to), ["participant@example.com"]);
  assert.equal(sent[0].action, "added");
  assert.deepEqual(res.body.emailNotifications, { attempted: 1, sent: 1, failed: 0 });
});

test("update expense endpoint notifies previous and current participants, excluding the editor", async () => {
  const originals = {
    findOne: Expense.findOne,
    find: Expense.find,
    settlementFind: Settlement.find,
    userFind: User.find,
    send: emailService.sendExpenseNotification,
  };
  const sent = [];
  const order = [];
  const people = [user("editor"), user("removed"), user("shared"), user("added"), user("unrelated")];
  const membersById = Object.fromEntries(
    people.map((person) => [person._id, { _id: person._id, name: person.name }])
  );
  const expense = {
    _id: "expense",
    description: "Old description",
    amount: 80,
    paidBy: { equals: () => true },
    splitAmong: ["removed", "shared", "editor"],
    async save() {
      order.push("saved");
    },
    async populate() {
      return {
        description: this.description,
        amount: this.amount,
        updatedAt: new Date("2026-01-02T10:00:00Z"),
        paidBy: { name: "Editor" },
        splitAmong: this.splitAmong.map((id) => membersById[id]),
      };
    },
  };
  Expense.findOne = async () => expense;
  Expense.find = async () => [];
  Settlement.find = async () => [];
  User.find = mockUsersQuery(people);
  emailService.sendExpenseNotification = async (email) => {
    order.push("email");
    sent.push(email);
  };

  const req = {
    params: { expenseId: "expense" },
    body: {
      description: "Updated dinner",
      amount: 90,
      paidBy: "editor",
      splitAmong: ["shared", "added"],
    },
    user: { _id: "editor" },
    group: {
      _id: "group",
      name: "Trip",
      createdBy: { equals: () => false },
      members: ["editor", "removed", "shared", "added", "unrelated"],
    },
  };
  const res = createResponse();

  try {
    await expenseController.updateExpense(req, res);
  } finally {
    Expense.findOne = originals.findOne;
    Expense.find = originals.find;
    Settlement.find = originals.settlementFind;
    User.find = originals.userFind;
    emailService.sendExpenseNotification = originals.send;
  }

  assert.equal(res.statusCode, 200);
  assert.ok(order.indexOf("saved") < order.indexOf("email"));
  assert.deepEqual(sent.map((email) => email.to).sort(), [
    "added@example.com",
    "removed@example.com",
    "shared@example.com",
  ]);
  assert.ok(sent.every((email) => email.action === "updated"));
  assert.deepEqual(res.body.emailNotifications, { attempted: 3, sent: 3, failed: 0 });
});

test("new expenses notify only included participants other than the actor", async () => {
  const { result, query, sent } = await runNotification({
    users: [user("actor"), user("included"), user("included2"), user("unrelated")],
    actorId: "actor",
    action: "added",
    expense: {
      description: "Dinner",
      amount: 100,
      createdAt: new Date("2026-01-01T10:00:00Z"),
      paidBy: { name: "Actor" },
      splitAmong: [
        { _id: "included", name: "Included" },
        { _id: "actor", name: "Actor" },
        { _id: "included2", name: "Included 2" },
      ],
    },
  });

  assert.deepEqual(query._id.$in, ["included", "included2"]);
  assert.deepEqual(sent.map((message) => message.to), ["included@example.com", "included2@example.com"]);
  assert.equal(sent[0].action, "added");
  assert.deepEqual(sent.map((message) => message.shareAmount), [33.34, 33.33]);
  assert.deepEqual(result, { attempted: 2, sent: 2, failed: 0 });
});

test("updated expenses notify the old/new participant union once and identify removed members", async () => {
  const { result, query, sent } = await runNotification({
    users: [user("actor"), user("old"), user("shared"), user("new"), user("unrelated")],
    actorId: "actor",
    action: "updated",
    previousParticipantIds: ["old", "shared", "actor"],
    expense: {
      description: "Updated dinner",
      amount: 120,
      updatedAt: new Date("2026-01-02T10:00:00Z"),
      paidBy: { name: "Payer" },
      splitAmong: [{ _id: "shared", name: "Shared" }, { _id: "new", name: "New" }],
    },
  });

  assert.deepEqual(query._id.$in, ["old", "shared", "new"]);
  assert.deepEqual(sent.map((message) => message.to).sort(), [
    "new@example.com",
    "old@example.com",
    "shared@example.com",
  ]);
  assert.equal(sent.find((message) => message.to === "old@example.com").shareAmount, null);
  assert.equal(sent.find((message) => message.to === "shared@example.com").shareAmount, 60);
  assert.ok(sent.every((message) => message.action === "updated"));
  assert.deepEqual(result, { attempted: 3, sent: 3, failed: 0 });
});

test("one delivery failure does not block notifications to other participants", async () => {
  const { result, sent } = await runNotification({
    users: [user("actor"), user("first"), user("second")],
    actorId: "actor",
    action: "added",
    expense: {
      description: "Taxi",
      amount: 20,
      paidBy: { name: "Actor" },
      splitAmong: [{ _id: "first", name: "First" }, { _id: "second", name: "Second" }],
    },
    send: ({ to }) => {
      if (to === "first@example.com") throw new Error("Resend unavailable");
    },
  });

  assert.equal(sent.length, 2);
  assert.deepEqual(result, { attempted: 2, sent: 1, failed: 1 });
});

test("invalid participant emails are counted as failures and are not sent", async () => {
  const { result, sent } = await runNotification({
    users: [user("actor"), user("invalid", "not-an-email")],
    actorId: "actor",
    action: "added",
    expense: {
      description: "Coffee",
      amount: 5,
      paidBy: { name: "Actor" },
      splitAmong: [{ _id: "invalid", name: "Invalid" }],
    },
  });

  assert.equal(sent.length, 0);
  assert.deepEqual(result, { attempted: 1, sent: 0, failed: 1 });
});

test("expense email contains the requested details and escapes user-controlled HTML", async () => {
  const savedEnv = {
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    RESEND_FROM: process.env.RESEND_FROM,
    CLIENT_URL: process.env.CLIENT_URL,
    FRONTEND_URL: process.env.FRONTEND_URL,
  };
  const originalFetch = global.fetch;
  const payloads = [];
  process.env.RESEND_API_KEY = "re_test_key";
  process.env.RESEND_FROM = "SplitWise <notifications@example.com>";
  process.env.CLIENT_URL = "http://localhost:5173";
  process.env.FRONTEND_URL = "https://split-wise-ecru-theta.vercel.app/";
  global.fetch = async (_url, options) => {
    payloads.push(JSON.parse(options.body));
    return new Response(JSON.stringify({ id: "email_test_id" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  try {
    await emailService.sendExpenseNotification({
      to: "member@example.com",
      groupName: "Weekend <friends>",
      description: "<script>alert(1)</script>",
      amount: 100,
      shareAmount: 33.34,
      paidBy: "Alex",
      includedMembers: ["Alex", "Sam"],
      action: "added",
      date: "Jan 1, 2026, 10:00 AM",
    });
    await emailService.sendExpenseNotification({
      to: "previous-member@example.com",
      groupName: "Weekend <friends>",
      description: "Dinner updated",
      amount: 120,
      shareAmount: null,
      paidBy: "Alex",
      includedMembers: ["Alex", "Sam"],
      action: "updated",
      date: "Jan 2, 2026, 10:00 AM",
    });
    await emailService.sendSettlementNotification({
      to: "receiver@example.com",
      payerName: "Alex",
      groupName: "Weekend <friends>",
      amount: 55.25,
      historyCleared: true,
    });

    process.env.FRONTEND_URL = "http://localhost:5173";
    await emailService.sendExpenseNotification({
      to: "local-member@example.com",
      groupName: "Local group",
      description: "Local test",
      amount: 10,
      shareAmount: 10,
      paidBy: "Alex",
      includedMembers: ["Alex"],
      action: "added",
      date: "Jan 3, 2026, 10:00 AM",
    });

    const [added, updated, settlement] = payloads;
    const localAdded = payloads[3];
    assert.equal(added.subject, "New Expense Added to Weekend <friends>");
    assert.equal(added.to, "member@example.com");
    assert.match(added.text, /Individual share: ₹33\.34/);
    assert.match(added.text, /Included members:\n- Alex\n- Sam/);
    assert.match(added.html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    assert.doesNotMatch(added.html, /<script>alert/);
    assert.match(added.html, /href="https:\/\/split-wise-ecru-theta\.vercel\.app"/);
    assert.match(localAdded.html, /href="http:\/\/localhost:5173"/);
    assert.doesNotMatch(localAdded.html, /undefined|null/);
    assert.equal(updated.subject, "Expense Updated in Weekend <friends>");
    assert.match(updated.html, /No longer included/);
    assert.match(updated.html, /href="https:\/\/split-wise-ecru-theta\.vercel\.app"/);
    assert.match(settlement.text, /Paid by: Alex/);
    assert.match(settlement.text, /Received by: receiver@example\.com/);
    assert.match(settlement.text, /Settlement amount: ₹55\.25/);
    assert.match(settlement.html, /Received by/);
    assert.match(settlement.html, /receiver@example\.com/);
    assert.match(settlement.html, /Payment note/);
    assert.match(settlement.html, /history has been cleared/);
    assert.match(settlement.html, /href="https:\/\/split-wise-ecru-theta\.vercel\.app"/);
    assert.equal(
      settlement.html.match(/<div style="max-width:560px;[^"]+">/)[0],
      added.html.match(/<div style="max-width:560px;[^"]+">/)[0]
    );
    assert.equal(
      settlement.html.match(/<a href="[^"]+" style="display:inline-block;[^"]+">Open Splitwise<\/a>/)[0]
        .replace(/href="[^"]+"/, 'href="APP_URL"'),
      added.html.match(/<a href="[^"]+" style="display:inline-block;[^"]+">Open Splitwise<\/a>/)[0]
        .replace(/href="[^"]+"/, 'href="APP_URL"')
    );
  } finally {
    global.fetch = originalFetch;
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
