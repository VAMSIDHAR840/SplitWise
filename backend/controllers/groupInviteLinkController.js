const crypto = require("crypto");
const mongoose = require("mongoose");
const Group = require("../models/Group");
const GroupInviteLink = require("../models/GroupInviteLink");
const { getIO } = require("../socket/socket");

const INVITE_LINK_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const hashToken = (token) => crypto.createHash("sha256").update(token).digest("hex");

const findActiveLink = (token) => {
  if (typeof token !== "string" || !token) return null;
  return GroupInviteLink.findOne({
    tokenHash: hashToken(token),
    revokedAt: null,
    expiresAt: { $gt: new Date() },
  });
};

exports.createGroupInviteLink = async (req, res) => {
  try {
    const token = crypto.randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + INVITE_LINK_TTL_MS);
    const inviteLink = await GroupInviteLink.create({
      groupId: req.group._id,
      tokenHash: hashToken(token),
      createdBy: req.user._id,
      expiresAt,
    });
    await GroupInviteLink.updateMany(
      { groupId: req.group._id, _id: { $ne: inviteLink._id }, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );
    const frontendUrl = (process.env.CLIENT_URL || "http://localhost:5173").replace(/\/+$/, "");

    res.status(201).json({
      inviteLinkId: inviteLink._id,
      inviteUrl: `${frontendUrl}/join/${token}`,
      expiresAt,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

exports.getGroupInviteLink = async (req, res) => {
  try {
    const inviteLink = await findActiveLink(req.params.token);
    if (!inviteLink) {
      return res.status(404).json({ message: "Invite link is invalid, expired, or revoked" });
    }

    const group = await Group.findById(inviteLink.groupId).select("name");
    if (!group) return res.status(404).json({ message: "Group not found" });

    res.json({ group: { id: group._id, name: group.name }, expiresAt: inviteLink.expiresAt });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

exports.acceptGroupInviteLink = async (req, res) => {
  try {
    const inviteLink = await findActiveLink(req.params.token);
    if (!inviteLink) {
      return res.status(404).json({ message: "Invite link is invalid, expired, or revoked" });
    }

    const group = await Group.findById(inviteLink.groupId);
    if (!group) return res.status(404).json({ message: "Group not found" });

    const alreadyMember = group.members.some((member) => member.equals(req.user._id));
    const updatedGroup = await Group.findByIdAndUpdate(
      group._id,
      { $addToSet: { members: req.user._id } },
      { new: true }
    );
    if (!updatedGroup) return res.status(404).json({ message: "Group not found" });

    if (!alreadyMember) {
      getIO().to(group._id.toString()).emit("group:memberJoined", {
        groupId: group._id,
        member: { id: req.user._id, name: req.user.name, email: req.user.email },
      });
    }

    res.json(updatedGroup);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

exports.revokeGroupInviteLink = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.linkId)) {
      return res.status(400).json({ message: "Invalid invite link id" });
    }

    const inviteLink = await GroupInviteLink.findOne({
      _id: req.params.linkId,
      groupId: req.group._id,
    });
    if (!inviteLink) return res.status(404).json({ message: "Invite link not found" });

    const isGroupAdmin = req.group.createdBy.equals(req.user._id);
    const isLinkCreator = inviteLink.createdBy.equals(req.user._id);
    if (!isGroupAdmin && !isLinkCreator) {
      return res.status(403).json({ message: "Only the link creator or group admin can revoke it" });
    }

    if (!inviteLink.revokedAt) {
      inviteLink.revokedAt = new Date();
      await inviteLink.save();
    }
    res.json({ message: "Invite link revoked" });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};
