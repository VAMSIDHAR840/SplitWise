const router = require("express").Router();
const { protect } = require("../middleware/authMiddleware");
const inv = require("../controllers/invitationController");

router.use(protect);

router.get("/", inv.getMyInvitations);
router.post("/:inviteId/accept", inv.acceptInvitation);
router.post("/:inviteId/decline", inv.declineInvitation);

module.exports = router;
