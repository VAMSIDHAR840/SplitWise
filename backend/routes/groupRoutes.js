const router = require("express").Router();
const { protect } = require("../middleware/authMiddleware");
const { requireGroupMember } = require("../middleware/groupMember");
const group = require("../controllers/groupController");
const expense = require("../controllers/expenseController");
const inviteLink = require("../controllers/groupInviteLinkController");

router.use(protect);

router.post("/", group.createGroup);
router.get("/", group.getMyGroups);

router.post("/:groupId/invite-links", requireGroupMember, inviteLink.createGroupInviteLink);
router.delete("/:groupId/invite-links/:linkId", requireGroupMember, inviteLink.revokeGroupInviteLink);

router.get("/:groupId", requireGroupMember, group.getGroup);
router.post("/:groupId/invite", requireGroupMember, group.inviteUser);

router.post("/:groupId/expenses", requireGroupMember, expense.addExpense);
router.get("/:groupId/expenses", requireGroupMember, expense.getExpenses);
router.put("/:groupId/expenses/:expenseId", requireGroupMember, expense.updateExpense);
router.delete("/:groupId/expenses/:expenseId", requireGroupMember, expense.deleteExpense);

router.get("/:groupId/balances", requireGroupMember, expense.getBalances);
router.post("/:groupId/settlements", requireGroupMember, expense.addSettlement);

module.exports = router;
