const router = require("express").Router();
const { protect } = require("../middleware/authMiddleware");
const inviteLink = require("../controllers/groupInviteLinkController");

router.get("/:token", inviteLink.getGroupInviteLink);
router.post("/:token/accept", protect, inviteLink.acceptGroupInviteLink);

module.exports = router;
