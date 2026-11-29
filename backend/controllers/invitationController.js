const mongoose = require("mongoose");
const Invitation = require("../models/Invitation");
const PendingEmailInvitation = require("../models/PendingEmailInvitation");
const Group = require("../models/Group");
const { getIO } = require("../socket/socket");

// GET /api/invitations  -> my pending invitations
exports.getMyInvitations = async (req, res) => {
  try {
    const pendingEmailInvites = await PendingEmailInvitation.find({
      email: req.user.email,
      expiresAt: { $gt: new Date() },
    });
    for (const pending of pendingEmailInvites) {
      if (await Group.exists({ _id: pending.groupId })) {
        await Invitation.updateOne(
          { groupId: pending.groupId, invitedUser: req.user._id },
          {
            $setOnInsert: {
              groupId: pending.groupId,
              invitedUser: req.user._id,
              invitedBy: pending.invitedBy,
              status: "pending",
            },
          },
          { upsert: true }
        );
      }
      await pending.deleteOne();
    }

    const invites = await Invitation.find({ invitedUser: req.user._id, status: "pending" })
      .populate("groupId", "name")
      .populate("invitedBy", "name email")
      .sort({ createdAt: -1 });
    res.json(invites);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

const loadMyPendingInvite = async (req, res) => {
  const { inviteId } = req.params;
  if (!mongoose.isValidObjectId(inviteId)) {
    res.status(400).json({ message: "Invalid invitation id" });
    return null;
  }
  const invite = await Invitation.findById(inviteId);
  if (!invite || !invite.invitedUser.equals(req.user._id)) {
    res.status(404).json({ message: "Invitation not found" });
    return null;
  }
  if (invite.status !== "pending") {
    res.status(409).json({ message: `Invitation already ${invite.status}` });
    return null;
  }
  return invite;
};

// POST /api/invitations/:inviteId/accept
exports.acceptInvitation = async (req, res) => {
  try {
    const invite = await loadMyPendingInvite(req, res);
    if (!invite) return;

    // $addToSet prevents duplicate members
    const group = await Group.findByIdAndUpdate(
      invite.groupId,
      { $addToSet: { members: req.user._id } },
      { new: true }
    ).populate("members", "name email");

    invite.status = "accepted";
    await invite.save();

    getIO().to(invite.groupId.toString()).emit("group:memberJoined", {
      groupId: invite.groupId,
      member: { id: req.user._id, name: req.user.name, email: req.user.email },
    });

    res.json(group);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// POST /api/invitations/:inviteId/decline
exports.declineInvitation = async (req, res) => {
  try {
    const invite = await loadMyPendingInvite(req, res);
    if (!invite) return;
    invite.status = "declined";
    await invite.save();
    res.json({ message: "Invitation declined" });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};
