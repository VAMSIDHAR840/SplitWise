const Group = require("../models/Group");
const User = require("../models/User");
const Invitation = require("../models/Invitation");
const PendingEmailInvitation = require("../models/PendingEmailInvitation");
const { EmailDeliveryError, sendGroupInvite } = require("../utils/email");
const { getIO } = require("../socket/socket");

// POST /api/groups  { name }
exports.createGroup = async (req, res) => {
  try {
    const { name } = req.body;
    if (!name || !name.trim()) return res.status(400).json({ message: "Group name is required" });

    const group = await Group.create({
      name: name.trim(),
      createdBy: req.user._id,
      members: [req.user._id], // creator is the first member (admin)
    });
    res.status(201).json(group);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// GET /api/groups
exports.getMyGroups = async (req, res) => {
  try {
    const groups = await Group.find({ members: req.user._id })
      .populate("members", "name email")
      .sort({ updatedAt: -1 });
    res.json(groups);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// GET /api/groups/:groupId  (requireGroupMember already ran)
exports.getGroup = async (req, res) => {
  const group = await Group.findById(req.group._id)
    .populate("members", "name email phone")
    .populate("createdBy", "name email");
  res.json(group);
};

// POST /api/groups/:groupId/invite  { email }
// Invites by email to this existing group, including recipients who have not registered yet.
exports.inviteUser = async (req, res) => {
  try {
    const { email } = req.body;
    const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    if (!normalizedEmail) return res.status(400).json({ message: "Email is required" });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ message: "Enter a valid email address" });
    }

    const invitee = await User.findOne({ email: normalizedEmail });
    if (!invitee) {
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      await PendingEmailInvitation.findOneAndUpdate(
        { groupId: req.group._id, email: normalizedEmail },
        { $set: { invitedBy: req.user._id, expiresAt } },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
      await sendGroupInvite({
        to: normalizedEmail,
        inviterName: req.user.name,
        groupName: req.group.name,
        requiresSignup: true,
      });
      return res.status(201).json({ message: `Invitation email sent to ${normalizedEmail}` });
    }
    if (req.group.members.some((m) => m.equals(invitee._id))) {
      return res.status(409).json({ message: "User is already a member" });
    }

    let invite = await Invitation.findOne({ groupId: req.group._id, invitedUser: invitee._id });
    if (invite && invite.status === "pending") {
      await sendGroupInvite({
        to: normalizedEmail,
        inviterName: req.user.name,
        groupName: req.group.name,
      });
      getIO().to(`user:${invitee._id}`).emit("invitation:new", {
        inviteId: invite._id,
        groupId: req.group._id,
        groupName: req.group.name,
        invitedBy: req.user.name,
      });
      return res.json({ message: `Invitation email sent to ${normalizedEmail}` });
    }
    if (invite) {
      invite.status = "pending";
      invite.invitedBy = req.user._id;
      await invite.save();
    } else {
      invite = await Invitation.create({
        groupId: req.group._id,
        invitedUser: invitee._id,
        invitedBy: req.user._id,
      });
    }
    await PendingEmailInvitation.deleteOne({ groupId: req.group._id, email: normalizedEmail });
    await sendGroupInvite({
      to: normalizedEmail,
      inviterName: req.user.name,
      groupName: req.group.name,
    });

    // Notify the invited user live if they are online
    getIO().to(`user:${invitee._id}`).emit("invitation:new", {
      inviteId: invite._id,
      groupId: req.group._id,
      groupName: req.group.name,
      invitedBy: req.user.name,
    });

    res.status(201).json(invite);
  } catch (err) {
    res.status(err instanceof EmailDeliveryError ? 503 : 500).json({ message: err.message });
  }
};
